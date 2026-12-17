const CLUSTER_REVIEW_PREFIX = "cluster:";
const CLUSTER_ASSESSMENT_VERSION = "1.0.0";

const VALID_CLUSTER_ACTIONS = new Set([
    "Accept Cluster",
    "Reject Cluster",
    "Dispute Relationship",
    "Merge Clusters",
    "Separate Clusters",
    "Needs More Evidence",
]);

function mapClusterActionToStatus(action) {
    if (action === "Accept Cluster") return "Accepted";
    if (action === "Reject Cluster") return "Rejected";
    if (action === "Dispute Relationship") return "Disputed";
    if (action === "Merge Clusters") return "Merged (Analyst Decision)";
    if (action === "Separate Clusters") return "Separated (Analyst Decision)";
    if (action === "Needs More Evidence") return "Needs More Evidence";
    return "Pending Review";
}

/**
 * Evaluate cluster review status and membership evolution without ever
 * overwriting historical analyst decisions.
 */
function evaluateClusterEvolutionState(cluster = {}, reviewsMap = {}) {
    const nsKey = `${CLUSTER_REVIEW_PREFIX}${cluster.clusterId}`;
    const directReview = reviewsMap && typeof reviewsMap === "object" ? reviewsMap[nsKey] : null;

    if (directReview && typeof directReview === "object") {
        const lastEntry = Array.isArray(directReview.auditTrail) && directReview.auditTrail.length > 0
            ? directReview.auditTrail[directReview.auditTrail.length - 1]
            : null;
        const hashMatches = !lastEntry?.membershipHash || lastEntry.membershipHash === cluster.membershipHash;
        const versionMatches = !lastEntry?.assessmentVersion || lastEntry.assessmentVersion === CLUSTER_ASSESSMENT_VERSION;
        const requiresReassessment = !(hashMatches && versionMatches);

        return {
            reviewStatus: directReview.status || "Pending Review",
            requiresReassessment,
            evolutionStatus: requiresReassessment ? "Evolved (Reassessment Recommended)" : "Stable",
            evolutionDiff: requiresReassessment
                ? {
                      previousMembershipHash: lastEntry?.membershipHash || null,
                      currentMembershipHash: cluster.membershipHash,
                      previousEntityIds: lastEntry?.entityIds || [],
                      currentEntityIds: cluster.memberIds || [],
                      addedEntityIds: (cluster.memberIds || []).filter((id) => !(lastEntry?.entityIds || []).includes(id)),
                      removedEntityIds: (lastEntry?.entityIds || []).filter((id) => !(cluster.memberIds || []).includes(id)),
                  }
                : null,
            reviewAuditTrail: Array.isArray(directReview.auditTrail) ? [...directReview.auditTrail] : [],
        };
    }

    // Check if an older reviewed cluster overlaps with current entities (evolved cluster ID)
    const memberSet = new Set(cluster.memberIds || []);
    let bestOverlap = null;
    for (const [key, entry] of Object.entries(reviewsMap || {})) {
        if (!key.startsWith(CLUSTER_REVIEW_PREFIX) || !entry || !Array.isArray(entry.auditTrail) || entry.auditTrail.length === 0) continue;
        const last = entry.auditTrail[entry.auditTrail.length - 1];
        const prevIds = Array.isArray(last?.entityIds) ? last.entityIds : [];
        const overlap = prevIds.filter((id) => memberSet.has(id));
        if (overlap.length > 0 && (!bestOverlap || overlap.length > bestOverlap.overlapCount)) {
            bestOverlap = {
                previousClusterId: key.slice(CLUSTER_REVIEW_PREFIX.length),
                previousStatus: entry.status,
                previousEntityIds: prevIds,
                overlapCount: overlap.length,
            };
        }
    }

    if (bestOverlap) {
        return {
            reviewStatus: "Pending Review",
            requiresReassessment: true,
            evolutionStatus: "Evolved (New Cluster ID)",
            evolutionDiff: {
                previousClusterId: bestOverlap.previousClusterId,
                previousStatus: bestOverlap.previousStatus,
                addedEntityIds: (cluster.memberIds || []).filter((id) => !bestOverlap.previousEntityIds.includes(id)),
                removedEntityIds: bestOverlap.previousEntityIds.filter((id) => !memberSet.has(id)),
            },
            reviewAuditTrail: [],
        };
    }

    return {
        reviewStatus: "Pending Review",
        requiresReassessment: false,
        evolutionStatus: "New",
        evolutionDiff: null,
        reviewAuditTrail: [],
    };
}

/**
 * Record an append-only analyst decision in Investigation.relationshipReviews
 * under `cluster:<clusterId>` while preserving all other namespaces.
 */
function buildClusterReviewUpdate({
    investigation = {},
    cluster,
    action,
    note = "",
    userId,
    targetClusterId = null,
    splitGroups = null,
    relationshipIds = null,
}) {
    if (!VALID_CLUSTER_ACTIONS.has(action)) {
        const err = new Error(
            "Invalid cluster review action. Expected Accept Cluster, Reject Cluster, Dispute Relationship, Merge Clusters, Separate Clusters, or Needs More Evidence."
        );
        err.statusCode = 400;
        throw err;
    }

    const cleanNote = typeof note === "string" ? note.trim().slice(0, 1000) : "";
    if ((action === "Reject Cluster" || action === "Dispute Relationship") && !cleanNote) {
        const err = new Error("A review reason is required when rejecting a cluster or disputing a relationship.");
        err.statusCode = 400;
        throw err;
    }

    if (action === "Merge Clusters" && (!targetClusterId || String(targetClusterId).trim() === cluster.clusterId)) {
        const err = new Error("A distinct targetClusterId is required to record a Merge Clusters decision.");
        err.statusCode = 400;
        throw err;
    }

    if (action === "Separate Clusters" && (!Array.isArray(splitGroups) || splitGroups.length < 2)) {
        const err = new Error("At least two splitGroups of entity IDs are required to record a Separate Clusters decision.");
        err.statusCode = 400;
        throw err;
    }

    const existingReviews =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? { ...investigation.relationshipReviews }
            : {};

    const nsKey = `${CLUSTER_REVIEW_PREFIX}${cluster.clusterId}`;
    const prevEntry = existingReviews[nsKey] && typeof existingReviews[nsKey] === "object"
        ? existingReviews[nsKey]
        : { auditTrail: [] };
    const priorTrail = Array.isArray(prevEntry.auditTrail) ? [...prevEntry.auditTrail] : [];

    const status = mapClusterActionToStatus(action);
    const auditRecord = {
        action,
        status,
        note: cleanNote,
        reviewedBy: String(userId),
        reviewedAt: new Date().toISOString(),
        clusterId: cluster.clusterId,
        entityIds: [...(cluster.memberIds || [])],
        relationshipIds: Array.isArray(relationshipIds)
            ? relationshipIds.map(String)
            : (cluster.relationships || []).map((r) => r.id),
        membershipHash: cluster.membershipHash,
        assessmentVersion: CLUSTER_ASSESSMENT_VERSION,
        clusterConfidence: cluster.confidence?.score ?? null,
        targetClusterId: action === "Merge Clusters" ? String(targetClusterId).trim() : null,
        splitGroups: action === "Separate Clusters" ? splitGroups : null,
    };

    const updatedReviews = {
        ...existingReviews,
        [nsKey]: {
            status,
            lastReviewedBy: String(userId),
            lastReviewedAt: auditRecord.reviewedAt,
            membershipHash: cluster.membershipHash,
            assessmentVersion: CLUSTER_ASSESSMENT_VERSION,
            auditTrail: [...priorTrail, auditRecord],
        },
    };

    return {
        updatedReviews,
        auditRecord,
        reviewEntry: updatedReviews[nsKey],
    };
}

module.exports = {
    CLUSTER_REVIEW_PREFIX,
    CLUSTER_ASSESSMENT_VERSION,
    VALID_CLUSTER_ACTIONS,
    mapClusterActionToStatus,
    evaluateClusterEvolutionState,
    buildClusterReviewUpdate,
};
