const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");
const { normalizeFindingText } = require("./duplicateDetector");

const SECURITY_SYNONYM_GROUPS = [
    ["csp", "content security policy", "script injection", "xss protection"],
    ["hsts", "strict transport security", "https enforcement", "ssl enforcement"],
    ["ssl", "tls", "certificate", "https", "x509"],
    ["dns", "nameserver", "ns", "mx", "spf", "dmarc", "mail server"],
    ["header", "headers", "x-frame-options", "clickjacking", "x-content-type-options"],
    ["technology", "framework", "server banner", "fingerprint", "version disclosure"],
];

function computeDeterministicSemanticSimilarity(recA, recB) {
    const textA = normalizeFindingText(`${recA?.title || ""} ${recA?.summary || ""}`);
    const textB = normalizeFindingText(`${recB?.title || ""} ${recB?.summary || ""}`);
    if (!textA || !textB) return { similarityScore: 0, matchedConcepts: [] };

    const tokensA = new Set(textA.split(" ").filter((t) => t.length > 2));
    const tokensB = new Set(textB.split(" ").filter((t) => t.length > 2));
    let intersection = 0;
    for (const t of tokensA) {
        if (tokensB.has(t)) intersection++;
    }
    const union = tokensA.size + tokensB.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;

    const matchedConcepts = [];
    for (const group of SECURITY_SYNONYM_GROUPS) {
        const hitA = group.some((kw) => textA.includes(kw));
        const hitB = group.some((kw) => textB.includes(kw));
        if (hitA && hitB) matchedConcepts.push(group[0]);
    }

    const bonus = matchedConcepts.length > 0 ? Math.min(35, matchedConcepts.length * 20) : 0;
    const score = Math.min(100, Math.round(jaccard * 100) + bonus);
    return { similarityScore: score, matchedConcepts };
}

function deterministicSemanticFallback(findingRecords = []) {
    const matches = [];
    const bounded = findingRecords.slice(0, 15);
    for (let i = 0; i < bounded.length; i++) {
        for (let j = i + 1; j < bounded.length; j++) {
            const a = bounded[i];
            const b = bounded[j];
            const { similarityScore, matchedConcepts } = computeDeterministicSemanticSimilarity(a, b);
            if (similarityScore >= 45) {
                matches.push({
                    recordAId: a.recordId,
                    recordBId: b.recordId,
                    originalTitleA: a.title,
                    originalTitleB: b.title,
                    similarityScore,
                    isVerifiedRelationship: false,
                    explanation:
                        matchedConcepts.length > 0
                            ? `Deterministic semantic match via shared security concepts (${matchedConcepts.join(", ")}); requires evidence verification.`
                            : `Deterministic lexical similarity (${similarityScore}%); does not prove a verified relationship.`,
                });
            }
        }
    }
    return { matches };
}

/**
 * Perform bounded AI-assisted semantic comparison of normalized findings
 * with strict schema validation and deterministic fallback.
 */
async function correlateFindingsSemantically(findingRecords = [], options = {}) {
    const bounded = (Array.isArray(findingRecords) ? findingRecords : []).slice(0, 15);
    if (bounded.length < 2) {
        return {
            matches: [],
            aiExecution: {
                provider: "deterministic",
                model: "none",
                status: "skipped",
                fallbackUsed: true,
                reason: "Fewer than 2 findings available for semantic comparison",
            },
        };
    }

    const compactFindings = bounded.map((f) => ({
        recordId: f.recordId,
        title: sanitizeUntrustedOsintText(f.title, 140),
        category: sanitizeUntrustedOsintText(f.payload?.category || "", 60),
        summary: sanitizeUntrustedOsintText(f.summary || "", 180),
        sourceModule: sanitizeUntrustedOsintText(f.provenance?.sourceModule || "", 60),
    }));

    const validIds = new Set(compactFindings.map((f) => f.recordId));

    const validateSchema = (parsed) => {
        if (!Array.isArray(parsed.matches)) return "matches must be an array";
        for (const m of parsed.matches) {
            if (!m || typeof m !== "object") return "each match must be an object";
            if (!validIds.has(m.recordAId) || !validIds.has(m.recordBId) || m.recordAId === m.recordBId) {
                return "match contains invalid or identical record IDs";
            }
            if (typeof m.similarityScore !== "number" || m.similarityScore < 0 || m.similarityScore > 100) {
                return "similarityScore must be a number between 0 and 100";
            }
            if (typeof m.explanation !== "string" || !m.explanation.trim()) {
                return "explanation is required";
            }
        }
        return true;
    };

    const result = await executeStructuredAiTask({
        taskName: "Phase2_Semantic_Finding_Correlation",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Compare these normalized OSINT findings and identify pairs that describe semantically similar underlying issues even if worded differently. Only suggest potential matches; never invent facts or claim verified attribution.",
        untrustedContext: { findings: compactFindings },
        schemaDescription:
            '{ "matches": [{ "recordAId": "string", "recordBId": "string", "similarityScore": 0-100, "explanation": "string" }] }',
        validateSchema,
        fallbackFn: () => deterministicSemanticFallback(bounded),
        timeoutMs: options.timeoutMs || 12000,
        maxRetries: options.maxRetries ?? 0,
        numPredict: 320,
        cacheNamespace: options.skipCache ? null : "p2_semantic_corr",
        cacheKeyPayload: options.skipCache ? null : compactFindings.map((f) => `${f.recordId}:${f.title}`),
        askFn: options.askFn,
    });

    const titleById = new Map(bounded.map((f) => [f.recordId, f.title]));
    const normalizedMatches = (result.data?.matches || []).map((m) => ({
        recordAId: m.recordAId,
        recordBId: m.recordBId,
        originalTitleA: titleById.get(m.recordAId) || m.recordAId,
        originalTitleB: titleById.get(m.recordBId) || m.recordBId,
        similarityScore: Math.round(Number(m.similarityScore || 0)),
        isVerifiedRelationship: false,
        aiSuggested: Boolean(result.aiGenerated),
        explanation: sanitizeUntrustedOsintText(m.explanation, 300),
    }));

    return {
        matches: normalizedMatches,
        aiExecution: result.execution,
    };
}

module.exports = {
    computeDeterministicSemanticSimilarity,
    deterministicSemanticFallback,
    correlateFindingsSemantically,
};
