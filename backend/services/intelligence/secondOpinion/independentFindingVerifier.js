const { validateSingleFinding } = require("../../investigation/findings/findingValidator");
const { evaluateFindingEvidenceReliability, computeAgeDays } = require("./evidenceReliabilityEvaluator");

const VERDICTS = {
    SUPPORTED: "Supported",
    PARTIALLY_SUPPORTED: "Partially Supported",
    CONTRADICTED: "Contradicted",
    INSUFFICIENT_EVIDENCE: "Insufficient Evidence",
    UNABLE_TO_ASSESS: "Unable to Assess",
};

const ATTRIBUTION_CLAIM_PATTERN = /\b(apt\d*|threat actor|nation-state|attacker controlled|maliciously owned|confirmed attribution|same owner|compromised by)\b/i;
const PASSIVE_HEADER_OR_INFO_PATTERN = /\b(missing.*header|content-security-policy|hsts|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|server banner|version disclosure|robots\.txt|whois|metadata)\b/i;

/**
 * Deterministically challenge an existing finding against evidence reliability,
 * Phase 3 finding validation, cross-tool correlations, contradictions, and
 * optional semantic counter-evidence.
 */
function verifyFindingIndependently(finding, context = {}) {
    if (!finding || typeof finding !== "object" || !finding.title) {
        return {
            findingId: finding?.findingId || finding?.id || null,
            verdict: VERDICTS.UNABLE_TO_ASSESS,
            triggeredRules: [{ ruleId: "RULE_MALFORMED_FINDING", severity: "High", message: "Finding record is missing required title or structure." }],
            supportingEvidence: [],
            contradictoryEvidence: [],
            unsupportedClaims: [],
            missingEvidence: ["Valid finding structure and title."],
            reliabilityReport: evaluateFindingEvidenceReliability([]),
            corroboratingTools: [],
        };
    }

    const findingId = finding.findingId || finding.id || finding.title;
    const {
        investigationId = null,
        crossToolPairs = [],
        contradictions = [],
        semanticHits = [],
        referenceTime = new Date(),
    } = context;

    const linkedEvidence = Array.isArray(finding.linkedEvidence) ? finding.linkedEvidence : [];
    const textBlob = `${finding.title || ""} ${finding.description || ""}`;

    // Cross-tool corroboration for this finding's title/entities
    const matchingPairs = (crossToolPairs || []).filter(
        (p) =>
            p?.recordA?.payload?.findingId === findingId ||
            p?.recordB?.payload?.findingId === findingId ||
            p?.recordA?.title === finding.title ||
            p?.recordB?.title === finding.title
    );
    const corroboratingTools = Array.from(
        new Set(matchingPairs.flatMap((p) => p.sourceTools || []).filter(Boolean))
    );

    // Matching contradictions
    const matchingContradictions = (contradictions || []).filter(
        (c) =>
            c?.recordAId?.includes(findingId) ||
            c?.recordBId?.includes(findingId) ||
            (c?.attribute && textBlob.toLowerCase().includes(String(c.attribute).toLowerCase())) ||
            (c?.observationB && String(c.observationB).toLowerCase().includes(String(finding.title).toLowerCase()))
    );

    const conflictingEv = linkedEvidence.filter((e) => e?.verificationStatus === "Conflicting");
    const supportingEv = linkedEvidence.filter((e) => e?.verificationStatus !== "Conflicting");

    const reliabilityReport = evaluateFindingEvidenceReliability(linkedEvidence, {
        corroboratingToolsCount: Math.max(0, corroboratingTools.length - 1),
        hasContradiction: matchingContradictions.length > 0,
        referenceTime,
    });

    // Reuse Phase 3 validator
    const structuralValidation = validateSingleFinding(finding, {
        expectedInvestigationId: investigationId,
    });

    const triggeredRules = [];
    const unsupportedClaims = [];
    const missingEvidence = [];

    // 1. Missing or zero evidence
    if (reliabilityReport.uniqueEvidenceCount === 0) {
        triggeredRules.push({
            ruleId: "RULE_MISSING_EVIDENCE",
            severity: "High",
            message: "No verified supporting evidence records are linked to this finding.",
        });
        missingEvidence.push("At least one primary OSINT observation with source module and timestamp.");
    }

    // 2. Duplicate evidence inflation check
    if (reliabilityReport.duplicateEvidenceCount > 0) {
        triggeredRules.push({
            ruleId: "RULE_DUPLICATE_EVIDENCE_INFLATION",
            severity: "Medium",
            message: `${reliabilityReport.duplicateEvidenceCount} duplicate evidence record(s) detected and excluded from independent corroboration.`,
        });
    }

    // 3. Contradictory evidence check
    if (conflictingEv.length > 0 || matchingContradictions.length > 0) {
        triggeredRules.push({
            ruleId: "RULE_CONTRADICTORY_EVIDENCE",
            severity: "High",
            message: `${conflictingEv.length + matchingContradictions.length} contradictory observation(s) conflict with this finding.`,
        });
        missingEvidence.push("Independent tie-breaker observation to resolve conflicting records.");
    }

    // 4. Unsupported exploitation / CVE claims (reusing findingValidator errors)
    for (const errMsg of structuralValidation.validationErrors || []) {
        if (/Unsupported security conclusion|Unsupported CVE/i.test(errMsg)) {
            triggeredRules.push({
                ruleId: "RULE_UNSUPPORTED_EXPLOIT_CLAIM",
                severity: "High",
                message: errMsg,
            });
            unsupportedClaims.push(errMsg);
        }
    }

    // 5. Unsupported attribution / ownership assumptions
    if (ATTRIBUTION_CLAIM_PATTERN.test(textBlob)) {
        const msg = "Finding contains attribution or malicious-ownership phrasing not proven by passive OSINT indicators alone.";
        triggeredRules.push({
            ruleId: "RULE_UNSUPPORTED_ATTRIBUTION",
            severity: "High",
            message: msg,
        });
        unsupportedClaims.push(msg);
        missingEvidence.push("Verified ownership records or threat-intelligence attribution evidence.");
    }

    // 6. Overstated severity check
    if ((finding.severity === "Critical" || finding.severity === "High") && PASSIVE_HEADER_OR_INFO_PATTERN.test(textBlob)) {
        const msg = `Severity '${finding.severity}' appears overstated for passive configuration/header exposure without verified exploitability.`;
        triggeredRules.push({
            ruleId: "RULE_OVERSTATED_SEVERITY",
            severity: "Medium",
            message: msg,
        });
        unsupportedClaims.push(msg);
        missingEvidence.push("Active exploitability or impact verification.");
    }

    // 7. Stale evidence / missing provenance timestamps
    const timestamps = linkedEvidence.map((e) => e?.observedAt || e?.collectedAt).filter(Boolean);
    if (timestamps.length === 0 && linkedEvidence.length > 0) {
        triggeredRules.push({
            ruleId: "RULE_MISSING_PROVENANCE_TIMESTAMP",
            severity: "Low",
            message: "Linked evidence lacks observation/collection timestamps; freshness cannot be confirmed.",
        });
        missingEvidence.push("Timestamped evidence provenance.");
    } else if (timestamps.length > 0) {
        const freshness = computeAgeDays(timestamps, referenceTime);
        if (freshness.newestAgeDays !== null && freshness.newestAgeDays > 30) {
            triggeredRules.push({
                ruleId: "RULE_STALE_EVIDENCE",
                severity: "Medium",
                message: `Evidence is stale (${freshness.newestAgeDays} days old); target state may have changed.`,
            });
            missingEvidence.push("Fresh reconnaissance verification.");
        }
    }

    // 8. Insufficient cross-tool corroboration
    if (reliabilityReport.uniqueEvidenceCount > 0 && reliabilityReport.independentSourceCount < 2 && corroboratingTools.length < 2) {
        triggeredRules.push({
            ruleId: "RULE_SINGLE_SOURCE_CORROBORATION",
            severity: "Low",
            message: "Finding relies on a single source module without independent cross-tool corroboration.",
        });
        missingEvidence.push("Independent confirmation from a second OSINT tool or module.");
    }

    // Determine final deterministic verdict
    let verdict = VERDICTS.SUPPORTED;
    if (reliabilityReport.uniqueEvidenceCount === 0) {
        verdict = VERDICTS.INSUFFICIENT_EVIDENCE;
    } else if (conflictingEv.length > 0 || matchingContradictions.length > 0) {
        verdict = VERDICTS.CONTRADICTED;
    } else if (unsupportedClaims.length > 0 || triggeredRules.some((r) => r.ruleId === "RULE_STALE_EVIDENCE")) {
        verdict = VERDICTS.PARTIALLY_SUPPORTED;
    } else if (reliabilityReport.independentSourceCount < 2 && corroboratingTools.length < 2) {
        verdict = VERDICTS.PARTIALLY_SUPPORTED;
    }

    return {
        findingId,
        verdict,
        triggeredRules,
        supportingEvidence: supportingEv,
        contradictoryEvidence: [
            ...conflictingEv.map((e) => ({
                evidenceId: e.evidenceId || null,
                sourceModule: e.sourceModule || "Unknown",
                description: e.description || "Conflicting evidence",
            })),
            ...matchingContradictions.map((c) => ({
                evidenceId: c.contradictionId,
                sourceModule: `${c.sourceA} vs ${c.sourceB}`,
                description: c.explanation,
            })),
        ],
        semanticRelatedRecords: (semanticHits || []).slice(0, 5),
        unsupportedClaims,
        missingEvidence: Array.from(new Set(missingEvidence)),
        reliabilityReport,
        corroboratingTools,
        structuralValidation,
    };
}

module.exports = {
    VERDICTS,
    verifyFindingIndependently,
};
