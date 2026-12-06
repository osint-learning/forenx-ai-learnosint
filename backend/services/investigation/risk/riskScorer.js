const DEFAULT_RISK_WEIGHTS = {
    severity: 0.35,
    confidence: 0.25,
    exposure: 0.20,
    correlation: 0.10,
    evidenceQuality: 0.10,
};

function normalizeConfidenceValue(rawConf, evidenceQualityScore = 70) {
    if (typeof rawConf === "number" && Number.isFinite(rawConf)) {
        return Math.max(0, Math.min(100, Math.round(rawConf)));
    }
    const s = String(rawConf || "").trim().toLowerCase();
    if (s === "very high" || s === "confirmed") return 92;
    if (s === "high" || s === "probable") return 80;
    if (s === "moderate" || s === "possible") return 55;
    if (s === "low") return 30;
    return Math.max(30, Math.min(85, Math.round(evidenceQualityScore)));
}

function calculateRiskScore({
    severityEval,
    evidenceConfidence,
    exposureEval,
    correlationEval,
    evidenceQualityEval,
    weights = DEFAULT_RISK_WEIGHTS,
}) {
    if (!evidenceQualityEval?.isSufficient) {
        return {
            riskScore: null,
            insufficientEvidence: true,
            breakdown: null,
            weights: { ...DEFAULT_RISK_WEIGHTS, ...weights },
        };
    }

    const w = { ...DEFAULT_RISK_WEIGHTS, ...weights };
    const totalWeight = w.severity + w.confidence + w.exposure + w.correlation + w.evidenceQuality || 1;
    const nw = {
        severity: w.severity / totalWeight,
        confidence: w.confidence / totalWeight,
        exposure: w.exposure / totalWeight,
        correlation: w.correlation / totalWeight,
        evidenceQuality: w.evidenceQuality / totalWeight,
    };

    const sevContribution = severityEval.score * nw.severity;
    const confContribution = evidenceConfidence * nw.confidence;
    const expContribution = exposureEval.score * nw.exposure;
    const corrContribution = correlationEval.score * nw.correlation;
    const qualContribution = evidenceQualityEval.score * nw.evidenceQuality;

    let rawScore = sevContribution + confContribution + expContribution + corrContribution + qualContribution;

    // Safeguard: Informational observations (e.g. DNS resolution, tech fingerprinting) must not be inflated into Medium/High risk
    if (severityEval.isInformational) {
        rawScore = Math.min(rawScore, 25);
    }

    // Safeguard: Low-confidence (< 45) findings cannot exceed Medium ceiling unless severity is Critical
    if (evidenceConfidence < 45 && severityEval.label !== "Critical") {
        rawScore = Math.min(rawScore, 65);
    }

    const riskScore = Math.max(0, Math.min(100, Math.round(rawScore)));

    return {
        riskScore,
        insufficientEvidence: false,
        weights: nw,
        breakdown: {
            severityScore: severityEval.score,
            severityContribution: Number(sevContribution.toFixed(2)),
            confidenceScore: evidenceConfidence,
            confidenceContribution: Number(confContribution.toFixed(2)),
            exposureScore: exposureEval.score,
            exposureContribution: Number(expContribution.toFixed(2)),
            correlationScore: correlationEval.score,
            correlationContribution: Number(corrContribution.toFixed(2)),
            evidenceQualityScore: evidenceQualityEval.score,
            evidenceQualityContribution: Number(qualContribution.toFixed(2)),
            formula: "Risk = (Severity * w_sev) + (Confidence * w_conf) + (Exposure * w_exp) + (Correlation * w_corr) + (Quality * w_qual)",
        },
    };
}

module.exports = {
    DEFAULT_RISK_WEIGHTS,
    normalizeConfidenceValue,
    calculateRiskScore,
};
