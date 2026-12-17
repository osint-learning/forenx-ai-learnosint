const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");

function classifyStatement(kind, text, sourceRef = null) {
    return {
        classification: kind, // "OBSERVED_FACT" | "DETERMINISTIC_INFERENCE" | "AI_HYPOTHESIS"
        statement: String(text || "").trim(),
        sourceRef,
    };
}

function generateDeterministicAlternativeExplanations(finding = {}, verification = {}) {
    const alternatives = [];
    const text = `${finding.title || ""} ${finding.description || ""}`.toLowerCase();

    if (/header|csp|hsts|x-frame-options|x-content-type-options/.test(text)) {
        alternatives.push(
            classifyStatement(
                "DETERMINISTIC_INFERENCE",
                "Security headers may be injected upstream by a CDN, reverse proxy, or WAF not reflected in direct origin responses.",
                "RULE_ALT_UPSTREAM_PROXY"
            )
        );
    }

    if (/technology|banner|server|version|nginx|apache|iis/.test(text)) {
        alternatives.push(
            classifyStatement(
                "DETERMINISTIC_INFERENCE",
                "Software banners or technology fingerprints may be spoofed, masked by a proxy, or represent backported security patches without vulnerability.",
                "RULE_ALT_FINGERPRINT_AMBIGUITY"
            )
        );
    }

    if ((verification.reliabilityReport?.independentSourceCount || 0) <= 1) {
        alternatives.push(
            classifyStatement(
                "DETERMINISTIC_INFERENCE",
                "Observations originate from a single source module; an isolated scanner artifact or transient network state cannot be ruled out.",
                "RULE_ALT_SINGLE_SOURCE"
            )
        );
    }

    if ((verification.contradictoryEvidence || []).length > 0) {
        alternatives.push(
            classifyStatement(
                "DETERMINISTIC_INFERENCE",
                "Conflicting observations may reflect DNS round-robin rotation, load-balanced nodes, or target configuration changes between scan timestamps.",
                "RULE_ALT_TEMPORAL_OR_LB"
            )
        );
    }

    alternatives.push(
        classifyStatement(
            "DETERMINISTIC_INFERENCE",
            "Passive exposure or misconfiguration does not establish active exploitation or malicious adversary control.",
            "RULE_ALT_EXPOSURE_NOT_EXPLOIT"
        )
    );

    return alternatives;
}

function buildDeterministicXaiExplanation(finding = {}, verification = {}, confidenceAnalysis = {}) {
    const observedFacts = (verification.supportingEvidence || []).map((ev) =>
        classifyStatement(
            "OBSERVED_FACT",
            ev.description || `Evidence ${ev.evidenceId || ""} observed by ${ev.sourceModule || "Recon"}`,
            ev.evidenceId || ev.sourceModule || null
        )
    );

    const deterministicInferences = (verification.triggeredRules || []).map((r) =>
        classifyStatement("DETERMINISTIC_INFERENCE", r.message, r.ruleId)
    );

    const alternativeExplanations = generateDeterministicAlternativeExplanations(finding, verification);

    const recommendedNextSteps = [];
    if ((verification.missingEvidence || []).length > 0) {
        recommendedNextSteps.push(...verification.missingEvidence);
    }
    if ((verification.contradictoryEvidence || []).length > 0) {
        recommendedNextSteps.push("Re-verify conflicting attributes with timestamped independent lookups.");
    }
    if (recommendedNextSteps.length === 0) {
        recommendedNextSteps.push("Review supporting evidence provenance and record analyst validation decision.");
    }

    return {
        findingEvaluated: {
            findingId: verification.findingId,
            title: finding.title || "Untitled Finding",
            severity: finding.severity || null,
            category: finding.category || null,
        },
        validationOutcome: verification.verdict,
        supportingEvidence: verification.supportingEvidence || [],
        contradictoryEvidence: verification.contradictoryEvidence || [],
        evidenceReliabilityBreakdown: verification.reliabilityReport,
        rulesTriggered: verification.triggeredRules || [],
        confidenceAnalysis,
        missingEvidence: verification.missingEvidence || [],
        unsupportedClaims: verification.unsupportedClaims || [],
        observedFacts,
        deterministicInferences,
        alternativeExplanations,
        aiHypotheses: [],
        investigationLimitations: [
            "Second-opinion validation evaluates persisted investigation data only; no live active exploitation or external scans were executed.",
            ...(verification.reliabilityReport?.limitations || []),
        ],
        recommendedNextSteps: Array.from(new Set(recommendedNextSteps)),
        aiAssisted: false,
    };
}

/**
 * Generate structured XAI explanation + optional bounded qwen3:4b adversarial
 * second-opinion challenge with deterministic fallback.
 */
async function buildSecondOpinionXaiExplanation(finding = {}, verification = {}, confidenceAnalysis = {}, options = {}) {
    const base = buildDeterministicXaiExplanation(finding, verification, confidenceAnalysis);
    if (options.useAi !== true) {
        return {
            explanation: base,
            aiExecution: {
                provider: "deterministic",
                model: "none",
                status: "deterministic",
                fallbackUsed: true,
            },
        };
    }

    const compactContext = {
        title: sanitizeUntrustedOsintText(finding.title || "", 140),
        severity: finding.severity || null,
        verdict: verification.verdict,
        triggeredRules: (verification.triggeredRules || []).map((r) => r.ruleId),
        supportingEvidenceCount: (verification.supportingEvidence || []).length,
        contradictionsCount: (verification.contradictoryEvidence || []).length,
        unsupportedClaims: (verification.unsupportedClaims || []).slice(0, 3),
    };

    const validateSchema = (parsed) => {
        if (typeof parsed.challengeSummary !== "string" || !parsed.challengeSummary.trim()) {
            return "challengeSummary required";
        }
        if (!Array.isArray(parsed.alternativeHypotheses)) {
            return "alternativeHypotheses must be an array";
        }
        return true;
    };

    const res = await executeStructuredAiTask({
        taskName: "Phase5_Second_Opinion_XAI",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Act as an independent cybersecurity second-opinion reviewer. Challenge this finding objectively, propose plausible benign or alternative technical hypotheses, and never invent evidence or claim active exploitation.",
        untrustedContext: compactContext,
        schemaDescription:
            '{ "challengeSummary": "string", "alternativeHypotheses": ["string"], "additionalChecks": ["string"] }',
        validateSchema,
        fallbackFn: () => ({
            challengeSummary: "",
            alternativeHypotheses: [],
            additionalChecks: [],
        }),
        timeoutMs: options.timeoutMs || 12000,
        maxRetries: 0,
        numPredict: 260,
        cacheNamespace: options.skipCache ? null : "p5_second_opinion_xai",
        cacheKeyPayload: options.skipCache ? null : `${verification.findingId}:${verification.verdict}:${confidenceAnalysis.proposedSecondOpinionConfidence}`,
        askFn: options.askFn,
    });

    const aiHypotheses = res.aiGenerated && Array.isArray(res.data?.alternativeHypotheses)
        ? res.data.alternativeHypotheses
              .slice(0, 4)
              .map((h) => classifyStatement("AI_HYPOTHESIS", sanitizeUntrustedOsintText(h, 240), `ollama:${res.execution?.model || "qwen3:4b"}`))
        : [];

    const extraChecks = res.aiGenerated && Array.isArray(res.data?.additionalChecks)
        ? res.data.additionalChecks.slice(0, 3).map((c) => sanitizeUntrustedOsintText(c, 180)).filter(Boolean)
        : [];

    return {
        explanation: {
            ...base,
            aiChallengeSummary: res.aiGenerated ? sanitizeUntrustedOsintText(res.data.challengeSummary, 350) : null,
            aiHypotheses,
            recommendedNextSteps: Array.from(new Set([...base.recommendedNextSteps, ...extraChecks])),
            aiAssisted: Boolean(res.aiGenerated),
        },
        aiExecution: res.execution,
    };
}

module.exports = {
    classifyStatement,
    generateDeterministicAlternativeExplanations,
    buildDeterministicXaiExplanation,
    buildSecondOpinionXaiExplanation,
};
