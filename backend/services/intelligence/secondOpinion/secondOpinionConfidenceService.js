const { classifyFindingConfidence } = require("../../investigation/findings/findingConfidenceEngine");
const { VERDICTS } = require("./independentFindingVerifier");

function determineCorroborationStrength(independentSourceCount, corroboratingToolsCount) {
    const total = Math.max(Number(independentSourceCount) || 0, Number(corroboratingToolsCount) || 0);
    if (total >= 3) return { level: "Strong", bonus: 6 };
    if (total === 2) return { level: "Moderate", bonus: 2 };
    if (total === 1) return { level: "Weak", bonus: -6 };
    return { level: "None", bonus: -15 };
}

/**
 * Compute a transparent second-opinion confidence analysis without
 * ever modifying or overwriting the finding's original confidence.
 */
function analyzeSecondOpinionConfidence(finding = {}, verification = {}) {
    const originalConfidence =
        finding.confidence !== null &&
        finding.confidence !== undefined &&
        Number.isFinite(Number(finding.confidence))
            ? Number(finding.confidence)
            : null;

    const reliability = verification.reliabilityReport?.averageReliabilityScore ?? null;
    const independentSources = verification.reliabilityReport?.independentSourceCount ?? 0;
    const corroboratingToolsCount = (verification.corroboratingTools || []).length;
    const corroboration = determineCorroborationStrength(independentSources, corroboratingToolsCount);

    const contradictionsCount = (verification.contradictoryEvidence || []).length;
    const unsupportedCount = (verification.unsupportedClaims || []).length;
    const hasStaleRule = (verification.triggeredRules || []).some((r) => r.ruleId === "RULE_STALE_EVIDENCE");

    const contradictionImpact = contradictionsCount > 0 ? -Math.min(35, contradictionsCount * 15) : 0;
    const unsupportedPenalty = unsupportedCount > 0 ? -Math.min(25, unsupportedCount * 10) : 0;
    const stalePenalty = hasStaleRule ? -8 : 0;

    if (
        originalConfidence === null ||
        reliability === null ||
        verification.verdict === VERDICTS.UNABLE_TO_ASSESS
    ) {
        return {
            originalConfidence,
            originalConfidenceLabel: originalConfidence !== null ? classifyFindingConfidence(originalConfidence) : "Unavailable",
            evidenceReliability: reliability,
            evidenceReliabilityLabel: verification.reliabilityReport?.reliabilityLabel || "Unavailable",
            corroborationStrength: corroboration.level,
            contradictionImpact,
            proposedSecondOpinionConfidence: null,
            proposedConfidenceLabel: "Insufficient Data",
            confidenceDelta: null,
            recalibrationAvailable: false,
            recalibrationReasons: [
                "Insufficient evidence or missing original confidence prevents a defensible confidence recalibration.",
            ],
            formula: "Unavailable when originalConfidence or evidenceReliability is missing.",
        };
    }

    // Transparent weighted blend anchored to originalConfidence and evidenceReliability
    const baseBlend = Math.round(originalConfidence * 0.55 + reliability * 0.45);
    const adjustment = corroboration.bonus + contradictionImpact + unsupportedPenalty + stalePenalty;
    const proposed = Math.max(5, Math.min(98, baseBlend + adjustment));
    const delta = proposed - originalConfidence;

    const reasons = [];
    reasons.push(`Anchored blend: 55% original (${originalConfidence}%) + 45% evidence reliability (${reliability}%) = ${baseBlend}%.`);
    if (corroboration.bonus !== 0) {
        reasons.push(`Corroboration (${corroboration.level}): ${corroboration.bonus > 0 ? "+" : ""}${corroboration.bonus}%.`);
    }
    if (contradictionImpact < 0) {
        reasons.push(`Contradiction impact (${contradictionsCount} conflict(s)): ${contradictionImpact}%.`);
    }
    if (unsupportedPenalty < 0) {
        reasons.push(`Unsupported claims / severity check (${unsupportedCount}): ${unsupportedPenalty}%.`);
    }
    if (stalePenalty < 0) {
        reasons.push(`Stale evidence penalty (>30d): ${stalePenalty}%.`);
    }

    return {
        originalConfidence,
        originalConfidenceLabel: classifyFindingConfidence(originalConfidence),
        evidenceReliability: reliability,
        evidenceReliabilityLabel: verification.reliabilityReport?.reliabilityLabel || "Unavailable",
        corroborationStrength: corroboration.level,
        contradictionImpact,
        proposedSecondOpinionConfidence: proposed,
        proposedConfidenceLabel: classifyFindingConfidence(proposed),
        confidenceDelta: delta,
        recalibrationAvailable: true,
        recalibrationReasons: reasons,
        formula: "clamp(5, 98, round(original*0.55 + reliability*0.45) + corroborationBonus + contradictionImpact + unsupportedPenalty + stalePenalty)",
    };
}

module.exports = {
    determineCorroborationStrength,
    analyzeSecondOpinionConfidence,
};
