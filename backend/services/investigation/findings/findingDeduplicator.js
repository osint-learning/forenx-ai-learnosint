function deduplicateGeneratedFindings(findings = []) {
    const map = new Map();

    for (const f of findings) {
        if (!f || !f.title || !f.category) continue;
        const key = `${f.category.toLowerCase()}::${f.title.toLowerCase()}`;
        if (!map.has(key)) {
            map.set(key, { ...f });
            continue;
        }
        const existing = map.get(key);
        existing.affectedAssets = Array.from(new Set([...(existing.affectedAssets || []), ...(f.affectedAssets || [])]));
        existing.evidenceReferences = Array.from(new Set([...(existing.evidenceReferences || []), ...(f.evidenceReferences || [])]));
        const evMap = new Map();
        for (const ev of [...(existing.linkedEvidence || []), ...(f.linkedEvidence || [])]) {
            if (ev?.evidenceId && !evMap.has(ev.evidenceId)) evMap.set(ev.evidenceId, ev);
        }
        existing.linkedEvidence = Array.from(evMap.values());
        existing.reconFindingIds = Array.from(new Set([...(existing.reconFindingIds || []), ...(f.reconFindingIds || [])]));
        existing.supportingEntities = Array.from(new Set([...(existing.supportingEntities || []), ...(f.supportingEntities || [])]));
        existing.supportingRelationships = Array.from(new Set([...(existing.supportingRelationships || []), ...(f.supportingRelationships || [])]));
        existing.sourceModules = Array.from(new Set([...(existing.sourceModules || []), ...(f.sourceModules || [])]));
        existing.recommendations = Array.from(new Set([...(existing.recommendations || []), ...(f.recommendations || [])]));
        existing.confidence = Math.max(existing.confidence || 0, f.confidence || 0);
        if (f.firstObserved && (!existing.firstObserved || f.firstObserved < existing.firstObserved)) {
            existing.firstObserved = f.firstObserved;
        }
        if (f.lastObserved && (!existing.lastObserved || f.lastObserved > existing.lastObserved)) {
            existing.lastObserved = f.lastObserved;
        }
    }

    return Array.from(map.values());
}

module.exports = {
    deduplicateGeneratedFindings,
};
