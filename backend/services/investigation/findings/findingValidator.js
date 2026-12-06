const { MIN_FINDING_CONFIDENCE } = require("./findingConfidenceEngine");

const VALID_SEVERITIES = new Set(["Critical", "High", "Medium", "Low", "Informational"]);
const PLACEHOLDERS = new Set(["-", "n/a", "na", "unknown", "none", "null", "undefined", ""]);
const UNSUPPORTED_CONCLUSION_PATTERNS = [
    /\bconfirmed\s+(?:exploit|compromise|breach|intrusion|rce|xss)\b/i,
    /\bactively\s+exploited\b/i,
    /\bguaranteed\s+vulnerable\b/i,
];

function isValidIsoTimestamp(value) {
    if (!value || typeof value !== "string") return false;
    return Number.isFinite(Date.parse(value));
}

function validateSingleFinding(f, context = {}) {
    const {
        validEntityIds = new Set(),
        validRelIds = new Set(),
        validReconIds = new Set(),
        expectedInvestigationId = null,
        checkEntityRefs = false,
        checkReconRefs = false,
    } = context;

    const validatedAt = new Date().toISOString();
    const validationErrors = [];
    const validationWarnings = [];

    if (!f || typeof f !== "object") {
        return {
            findingId: null,
            validationStatus: "Invalid",
            validationErrors: ["Finding record must be a non-null object."],
            validationWarnings: [],
            validatedAt,
        };
    }

    const findingId = typeof f.findingId === "string" ? f.findingId.trim() : "";
    if (!findingId) validationErrors.push("Missing or invalid findingId.");
    if (typeof f.category !== "string" || !f.category.trim()) validationErrors.push("Missing or invalid category.");
    if (typeof f.title !== "string" || !f.title.trim()) validationErrors.push("Missing or invalid title.");
    if (typeof f.description !== "string" || !f.description.trim()) validationErrors.push("Missing or invalid description.");

    if (expectedInvestigationId) {
        const expId = String(expectedInvestigationId);
        if (f.investigationId && String(f.investigationId) !== expId) {
            validationErrors.push(`Investigation ID mismatch: expected ${expId}, got ${f.investigationId}.`);
        }
        for (const ev of Array.isArray(f.linkedEvidence) ? f.linkedEvidence : []) {
            if (ev?.investigationId && String(ev.investigationId) !== expId) {
                validationErrors.push(`Linked evidence ${ev.evidenceId || ""} belongs to a different investigation.`);
            }
        }
    }

    if (typeof f.severity !== "string" || !VALID_SEVERITIES.has(f.severity)) {
        validationErrors.push(`Invalid severity '${f.severity}'. Expected one of: ${Array.from(VALID_SEVERITIES).join(", ")}.`);
    }

    const conf = Number(f.confidence);
    if (!Number.isFinite(conf) || conf < 0 || conf > 100) {
        validationErrors.push(`Invalid confidence '${f.confidence}'. Must be between 0 and 100.`);
    } else if (conf === 0) {
        if (/\bconfirmed\b/i.test(f.status || "") || /\bconfirmed\b/i.test(f.title || "")) {
            validationErrors.push("Insufficient Evidence (0%) cannot be presented as a confirmed security finding.");
        } else {
            validationWarnings.push("Insufficient Evidence (0%): cannot be treated as a confirmed security finding.");
        }
    } else if (conf < MIN_FINDING_CONFIDENCE) {
        validationWarnings.push(`Low confidence (${conf}%): requires manual analyst verification.`);
    }

    if (!isValidIsoTimestamp(f.firstObserved) && !isValidIsoTimestamp(f.lastObserved)) {
        validationErrors.push("Missing or invalid detection timestamp (firstObserved/lastObserved).");
    }

    if (!Array.isArray(f.sourceModules) || f.sourceModules.length === 0 || f.sourceModules.some((s) => typeof s !== "string" || !s.trim())) {
        validationErrors.push("Missing or invalid sourceModules.");
    }

    const evRefs = Array.isArray(f.evidenceReferences) ? f.evidenceReferences : [];
    if (evRefs.length === 0) {
        validationErrors.push("Missing evidenceReferences.");
    } else {
        for (const ref of evRefs) {
            if (typeof ref !== "string" || PLACEHOLDERS.has(ref.trim().toLowerCase())) {
                validationErrors.push(`Placeholder or invalid evidence reference detected: '${ref}'.`);
            }
        }
    }

    const linkedEv = Array.isArray(f.linkedEvidence) ? f.linkedEvidence : [];
    if (linkedEv.length === 0) {
        validationWarnings.push("No structured linkedEvidence records attached.");
    } else {
        for (const ev of linkedEv) {
            if (!ev?.evidenceId || !ev?.sourceModule || !ev?.description || PLACEHOLDERS.has(String(ev.description).trim().toLowerCase())) {
                validationErrors.push(`Malformed or placeholder linkedEvidence record (${ev?.evidenceId || "no-id"}).`);
            }
        }
    }

    // Broken entity, relationship, and recon references
    if (checkEntityRefs) {
        for (const eid of Array.isArray(f.supportingEntities) ? f.supportingEntities : []) {
            if (!validEntityIds.has(eid)) {
                validationErrors.push(`Broken entity reference: ${eid}`);
            }
        }
        for (const rid of Array.isArray(f.supportingRelationships) ? f.supportingRelationships : []) {
            if (!validRelIds.has(rid)) {
                validationErrors.push(`Broken relationship reference: ${rid}`);
            }
        }
    }
    if (checkReconRefs) {
        for (const rfid of Array.isArray(f.reconFindingIds) ? f.reconFindingIds : []) {
            if (!validReconIds.has(rfid)) {
                validationErrors.push(`Broken recon finding reference: ${rfid}`);
            }
        }
    }

    // Unsupported security conclusions & fabricated CVE guard
    const textBlob = `${f.title || ""} ${f.description || ""}`;
    for (const pat of UNSUPPORTED_CONCLUSION_PATTERNS) {
        if (pat.test(textBlob)) {
            validationErrors.push(`Unsupported security conclusion in passive finding text (${pat.source}).`);
        }
    }
    const evidenceBlob = evRefs.join(" ");
    const cves = textBlob.match(/CVE-\d{4}-\d+/gi) || [];
    for (const cve of cves) {
        if (!evidenceBlob.toUpperCase().includes(cve.toUpperCase())) {
            validationErrors.push(`Unsupported CVE claim '${cve}' not present in evidence.`);
        }
    }

    if (linkedEv.some((e) => e.verificationStatus === "Conflicting")) {
        validationWarnings.push("Finding contains conflicting evidence records requiring analyst review.");
    }

    const validationStatus =
        validationErrors.length > 0
            ? "Invalid"
            : validationWarnings.length > 0
                ? "Valid with Warnings"
                : "Valid";

    return {
        findingId: findingId || null,
        validationStatus,
        validationErrors,
        validationWarnings,
        validatedAt,
    };
}

function validateFindingsBatch(findings = [], osintCorrelation = {}, options = {}) {
    const validEntityIds = new Set((osintCorrelation?.entities || []).map((e) => e.id));
    const validRelIds = new Set((osintCorrelation?.relationships || []).map((r) => r.id));
    const validReconIds = new Set(
        (Array.isArray(options.reconFindings) ? options.reconFindings : [])
            .map((rf) => rf?.id)
            .filter(Boolean)
    );
    const checkEntityRefs = Array.isArray(osintCorrelation?.entities) && osintCorrelation.entities.length > 0;
    const checkReconRefs = validReconIds.size > 0;

    const seenIds = new Set();
    const validFindings = [];
    const rejectedFindings = [];
    const validationResults = [];

    for (const f of Array.isArray(findings) ? findings : []) {
        const result = validateSingleFinding(f, {
            validEntityIds,
            validRelIds,
            validReconIds,
            expectedInvestigationId: options.investigationId || null,
            checkEntityRefs,
            checkReconRefs,
        });

        if (result.findingId && seenIds.has(result.findingId)) {
            result.validationErrors.push(`Duplicate findingId '${result.findingId}'.`);
            result.validationStatus = "Invalid";
        }

        validationResults.push(result);

        if (result.validationStatus === "Invalid") {
            rejectedFindings.push({ finding: f, validation: result });
            continue;
        }

        seenIds.add(result.findingId);
        validFindings.push({
            ...f,
            validation: result,
        });
    }

    return {
        validFindings,
        rejectedFindings,
        validationResults,
        summary: {
            totalEvaluated: validationResults.length,
            validCount: validFindings.length,
            rejectedCount: rejectedFindings.length,
            warningCount: validationResults.filter((r) => r.validationWarnings.length > 0).length,
            validatedAt: new Date().toISOString(),
        },
    };
}

function validateGeneratedFindings(findings = [], osintCorrelation = {}, options = {}) {
    return validateFindingsBatch(findings, osintCorrelation, options).validFindings;
}

module.exports = {
    VALID_SEVERITIES,
    validateSingleFinding,
    validateFindingsBatch,
    validateGeneratedFindings,
};
