const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { assessQuantumVulnerabilities } = require("../services/intelligence/quantumSecurity/assessment/quantumVulnerabilityService");
const { assessPqcReadiness } = require("../services/intelligence/quantumSecurity/readiness/pqcReadinessService");
const { assessQuantumRisk } = require("../services/intelligence/quantumSecurity/risk/quantumRiskService");
const {
    generateMlDsaKeyPair,
    listUserMlDsaKeys,
    signInvestigationArtifact,
    verifySignatureRecord,
    listInvestigationSignatures,
} = require("../services/intelligence/quantumSecurity/signatures/pqcSignatureService");
const {
    generateMlKemKeyPair,
    listUserMlKemKeys,
    protectInvestigationEvidence,
    decryptProtectedEvidence,
    rotateProtectedEvidenceKey,
    listProtectedEvidence,
} = require("../services/intelligence/quantumSecurity/evidenceProtection/quantumEvidenceProtectionService");
const {
    getUnifiedQuantumSecurityBundle,
    buildQuantumSecurityReport,
    buildQuantumSecurityPdfBuffer,
    explainQuantumSecurityWithAi,
} = require("../services/intelligence/quantumSecurity/reporting/quantumSecurityReportService");
const crypto = require("crypto");
const { buildIntegratedReport } = require("../services/investigation/integratedReportService");

async function loadOwnedInvestigation(id, userId) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        const err = new Error("Invalid investigation ID");
        err.statusCode = 400;
        throw err;
    }
    const investigation = await Investigation.findById(id);
    if (!investigation) {
        const err = new Error("Investigation not found");
        err.statusCode = 404;
        throw err;
    }
    if (String(investigation.user) !== String(userId)) {
        const err = new Error("Not authorized to access this investigation");
        err.statusCode = 403;
        throw err;
    }
    return investigation;
}

function handleEndpointError(res, err, fallbackMsg) {
    return res.status(err.statusCode || 500).json({
        success: false,
        message: err.message || fallbackMsg,
    });
}

// Phase 3: Quantum Vulnerability Assessment
const getQuantumVulnerabilitiesEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const data = assessQuantumVulnerabilities(inv);
        res.json({ success: true, data });
    } catch (err) {
        handleEndpointError(res, err, "Failed to assess quantum vulnerabilities");
    }
});

// Phase 4: PQC Readiness Scanner
const getPqcReadinessEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const data = assessPqcReadiness(inv);
        res.json({ success: true, data });
    } catch (err) {
        handleEndpointError(res, err, "Failed to assess PQC readiness");
    }
});

// Phase 5: Quantum Risk Scoring & Migration Intelligence
const getQuantumRiskEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const data = assessQuantumRisk(inv);
        res.json({ success: true, data });
    } catch (err) {
        handleEndpointError(res, err, "Failed to assess quantum risk");
    }
});

// Phase 6: ML-DSA Keys & Signatures
const listMlDsaKeysEndpoint = asyncHandler(async (req, res) => {
    try {
        const keys = await listUserMlDsaKeys(req.user?._id);
        res.json({ success: true, data: { keys } });
    } catch (err) {
        handleEndpointError(res, err, "Failed to list ML-DSA keys");
    }
});

const generateMlDsaKeyEndpoint = asyncHandler(async (req, res) => {
    try {
        const { algorithm = "ML-DSA-65", rotate = false } = req.body || {};
        const key = await generateMlDsaKeyPair(req.user?._id, { algorithm, rotate: Boolean(rotate) });
        res.status(201).json({ success: true, data: key });
    } catch (err) {
        handleEndpointError(res, err, "Failed to generate ML-DSA key");
    }
});

const listInvestigationSignaturesEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const signatures = await listInvestigationSignatures(inv._id);
        res.json({ success: true, data: { signatures } });
    } catch (err) {
        handleEndpointError(res, err, "Failed to list investigation signatures");
    }
});

const signInvestigationArtifactEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { artifactType = "quantum_security_report", payload, keyId = null } = req.body || {};
        let effectivePayload = payload;
        if (!effectivePayload) {
            if (artifactType === "evidence_manifest") {
                effectivePayload = {
                    investigationId: String(inv._id),
                    target: inv.target || inv.domain || null,
                    evidence: inv.evidence || [],
                    evidenceCatalog: inv.generatedFindings?.evidenceCatalog || [],
                };
            } else if (artifactType === "investigation_report" || artifactType === "json_export") {
                effectivePayload = buildIntegratedReport(inv, { mode: "analyst" });
            } else if (artifactType === "pdf_report") {
                const qReport = await buildQuantumSecurityReport(inv, req.user?._id);
                const pdfBuf = await buildQuantumSecurityPdfBuffer(qReport);
                effectivePayload = {
                    investigationId: String(inv._id),
                    target: qReport.target,
                    pdfSha256: crypto.createHash("sha256").update(pdfBuf).digest("hex"),
                    byteLength: pdfBuf.length,
                };
            } else {
                effectivePayload = await buildQuantumSecurityReport(inv, req.user?._id);
            }
        }
        const signature = await signInvestigationArtifact(inv, req.user?._id, {
            artifactType,
            payload: effectivePayload,
            keyId,
        });
        res.status(201).json({ success: true, data: signature });
    } catch (err) {
        handleEndpointError(res, err, "Failed to sign investigation artifact");
    }
});

const verifyInvestigationSignatureEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { overridePayload = null, overrideSignatureB64 = null } = req.body || {};
        const verification = await verifySignatureRecord(inv._id, req.params.signatureId, {
            overridePayload,
            overrideSignatureB64,
        });
        res.json({ success: true, data: verification });
    } catch (err) {
        handleEndpointError(res, err, "Failed to verify ML-DSA signature");
    }
});

// Phase 7: ML-KEM Keys & Evidence Protection
const listMlKemKeysEndpoint = asyncHandler(async (req, res) => {
    try {
        const keys = await listUserMlKemKeys(req.user?._id);
        res.json({ success: true, data: { keys } });
    } catch (err) {
        handleEndpointError(res, err, "Failed to list ML-KEM keys");
    }
});

const generateMlKemKeyEndpoint = asyncHandler(async (req, res) => {
    try {
        const { algorithm = "ML-KEM-768", rotate = false } = req.body || {};
        const key = await generateMlKemKeyPair(req.user?._id, { algorithm, rotate: Boolean(rotate) });
        res.status(201).json({ success: true, data: key });
    } catch (err) {
        handleEndpointError(res, err, "Failed to generate ML-KEM key");
    }
});

const listProtectedEvidenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const records = await listProtectedEvidence(inv._id);
        res.json({ success: true, data: { records } });
    } catch (err) {
        handleEndpointError(res, err, "Failed to list protected evidence");
    }
});

const encryptEvidenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { evidenceLabel, evidencePayload, sourceEvidenceId = null, provenance = null, keyId = null } = req.body || {};
        const record = await protectInvestigationEvidence(inv, req.user?._id, {
            evidenceLabel,
            evidencePayload,
            sourceEvidenceId,
            provenance,
            keyId,
        });
        res.status(201).json({ success: true, data: record });
    } catch (err) {
        handleEndpointError(res, err, "Failed to encrypt evidence");
    }
});

const decryptEvidenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const decrypted = await decryptProtectedEvidence(inv, req.user?._id, req.params.protectionId);
        res.json({ success: true, data: decrypted });
    } catch (err) {
        handleEndpointError(res, err, "Failed to decrypt evidence");
    }
});

const rotateProtectedEvidenceKeyEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const rotated = await rotateProtectedEvidenceKey(inv, req.user?._id, req.params.protectionId);
        res.json({ success: true, data: rotated });
    } catch (err) {
        handleEndpointError(res, err, "Failed to rotate evidence encryption key");
    }
});

// Phase 8: Unified Bundle, AI Mentor Explain, JSON & PDF Reports
const getUnifiedQuantumBundleEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const bundle = await getUnifiedQuantumSecurityBundle(inv, req.user?._id);
        res.json({ success: true, data: bundle });
    } catch (err) {
        handleEndpointError(res, err, "Failed to load unified Quantum Security bundle");
    }
});

const explainQuantumSecurityEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { topic = "overview" } = req.body || {};
        const bundle = await getUnifiedQuantumSecurityBundle(inv, req.user?._id);
        const explanation = await explainQuantumSecurityWithAi(bundle, topic);
        res.json({ success: true, data: explanation });
    } catch (err) {
        handleEndpointError(res, err, "Failed to explain Quantum Security results");
    }
});

const exportQuantumReportJsonEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildQuantumSecurityReport(inv, req.user?._id);
        const safeTarget = String(report.target || "target").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 40) || "target";
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="forenx_quantum_report_${safeTarget}.json"`);
        res.send(JSON.stringify(report, null, 2));
    } catch (err) {
        handleEndpointError(res, err, "Failed to export Quantum Security JSON report");
    }
});

const exportQuantumReportPdfEndpoint = asyncHandler(async (req, res) => {
    try {
        const inv = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildQuantumSecurityReport(inv, req.user?._id);
        const pdfBuf = await buildQuantumSecurityPdfBuffer(report);
        const safeTarget = String(report.target || "target").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 40) || "target";
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="forenx_quantum_report_${safeTarget}.pdf"`);
        res.send(pdfBuf);
    } catch (err) {
        handleEndpointError(res, err, "Failed to export Quantum Security PDF report");
    }
});

module.exports = {
    getQuantumVulnerabilitiesEndpoint,
    getPqcReadinessEndpoint,
    getQuantumRiskEndpoint,
    listMlDsaKeysEndpoint,
    generateMlDsaKeyEndpoint,
    listInvestigationSignaturesEndpoint,
    signInvestigationArtifactEndpoint,
    verifyInvestigationSignatureEndpoint,
    listMlKemKeysEndpoint,
    generateMlKemKeyEndpoint,
    listProtectedEvidenceEndpoint,
    encryptEvidenceEndpoint,
    decryptEvidenceEndpoint,
    rotateProtectedEvidenceKeyEndpoint,
    getUnifiedQuantumBundleEndpoint,
    explainQuantumSecurityEndpoint,
    exportQuantumReportJsonEndpoint,
    exportQuantumReportPdfEndpoint,
};
