const { stableId } = require("./entityNormalizer");
const { scoreRelationship } = require("./correlationScorer");

function createRelationshipBuilder(entities = []) {
    const relMap = new Map();
    const byId = new Map(entities.map((e) => [e.id, e]));

    function addRelationship({
        ruleId,
        ruleName,
        sourceId,
        targetId,
        type,
        evidence,
        evidenceSource,
        directObservation = true,
        hasConflict = false,
        isStale = false,
        explanation = "",
        limitations = "",
        timestamp = new Date().toISOString(),
    }) {
        if (!sourceId || !targetId || !type || sourceId === targetId) return null;
        if (!byId.has(sourceId) || !byId.has(targetId)) return null;

        const key = `${sourceId}:${type}:${targetId}`;
        const tsIso = new Date(timestamp || Date.now()).toISOString();

        if (!relMap.has(key)) {
            const scored = scoreRelationship({
                evidenceSources: evidenceSource ? [evidenceSource] : [],
                directObservation,
                independentSourceCount: 1,
                hasConflict,
                isStale,
            });
            const rel = {
                id: stableId("rel", key),
                ruleId,
                ruleName,
                sourceId,
                targetId,
                sourceValue: byId.get(sourceId).value,
                targetValue: byId.get(targetId).value,
                sourceType: byId.get(sourceId).type,
                targetType: byId.get(targetId).type,
                type,
                directObservation,
                evidences: evidence ? [String(evidence)] : [],
                evidenceSources: evidenceSource ? [evidenceSource] : [],
                confidence: scored.score,
                confidenceLabel: scored.label,
                confidenceBreakdown: scored.breakdown,
                firstObservedAt: tsIso,
                lastObservedAt: tsIso,
                explanation,
                limitations: limitations || (directObservation ? "Observed directly in collected investigation data." : "Inferred from shared technical attributes; does not prove common ownership."),
            };
            relMap.set(key, rel);
            return rel;
        }

        const existing = relMap.get(key);
        const isNewSource = Boolean(evidenceSource && !existing.evidenceSources.includes(evidenceSource));
        if (isNewSource) {
            existing.evidenceSources.push(evidenceSource);
        }
        if (evidence && !existing.evidences.includes(String(evidence))) {
            existing.evidences.push(String(evidence));
        }
        if (tsIso < existing.firstObservedAt) existing.firstObservedAt = tsIso;
        if (tsIso > existing.lastObservedAt) existing.lastObservedAt = tsIso;

        // Recalculate score only using distinct independent sources (duplicate same-source observations do not inflate)
        const rescored = scoreRelationship({
            evidenceSources: existing.evidenceSources,
            directObservation: existing.directObservation || directObservation,
            independentSourceCount: existing.evidenceSources.length,
            hasConflict,
            isStale,
        });
        existing.confidence = rescored.score;
        existing.confidenceLabel = rescored.label;
        existing.confidenceBreakdown = rescored.breakdown;
        return existing;
    }

    return {
        addRelationship,
        getRelationships: () => Array.from(relMap.values()),
    };
}

module.exports = {
    createRelationshipBuilder,
};
