const DEFAULT_THRESHOLDS = {
    veryHigh: 90,
    high: 70,
    moderate: 40,
};

const SOURCE_RELIABILITY = {
    "Domain & DNS": 92,
    "SSL Certificate": 90,
    "Website Inspector": 86,
    "Security Header Analysis": 88,
    "Technology Detection": 82,
    "Metadata Analysis": 80,
    "WHOIS": 78,
    "robots.txt": 84,
    "Identified Findings": 80,
    "Student Evidence": 75,
    "Deep Investigation": 82,
    "Manual Evidence": 72,
};

function classifyCorrelationConfidence(score, thresholds = DEFAULT_THRESHOLDS) {
    const num = Number(score || 0);
    if (num >= thresholds.veryHigh) return "Very High";
    if (num >= thresholds.high) return "High";
    if (num >= thresholds.moderate) return "Moderate";
    return "Low";
}

function scoreRelationship({
    evidenceSources = [],
    directObservation = true,
    independentSourceCount = 1,
    hasConflict = false,
    isStale = false,
    baseAdjustment = 0,
    thresholds = DEFAULT_THRESHOLDS,
} = {}) {
    const uniqueSources = Array.from(new Set(evidenceSources.filter(Boolean)));
    const sourceScores = uniqueSources.map((s) => SOURCE_RELIABILITY[s] ?? 70);
    const baseSourceReliability = sourceScores.length > 0 ? Math.max(...sourceScores) : 65;

    const directnessBonus = directObservation ? 4 : -18;
    const corroborationCount = Math.max(1, Number(independentSourceCount || uniqueSources.length || 1));
    // Duplicate same-source observations do not inflate score; only distinct independent sources add bonus
    const corroborationBonus = corroborationCount > 1 ? Math.min(12, (corroborationCount - 1) * 6) : 0;
    const conflictPenalty = hasConflict ? -20 : 0;
    const freshnessPenalty = isStale ? -12 : 0;

    const rawScore =
        baseSourceReliability +
        directnessBonus +
        corroborationBonus +
        conflictPenalty +
        freshnessPenalty +
        Number(baseAdjustment || 0);

    const score = Math.max(10, Math.min(100, Math.round(rawScore)));
    const label = classifyCorrelationConfidence(score, thresholds);

    return {
        score,
        label,
        breakdown: {
            baseSourceReliability,
            directObservation,
            directnessBonus,
            independentSourceCount: corroborationCount,
            corroborationBonus,
            conflictPenalty,
            freshnessPenalty,
            duplicateInflated: false,
        },
    };
}

module.exports = {
    DEFAULT_THRESHOLDS,
    SOURCE_RELIABILITY,
    classifyCorrelationConfidence,
    scoreRelationship,
};
