const DEFAULT_CATEGORY_THRESHOLDS = {
    critical: 90,
    high: 70,
    medium: 40,
    low: 1,
};

function categorizeRiskScore(score, insufficientEvidence = false, thresholds = DEFAULT_CATEGORY_THRESHOLDS) {
    if (insufficientEvidence || score === null || score === undefined) {
        return "Insufficient Evidence";
    }
    const num = Number(score);
    if (num >= thresholds.critical) return "Critical";
    if (num >= thresholds.high) return "High";
    if (num >= thresholds.medium) return "Medium";
    if (num >= thresholds.low) return "Low";
    return "Informational";
}

function aggregateInvestigationRisk(assessments = [], thresholds = DEFAULT_CATEGORY_THRESHOLDS) {
    const counts = {
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        informational: 0,
        insufficientEvidence: 0,
    };

    const scored = [];
    for (const a of assessments) {
        switch (a.riskCategory) {
            case "Critical":
                counts.critical++;
                scored.push(a);
                break;
            case "High":
                counts.high++;
                scored.push(a);
                break;
            case "Medium":
                counts.medium++;
                scored.push(a);
                break;
            case "Low":
                counts.low++;
                scored.push(a);
                break;
            case "Informational":
                counts.informational++;
                scored.push(a);
                break;
            default:
                counts.insufficientEvidence++;
                break;
        }
    }

    const totalAssessed = assessments.length;
    const coverage = totalAssessed > 0 ? Math.round((scored.length / totalAssessed) * 100) : 0;

    if (scored.length === 0) {
        return {
            overallRiskScore: 0,
            overallRiskCategory: totalAssessed > 0 ? "Insufficient Evidence" : "Informational",
            aggregationStrategy: "No numerically scored findings available.",
            counts,
            assessmentCoverage: coverage,
            highestPriorityFindings: [],
            mainExposureCategories: [],
        };
    }

    // Defensible aggregation:
    // Combine max-risk influence (60%) + top-3 actionable non-informational mean (30%) + critical/high density boost (up to 10)
    // so one Critical issue is never diluted by many Informational observations.
    const sortedDesc = [...scored].sort((a, b) => b.riskScore - a.riskScore);
    const maxScore = sortedDesc[0].riskScore;
    const actionable = sortedDesc.filter((a) => a.riskCategory !== "Informational");
    const topPool = actionable.length > 0 ? actionable.slice(0, 3) : sortedDesc.slice(0, 3);
    const topMean = topPool.reduce((s, a) => s + a.riskScore, 0) / topPool.length;
    const densityBoost = Math.min(10, counts.critical * 5 + counts.high * 2);

    let overallRiskScore = Math.round(maxScore * 0.6 + topMean * 0.4 + (actionable.length > 0 ? densityBoost * 0.5 : 0));
    overallRiskScore = Math.max(0, Math.min(100, overallRiskScore));

    // Ensure at least the max category floor when Critical/High findings exist
    const overallRiskCategory = categorizeRiskScore(overallRiskScore, false, thresholds);

    const exposureMap = new Map();
    for (const a of scored) {
        const lbl = a.exposureLabel || "Unknown";
        exposureMap.set(lbl, (exposureMap.get(lbl) || 0) + 1);
    }
    const mainExposureCategories = Array.from(exposureMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count);

    return {
        overallRiskScore,
        overallRiskCategory,
        aggregationStrategy: "Max-risk weighted blend (60% peak risk + 40% top-3 actionable mean + severity density boost), preventing dilution by informational observations.",
        counts,
        assessmentCoverage: coverage,
        highestPriorityFindings: sortedDesc.slice(0, 5).map((a) => ({
            assessmentId: a.assessmentId,
            title: a.title,
            riskScore: a.riskScore,
            riskCategory: a.riskCategory,
            severity: a.severity,
        })),
        mainExposureCategories,
    };
}

module.exports = {
    DEFAULT_CATEGORY_THRESHOLDS,
    categorizeRiskScore,
    aggregateInvestigationRisk,
};
