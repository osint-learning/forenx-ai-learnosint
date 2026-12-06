const { recalculateFindingConfidence } = require("./findingConfidenceEngine");

const SEVERITY_RANK = {
    Critical: 5,
    High: 4,
    Medium: 3,
    Low: 2,
    Informational: 1,
};

function normalizeAssetsKey(affectedAssets = []) {
    return Array.from(
        new Set(
            (Array.isArray(affectedAssets) ? affectedAssets : [])
                .map((a) => String(a || "").trim().toLowerCase())
                .filter(Boolean)
        )
    )
        .sort()
        .join(",");
}

function extractSemanticSignature(f = {}) {
    const text = `${f.title || ""} ${f.description || ""}`.toLowerCase();
    const assetsKey = normalizeAssetsKey(f.affectedAssets);

    if (/\bcontent-security-policy\b|\bcsp\b/.test(text) && /\bmissing\b|\babsent\b|\bno\b/.test(text)) {
        return `semantic::header_missing_csp::${assetsKey}`;
    }
    if (/\bstrict-transport-security\b|\bhsts\b/.test(text) && /\bmissing\b|\babsent\b|\bno\b/.test(text)) {
        return `semantic::header_missing_hsts::${assetsKey}`;
    }
    if (/\bx-frame-options\b/.test(text) && /\bmissing\b|\babsent\b/.test(text)) {
        return `semantic::header_missing_xfo::${assetsKey}`;
    }
    if (/\bspf\b/.test(text) && /\bsoftfail\b|\bmissing\b|\bweak\b|\b~all\b/.test(text)) {
        return `semantic::dns_spf_weak::${assetsKey}`;
    }
    if (/\bdmarc\b/.test(text) && /\bmissing\b|\bweak\b|\bnone\b/.test(text)) {
        return `semantic::dns_dmarc_weak::${assetsKey}`;
    }
    if (/\bhostname\s+mismatch\b|\bsan\s+mismatch\b/.test(text)) {
        return `semantic::ssl_hostname_mismatch::${assetsKey}`;
    }
    return null;
}

function detectObservationContradiction(a = {}, b = {}) {
    const textA = `${a.title || ""} ${a.description || ""} ${a.status || ""}`.toLowerCase();
    const textB = `${b.title || ""} ${b.description || ""} ${b.status || ""}`.toLowerCase();

    const pairs = [
        [/\bmissing\b|\babsent\b/, /\bpresent\b|\benabled\b|\bconfigured\b/],
        [/\bvalid\b|\bmatched\b/, /\binvalid\b|\bexpired\b|\bmismatch\b/],
        [/\bweak\b|\bsoftfail\b/, /\bstrong\b|\bhardfail\b|\benforced\b/],
    ];
    for (const [neg, pos] of pairs) {
        if ((neg.test(textA) && pos.test(textB)) || (pos.test(textA) && neg.test(textB))) {
            return true;
        }
    }
    return false;
}

function findMatchingCluster(clusters, candidate) {
    const invScope = candidate.investigationId || candidate.linkedEvidence?.[0]?.investigationId || "default";
    const exactTitleKey = `${invScope}::${(candidate.category || "").toLowerCase()}::${(candidate.title || "").trim().toLowerCase()}`;
    const semanticKey = extractSemanticSignature(candidate);
    const candReconIds = new Set((candidate.reconFindingIds || []).filter(Boolean));
    const candAssetsKey = normalizeAssetsKey(candidate.affectedAssets);

    for (const cluster of clusters) {
        if (cluster.invScope !== invScope) continue; // Strict investigation isolation

        const c = cluster.canonical;
        if (candidate.findingId && c.findingId === candidate.findingId) {
            return { cluster, reason: "exact_duplicate" };
        }
        const clusterTitleKey = `${cluster.invScope}::${(c.category || "").toLowerCase()}::${(c.title || "").trim().toLowerCase()}`;
        if (clusterTitleKey === exactTitleKey) {
            return { cluster, reason: "exact_duplicate" };
        }

        if (semanticKey && cluster.semanticKey === semanticKey) {
            return { cluster, reason: "semantic_duplicate" };
        }

        // Cross-module duplicate: shares concrete reconFindingId AND same affected asset scope & category
        if (candReconIds.size > 0 && cluster.reconIds.size > 0 && candAssetsKey === cluster.assetsKey) {
            const sharesReconId = Array.from(candReconIds).some((id) => cluster.reconIds.has(id));
            const sameCategory = (c.category || "").toLowerCase() === (candidate.category || "").toLowerCase();
            if (sharesReconId && sameCategory) {
                return { cluster, reason: "cross_module_duplicate" };
            }
        }
    }

    return null;
}

function deduplicateFindingsWithAudit(findings = []) {
    const clusters = [];

    for (const raw of Array.isArray(findings) ? findings : []) {
        if (!raw || !raw.title || !raw.category) continue;
        const invScope = raw.investigationId || raw.linkedEvidence?.[0]?.investigationId || "default";
        const match = findMatchingCluster(clusters, raw);

        if (!match) {
            clusters.push({
                invScope,
                semanticKey: extractSemanticSignature(raw),
                assetsKey: normalizeAssetsKey(raw.affectedAssets),
                reconIds: new Set((raw.reconFindingIds || []).filter(Boolean)),
                canonical: { ...raw },
                mergedFindingIds: [],
                reasons: [],
                conflicts: [],
                originalSourceModules: new Set(raw.sourceModules || []),
            });
            continue;
        }

        const { cluster, reason } = match;
        const existing = cluster.canonical;
        const hasContradiction = detectObservationContradiction(existing, raw);

        if (raw.findingId && raw.findingId !== existing.findingId) {
            cluster.mergedFindingIds.push(raw.findingId);
        }
        if (!cluster.reasons.includes(reason)) {
            cluster.reasons.push(reason);
        }
        for (const sm of raw.sourceModules || []) {
            cluster.originalSourceModules.add(sm);
        }
        for (const rfid of raw.reconFindingIds || []) {
            cluster.reconIds.add(rfid);
        }

        existing.affectedAssets = Array.from(new Set([...(existing.affectedAssets || []), ...(raw.affectedAssets || [])]));
        existing.evidenceReferences = Array.from(new Set([...(existing.evidenceReferences || []), ...(raw.evidenceReferences || [])]));

        const evMap = new Map();
        for (const ev of [...(existing.linkedEvidence || []), ...(raw.linkedEvidence || [])]) {
            if (!ev?.evidenceId) continue;
            if (!evMap.has(ev.evidenceId)) {
                evMap.set(ev.evidenceId, {
                    ...ev,
                    findingId: existing.findingId,
                    verificationStatus: hasContradiction ? "Conflicting" : ev.verificationStatus,
                });
            }
        }
        existing.linkedEvidence = Array.from(evMap.values());
        existing.reconFindingIds = Array.from(new Set([...(existing.reconFindingIds || []), ...(raw.reconFindingIds || [])]));
        existing.supportingEntities = Array.from(new Set([...(existing.supportingEntities || []), ...(raw.supportingEntities || [])]));
        existing.supportingRelationships = Array.from(new Set([...(existing.supportingRelationships || []), ...(raw.supportingRelationships || [])]));
        existing.sourceModules = Array.from(new Set([...(existing.sourceModules || []), ...(raw.sourceModules || [])]));
        existing.recommendations = Array.from(new Set([...(existing.recommendations || []), ...(raw.recommendations || [])]));
        existing.limitations = Array.from(new Set([...(existing.limitations || []), ...(raw.limitations || [])]));

        if ((SEVERITY_RANK[raw.severity] || 0) > (SEVERITY_RANK[existing.severity] || 0)) {
            existing.severity = raw.severity;
        }
        if (raw.firstObserved && (!existing.firstObserved || raw.firstObserved < existing.firstObserved)) {
            existing.firstObserved = raw.firstObserved;
        }
        if (raw.lastObserved && (!existing.lastObserved || raw.lastObserved > existing.lastObserved)) {
            existing.lastObserved = raw.lastObserved;
        }

        if (hasContradiction) {
            cluster.conflicts.push({
                conflictingFindingId: raw.findingId || null,
                conflictingTitle: raw.title,
                detail: "Contradictory observation merged with conflict flag preserved.",
            });
            existing.status = "Potential Anomaly";
            if (!existing.limitations.some((l) => /contradictory|conflicting/i.test(l))) {
                existing.limitations.push("Conflicting observations were recorded across supporting modules.");
            }
        }
    }

    const mergedAt = new Date().toISOString();
    const deduplicationHistory = [];
    const outputFindings = [];

    for (const cluster of clusters) {
        let finalFinding = cluster.canonical;
        const wasMerged = cluster.mergedFindingIds.length > 0 || cluster.reasons.length > 0;

        if (wasMerged) {
            finalFinding = recalculateFindingConfidence(finalFinding);
            const preservedEvidenceIds = (finalFinding.linkedEvidence || []).map((e) => e.evidenceId).filter(Boolean);
            const mergeRecord = {
                canonicalFindingId: finalFinding.findingId,
                mergedFindingIds: cluster.mergedFindingIds,
                deduplicationReason: cluster.reasons.join(", "),
                preservedEvidenceIds,
                originalSourceModules: Array.from(cluster.originalSourceModules),
                conflictRecorded: cluster.conflicts.length > 0,
                conflicts: cluster.conflicts,
                mergedAt,
            };
            deduplicationHistory.push(mergeRecord);
            finalFinding.deduplication = {
                status: cluster.conflicts.length > 0 ? "Merged with Conflict" : "Merged",
                ...mergeRecord,
                mergedCount: cluster.mergedFindingIds.length,
            };
        } else {
            finalFinding.deduplication = {
                status: "Unique",
                canonicalFindingId: finalFinding.findingId,
                mergedFindingIds: [],
                deduplicationReason: null,
                preservedEvidenceIds: (finalFinding.linkedEvidence || []).map((e) => e.evidenceId).filter(Boolean),
                originalSourceModules: Array.from(cluster.originalSourceModules),
                conflictRecorded: false,
                mergedCount: 0,
                mergedAt: null,
            };
        }

        outputFindings.push(finalFinding);
    }

    return {
        findings: outputFindings,
        deduplicationHistory,
        summary: {
            inputCount: Array.isArray(findings) ? findings.length : 0,
            outputCount: outputFindings.length,
            mergedGroupCount: deduplicationHistory.length,
            totalMergedDuplicates: deduplicationHistory.reduce((s, m) => s + Math.max(1, m.mergedFindingIds.length), 0),
        },
    };
}

function deduplicateGeneratedFindings(findings = []) {
    return deduplicateFindingsWithAudit(findings).findings;
}

module.exports = {
    extractSemanticSignature,
    detectObservationContradiction,
    deduplicateFindingsWithAudit,
    deduplicateGeneratedFindings,
};
