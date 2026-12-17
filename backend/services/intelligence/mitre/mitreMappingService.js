const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { classifyFindingConfidence } = require("../../investigation/findings/findingConfidenceEngine");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { detectContradictions } = require("../correlation/contradictionDetector");
const { getKnowledgeBaseMetadata, getTechniqueById, listTactics } = require("./mitreKnowledgeBaseService");
const { analyzeFindingsForMitre } = require("./findingTechniqueAnalyzer");
const { suggestAiMitreMappings } = require("./aiMitreMapper");
const { validateMitreMapping } = require("./mitreMappingValidator");
const { buildMitreRelationships } = require("./mitreRelationshipService");
const { explainMitreMapping } = require("./mitreExplanationService");

const MITRE_REVIEW_PREFIX = "mitre:";
const VALID_MITRE_ACTIONS = new Set(["Accepted", "Rejected", "Investigate", "Disputed"]);

function mapReviewActionToStatus(action) {
    if (action === "Accepted") return "Accepted";
    if (action === "Rejected") return "Rejected";
    if (action === "Investigate") return "Further Investigation";
    if (action === "Disputed") return "Disputed";
    return "Pending Review";
}

function calculateMappingConfidence({
    evidenceSupportScore = 0,
    behaviouralRelevanceScore = 0,
    conflictingEvidenceCount = 0,
    aiSuggestionConfidence = null,
    analystValidationStatus = "Pending Review",
}) {
    const conflictPenalty = conflictingEvidenceCount > 0 ? Math.min(35, conflictingEvidenceCount * 15) : 0;
    const rawDeterministic = evidenceSupportScore * 0.5 + behaviouralRelevanceScore * 0.5 - conflictPenalty;
    const mappingConfidenceScore = Math.max(5, Math.min(95, Math.round(rawDeterministic)));

    return {
        // Five strictly separated dimensions
        evidenceSupportScore,
        behaviouralRelevanceScore,
        mappingConfidenceScore,
        mappingConfidenceLabel: classifyFindingConfidence(mappingConfidenceScore),
        aiSuggestionConfidence:
            aiSuggestionConfidence !== null && aiSuggestionConfidence !== undefined
                ? Number(aiSuggestionConfidence)
                : null,
        analystValidationStatus,
        breakdown: {
            evidenceWeight: 0.5,
            behaviouralWeight: 0.5,
            conflictPenalty,
            formula: "round(evidenceSupportScore * 0.5 + behaviouralRelevanceScore * 0.5 - conflictPenalty)",
        },
    };
}

/**
 * Build the complete Phase 3 AI-Assisted MITRE ATT&CK Mapping report for an
 * investigation without mutating existing findings, risk scores, or Phase 2/4 reviews.
 */
async function buildMitreMappingReport(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const normalized = normalizeInvestigationIntelligence(inv);
    const records = normalized.records || [];
    const contradictions = detectContradictions(records);

    // 1. Deterministic behavioural analysis
    const detAnalysis = analyzeFindingsForMitre(inv, { normalized });

    // 2. Optional AI-assisted suggestions (strictly validated against KB & records)
    const aiResult = await suggestAiMitreMappings(records, detAnalysis.candidates, {
        askFn: options.askFn,
        skipCache: options.skipCache,
        timeoutMs: options.timeoutMs,
    });

    // Merge deterministic candidates and validated AI suggestions by techniqueId
    const mergedByTech = new Map();
    for (const c of detAnalysis.candidates) {
        mergedByTech.set(c.techniqueId, { ...c, aiSuggestionConfidence: null });
    }

    const recordMap = new Map(records.map((r) => [r.recordId, r]));
    for (const s of aiResult.suggestions || []) {
        if (mergedByTech.has(s.techniqueId)) {
            const existing = mergedByTech.get(s.techniqueId);
            existing.aiSuggestionConfidence = s.aiSuggestionConfidence;
            if (s.rationale && !existing.rationale) existing.rationale = s.rationale;
            existing.sourceType = existing.sourceType === "deterministic" ? "hybrid" : existing.sourceType;
        } else {
            const refs = (s.supportingFindingIds || [])
                .map((id) => recordMap.get(id))
                .filter(Boolean)
                .map((r) => ({
                    recordId: r.recordId,
                    findingId: r.payload?.findingId || r.recordId,
                    recordType: r.recordType,
                    title: r.title,
                    severity: r.payload?.severity || null,
                    confidence: r.confidenceValidation?.originalConfidenceScore ?? null,
                    sourceModule: r.provenance?.sourceModule || r.recordType,
                }));
            mergedByTech.set(s.techniqueId, {
                techniqueId: s.techniqueId,
                techniqueName: s.techniqueName,
                parentTechniqueId: s.parentTechniqueId,
                tacticId: s.tacticId,
                tacticName: s.tacticName,
                behaviourCategory: "AI-Suggested Behavioural Match",
                behaviouralRelevanceScore: 65,
                supportingFindings: refs,
                supportingEvidenceIds: s.supportingEvidenceIds || [],
                observedBehaviour: s.observedBehaviour,
                inferredBehaviour: s.inferredBehaviour,
                prerequisites: [],
                missingEvidence: s.missingEvidence || [],
                rationale: s.rationale,
                aiSuggestionConfidence: s.aiSuggestionConfidence,
                sourceType: "ai_assisted",
                adversaryActivityConfirmed: false,
            });
        }
    }

    const reviewsMap = inv.relationshipReviews && typeof inv.relationshipReviews === "object"
        ? inv.relationshipReviews
        : {};

    const mappings = [];
    for (const cand of mergedByTech.values()) {
        const techMeta = getTechniqueById(cand.techniqueId);
        if (!techMeta) continue;

        const validation = validateMitreMapping(cand, {
            normalizedRecords: records,
            contradictions,
        });

        const mappingId = stableId("mitre", `${invId || "none"}:${cand.techniqueId}`);
        const reviewEntry = reviewsMap[`${MITRE_REVIEW_PREFIX}${mappingId}`] || null;
        const analystReviewStatus = reviewEntry?.status || "Pending Review";
        const reviewAuditTrail = Array.isArray(reviewEntry?.auditTrail) ? [...reviewEntry.auditTrail] : [];

        const confidence = calculateMappingConfidence({
            evidenceSupportScore: validation.evidenceSupportScore,
            behaviouralRelevanceScore: cand.behaviouralRelevanceScore,
            conflictingEvidenceCount: validation.conflictingEvidenceCount,
            aiSuggestionConfidence: cand.aiSuggestionConfidence,
            analystValidationStatus: analystReviewStatus,
        });

        const baseMapping = {
            mappingId,
            investigationId: invId,
            techniqueId: techMeta.techniqueId,
            techniqueName: techMeta.name,
            techniqueUrl: techMeta.url,
            techniqueDescription: techMeta.description,
            isSubtechnique: techMeta.isSubtechnique,
            parentTechniqueId: techMeta.parentTechniqueId,
            subTechniques: (techMeta.subTechniques || []).map((st) => ({
                techniqueId: st.techniqueId,
                name: st.name,
                url: st.url,
            })),
            tacticId: cand.tacticId,
            tacticName: cand.tacticName,
            tactics: techMeta.tactics,
            dataSources: techMeta.dataSources,
            behaviourCategory: cand.behaviourCategory,
            sourceType: cand.sourceType,
            adversaryActivityConfirmed: false,
            supportingFindings: validation.verifiedFindingRefs,
            supportingEvidenceIds: validation.verifiedEvidenceIds,
            observedBehaviour: cand.observedBehaviour,
            inferredBehaviour: cand.inferredBehaviour,
            prerequisites: cand.prerequisites || [],
            missingEvidence: cand.missingEvidence || [],
            contradictions: validation.matchingContradictions || [],
            validationStatus: validation.validationStatus,
            validationReasons: validation.validationReasons,
            confidence,
            analystReviewStatus,
            reviewAuditTrail,
        };

        const useAiExplain = Boolean(options.useAiExplanations) && mappings.length < 4;
        const explained = await explainMitreMapping(baseMapping, {
            useAi: useAiExplain,
            askFn: options.askFn,
            skipCache: options.skipCache,
        });

        mappings.push({
            ...baseMapping,
            explanation: explained.explanation,
        });
    }

    // Apply filters
    const tacticFilter = options.tactic && options.tactic !== "All" ? String(options.tactic).toLowerCase() : null;
    const techFilter = options.techniqueId && options.techniqueId !== "All" ? String(options.techniqueId).toLowerCase() : null;
    const valFilter = options.validationStatus && options.validationStatus !== "All" ? String(options.validationStatus).toLowerCase() : null;
    const revFilter = options.reviewStatus && options.reviewStatus !== "All" ? String(options.reviewStatus).toLowerCase() : null;
    const minConf = options.minConfidence !== undefined && options.minConfidence !== "" ? Number(options.minConfidence) : null;
    const hasEvidenceFilter = options.hasEvidence === true || options.hasEvidence === "true" ? true : options.hasEvidence === false || options.hasEvidence === "false" ? false : null;

    const filtered = mappings.filter((m) => {
        if (tacticFilter && m.tacticId.toLowerCase() !== tacticFilter && m.tacticName.toLowerCase() !== tacticFilter) {
            return false;
        }
        if (techFilter && !m.techniqueId.toLowerCase().includes(techFilter) && !m.techniqueName.toLowerCase().includes(techFilter)) {
            return false;
        }
        if (valFilter && m.validationStatus.toLowerCase() !== valFilter) return false;
        if (revFilter && m.analystReviewStatus.toLowerCase() !== revFilter) return false;
        if (minConf !== null && Number.isFinite(minConf) && m.confidence.mappingConfidenceScore < minConf) return false;
        if (hasEvidenceFilter === true && m.supportingEvidenceIds.length === 0) return false;
        if (hasEvidenceFilter === false && m.supportingEvidenceIds.length > 0) return false;
        return true;
    });

    const relationships = buildMitreRelationships(filtered, invId);

    const tacticSummary = listTactics().map((tac) => {
        const items = mappings.filter((m) => m.tacticId === tac.tacticId || m.tactics.some((t) => t.tacticId === tac.tacticId));
        return {
            tacticId: tac.tacticId,
            name: tac.name,
            totalMappings: items.length,
            supportedCount: items.filter((m) => m.validationStatus === "Supported" || m.validationStatus === "Partially Supported").length,
            acceptedCount: items.filter((m) => m.analystReviewStatus === "Accepted").length,
        };
    });

    return {
        investigationId: invId,
        target: normalized.target,
        knowledgeBase: getKnowledgeBaseMetadata(),
        summary: {
            totalMappings: mappings.length,
            filteredCount: filtered.length,
            supportedCount: mappings.filter((m) => m.validationStatus === "Supported" || m.validationStatus === "Partially Supported").length,
            inferredCount: mappings.filter((m) => m.validationStatus === "Inferred").length,
            contradictedCount: mappings.filter((m) => m.validationStatus === "Contradicted").length,
            inconclusiveCount: mappings.filter((m) => m.validationStatus === "Inconclusive").length,
            acceptedCount: mappings.filter((m) => m.analystReviewStatus === "Accepted").length,
            rejectedCount: mappings.filter((m) => m.analystReviewStatus === "Rejected").length,
            pendingReviewCount: mappings.filter((m) => m.analystReviewStatus === "Pending Review").length,
            unmappedFindingsCount: detAnalysis.unmappedFindings.length,
            rejectedAiSuggestionsCount: aiResult.rejectedSuggestionsCount,
        },
        tacticSummary,
        mappings: filtered,
        unmappedFindings: detAnalysis.unmappedFindings,
        relationships,
        aiExecution: aiResult.aiExecution,
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Record an analyst review decision for a MITRE ATT&CK mapping using the
 * dedicated `mitre:` namespace in `relationshipReviews` with an append-only
 * audit trail, preserving all Phase 2 and Phase 4 reviews.
 */
async function reviewMitreMapping({ investigation, mappingId, action, note = "", userId }) {
    if (!VALID_MITRE_ACTIONS.has(action)) {
        const err = new Error("Invalid review action. Expected Accepted, Rejected, Investigate, or Disputed.");
        err.statusCode = 400;
        throw err;
    }

    const cleanNote = typeof note === "string" ? note.trim().slice(0, 1000) : "";
    if ((action === "Rejected" || action === "Disputed") && !cleanNote) {
        const err = new Error("A review note is required when rejecting or disputing a MITRE ATT&CK mapping.");
        err.statusCode = 400;
        throw err;
    }

    const report = await buildMitreMappingReport(investigation, { useAiExplanations: false });
    const targetMapping = report.mappings.find((m) => m.mappingId === mappingId);
    if (!targetMapping) {
        const err = new Error("MITRE ATT&CK mapping not found in this investigation.");
        err.statusCode = 404;
        throw err;
    }

    const existingReviews =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? { ...investigation.relationshipReviews }
            : {};

    const nsKey = `${MITRE_REVIEW_PREFIX}${mappingId}`;
    const prevEntry = existingReviews[nsKey] && typeof existingReviews[nsKey] === "object"
        ? existingReviews[nsKey]
        : { auditTrail: [] };

    const priorTrail = Array.isArray(prevEntry.auditTrail) ? [...prevEntry.auditTrail] : [];
    const mappedStatus = mapReviewActionToStatus(action);
    const auditRecord = {
        action,
        status: mappedStatus,
        note: cleanNote,
        reviewedBy: String(userId),
        reviewedAt: new Date().toISOString(),
        techniqueId: targetMapping.techniqueId,
        preservedMappingConfidence: targetMapping.confidence.mappingConfidenceScore,
        preservedEvidenceSupport: targetMapping.confidence.evidenceSupportScore,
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
        mapping: {
            ...targetMapping,
            analystReviewStatus: mappedStatus,
            confidence: {
                ...targetMapping.confidence,
                analystValidationStatus: mappedStatus,
            },
            reviewAuditTrail: updatedReviews[nsKey].auditTrail,
        },
    };
}

module.exports = {
    MITRE_REVIEW_PREFIX,
    VALID_MITRE_ACTIONS,
    calculateMappingConfidence,
    buildMitreMappingReport,
    reviewMitreMapping,
};
