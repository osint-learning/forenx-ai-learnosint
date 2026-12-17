const { stableId } = require("../investigation/correlation/entityNormalizer");
const { buildInvestigationGraph } = require("../investigation/investigationGraphService");
const { buildInvestigationRelationships } = require("../investigation/investigationRelationshipsService");
const { buildInvestigationTimeline } = require("../investigation/investigationTimelineService");
const { buildProvenance, parseIsoOrNull } = require("./provenanceService");

const SUPPORTED_RELATIONSHIP_PAIRS = new Set([
    "Finding->Evidence",
    "Finding->Entity",
    "Entity->Entity",
    "Entity->Event",
    "Finding->Finding",
    "Event->Event",
    "Entity->Evidence",
]);

function mapPairKey(sourceKind, targetKind) {
    return `${sourceKind}->${targetKind}`;
}

/**
 * Validate and construct a standardized relationship contract.
 * Rejects invalid/missing references or unsupported node pairs.
 */
function createRelationshipContract({
    id = null,
    type,
    sourceId,
    sourceKind,
    sourceLabel = null,
    targetId,
    targetKind,
    targetLabel = null,
    originatingModule = "Intelligence Foundation",
    supportingEvidence = [],
    confidence = null,
    confidenceLabel = null,
    directed = true,
    createdAt = null,
    reviewStatus = "Unreviewed",
    explanation = null,
    isMachineGenerated = true,
    investigationId = null,
    validNodeIds = null,
} = {}) {
    if (!type || !sourceId || !targetId || !sourceKind || !targetKind) {
        return { valid: false, error: "Missing required relationship fields (type, sourceId, sourceKind, targetId, targetKind)." };
    }
    if (String(sourceId) === String(targetId)) {
        return { valid: false, error: "Self-referential relationships are not permitted." };
    }
    const pairKey = mapPairKey(sourceKind, targetKind);
    if (!SUPPORTED_RELATIONSHIP_PAIRS.has(pairKey)) {
        return { valid: false, error: `Unsupported relationship pair: ${pairKey}` };
    }
    if (validNodeIds instanceof Set && (!validNodeIds.has(String(sourceId)) || !validNodeIds.has(String(targetId)))) {
        return { valid: false, error: "Source or target reference does not exist in investigation nodes." };
    }

    const contractId = id || stableId("relc", `${sourceId}:${type}:${targetId}`);
    const parsedTs = parseIsoOrNull(createdAt);

    return {
        valid: true,
        contract: {
            id: contractId,
            type: String(type),
            relationshipPair: pairKey,
            source: {
                id: String(sourceId),
                kind: String(sourceKind),
                label: sourceLabel || String(sourceId),
            },
            target: {
                id: String(targetId),
                kind: String(targetKind),
                label: targetLabel || String(targetId),
            },
            originatingModule: String(originatingModule),
            supportingEvidence: Array.isArray(supportingEvidence) ? supportingEvidence : [],
            confidence: confidence !== null && confidence !== undefined && Number.isFinite(Number(confidence))
                ? Number(confidence)
                : null,
            confidenceLabel: confidenceLabel || (confidence !== null && confidence !== undefined ? null : "Unavailable"),
            directed: Boolean(directed),
            createdAt: parsedTs,
            reviewStatus: String(reviewStatus || "Unreviewed"),
            isMachineGenerated: Boolean(isMachineGenerated),
            isAnalystConfirmed: reviewStatus === "Reviewed",
            explanation: explanation || null,
            provenance: buildProvenance({
                sourceModule: originatingModule,
                originalRecordId: contractId,
                investigationId,
                collectedAt: parsedTs,
            }),
        },
    };
}

/**
 * Build unified relationship contracts reusing Phase 4 graph & relationship
 * services, plus derived Entity->Event, Event->Event, and Entity->Evidence links
 * strictly from persisted records.
 */
function buildUnifiedRelationshipContracts(investigation = {}, options = {}) {
    const invId = investigation._id ? String(investigation._id) : null;
    const graph = buildInvestigationGraph(investigation, {});
    const relReport = buildInvestigationRelationships(investigation, options);
    const timeline = buildInvestigationTimeline(investigation, {});

    const contracts = [];
    const seenKeys = new Set();

    const addContract = (contract) => {
        if (!contract) return;
        const dedupKey = `${contract.source.id}:${contract.type}:${contract.target.id}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
        contracts.push(contract);
    };

    const edgeDirectionById = new Map((graph.edges || []).map((e) => [e.id, e.directed !== false]));

    // 1. Existing Phase 4 relationships (Entity->Entity, Entity->Finding, Finding->Evidence, Finding->Finding)
    for (const rel of relReport.relationships || []) {
        const res = createRelationshipContract({
            id: rel.id,
            type: rel.type,
            sourceId: rel.sourceId,
            sourceKind: rel.sourceKind || "Entity",
            sourceLabel: rel.sourceLabel,
            targetId: rel.targetId,
            targetKind: rel.targetKind || "Entity",
            targetLabel: rel.targetLabel,
            originatingModule: rel.sourceModule || "Phase 4 Investigation Relationships",
            supportingEvidence: rel.supportingEvidence || [],
            confidence: rel.confidence,
            confidenceLabel: rel.confidenceLabel,
            directed: edgeDirectionById.has(rel.id) ? edgeDirectionById.get(rel.id) : true,
            reviewStatus: rel.reviewStatus || "Unreviewed",
            explanation: rel.explanation || null,
            isMachineGenerated: true,
            investigationId: invId,
        });
        if (res.valid) addContract(res.contract);
    }

    // 2. Entity->Evidence contracts from entity.evidences matching evidenceCatalog
    const evidenceNodes = (graph.nodes || []).filter((n) => n.nodeKind === "Evidence");
    const evById = new Map(evidenceNodes.map((n) => [n.id, n]));
    for (const node of (graph.nodes || []).filter((n) => n.nodeKind === "Entity")) {
        for (const evRef of Array.isArray(node.evidences) ? node.evidences : []) {
            const matchedEv = evById.get(evRef);
            if (!matchedEv) continue;
            const res = createRelationshipContract({
                type: "observed_in_evidence",
                sourceId: node.id,
                sourceKind: "Entity",
                sourceLabel: node.label,
                targetId: matchedEv.id,
                targetKind: "Evidence",
                targetLabel: matchedEv.label,
                originatingModule: "Intelligence Relationship Contracts",
                supportingEvidence: [matchedEv.id],
                confidence: null,
                directed: true,
                explanation: `Entity ${node.label} is directly referenced by evidence ${matchedEv.id}.`,
                investigationId: invId,
            });
            if (res.valid) addContract(res.contract);
        }
    }

    // 3. Entity->Event and Event->Event contracts from persisted timeline events
    const entityNodes = (graph.nodes || []).filter((n) => n.nodeKind === "Entity");
    const entityByVal = new Map(entityNodes.map((n) => [String(n.value || n.label).toLowerCase(), n]));
    const datedEvents = (timeline.events || []).filter((e) => e && e.id);

    for (const evt of datedEvents) {
        if (evt.relatedEntity) {
            const entNode = entityByVal.get(String(evt.relatedEntity).toLowerCase());
            if (entNode) {
                const res = createRelationshipContract({
                    type: "involved_in_event",
                    sourceId: entNode.id,
                    sourceKind: "Entity",
                    sourceLabel: entNode.label,
                    targetId: evt.id,
                    targetKind: "Event",
                    targetLabel: evt.title,
                    originatingModule: evt.sourceModule || "Investigation Timeline",
                    supportingEvidence: evt.evidenceId ? [evt.evidenceId] : [],
                    confidence: null,
                    directed: true,
                    createdAt: evt.timestamp,
                    explanation: `Entity ${entNode.label} is associated with timeline event "${evt.title}".`,
                    investigationId: invId,
                });
                if (res.valid) addContract(res.contract);
            }
        }
    }

    for (let i = 0; i < datedEvents.length - 1; i++) {
        const prev = datedEvents[i];
        const next = datedEvents[i + 1];
        if (!prev.timestampAvailable || !next.timestampAvailable) continue;
        const res = createRelationshipContract({
            type: "precedes_event",
            sourceId: prev.id,
            sourceKind: "Event",
            sourceLabel: prev.title,
            targetId: next.id,
            targetKind: "Event",
            targetLabel: next.title,
            originatingModule: "Investigation Timeline",
            confidence: null,
            directed: true,
            createdAt: next.timestamp,
            explanation: `Chronological sequence from "${prev.title}" to "${next.title}".`,
            investigationId: invId,
        });
        if (res.valid) addContract(res.contract);
    }

    return {
        investigationId: invId,
        supportedPairs: Array.from(SUPPORTED_RELATIONSHIP_PAIRS),
        totalRelationships: contracts.length,
        relationships: contracts,
        graphCompatibleSummary: graph.summary || null,
    };
}

module.exports = {
    SUPPORTED_RELATIONSHIP_PAIRS,
    createRelationshipContract,
    buildUnifiedRelationshipContracts,
};
