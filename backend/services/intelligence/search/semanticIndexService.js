const crypto = require("crypto");
const InvestigationSemanticRecord = require("../../../models/InvestigationSemanticRecord");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { analyzeFindingsForMitre } = require("../mitre/findingTechniqueAnalyzer");
const { validateMitreMapping } = require("../mitre/mitreMappingValidator");
const { analyzeCrossToolRecords } = require("../correlation/crossToolAnalyzer");
const { detectContradictions } = require("../correlation/contradictionDetector");
const { redactSecretsForAi, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");
const {
    getConfiguredEmbeddingModel,
    embedTextsBatch,
    checkEmbeddingModelStatus,
} = require("./embeddingService");

function computeContentHash(title, searchableContent, entities = [], metadata = {}) {
    return crypto
        .createHash("sha256")
        .update(JSON.stringify({ title, searchableContent, entities, metadata }))
        .digest("hex");
}

function buildSearchableTextFromEnvelope(rec) {
    const p = rec.payload || {};
    const parts = [rec.title || "", rec.summary || ""];
    if (rec.recordType === "finding") {
        parts.push(p.category || "", p.severity || "", p.description || "");
    } else if (rec.recordType === "entity") {
        parts.push(p.type || "", p.category || "", p.value || "");
    } else if (rec.recordType === "evidence") {
        parts.push(p.sourceModule || "", p.description || "", (p.evidenceData || []).join(" "));
    } else if (rec.recordType === "domain_recon") {
        parts.push(p.domain || "", (p.ipAddresses || []).join(" "), (p.subdomains || []).join(" "), p.server || "");
    } else if (rec.recordType === "dns_analysis") {
        parts.push((p.a || []).join(" "), (p.mx || []).map((m) => (typeof m === "object" ? m.exchange : m)).join(" "), (p.ns || []).join(" "), (p.txt || []).join(" "));
    } else if (rec.recordType === "security_headers") {
        parts.push(p.server || "", (p.findings || []).map((f) => `${f.header} ${f.status}`).join(" "));
    } else if (rec.recordType === "technology") {
        parts.push((p.technologies || []).map((t) => (typeof t === "object" ? t.name : t)).join(" "));
    } else if (rec.recordType === "ssl_tls") {
        parts.push(JSON.stringify(p.issuer || ""), JSON.stringify(p.subject || ""), p.validTo || "");
    } else if (rec.recordType === "whois") {
        parts.push(p.registrar || "", p.registrant || "");
    } else if (rec.recordType === "metadata") {
        parts.push(p.title || "", p.description || "", p.author || "");
    } else if (rec.recordType === "event") {
        parts.push(p.category || "", p.relatedEntity || "");
    }

    return sanitizeUntrustedOsintText(redactSecretsForAi(parts.filter(Boolean).join(" | ")), 2800);
}

function extractEntitiesForRecord(rec) {
    const ents = new Set();
    const p = rec.payload || {};
    if (rec.target) ents.add(String(rec.target).toLowerCase());
    if (p.domain) ents.add(String(p.domain).toLowerCase());
    if (p.value) ents.add(String(p.value).toLowerCase());
    if (p.relatedEntity) ents.add(String(p.relatedEntity).toLowerCase());
    for (const ip of Array.isArray(p.ipAddresses) ? p.ipAddresses : []) ents.add(String(ip).toLowerCase());
    for (const ip of Array.isArray(p.a) ? p.a : []) ents.add(String(ip).toLowerCase());
    for (const sub of Array.isArray(p.subdomains) ? p.subdomains : []) ents.add(String(sub).toLowerCase());
    return Array.from(ents).filter(Boolean).slice(0, 25);
}

/**
 * Extract all bounded, deduplicated searchable documents from an investigation
 * without mutating original records.
 */
function extractSearchableDocuments(investigation = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const normalized = normalizeInvestigationIntelligence(inv);
    const docs = [];
    const seenIds = new Set();

    const pushDoc = (doc) => {
        if (!doc || !doc.recordId || seenIds.has(doc.recordId)) return;
        seenIds.add(doc.recordId);
        const contentHash = computeContentHash(doc.title, doc.searchableContent, doc.entities, doc.metadata);
        docs.push({ ...doc, contentHash });
    };

    // 1. All 12 Phase 1 normalized intelligence types
    for (const rec of normalized.records || []) {
        const searchableContent = buildSearchableTextFromEnvelope(rec);
        const entities = extractEntitiesForRecord(rec);
        const ts = rec.provenance?.observedAt || rec.provenance?.collectedAt || inv.updatedAt || null;

        pushDoc({
            recordId: rec.recordId,
            recordType: rec.recordType,
            title: sanitizeUntrustedOsintText(rec.title || rec.recordType, 280),
            searchableContent: searchableContent || rec.title || rec.recordType,
            entities,
            metadata: {
                originalRecordId: rec.provenance?.originalRecordId || rec.recordId,
                sourceModule: rec.provenance?.sourceModule || null,
                severity: rec.payload?.severity || null,
                confidenceScore: rec.confidenceValidation?.originalConfidenceScore ?? null,
                validationStatus: rec.confidenceValidation?.validationStatus || null,
                targetTab: rec.recordType === "finding"
                    ? "correlated-findings"
                    : rec.recordType === "evidence"
                        ? "evidence"
                        : rec.recordType === "event"
                            ? "timeline"
                            : "correlation",
            },
            sourceUpdatedAt: ts ? new Date(ts) : null,
            provenance: rec.provenance || null,
        });
    }

    // 2. Cross-Tool Correlations & Contradictions (Phase 2 deterministic)
    const crossTool = analyzeCrossToolRecords(inv, { normalized });
    for (const pair of (crossTool.candidatePairs || []).slice(0, 40)) {
        const title = `Cross-Tool Correlation: ${pair.recordA.title} ↔ ${pair.recordB.title}`;
        const content = sanitizeUntrustedOsintText(
            `${title} | Tools: ${pair.sourceTools.join(", ")} | Shared Indicators: ${pair.sharedIndicators.join(", ")}`,
            2800
        );
        pushDoc({
            recordId: `idx_corr_${pair.pairId}`,
            recordType: "multi_tool_correlation",
            title: sanitizeUntrustedOsintText(title, 280),
            searchableContent: content,
            entities: pair.sharedIndicators.slice(0, 20),
            metadata: {
                originalRecordId: pair.pairId,
                sourceTools: pair.sourceTools,
                sharedIndicators: pair.sharedIndicators,
                targetTab: "correlation",
            },
            sourceUpdatedAt: inv.updatedAt ? new Date(inv.updatedAt) : null,
            provenance: { sourceModule: "Multi-Tool Correlation", originalRecordId: pair.pairId },
        });
    }

    const contradictions = detectContradictions(normalized.records || []);
    for (const c of contradictions) {
        const title = `Contradiction (${c.validationStatus}): ${c.attribute}`;
        const content = sanitizeUntrustedOsintText(
            `${title} | ${c.sourceA} vs ${c.sourceB} | ${c.explanation} | ${c.temporalNote}`,
            2800
        );
        pushDoc({
            recordId: `idx_cnt_${c.contradictionId}`,
            recordType: "contradiction",
            title: sanitizeUntrustedOsintText(title, 280),
            searchableContent: content,
            entities: [],
            metadata: {
                originalRecordId: c.contradictionId,
                validationStatus: c.validationStatus,
                targetTab: "correlation",
            },
            sourceUpdatedAt: inv.updatedAt ? new Date(inv.updatedAt) : null,
            provenance: { sourceModule: "Contradiction Detector", originalRecordId: c.contradictionId },
        });
    }

    // 3. MITRE ATT&CK Mappings (Phase 3 deterministic)
    const mitreAnalysis = analyzeFindingsForMitre(inv, { normalized });
    for (const cand of mitreAnalysis.candidates || []) {
        const val = validateMitreMapping(cand, { normalizedRecords: normalized.records || [], contradictions });
        const title = `MITRE ATT&CK ${cand.techniqueId}: ${cand.techniqueName} (${cand.tacticName})`;
        const content = sanitizeUntrustedOsintText(
            `${title} | ${cand.observedBehaviour} | ${cand.inferredBehaviour} | Validation: ${val.validationStatus}`,
            2800
        );
        pushDoc({
            recordId: `idx_mitre_${cand.techniqueId}`,
            recordType: "mitre_mapping",
            title: sanitizeUntrustedOsintText(title, 280),
            searchableContent: content,
            entities: [cand.techniqueId.toLowerCase(), cand.tacticId.toLowerCase()],
            metadata: {
                originalRecordId: cand.techniqueId,
                techniqueId: cand.techniqueId,
                tacticId: cand.tacticId,
                validationStatus: val.validationStatus,
                confidenceScore: val.evidenceSupportScore,
                targetTab: "mitre-attack",
            },
            sourceUpdatedAt: inv.updatedAt ? new Date(inv.updatedAt) : null,
            provenance: { sourceModule: "MITRE ATT&CK Mapping", originalRecordId: cand.techniqueId },
        });
    }

    // 4. Investigation Relationships (from osintCorrelation)
    for (const rel of (inv.osintCorrelation?.relationships || []).slice(0, 60)) {
        const title = `Relationship: ${rel.sourceValue || rel.sourceId} --[${rel.type}]--> ${rel.targetValue || rel.targetId}`;
        const content = sanitizeUntrustedOsintText(
            `${title} | ${rel.explanation || ""} | Evidence: ${(rel.evidences || []).join(", ")}`,
            2800
        );
        pushDoc({
            recordId: `idx_rel_${rel.id}`,
            recordType: "relationship",
            title: sanitizeUntrustedOsintText(title, 280),
            searchableContent: content,
            entities: [rel.sourceValue, rel.targetValue].filter(Boolean).map((x) => String(x).toLowerCase()),
            metadata: {
                originalRecordId: rel.id,
                relationshipType: rel.type,
                confidenceScore: rel.confidence ?? null,
                targetTab: "relationships",
            },
            sourceUpdatedAt: rel.lastObservedAt ? new Date(rel.lastObservedAt) : null,
            provenance: { sourceModule: "OSINT Correlation", originalRecordId: rel.id },
        });
    }

    // 5. Analyst Review Notes (from relationshipReviews)
    const reviews = inv.relationshipReviews && typeof inv.relationshipReviews === "object" ? inv.relationshipReviews : {};
    for (const [key, entry] of Object.entries(reviews)) {
        const trail = Array.isArray(entry?.auditTrail) ? entry.auditTrail : [];
        const notes = trail.map((t) => t?.note).filter(Boolean);
        if (notes.length === 0) continue;
        const title = `Analyst Review (${entry.status || "Reviewed"}): ${key}`;
        const content = sanitizeUntrustedOsintText(`${title} | Notes: ${notes.join("; ")}`, 2800);
        pushDoc({
            recordId: `idx_note_${key}`,
            recordType: "analyst_note",
            title: sanitizeUntrustedOsintText(title, 280),
            searchableContent: content,
            entities: [],
            metadata: {
                originalRecordId: key,
                reviewStatus: entry.status,
                targetTab: key.startsWith("mitre:") ? "mitre-attack" : key.startsWith("mtc:") ? "correlation" : "relationships",
            },
            sourceUpdatedAt: entry.lastReviewedAt ? new Date(entry.lastReviewedAt) : null,
            provenance: { sourceModule: "Analyst Review Audit", originalRecordId: key },
        });
    }

    return {
        investigationId: invId,
        docs,
    };
}

/**
 * Incrementally index or re-index an investigation into `InvestigationSemanticRecord`.
 */
async function indexInvestigationRecords(investigation, options = {}) {
    const invId = investigation._id;
    const userId = investigation.user;
    const forceReindex = Boolean(options.forceReindex);
    const activeModel = options.model || getConfiguredEmbeddingModel();

    const { docs } = extractSearchableDocuments(investigation);
    const existingRows = await InvestigationSemanticRecord.find({ investigationId: invId })
        .select("recordId contentHash embeddingModel embeddingDimensions embedding")
        .lean();

    const existingById = new Map(existingRows.map((r) => [r.recordId, r]));
    const currentIds = new Set(docs.map((d) => d.recordId));

    // Delete stale records no longer in the investigation
    const staleIds = existingRows.map((r) => r.recordId).filter((id) => !currentIds.has(id));
    let deletedCount = 0;
    if (staleIds.length > 0) {
        const delRes = await InvestigationSemanticRecord.deleteMany({
            investigationId: invId,
            recordId: { $in: staleIds },
        });
        deletedCount = delRes.deletedCount || 0;
    }

    // Determine which records need embedding/upserting
    const toUpsert = [];
    let skippedUnchangedCount = 0;

    for (const doc of docs) {
        const prev = existingById.get(doc.recordId);
        const sameContent = prev && prev.contentHash === doc.contentHash;
        const modelCompatible = prev && (!prev.embedding || prev.embeddingModel === activeModel);

        if (!forceReindex && sameContent && modelCompatible) {
            skippedUnchangedCount++;
            continue;
        }
        toUpsert.push(doc);
    }

    let embeddedCount = 0;
    let embeddingsAvailable = false;
    let detectedDimensions = null;

    if (toUpsert.length > 0) {
        const texts = toUpsert.map((d) => `${d.title}\n${d.searchableContent}`);
        const embedResults = await embedTextsBatch(texts, {
            model: activeModel,
            embedFn: options.embedFn,
            batchSize: options.batchSize || 2,
            timeout: options.timeout,
        });

        const now = new Date();
        const bulkOps = toUpsert.map((doc, idx) => {
            const emb = embedResults[idx] || {};
            if (emb.available && Array.isArray(emb.embedding)) {
                embeddedCount++;
                embeddingsAvailable = true;
                detectedDimensions = emb.embeddingDimensions;
            }
            return {
                updateOne: {
                    filter: { investigationId: invId, recordId: doc.recordId },
                    update: {
                        $set: {
                            userId,
                            recordType: doc.recordType,
                            title: doc.title,
                            searchableContent: doc.searchableContent,
                            entities: doc.entities,
                            metadata: doc.metadata,
                            embedding: emb.available ? emb.embedding : null,
                            embeddingModel: emb.available ? emb.embeddingModel : activeModel,
                            embeddingDimensions: emb.available ? emb.embeddingDimensions : null,
                            contentHash: doc.contentHash,
                            sourceUpdatedAt: doc.sourceUpdatedAt,
                            indexedAt: now,
                            provenance: doc.provenance,
                        },
                    },
                    upsert: true,
                },
            };
        });

        await InvestigationSemanticRecord.bulkWrite(bulkOps, { ordered: false });
    }

    return {
        investigationId: String(invId),
        totalSourceRecords: docs.length,
        upsertedCount: toUpsert.length,
        skippedUnchangedCount,
        deletedStaleCount: deletedCount,
        embeddedCount,
        embeddingsAvailable,
        embeddingModel: activeModel,
        embeddingDimensions: detectedDimensions,
        forceReindex,
        indexedAt: new Date().toISOString(),
    };
}

async function getSemanticIndexStatus(investigationId) {
    const activeModel = getConfiguredEmbeddingModel();
    const [totalIndexed, withEmbeddings, modelCounts, ollamaStatus] = await Promise.all([
        InvestigationSemanticRecord.countDocuments({ investigationId }),
        InvestigationSemanticRecord.countDocuments({ investigationId, embedding: { $ne: null } }),
        InvestigationSemanticRecord.aggregate([
            { $match: { investigationId } },
            { $group: { _id: { model: "$embeddingModel", dims: "$embeddingDimensions" }, count: { $sum: 1 } } },
        ]),
        checkEmbeddingModelStatus(),
    ]);

    const modelsPresent = modelCounts
        .map((m) => ({ model: m._id?.model || null, dimensions: m._id?.dims || null, count: m.count }))
        .filter((m) => m.model);

    const reindexRequired = modelsPresent.some(
        (m) => m.dimensions !== null && m.model !== activeModel
    );

    return {
        investigationId: String(investigationId),
        totalIndexedRecords: totalIndexed,
        embeddedRecords: withEmbeddings,
        configuredEmbeddingModel: activeModel,
        modelsPresent,
        reindexRequired,
        ollamaEmbeddingStatus: ollamaStatus,
    };
}

module.exports = {
    computeContentHash,
    extractSearchableDocuments,
    indexInvestigationRecords,
    getSemanticIndexStatus,
};
