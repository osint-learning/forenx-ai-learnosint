const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");

function buildDeterministicCorrelationExplanation(correlation = {}) {
    const tools = Array.isArray(correlation.sourceTools) ? correlation.sourceTools : [];
    const supporting = Array.isArray(correlation.supportingEvidenceReferences) ? correlation.supportingEvidenceReferences : [];
    const conflicting = Array.isArray(correlation.conflictingEvidenceReferences) ? correlation.conflictingEvidenceReferences : [];
    const indicators = Array.isArray(correlation.sharedIndicators) ? correlation.sharedIndicators : [];

    const directlyObserved = [];
    if (indicators.length > 0) {
        directlyObserved.push(`Shared technical indicators: ${indicators.slice(0, 6).join(", ")}`);
    }
    if (supporting.length > 0) {
        directlyObserved.push(`${supporting.length} supporting evidence reference(s) across ${tools.length || 1} tool(s).`);
    }

    const inferred = [
        correlation.observationClassification === "Inferred"
            ? "Connection is inferred from shared technical attributes or semantic similarity."
            : "Cross-tool contextual relationship derived from correlated indicators.",
        "Shared infrastructure or indicators do not prove common ownership or malicious activity.",
    ];

    const missingInformation = [];
    if (supporting.length === 0) missingInformation.push("No explicit supporting evidence references linked.");
    if (correlation.aiSemanticSimilarity === null || correlation.aiSemanticSimilarity === undefined) {
        missingInformation.push("AI semantic similarity score unavailable.");
    }

    const confidenceLimitations = [];
    if (conflicting.length > 0) {
        confidenceLimitations.push(`${conflicting.length} conflicting evidence reference(s) reduce confidence.`);
    }
    if (correlation.deterministicScore !== null && correlation.deterministicScore < 70) {
        confidenceLimitations.push("Moderate/low deterministic correlation score; requires analyst review.");
    }

    return {
        summary: `${correlation.correlationType || "Cross-tool correlation"} between ${correlation.relatedFindingReferences?.map((f) => f.title).join(" and ") || "related records"}.`,
        relatedFindingReferences: correlation.relatedFindingReferences || [],
        sourceToolsInvolved: tools,
        supportingEvidence: supporting,
        conflictingEvidence: conflicting,
        whyRelated:
            indicators.length > 0
                ? `Records share indicator(s): ${indicators.slice(0, 5).join(", ")}.`
                : "Records share contextual or semantic attributes across tools.",
        directlyObserved,
        inferred,
        missingInformation,
        confidenceLimitations,
        aiGenerated: false,
    };
}

/**
 * Generate a structured correlation explanation using the Phase 1 AI layer
 * with strict schema validation and deterministic fallback.
 */
async function explainMultiToolCorrelation(correlation = {}, options = {}) {
    const deterministic = buildDeterministicCorrelationExplanation(correlation);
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
        correlationType: sanitizeUntrustedOsintText(correlation.correlationType || "", 80),
        sourceTools: (correlation.sourceTools || []).slice(0, 6).map((t) => sanitizeUntrustedOsintText(t, 60)),
        sharedIndicators: (correlation.sharedIndicators || []).slice(0, 8).map((i) => sanitizeUntrustedOsintText(i, 80)),
        findings: (correlation.relatedFindingReferences || []).slice(0, 4).map((f) => ({
            id: f.id,
            title: sanitizeUntrustedOsintText(f.title, 120),
        })),
        supportingCount: (correlation.supportingEvidenceReferences || []).length,
        conflictingCount: (correlation.conflictingEvidenceReferences || []).length,
        deterministicScore: correlation.deterministicScore,
    };

    const validateSchema = (parsed) => {
        if (typeof parsed.summary !== "string" || !parsed.summary.trim()) return "summary required";
        if (typeof parsed.whyRelated !== "string" || !parsed.whyRelated.trim()) return "whyRelated required";
        if (!Array.isArray(parsed.confidenceLimitations)) return "confidenceLimitations must be an array";
        return true;
    };

    const res = await executeStructuredAiTask({
        taskName: "Phase2_Correlation_Explanation",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Explain why these OSINT records may be related based strictly on the provided context. Never invent evidence, never claim common ownership without proof, and clearly note confidence limitations.",
        untrustedContext: compactContext,
        schemaDescription:
            '{ "summary": "string", "whyRelated": "string", "confidenceLimitations": ["string"] }',
        validateSchema,
        fallbackFn: () => ({
            summary: deterministic.summary,
            whyRelated: deterministic.whyRelated,
            confidenceLimitations: deterministic.confidenceLimitations,
        }),
        timeoutMs: options.timeoutMs || 10000,
        maxRetries: options.maxRetries ?? 0,
        numPredict: 240,
        cacheNamespace: options.skipCache ? null : "p2_corr_explain",
        cacheKeyPayload: options.skipCache ? null : correlation.correlationId,
        askFn: options.askFn,
    });

    return {
        explanation: {
            ...deterministic,
            summary: sanitizeUntrustedOsintText(res.data?.summary || deterministic.summary, 350),
            whyRelated: sanitizeUntrustedOsintText(res.data?.whyRelated || deterministic.whyRelated, 350),
            confidenceLimitations: Array.isArray(res.data?.confidenceLimitations) && res.data.confidenceLimitations.length > 0
                ? res.data.confidenceLimitations.map((c) => sanitizeUntrustedOsintText(c, 200))
                : deterministic.confidenceLimitations,
            aiGenerated: Boolean(res.aiGenerated),
        },
        aiExecution: res.execution,
    };
}

module.exports = {
    buildDeterministicCorrelationExplanation,
    explainMultiToolCorrelation,
};
