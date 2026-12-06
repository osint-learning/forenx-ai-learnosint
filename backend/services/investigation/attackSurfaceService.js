const { runInvestigationCorrelation } = require("./correlation/correlationEngine");

const RISK_RANK = {
    Critical: 6,
    High: 5,
    Medium: 4,
    Low: 3,
    Informational: 2,
    "Insufficient Evidence": 1,
};

function extractTechnicalDetails(ent = {}) {
    const attrs = ent.attributes && typeof ent.attributes === "object" ? ent.attributes : {};
    const details = {};
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === "") continue;
        if (typeof v === "object" && !Array.isArray(v)) continue;
        if (Array.isArray(v) && v.length === 0) continue;
        details[k] = Array.isArray(v) ? v.slice(0, 6).join(", ") : v;
    }
    return details;
}

function buildAttackSurfaceMap(investigation = {}, options = {}) {
    const osintCorrelation =
        investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
            ? investigation.osintCorrelation
            : runInvestigationCorrelation(investigation);

    const entityTypeFilter = Array.isArray(options.entityTypes) && options.entityTypes.length > 0
        ? new Set(options.entityTypes.map((t) => String(t).toLowerCase()))
        : null;
    const relTypeFilter = Array.isArray(options.relationshipTypes) && options.relationshipTypes.length > 0
        ? new Set(options.relationshipTypes.map((t) => String(t).toLowerCase()))
        : null;

    const rawEntities = Array.isArray(osintCorrelation.entities) ? osintCorrelation.entities : [];
    const rawRels = Array.isArray(osintCorrelation.relationships) ? osintCorrelation.relationships : [];
    const riskAssessments = Array.isArray(investigation.customRiskAssessment?.assessments)
        ? investigation.customRiskAssessment.assessments
        : [];
    const generatedFindings = Array.isArray(investigation.generatedFindings?.findings)
        ? investigation.generatedFindings.findings
        : [];

    // Deduplicate asset nodes by ID and attach existing risk assessments & findings without inventing data
    const nodeMap = new Map();
    for (const ent of rawEntities) {
        if (!ent?.id || nodeMap.has(ent.id)) continue;
        if (entityTypeFilter && !entityTypeFilter.has(String(ent.type).toLowerCase())) continue;

        const linkedRisks = riskAssessments
            .filter((a) => Array.isArray(a.relatedEntities) && a.relatedEntities.includes(ent.id))
            .sort((a, b) => {
                const sDiff = Number(b.riskScore ?? -1) - Number(a.riskScore ?? -1);
                if (sDiff !== 0) return sDiff;
                return (RISK_RANK[b.riskCategory] || 0) - (RISK_RANK[a.riskCategory] || 0);
            });

        const topRisk = linkedRisks[0] || null;
        const maxRisk = topRisk && topRisk.riskScore !== null && topRisk.riskScore !== undefined
            ? Number(topRisk.riskScore)
            : null;

        const entValLower = String(ent.value || "").trim().toLowerCase();
        const matchedFindings = generatedFindings.filter(
            (f) =>
                (Array.isArray(f.supportingEntities) && f.supportingEntities.includes(ent.id)) ||
                (entValLower && Array.isArray(f.affectedAssets) && f.affectedAssets.some((a) => String(a || "").trim().toLowerCase() === entValLower))
        );

        const maxFindingConfidence = matchedFindings.length > 0
            ? Math.max(...matchedFindings.map((f) => Number(f.confidence || 0)))
            : null;
        const bestConfidenceLabel = matchedFindings.length > 0
            ? ([...matchedFindings].sort((a, b) => Number(b.confidence || 0) - Number(a.confidence || 0))[0]?.confidenceLabel || null)
            : null;

        const exposureStatus = topRisk?.exposureLabel
            ? topRisk.exposureLabel
            : linkedRisks.length > 0
                ? "Assessed"
                : "Observed";

        nodeMap.set(ent.id, {
            id: ent.id,
            type: ent.type,
            category: ent.category,
            value: ent.value,
            label: ent.label || ent.value,
            sources: ent.sources || [],
            evidences: ent.evidences || [],
            isPrimaryTarget: Boolean(ent.attributes?.isPrimaryTarget),
            isSharedInfrastructure: ent.type === "Infrastructure" || ent.type === "NameServer" || ent.type === "MailServer",
            linkedRiskCount: linkedRisks.length,
            maxRiskScore: maxRisk,
            riskCategory: topRisk?.riskCategory || null,
            severity: topRisk?.severity || (matchedFindings[0]?.severity || null),
            exposureStatus,
            riskAssessments: linkedRisks.slice(0, 6).map((r) => ({
                assessmentId: r.assessmentId,
                title: r.title,
                riskScore: r.riskScore,
                riskCategory: r.riskCategory,
                severity: r.severity,
                exposureLabel: r.exposureLabel,
            })),
            linkedFindings: matchedFindings.slice(0, 8).map((f) => ({
                findingId: f.findingId,
                title: f.title,
                category: f.category,
                severity: f.severity,
                confidence: f.confidence,
                confidenceLabel: f.confidenceLabel,
            })),
            confidence: maxFindingConfidence,
            confidenceLabel: bestConfidenceLabel,
            technicalDetails: extractTechnicalDetails(ent),
            attributes: ent.attributes || {},
        });
    }

    // Deduplicate edges by ID and ensure endpoints exist in nodeMap
    const edgeMap = new Map();
    for (const rel of rawRels) {
        if (!rel?.id || edgeMap.has(rel.id)) continue;
        if (relTypeFilter && !relTypeFilter.has(String(rel.type).toLowerCase())) continue;
        if (!nodeMap.has(rel.sourceId) || !nodeMap.has(rel.targetId)) continue;

        const isSharedNoteRequired =
            rel.type === "resolves_to" || rel.type === "contains_san" || rel.type === "hosted_on";

        edgeMap.set(rel.id, {
            id: rel.id,
            source: rel.sourceId,
            target: rel.targetId,
            sourceValue: rel.sourceValue,
            targetValue: rel.targetValue,
            type: rel.type,
            confidence: rel.confidence,
            confidenceLabel: rel.confidenceLabel,
            directObservation: rel.directObservation !== false,
            observationKind: rel.directObservation !== false ? "Direct" : "Inferred",
            evidenceSources: rel.evidenceSources || [],
            evidences: rel.evidences || [],
            explanation: rel.explanation || "",
            limitations: isSharedNoteRequired
                ? (/ownership/i.test(rel.limitations || "")
                      ? rel.limitations
                      : "Shared IP, CDN, or SAN coverage does not prove common ownership.")
                : rel.limitations || "",
        });
    }

    const nodes = Array.from(nodeMap.values());
    const edges = Array.from(edgeMap.values());

    const entityTypes = {};
    const riskDistribution = {};
    const severityDistribution = {};
    const exposureDistribution = {};
    const sourceSet = new Set();

    for (const n of nodes) {
        entityTypes[n.type] = (entityTypes[n.type] || 0) + 1;
        const rCat = n.riskCategory || "Unassessed";
        riskDistribution[rCat] = (riskDistribution[rCat] || 0) + 1;
        const sev = n.severity || "Unassessed";
        severityDistribution[sev] = (severityDistribution[sev] || 0) + 1;
        const exp = n.exposureStatus || "Observed";
        exposureDistribution[exp] = (exposureDistribution[exp] || 0) + 1;
        for (const s of n.sources || []) {
            if (s) sourceSet.add(s);
        }
    }

    const relationshipTypes = {};
    for (const e of edges) relationshipTypes[e.type] = (relationshipTypes[e.type] || 0) + 1;

    return {
        target: investigation.target || investigation.domain || "",
        nodes,
        edges,
        summary: {
            nodeCount: nodes.length,
            edgeCount: edges.length,
            entityTypes,
            relationshipTypes,
            riskDistribution,
            severityDistribution,
            exposureDistribution,
            sourceModules: Array.from(sourceSet).sort(),
            directEdges: edges.filter((e) => e.directObservation).length,
            inferredEdges: edges.filter((e) => !e.directObservation).length,
        },
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    buildAttackSurfaceMap,
};
