function validateCorrelationGraph(graph) {
    const entities = Array.isArray(graph?.entities) ? graph.entities : [];
    const relationships = Array.isArray(graph?.relationships) ? graph.relationships : [];
    const correlatedFindings = Array.isArray(graph?.correlatedFindings) ? graph.correlatedFindings : [];

    const entityIds = new Set();
    const validEntities = [];
    for (const ent of entities) {
        if (!ent || !ent.id || !ent.type || !ent.value) continue;
        if (entityIds.has(ent.id)) continue;
        entityIds.add(ent.id);
        validEntities.push(ent);
    }

    const relIds = new Set();
    const validRelationships = [];
    for (const rel of relationships) {
        if (!rel || !rel.id || !rel.sourceId || !rel.targetId || !rel.type) continue;
        if (!entityIds.has(rel.sourceId) || !entityIds.has(rel.targetId)) continue;
        if (rel.sourceId === rel.targetId) continue; // prevent self-loops
        if (relIds.has(rel.id)) continue;
        relIds.add(rel.id);
        validRelationships.push(rel);
    }

    const findingIds = new Set();
    const validFindings = [];
    for (const f of correlatedFindings) {
        if (!f || !f.id || !f.title) continue;
        if (findingIds.has(f.id)) continue;
        findingIds.add(f.id);
        validFindings.push({
            ...f,
            relatedEntities: (Array.isArray(f.relatedEntities) ? f.relatedEntities : []).filter((id) =>
                entityIds.has(id)
            ),
            relationshipIds: (Array.isArray(f.relationshipIds) ? f.relationshipIds : []).filter((id) =>
                relIds.has(id)
            ),
        });
    }

    return {
        entities: validEntities,
        relationships: validRelationships,
        correlatedFindings: validFindings,
        summary: {
            entityCount: validEntities.length,
            relationshipCount: validRelationships.length,
            correlatedFindingCount: validFindings.length,
        },
    };
}

module.exports = {
    validateCorrelationGraph,
};
