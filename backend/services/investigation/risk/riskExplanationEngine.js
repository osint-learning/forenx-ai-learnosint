function buildRiskExplanation({
    finding,
    severityEval,
    evidenceConfidence,
    exposureEval,
    correlationEval,
    evidenceQualityEval,
    scoringResult,
    riskCategory,
}) {
    const title = finding.title || "Observation";
    const sources = evidenceQualityEval.uniqueSources.length
        ? evidenceQualityEval.uniqueSources.join(", ")
        : "Investigation Record";
    const evidenceSample = evidenceQualityEval.uniqueEvidences.slice(0, 2).join(" ; ") || "No direct evidence recorded";

    if (scoringResult.insufficientEvidence) {
        return {
            summary: `${title} could not be numerically scored because supporting evidence is insufficient.`,
            increasingFactors: [],
            reducingFactors: ["Missing or incomplete supporting evidence."],
            missingEvidence: ["Concrete HTTP header, DNS record, certificate, or verified tool output supporting this claim."],
            limitations: ["Passive OSINT cannot confirm issues without verifiable response evidence."],
        };
    }

    const increasingFactors = [];
    const reducingFactors = [];
    const missingEvidence = [];

    if (severityEval.score >= 80) {
        increasingFactors.push(`${severityEval.label} security severity (${severityEval.score}/100)`);
    } else if (severityEval.isInformational) {
        reducingFactors.push("Informational observation (score capped to prevent false risk inflation)");
    }

    if (exposureEval.score >= 65) {
        increasingFactors.push(`${exposureEval.label} exposure (${exposureEval.score}/100)`);
    } else {
        reducingFactors.push(`${exposureEval.label} exposure (${exposureEval.score}/100)`);
    }

    if (evidenceConfidence >= 70) {
        increasingFactors.push(`Strong evidence confidence (${evidenceConfidence}%)`);
    } else {
        reducingFactors.push(`Moderate/low evidence confidence (${evidenceConfidence}%)`);
    }

    if (correlationEval.relatedRelationships.length > 0) {
        increasingFactors.push(
            `Supported by ${correlationEval.relatedRelationships.length} OSINT correlation relationship(s)`
        );
    } else {
        missingEvidence.push("Cross-module OSINT relationship corroboration");
    }

    if (evidenceQualityEval.hasConflict) {
        reducingFactors.push("Conflicting evidence signals reduced evidence quality");
    }
    if (evidenceQualityEval.isStale) {
        reducingFactors.push("Observed evidence is older than 30 days (freshness penalty applied)");
    }

    const summary =
        `${title} was assessed as ${riskCategory} (${scoringResult.riskScore}/100) based on ${sources}. ` +
        `Evidence observed: ${evidenceSample}. ` +
        `This passive assessment reflects potential exposure and evidence strength rather than confirmed exploitation.`;

    return {
        summary,
        increasingFactors,
        reducingFactors,
        missingEvidence,
        limitations: [
            "Assessment is derived strictly from passive OSINT evidence stored in the investigation.",
            "No active exploitation, intrusive scanning, or internal access verification was performed.",
        ],
    };
}

module.exports = {
    buildRiskExplanation,
};
