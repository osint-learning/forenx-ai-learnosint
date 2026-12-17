const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { analyzeCrossToolRecords } = require("../correlation/crossToolAnalyzer");
const { detectContradictions } = require("../correlation/contradictionDetector");
const { searchInvestigationSemantics } = require("../search/semanticSearchService");
const { verifyFindingIndependently, VERDICTS } = require("./independentFindingVerifier");
const { analyzeSecondOpinionConfidence } = require("./secondOpinionConfidenceService");
const { buildSecondOpinionXaiExplanation } = require("./secondOpinionExplanationService");

const SECOND_OPINION_VERSION = "1.0.0";
const SECOND_OPINION_REVIEW_PREFIX = "secondopinion:";
const VALID_SECOND_OPINION_ACTIONS = new Set([
    "Accepted",
    "Rejected",
    "Needs More Evidence",
    "Disputed",
]);

function extractFindingsForSecondOpinion(inv = {}) {
    const genFindings = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings : [];
    if (genFindings.length > 0) return genFindings.slice(0, 30);

    const fallback = [
        ...(Array.isArray(inv.identifiedFindings) ? inv.identifiedFindings : []),
        ...(Array.isArray(inv.findings) ? inv.findings : []),
        ...(Array.isArray(inv.deepFindings) ? inv.deepFindings : []),
        ...(Array.isArray(inv.reconData?.findings) ? inv.reconData.findings : []),
    ];
    const seen = new Set();
    const out = [];
    for (const f of fallback) {
        if (!f || typeof f !== "object" || !f.title) continue;
        const fid = String(f.findingId || f.id || f._id || stableId("so_f", f.title));
        if (seen.has(fid)) continue;
        seen.add(fid);
        out.push({
            ...f,
            findingId: fid,
            linkedEvidence: Array.isArray(f.linkedEvidence)
                ? f.linkedEvidence
                : (typeof f.evidence === "string" && f.evidence.trim()
                    ? [{ evidenceId: stableId("ev", f.evidence), sourceModule: f.sourceModule || f.source || "Recon Engine", description: f.evidence, observedAt: f.observedAt || null }]
                    : []),
        });
        if (out.length >= 30) break;
    }
    return out;
}

/**
 * Run the XAI + OSINT Second-Opinion Validation Engine across an investigation
 * (or a single specified findingId) without modifying original findings or scores.
 */
async function evaluateSecondOpinion(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;

    const allFindings = extractFindingsForSecondOpinion(inv);
    const targetFindingId = options.findingId ? String(options.findingId).trim() : null;
    const selectedFindings = targetFindingId
        ? allFindings.filter((f) => String(f.findingId || f.id) === targetFindingId)
        : allFindings;

    if (targetFindingId && selectedFindings.length === 0) {
        const err = new Error(`Finding '${targetFindingId}' not found in this investigation.`);
        err.statusCode = 404;
        throw err;
    }

    const normalized = normalizeInvestigationIntelligence(inv);
    const crossTool = analyzeCrossToolRecords(inv, { normalized });
    const contradictions = detectContradictions(normalized.records || []);

    const reviewsMap = inv.relationshipReviews && typeof inv.relationshipReviews === "object"
        ? inv.relationshipReviews
        : {};

    const assessments = [];
    let aiExecutionMeta = { provider: "deterministic", model: "none", status: "deterministic", fallbackUsed: true };

    for (let idx = 0; idx < selectedFindings.length; idx++) {
        const finding = selectedFindings[idx];
        const fid = String(finding.findingId || finding.id);
        const validationId = stableId("so", `${invId || "none"}:${fid}:${SECOND_OPINION_VERSION}`);

        // Optional isolated semantic search for related/counter evidence (no VRAM swap; deterministic fallback)
        let semanticHits = [];
        if (options.includeSemanticSearch && inv._id) {
            try {
                const sem = await searchInvestigationSemantics(inv, {
                    query: String(finding.title || "").slice(0, 140),
                    limit: 5,
                    useAiQueryInterpretation: false,
                    embedFn: options.embedFn || (async () => ({ success: false })),
                });
                semanticHits = sem.results || [];
            } catch {
                semanticHits = [];
            }
        }

        const verification = verifyFindingIndependently(finding, {
            investigationId: invId,
            crossToolPairs: crossTool.candidatePairs || [],
            contradictions,
            semanticHits,
            referenceTime: options.referenceTime || new Date(),
        });

        const confidenceAnalysis = analyzeSecondOpinionConfidence(finding, verification);

        // Bound AI calls to max 3 findings per batch when useAi is explicitly true
        const allowAiForItem = Boolean(options.useAi) && idx < 3;
        const xaiRes = await buildSecondOpinionXaiExplanation(finding, verification, confidenceAnalysis, {
            useAi: allowAiForItem,
            askFn: options.askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        });
        if (allowAiForItem) aiExecutionMeta = xaiRes.aiExecution;

        const reviewEntry = reviewsMap[`${SECOND_OPINION_REVIEW_PREFIX}${fid}`] || null;
        const analystReviewStatus = reviewEntry?.status || "Pending Review";
        const reviewAuditTrail = Array.isArray(reviewEntry?.auditTrail) ? [...reviewEntry.auditTrail] : [];

        assessments.push({
            validationId,
            assessmentVersion: SECOND_OPINION_VERSION,
            investigationId: invId,
            findingId: fid,
            findingTitle: finding.title,
            originalSeverity: finding.severity || null,
            verdict: verification.verdict,
            confidenceAnalysis,
            xaiExplanation: xaiRes.explanation,
            analystReviewStatus,
            reviewAuditTrail,
            evaluatedAt: new Date().toISOString(),
        });
    }

    const verdictFilter = options.verdict && options.verdict !== "All" ? String(options.verdict).toLowerCase() : null;
    const filtered = verdictFilter
        ? assessments.filter((a) => String(a.verdict).toLowerCase() === verdictFilter)
        : assessments;

    return {
        investigationId: invId,
        target: inv.target || inv.domain || null,
        assessmentVersion: SECOND_OPINION_VERSION,
        summary: {
            totalEvaluated: assessments.length,
            filteredCount: filtered.length,
            supportedCount: assessments.filter((a) => a.verdict === VERDICTS.SUPPORTED).length,
            partiallySupportedCount: assessments.filter((a) => a.verdict === VERDICTS.PARTIALLY_SUPPORTED).length,
            contradictedCount: assessments.filter((a) => a.verdict === VERDICTS.CONTRADICTED).length,
            insufficientEvidenceCount: assessments.filter((a) => a.verdict === VERDICTS.INSUFFICIENT_EVIDENCE).length,
            unableToAssessCount: assessments.filter((a) => a.verdict === VERDICTS.UNABLE_TO_ASSESS).length,
            pendingReviewCount: assessments.filter((a) => a.analystReviewStatus === "Pending Review").length,
        },
        assessments: filtered,
        aiExecution: aiExecutionMeta,
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Record an analyst decision on a Second-Opinion assessment using the
 * collision-safe `secondopinion:` namespace inside `Investigation.relationshipReviews`
 * with an append-only audit trail.
 */
async function reviewSecondOpinion({ investigation, findingId, action, note = "", userId }) {
    if (!VALID_SECOND_OPINION_ACTIONS.has(action)) {
        const err = new Error("Invalid review action. Expected Accepted, Rejected, Needs More Evidence, or Disputed.");
        err.statusCode = 400;
        throw err;
    }

    const cleanNote = typeof note === "string" ? note.trim().slice(0, 1000) : "";
    if ((action === "Rejected" || action === "Disputed") && !cleanNote) {
        const err = new Error("A review reason is required when rejecting or disputing a second-opinion assessment.");
        err.statusCode = 400;
        throw err;
    }

    const report = await evaluateSecondOpinion(investigation, { findingId, useAi: false });
    const targetAssessment = report.assessments[0];
    if (!targetAssessment) {
        const err = new Error("Second-opinion assessment target finding not found.");
        err.statusCode = 404;
        throw err;
    }

    const existingReviews =
        investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
            ? { ...investigation.relationshipReviews }
            : {};

    const nsKey = `${SECOND_OPINION_REVIEW_PREFIX}${targetAssessment.findingId}`;
    const prevEntry = existingReviews[nsKey] && typeof existingReviews[nsKey] === "object"
        ? existingReviews[nsKey]
        : { auditTrail: [] };

    const priorTrail = Array.isArray(prevEntry.auditTrail) ? [...prevEntry.auditTrail] : [];
    const auditRecord = {
        action,
        status: action,
        note: cleanNote,
        reviewedBy: String(userId),
        reviewedAt: new Date().toISOString(),
        validationId: targetAssessment.validationId,
        assessmentVersion: SECOND_OPINION_VERSION,
        preservedOriginalConfidence: targetAssessment.confidenceAnalysis.originalConfidence,
        proposedConfidence: targetAssessment.confidenceAnalysis.proposedSecondOpinionConfidence,
    };

    const updatedReviews = {
        ...existingReviews,
        [nsKey]: {
            status: action,
            lastReviewedBy: String(userId),
            lastReviewedAt: auditRecord.reviewedAt,
            auditTrail: [...priorTrail, auditRecord],
        },
    };

    return {
        updatedReviews,
        auditRecord,
        assessment: {
            ...targetAssessment,
            analystReviewStatus: action,
            reviewAuditTrail: updatedReviews[nsKey].auditTrail,
        },
    };
}

module.exports = {
    SECOND_OPINION_VERSION,
    SECOND_OPINION_REVIEW_PREFIX,
    VALID_SECOND_OPINION_ACTIONS,
    extractFindingsForSecondOpinion,
    evaluateSecondOpinion,
    reviewSecondOpinion,
};
