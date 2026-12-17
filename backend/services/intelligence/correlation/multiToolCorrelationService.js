const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { SOURCE_RELIABILITY, classifyCorrelationConfidence } = require("../../investigation/correlation/correlationScorer");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { analyzeCrossToolRecords } = require("./crossToolAnalyzer");
const { correlateFindingsSemantically } = require("./semanticCorrelator");
const { correlateEvidenceForPair } = require("./evidenceCorrelator");
const { detectDuplicateAndOverlappingFindings } = require("./duplicateDetector");
const { detectContradictions } = require("./contradictionDetector");
const { explainMultiToolCorrelation } = require("./correlationExplanationService");

const MTC_REVIEW_PREFIX = "mtc:";
const VALID_ANALYST_ACTIONS = new Set(["Accepted", "Rejected", "Investigate", "Disputed"]);

function mapActionToStatus(action) {
    if (action === "Accepted") return "Accepted";
    if (action === "Rejected") return "Rejected";
    if (action === "Investigate") return "Further Investigation";
    if (action === "Disputed") return "Disputed";
    return "Pending Review";
}

function computeDeterministicCorrelationScore({
    sharedIndicatorCount = 0,
    independentSourceCount = 1,
    sourceModules = [],
    directObservation = true,
    hasTemporalGap = false,
    hasConflict = false,
    overlappingEvidenceCount = 0,
}) {
    const reliabilities = (sourceModules || []).map((s) => SOURCE_RELIABILITY[s] ?? 72);
    const maxReliability = reliabilities.length > 0 ? Math.max(...reliabilities) : 70;

    const indicatorBonus = Math.min(18, Math.max(0, sharedIndicatorCount) * 6);
    const sourceBonus = independentSourceCount > 1 ? Math.min(14, (independentSourceCount - 1) * 7) : 0;
    const directAdjustment = directObservation ? 4 : -10;
    const temporalPenalty = hasTemporalGap ? -8 : 0;
    const conflictPenalty = hasConflict ? -20 : 0;

    const raw = maxReliability * 0.65 + indicatorBonus + sourceBonus + directAdjustment + temporalPenalty + conflictPenalty;
    const score = Math.max(10, Math.min(100, Math.round(raw)));

    return {
        score,
        label: classifyCorrelationConfidence(score),
        breakdown: {
            baseSourceReliability: maxReliability,
            sharedIndicatorCount,
            indicatorBonus,
            independentSourceCount,
            sourceBonus,
            directObservation,
            directAdjustment,
            temporalPenalty,
            conflictPenalty,
            duplicateEvidenceExcluded: overlappingEvidenceCount > 0,
        },
    };
}

function extractEvidenceConfidence(recordA, recordB) {
    const scores = [recordA, recordB]
        .map((r) => r?.confidenceValidation?.originalConfidenceScore)
        .filter((s) => s !== null && s !== undefined && Number.isFinite(Number(s)))
        .map(Number);

    if (scores.length === 0) return null;
    return Math.round(scores.reduce((sum, v) => sum + v, 0) / scores.length);
}

/**
 * Build the complete Phase 2 AI-Assisted Multi-Tool Finding Correlation report
 * without mutating existing findings, correlation graphs, or risk scores.
 */
async function buildMultiToolCorrelationReport(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const normalized = normalizeInvestigationIntelligence(inv);
    const records = normalized.records || [];
    const findingRecords = records.filter((r) => r.recordType === "finding");

    // 1. Cross-tool indicator & context analysis
    const crossTool = analyzeCrossToolRecords(inv, { normalized });

    // 2. Semantic correlation (AI with deterministic fallback; bounded to avoid excessive Ollama calls)
    const semanticResult = await correlateFindingsSemantically(findingRecords, {
        askFn: options.askFn,
        skipCache: options.skipCache,
        timeoutMs: options.timeoutMs,
    });
    const semanticMap = new Map();
    for (const sm of semanticResult.matches || []) {
        const key = [sm.recordAId, sm.recordBId].sort().join("::");
        semanticMap.set(key, sm);
    }

    // 3. Duplicate & overlapping classification (non-destructive)
    const duplicates = detectDuplicateAndOverlappingFindings(findingRecords, semanticResult.matches);

    // 4. Contradiction detection across multi-tool records
    const contradictions = detectContradictions(records);
    const contradictionByRecordId = new Map();
    for (const c of contradictions) {
        if (c.recordAId) contradictionByRecordId.set(c.recordAId, c);
        if (c.recordBId) contradictionByRecordId.set(c.recordBId, c);
    }

    const reviewsMap = inv.relationshipReviews && typeof inv.relationshipReviews === "object"
        ? inv.relationshipReviews
        : {};

    const correlationItems = [];
    const seenCorrIds = new Set();

    const buildEntry = async ({
        correlationId,
        recordA,
        recordB,
        correlationType,
        sharedIndicators = [],
        sourceTools = [],
        sourceModules = [],
        semanticMatch = null,
        duplicateInfo = null,
    }) => {
        if (seenCorrIds.has(correlationId)) return;
        seenCorrIds.add(correlationId);

        const evCorr = correlateEvidenceForPair(recordA, recordB);
        const relatedContradiction = contradictionByRecordId.get(recordA.recordId) || contradictionByRecordId.get(recordB.recordId) || null;
        const hasConflict = evCorr.conflictingEvidenceIds.length > 0 || Boolean(relatedContradiction);
        const hasTemporalGap = Boolean(relatedContradiction?.timestamps?.temporalDifferenceDetected);

        const detScore = computeDeterministicCorrelationScore({
            sharedIndicatorCount: sharedIndicators.length,
            independentSourceCount: evCorr.independentSourceCount,
            sourceModules,
            directObservation: evCorr.observationClassification === "Direct Observation",
            hasTemporalGap,
            hasConflict,
            overlappingEvidenceCount: evCorr.overlappingEvidenceCount,
        });

        const evidenceConfidence = extractEvidenceConfidence(recordA, recordB);
        const aiSemanticSimilarity = semanticMatch ? semanticMatch.similarityScore : null;

        const reviewEntry = reviewsMap[`${MTC_REVIEW_PREFIX}${correlationId}`] || null;
        const analystReviewStatus = reviewEntry?.status || "Pending Review";
        const reviewAuditTrail = Array.isArray(reviewEntry?.auditTrail) ? [...reviewEntry.auditTrail] : [];

        const validationStatus = hasConflict
            ? (relatedContradiction?.validationStatus || "Contradicted")
            : evCorr.supportingEvidenceIds.length > 0
                ? "Supported"
                : "Pending Review";

        const relatedFindingReferences = [recordA, recordB]
            .filter((r) => r.recordType === "finding")
            .map((r) => ({
                id: r.payload?.findingId || r.recordId,
                recordId: r.recordId,
                title: r.title,
                severity: r.payload?.severity || null,
            }));

        const relatedEntityReferences = [recordA, recordB]
            .filter((r) => r.recordType === "entity")
            .map((r) => ({
                id: r.payload?.entityId || r.recordId,
                type: r.payload?.type || "Entity",
                value: r.payload?.value || r.title,
            }));

        const baseCorr = {
            correlationId,
            investigationId: invId,
            correlationType,
            relatedRecordIds: [recordA.recordId, recordB.recordId],
            relatedFindingReferences,
            relatedEntityReferences,
            sourceTools,
            sourceModules,
            sharedIndicators,
            observationClassification: evCorr.observationClassification,
            supportingEvidenceReferences: evCorr.supportingEvidence,
            conflictingEvidenceReferences: evCorr.conflictingEvidence,
            independentSourceCount: evCorr.independentSourceCount,
            deterministicScore: detScore.score,
            deterministicLabel: detScore.label,
            deterministicBreakdown: detScore.breakdown,
            evidenceConfidence,
            aiSemanticSimilarity,
            duplicateClassification: duplicateInfo ? duplicateInfo.classification : null,
            contradiction: relatedContradiction,
            validationStatus,
            analystReviewStatus,
            reviewAuditTrail,
            createdAt: new Date().toISOString(),
        };

        // Only call AI explanation when explicitly requested and within small bounds (e.g. top 5)
        const useAiExplain = Boolean(options.useAiExplanations) && correlationItems.length < 5;
        const explained = await explainMultiToolCorrelation(baseCorr, {
            useAi: useAiExplain,
            askFn: options.askFn,
            skipCache: options.skipCache,
        });

        correlationItems.push({
            ...baseCorr,
            aiExplanation: explained.explanation,
            explanationAiExecution: explained.aiExecution,
        });
    };

    // Process cross-tool pairs (bounded to top 40)
    for (const pair of (crossTool.candidatePairs || []).slice(0, 40)) {
        const key = [pair.recordA.recordId, pair.recordB.recordId].sort().join("::");
        const sem = semanticMap.get(key) || null;
        await buildEntry({
            correlationId: pair.pairId,
            recordA: pair.recordA,
            recordB: pair.recordB,
            correlationType: pair.correlationKind,
            sharedIndicators: pair.sharedIndicators,
            sourceTools: pair.sourceTools,
            sourceModules: pair.sourceModules,
            semanticMatch: sem,
        });
    }

    // Add semantic-only finding pairs not already in crossTool
    const recById = new Map(records.map((r) => [r.recordId, r]));
    for (const sm of semanticResult.matches || []) {
        const recA = recById.get(sm.recordAId);
        const recB = recById.get(sm.recordBId);
        if (!recA || !recB) continue;
        const pairIds = [recA.recordId, recB.recordId].sort();
        const dup = duplicates.find((d) => [d.findingAId, d.findingBId].sort().join("::") === pairIds.join("::")) || null;
        await buildEntry({
            correlationId: stableId("sem", pairIds.join("::")),
            recordA: recA,
            recordB: recB,
            correlationType: "Semantic Suggestion",
            sharedIndicators: [],
            sourceTools: Array.from(new Set([recA.provenance?.sourceTool || recA.provenance?.sourceModule, recB.provenance?.sourceTool || recB.provenance?.sourceModule].filter(Boolean))),
            sourceModules: Array.from(new Set([recA.provenance?.sourceModule, recB.provenance?.sourceModule].filter(Boolean))),
            semanticMatch: sm,
            duplicateInfo: dup,
        });
    }

    // Optional filtering
    const sourceToolFilter = options.sourceTool && options.sourceTool !== "All" ? String(options.sourceTool).toLowerCase() : null;
    const typeFilter = options.correlationType && options.correlationType !== "All" ? String(options.correlationType).toLowerCase() : null;

    const filtered = correlationItems.filter((item) => {
        if (sourceToolFilter && !item.sourceTools.some((t) => String(t).toLowerCase() === sourceToolFilter)) {
            return false;
        }
        if (typeFilter && String(item.correlationType).toLowerCase() !== typeFilter) {
            return false;
        }
        return true;
    });

    const limit = Math.min(100, Math.max(1, Number(options.limit) || 50));
    const offset = Math.max(0, Number(options.offset) || 0);
    const paged = filtered.slice(offset, offset + limit);

    return {
        investigationId: invId,
        target: normalized.target,
        summary: {
            totalCorrelations: correlationItems.length,
            filteredCount: filtered.length,
            crossToolLinks: correlationItems.filter((c) => c.correlationType !== "Semantic Suggestion").length,
            semanticSuggestions: correlationItems.filter((c) => c.aiSemanticSimilarity !== null).length,
            duplicateOrOverlappingCount: duplicates.length,
            contradictionsCount: contradictions.length,
            pendingReviewCount: correlationItems.filter((c) => c.analystReviewStatus === "Pending Review").length,
        },
        correlations: paged,
        duplicates,
        contradictions,
        availableSourceTools: Array.from(new Set(correlationItems.flatMap((c) => c.sourceTools))).sort(),
        availableCorrelationTypes: Array.from(new Set(correlationItems.map((c) => c.correlationType))).sort(),
        aiExecution: semanticResult.aiExecution,
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Record an analyst review decision for a multi-tool correlation using a
 * dedicated `mtc:` namespace inside `relationshipReviews` with an append-only
 * audit trail, preserving all existing Phase 4 relationship reviews.
 */
async function reviewMultiToolCorrelation({ investigation, correlationId, action, note = "", userId }) {
    if (!VALID_ANALYST_ACTIONS.has(action)) {
        const err = new Error("Invalid review action. Expected Accepted, Rejected, Investigate, or Disputed.");
        err.statusCode = 400;
        throw err;
    }

    const cleanNote = typeof note === "string" ? note.trim().slice(0, 1000) : "";
    if ((action === "Disputed" || action === "Rejected") && !cleanNote) {
        const err = new Error("A review note is required when rejecting or disputing a correlation.");
        err.statusCode = 400;
        throw err;
    }

    const report = await buildMultiToolCorrelationReport(investigation, { useAiExplanations: false });
    const targetCorr = report.correlations.find((c) => c.correlationId === correlationId);
    if (!targetCorr) {
        const err = new Error("Multi-tool correlation not found in this investigation.");
        err.statusCode = 404;
        throw err;
    }

    const existingReviews =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? { ...investigation.relationshipReviews }
            : {};

    const nsKey = `${MTC_REVIEW_PREFIX}${correlationId}`;
    const prevEntry = existingReviews[nsKey] && typeof existingReviews[nsKey] === "object"
        ? existingReviews[nsKey]
        : { auditTrail: [] };

    const priorTrail = Array.isArray(prevEntry.auditTrail) ? [...prevEntry.auditTrail] : [];
    const mappedStatus = mapActionToStatus(action);
    const auditRecord = {
        action,
        status: mappedStatus,
        note: cleanNote,
        reviewedBy: String(userId),
        reviewedAt: new Date().toISOString(),
        preservedDeterministicScore: targetCorr.deterministicScore,
        preservedEvidenceConfidence: targetCorr.evidenceConfidence,
        preservedAiSimilarity: targetCorr.aiSemanticSimilarity,
    };

    const updatedReviews = {
        ...existingReviews,
        [nsKey]: {
            status: mappedStatus,
            lastAction: action,
            lastReviewedBy: String(userId),
            lastReviewedAt: auditRecord.reviewedAt,
            auditTrail: [...priorTrail, auditRecord],
        },
    };

    return {
        updatedReviews,
        auditRecord,
        correlation: {
            ...targetCorr,
            analystReviewStatus: mappedStatus,
            reviewAuditTrail: updatedReviews[nsKey].auditTrail,
        },
    };
}

module.exports = {
    MTC_REVIEW_PREFIX,
    VALID_ANALYST_ACTIONS,
    computeDeterministicCorrelationScore,
    buildMultiToolCorrelationReport,
    reviewMultiToolCorrelation,
};
