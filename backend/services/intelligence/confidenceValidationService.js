const { classifyFindingConfidence } = require("../investigation/findings/findingConfidenceEngine");
const { parseIsoOrNull } = require("./provenanceService");

const VALID_VALIDATION_STATES = new Set([
    "pending",
    "supported",
    "contradicted",
    "inconclusive",
    "unverified",
]);

function mapLegacyValidationStatus(rawStatus, { supportingCount = 0, conflictingCount = 0, isValid = true } = {}) {
    if (conflictingCount > 0 && supportingCount > 0) return "contradicted";
    if (conflictingCount > 0) return "contradicted";

    const s = String(rawStatus || "").trim().toLowerCase();
    if (VALID_VALIDATION_STATES.has(s)) return s;
    if (s === "valid" || s === "verified" || s === "confirmed") {
        return supportingCount > 0 ? "supported" : "unverified";
    }
    if (s === "conflicting" || s === "disputed" || s === "invalid") return "contradicted";
    if (s === "incomplete" || s === "partial") return "inconclusive";
    if (!isValid) return "inconclusive";
    return supportingCount > 0 ? "supported" : "pending";
}

function determineEvidenceStrength(supportingCount, conflictingCount, score) {
    if (conflictingCount > 0) return "Contradicted";
    if (supportingCount === 0) return "None";
    if (score !== null && Number.isFinite(Number(score))) {
        if (Number(score) >= 85 && supportingCount >= 2) return "Strong";
        if (Number(score) >= 65) return "Moderate";
        return "Weak";
    }
    if (supportingCount >= 2) return "Moderate";
    return "Weak";
}

/**
 * Build standardized Confidence & Validation metadata compatible with Phase 3
 * Finding Intelligence and Phase 5 Guidance without modifying machine scores.
 */
function buildConfidenceValidationMetadata({
    originalConfidenceScore = null,
    originalConfidenceLabel = null,
    confidenceSource = null,
    validationStatus = null,
    validationTimestamp = null,
    supportingEvidenceIds = [],
    conflictingEvidenceIds = [],
    aiAssisted = false,
    aiConfidenceScore = null,
    analystReviewStatus = null,
    analystReviewNote = null,
    validationExplanation = null,
    isValid = true,
} = {}) {
    const supporting = Array.from(new Set((Array.isArray(supportingEvidenceIds) ? supportingEvidenceIds : []).filter(Boolean).map(String)));
    const conflicting = Array.from(new Set((Array.isArray(conflictingEvidenceIds) ? conflictingEvidenceIds : []).filter(Boolean).map(String)));

    const numericScore =
        originalConfidenceScore !== null &&
        originalConfidenceScore !== undefined &&
        Number.isFinite(Number(originalConfidenceScore))
            ? Number(originalConfidenceScore)
            : null;

    const resolvedLabel =
        originalConfidenceLabel ||
        (numericScore !== null ? classifyFindingConfidence(numericScore) : "Unavailable");

    const normalizedValidationStatus = mapLegacyValidationStatus(validationStatus, {
        supportingCount: supporting.length,
        conflictingCount: conflicting.length,
        isValid,
    });

    const parsedAiConfidence =
        aiAssisted &&
        aiConfidenceScore !== null &&
        aiConfidenceScore !== undefined &&
        Number.isFinite(Number(aiConfidenceScore))
            ? Number(aiConfidenceScore)
            : null;

    const normalizedReviewStatus = analystReviewStatus
        ? String(analystReviewStatus).trim()
        : "Unreviewed";

    return {
        originalConfidenceScore: numericScore,
        originalConfidenceLabel: resolvedLabel,
        confidenceAvailable: numericScore !== null,
        confidenceSource: confidenceSource || (numericScore !== null ? "Evidence-Based Engine" : "Unavailable"),
        evidenceStrength: determineEvidenceStrength(supporting.length, conflicting.length, numericScore),
        validationStatus: normalizedValidationStatus,
        validationTimestamp: parseIsoOrNull(validationTimestamp),
        supportingEvidenceIds: supporting,
        conflictingEvidenceIds: conflicting,
        aiAssisted: Boolean(aiAssisted),
        aiConfidenceScore: parsedAiConfidence,
        analystReviewStatus: normalizedReviewStatus,
        analystReviewNote: analystReviewNote ? String(analystReviewNote).trim() : null,
        validationExplanation: validationExplanation ? String(validationExplanation).trim() : null,
    };
}

module.exports = {
    VALID_VALIDATION_STATES,
    buildConfidenceValidationMetadata,
    mapLegacyValidationStatus,
    determineEvidenceStrength,
};
