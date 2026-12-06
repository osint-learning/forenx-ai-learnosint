const { buildInvestigationGraph } = require("./investigationGraphService");

const VALID_REVIEW_ACTIONS = new Set(["Reviewed", "Disputed"]);

function buildInvestigationRelationships(investigation = {}, options = {}) {
    const graph = buildInvestigationGraph(investigation, {});
    const nodesById = new Map((graph.nodes || []).map((n) => [n.id, n]));
    const reviewsMap =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? investigation.relationshipReviews
            : {};

    const brokenFindingIds = new Set(
        (graph.evidenceValidation?.brokenReferences || []).map((b) => b.findingId).filter(Boolean)
    );
    const missingFindingIds = new Set(
        (graph.evidenceValidation?.missingReferences || []).map((m) => m.findingId).filter(Boolean)
    );
    const conflictingEvIds = new Set(
        (graph.evidenceValidation?.conflictingEvidence || []).map((c) => c.evidenceId).filter(Boolean)
    );

    const search = typeof options.search === "string" ? options.search.trim().toLowerCase() : "";
    const entityTypeFilter = options.entityType && options.entityType !== "All" ? String(options.entityType) : null;
    const relTypeFilter = options.relType && options.relType !== "All" ? String(options.relType) : null;
    const confFilter = options.confidenceCategory && options.confidenceCategory !== "All" ? String(options.confidenceCategory) : null;
    const directFilter = options.observationKind && options.observationKind !== "All" ? String(options.observationKind) : null;
    const reviewFilter = options.reviewStatus && options.reviewStatus !== "All" ? String(options.reviewStatus) : null;

    const allRelationships = (graph.edges || []).map((edge) => {
        const src = nodesById.get(edge.source) || { id: edge.source, label: edge.source, nodeKind: "Entity", type: "Unknown" };
        const tgt = nodesById.get(edge.target) || { id: edge.target, label: edge.target, nodeKind: "Entity", type: "Unknown" };

        const storedReview = reviewsMap[edge.id] && typeof reviewsMap[edge.id] === "object" ? reviewsMap[edge.id] : null;
        const reviewStatus = storedReview?.status || "Unreviewed";
        const auditTrail = Array.isArray(storedReview?.auditTrail) ? [...storedReview.auditTrail] : [];

        const isConflicting =
            edge.validationStatus === "Conflicting" ||
            edge.verificationStatus === "Conflicting" ||
            conflictingEvIds.has(src.id) ||
            conflictingEvIds.has(tgt.id);

        const hasBrokenOrMissing =
            brokenFindingIds.has(src.id) ||
            brokenFindingIds.has(tgt.id) ||
            missingFindingIds.has(src.id) ||
            missingFindingIds.has(tgt.id);

        const requiresReview =
            isConflicting ||
            hasBrokenOrMissing ||
            edge.directObservation === false ||
            Number(edge.confidence || 0) < 70;

        return {
            id: edge.id,
            sourceId: src.id,
            targetId: tgt.id,
            sourceLabel: src.label,
            targetLabel: tgt.label,
            sourceKind: src.nodeKind,
            targetKind: tgt.nodeKind,
            sourceType: src.type,
            targetType: tgt.type,
            relationshipGroup: edge.relationshipGroup,
            type: edge.type,
            // Machine-generated confidence & classification are always preserved verbatim
            confidence: edge.confidence,
            confidenceLabel: edge.confidenceLabel,
            directObservation: edge.directObservation,
            observationKind: edge.observationKind,
            supportingEvidence: Array.isArray(edge.supportingEvidence) ? edge.supportingEvidence : [],
            conflictingEvidence: isConflicting
                ? (graph.evidenceValidation?.conflictingEvidence || []).filter(
                      (c) => c.findingId === src.id || c.findingId === tgt.id || c.evidenceId === tgt.id
                  )
                : [],
            hasBrokenOrMissingRefs: hasBrokenOrMissing,
            validationStatus: edge.validationStatus || "Valid",
            explanation: edge.explanation || "",
            limitations: edge.limitations || "",
            sourceModule: edge.sourceModule || "Correlation",
            requiresReview,
            reviewStatus,
            reviewAuditTrail: auditTrail,
        };
    });

    const filtered = allRelationships.filter((r) => {
        if (entityTypeFilter && r.sourceType !== entityTypeFilter && r.targetType !== entityTypeFilter) return false;
        if (relTypeFilter && r.type !== relTypeFilter) return false;
        if (confFilter && r.confidenceLabel !== confFilter) return false;
        if (directFilter && r.observationKind !== directFilter) return false;
        if (reviewFilter && r.reviewStatus !== reviewFilter) return false;
        if (search) {
            const hay = `${r.sourceLabel} ${r.targetLabel} ${r.type} ${r.sourceModule} ${r.explanation}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    const summary = {
        totalCount: allRelationships.length,
        filteredCount: filtered.length,
        directCount: allRelationships.filter((r) => r.directObservation).length,
        inferredCount: allRelationships.filter((r) => !r.directObservation).length,
        conflictingCount: allRelationships.filter((r) => r.conflictingEvidence.length > 0 || r.validationStatus === "Conflicting").length,
        requiresReviewCount: allRelationships.filter((r) => r.requiresReview && r.reviewStatus === "Unreviewed").length,
        reviewedCount: allRelationships.filter((r) => r.reviewStatus === "Reviewed").length,
        disputedCount: allRelationships.filter((r) => r.reviewStatus === "Disputed").length,
    };

    return {
        target: graph.target,
        relationships: filtered,
        allEntityTypes: Array.from(new Set(allRelationships.flatMap((r) => [r.sourceType, r.targetType]))).sort(),
        allRelationshipTypes: Array.from(new Set(allRelationships.map((r) => r.type))).sort(),
        summary,
        evidenceValidation: graph.evidenceValidation,
        generatedAt: new Date().toISOString(),
    };
}

function reviewInvestigationRelationship({ investigation, relationshipId, action, note = "", userId }) {
    if (!VALID_REVIEW_ACTIONS.has(action)) {
        const err = new Error("Invalid review action. Expected 'Reviewed' or 'Disputed'.");
        err.statusCode = 400;
        throw err;
    }

    const cleanNote = typeof note === "string" ? note.trim().slice(0, 1000) : "";
    if (action === "Disputed" && !cleanNote) {
        const err = new Error("A review note is required when disputing a relationship.");
        err.statusCode = 400;
        throw err;
    }

    const result = buildInvestigationRelationships(investigation);
    const targetRel = result.relationships.find((r) => r.id === relationshipId);
    if (!targetRel) {
        const err = new Error("Relationship not found in this investigation.");
        err.statusCode = 404;
        throw err;
    }

    const existingReviews =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? { ...investigation.relationshipReviews }
            : {};

    const prevEntry = existingReviews[relationshipId] && typeof existingReviews[relationshipId] === "object"
        ? existingReviews[relationshipId]
        : { auditTrail: [] };

    const priorTrail = Array.isArray(prevEntry.auditTrail) ? [...prevEntry.auditTrail] : [];
    const auditRecord = {
        action,
        note: cleanNote,
        reviewedBy: String(userId),
        reviewedAt: new Date().toISOString(),
        preservedConfidence: targetRel.confidence,
        preservedObservationKind: targetRel.observationKind,
    };

    // Append-only audit trail: prior entries are never mutated or deleted
    const updatedReviews = {
        ...existingReviews,
        [relationshipId]: {
            status: action,
            lastReviewedBy: String(userId),
            lastReviewedAt: auditRecord.reviewedAt,
            auditTrail: [...priorTrail, auditRecord],
        },
    };

    return {
        updatedReviews,
        auditRecord,
        relationship: {
            ...targetRel,
            reviewStatus: action,
            reviewAuditTrail: updatedReviews[relationshipId].auditTrail,
        },
    };
}

module.exports = {
    buildInvestigationRelationships,
    reviewInvestigationRelationship,
};
