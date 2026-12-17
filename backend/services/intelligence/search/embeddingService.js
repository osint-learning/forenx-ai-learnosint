const {
    generateOllamaEmbedding,
    checkOllamaAvailability,
    getAiConfiguration,
} = require("../../ai/ollamaService");
const { redactSecretsForAi, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");

function getConfiguredEmbeddingModel() {
    return getAiConfiguration().embedModel || "nomic-embed-text";
}

/**
 * Verify Ollama availability and whether the configured embedding model is installed.
 */
async function checkEmbeddingModelStatus(options = {}) {
    const model = options.model || getConfiguredEmbeddingModel();
    const status = await checkOllamaAvailability({ model, timeout: options.timeout || 2500 });
    return {
        available: status.available && status.modelAvailable,
        ollamaReachable: status.available,
        model,
        modelInstalled: status.modelAvailable,
        checkedAt: status.checkedAt,
        errorCategory: status.errorCategory,
        message: status.message || null,
    };
}

/**
 * Generate a single sanitized embedding vector or return null on offline/error.
 */
async function embedText(text, options = {}) {
    const embedFn = options.embedFn || generateOllamaEmbedding;
    const model = options.model || getConfiguredEmbeddingModel();
    const cleanText = sanitizeUntrustedOsintText(redactSecretsForAi(String(text || "")), 2500);
    if (!cleanText) {
        return { embedding: null, embeddingModel: model, embeddingDimensions: null, available: false };
    }

    const res = await embedFn(cleanText, { model, timeout: options.timeout || 20000 });
    if (!res || !res.success || !Array.isArray(res.embedding) || res.embedding.length === 0) {
        return {
            embedding: null,
            embeddingModel: model,
            embeddingDimensions: null,
            available: false,
            error: res?.message || "Embedding unavailable",
        };
    }

    return {
        embedding: res.embedding,
        embeddingModel: res.model || model,
        embeddingDimensions: res.embedding.length,
        available: true,
    };
}

/**
 * Generate embeddings in bounded batches without failing if Ollama is offline.
 */
async function embedTextsBatch(texts = [], options = {}) {
    const list = Array.isArray(texts) ? texts : [];
    const batchSize = Math.min(10, Math.max(1, Number(options.batchSize) || 4));
    const results = [];
    let abortOnOffline = false;

    for (let i = 0; i < list.length; i += batchSize) {
        const slice = list.slice(i, i + batchSize);
        if (abortOnOffline) {
            for (let j = 0; j < slice.length; j++) {
                results.push({ embedding: null, embeddingModel: getConfiguredEmbeddingModel(), embeddingDimensions: null, available: false });
            }
            continue;
        }
        const batchOut = await Promise.all(slice.map((t) => embedText(t, options)));
        // If every item in the first batch failed due to offline Ollama, short-circuit remaining batches
        if (batchOut.every((r) => !r.available)) {
            abortOnOffline = true;
        }
        results.push(...batchOut);
    }

    return results;
}

/**
 * Compute cosine similarity (0..100) only when vectors have matching
 * dimensions and compatible embedding models.
 */
function cosineSimilarityPercent(vecA, vecB, modelA = null, modelB = null) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB)) return null;
    if (vecA.length === 0 || vecA.length !== vecB.length) return null;
    if (modelA && modelB && modelA !== modelB) return null;

    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        const a = Number(vecA[i]);
        const b = Number(vecB[i]);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        dot += a * b;
        normA += a * a;
        normB += b * b;
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    if (denom <= 0) return 0;
    const raw = dot / denom;
    return Math.max(0, Math.min(100, Math.round(((raw + 1) / 2) * 100)));
}

module.exports = {
    getConfiguredEmbeddingModel,
    checkEmbeddingModelStatus,
    embedText,
    embedTextsBatch,
    cosineSimilarityPercent,
};
