const { MIN_FINDING_CONFIDENCE } = require("./findingConfidenceEngine");

function validateGeneratedFindings(findings = [], osintCorrelation = {}) {
    const validEntityIds = new Set((osintCorrelation?.entities || []).map((e) => e.id));
    const validRelIds = new Set((osintCorrelation?.relationships || []).map((r) => r.id));

    const seenIds = new Set();
    const valid = [];

    for (const f of findings) {
        if (!f || !f.findingId || !f.title || !f.category) continue;
        if (seenIds.has(f.findingId)) continue;
        if (Number(f.confidence || 0) < MIN_FINDING_CONFIDENCE) continue;
        if (!Array.isArray(f.evidenceReferences) || f.evidenceReferences.length === 0) continue;

        seenIds.add(f.findingId);
        valid.push({
            ...f,
            supportingEntities: (Array.isArray(f.supportingEntities) ? f.supportingEntities : []).filter((id) =>
                validEntityIds.has(id)
            ),
            supportingRelationships: (Array.isArray(f.supportingRelationships) ? f.supportingRelationships : []).filter((id) =>
                validRelIds.has(id)
            ),
        });
    }

    return valid;
}

module.exports = {
    validateGeneratedFindings,
};
