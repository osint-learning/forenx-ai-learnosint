const InvestigationSemanticRecord = require("../../../models/InvestigationSemanticRecord");
const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");
const { embedText, cosineSimilarityPercent, getConfiguredEmbeddingModel } = require("./embeddingService");
const { indexInvestigationRecords } = require("./semanticIndexService");

const VALID_SEARCH_TYPES = new Set([
    "all",
    "exact",
    "semantic",
    "contextual",
    "entity",
    "evidence",
    "relationship",
]);

const EXACT_IDENTIFIER_REGEX = /\b(?:T\d{4}(?:\.\d{3})?|CVE-\d{4}-\d{4,}|(?:\d{1,3}\.){3}\d{1,3}|[a-f0-9]{32,64}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi;

function tokenizeQuery(q = "") {
    return Array.from(
        new Set(
            String(q || "")
                .toLowerCase()
                .replace(/[^a-z0-9._:-]/g, " ")
                .split(/\s+/)
                .filter((t) => t.length >= 2)
        )
    );
}

function extractExactIdentifiers(q = "") {
    const matches = String(q || "").match(EXACT_IDENTIFIER_REGEX) || [];
    return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

const DETERMINISTIC_CONCEPT_SYNONYMS = {
    exposed: ["open", "public", "external", "port", "service", "banner", "header"],
    outdated: ["deprecated", "version", "eol", "legacy", "expired", "disclosure"],
    certificate: ["ssl", "tls", "x509", "https", "issuer", "san"],
    mail: ["mx", "spf", "dmarc", "email", "smtp"],
    contradiction: ["conflict", "disputed", "mismatch", "contradicted"],
    attack: ["mitre", "technique", "tactic", "exploit", "t1190", "t1595"],
};

function deterministicQueryExpansion(query) {
    const tokens = tokenizeQuery(query);
    const expanded = new Set(tokens);
    for (const tok of tokens) {
        if (DETERMINISTIC_CONCEPT_SYNONYMS[tok]) {
            for (const syn of DETERMINISTIC_CONCEPT_SYNONYMS[tok]) expanded.add(syn);
        }
    }
    return {
        intentSummary: `Keyword & deterministic concept matching for "${sanitizeUntrustedOsintText(query, 120)}"`,
        expandedTerms: Array.from(expanded).slice(0, 15),
        aiInterpreted: false,
    };
}

async function interpretQueryWithAi(query, target, options = {}) {
    const fallback = deterministicQueryExpansion(query);
    if (options.useAiQueryInterpretation === false) {
        return { ...fallback, aiExecution: { fallbackUsed: true, status: "deterministic" } };
    }

    const res = await executeStructuredAiTask({
        taskName: "Phase4_Semantic_Query_Interpretation",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Extract concise OSINT search keywords and related technical terms for this investigation query. Do not invent findings or evidence.",
        untrustedContext: {
            query: sanitizeUntrustedOsintText(query, 240),
            target: sanitizeUntrustedOsintText(target || "", 120),
        },
        schemaDescription: '{ "intentSummary": "string", "expandedTerms": ["string"] }',
        validateSchema: (d) => typeof d.intentSummary === "string" && Array.isArray(d.expandedTerms),
        fallbackFn: () => ({ intentSummary: fallback.intentSummary, expandedTerms: fallback.expandedTerms }),
        timeoutMs: options.timeoutMs || 5000,
        maxRetries: 0,
        numPredict: 140,
        cacheNamespace: options.skipCache ? null : "p4_query_interp",
        cacheKeyPayload: options.skipCache ? null : `${target || ""}:${query}`,
        askFn: options.askFn,
    });

    const terms = Array.from(
        new Set([
            ...fallback.expandedTerms,
            ...(Array.isArray(res.data?.expandedTerms)
                ? res.data.expandedTerms.map((t) => sanitizeUntrustedOsintText(t, 40).toLowerCase()).filter(Boolean)
                : []),
        ])
    ).slice(0, 20);

    return {
        intentSummary: sanitizeUntrustedOsintText(res.data?.intentSummary || fallback.intentSummary, 200),
        expandedTerms: terms,
        aiInterpreted: Boolean(res.aiGenerated),
        aiExecution: res.execution,
    };
}

function buildExcerpt(text = "", terms = []) {
    const str = String(text || "");
    if (str.length <= 220) return str;
    const lower = str.toLowerCase();
    for (const term of terms) {
        const idx = lower.indexOf(term);
        if (idx >= 0) {
            const start = Math.max(0, idx - 60);
            const end = Math.min(str.length, start + 220);
            return (start > 0 ? "..." : "") + str.slice(start, end) + (end < str.length ? "..." : "");
        }
    }
    return str.slice(0, 220) + "...";
}

/**
 * Execute hybrid semantic + keyword + entity + contextual search strictly
 * scoped to a single owned investigation.
 */
async function searchInvestigationSemantics(investigation, options = {}) {
    const rawQuery = typeof options.query === "string" ? options.query.trim() : "";
    if (!rawQuery || rawQuery.length > 300) {
        const err = new Error("Search query must be a non-empty string up to 300 characters.");
        err.statusCode = 400;
        throw err;
    }

    const searchType = VALID_SEARCH_TYPES.has(String(options.searchType || "all").toLowerCase())
        ? String(options.searchType || "all").toLowerCase()
        : "all";
    const limit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 20));
    const sortBy = options.sortBy === "newest" ? "newest" : "relevance";
    const invId = investigation._id;

    // Ensure investigation is indexed if no records exist yet
    const existingCount = await InvestigationSemanticRecord.countDocuments({ investigationId: invId });
    if (existingCount === 0) {
        await indexInvestigationRecords(investigation, {
            embedFn: options.embedFn,
        });
    }

    // Build bounded DB query strictly scoped to investigationId
    const dbQuery = { investigationId: invId };
    if (options.recordType && options.recordType !== "All") {
        dbQuery.recordType = String(options.recordType);
    } else if (searchType === "entity") {
        dbQuery.recordType = { $in: ["entity", "domain_recon", "dns_analysis"] };
    } else if (searchType === "evidence") {
        dbQuery.recordType = { $in: ["evidence", "finding"] };
    } else if (searchType === "relationship") {
        dbQuery.recordType = { $in: ["relationship", "multi_tool_correlation", "mitre_mapping"] };
    }

    if (options.startDate || options.endDate) {
        dbQuery.sourceUpdatedAt = {};
        if (options.startDate) dbQuery.sourceUpdatedAt.$gte = new Date(options.startDate);
        if (options.endDate) dbQuery.sourceUpdatedAt.$lte = new Date(options.endDate);
    }

    const candidates = await InvestigationSemanticRecord.find(dbQuery)
        .limit(500)
        .lean();

    const activeModel = getConfiguredEmbeddingModel();
    const exactIdentifiers = extractExactIdentifiers(rawQuery);
    const baseTokens = tokenizeQuery(rawQuery);

    const [queryInterp, queryEmbed] = await Promise.all([
        interpretQueryWithAi(rawQuery, investigation.target, options),
        searchType === "exact"
            ? Promise.resolve({ available: false, embedding: null, embeddingModel: activeModel })
            : embedText(rawQuery, { model: activeModel, embedFn: options.embedFn, timeout: options.timeout }),
    ]);

    const searchTerms = Array.from(new Set([...baseTokens, ...(queryInterp.expandedTerms || [])]));
    const minConfidence = options.minConfidence !== undefined && options.minConfidence !== ""
        ? Number(options.minConfidence)
        : null;

    const scored = [];

    for (const rec of candidates) {
        const evidenceConfidence =
            rec.metadata?.confidenceScore !== undefined && rec.metadata?.confidenceScore !== null
                ? Number(rec.metadata.confidenceScore)
                : null;

        if (minConfidence !== null && Number.isFinite(minConfidence)) {
            if (evidenceConfidence === null || evidenceConfidence < minConfidence) continue;
        }

        const hay = `${rec.title} ${rec.searchableContent}`.toLowerCase();
        const recEntities = new Set((rec.entities || []).map((e) => String(e).toLowerCase()));

        // 1. Keyword & Exact Identifier Relevance
        const exactHits = exactIdentifiers.filter((id) => hay.includes(id) || recEntities.has(id));
        const baseTokenHits = baseTokens.filter((t) => hay.includes(t));
        const expandedHits = searchTerms.filter((t) => hay.includes(t));

        let keywordRelevance = 0;
        if (exactHits.length > 0) {
            keywordRelevance = Math.min(100, 75 + exactHits.length * 15);
        } else if (baseTokens.length > 0) {
            const baseRatio = baseTokenHits.length / baseTokens.length;
            const expRatio = searchTerms.length > 0 ? expandedHits.length / searchTerms.length : 0;
            keywordRelevance = Math.round(Math.min(100, baseRatio * 75 + expRatio * 25));
        }

        // 2. Entity Relevance
        const entityHits = searchTerms.filter((t) => recEntities.has(t));
        const entityRelevance = entityHits.length > 0
            ? Math.min(100, 50 + entityHits.length * 25)
            : 0;

        // 3. Semantic Similarity (strictly model & dimension verified)
        const semanticSimilarity =
            queryEmbed.available && rec.embedding
                ? cosineSimilarityPercent(
                      queryEmbed.embedding,
                      rec.embedding,
                      queryEmbed.embeddingModel,
                      rec.embeddingModel
                  )
                : null;

        // 4. Contextual Relevance
        let contextualRelevance = 0;
        if (searchType === "mitre" || (rec.recordType === "mitre_mapping" && hay.includes("mitre"))) {
            contextualRelevance += 30;
        }
        if (searchType === "contextual" && expandedHits.length > baseTokenHits.length) {
            contextualRelevance += 45;
        }
        if (rec.recordType === "finding" || rec.recordType === "evidence" || rec.recordType === "mitre_mapping") {
            contextualRelevance += 20;
        }
        contextualRelevance = Math.min(100, contextualRelevance);

        // 5. Final Retrieval Score (separate from evidenceConfidence)
        let finalScore;
        if (searchType === "exact") {
            finalScore = Math.round(keywordRelevance * 0.8 + entityRelevance * 0.2);
        } else if (semanticSimilarity !== null) {
            finalScore = Math.round(
                semanticSimilarity * 0.4 +
                keywordRelevance * 0.3 +
                entityRelevance * 0.15 +
                contextualRelevance * 0.15
            );
        } else {
            finalScore = Math.round(
                keywordRelevance * 0.55 +
                entityRelevance * 0.25 +
                contextualRelevance * 0.2
            );
        }

        // Filter out completely irrelevant hits; if user queried exact identifiers (IP/domain/CVE/email), require a lexical/entity hit
        const hasLexicalOrEntity = exactHits.length > 0 || baseTokenHits.length > 0 || expandedHits.length > 0 || entityHits.length > 0;
        const hasSignal = exactIdentifiers.length > 0
            ? hasLexicalOrEntity
            : (hasLexicalOrEntity || (semanticSimilarity !== null && semanticSimilarity >= 70));
        if (!hasSignal || finalScore < 15) continue;

        const reasons = [];
        if (exactHits.length > 0) reasons.push(`Exact identifier match (${exactHits.join(", ")})`);
        if (baseTokenHits.length > 0) reasons.push(`Matched keywords: ${baseTokenHits.slice(0, 4).join(", ")}`);
        if (entityHits.length > 0) reasons.push(`Entity match: ${entityHits.slice(0, 3).join(", ")}`);
        if (semanticSimilarity !== null) reasons.push(`Semantic vector similarity: ${semanticSimilarity}%`);
        if (reasons.length === 0) reasons.push("Contextual/concept match");

        scored.push({
            recordId: rec.recordId,
            recordType: rec.recordType,
            title: rec.title,
            excerpt: buildExcerpt(rec.searchableContent, searchTerms),
            entities: rec.entities || [],
            metadata: rec.metadata || {},
            provenance: rec.provenance || null,
            sourceUpdatedAt: rec.sourceUpdatedAt || null,
            indexedAt: rec.indexedAt || null,
            scores: {
                finalScore,
                semanticSimilarity,
                keywordRelevance,
                entityRelevance,
                contextualRelevance,
                evidenceConfidence,
            },
            matchExplanation: reasons.join(" • "),
            targetTab: rec.metadata?.targetTab || "findings",
            originalRecordId: rec.metadata?.originalRecordId || rec.recordId,
        });
    }

    scored.sort((a, b) => {
        if (sortBy === "newest") {
            const ta = a.sourceUpdatedAt ? Date.parse(a.sourceUpdatedAt) : 0;
            const tb = b.sourceUpdatedAt ? Date.parse(b.sourceUpdatedAt) : 0;
            return tb - ta || b.scores.finalScore - a.scores.finalScore;
        }
        return b.scores.finalScore - a.scores.finalScore;
    });

    return {
        investigationId: String(invId),
        query: rawQuery,
        searchType,
        sortBy,
        totalCandidatesEvaluated: candidates.length,
        totalMatches: scored.length,
        results: scored.slice(0, limit),
        queryInterpretation: {
            intentSummary: queryInterp.intentSummary,
            expandedTerms: queryInterp.expandedTerms,
            aiInterpreted: queryInterp.aiInterpreted,
        },
        retrievalMode: queryEmbed.available ? "hybrid_vector_and_keyword" : "deterministic_keyword_fallback",
        embeddingModel: activeModel,
        embeddingsAvailable: Boolean(queryEmbed.available),
        searchedAt: new Date().toISOString(),
    };
}

module.exports = {
    VALID_SEARCH_TYPES,
    tokenizeQuery,
    extractExactIdentifiers,
    searchInvestigationSemantics,
};
