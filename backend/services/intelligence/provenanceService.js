const { stableId, redactSensitiveText } = require("../investigation/correlation/entityNormalizer");

function sanitizeProvenanceText(value, maxLen = 500) {
    if (value === null || value === undefined) return null;
    const str = redactSensitiveText(String(value)).trim();
    if (!str) return null;
    return str.slice(0, maxLen);
}

function parseIsoOrNull(value) {
    if (!value) return null;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toISOString();
}

function normalizeSourceEntry(entry = {}, defaults = {}) {
    if (typeof entry === "string") {
        const name = sanitizeProvenanceText(entry, 120);
        if (!name) return null;
        return {
            sourceModule: name,
            sourceTool: defaults.sourceTool || null,
            originalRecordId: defaults.originalRecordId || null,
            observedAt: defaults.observedAt || null,
            collectedAt: defaults.collectedAt || null,
        };
    }
    if (!entry || typeof entry !== "object") return null;

    const sourceModule = sanitizeProvenanceText(entry.sourceModule || entry.module || entry.source || defaults.sourceModule, 120);
    const sourceTool = sanitizeProvenanceText(entry.sourceTool || entry.tool || defaults.sourceTool, 120);
    const originalRecordId = sanitizeProvenanceText(entry.originalRecordId || entry.id || entry._id || defaults.originalRecordId, 160);
    const observedAt = parseIsoOrNull(entry.observedAt || defaults.observedAt);
    const collectedAt = parseIsoOrNull(entry.collectedAt || defaults.collectedAt);

    if (!sourceModule && !sourceTool && !originalRecordId) return null;
    return {
        sourceModule: sourceModule || "Unknown",
        sourceTool: sourceTool || null,
        originalRecordId: originalRecordId || null,
        observedAt,
        collectedAt,
    };
}

function deduplicateSources(sources = []) {
    const seen = new Set();
    const seenModules = new Set();
    const out = [];
    for (const raw of Array.isArray(sources) ? sources : []) {
        const norm = normalizeSourceEntry(raw);
        if (!norm) continue;
        const isGenericModuleOnly = !norm.sourceTool && !norm.originalRecordId;
        if (isGenericModuleOnly && seenModules.has(norm.sourceModule)) continue;
        const key = `${norm.sourceModule}|${norm.sourceTool || ""}|${norm.originalRecordId || ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        seenModules.add(norm.sourceModule);
        out.push(norm);
    }
    return out;
}

/**
 * Build a standardized evidence provenance envelope without fabricating
 * missing timestamps, sources, or evidence references.
 */
function buildProvenance({
    sourceModule = null,
    sourceTool = null,
    originalRecordId = null,
    investigationId = null,
    userId = null,
    collectedAt = null,
    observedAt = null,
    sourceTarget = null,
    evidenceIds = [],
    transformations = [],
    originalConfidence = null,
    sources = [],
} = {}) {
    const cleanModule = sanitizeProvenanceText(sourceModule, 120);
    const cleanTool = sanitizeProvenanceText(sourceTool, 120);
    const cleanOriginalId = sanitizeProvenanceText(originalRecordId, 160);
    const cleanInvId = investigationId ? String(investigationId) : null;
    const cleanUserId = userId ? String(userId) : null;
    const parsedObservedAt = parseIsoOrNull(observedAt);
    const parsedCollectedAt = parseIsoOrNull(collectedAt);
    const cleanTarget = sanitizeProvenanceText(sourceTarget, 300);

    const cleanEvidenceIds = Array.from(
        new Set(
            (Array.isArray(evidenceIds) ? evidenceIds : [])
                .map((id) => sanitizeProvenanceText(id, 160))
                .filter(Boolean)
        )
    );

    const mergedSources = deduplicateSources([
        ...(cleanModule || cleanTool || cleanOriginalId
            ? [
                  {
                      sourceModule: cleanModule || "Legacy Record",
                      sourceTool: cleanTool,
                      originalRecordId: cleanOriginalId,
                      observedAt: parsedObservedAt,
                      collectedAt: parsedCollectedAt,
                  },
              ]
            : []),
        ...(Array.isArray(sources) ? sources : []),
    ]);

    const cleanTransformations = (Array.isArray(transformations) ? transformations : [])
        .filter((t) => t && typeof t === "object" && t.step)
        .map((t) => ({
            step: sanitizeProvenanceText(t.step, 120),
            module: sanitizeProvenanceText(t.module, 120) || "intelligenceFoundation",
            timestamp: parseIsoOrNull(t.timestamp) || null,
            note: sanitizeProvenanceText(t.note, 240) || null,
        }));

    const isLegacyPartial = !cleanModule || (!parsedObservedAt && !parsedCollectedAt);

    const provenanceId = stableId(
        "prov",
        `${cleanInvId || "none"}:${cleanModule || "legacy"}:${cleanOriginalId || cleanTarget || "anon"}`
    );

    return {
        provenanceId,
        sourceModule: cleanModule || null,
        sourceTool: cleanTool || null,
        originalRecordId: cleanOriginalId || null,
        investigationId: cleanInvId,
        userId: cleanUserId,
        observedAt: parsedObservedAt,
        collectedAt: parsedCollectedAt,
        timestampDistinction: {
            hasObservedTimestamp: Boolean(parsedObservedAt),
            hasCollectedTimestamp: Boolean(parsedCollectedAt),
            timestampsUnavailable: !parsedObservedAt && !parsedCollectedAt,
        },
        sourceTarget: cleanTarget,
        evidenceIds: cleanEvidenceIds,
        sources: mergedSources,
        transformations: cleanTransformations,
        originalConfidence:
            originalConfidence !== undefined && originalConfidence !== null
                ? originalConfidence
                : null,
        isLegacyPartial,
    };
}

/**
 * Append a non-destructive transformation entry to an existing provenance record.
 */
function appendProvenanceTransformation(provenance, { step, module = "intelligenceFoundation", timestamp = new Date().toISOString(), note = null } = {}) {
    if (!provenance || typeof provenance !== "object") return provenance;
    const next = {
        ...provenance,
        transformations: [...(Array.isArray(provenance.transformations) ? provenance.transformations : [])],
    };
    if (step) {
        next.transformations.push({
            step: sanitizeProvenanceText(step, 120),
            module: sanitizeProvenanceText(module, 120) || "intelligenceFoundation",
            timestamp: parseIsoOrNull(timestamp),
            note: sanitizeProvenanceText(note, 240),
        });
    }
    return next;
}

module.exports = {
    buildProvenance,
    appendProvenanceTransformation,
    deduplicateSources,
    parseIsoOrNull,
};
