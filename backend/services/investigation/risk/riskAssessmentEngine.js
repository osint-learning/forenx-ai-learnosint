const { stableId, redactSensitiveText } = require("../correlation/entityNormalizer");
const { runInvestigationCorrelation } = require("../correlation/correlationEngine");
const { evaluateSeverity } = require("./severityEvaluator");
const { evaluateExposure } = require("./exposureEvaluator");
const { evaluateEvidenceQuality } = require("./evidenceQualityEvaluator");
const { evaluateCorrelationRisk } = require("./correlationRiskEvaluator");
const { DEFAULT_RISK_WEIGHTS, normalizeConfidenceValue, calculateRiskScore } = require("./riskScorer");
const { DEFAULT_CATEGORY_THRESHOLDS, categorizeRiskScore, aggregateInvestigationRisk } = require("./riskCategorizer");
const { buildRiskExplanation } = require("./riskExplanationEngine");
const { generateRiskRecommendations } = require("./riskRecommendationEngine");
const { validateRiskAssessments } = require("./riskValidator");

const ASSESSMENT_VERSION = "2.0.0";

function collectEligibleFindings(investigation = {}, manualFindings = []) {
    const collected = new Map();

    function addCandidate(raw, defaultSource) {
        if (!raw || typeof raw !== "object" || !raw.title) return;
        const normTitle = String(raw.title).trim();
        if (!normTitle) return;
        const src = raw.sourceModule || raw.source || defaultSource;
        const key = `${normTitle.toLowerCase()}`;

        const rawEvs = [
            ...(Array.isArray(raw.evidenceData) ? raw.evidenceData : []),
            ...(Array.isArray(raw.relatedEvidence) ? raw.relatedEvidence : []),
            ...(Array.isArray(raw.supportingEvidence) ? raw.supportingEvidence : []),
            ...(typeof raw.evidence === "string" && raw.evidence.trim() ? [raw.evidence] : []),
        ].map((e) => redactSensitiveText(String(e)));

        if (!collected.has(key)) {
            collected.set(key, {
                originalFindingId: raw.id || raw._id ? String(raw.id || raw._id) : stableId("src", normTitle),
                title: normTitle,
                description: redactSensitiveText(String(raw.description || "")),
                category: raw.category || "General",
                severity: raw.severity || "Info",
                confidence: raw.confidence,
                sourceModule: src,
                sourceModules: Array.isArray(raw.sourceModules) ? [...raw.sourceModules] : [src],
                evidenceData: Array.from(new Set(rawEvs.filter(Boolean))),
                relatedEntities: Array.isArray(raw.relatedEntities) ? [...raw.relatedEntities] : [],
                relationshipIds: Array.isArray(raw.relationshipIds) ? [...raw.relationshipIds] : [],
                observedAt: raw.observedAt || raw.lastObservedAt || raw.createdAt || null,
                hasConflict: Boolean(raw.hasConflict),
                directObservation: raw.directObservation !== false,
                explicitlyUnsupported: Boolean(raw.explicitlyUnsupported),
            });
        } else {
            const existing = collected.get(key);
            if (src && !existing.sourceModules.includes(src)) {
                existing.sourceModules.push(src);
            }
            for (const ev of rawEvs) {
                if (ev && !existing.evidenceData.includes(ev)) {
                    existing.evidenceData.push(ev);
                }
            }
        }
    }

    const recon = investigation.reconData && typeof investigation.reconData === "object" ? investigation.reconData : {};
    const reconTarget = recon.website?.finalUrl || recon.scanMeta?.target || investigation.target || "target";
    const headerFindings = Array.isArray(recon.headers?.findings) ? recon.headers.findings : [];

    for (const f of recon.findings || []) {
        const enriched = { ...f };
        const rawEv = typeof enriched.evidence === "string" ? enriched.evidence.trim() : "";
        if (!rawEv || rawEv === "-" || rawEv.toLowerCase() === "n/a") {
            const matchedHdr = headerFindings.find((h) =>
                h?.header && String(enriched.title || "").toLowerCase().includes(h.header.toLowerCase())
            );
            if (matchedHdr) {
                enriched.evidence = `HTTP header '${matchedHdr.header}' status '${matchedHdr.status}' on ${enriched.affectedAsset || reconTarget} (Recon: ${enriched.id || "headers"})`;
            } else if (enriched.description) {
                enriched.evidence = `Observed on ${enriched.affectedAsset || reconTarget} via ${enriched.sourceModule || "Recon Engine"} (${enriched.id || enriched.title})`;
            }
        }
        addCandidate(enriched, enriched?.sourceModule || "Recon Engine");
    }

    for (const f of investigation.identifiedFindings || []) {
        addCandidate(f, f?.source || "Identified Findings");
    }
    for (const f of investigation.findings || []) {
        addCandidate(f, f?.source || "Investigation Findings");
    }
    for (const f of investigation.deepFindings || []) {
        addCandidate(f, "Deep Investigation");
    }
    for (const f of manualFindings || []) {
        addCandidate(f, f?.source || "Manual Finding");
    }

    return Array.from(collected.values());
}

/**
 * Assess investigation-level security risk deterministically using stored Recon,
 * OSINT Correlation, and Investigation findings (no active scanning or external requests).
 */
function assessInvestigationRisk(investigation = {}, options = {}) {
    const weights = { ...DEFAULT_RISK_WEIGHTS, ...(options.weights || {}) };
    const thresholds = { ...DEFAULT_CATEGORY_THRESHOLDS, ...(options.thresholds || {}) };
    const nowMs = options.nowMs || Date.now();
    const assessedAt = new Date(nowMs).toISOString();

    const osintCorrelation =
        investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
            ? investigation.osintCorrelation
            : runInvestigationCorrelation(investigation);

    const baseFindings = collectEligibleFindings(investigation, options.manualFindings);
    const corrFindings = Array.isArray(osintCorrelation.correlatedFindings)
        ? osintCorrelation.correlatedFindings
        : [];

    // Include correlated findings as informational/correlated items unless already represented
    const allInputs = [...baseFindings];
    const seenTitles = new Set(baseFindings.map((f) => f.title.toLowerCase()));
    for (const cf of corrFindings) {
        if (!cf?.title || seenTitles.has(cf.title.toLowerCase())) continue;
        allInputs.push({
            originalFindingId: cf.id,
            title: cf.title,
            description: cf.description || "",
            category: "OSINT Correlation",
            severity: "Informational",
            confidence: cf.confidence,
            sourceModule: (cf.sourceModules || []).join(", ") || "OSINT Correlation",
            sourceModules: cf.sourceModules || ["OSINT Correlation"],
            evidenceData: cf.supportingEvidence || [],
            relatedEntities: cf.relatedEntities || [],
            relationshipIds: cf.relationshipIds || [],
            observedAt: cf.lastObservedAt || cf.firstObservedAt || null,
            directObservation: true,
        });
    }

    const rawAssessments = allInputs.map((finding) => {
        const severityEval = evaluateSeverity(finding);
        const evidenceQualityEval = evaluateEvidenceQuality(finding, nowMs);
        const correlationEval = evaluateCorrelationRisk(finding, osintCorrelation);
        const exposureEval = evaluateExposure(finding, correlationEval.relatedEntities);
        const evidenceConfidence = normalizeConfidenceValue(finding.confidence, evidenceQualityEval.score);

        const scoringResult = calculateRiskScore({
            severityEval,
            evidenceConfidence,
            exposureEval,
            correlationEval,
            evidenceQualityEval,
            weights,
        });

        const riskCategory = categorizeRiskScore(
            scoringResult.riskScore,
            scoringResult.insufficientEvidence,
            thresholds
        );

        const explanation = buildRiskExplanation({
            finding,
            severityEval,
            evidenceConfidence,
            exposureEval,
            correlationEval,
            evidenceQualityEval,
            scoringResult,
            riskCategory,
        });

        const recommendations = generateRiskRecommendations(finding, riskCategory);
        const generatedList = Array.isArray(investigation.generatedFindings?.findings)
            ? investigation.generatedFindings.findings
            : [];
        const linkedGenerated = generatedList.filter(
            (gf) =>
                (Array.isArray(gf.reconFindingIds) && gf.reconFindingIds.includes(finding.originalFindingId)) ||
                gf.title?.toLowerCase() === finding.title.toLowerCase()
        );

        return {
            assessmentId: stableId("risk", `${finding.originalFindingId}:${finding.title.toLowerCase()}`),
            originalFindingId: finding.originalFindingId,
            title: finding.title,
            description: finding.description,
            category: finding.category,
            riskScore: scoringResult.riskScore,
            riskCategory,
            severity: severityEval.label,
            severityScore: severityEval.score,
            evidenceConfidence,
            exposureScore: exposureEval.score,
            exposureLabel: exposureEval.label,
            correlationStrength: correlationEval.score,
            evidenceQuality: evidenceQualityEval.score,
            insufficientEvidence: scoringResult.insufficientEvidence,
            weights: scoringResult.weights,
            calculationBreakdown: scoringResult.breakdown,
            evidenceReferences: evidenceQualityEval.uniqueEvidences,
            sourceModules: evidenceQualityEval.uniqueSources,
            relatedEntities: correlationEval.relatedEntities.map((e) => e.id),
            relatedRelationships: correlationEval.relatedRelationships.map((r) => r.id),
            linkedCorrelatedFindings: linkedGenerated.map((gf) => ({
                findingId: gf.findingId,
                title: gf.title,
                category: gf.category,
            })),
            explanation,
            recommendations,
            assessedAt,
        };
    });

    const assessments = validateRiskAssessments(rawAssessments, osintCorrelation).sort((a, b) => {
        const sa = a.riskScore === null ? -1 : a.riskScore;
        const sb = b.riskScore === null ? -1 : b.riskScore;
        return sb - sa;
    });

    const summary = aggregateInvestigationRisk(assessments, thresholds);

    return {
        assessmentVersion: ASSESSMENT_VERSION,
        scoringConfig: {
            weights,
            thresholds,
        },
        target: investigation.target || investigation.domain || "",
        assessedAt,
        summary,
        assessments,
    };
}

module.exports = {
    assessInvestigationRisk,
    ASSESSMENT_VERSION,
};
