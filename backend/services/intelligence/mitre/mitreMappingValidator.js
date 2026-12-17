const { getTechniqueById } = require("./mitreKnowledgeBaseService");
const { detectContradictions } = require("../correlation/contradictionDetector");

const VALIDATION_STATUSES = {
    SUPPORTED: "Supported",
    PARTIALLY_SUPPORTED: "Partially Supported",
    INFERRED: "Inferred",
    INCONCLUSIVE: "Inconclusive",
    CONTRADICTED: "Contradicted",
    PENDING_REVIEW: "Pending Review",
    REJECTED: "Rejected",
};

/**
 * Deterministically validate a MITRE ATT&CK mapping candidate against actual
 * normalized findings, evidence records, contradictions, and KB definitions.
 */
function validateMitreMapping(candidate, { normalizedRecords = [], contradictions = null } = {}) {
    const tech = getTechniqueById(candidate?.techniqueId);
    if (!tech) {
        return {
            valid: false,
            validationStatus: VALIDATION_STATUSES.REJECTED,
            validationReasons: [`Technique ID '${candidate?.techniqueId || ""}' does not exist or is revoked/deprecated in the ATT&CK knowledge base.`],
            evidenceSupportScore: 0,
            conflictingEvidenceCount: 0,
            verifiedFindingRefs: [],
            verifiedEvidenceIds: [],
        };
    }

    const recordMap = new Map((normalizedRecords || []).map((r) => [r.recordId, r]));
    const evidenceIdsAvailable = new Set(
        (normalizedRecords || [])
            .filter((r) => r.recordType === "evidence")
            .map((r) => r.payload?.evidenceId || r.recordId)
    );
    for (const r of normalizedRecords || []) {
        for (const eid of r.provenance?.evidenceIds || []) evidenceIdsAvailable.add(eid);
    }

    const verifiedFindingRefs = (candidate.supportingFindings || [])
        .filter((f) => f && recordMap.has(f.recordId));

    const verifiedEvidenceIds = Array.from(
        new Set((candidate.supportingEvidenceIds || []).filter((eid) => evidenceIdsAvailable.has(eid)))
    );

    const activeContradictions = Array.isArray(contradictions)
        ? contradictions
        : detectContradictions(normalizedRecords);

    const relatedRecordIds = new Set(verifiedFindingRefs.map((f) => f.recordId));
    const matchingContradictions = activeContradictions.filter(
        (c) => relatedRecordIds.has(c.recordAId) || relatedRecordIds.has(c.recordBId)
    );

    const missingTsCount = verifiedFindingRefs.filter((f) => {
        const rec = recordMap.get(f.recordId);
        return rec?.provenance?.timestampDistinction?.timestampsUnavailable;
    }).length;

    const reasons = [];
    let status = VALIDATION_STATUSES.INCONCLUSIVE;
    let evidenceSupportScore = 0;

    if (verifiedFindingRefs.length === 0) {
        status = VALIDATION_STATUSES.INCONCLUSIVE;
        reasons.push("No verified finding records support this technique mapping.");
    } else if (matchingContradictions.length > 0) {
        status = VALIDATION_STATUSES.CONTRADICTED;
        evidenceSupportScore = Math.max(15, 45 - matchingContradictions.length * 15);
        reasons.push(`${matchingContradictions.length} contradictory observation(s) affect the underlying records.`);
    } else if (verifiedEvidenceIds.length > 0) {
        status = candidate.missingEvidence?.length > 0
            ? VALIDATION_STATUSES.PARTIALLY_SUPPORTED
            : VALIDATION_STATUSES.SUPPORTED;
        evidenceSupportScore = Math.min(95, 55 + verifiedFindingRefs.length * 10 + verifiedEvidenceIds.length * 10);
        reasons.push(
            `Supported by ${verifiedFindingRefs.length} finding(s) and ${verifiedEvidenceIds.length} evidence reference(s); note that infrastructure exposure alone does not confirm active adversary execution.`
        );
    } else if (missingTsCount === verifiedFindingRefs.length) {
        status = VALIDATION_STATUSES.INCONCLUSIVE;
        evidenceSupportScore = 35;
        reasons.push("Supporting findings lack observation timestamps and explicit evidence links.");
    } else {
        status = VALIDATION_STATUSES.INFERRED;
        evidenceSupportScore = Math.min(70, 40 + verifiedFindingRefs.length * 10);
        reasons.push("Mapping is inferred from finding attributes without direct evidence catalog references.");
    }

    return {
        valid: true,
        validationStatus: status,
        validationReasons: reasons,
        evidenceSupportScore,
        conflictingEvidenceCount: matchingContradictions.length,
        matchingContradictions,
        verifiedFindingRefs,
        verifiedEvidenceIds,
    };
}

module.exports = {
    VALIDATION_STATUSES,
    validateMitreMapping,
};
