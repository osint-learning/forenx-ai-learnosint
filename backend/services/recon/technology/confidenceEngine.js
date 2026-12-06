/**
 * Confidence thresholds:
 * 90-100: Confirmed
 * 70-89: Probable
 * 40-69: Possible
 * < 40: Do not report as a detected technology
 */
const MIN_REPORTABLE_CONFIDENCE = 40;

function classifyConfidenceStatus(score) {
    const num = Number(score || 0);
    if (num >= 90) return "Confirmed";
    if (num >= 70) return "Probable";
    if (num >= MIN_REPORTABLE_CONFIDENCE) return "Possible";
    return "Insufficient";
}

function getBaseScoreBySignal(detectedBy, signalStrength = "medium") {
    const strength = String(signalStrength || "medium").toLowerCase();
    if (strength === "weak") {
        switch (detectedBy) {
            case "Header":
                return 55;
            case "Cookie":
                return 52;
            case "HTML":
            case "Meta Tag":
                return 45;
            default:
                return 42;
        }
    }

    if (strength === "strong") {
        switch (detectedBy) {
            case "Header":
            case "Meta Tag":
                return 92;
            case "Cookie":
                return 90;
            case "Script":
            case "HTML":
            case "Stylesheet":
            case "CSS":
                return 86;
            default:
                return 82;
        }
    }

    // medium strength
    switch (detectedBy) {
        case "Header":
            return 84;
        case "Cookie":
        case "Meta Tag":
            return 80;
        case "Script":
            return 76;
        case "Stylesheet":
        case "CSS":
            return 74;
        case "HTML":
            return 72;
        default:
            return 65;
    }
}

const calculateConfidence = (technology = {}) => {
    const signalCount = Math.max(1, Number(technology.signalCount || 1));
    const evidenceCount = Math.max(1, Number(technology.evidenceCount || 1));
    const strength = technology.signalStrength || "medium";
    const conflictPenalty = Math.max(0, Number(technology.conflictPenalty || 0));

    if (technology.ambiguous && signalCount === 1) {
        return 35;
    }

    let score = getBaseScoreBySignal(technology.detectedBy, strength);

    // Multiple independent signals boost confidence meaningfully
    if (signalCount > 1) {
        const boost = strength === "weak" ? (signalCount - 1) * 14 : (signalCount - 1) * 8;
        score = Math.min(99, score + boost);
    } else if (strength === "strong" && evidenceCount > 1) {
        score = Math.min(96, score + (evidenceCount - 1) * 4);
    }

    if (conflictPenalty > 0) {
        score = Math.max(0, score - conflictPenalty);
    }

    return Math.max(0, Math.min(100, Math.round(score)));
};

module.exports = {
    calculateConfidence,
    classifyConfidenceStatus,
    MIN_REPORTABLE_CONFIDENCE,
};
