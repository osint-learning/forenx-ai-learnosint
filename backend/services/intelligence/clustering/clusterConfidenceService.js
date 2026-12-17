const { classifyFindingConfidence } = require("../../investigation/findings/findingConfidenceEngine");
const { evaluateFindingEvidenceReliability } = require("../secondOpinion/evidenceReliabilityEvaluator");

/**
 * Compute transparent, deterministic cluster confidence without duplicate-source
 * inflation or arbitrary ungrounded weights. Returns an explicit unavailable
 * result if insufficient relationship/evidence data exists.
 */
function calculateClusterConfidence(cluster = {}, context = {}) {
    const members = Array.isArray(cluster.members) ? cluster.members : [];
    const rels = Array.isArray(cluster.relationships) ? cluster.relationships : [];
    const contradictions = Array.isArray(context.contradictions) ? context.contradictions : [];

    // Collect unique evidence items across cluster members (prevent duplicate inflation)
    const rawEvidence = [];
    const memberValues = new Set(members.map((m) => String(m.value || "").toLowerCase()));
    for (const m of members) {
        const src = Array.isArray(m.sources) && m.sources[0] ? m.sources[0] : null;
        for (const evDesc of Array.isArray(m.evidences) ? m.evidences : []) {
            rawEvidence.push({
                evidenceId: `${m.id}:${evDesc}`,
                sourceModule: src,
                description: evDesc,
                observedAt: m.firstObservedAt || null,
            });
        }
    }

    const reliabilityReport = evaluateFindingEvidenceReliability(rawEvidence, {
        referenceTime: context.referenceTime || new Date(),
    });

    const deterministicRels = rels.filter((r) => r.classification !== "SEMANTIC_SUGGESTION");
    if (deterministicRels.length === 0 && reliabilityReport.averageReliabilityScore === null) {
        return {
            score: null,
            label: "Insufficient Data",
            confidenceAvailable: false,
            explanation: "Insufficient verified relationships or evidence reliability metadata to compute a defensible cluster confidence score.",
            breakdown: {
                relationshipConfidence: null,
                evidenceReliability: null,
                independentSourceCount: 0,
                temporalConsistency: null,
                contradictionPenalty: 0,
                duplicatePenalty: 0,
            },
        };
    }

    // 1. Relationship Confidence (35%)
    const relConf = deterministicRels.length > 0
        ? Math.round(deterministicRels.reduce((s, r) => s + (Number(r.confidence) || 70), 0) / deterministicRels.length)
        : null;

    // 2. Evidence Reliability (30%) - distinguish unavailable from zero
    const evRel = reliabilityReport.averageReliabilityScore;

    // 3. Independent Source Diversity (20%)
    const uniqueSources = new Set(members.flatMap((m) => m.sources || []).filter(Boolean));
    const independentSourceCount = uniqueSources.size;
    const sourceDiversityScore = Math.min(100, 35 + independentSourceCount * 22);

    // 4. Temporal Consistency (15%)
    const timestamps = members.map((m) => m.firstObservedAt).filter(Boolean).map((t) => Date.parse(t)).filter(Number.isFinite);
    let temporalScore = 60;
    let temporalNote = "Missing observation timestamps on some entities (neutral 60/100).";
    if (timestamps.length >= 2) {
        const spanDays = (Math.max(...timestamps) - Math.min(...timestamps)) / (1000 * 60 * 60 * 24);
        if (spanDays <= 30) {
            temporalScore = 100;
            temporalNote = `Observations fall within ${Math.round(spanDays)}d window.`;
        } else {
            temporalScore = 45;
            temporalNote = `Observations span >30d (${Math.round(spanDays)}d); target state may have drifted.`;
        }
    } else if (timestamps.length === 1) {
        temporalScore = 80;
        temporalNote = "Single timestamped observation anchor.";
    }

    // 5. Contradiction & Duplicate Penalties
    const matchingContradictions = contradictions.filter(
        (c) =>
            memberValues.has(String(c.attribute || "").toLowerCase()) ||
            deterministicRels.some((r) => r.hasContradiction)
    );
    const relContradictions = deterministicRels.filter((r) => r.hasContradiction).length;
    const totalContradictions = Math.max(matchingContradictions.length, relContradictions);
    const contradictionPenalty = totalContradictions > 0 ? Math.min(30, totalContradictions * 12) : 0;
    const duplicatePenalty = reliabilityReport.duplicateEvidenceCount > 0
        ? Math.min(15, reliabilityReport.duplicateEvidenceCount * 5)
        : 0;

    // Weighted blend using only available primary signals
    const effectiveRelConf = relConf !== null ? relConf : evRel;
    const effectiveEvRel = evRel !== null ? evRel : relConf;
    const baseScore = Math.round(
        0.35 * effectiveRelConf +
        0.30 * effectiveEvRel +
        0.20 * sourceDiversityScore +
        0.15 * temporalScore
    );
    const finalScore = Math.max(10, Math.min(98, baseScore - contradictionPenalty - duplicatePenalty));

    return {
        score: finalScore,
        label: classifyFindingConfidence(finalScore),
        confidenceAvailable: true,
        explanation: `Deterministic blend of relationship confidence (${effectiveRelConf}%), evidence reliability (${effectiveEvRel}%), ${independentSourceCount} independent source(s), and temporal consistency (${temporalScore}%)${contradictionPenalty ? `, minus ${contradictionPenalty}% contradiction penalty` : ""}${duplicatePenalty ? `, minus ${duplicatePenalty}% duplicate-evidence penalty` : ""}.`,
        breakdown: {
            relationshipConfidence: relConf,
            evidenceReliability: evRel,
            evidenceReliabilityLabel: reliabilityReport.reliabilityLabel,
            independentSourceCount,
            sourceDiversityScore,
            temporalConsistency: temporalScore,
            temporalNote,
            contradictionPenalty,
            duplicatePenalty,
            duplicateEvidenceExcluded: reliabilityReport.duplicateEvidenceCount,
            formula: "clamp(10, 98, round(0.35*relConf + 0.30*evRel + 0.20*sourceDiversity + 0.15*temporal) - contradictionPenalty - duplicatePenalty)",
        },
    };
}

module.exports = {
    calculateClusterConfidence,
};
