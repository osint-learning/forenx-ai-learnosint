function validateRiskAssessments(assessments = [], osintCorrelation = {}) {
    const validEntityIds = new Set((osintCorrelation?.entities || []).map((e) => e.id));
    const validRelIds = new Set((osintCorrelation?.relationships || []).map((r) => r.id));

    const seenIds = new Set();
    const validated = [];

    for (const a of assessments) {
        if (!a || !a.assessmentId || !a.title) continue;
        if (seenIds.has(a.assessmentId)) continue;
        seenIds.add(a.assessmentId);

        validated.push({
            ...a,
            relatedEntities: (Array.isArray(a.relatedEntities) ? a.relatedEntities : []).filter((id) =>
                validEntityIds.has(id)
            ),
            relatedRelationships: (Array.isArray(a.relatedRelationships) ? a.relatedRelationships : []).filter((id) =>
                validRelIds.has(id)
            ),
        });
    }

    return validated;
}

module.exports = {
    validateRiskAssessments,
};
