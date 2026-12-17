const fs = require("fs");
const path = require("path");

const DEFAULT_KB_PATH = path.join(__dirname, "..", "..", "..", "data", "mitre", "enterprise-attack.json");
const DEFAULT_META_PATH = path.join(__dirname, "..", "..", "..", "data", "mitre", "enterprise-attack.meta.json");
const TECH_ID_REGEX = /^T\d{4}(?:\.\d{3})?$/;
const TACTIC_ID_REGEX = /^TA\d{4}$/;

let cachedKb = null;

function readSidecarMeta() {
    try {
        if (fs.existsSync(DEFAULT_META_PATH)) {
            return JSON.parse(fs.readFileSync(DEFAULT_META_PATH, "utf8"));
        }
    } catch {
        // ignore malformed optional sidecar
    }
    return {};
}

function extractMitreExternalRef(obj) {
    const refs = Array.isArray(obj?.external_references) ? obj.external_references : [];
    return refs.find((r) => r && r.source_name === "mitre-attack" && r.external_id) || null;
}

function validateAndParseStixBundle(bundle, metadataOverride = {}) {
    const parseStart = Date.now();
    if (!bundle || typeof bundle !== "object" || bundle.type !== "bundle" || !Array.isArray(bundle.objects)) {
        const err = new Error("Invalid STIX 2.1 bundle: expected type 'bundle' and objects array.");
        err.statusCode = 400;
        throw err;
    }

    const sidecar = readSidecarMeta();
    const meta = bundle.x_forenx_metadata || {};
    const tacticsByShortname = new Map();
    const tacticsById = new Map();
    const techniquesByStixId = new Map();
    const techniquesById = new Map();
    const subTechniquesByParent = new Map();
    const parentBySubTechnique = new Map();
    const relatedTechniques = new Map();
    const seenStixIds = new Set();
    const rejectedObjects = [];

    let collectionInfo = null;
    let matrixTacticRefs = null;
    let totalRelationships = 0;

    // Pass 1: Collection, Matrix, Tactics & Attack Patterns
    for (const obj of bundle.objects) {
        if (!obj || typeof obj !== "object" || !obj.type || !obj.id) {
            rejectedObjects.push({ reason: "Missing type or id" });
            continue;
        }
        if (seenStixIds.has(obj.id)) {
            continue; // deduplicate identical STIX IDs
        }
        seenStixIds.add(obj.id);

        if (obj.type === "x-mitre-collection") {
            collectionInfo = {
                name: obj.name || "Enterprise ATT&CK",
                version: obj.x_mitre_version || null,
                modified: obj.modified || null,
            };
            continue;
        }

        if (obj.type === "x-mitre-matrix" && Array.isArray(obj.tactic_refs)) {
            matrixTacticRefs = obj.tactic_refs;
            continue;
        }

        if (obj.type === "x-mitre-tactic") {
            if (obj.revoked || obj.x_mitre_deprecated) continue;
            const ref = extractMitreExternalRef(obj);
            const tacticId = ref?.external_id || null;
            if (!tacticId || !TACTIC_ID_REGEX.test(tacticId) || !obj.name) {
                rejectedObjects.push({ id: obj.id, reason: "Invalid tactic external_id or name" });
                continue;
            }
            const shortname = obj.x_mitre_shortname || String(obj.name).toLowerCase().replace(/\s+/g, "-");
            const tactic = {
                tacticId,
                stixId: obj.id,
                name: String(obj.name),
                shortname,
                description: String(obj.description || ""),
                url: ref?.url || `https://attack.mitre.org/tactics/${tacticId}`,
            };
            tacticsById.set(tacticId, tactic);
            tacticsByShortname.set(shortname, tactic);
        } else if (obj.type === "attack-pattern") {
            const ref = extractMitreExternalRef(obj);
            const techniqueId = ref?.external_id || null;
            if (!techniqueId || !TECH_ID_REGEX.test(techniqueId) || !obj.name) {
                rejectedObjects.push({ id: obj.id, reason: "Invalid attack-pattern MITRE external_id or name" });
                continue;
            }

            const phases = Array.isArray(obj.kill_chain_phases) ? obj.kill_chain_phases : [];
            const tacticShortnames = phases
                .filter((p) => p && p.kill_chain_name === "mitre-attack" && p.phase_name)
                .map((p) => p.phase_name);

            const isSub = Boolean(obj.x_mitre_is_subtechnique) || techniqueId.includes(".");
            const parentTechniqueId = isSub && techniqueId.includes(".") ? techniqueId.split(".")[0] : null;

            const tech = {
                techniqueId,
                stixId: obj.id,
                name: String(obj.name),
                description: String(obj.description || ""),
                isSubtechnique: isSub,
                parentTechniqueId,
                tacticShortnames,
                tactics: [],
                dataSources: Array.isArray(obj.x_mitre_data_sources) ? [...obj.x_mitre_data_sources] : [],
                platforms: Array.isArray(obj.x_mitre_platforms) ? [...obj.x_mitre_platforms] : [],
                permissionsRequired: Array.isArray(obj.x_mitre_permissions_required) ? [...obj.x_mitre_permissions_required] : [],
                detection: obj.x_mitre_detection ? String(obj.x_mitre_detection) : "",
                externalReferences: Array.isArray(obj.external_references) ? obj.external_references.slice(0, 15) : [],
                revoked: Boolean(obj.revoked),
                deprecated: Boolean(obj.x_mitre_deprecated),
                url: ref?.url || `https://attack.mitre.org/techniques/${techniqueId.replace(".", "/")}`,
            };

            // Avoid overwriting an active technique with a duplicate revoked/deprecated entry
            const existing = techniquesById.get(techniqueId);
            if (!existing || ((existing.revoked || existing.deprecated) && !tech.revoked && !tech.deprecated)) {
                techniquesById.set(techniqueId, tech);
            }
            techniquesByStixId.set(obj.id, tech);
        }
    }

    // Order tactics canonically using x-mitre-matrix tactic_refs when present
    let orderedTactics = Array.from(tacticsById.values());
    if (Array.isArray(matrixTacticRefs) && matrixTacticRefs.length > 0) {
        const byStixId = new Map(orderedTactics.map((t) => [t.stixId, t]));
        const canonical = matrixTacticRefs.map((sid) => byStixId.get(sid)).filter(Boolean);
        if (canonical.length > 0) {
            orderedTactics = canonical;
            tacticsById.clear();
            for (const t of canonical) tacticsById.set(t.tacticId, t);
        }
    }

    // Link tactics onto techniques
    for (const tech of techniquesById.values()) {
        tech.tactics = tech.tacticShortnames
            .map((sn) => tacticsByShortname.get(sn))
            .filter(Boolean)
            .map((t) => ({ tacticId: t.tacticId, name: t.name, shortname: t.shortname }));
    }

    // Pass 2: Relationships
    for (const obj of bundle.objects) {
        if (!obj || obj.type !== "relationship") continue;
        totalRelationships++;
        const src = techniquesByStixId.get(obj.source_ref);
        const tgt = techniquesByStixId.get(obj.target_ref);
        if (!src || !tgt) continue;

        if (obj.relationship_type === "subtechnique-of") {
            src.parentTechniqueId = tgt.techniqueId;
            parentBySubTechnique.set(src.techniqueId, tgt.techniqueId);
            if (!subTechniquesByParent.has(tgt.techniqueId)) {
                subTechniquesByParent.set(tgt.techniqueId, []);
            }
            const list = subTechniquesByParent.get(tgt.techniqueId);
            if (!list.includes(src.techniqueId)) list.push(src.techniqueId);
        } else if (obj.relationship_type === "revoked-by") {
            src.revoked = true;
            src.revokedBy = tgt.techniqueId;
        } else {
            if (!relatedTechniques.has(src.techniqueId)) relatedTechniques.set(src.techniqueId, []);
            relatedTechniques.get(src.techniqueId).push({
                targetTechniqueId: tgt.techniqueId,
                relationshipType: obj.relationship_type || "related-to",
            });
        }
    }

    const allTechs = Array.from(techniquesById.values());
    const activeTechs = allTechs.filter((t) => !t.revoked && !t.deprecated);
    const activeParentCount = activeTechs.filter((t) => !t.isSubtechnique).length;
    const activeSubCount = activeTechs.filter((t) => t.isSubtechnique).length;
    const revokedCount = allTechs.filter((t) => t.revoked).length;
    const deprecatedCount = allTechs.filter((t) => t.deprecated).length;

    const isCompleteOfficial =
        orderedTactics.length >= 14 &&
        activeParentCount >= 180 &&
        activeSubCount >= 300 &&
        (metadataOverride.datasetScope || meta.datasetScope) !== "curated_enterprise_subset";

    const datasetScope = isCompleteOfficial
        ? "complete_official_enterprise"
        : "curated_partial_dataset";

    return {
        metadata: {
            bundleId: bundle.id || null,
            domain: metadataOverride.domain || meta.domain || "enterprise-attack",
            source: metadataOverride.source || meta.source || sidecar.source || "MITRE ATT&CK Enterprise STIX 2.1",
            sourceUrl: metadataOverride.sourceUrl || meta.sourceUrl || sidecar.sourceUrl || "https://github.com/mitre-attack/attack-stix-data",
            repositoryUrl: sidecar.repositoryUrl || "https://github.com/mitre-attack/attack-stix-data",
            version: metadataOverride.version || collectionInfo?.version || meta.version || sidecar.pinnedVersion || "unknown",
            sha256: sidecar.sha256 || null,
            collectionModifiedAt: collectionInfo?.modified || null,
            specVersion: bundle.spec_version || "2.1",
            datasetScope,
            isPartialSubset: !isCompleteOfficial,
            retrievedAt: metadataOverride.retrievedAt || meta.retrievedAt || sidecar.retrievedAt || null,
            importedAt: new Date().toISOString(),
            parseDurationMs: Date.now() - parseStart,
            totalStixObjects: bundle.objects.length,
            tacticsCount: orderedTactics.length,
            techniquesCount: activeTechs.length,
            parentTechniquesCount: activeParentCount,
            subTechniquesCount: activeSubCount,
            revokedCount,
            deprecatedCount,
            relationshipsCount: totalRelationships,
            rejectedObjectsCount: rejectedObjects.length,
        },
        tacticsById,
        tacticsByShortname,
        techniquesById,
        subTechniquesByParent,
        parentBySubTechnique,
        relatedTechniques,
    };
}

function getKnowledgeBase() {
    if (!cachedKb) {
        if (!fs.existsSync(DEFAULT_KB_PATH)) {
            const err = new Error("MITRE ATT&CK STIX knowledge base file is unavailable.");
            err.statusCode = 503;
            throw err;
        }
        const raw = fs.readFileSync(DEFAULT_KB_PATH, "utf8");
        const parsed = JSON.parse(raw);
        cachedKb = validateAndParseStixBundle(parsed);
    }
    return cachedKb;
}

function importStixBundle(stixBundle, metadataOverride = {}) {
    const parsed = validateAndParseStixBundle(stixBundle, metadataOverride);
    cachedKb = parsed;
    return parsed.metadata;
}

function resetKnowledgeBaseToDefault() {
    cachedKb = null;
    return getKnowledgeBase().metadata;
}

function getKnowledgeBaseMetadata() {
    return getKnowledgeBase().metadata;
}

function listTactics() {
    return Array.from(getKnowledgeBase().tacticsById.values());
}

function listTechniques({ tactic = null, search = "", includeRevoked = false, includeDeprecated = false, limit = null, offset = 0 } = {}) {
    const kb = getKnowledgeBase();
    const q = String(search || "").trim().toLowerCase();
    const tacticFilter = tactic ? String(tactic).trim().toLowerCase() : null;

    const filtered = Array.from(kb.techniquesById.values()).filter((t) => {
        if (!includeRevoked && t.revoked) return false;
        if (!includeDeprecated && t.deprecated) return false;
        if (tacticFilter) {
            const matchTactic = t.tactics.some(
                (tac) => tac.tacticId.toLowerCase() === tacticFilter || tac.name.toLowerCase() === tacticFilter || tac.shortname.toLowerCase() === tacticFilter
            );
            if (!matchTactic) return false;
        }
        if (q) {
            const hay = `${t.techniqueId} ${t.name} ${t.description}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (limit !== null && Number.isFinite(Number(limit)) && Number(limit) > 0) {
        const start = Math.max(0, Number(offset) || 0);
        return filtered.slice(start, start + Number(limit));
    }
    return filtered;
}

function getTechniqueById(techniqueId, { allowRevoked = false, allowDeprecated = false } = {}) {
    if (!techniqueId || typeof techniqueId !== "string") return null;
    const cleanId = techniqueId.trim().toUpperCase();
    if (!TECH_ID_REGEX.test(cleanId)) return null;
    const kb = getKnowledgeBase();
    const tech = kb.techniquesById.get(cleanId) || null;
    if (!tech) return null;
    if (!allowRevoked && tech.revoked) return null;
    if (!allowDeprecated && tech.deprecated) return null;
    return {
        ...tech,
        subTechniques: (kb.subTechniquesByParent.get(cleanId) || [])
            .map((id) => kb.techniquesById.get(id))
            .filter((st) => st && (allowRevoked || !st.revoked) && (allowDeprecated || !st.deprecated)),
        relatedTechniques: kb.relatedTechniques.get(cleanId) || [],
    };
}

module.exports = {
    TECH_ID_REGEX,
    TACTIC_ID_REGEX,
    validateAndParseStixBundle,
    importStixBundle,
    resetKnowledgeBaseToDefault,
    getKnowledgeBaseMetadata,
    listTactics,
    listTechniques,
    getTechniqueById,
};
