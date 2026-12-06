const { stableId, redactSensitiveText } = require("../correlation/entityNormalizer");

const PLACEHOLDERS = new Set(["-", "n/a", "none", "unknown", "null", "undefined"]);

function cleanEvidenceList(rawList = []) {
    return Array.from(
        new Set(
            (Array.isArray(rawList) ? rawList : [])
                .map((item) => redactSensitiveText(String(item || "")).trim())
                .filter((item) => item && !PLACEHOLDERS.has(item.toLowerCase()))
        )
    );
}

function normalizeOriginModule(src = "") {
    const s = String(src || "").toLowerCase();
    if (s.includes("header")) return "Security Header Analysis";
    if (s.includes("ssl") || s.includes("tls") || s.includes("cert")) return "SSL Certificate";
    if (s.includes("dns") || s.includes("email security") || s.includes("spf") || s.includes("dmarc")) return "Domain & DNS";
    if (s.includes("tech")) return "Technology Detection";
    if (s.includes("meta")) return "Metadata Analysis";
    if (s.includes("whois")) return "WHOIS";
    if (s.includes("robot")) return "robots.txt";
    if (s.includes("website") || s.includes("http")) return "Website Inspector";
    if (s.includes("cookie")) return "Website Inspector";
    if (s.includes("correlat")) return "OSINT Correlation";
    return src || "Recon Engine";
}

function mapFindingEvidence({
    investigationId = "",
    findingId = "",
    reconFindings = [],
    entities = [],
    relationships = [],
    extraEvidence = [],
    fallbackTarget = "",
    headerFindings = [],
    hasConflict = false,
}) {
    const evList = [...cleanEvidenceList(extraEvidence)];
    const reconFindingIds = [];
    const sourceSet = new Set();
    const entityIds = new Set();
    const relIds = new Set();
    const timestamps = [];
    const linkedEvidenceMap = new Map();
    const nowIso = new Date().toISOString();

    function addLinkedRecord({
        sourceModule,
        sourceType,
        originalReference,
        description,
        collectedAt = nowIso,
        confidence = 80,
        verificationStatus = "Verified",
        relationshipType = "supports",
    }) {
        const cleanDesc = redactSensitiveText(String(description || "")).trim();
        if (!cleanDesc || PLACEHOLDERS.has(cleanDesc.toLowerCase())) return;
        const normModule = normalizeOriginModule(sourceModule);
        const origRef = String(originalReference || cleanDesc.slice(0, 80)).trim();
        const evidenceId = stableId("ev", `${normModule}:${sourceType}:${origRef}:${cleanDesc}`);
        if (linkedEvidenceMap.has(evidenceId)) return;

        linkedEvidenceMap.set(evidenceId, {
            evidenceId,
            findingId: findingId || null,
            investigationId: investigationId ? String(investigationId) : null,
            sourceModule: normModule,
            sourceType,
            originalReference: origRef,
            description: cleanDesc,
            collectedAt: collectedAt || nowIso,
            confidence: Math.max(0, Math.min(100, Math.round(Number(confidence || 80)))),
            verificationStatus: hasConflict ? "Conflicting" : verificationStatus,
            relationshipType,
        });
    }

    for (const rf of reconFindings) {
        if (!rf || typeof rf !== "object") continue;
        if (rf.id) reconFindingIds.push(String(rf.id));
        const mod = normalizeOriginModule(rf.sourceModule || "Recon Engine");
        sourceSet.add(mod);
        if (rf.observedAt) timestamps.push(String(rf.observedAt));

        const rawEv = typeof rf.evidence === "string" ? rf.evidence.trim() : "";
        let resolvedDesc = "";
        if (rawEv && !PLACEHOLDERS.has(rawEv.toLowerCase())) {
            resolvedDesc = redactSensitiveText(rawEv);
        } else {
            const matchedHdr = (headerFindings || []).find(
                (h) => h?.header && String(rf.title || "").toLowerCase().includes(h.header.toLowerCase())
            );
            if (matchedHdr) {
                resolvedDesc = `HTTP header '${matchedHdr.header}' status '${matchedHdr.status}' on ${rf.affectedAsset || fallbackTarget || "target"} (Recon: ${rf.id || "headers"})`;
            }
        }
        if (resolvedDesc) {
            evList.push(resolvedDesc);
            addLinkedRecord({
                sourceModule: mod,
                sourceType: "recon_finding",
                originalReference: rf.id || rf.title,
                description: resolvedDesc,
                collectedAt: rf.observedAt || nowIso,
                confidence: rf.confidence === "Confirmed" ? 92 : 85,
                verificationStatus: "Verified",
                relationshipType: "supports",
            });
        }
    }

    for (const ent of entities) {
        if (!ent?.id) continue;
        entityIds.add(ent.id);
        for (const s of ent.sources || []) sourceSet.add(normalizeOriginModule(s));
        if (ent.firstObservedAt) timestamps.push(ent.firstObservedAt);
        if (ent.lastObservedAt) timestamps.push(ent.lastObservedAt);

        const cleanEntEvs = cleanEvidenceList(ent.evidences || []);
        for (const ev of cleanEntEvs) {
            evList.push(ev);
            addLinkedRecord({
                sourceModule: ent.sources?.[0] || "OSINT Correlation",
                sourceType: "osint_entity",
                originalReference: ent.id,
                description: `${ent.type}: ${ent.value} (${ev})`,
                collectedAt: ent.lastObservedAt || ent.firstObservedAt || nowIso,
                confidence: ent.sources?.length >= 2 ? 92 : 82,
                verificationStatus: ent.sources?.length >= 2 ? "Corroborated" : "Verified",
                relationshipType: "identifies",
            });
        }
    }

    for (const rel of relationships) {
        if (!rel?.id) continue;
        relIds.add(rel.id);
        if (rel.sourceId) entityIds.add(rel.sourceId);
        if (rel.targetId) entityIds.add(rel.targetId);
        for (const s of rel.evidenceSources || []) sourceSet.add(normalizeOriginModule(s));
        if (rel.firstObservedAt) timestamps.push(rel.firstObservedAt);
        if (rel.lastObservedAt) timestamps.push(rel.lastObservedAt);

        const cleanRelEvs = cleanEvidenceList(rel.evidences || []);
        for (const ev of cleanRelEvs) {
            evList.push(ev);
            addLinkedRecord({
                sourceModule: rel.evidenceSources?.[0] || "OSINT Correlation",
                sourceType: "osint_relationship",
                originalReference: rel.id,
                description: `${rel.sourceValue} [${rel.type}] ${rel.targetValue} (${ev})`,
                collectedAt: rel.lastObservedAt || rel.firstObservedAt || nowIso,
                confidence: rel.confidence || 80,
                verificationStatus: rel.evidenceSources?.length >= 2 ? "Corroborated" : "Verified",
                relationshipType: rel.type || "corroborates",
            });
        }
    }

    for (const ex of cleanEvidenceList(extraEvidence)) {
        addLinkedRecord({
            sourceModule: Array.from(sourceSet)[0] || "Recon Engine",
            sourceType: "observation",
            originalReference: ex.slice(0, 60),
            description: ex,
            collectedAt: nowIso,
            confidence: 80,
            verificationStatus: "Verified",
            relationshipType: "supports",
        });
    }

    const sortedTs = timestamps.filter(Boolean).sort();

    return {
        evidenceReferences: Array.from(new Set(evList)),
        linkedEvidence: Array.from(linkedEvidenceMap.values()),
        reconFindingIds: Array.from(new Set(reconFindingIds)),
        supportingEntities: Array.from(entityIds),
        supportingRelationships: Array.from(relIds),
        sourceModules: Array.from(sourceSet),
        firstObserved: sortedTs[0] || nowIso,
        lastObserved: sortedTs[sortedTs.length - 1] || nowIso,
    };
}

/**
 * Validate evidence links across all findings, build a many-to-many evidence catalog,
 * and detect missing, broken, or conflicting references without modifying source evidence.
 */
function validateAndCatalogEvidence({
    investigation = {},
    findings = [],
    osintCorrelation = {},
}) {
    const validEntityIds = new Set((osintCorrelation?.entities || []).map((e) => e.id));
    const validRelIds = new Set((osintCorrelation?.relationships || []).map((r) => r.id));
    const validReconIds = new Set(
        (Array.isArray(investigation?.reconData?.findings) ? investigation.reconData.findings : [])
            .map((f) => f?.id)
            .filter(Boolean)
    );

    const catalogMap = new Map();
    const missingReferences = [];
    const brokenReferences = [];
    const conflictingEvidence = [];

    for (const f of findings) {
        const linked = Array.isArray(f.linkedEvidence) ? f.linkedEvidence : [];
        if (linked.length === 0) {
            missingReferences.push({
                findingId: f.findingId,
                title: f.title,
                reason: "Finding has no structured linkedEvidence records.",
            });
        }

        for (const eid of f.supportingEntities || []) {
            if (!validEntityIds.has(eid)) {
                brokenReferences.push({ findingId: f.findingId, refType: "entity", refId: eid });
            }
        }
        for (const rid of f.supportingRelationships || []) {
            if (!validRelIds.has(rid)) {
                brokenReferences.push({ findingId: f.findingId, refType: "relationship", refId: rid });
            }
        }
        for (const rfid of f.reconFindingIds || []) {
            if (!validReconIds.has(rfid)) {
                brokenReferences.push({ findingId: f.findingId, refType: "recon_finding", refId: rfid });
            }
        }

        for (const ev of linked) {
            if (!ev?.evidenceId) continue;
            if (ev.verificationStatus === "Conflicting") {
                conflictingEvidence.push({
                    evidenceId: ev.evidenceId,
                    findingId: f.findingId,
                    description: ev.description,
                    sourceModule: ev.sourceModule,
                });
            }
            if (!catalogMap.has(ev.evidenceId)) {
                catalogMap.set(ev.evidenceId, {
                    ...ev,
                    findingIds: [f.findingId],
                    findingTitles: [f.title],
                });
            } else {
                const existing = catalogMap.get(ev.evidenceId);
                if (!existing.findingIds.includes(f.findingId)) {
                    existing.findingIds.push(f.findingId);
                    existing.findingTitles.push(f.title);
                }
            }
        }
    }

    return {
        evidenceCatalog: Array.from(catalogMap.values()),
        evidenceValidation: {
            totalEvidenceRecords: catalogMap.size,
            missingReferenceCount: missingReferences.length,
            brokenReferenceCount: brokenReferences.length,
            conflictingEvidenceCount: conflictingEvidence.length,
            missingReferences,
            brokenReferences,
            conflictingEvidence,
            isIntegrityValid: missingReferences.length === 0 && brokenReferences.length === 0,
        },
    };
}

module.exports = {
    cleanEvidenceList,
    normalizeOriginModule,
    mapFindingEvidence,
    validateAndCatalogEvidence,
};
