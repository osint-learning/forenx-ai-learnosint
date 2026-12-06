const { redactSensitiveText } = require("../correlation/entityNormalizer");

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

function mapFindingEvidence({
    reconFindings = [],
    entities = [],
    relationships = [],
    extraEvidence = [],
    fallbackTarget = "",
    headerFindings = [],
}) {
    const evList = [...cleanEvidenceList(extraEvidence)];
    const reconFindingIds = [];
    const sourceSet = new Set();
    const entityIds = new Set();
    const relIds = new Set();
    const timestamps = [];

    for (const rf of reconFindings) {
        if (!rf || typeof rf !== "object") continue;
        if (rf.id) reconFindingIds.push(String(rf.id));
        if (rf.sourceModule) sourceSet.add(rf.sourceModule);
        if (rf.observedAt) timestamps.push(String(rf.observedAt));

        const rawEv = typeof rf.evidence === "string" ? rf.evidence.trim() : "";
        if (rawEv && !PLACEHOLDERS.has(rawEv.toLowerCase())) {
            evList.push(redactSensitiveText(rawEv));
        } else {
            const matchedHdr = (headerFindings || []).find(
                (h) => h?.header && String(rf.title || "").toLowerCase().includes(h.header.toLowerCase())
            );
            if (matchedHdr) {
                evList.push(
                    `HTTP header '${matchedHdr.header}' status '${matchedHdr.status}' on ${rf.affectedAsset || fallbackTarget || "target"} (Recon: ${rf.id || "headers"})`
                );
            }
        }
    }

    for (const ent of entities) {
        if (!ent?.id) continue;
        entityIds.add(ent.id);
        for (const s of ent.sources || []) sourceSet.add(s);
        for (const ev of cleanEvidenceList(ent.evidences || [])) evList.push(ev);
        if (ent.firstObservedAt) timestamps.push(ent.firstObservedAt);
        if (ent.lastObservedAt) timestamps.push(ent.lastObservedAt);
    }

    for (const rel of relationships) {
        if (!rel?.id) continue;
        relIds.add(rel.id);
        if (rel.sourceId) entityIds.add(rel.sourceId);
        if (rel.targetId) entityIds.add(rel.targetId);
        for (const s of rel.evidenceSources || []) sourceSet.add(s);
        for (const ev of cleanEvidenceList(rel.evidences || [])) evList.push(ev);
        if (rel.firstObservedAt) timestamps.push(rel.firstObservedAt);
        if (rel.lastObservedAt) timestamps.push(rel.lastObservedAt);
    }

    const sortedTs = timestamps.filter(Boolean).sort();
    const nowIso = new Date().toISOString();

    return {
        evidenceReferences: Array.from(new Set(evList)),
        reconFindingIds: Array.from(new Set(reconFindingIds)),
        supportingEntities: Array.from(entityIds),
        supportingRelationships: Array.from(relIds),
        sourceModules: Array.from(sourceSet),
        firstObserved: sortedTs[0] || nowIso,
        lastObserved: sortedTs[sortedTs.length - 1] || nowIso,
    };
}

module.exports = {
    cleanEvidenceList,
    mapFindingEvidence,
};
