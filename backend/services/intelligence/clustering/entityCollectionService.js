const { extractEntitiesFromInvestigation } = require("../../investigation/correlation/entityExtractor");
const { stableId, redactSensitiveText } = require("../../investigation/correlation/entityNormalizer");
const { buildProvenance, parseIsoOrNull } = require("../provenanceService");

const MAX_CLUSTER_ENTITIES = 500;

/**
 * Collect and normalize all investigation entities (reusing entityExtractor.js),
 * preserving deterministic SHA-256 IDs, source provenance, observation timestamps,
 * and confidence metadata without fabricating relationships.
 */
function collectClusterEntities(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const maxEntities = Math.min(MAX_CLUSTER_ENTITIES, Math.max(1, Number(options.maxEntities) || MAX_CLUSTER_ENTITIES));

    const extracted = extractEntitiesFromInvestigation(inv, options.manualEvidence || []);
    const entityMap = new Map();

    const addOrMerge = (ent) => {
        if (!ent || !ent.id || !ent.type || !ent.value) return;
        const key = ent.id;
        if (entityMap.has(key)) {
            const cur = entityMap.get(key);
            cur.sources = Array.from(new Set([...cur.sources, ...(ent.sources || [])]));
            cur.evidences = Array.from(new Set([...cur.evidences, ...(ent.evidences || [])]));
            if (ent.confidence !== null && ent.confidence !== undefined) {
                cur.confidence = cur.confidence !== null ? Math.max(cur.confidence, Number(ent.confidence)) : Number(ent.confidence);
            }
            return;
        }
        if (entityMap.size >= maxEntities) return;

        const observedAt = parseIsoOrNull(ent.firstObservedAt) || parseIsoOrNull(ent.lastObservedAt);
        const primarySource = Array.isArray(ent.sources) && ent.sources.length > 0 ? ent.sources[0] : "Entity Extractor";

        entityMap.set(key, {
            id: ent.id,
            type: ent.type,
            category: ent.category || ent.type,
            value: ent.value,
            label: ent.label || ent.value,
            sources: Array.isArray(ent.sources) ? [...ent.sources] : [],
            evidences: Array.isArray(ent.evidences) ? ent.evidences.map((e) => redactSensitiveText(String(e)).slice(0, 300)) : [],
            firstObservedAt: observedAt,
            lastObservedAt: parseIsoOrNull(ent.lastObservedAt) || observedAt,
            confidence: ent.confidence !== undefined && ent.confidence !== null && Number.isFinite(Number(ent.confidence))
                ? Number(ent.confidence)
                : (ent.attributes?.confidence ?? null),
            isPrimaryTarget: Boolean(ent.attributes?.isPrimaryTarget),
            attributes: ent.attributes || {},
            provenance: buildProvenance({
                sourceModule: primarySource,
                originalRecordId: ent.id,
                investigationId: invId,
                observedAt,
                collectedAt: parseIsoOrNull(inv.createdAt),
                sources: ent.sources || [],
            }),
        });
    };

    for (const ent of extracted) addOrMerge(ent);

    // Preserve any pre-persisted osintCorrelation entities not already extracted
    const existingCorrEntities = Array.isArray(inv.osintCorrelation?.entities) ? inv.osintCorrelation.entities : [];
    for (const ent of existingCorrEntities) addOrMerge(ent);

    // Include Security Findings as referenceable nodes when requested for entity-finding clustering
    const genFindings = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings : [];
    for (const f of genFindings) {
        if (!f?.findingId && !f?.title) continue;
        const fid = String(f.findingId || stableId("f", f.title));
        addOrMerge({
            id: fid,
            type: "Finding",
            category: "Finding",
            value: f.title,
            label: f.title,
            sources: Array.isArray(f.sourceModules) && f.sourceModules.length > 0 ? f.sourceModules : ["Correlated Findings"],
            evidences: Array.isArray(f.linkedEvidence) ? f.linkedEvidence.map((e) => e.evidenceId || e.description).filter(Boolean) : [],
            firstObservedAt: f.createdAt || inv.generatedFindings?.generatedAt || null,
            lastObservedAt: f.createdAt || inv.generatedFindings?.generatedAt || null,
            confidence: Number.isFinite(Number(f.confidence)) ? Number(f.confidence) : null,
            attributes: { severity: f.severity || null, findingId: fid },
        });
    }

    // Include evidence-backed MITRE technique entities if pre-mapped or requested
    for (const m of Array.isArray(options.mitreMappings) ? options.mitreMappings : []) {
        if (!m?.techniqueId || m.validationStatus === "Rejected" || (Array.isArray(m.supportingEvidenceIds) && m.supportingEvidenceIds.length === 0)) continue;
        const tid = String(m.techniqueId).toUpperCase();
        addOrMerge({
            id: stableId("ent", `MitreTechnique:${tid.toLowerCase()}`),
            type: "MitreTechnique",
            category: "MITRE",
            value: tid,
            label: m.techniqueName ? `${tid} (${m.techniqueName})` : tid,
            sources: ["MITRE ATT&CK Mapping"],
            evidences: m.supportingEvidenceIds || [],
            confidence: m.confidence?.mappingConfidenceScore ?? null,
            attributes: { tacticName: m.tacticName || null, tacticId: m.tacticId || null },
        });
    }

    const entities = Array.from(entityMap.values()).sort((a, b) => a.id.localeCompare(b.id));
    return {
        entities,
        truncated: extracted.length >= maxEntities || entityMap.size >= maxEntities,
        maxEntities,
    };
}

module.exports = {
    MAX_CLUSTER_ENTITIES,
    collectClusterEntities,
};
