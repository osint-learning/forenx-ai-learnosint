const { SOURCE_RELIABILITY } = require("../../investigation/correlation/correlationScorer");
const { buildProvenance, parseIsoOrNull } = require("../provenanceService");
const { TRUST_CLASSIFICATIONS } = require("./cryptoNormalizerService");

function computeCryptoConfidence(obs = {}, referenceTime = new Date()) {
    if (!obs || obs.trustClassification === TRUST_CLASSIFICATIONS.UNKNOWN || !obs.originalObservedValue) {
        return {
            score: null,
            label: "Unavailable",
            reason: "Observation value or cryptographic metadata is unavailable.",
        };
    }

    if (obs.trustClassification === TRUST_CLASSIFICATIONS.AI_HYPOTHESIS) {
        return {
            score: null,
            label: "Unverified AI Hypothesis",
            reason: "AI hypotheses cannot establish cryptographic algorithm presence.",
        };
    }

    const sourceReliability = SOURCE_RELIABILITY[obs.source] ?? 78;
    const directness = obs.trustClassification === TRUST_CLASSIFICATIONS.OBSERVED_FACT ? 95 : 70;
    const paramCompleteness = (obs.keySize || obs.namedCurve || obs.tlsVersion || obs.cipherSuite) ? 90 : 60;

    let freshness = 55;
    let freshnessNote = "Observation timestamp unavailable";
    const obsMs = obs.observedAt ? Date.parse(obs.observedAt) : NaN;
    if (Number.isFinite(obsMs)) {
        const refMs = referenceTime instanceof Date ? referenceTime.getTime() : Date.now();
        const ageDays = Math.max(0, Math.round((refMs - obsMs) / (1000 * 60 * 60 * 24)));
        if (ageDays <= 7) {
            freshness = 100;
            freshnessNote = `Fresh (${ageDays}d old)`;
        } else if (ageDays <= 30) {
            freshness = 80;
            freshnessNote = `Aging (${ageDays}d old)`;
        } else {
            freshness = 50;
            freshnessNote = `Stale (${ageDays}d old; >30d)`;
        }
    }

    const score = Math.round(
        0.30 * sourceReliability +
        0.30 * directness +
        0.20 * paramCompleteness +
        0.20 * freshness
    );

    const label = score >= 80 ? "High" : score >= 60 ? "Moderate" : "Low";
    return {
        score,
        label,
        reason: `Source=${sourceReliability}%, Directness=${directness}%, Params=${paramCompleteness}%, Freshness=${freshness}% (${freshnessNote}).`,
    };
}

/**
 * Attach ForenX provenance and deterministic confidence to normalized
 * cryptographic observations while deduplicating identical records.
 */
function buildCryptoEvidenceRecords(investigation = {}, observations = [], options = {}) {
    const invId = investigation._id ? String(investigation._id) : null;
    const userId = investigation.user ? String(investigation.user) : null;
    const collectedAt = parseIsoOrNull(investigation.createdAt);
    const seenIds = new Set();
    const records = [];
    let duplicateCount = 0;

    for (const obs of Array.isArray(observations) ? observations : []) {
        if (!obs || !obs.observationId) continue;
        if (seenIds.has(obs.observationId)) {
            duplicateCount++;
            continue;
        }
        seenIds.add(obs.observationId);

        const confidence = computeCryptoConfidence(obs, options.referenceTime || new Date());
        const provenance = buildProvenance({
            sourceModule: obs.source || "SSL Certificate Analysis",
            sourceTool: "ForenX TLS Inspector",
            originalRecordId: obs.observationId,
            investigationId: invId,
            userId,
            observedAt: obs.observedAt,
            collectedAt,
            sourceTarget: obs.target,
            evidenceIds: obs.evidenceRef ? [obs.evidenceRef] : [],
            originalConfidence: confidence.score,
        });

        records.push({
            ...obs,
            investigationId: invId,
            confidence,
            provenance,
        });
    }

    return {
        records,
        duplicateCount,
    };
}

module.exports = {
    computeCryptoConfidence,
    buildCryptoEvidenceRecords,
};
