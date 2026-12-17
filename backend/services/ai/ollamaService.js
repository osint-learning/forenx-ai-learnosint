const axios = require("axios");

/*
|--------------------------------------------------------------------------
| Ollama Configuration
|--------------------------------------------------------------------------
*/

const rawOllamaUrl = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OLLAMA_URL = rawOllamaUrl.replace("localhost", "127.0.0.1");

const OLLAMA_MODEL =
    process.env.OLLAMA_MODEL || "qwen3:4b";

const OLLAMA_EMBED_MODEL =
    process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text";

/*
|--------------------------------------------------------------------------
| ForenX AI System Prompt
|--------------------------------------------------------------------------
|
| Used by deep reasoning AI requests.
|
*/

const FORENX_SYSTEM_PROMPT = `
You are ForenX AI, an educational AI assistant specialized in Open Source Intelligence (OSINT), cybersecurity investigation, digital forensics, and OSINT education.
Provide accurate explanations of OSINT concepts, evidence-based analysis, and concise technical guidance.
Never fabricate tools, commands, or investigation results.
Provide direct educational answers immediately without exposing internal reasoning or thinking traces.
`;

/*
|--------------------------------------------------------------------------
| Lightweight Recommendation & Task System Prompt
|--------------------------------------------------------------------------
|
| Optimized for rapid inference, tool recommendations, and structured JSON.
|
*/

const RECOMMENDATION_SYSTEM_PROMPT = `You are ForenX AI, an OSINT investigation and learning assistant. Recommend relevant tools, commands, and structured insights for cybersecurity students. Use ONLY available tools. Never invent commands or fabricate results. Return concise, grounded output without reasoning preambles.`;

/*
|--------------------------------------------------------------------------
| Normalize Ollama AI Response
|--------------------------------------------------------------------------
|
| Robust shared normalization to ensure that ONLY the final user-facing answer
| is returned. Excludes thinking, reasoning, and internal analysis traces.
|
*/

const normalizeAiResponse = (raw) => {
    if (!raw) return "";

    // 1. Prioritize message.content, explicitly ignoring any message.thinking or reasoning fields
    let content = "";
    if (typeof raw === "object" && raw !== null) {
        content = raw.content || raw.response || "";
    } else if (typeof raw === "string") {
        content = raw;
    }

    if (!content || typeof content !== "string") {
        return "";
    }

    let text = content;

    // 2. Strip complete <think>...</think> blocks
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, "");

    // 3. Handle cases where the opening <think> was injected in the model template,
    // so the content begins with reasoning thoughts and ends with </think>
    if (text.includes("</think>")) {
        const parts = text.split(/<\/think>/i);
        text = parts[parts.length - 1];
    }

    // 4. Handle unclosed <think> tag if output was truncated mid-thought
    text = text.replace(/<think>[\s\S]*/gi, "");

    // 5. Clean any residual thinking prefixes if present at start
    text = text.replace(/^(?:thinking process|let me think|internal reasoning|internal analysis):?\s*/i, "");

    return text.trim();
};

/*
|--------------------------------------------------------------------------
| Ask Ollama (Optimized with Keep-Alive, Concise Prompts, & Task Telemetry)
|--------------------------------------------------------------------------
*/

const askOllama = async (
    prompt,
    context = null,
    options = {}
) => {
    const startTime = Date.now();
    try {
        const userMessage = context
            ? `Investigation Context:\n${typeof context === "string" ? context : JSON.stringify(context, null, 2)}\n\nUser Request:\n${prompt}`
            : prompt;

        // Dynamic system prompt: custom override > lightweight concise > full prompt
        const systemPrompt = options.systemPrompt
            || (options.lightweight ? RECOMMENDATION_SYSTEM_PROMPT : FORENX_SYSTEM_PROMPT);

        const response = await axios.post(
            `${OLLAMA_URL}/api/chat`,
            {
                model: OLLAMA_MODEL,

                // Keep model loaded in VRAM/memory for 30m between queries to eliminate reload latency
                keep_alive: options.keepAlive || "30m",

                messages: [
                    {
                        role: "system",
                        content: systemPrompt.trim(),
                    },
                    {
                        role: "user",
                        content: userMessage.trim(),
                    },
                ],

                think: false,
                stream: false,

                format: options.format || undefined,

                options: {
                    num_predict: options.numPredict || (options.format === "json" ? 250 : 750),
                    temperature: options.temperature ?? 0.1,
                },
            },
            {
                timeout: options.timeout || 120000,
            }
        );

        // Structured extraction: explicitly use message.content, ignoring message.thinking
        const rawMessage = response.data?.message;
        const finalAnswer = normalizeAiResponse(rawMessage || response.data?.response);

        const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
        if (options.taskName) {
            console.log(`[AI] ${options.taskName}: ${durationSec}s`);
        }

        return {
            success: true,
            model: response.data?.model || OLLAMA_MODEL,
            response: finalAnswer,
            createdAt:
                response.data?.created_at ||
                new Date().toISOString(),
        };

    } catch (error) {
        const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
        if (options.taskName) {
            console.warn(`[AI] ${options.taskName} failed (${durationSec}s): ${error.message}`);
        }

        return {
            success: false,
            message:
                error.response?.data?.error ||
                error.message ||
                "Unable to connect to Ollama.",
        };
    }
};

function getAiConfiguration() {
    return {
        provider: "ollama",
        baseUrl: OLLAMA_URL,
        model: OLLAMA_MODEL,
        embedModel: OLLAMA_EMBED_MODEL,
    };
}

async function generateOllamaEmbedding(text, options = {}) {
    const startTime = Date.now();
    const model = options.model || OLLAMA_EMBED_MODEL;
    const timeout = Number(options.timeout) > 0 ? Number(options.timeout) : 8000;
    const input = typeof text === "string" ? text.trim().slice(0, 3000) : "";

    if (!input) {
        return { success: false, message: "Empty text for embedding", model };
    }

    try {
        // Prefer modern Ollama /api/embed endpoint
        const res = await axios.post(
            `${OLLAMA_URL}/api/embed`,
            { model, input },
            { timeout }
        );
        const vec = Array.isArray(res.data?.embeddings?.[0])
            ? res.data.embeddings[0]
            : (Array.isArray(res.data?.embedding) ? res.data.embedding : null);

        if (!Array.isArray(vec) || vec.length === 0 || !vec.every((n) => typeof n === "number" && Number.isFinite(n))) {
            return { success: false, message: "Invalid embedding vector returned by Ollama", model };
        }

        return {
            success: true,
            model: res.data?.model || model,
            embedding: vec,
            dimensions: vec.length,
            durationMs: Date.now() - startTime,
        };
    } catch (error) {
        // Fallback to legacy /api/embeddings if /api/embed returns 404
        if (error.response?.status === 404) {
            try {
                const legacy = await axios.post(
                    `${OLLAMA_URL}/api/embeddings`,
                    { model, prompt: input },
                    { timeout }
                );
                const vec = Array.isArray(legacy.data?.embedding) ? legacy.data.embedding : null;
                if (Array.isArray(vec) && vec.length > 0) {
                    return {
                        success: true,
                        model,
                        embedding: vec,
                        dimensions: vec.length,
                        durationMs: Date.now() - startTime,
                    };
                }
            } catch (legacyErr) {
                return {
                    success: false,
                    model,
                    message: legacyErr.response?.data?.error || legacyErr.message || "Embedding generation failed",
                };
            }
        }
        return {
            success: false,
            model,
            message: error.response?.data?.error || error.message || "Unable to connect to Ollama for embeddings",
        };
    }
}

async function checkOllamaAvailability(options = {}) {
    const startTime = Date.now();
    const timeout = Number(options.timeout) > 0 ? Number(options.timeout) : 3500;
    const targetModel = options.model || OLLAMA_MODEL;

    try {
        const res = await axios.get(`${OLLAMA_URL}/api/tags`, { timeout });
        const models = Array.isArray(res.data?.models)
            ? res.data.models.map((m) => m?.name).filter(Boolean)
            : [];
        const modelAvailable = models.some(
            (name) => name === targetModel || name.startsWith(`${targetModel}:`)
        );

        return {
            available: true,
            provider: "ollama",
            configuredModel: targetModel,
            modelAvailable,
            availableModels: models,
            checkedAt: new Date().toISOString(),
            durationMs: Date.now() - startTime,
            errorCategory: null,
        };
    } catch (error) {
        const isTimeout = error.code === "ECONNABORTED" || /timeout/i.test(error.message || "");
        return {
            available: false,
            provider: "ollama",
            configuredModel: targetModel,
            modelAvailable: false,
            availableModels: [],
            checkedAt: new Date().toISOString(),
            durationMs: Date.now() - startTime,
            errorCategory: isTimeout ? "TIMEOUT" : "UNAVAILABLE",
            message: error.message || "Ollama service unavailable",
        };
    }
}

module.exports = {
    askOllama,
    normalizeAiResponse,
    getAiConfiguration,
    checkOllamaAvailability,
    generateOllamaEmbedding,
    FORENX_SYSTEM_PROMPT,
    RECOMMENDATION_SYSTEM_PROMPT
};