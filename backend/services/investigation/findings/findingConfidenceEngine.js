const { SOURCE_RELIABILITY } = require("../correlation/correlationScorer");

const MIN_FINDING_CONFIDENCE = 40;

const DETECTION_METHOD_LABELS = {
    "Security Header Analysis": "Direct HTTP Observation",
    "Website Inspector": "Direct HTTP Observation",
    "Domain & DNS": "DNS Resolution",
    "SSL/TLS Inspector": "SSL Certificate Inspection",
    "Technology Detection": "Technology Fingerprinting",
    "OSINT Correlation": "Cross-Source Correlation",
    "WHOIS Lookup": "WHOIS Registration Lookup",
    "robots.txt": "Direct HTTP Observation",
};

function classifyFindingConfidence(score) {
    const num = Number(score || 0);
    if (num >= 90) return "Very High";
    if (num >= 70) return "High";
    if (num >= MIN_FINDING_CONFIDENCE) return "Moderate";
    if (num >= 1) return "Low";
    return "Insufficient Evidence";
}

function inferDetectionMethod(uniqueSources = [], directObservation = true) {
    if (uniqueSources.length > 1) return "Cross-Source Correlation";
    const primary = uniqueSources[0] || "";
    if (DETECTION_METHOD_LABELS[primary]) return DETECTION_METHOD_LABELS[primary];
    return directObservation ? "Direct Observation" : "Inferred Relationship";
}

function evaluateFreshness(timestamps = [], referenceTime = new Date()) {
    const validMs = timestamps
        .map((t) => Date.parse(t))
        .filter((ms) => Number.isFinite(ms));
    if (validMs.length === 0) {
        return { freshnessLabel: "Current", freshnessAdjustment: 0, newestAgeDays: null };
    }
    const refMs = referenceTime instanceof Date ? referenceTime.getTime() : Date.parse(referenceTime) || Date.now();
    const newestMs = Math.max(...validMs);
    const ageDays = Math.max(0, (refMs - newestMs) / (1000 * 60 * 60 * 24));
    if (ageDays > 30) {
        return { freshnessLabel: "Stale (>30d)", freshnessAdjustment: -8, newestAgeDays: Math.round(ageDays) };
    }
    if (ageDays > 7) {
        return { freshnessLabel: "Aging (8-30d)", freshnessAdjustment: -3, newestAgeDays: Math.round(ageDays) };
    }
    return { freshnessLabel: "Fresh (<=7d)", freshnessAdjustment: 0, newestAgeDays: Math.round(ageDays) };
}

function detectNewerContradiction(linkedEvidence = []) {
    if (!Array.isArray(linkedEvidence) || linkedEvidence.length < 2) return false;
    const verified = linkedEvidence.filter((e) => e?.verificationStatus !== "Conflicting" && e?.collectedAt);
    const conflicting = linkedEvidence.filter((e) => e?.verificationStatus === "Conflicting" && e?.collectedAt);
    if (verified.length === 0 || conflicting.length === 0) return false;
    const newestVerified = Math.max(...verified.map((e) => Date.parse(e.collectedAt) || 0));
    const newestConflict = Math.max(...conflicting.map((e) => Date.parse(e.collectedAt) || 0));
    return newestConflict > newestVerified;
}

function calculateFindingConfidence({
    sourceModules = [],
    directObservation = true,
    relationshipConfidences = [],
    hasConflict = false,
    evidenceCount = 1,
    linkedEvidence = [],
    evidenceTimestamps = [],
    referenceTime = new Date(),
} = {}) {
    const uniqueSources = Array.from(new Set((sourceModules || []).filter(Boolean)));
    const dedupedLinked = [];
    const seenEvIds = new Set();
    for (const ev of Array.isArray(linkedEvidence) ? linkedEvidence : []) {
        if (!ev) continue;
        const key = ev.evidenceId || `${ev.sourceModule}:${ev.description}`;
        if (seenEvIds.has(key)) continue;
        seenEvIds.add(key);
        dedupedLinked.push(ev);
    }

    const effectiveEvidenceCount = dedupedLinked.length > 0 ? dedupedLinked.length : Number(evidenceCount || 0);
    if (effectiveEvidenceCount <= 0 || uniqueSources.length === 0) {
        return {
            score: 0,
            label: "Insufficient Evidence",
            breakdown: {
                reason: "No concrete evidence or source module",
                baseReliability: 0,
                independentSources: 0,
                multiSourceBonus: 0,
                detectionMethod: "None",
                directObservation: Boolean(directObservation),
                directAdjustment: 0,
                supportingEvidenceCount: 0,
                conflictingEvidenceCount: 0,
                conflictPenalty: 0,
                newerContradictsOlder: false,
                relFactor: 0,
                freshnessLabel: "Unknown",
                freshnessAdjustment: 0,
                supportingEvidenceIds: [],
                conflictingEvidenceIds: [],
                contributions: [{ factor: "Evidence Availability", delta: 0, detail: "No verified evidence or source module." }],
            },
        };
    }

    // 1. Evidence Reliability
    const reliabilities = uniqueSources.map((s) => SOURCE_RELIABILITY[s] ?? 72);
    const baseReliability = Math.max(...reliabilities);

    // 2. Evidence Corroboration (independent sources only; duplicate evidence/sources do not inflate)
    const multiSourceBonus = uniqueSources.length > 1 ? Math.min(14, (uniqueSources.length - 1) * 7) : 0;

    // 3. Evidence Consistency (supporting vs conflicting)
    const conflictingEv = dedupedLinked.filter((e) => e.verificationStatus === "Conflicting");
    const supportingEv = dedupedLinked.filter((e) => e.verificationStatus !== "Conflicting");
    const conflictingEvidenceCount = conflictingEv.length > 0 ? conflictingEv.length : (hasConflict ? 1 : 0);
    const supportingEvidenceCount = dedupedLinked.length > 0 ? supportingEv.length : effectiveEvidenceCount;
    const newerContradictsOlder = detectNewerContradiction(dedupedLinked);
    const effectiveHasConflict = Boolean(hasConflict || conflictingEvidenceCount > 0);
    const conflictPenalty = effectiveHasConflict
        ? -22 - Math.min(8, Math.max(0, conflictingEvidenceCount - 1) * 4) - (newerContradictsOlder ? 6 : 0)
        : 0;

    // 4. Detection Method
    const detectionMethod = inferDetectionMethod(uniqueSources, directObservation);
    const directAdjustment = directObservation ? 2 : -18;
    let relFactor = 0;
    if (relationshipConfidences.length > 0) {
        const avgRel = relationshipConfidences.reduce((s, c) => s + Number(c || 0), 0) / relationshipConfidences.length;
        if (avgRel < 60) relFactor = -8;
    }

    // 5. Evidence Freshness
    const allTimestamps = [
        ...(Array.isArray(evidenceTimestamps) ? evidenceTimestamps : []),
        ...dedupedLinked.map((e) => e.collectedAt).filter(Boolean),
    ];
    const freshness = evaluateFreshness(allTimestamps, referenceTime);

    let rawScore =
        baseReliability +
        multiSourceBonus +
        directAdjustment +
        conflictPenalty +
        relFactor +
        freshness.freshnessAdjustment;

    // Single weak/inferred source cannot become High/Very High
    if (!directObservation && uniqueSources.length === 1) {
        rawScore = Math.min(rawScore, 65);
    }

    const score = Math.max(0, Math.min(100, Math.round(rawScore)));
    const contributions = [
        {
            factor: "Evidence Reliability",
            delta: baseReliability,
            detail: `Highest module reliability across ${uniqueSources.join(", ")}`,
        },
        {
            factor: "Evidence Corroboration",
            delta: multiSourceBonus,
            detail: `${uniqueSources.length} independent source module(s); duplicate records excluded`,
        },
        {
            factor: "Detection Method",
            delta: directAdjustment + relFactor,
            detail: `${detectionMethod} (${directObservation ? "Direct observation" : "Inferred relationship"})`,
        },
        {
            factor: "Evidence Consistency",
            delta: conflictPenalty,
            detail: effectiveHasConflict
                ? `${conflictingEvidenceCount} conflicting observation(s)${newerContradictsOlder ? " (newer contradicts older)" : ""}`
                : `${supportingEvidenceCount} consistent supporting record(s)`,
        },
        {
            factor: "Evidence Freshness",
            delta: freshness.freshnessAdjustment,
            detail: freshness.freshnessLabel,
        },
    ];

    return {
        score,
        label: classifyFindingConfidence(score),
        breakdown: {
            baseReliability,
            independentSources: uniqueSources.length,
            multiSourceBonus,
            detectionMethod,
            directObservation: Boolean(directObservation),
            directAdjustment,
            supportingEvidenceCount,
            conflictingEvidenceCount,
            conflictPenalty,
            newerContradictsOlder,
            relFactor,
            freshnessLabel: freshness.freshnessLabel,
            freshnessAdjustment: freshness.freshnessAdjustment,
            newestAgeDays: freshness.newestAgeDays,
            supportingEvidenceIds: supportingEv.map((e) => e.evidenceId).filter(Boolean),
            conflictingEvidenceIds: conflictingEv.map((e) => e.evidenceId).filter(Boolean),
            contributions,
        },
    };
}

function recalculateFindingConfidence(finding = {}, referenceTime = new Date()) {
    const linked = Array.isArray(finding.linkedEvidence) ? finding.linkedEvidence : [];
    const directObs = finding.confidenceBreakdown?.directObservation !== false;
    const hasConflict =
        Boolean(finding.confidenceBreakdown?.conflictPenalty < 0) ||
        linked.some((e) => e.verificationStatus === "Conflicting") ||
        /anomaly|conflict/i.test(finding.status || "");

    const result = calculateFindingConfidence({
        sourceModules: finding.sourceModules || [],
        directObservation: directObs,
        hasConflict,
        evidenceCount: (finding.evidenceReferences || []).length,
        linkedEvidence: linked,
        evidenceTimestamps: [finding.lastObserved, finding.firstObserved].filter(Boolean),
        referenceTime,
    });

    return {
        ...finding,
        confidence: result.score,
        confidenceLabel: result.label,
        confidenceBreakdown: result.breakdown,
    };
}

module.exports = {
    MIN_FINDING_CONFIDENCE,
    classifyFindingConfidence,
    calculateFindingConfidence,
    recalculateFindingConfidence,
};
