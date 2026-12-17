const { deduplicateSources } = require("../provenanceService");

function collectEvidenceRefsFromRecord(record) {
    const refs = [];
    const p = record?.payload || {};
    const prov = record?.provenance || {};

    if (record.recordType === "evidence") {
        refs.push({
            evidenceId: p.evidenceId || prov.originalRecordId || record.recordId,
            sourceModule: p.sourceModule || prov.sourceModule || "Unknown",
            sourceTool: prov.sourceTool || null,
            description: p.description || record.summary || record.title,
            verificationStatus: p.verificationStatus || "Collected",
            observedAt: prov.observedAt || null,
            collectedAt: prov.collectedAt || null,
        });
    } else if (record.recordType === "finding") {
        for (const ev of Array.isArray(p.linkedEvidence) ? p.linkedEvidence : []) {
            if (!ev) continue;
            refs.push({
                evidenceId: ev.evidenceId || ev.id || null,
                sourceModule: ev.sourceModule || prov.sourceModule || "Unknown",
                sourceTool: prov.sourceTool || null,
                description: ev.description || "",
                verificationStatus: ev.verificationStatus || "Verified",
                observedAt: ev.observedAt || prov.observedAt || null,
                collectedAt: ev.collectedAt || prov.collectedAt || null,
            });
        }
    } else {
        for (const evId of Array.isArray(prov.evidenceIds) ? prov.evidenceIds : []) {
            refs.push({
                evidenceId: evId,
                sourceModule: prov.sourceModule || "Unknown",
                sourceTool: prov.sourceTool || null,
                description: record.summary || record.title,
                verificationStatus: "Observed",
                observedAt: prov.observedAt || null,
                collectedAt: prov.collectedAt || null,
            });
        }
    }

    return refs.filter((r) => r.evidenceId || r.description);
}

/**
 * Correlate multi-source evidence for two intelligence records while
 * deduplicating same-source evidence so it cannot inflate confirmation.
 */
function correlateEvidenceForPair(recordA, recordB) {
    const refsA = collectEvidenceRefsFromRecord(recordA);
    const refsB = collectEvidenceRefsFromRecord(recordB);

    const idsA = new Set(refsA.map((r) => r.evidenceId).filter(Boolean));
    const sharedEvidenceIds = Array.from(
        new Set(refsB.map((r) => r.evidenceId).filter((id) => id && idsA.has(id)))
    );

    const allRefs = [...refsA, ...refsB];
    const dedupByEvId = new Map();
    for (const r of allRefs) {
        const key = r.evidenceId || `${r.sourceModule}:${r.description}`;
        if (!dedupByEvId.has(key)) {
            dedupByEvId.set(key, r);
        }
    }

    const uniqueRefs = Array.from(dedupByEvId.values());
    const supportingEvidence = uniqueRefs.filter((r) => r.verificationStatus !== "Conflicting");
    const conflictingEvidence = uniqueRefs.filter((r) => r.verificationStatus === "Conflicting");

    const independentSources = deduplicateSources(
        supportingEvidence.map((r) => ({
            sourceModule: r.sourceModule,
            sourceTool: r.sourceTool,
            originalRecordId: r.evidenceId,
            observedAt: r.observedAt,
            collectedAt: r.collectedAt,
        }))
    );

    const hasDirectObservation =
        recordA?.recordType !== "entity" && recordB?.recordType !== "entity";

    return {
        supportingEvidenceIds: supportingEvidence.map((e) => e.evidenceId).filter(Boolean),
        conflictingEvidenceIds: conflictingEvidence.map((e) => e.evidenceId).filter(Boolean),
        supportingEvidence,
        conflictingEvidence,
        sharedEvidenceIds,
        independentSourceCount: new Set(independentSources.map((s) => s.sourceModule)).size,
        independentSources,
        overlappingEvidenceCount: sharedEvidenceIds.length,
        observationClassification: hasDirectObservation ? "Direct Observation" : "Inferred",
    };
}

module.exports = {
    collectEvidenceRefsFromRecord,
    correlateEvidenceForPair,
};
