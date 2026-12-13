const { runInvestigationCorrelation } = require("./correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("./findings/findingGenerator");
const { classifyFindingConfidence } = require("./findings/findingConfidenceEngine");

const UNDIRECTED_REL_TYPES = new Set([
    "shares_infrastructure",
    "co_occurs_with",
    "co_hosted_with",
    "shared_nameserver",
    "shared_mailserver",
    "corroborates_finding",
    "conflicts_with_finding",
    "related_finding",
]);

function stableGraphEdgeId(prefix, a, b, type) {
    return `${prefix}_${a}__${type}__${b}`;
}

function buildInvestigationGraph(investigation = {}, options = {}) {
    const osintCorrelation =
        investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
            ? investigation.osintCorrelation
            : runInvestigationCorrelation(investigation);

    const findingsReport =
        investigation.generatedFindings && Array.isArray(investigation.generatedFindings.findings)
            ? investigation.generatedFindings
            : generateCorrelatedFindingsReport({ ...investigation, osintCorrelation });

    const entities = Array.isArray(osintCorrelation.entities) ? osintCorrelation.entities : [];
    const relationships = Array.isArray(osintCorrelation.relationships) ? osintCorrelation.relationships : [];
    const findings = Array.isArray(findingsReport.findings) ? findingsReport.findings : [];
    const evidenceCatalog = Array.isArray(findingsReport.evidenceCatalog) ? findingsReport.evidenceCatalog : [];
    const evidenceValidation = findingsReport.evidenceValidation || {
        totalEvidenceRecords: 0,
        missingReferenceCount: 0,
        brokenReferenceCount: 0,
        conflictingEvidenceCount: 0,
        missingReferences: [],
        brokenReferences: [],
        conflictingEvidence: [],
        isIntegrityValid: true,
    };

    const nodeTypeFilter = Array.isArray(options.nodeTypes) && options.nodeTypes.length > 0
        ? new Set(options.nodeTypes.map((t) => String(t).toLowerCase()))
        : null;
    const relTypeFilter = Array.isArray(options.relationshipTypes) && options.relationshipTypes.length > 0
        ? new Set(options.relationshipTypes.map((t) => String(t).toLowerCase()))
        : null;
    const confCategoryFilter = options.confidenceCategory && options.confidenceCategory !== "All"
        ? String(options.confidenceCategory)
        : null;
    const relGroupFilter = Array.isArray(options.relationshipGroups) && options.relationshipGroups.length > 0
        ? new Set(options.relationshipGroups.map((g) => String(g).toLowerCase()))
        : null;
    const reviewStatusFilter = options.reviewStatus && options.reviewStatus !== "All"
        ? String(options.reviewStatus).toLowerCase()
        : null;
    const reviews = investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
        ? investigation.relationshipReviews
        : {};

    const nodeMap = new Map();

    // 1. Entity nodes
    for (const ent of entities) {
        if (!ent?.id || nodeMap.has(ent.id)) continue;
        nodeMap.set(ent.id, {
            id: ent.id,
            nodeKind: "Entity",
            type: ent.type || "Entity",
            category: ent.category || "OSINT",
            label: ent.label || ent.value || ent.id,
            value: ent.value || ent.label || ent.id,
            attributes: ent.attributes || {},
            sources: Array.isArray(ent.sources) ? ent.sources : [],
            evidences: Array.isArray(ent.evidences) ? ent.evidences : [],
            isPrimaryTarget: Boolean(ent.attributes?.isPrimaryTarget),
            isSharedInfrastructure:
                ent.type === "Infrastructure" || ent.type === "NameServer" || ent.type === "MailServer",
            confidence: null,
            confidenceLabel: null,
        });
    }

    // 2. Finding nodes
    for (const f of findings) {
        if (!f?.findingId || nodeMap.has(f.findingId)) continue;
        nodeMap.set(f.findingId, {
            id: f.findingId,
            nodeKind: "Finding",
            type: "Finding",
            category: f.category || "Correlated Finding",
            label: f.title,
            value: f.title,
            title: f.title,
            description: f.description,
            severity: f.severity,
            confidence: f.confidence,
            confidenceLabel: f.confidenceLabel || classifyFindingConfidence(f.confidence),
            confidenceBreakdown: f.confidenceBreakdown || null,
            validationStatus: f.validation?.validationStatus || "Valid",
            validation: f.validation || null,
            deduplication: f.deduplication || null,
            explanation: f.explanation || null,
            supportingEntities: Array.isArray(f.supportingEntities) ? f.supportingEntities : [],
            linkedEvidence: Array.isArray(f.linkedEvidence) ? f.linkedEvidence : [],
            sourceModules: Array.isArray(f.sourceModules) ? f.sourceModules : [],
            limitations: Array.isArray(f.limitations) ? f.limitations : [],
            sources: Array.isArray(f.sourceModules) ? f.sourceModules : [],
            evidences: Array.isArray(f.evidenceReferences) ? f.evidenceReferences : [],
        });
    }

    // 3. Evidence nodes (reuse evidenceCatalog & linkedEvidence without duplicating)
    const addEvidenceNode = (ev, linkedFindingIds = []) => {
        if (!ev?.evidenceId) return;
        if (nodeMap.has(ev.evidenceId)) {
            const existing = nodeMap.get(ev.evidenceId);
            existing.findingIds = Array.from(new Set([...(existing.findingIds || []), ...linkedFindingIds]));
            return;
        }
        const evConf = Number.isFinite(Number(ev.confidence)) ? Number(ev.confidence) : 80;
        nodeMap.set(ev.evidenceId, {
            id: ev.evidenceId,
            nodeKind: "Evidence",
            type: "Evidence",
            category: ev.sourceType || "Evidence",
            label: ev.description || ev.originalReference || ev.evidenceId,
            value: ev.description || ev.originalReference || ev.evidenceId,
            evidenceId: ev.evidenceId,
            sourceModule: ev.sourceModule || "Unknown",
            sourceType: ev.sourceType || "osint_evidence",
            originalReference: ev.originalReference || "",
            description: ev.description || "",
            collectedAt: ev.collectedAt || null,
            confidence: evConf,
            confidenceLabel: classifyFindingConfidence(evConf),
            verificationStatus: ev.verificationStatus || "Verified",
            findingIds: Array.from(new Set([...(ev.findingIds || []), ...linkedFindingIds])),
            sources: [ev.sourceModule].filter(Boolean),
        });
    };

    for (const ev of evidenceCatalog) {
        addEvidenceNode(ev, ev.findingIds || (ev.findingId ? [ev.findingId] : []));
    }
    for (const f of findings) {
        for (const ev of Array.isArray(f.linkedEvidence) ? f.linkedEvidence : []) {
            addEvidenceNode(ev, [f.findingId]);
        }
    }

    const edgeMap = new Map();

    // A. Entity -> Entity relationships
    for (const rel of relationships) {
        if (!rel?.id || edgeMap.has(rel.id)) continue;
        if (!nodeMap.has(rel.sourceId) || !nodeMap.has(rel.targetId)) continue;
        edgeMap.set(rel.id, {
            id: rel.id,
            source: rel.sourceId,
            target: rel.targetId,
            relationshipGroup: "entity_entity",
            type: rel.type,
            confidence: Number(rel.confidence ?? 75),
            confidenceLabel: rel.confidenceLabel || classifyFindingConfidence(rel.confidence ?? 75),
            directObservation: rel.directObservation !== false,
            observationKind: rel.directObservation !== false ? "Direct" : "Inferred",
            supportingEvidence: Array.isArray(rel.evidences) ? rel.evidences : [],
            validationStatus: "Valid",
            explanation: rel.explanation || `${rel.sourceValue} [${rel.type}] ${rel.targetValue}`,
            sourceModule: (rel.evidenceSources || []).join(", ") || "OSINT Correlation",
            limitations: rel.limitations || "",
        });
    }

    // B. Entity -> Finding & C. Finding -> Evidence relationships
    for (const f of findings) {
        if (!nodeMap.has(f.findingId)) continue;
        const isDirect = f.confidenceBreakdown?.directObservation !== false;
        const fValidation = f.validation?.validationStatus || "Valid";

        for (const eid of Array.isArray(f.supportingEntities) ? f.supportingEntities : []) {
            if (!nodeMap.has(eid)) continue;
            const edgeId = stableGraphEdgeId("ef", eid, f.findingId, "supports_finding");
            if (edgeMap.has(edgeId)) continue;
            const ent = nodeMap.get(eid);
            edgeMap.set(edgeId, {
                id: edgeId,
                source: eid,
                target: f.findingId,
                relationshipGroup: "entity_finding",
                type: "supports_finding",
                confidence: Number(f.confidence ?? 75),
                confidenceLabel: f.confidenceLabel || classifyFindingConfidence(f.confidence ?? 75),
                directObservation: isDirect,
                observationKind: isDirect ? "Direct" : "Inferred",
                supportingEvidence: (f.evidenceReferences || []).slice(0, 4),
                validationStatus: fValidation,
                explanation: `${ent.value} is a validated supporting entity for "${f.title}".`,
                sourceModule: (f.sourceModules || []).join(", ") || "Finding Generator",
                limitations: isDirect ? "" : "Entity-to-finding link includes inferred correlation.",
            });
        }

        for (const ev of Array.isArray(f.linkedEvidence) ? f.linkedEvidence : []) {
            if (!ev?.evidenceId || !nodeMap.has(ev.evidenceId)) continue;
            const relType = ev.relationshipType || "evidenced_by";
            const edgeId = stableGraphEdgeId("fe", f.findingId, ev.evidenceId, relType);
            if (edgeMap.has(edgeId)) continue;
            const evConf = Number.isFinite(Number(ev.confidence)) ? Number(ev.confidence) : 80;
            const isConflicting = ev.verificationStatus === "Conflicting";
            edgeMap.set(edgeId, {
                id: edgeId,
                source: f.findingId,
                target: ev.evidenceId,
                relationshipGroup: "finding_evidence",
                type: relType,
                confidence: evConf,
                confidenceLabel: classifyFindingConfidence(evConf),
                directObservation: ev.verificationStatus !== "Inferred",
                observationKind: ev.verificationStatus !== "Inferred" ? "Direct" : "Inferred",
                supportingEvidence: [ev.description].filter(Boolean),
                validationStatus: isConflicting ? "Conflicting" : "Valid",
                verificationStatus: ev.verificationStatus || "Verified",
                explanation: `"${f.title}" is backed by ${ev.sourceModule} evidence (${ev.verificationStatus || "Verified"}).`,
                sourceModule: ev.sourceModule || "Evidence Linking",
                limitations: isConflicting ? "Conflicting evidence detected; verify authoritative source." : "",
            });
        }
    }

    // D. Finding -> Finding (ONLY when explicitly validated via shared reconFindingId or >=2 shared evidenceIds)
    for (let i = 0; i < findings.length; i++) {
        for (let j = i + 1; j < findings.length; j++) {
            const fa = findings[i];
            const fb = findings[j];
            if (!nodeMap.has(fa.findingId) || !nodeMap.has(fb.findingId)) continue;

            const reconA = new Set((fa.reconFindingIds || []).filter(Boolean));
            const sharedRecon = (fb.reconFindingIds || []).filter((id) => reconA.has(id));

            const evA = new Set((fa.linkedEvidence || []).map((e) => e.evidenceId).filter(Boolean));
            const sharedEv = (fb.linkedEvidence || []).filter((e) => e?.evidenceId && evA.has(e.evidenceId));

            if (sharedRecon.length === 0 && sharedEv.length < 2) continue;

            const hasConflict =
                sharedEv.some((e) => e.verificationStatus === "Conflicting") ||
                fa.deduplication?.conflictRecorded ||
                fb.deduplication?.conflictRecorded;

            const relType = hasConflict ? "conflicts_with_finding" : "corroborates_finding";
            const edgeId = stableGraphEdgeId("ff", fa.findingId, fb.findingId, relType);
            if (edgeMap.has(edgeId)) continue;

            const avgConf = Math.round((Number(fa.confidence || 0) + Number(fb.confidence || 0)) / 2);
            edgeMap.set(edgeId, {
                id: edgeId,
                source: fa.findingId,
                target: fb.findingId,
                relationshipGroup: "finding_finding",
                type: relType,
                confidence: avgConf,
                confidenceLabel: classifyFindingConfidence(avgConf),
                directObservation: false,
                observationKind: "Inferred",
                supportingEvidence: sharedEv.map((e) => e.description).filter(Boolean).slice(0, 3),
                validationStatus: hasConflict ? "Conflicting" : "Validated",
                explanation: `Findings share ${sharedRecon.length} recon reference(s) and ${sharedEv.length} evidence record(s).`,
                sourceModule: "Cross-Finding Evidence Link",
                limitations: "Cross-finding link is inferred from shared validated evidence; does not imply causal exploitation.",
            });
        }
    }

    // Apply optional filters without breaking graph consistency
    let nodes = Array.from(nodeMap.values());
    if (nodeTypeFilter) {
        nodes = nodes.filter(
            (n) =>
                nodeTypeFilter.has(String(n.nodeKind).toLowerCase()) ||
                nodeTypeFilter.has(String(n.type).toLowerCase())
        );
    }

    // Enrich all edges with persisted reviewStatus, directionality, and conflictingEvidence
    const enrichedEdges = Array.from(edgeMap.values()).map((edge) => {
        const rev = reviews[edge.id];
        const reviewStatus = rev?.status === "Reviewed" || rev?.status === "Disputed" ? rev.status : "Unreviewed";
        const isDirected = !UNDIRECTED_REL_TYPES.has(String(edge.type || "").toLowerCase());
        const matchedConflicts = Array.isArray(edge.conflictingEvidence)
            ? edge.conflictingEvidence
            : (evidenceValidation.conflictingEvidence || []).filter(
                  (c) => c && (c.findingId === edge.source || c.findingId === edge.target || c.evidenceId === edge.target)
              );
        return {
            ...edge,
            reviewStatus,
            isDirected,
            supportingEvidence: Array.isArray(edge.supportingEvidence) ? edge.supportingEvidence : [],
            conflictingEvidence: matchedConflicts,
        };
    });

    const activeNodeIds = new Set(nodes.map((n) => n.id));
    let edges = enrichedEdges.filter(
        (e) => activeNodeIds.has(e.source) && activeNodeIds.has(e.target)
    );
    if (relTypeFilter) {
        edges = edges.filter((e) => relTypeFilter.has(String(e.type).toLowerCase()));
    }
    if (confCategoryFilter) {
        edges = edges.filter((e) => e.confidenceLabel === confCategoryFilter);
    }
    if (relGroupFilter) {
        edges = edges.filter((e) => relGroupFilter.has(String(e.relationshipGroup).toLowerCase()));
    }
    if (reviewStatusFilter) {
        edges = edges.filter((e) => String(e.reviewStatus).toLowerCase() === reviewStatusFilter);
    }

    const nodeKinds = {};
    for (const n of nodes) nodeKinds[n.nodeKind] = (nodeKinds[n.nodeKind] || 0) + 1;

    const relationshipTypes = {};
    const relationshipGroups = {};
    for (const e of edges) {
        relationshipTypes[e.type] = (relationshipTypes[e.type] || 0) + 1;
        relationshipGroups[e.relationshipGroup] = (relationshipGroups[e.relationshipGroup] || 0) + 1;
    }

    return {
        target: investigation.target || investigation.domain || "",
        nodes,
        edges,
        evidenceValidation,
        summary: {
            nodeCount: nodes.length,
            edgeCount: edges.length,
            entityCount: nodeKinds.Entity || 0,
            findingCount: nodeKinds.Finding || 0,
            evidenceCount: nodeKinds.Evidence || 0,
            relationshipTypes,
            relationshipGroups,
            directEdges: edges.filter((e) => e.directObservation).length,
            inferredEdges: edges.filter((e) => !e.directObservation).length,
            conflictingEdges: edges.filter((e) => e.validationStatus === "Conflicting").length,
            reviewSummary: {
                reviewedCount: edges.filter((e) => e.reviewStatus === "Reviewed").length,
                disputedCount: edges.filter((e) => e.reviewStatus === "Disputed").length,
                unreviewedCount: edges.filter((e) => e.reviewStatus === "Unreviewed").length,
            },
        },
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Deterministic, cycle-safe shortest-path exploration using ONLY stored graph edges.
 */
function findInvestigationPaths(edges = [], startNodeId, endNodeId, maxDepth = 6) {
    if (!startNodeId || !endNodeId) {
        return { found: false, pathNodeIds: [], pathEdgeIds: [], reason: "Start and target nodes are required." };
    }
    if (startNodeId === endNodeId) {
        return { found: true, pathNodeIds: [startNodeId], pathEdgeIds: [], reason: "Same node selected." };
    }

    const adj = new Map();
    for (const e of Array.isArray(edges) ? edges : []) {
        if (!e?.source || !e?.target) continue;
        if (!adj.has(e.source)) adj.set(e.source, []);
        if (!adj.has(e.target)) adj.set(e.target, []);
        adj.get(e.source).push({ neighbor: e.target, edge: e });
        adj.get(e.target).push({ neighbor: e.source, edge: e });
    }

    const queue = [{ nodeId: startNodeId, pathNodes: [startNodeId], pathEdges: [] }];
    const visited = new Set([startNodeId]);

    while (queue.length > 0) {
        const current = queue.shift();
        if (current.pathEdges.length >= maxDepth) continue;

        for (const step of adj.get(current.nodeId) || []) {
            if (visited.has(step.neighbor)) continue;
            const nextNodes = [...current.pathNodes, step.neighbor];
            const nextEdges = [...current.pathEdges, step.edge.id];

            if (step.neighbor === endNodeId) {
                return {
                    found: true,
                    pathNodeIds: nextNodes,
                    pathEdgeIds: nextEdges,
                    reason: `Connected via ${nextEdges.length} validated relationship(s).`,
                };
            }

            visited.add(step.neighbor);
            queue.push({ nodeId: step.neighbor, pathNodes: nextNodes, pathEdges: nextEdges });
        }
    }

    return {
        found: false,
        pathNodeIds: [],
        pathEdgeIds: [],
        reason: "No stored relationship path connects these nodes within max traversal depth.",
    };
}

module.exports = {
    buildInvestigationGraph,
    findInvestigationPaths,
};
