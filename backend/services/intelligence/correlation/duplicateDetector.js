const { stableId } = require("../../investigation/correlation/entityNormalizer");

const DUPLICATE_CATEGORIES = {
    EXACT: "Exact Duplicate",
    NORMALIZED: "Normalized Duplicate",
    SEMANTIC: "Semantic Similarity",
    PARTIAL_OVERLAP: "Partial Overlap",
    DISTINCT: "Related but Distinct",
};

function normalizeFindingText(text = "") {
    return String(text || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function tokenSet(text = "") {
    return new Set(
        normalizeFindingText(text)
            .split(" ")
            .filter((t) => t.length > 2)
    );
}

function jaccardSimilarity(setA, setB) {
    if (setA.size === 0 || setB.size === 0) return 0;
    let intersection = 0;
    for (const item of setA) {
        if (setB.has(item)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union > 0 ? intersection / union : 0;
}

/**
 * Classify two finding records into duplicate/overlap categories without
 * ever deleting or merging original records.
 */
function classifyFindingDuplicatePair(findingA, findingB, semanticMatch = null) {
    const rawTitleA = String(findingA?.title || "").trim();
    const rawTitleB = String(findingB?.title || "").trim();
    const rawDescA = String(findingA?.summary || findingA?.payload?.description || "").trim();
    const rawDescB = String(findingB?.summary || findingB?.payload?.description || "").trim();

    const normTitleA = normalizeFindingText(rawTitleA);
    const normTitleB = normalizeFindingText(rawTitleB);
    const normDescA = normalizeFindingText(rawDescA);
    const normDescB = normalizeFindingText(rawDescB);

    const catA = String(findingA?.payload?.category || "").toLowerCase();
    const catB = String(findingB?.payload?.category || "").toLowerCase();

    let classification = DUPLICATE_CATEGORIES.DISTINCT;
    let similarityScore = 0;
    let explanation = "Findings share context or indicators but represent distinct security observations.";

    if (rawTitleA && rawTitleA === rawTitleB && rawDescA === rawDescB) {
        classification = DUPLICATE_CATEGORIES.EXACT;
        similarityScore = 100;
        explanation = "Identical finding title and description observed across records; original records preserved for analyst review.";
    } else if (normTitleA && normTitleA === normTitleB) {
        classification = DUPLICATE_CATEGORIES.NORMALIZED;
        similarityScore = 92;
        explanation = "Normalized finding titles match after case/punctuation normalization.";
    } else if (semanticMatch && Number(semanticMatch.similarityScore || 0) >= 65) {
        classification = DUPLICATE_CATEGORIES.SEMANTIC;
        similarityScore = Math.round(Number(semanticMatch.similarityScore));
        explanation = semanticMatch.explanation || "Findings appear semantically similar despite differing wording.";
    } else {
        const titleSim = jaccardSimilarity(tokenSet(rawTitleA), tokenSet(rawTitleB));
        const descSim = jaccardSimilarity(tokenSet(rawDescA), tokenSet(rawDescB));
        const combined = Math.round(Math.max(titleSim, (titleSim * 0.6 + descSim * 0.4)) * 100);
        similarityScore = combined;

        if (combined >= 50 || (catA && catA === catB && combined >= 30)) {
            classification = DUPLICATE_CATEGORIES.PARTIAL_OVERLAP;
            explanation = `Partial textual or category overlap (${combined}% token overlap) across tools.`;
        } else {
            classification = DUPLICATE_CATEGORIES.DISTINCT;
            explanation = "Related by shared indicators or category, but distinct observations.";
        }
    }

    const idA = findingA?.recordId || findingA?.payload?.findingId || rawTitleA;
    const idB = findingB?.recordId || findingB?.payload?.findingId || rawTitleB;

    return {
        pairId: stableId("dup", [idA, idB].sort().join("::")),
        findingAId: idA,
        findingBId: idB,
        findingATitle: rawTitleA,
        findingBTitle: rawTitleB,
        classification,
        similarityScore,
        requiresAnalystReview: classification !== DUPLICATE_CATEGORIES.DISTINCT,
        autoMerged: false,
        explanation,
    };
}

function detectDuplicateAndOverlappingFindings(findingRecords = [], semanticMatches = []) {
    const semMap = new Map();
    for (const sm of Array.isArray(semanticMatches) ? semanticMatches : []) {
        const key = [sm.recordAId, sm.recordBId].sort().join("::");
        semMap.set(key, sm);
    }

    const results = [];
    for (let i = 0; i < findingRecords.length; i++) {
        for (let j = i + 1; j < findingRecords.length; j++) {
            const a = findingRecords[i];
            const b = findingRecords[j];
            const key = [a.recordId, b.recordId].sort().join("::");
            const sem = semMap.get(key) || null;
            const classified = classifyFindingDuplicatePair(a, b, sem);
            if (classified.classification !== DUPLICATE_CATEGORIES.DISTINCT || sem) {
                results.push(classified);
            }
        }
    }

    return results;
}

module.exports = {
    DUPLICATE_CATEGORIES,
    normalizeFindingText,
    classifyFindingDuplicatePair,
    detectDuplicateAndOverlappingFindings,
};
