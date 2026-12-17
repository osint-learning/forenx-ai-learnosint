const { SOURCE_RELIABILITY } = require("../../investigation/correlation/correlationScorer");
const { parseIsoOrNull } = require("../provenanceService");

function computeAgeDays(timestamps = [], referenceTime = new Date()) {
    const validMs = (Array.isArray(timestamps) ? timestamps : [])
        .map((t) => Date.parse(t))
        .filter((ms) => Number.isFinite(ms));
    if (validMs.length === 0) return { newestAgeDays: null };
    const refMs = referenceTime instanceof Date ? referenceTime.getTime() : Date.parse(referenceTime) || Date.now();
    const newestMs = Math.max(...validMs);
    return { newestAgeDays: Math.round(Math.max(0, (refMs - newestMs) / (1000 * 60 * 60 * 24))) };
}

const RELIABILITY_WEIGHTS = {
    sourceQuality: 0.22,
    sourceIndependence: 0.15,
    evidenceFreshness: 0.13,
    evidenceDirectness: 0.15,
    crossToolCorroboration: 0.15,
    evidenceConsistency: 0.12,
    provenanceCompleteness: 0.08,
};

function classifyReliability(score) {
    if (score === null || score === undefined) return "Unavailable";
    if (score >= 80) return "High";
    if (score >= 60) return "Moderate";
    if (score >= 40) return "Low";
    return "Very Low";
}

/**
 * Evaluate a single evidence record across seven documented, deterministic
 * dimensions without fabricating missing metadata or double-counting duplicates.
 */
function evaluateSingleEvidenceReliability(ev, context = {}) {
    const {
        allSupportingModules = [],
        corroboratingToolsCount = 0,
        hasContradiction = false,
        referenceTime = new Date(),
        isDuplicateInFinding = false,
    } = context;

    if (!ev || typeof ev !== "object") {
        return null;
    }

    const sourceModule = ev.sourceModule || ev.source || null;
    const evidenceId = ev.evidenceId || ev.id || null;
    const observedIso = parseIsoOrNull(ev.observedAt);
    const collectedIso = parseIsoOrNull(ev.collectedAt);
    const effectiveTs = observedIso || collectedIso;

    // 1. Source Quality (Q)
    const knownQuality = sourceModule ? SOURCE_RELIABILITY[sourceModule] : undefined;
    const sourceQuality = knownQuality !== undefined ? knownQuality : (sourceModule ? 65 : 40);
    const sourceQualityDetail = knownQuality !== undefined
        ? `Known module reliability for '${sourceModule}' (${knownQuality}/100).`
        : (sourceModule ? `Unregistered source '${sourceModule}' assigned conservative baseline (65/100).` : "Missing source module (40/100).");

    // 2. Source Independence (I)
    const sameModuleCount = sourceModule
        ? allSupportingModules.filter((m) => m === sourceModule).length
        : 1;
    const sourceIndependence = isDuplicateInFinding
        ? 25
        : (sameModuleCount > 1 ? 45 : 100);
    const sourceIndependenceDetail = isDuplicateInFinding
        ? "Duplicate evidence reference from the same underlying source (excluded from corroboration)."
        : sameModuleCount > 1
            ? `Shares source module '${sourceModule}' with ${sameModuleCount - 1} other item(s) on this finding.`
            : "Independent source module for this finding.";

    // 3. Evidence Freshness (F)
    let evidenceFreshness = 50;
    let freshnessAvailable = false;
    let freshnessDetail = "Observation/collection timestamp unavailable (neutral 50/100; missing metadata distinguished from stale evidence).";
    if (effectiveTs) {
        freshnessAvailable = true;
        const fresh = computeAgeDays([effectiveTs], referenceTime);
        if (fresh.newestAgeDays !== null && fresh.newestAgeDays > 30) {
            evidenceFreshness = 45;
            freshnessDetail = `Stale evidence (${fresh.newestAgeDays}d old; >30d threshold).`;
        } else if (fresh.newestAgeDays !== null && fresh.newestAgeDays > 7) {
            evidenceFreshness = 75;
            freshnessDetail = `Aging evidence (${fresh.newestAgeDays}d old; 8-30d window).`;
        } else {
            evidenceFreshness = 100;
            freshnessDetail = `Fresh evidence (${fresh.newestAgeDays ?? 0}d old; <=7d).`;
        }
    }

    // 4. Evidence Directness (D)
    const isDirect = ev.directObservation !== false && !/inferred|correlat/i.test(sourceModule || "");
    const evidenceDirectness = isDirect ? 95 : 55;
    const directnessDetail = isDirect
        ? "Direct technical observation from reconnaissance/inspection."
        : "Inferred or derived correlation rather than direct observation.";

    // 5. Cross-Tool Corroboration (C)
    const toolCount = Math.max(0, Number(corroboratingToolsCount) || 0);
    const crossToolCorroboration = Math.min(100, 40 + toolCount * 30);
    const corroborationDetail = toolCount > 0
        ? `Corroborated across ${toolCount} additional independent tool(s)/correlation(s).`
        : "No cross-tool corroboration detected for this evidence.";

    // 6. Evidence Consistency (S)
    const isConflicting = ev.verificationStatus === "Conflicting" || Boolean(hasContradiction);
    const evidenceConsistency = isConflicting ? 30 : 100;
    const consistencyDetail = isConflicting
        ? "Contradicted by conflicting evidence or cross-tool discrepancy."
        : "Consistent with other observed investigation records.";

    // 7. Provenance Completeness (P)
    const hasMod = Boolean(sourceModule);
    const hasId = Boolean(evidenceId || ev.originalReference);
    const hasTs = Boolean(effectiveTs);
    const provPoints = (hasMod ? 40 : 0) + (hasId ? 30 : 0) + (hasTs ? 30 : 0);
    const provenanceCompleteness = Math.max(20, provPoints);
    const provenanceDetail = hasMod && hasId && hasTs
        ? "Complete provenance (source module, identifier, and timestamp present)."
        : `Partial provenance (missing: ${[!hasMod && "sourceModule", !hasId && "identifier", !hasTs && "timestamp"].filter(Boolean).join(", ")}).`;

    const overallScore = Math.round(
        sourceQuality * RELIABILITY_WEIGHTS.sourceQuality +
        sourceIndependence * RELIABILITY_WEIGHTS.sourceIndependence +
        evidenceFreshness * RELIABILITY_WEIGHTS.evidenceFreshness +
        evidenceDirectness * RELIABILITY_WEIGHTS.evidenceDirectness +
        crossToolCorroboration * RELIABILITY_WEIGHTS.crossToolCorroboration +
        evidenceConsistency * RELIABILITY_WEIGHTS.evidenceConsistency +
        provenanceCompleteness * RELIABILITY_WEIGHTS.provenanceCompleteness
    );

    const limitations = [];
    if (!freshnessAvailable) limitations.push("Missing timestamp prevents freshness verification.");
    if (isDuplicateInFinding) limitations.push("Duplicate same-source record does not provide independent confirmation.");
    if (isConflicting) limitations.push("Conflicting observation lowers reliability.");

    return {
        evidenceId: evidenceId || "unidentified",
        sourceModule: sourceModule || "Unknown",
        description: ev.description || null,
        observedAt: observedIso,
        collectedAt: collectedIso,
        freshnessAvailable,
        isDuplicateInFinding,
        overallReliabilityScore: overallScore,
        reliabilityLabel: classifyReliability(overallScore),
        dimensions: {
            sourceQuality: { score: sourceQuality, weight: RELIABILITY_WEIGHTS.sourceQuality, explanation: sourceQualityDetail },
            sourceIndependence: { score: sourceIndependence, weight: RELIABILITY_WEIGHTS.sourceIndependence, explanation: sourceIndependenceDetail },
            evidenceFreshness: { score: evidenceFreshness, weight: RELIABILITY_WEIGHTS.evidenceFreshness, explanation: freshnessDetail },
            evidenceDirectness: { score: evidenceDirectness, weight: RELIABILITY_WEIGHTS.evidenceDirectness, explanation: directnessDetail },
            crossToolCorroboration: { score: crossToolCorroboration, weight: RELIABILITY_WEIGHTS.crossToolCorroboration, explanation: corroborationDetail },
            evidenceConsistency: { score: evidenceConsistency, weight: RELIABILITY_WEIGHTS.evidenceConsistency, explanation: consistencyDetail },
            provenanceCompleteness: { score: provenanceCompleteness, weight: RELIABILITY_WEIGHTS.provenanceCompleteness, explanation: provenanceDetail },
        },
        limitations,
    };
}

/**
 * Evaluate all evidence items for a finding while deduplicating identical
 * evidence IDs/descriptions so duplicates cannot inflate reliability.
 */
function evaluateFindingEvidenceReliability(linkedEvidence = [], context = {}) {
    const rawList = Array.isArray(linkedEvidence) ? linkedEvidence : [];
    if (rawList.length === 0) {
        return {
            totalRawEvidence: 0,
            uniqueEvidenceCount: 0,
            duplicateEvidenceCount: 0,
            independentSourceCount: 0,
            averageReliabilityScore: null,
            reliabilityLabel: "Unavailable",
            items: [],
            limitations: ["No evidence records attached to this finding."],
        };
    }

    const seenKeys = new Set();
    const uniqueModules = new Set();
    const allModules = rawList.map((e) => e?.sourceModule || e?.source).filter(Boolean);
    const items = [];
    let duplicateCount = 0;

    for (const ev of rawList) {
        if (!ev || typeof ev !== "object") continue;
        const key = ev.evidenceId || `${ev.sourceModule || ""}:${ev.description || ""}`;
        const isDup = seenKeys.has(key);
        if (isDup) duplicateCount++;
        seenKeys.add(key);

        if (!isDup && (ev.sourceModule || ev.source)) {
            uniqueModules.add(ev.sourceModule || ev.source);
        }

        const evaluated = evaluateSingleEvidenceReliability(ev, {
            ...context,
            allSupportingModules: allModules,
            isDuplicateInFinding: isDup,
        });
        if (evaluated) items.push(evaluated);
    }

    const uniqueItems = items.filter((i) => !i.isDuplicateInFinding);
    const avgScore = uniqueItems.length > 0
        ? Math.round(uniqueItems.reduce((sum, i) => sum + i.overallReliabilityScore, 0) / uniqueItems.length)
        : null;

    const limitations = [];
    if (duplicateCount > 0) {
        limitations.push(`${duplicateCount} duplicate evidence record(s) excluded from independent corroboration.`);
    }
    if (uniqueModules.size === 1) {
        limitations.push("All evidence originates from a single source module.");
    }

    return {
        totalRawEvidence: rawList.length,
        uniqueEvidenceCount: uniqueItems.length,
        duplicateEvidenceCount: duplicateCount,
        independentSourceCount: uniqueModules.size,
        averageReliabilityScore: avgScore,
        reliabilityLabel: classifyReliability(avgScore),
        items,
        limitations,
    };
}

module.exports = {
    RELIABILITY_WEIGHTS,
    classifyReliability,
    computeAgeDays,
    evaluateSingleEvidenceReliability,
    evaluateFindingEvidenceReliability,
};
