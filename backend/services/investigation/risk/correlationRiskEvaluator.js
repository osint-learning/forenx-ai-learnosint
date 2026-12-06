function evaluateCorrelationRisk(finding = {}, osintCorrelation = {}) {
    const entities = Array.isArray(osintCorrelation?.entities) ? osintCorrelation.entities : [];
    const relationships = Array.isArray(osintCorrelation?.relationships) ? osintCorrelation.relationships : [];

    const explicitRelIds = new Set(Array.isArray(finding.relationshipIds) ? finding.relationshipIds : []);
    const explicitEntIds = new Set(Array.isArray(finding.relatedEntities) ? finding.relatedEntities : []);

    const titleLower = String(finding.title || "").toLowerCase();
    const catLower = String(finding.category || "").toLowerCase();

    const matchedRelationships = relationships.filter((r) => {
        if (explicitRelIds.has(r.id)) return true;
        if (explicitEntIds.has(r.sourceId) || explicitEntIds.has(r.targetId)) return true;
        if (catLower.includes("ssl") || titleLower.includes("ssl") || titleLower.includes("tls") || titleLower.includes("hsts")) {
            return r.type === "contains_san" || r.type === "references";
        }
        if (catLower.includes("dns") || titleLower.includes("spf") || titleLower.includes("dmarc") || titleLower.includes("mx")) {
            return r.type === "resolves_to" || r.type === "has_mx" || r.type === "has_ns";
        }
        if (catLower.includes("header") || titleLower.includes("csp") || titleLower.includes("x-frame")) {
            return r.type === "references" || r.type === "served_by";
        }
        if (catLower.includes("technology") || titleLower.includes("detected")) {
            return r.type === "uses_technology" || r.type === "served_by" || r.type === "hosted_on";
        }
        return false;
    });

    const relatedEntityIds = new Set(explicitEntIds);
    for (const r of matchedRelationships) {
        relatedEntityIds.add(r.sourceId);
        relatedEntityIds.add(r.targetId);
    }
    const matchedEntities = entities.filter((e) => relatedEntityIds.has(e.id));

    // Deduplicate relationships by type + normalized target so duplicate/alias edges do not double-count
    const uniqueRelMap = new Map();
    for (const r of matchedRelationships) {
        const dedupKey = `${r.type}:${String(r.targetValue || r.targetId || "").toLowerCase()}`;
        if (!uniqueRelMap.has(dedupKey)) {
            uniqueRelMap.set(dedupKey, r);
        }
    }
    const dedupedRelationships = Array.from(uniqueRelMap.values());

    if (dedupedRelationships.length === 0) {
        return {
            score: 25,
            relatedEntities: matchedEntities,
            relatedRelationships: [],
            independentSourceCount: 0,
        };
    }

    const avgRelConf =
        dedupedRelationships.reduce((sum, r) => sum + Number(r.confidence || 50), 0) / dedupedRelationships.length;
    const independentSources = new Set(dedupedRelationships.flatMap((r) => r.evidenceSources || []));
    const distinctRelTypes = new Set(dedupedRelationships.map((r) => r.type));

    // Scale base from relationship confidence (capped at 75 for single source),
    // and add independent-source corroboration bonus (+10 per extra distinct source, max +20)
    // plus +5 when multiple distinct relationship types corroborate.
    const baseScore = Math.min(75, Math.round(avgRelConf * 0.75));
    const independentBonus = independentSources.size > 1 ? Math.min(20, (independentSources.size - 1) * 10) : 0;
    const typeDiversityBonus = distinctRelTypes.size >= 2 ? 5 : 0;

    const score = Math.max(10, Math.min(100, baseScore + independentBonus + typeDiversityBonus));
    return {
        score,
        relatedEntities: matchedEntities,
        relatedRelationships: dedupedRelationships,
        independentSourceCount: independentSources.size,
    };
}

module.exports = {
    evaluateCorrelationRisk,
};
