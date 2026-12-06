const { runInvestigationCorrelation } = require("./correlation/correlationEngine");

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

    // Deduplicate nodes by ID and attach linked risk counts without inventing ownership
    const nodeMap = new Map();
    for (const ent of rawEntities) {
        if (!ent?.id || nodeMap.has(ent.id)) continue;
        if (entityTypeFilter && !entityTypeFilter.has(String(ent.type).toLowerCase())) continue;

        const linkedRisks = riskAssessments.filter(
            (a) => Array.isArray(a.relatedEntities) && a.relatedEntities.includes(ent.id)
        );
        const maxRisk = linkedRisks.reduce((m, r) => Math.max(m, Number(r.riskScore || 0)), 0);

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
            maxRiskScore: linkedRisks.length > 0 ? maxRisk : null,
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
    for (const n of nodes) entityTypes[n.type] = (entityTypes[n.type] || 0) + 1;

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
            directEdges: edges.filter((e) => e.directObservation).length,
            inferredEdges: edges.filter((e) => !e.directObservation).length,
        },
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    buildAttackSurfaceMap,
};
