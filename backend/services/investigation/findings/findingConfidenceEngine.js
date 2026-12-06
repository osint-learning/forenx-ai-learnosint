const { SOURCE_RELIABILITY } = require("../correlation/correlationScorer");

const MIN_FINDING_CONFIDENCE = 40;

function classifyFindingConfidence(score) {
    const num = Number(score || 0);
    if (num >= 90) return "Very High";
    if (num >= 70) return "High";
    if (num >= MIN_FINDING_CONFIDENCE) return "Moderate";
    return "Insufficient";
}

function calculateFindingConfidence({
    sourceModules = [],
    directObservation = true,
    relationshipConfidences = [],
    hasConflict = false,
    evidenceCount = 1,
} = {}) {
    const uniqueSources = Array.from(new Set(sourceModules.filter(Boolean)));
    if (evidenceCount <= 0 || uniqueSources.length === 0) {
        return { score: 0, label: "Insufficient", breakdown: { reason: "No concrete evidence or source" } };
    }

    const reliabilities = uniqueSources.map((s) => SOURCE_RELIABILITY[s] ?? 72);
    const baseReliability = Math.max(...reliabilities);

    // Independent corroborating sources boost confidence; duplicate same-source items do not
    const multiSourceBonus = uniqueSources.length > 1 ? Math.min(14, (uniqueSources.length - 1) * 7) : 0;
    const directAdjustment = directObservation ? 2 : -18;
    const conflictPenalty = hasConflict ? -22 : 0;

    let relFactor = 0;
    if (relationshipConfidences.length > 0) {
        const avgRel = relationshipConfidences.reduce((s, c) => s + Number(c || 0), 0) / relationshipConfidences.length;
        if (avgRel < 60) relFactor = -8;
    }

    // Single weak/inferred source cannot become Very High
    let rawScore = baseReliability + multiSourceBonus + directAdjustment + conflictPenalty + relFactor;
    if (!directObservation && uniqueSources.length === 1) {
        rawScore = Math.min(rawScore, 65);
    }

    const score = Math.max(0, Math.min(100, Math.round(rawScore)));
    return {
        score,
        label: classifyFindingConfidence(score),
        breakdown: {
            baseReliability,
            independentSources: uniqueSources.length,
            multiSourceBonus,
            directObservation,
            directAdjustment,
            conflictPenalty,
            relFactor,
        },
    };
}

module.exports = {
    MIN_FINDING_CONFIDENCE,
    classifyFindingConfidence,
    calculateFindingConfidence,
};
