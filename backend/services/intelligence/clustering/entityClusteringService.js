const { collectClusterEntities } = require("./entityCollectionService");
const { discoverClusterRelationships } = require("./clusterRelationshipService");
const { clusterEntitiesWithUnionFind } = require("./entityClusterEngine");
const { clusterInvestigationEvents } = require("./eventClusteringService");
const { calculateClusterConfidence } = require("./clusterConfidenceService");
const { buildClusterExplanation } = require("./clusterExplanationService");
const {
    CLUSTER_ASSESSMENT_VERSION,
    CLUSTER_REVIEW_PREFIX,
    evaluateClusterEvolutionState,
    buildClusterReviewUpdate,
} = require("./clusterEvolutionService");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { detectContradictions } = require("../correlation/contradictionDetector");

/**
 * Orchestrate deterministic entity collection, relationship discovery,
 * hub-aware Union-Find clustering, event clustering, confidence scoring,
 * explanations, and evolution/review state.
 */
async function buildEntityClusteringReport(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;

    const normalized = normalizeInvestigationIntelligence(inv);
    const contradictions = detectContradictions(normalized.records || []);

    const { entities, truncated, maxEntities } = collectClusterEntities(inv, options);
    const relationships = discoverClusterRelationships(inv, entities, {
        ...options,
        normalized,
        contradictions,
    });

    const rawClusters = clusterEntitiesWithUnionFind(entities, relationships, options);
    const eventReport = clusterInvestigationEvents(inv, options);
    const reviewsMap = inv.relationshipReviews && typeof inv.relationshipReviews === "object"
        ? inv.relationshipReviews
        : {};

    const clusters = [];
    let aiExecutionMeta = { provider: "deterministic", model: "none", status: "deterministic", fallbackUsed: true };

    for (let idx = 0; idx < rawClusters.length; idx++) {
        const raw = rawClusters[idx];
        const confidence = calculateClusterConfidence(raw, {
            contradictions,
            referenceTime: options.referenceTime || new Date(),
        });

        const allowAi = Boolean(options.useAi) && idx < 3;
        const expRes = await buildClusterExplanation(raw, confidence, {
            useAi: allowAi,
            askFn: options.askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        });
        if (allowAi) aiExecutionMeta = expRes.aiExecution;

        const evolution = evaluateClusterEvolutionState(raw, reviewsMap);

        // Link related scheduled event clusters that share entity anchors with this cluster
        const memberValSet = new Set(raw.members.map((m) => String(m.value || "").toLowerCase()));
        const relatedEventClusters = (eventReport.eventClusters || []).filter((ec) =>
            (ec.sharedAnchors || []).some((a) => {
                const val = a.split(":").slice(1).join(":");
                return memberValSet.has(val) || raw.memberIds.includes(val);
            })
        );

        clusters.push({
            clusterId: raw.clusterId,
            assessmentVersion: CLUSTER_ASSESSMENT_VERSION,
            membershipHash: raw.membershipHash,
            neutralLabel: raw.neutralLabel,
            entityCount: raw.members.length,
            memberIds: raw.memberIds,
            entities: raw.members,
            relationshipCount: raw.relationships.length,
            relationships: raw.relationships,
            excludedHubRelationships: raw.excludedHubRelationships,
            weaklyConnectedEntities: raw.weaklyConnectedEntities,
            confidence,
            explanation: expRes.explanation,
            relatedEventClusterIds: relatedEventClusters.map((ec) => ec.eventClusterId),
            reviewStatus: evolution.reviewStatus,
            requiresReassessment: evolution.requiresReassessment,
            evolutionStatus: evolution.evolutionStatus,
            evolutionDiff: evolution.evolutionDiff,
            reviewAuditTrail: evolution.reviewAuditTrail,
        });
    }

    // Optional filtering
    let filteredClusters = clusters;
    if (options.reviewStatus && options.reviewStatus !== "All") {
        const targetStatus = String(options.reviewStatus).toLowerCase();
        filteredClusters = filteredClusters.filter((c) => String(c.reviewStatus).toLowerCase() === targetStatus);
    }
    if (options.minConfidence !== undefined && options.minConfidence !== null && options.minConfidence !== "") {
        const minC = Number(options.minConfidence);
        if (Number.isFinite(minC)) {
            filteredClusters = filteredClusters.filter((c) => c.confidence.score !== null && c.confidence.score >= minC);
        }
    }

    return {
        investigationId: invId,
        target: inv.target || inv.domain || null,
        assessmentVersion: CLUSTER_ASSESSMENT_VERSION,
        limits: { maxEntities, truncated },
        summary: {
            totalEntities: entities.length,
            totalRelationships: relationships.length,
            totalClusters: clusters.length,
            filteredClusters: filteredClusters.length,
            highConfidenceClusters: clusters.filter((c) => (c.confidence.score || 0) >= 75).length,
            contradictedClusters: clusters.filter((c) => (c.explanation?.contradictoryEvidence?.length || 0) > 0).length,
            pendingReviewCount: clusters.filter((c) => c.reviewStatus === "Pending Review").length,
            totalEventClusters: eventReport.eventClusters.length,
            unscheduledEventCount: eventReport.unscheduledEventCount,
        },
        clusters: filteredClusters,
        eventClustering: eventReport,
        aiExecution: aiExecutionMeta,
        generatedAt: new Date().toISOString(),
    };
}

async function getClusterById(investigation = {}, clusterId, options = {}) {
    if (!clusterId || !/^clu_[a-f0-9]{12}$/i.test(String(clusterId).trim())) {
        const err = new Error("Invalid clusterId format.");
        err.statusCode = 400;
        throw err;
    }
    const report = await buildEntityClusteringReport(investigation, options);
    const cluster = report.clusters.find((c) => c.clusterId === String(clusterId).trim());
    if (!cluster) {
        const err = new Error(`Cluster '${clusterId}' not found in this investigation.`);
        err.statusCode = 404;
        throw err;
    }
    return { cluster, report };
}

async function reviewEntityCluster({ investigation, clusterId, action, note, userId, targetClusterId, splitGroups, relationshipIds }) {
    const { cluster } = await getClusterById(investigation, clusterId, { useAi: false });
    const update = buildClusterReviewUpdate({
        investigation,
        cluster,
        action,
        note,
        userId,
        targetClusterId,
        splitGroups,
        relationshipIds,
    });

    return {
        ...update,
        cluster: {
            ...cluster,
            reviewStatus: update.reviewEntry.status,
            requiresReassessment: false,
            reviewAuditTrail: update.reviewEntry.auditTrail,
        },
    };
}

function getClusterHistory(investigation = {}, clusterId) {
    if (!clusterId || !/^clu_[a-f0-9]{12}$/i.test(String(clusterId).trim())) {
        const err = new Error("Invalid clusterId format.");
        err.statusCode = 400;
        throw err;
    }
    const reviewsMap = investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
        ? investigation.relationshipReviews
        : {};
    const entry = reviewsMap[`${CLUSTER_REVIEW_PREFIX}${String(clusterId).trim()}`] || null;
    return {
        clusterId: String(clusterId).trim(),
        status: entry?.status || "Pending Review",
        auditTrail: Array.isArray(entry?.auditTrail) ? [...entry.auditTrail] : [],
    };
}

module.exports = {
    buildEntityClusteringReport,
    getClusterById,
    reviewEntityCluster,
    getClusterHistory,
};
