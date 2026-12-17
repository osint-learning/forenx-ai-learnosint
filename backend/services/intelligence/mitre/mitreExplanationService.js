const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");

function buildDeterministicMitreExplanation(mapping = {}) {
    const supportingFindings = Array.isArray(mapping.supportingFindings) ? mapping.supportingFindings : [];
    const supportingEvidenceIds = Array.isArray(mapping.supportingEvidenceIds) ? mapping.supportingEvidenceIds : [];
    const missingEvidence = Array.isArray(mapping.missingEvidence) ? mapping.missingEvidence : [];
    const contradictions = Array.isArray(mapping.contradictions) ? mapping.contradictions : [];

    const confidenceLimitations = [
        "OSINT exposure or misconfiguration does not confirm active adversary execution of this technique.",
    ];
    if (supportingEvidenceIds.length === 0) {
        confidenceLimitations.push("No direct evidence catalog IDs are linked to this mapping.");
    }
    if (contradictions.length > 0) {
        confidenceLimitations.push(`${contradictions.length} contradictory observation(s) reduce mapping confidence.`);
    }

    return {
        whySuggested:
            mapping.rationale ||
            `Findings (${supportingFindings.map((f) => f.title).join(", ")}) exhibit behavioural indicators associated with ${mapping.techniqueId} (${mapping.techniqueName}).`,
        supportingFindings: supportingFindings.map((f) => ({ id: f.recordId, title: f.title })),
        supportingEvidenceIds,
        directlyObserved: mapping.observedBehaviour || "Technical surface observation recorded in ForenX.",
        inferredBehaviour: mapping.inferredBehaviour || "Potential adversary applicability inferred from exposed surface.",
        missingEvidence,
        contradictoryEvidence: contradictions.map((c) => c.explanation || c.attribute),
        confidenceLimitations,
        additionalEvidenceToValidate:
            missingEvidence.length > 0
                ? missingEvidence
                : ["Telemetry or logs confirming external adversary targeting against the observed surface."],
        aiGenerated: false,
    };
}

/**
 * Generate a structured explanation for a MITRE ATT&CK mapping using the
 * centralized AI layer with deterministic fallback.
 */
async function explainMitreMapping(mapping = {}, options = {}) {
    const deterministic = buildDeterministicMitreExplanation(mapping);
    if (options.useAi === false) {
        return {
            explanation: deterministic,
            aiExecution: {
                provider: "deterministic",
                model: "none",
                status: "deterministic",
                fallbackUsed: true,
            },
        };
    }

    const compactContext = {
        techniqueId: mapping.techniqueId,
        techniqueName: mapping.techniqueName,
        tactic: mapping.tacticName,
        findings: (mapping.supportingFindings || []).slice(0, 4).map((f) => sanitizeUntrustedOsintText(f.title, 100)),
        evidenceCount: (mapping.supportingEvidenceIds || []).length,
        validationStatus: mapping.validationStatus,
    };

    const validateSchema = (parsed) => {
        if (typeof parsed.whySuggested !== "string" || !parsed.whySuggested.trim()) return "whySuggested required";
        if (!Array.isArray(parsed.confidenceLimitations)) return "confidenceLimitations must be an array";
        return true;
    };

    const res = await executeStructuredAiTask({
        taskName: "Phase3_MITRE_Explanation",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Explain why this MITRE ATT&CK technique was suggested for the OSINT findings. Clearly state confidence limitations and never claim confirmed adversary activity.",
        untrustedContext: compactContext,
        schemaDescription: '{ "whySuggested": "string", "confidenceLimitations": ["string"] }',
        validateSchema,
        fallbackFn: () => ({
            whySuggested: deterministic.whySuggested,
            confidenceLimitations: deterministic.confidenceLimitations,
        }),
        timeoutMs: options.timeoutMs || 10000,
        maxRetries: options.maxRetries ?? 0,
        numPredict: 220,
        cacheNamespace: options.skipCache ? null : "p3_mitre_explain",
        cacheKeyPayload: options.skipCache ? null : `${mapping.mappingId}:${mapping.validationStatus}`,
        askFn: options.askFn,
    });

    return {
        explanation: {
            ...deterministic,
            whySuggested: sanitizeUntrustedOsintText(res.data?.whySuggested || deterministic.whySuggested, 350),
            confidenceLimitations:
                Array.isArray(res.data?.confidenceLimitations) && res.data.confidenceLimitations.length > 0
                    ? res.data.confidenceLimitations.map((c) => sanitizeUntrustedOsintText(c, 200))
                    : deterministic.confidenceLimitations,
            aiGenerated: Boolean(res.aiGenerated),
        },
        aiExecution: res.execution,
    };
}

module.exports = {
    buildDeterministicMitreExplanation,
    explainMitreMapping,
};
