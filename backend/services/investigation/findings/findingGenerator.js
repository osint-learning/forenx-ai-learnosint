const { runInvestigationCorrelation } = require("../correlation/correlationEngine");
const { FINDING_RULES } = require("./findingRules");
const { deduplicateFindingsWithAudit } = require("./findingDeduplicator");
const { validateFindingsBatch } = require("./findingValidator");
const { recalculateFindingConfidence } = require("./findingConfidenceEngine");
const { validateAndCatalogEvidence } = require("./findingEvidenceMapper");
const { buildFindingExplanation } = require("./findingExplanationEngine");

function linkRiskAssessments(findings = [], customRiskAssessment = null) {
    const assessments = Array.isArray(customRiskAssessment?.assessments) ? customRiskAssessment.assessments : [];
    if (assessments.length === 0) return findings;

    return findings.map((f) => {
        const reconIds = new Set(f.reconFindingIds || []);
        const matched = assessments.filter(
            (a) =>
                reconIds.has(a.originalFindingId) ||
                a.title.toLowerCase() === f.title.toLowerCase()
        );
        if (matched.length === 0) return f;

        const topRisk = [...matched].sort((a, b) => (b.riskScore ?? -1) - (a.riskScore ?? -1))[0];
        return {
            ...f,
            linkedRiskAssessments: matched.map((m) => ({
                assessmentId: m.assessmentId,
                title: m.title,
                riskScore: m.riskScore,
                riskCategory: m.riskCategory,
            })),
            linkedRiskScore: topRisk.riskScore,
            linkedRiskCategory: topRisk.riskCategory,
        };
    });
}

function generateCorrelatedFindingsReport(investigation = {}, options = {}) {
    const osintCorrelation =
        investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
            ? investigation.osintCorrelation
            : runInvestigationCorrelation(investigation);

    const recon = investigation.reconData && typeof investigation.reconData === "object" ? investigation.reconData : {};
    const target = investigation.target || investigation.domain || recon.scanMeta?.target || "";
    const entities = Array.isArray(osintCorrelation.entities) ? osintCorrelation.entities : [];
    const relationships = Array.isArray(osintCorrelation.relationships) ? osintCorrelation.relationships : [];
    const invIdStr = investigation._id ? String(investigation._id) : null;

    // 1. Generate candidate findings
    const rawFindings = [];
    for (const rule of FINDING_RULES) {
        try {
            const generated = rule.evaluate({
                target,
                investigation,
                recon,
                entities,
                relationships,
            });
            if (Array.isArray(generated)) {
                for (const cand of generated) {
                    rawFindings.push({
                        ...cand,
                        investigationId: cand.investigationId || invIdStr,
                        linkedEvidence: (cand.linkedEvidence || []).map((ev) => ({
                            ...ev,
                            investigationId: ev.investigationId || invIdStr,
                        })),
                    });
                }
            }
        } catch (err) {
            console.error(`[FindingGenerator] Rule ${rule.id} failed:`, err.message);
        }
    }

    // 2. Validate candidate structure & references (invalid findings never enter final collection)
    const validationBatch = validateFindingsBatch(rawFindings, osintCorrelation, {
        investigationId: invIdStr,
        reconFindings: Array.isArray(recon.findings) ? recon.findings : [],
    });

    // 3. Deduplicate equivalent findings while preserving & merging linked evidence
    const dedupBatch = deduplicateFindingsWithAudit(validationBatch.validFindings);

    // 4. Recalculate final confidence scores & 5. Generate explanations
    const withExplanations = dedupBatch.findings.map((f) => {
        const recalculated = recalculateFindingConfidence(f);
        return {
            ...recalculated,
            explanation: buildFindingExplanation(recalculated),
        };
    });

    // 6. Link findings to existing risk assessments without double-counting
    const linked = linkRiskAssessments(withExplanations, options.customRiskAssessment || investigation.customRiskAssessment);

    // 7. Validate & catalog many-to-many evidence links
    const { evidenceCatalog, evidenceValidation } = validateAndCatalogEvidence({
        investigation,
        findings: linked,
        osintCorrelation,
    });

    const byCategory = {};
    const bySeverity = {};
    for (const f of linked) {
        byCategory[f.category] = (byCategory[f.category] || 0) + 1;
        bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
    }

    return {
        target,
        findings: linked.sort((a, b) => b.confidence - a.confidence),
        evidenceCatalog,
        evidenceValidation,
        validationSummary: validationBatch.summary,
        rejectedFindingsCount: validationBatch.rejectedFindings.length,
        deduplicationHistory: dedupBatch.deduplicationHistory,
        deduplicationSummary: dedupBatch.summary,
        summary: {
            totalFindings: linked.length,
            totalEvidenceRecords: evidenceCatalog.length,
            byCategory,
            bySeverity,
        },
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    generateCorrelatedFindingsReport,
    linkRiskAssessments,
};
