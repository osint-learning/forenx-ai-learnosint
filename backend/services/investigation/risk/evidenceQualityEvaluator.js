const { SOURCE_RELIABILITY } = require("../correlation/correlationScorer");

const STALE_THRESHOLD_DAYS = 30;

const PLACEHOLDER_EVIDENCE = new Set(["-", "n/a", "none", "unknown", "null", "undefined"]);

function evaluateEvidenceQuality(finding = {}, nowMs = Date.now()) {
    const rawEvidences = [
        ...(Array.isArray(finding.evidenceData) ? finding.evidenceData : []),
        ...(Array.isArray(finding.relatedEvidence) ? finding.relatedEvidence : []),
        ...(Array.isArray(finding.supportingEvidence) ? finding.supportingEvidence : []),
        ...(typeof finding.evidence === "string" && finding.evidence.trim() ? [finding.evidence] : []),
    ];

    const uniqueEvidences = Array.from(
        new Set(
            rawEvidences
                .map((e) => String(e || "").trim())
                .filter((e) => e && !PLACEHOLDER_EVIDENCE.has(e.toLowerCase()))
        )
    );

    const rawSources = [
        ...(Array.isArray(finding.sourceModules) ? finding.sourceModules : []),
        ...(typeof finding.sourceModule === "string" && finding.sourceModule.trim() ? [finding.sourceModule] : []),
        ...(typeof finding.source === "string" && finding.source.trim() ? [finding.source] : []),
    ];
    const uniqueSources = Array.from(new Set(rawSources.map((s) => s.trim()).filter(Boolean)));

    const hasConflict = Boolean(finding.hasConflict || (Array.isArray(finding.conflictingSignals) && finding.conflictingSignals.length > 0));
    const observedTs = finding.observedAt || finding.lastObservedAt || finding.createdAt || finding.collectedAt || null;
    let isStale = false;
    if (observedTs) {
        const parsedMs = Date.parse(observedTs);
        if (!Number.isNaN(parsedMs)) {
            const ageDays = (nowMs - parsedMs) / (1000 * 60 * 60 * 24);
            if (ageDays > STALE_THRESHOLD_DAYS) isStale = true;
        }
    }

    // Sufficiency check: requires at least one concrete evidence item OR a recognized source with description
    const hasDescription = typeof finding.description === "string" && finding.description.trim().length >= 10;
    const isSufficient = uniqueEvidences.length > 0 || (uniqueSources.length > 0 && hasDescription && finding.explicitlyUnsupported !== true);

    if (!isSufficient) {
        return {
            score: 0,
            isSufficient: false,
            uniqueEvidenceCount: uniqueEvidences.length,
            uniqueSourceCount: uniqueSources.length,
            uniqueEvidences,
            uniqueSources,
            hasConflict,
            isStale,
            directObservation: false,
        };
    }

    const sourceScores = uniqueSources.map((s) => SOURCE_RELIABILITY[s] ?? 75);
    const reliability = sourceScores.length > 0 ? Math.max(...sourceScores) : 70;
    const completenessBonus = uniqueEvidences.length >= 2 ? 10 : uniqueEvidences.length === 1 ? 5 : 0;
    const multiSourceBonus = uniqueSources.length >= 2 ? 10 : 0;
    const directObservation = finding.directObservation !== false;
    const directPenalty = directObservation ? 0 : -15;
    const conflictPenalty = hasConflict ? -20 : 0;
    const stalePenalty = isStale ? -12 : 0;

    const score = Math.max(
        10,
        Math.min(100, Math.round(reliability + completenessBonus + multiSourceBonus + directPenalty + conflictPenalty + stalePenalty))
    );

    return {
        score,
        isSufficient: true,
        uniqueEvidenceCount: uniqueEvidences.length,
        uniqueSourceCount: uniqueSources.length,
        uniqueEvidences,
        uniqueSources,
        hasConflict,
        isStale,
        directObservation,
    };
}

module.exports = {
    evaluateEvidenceQuality,
    STALE_THRESHOLD_DAYS,
};
