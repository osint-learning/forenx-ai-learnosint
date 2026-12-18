const PDFDocument = require("pdfkit");
const { askOllama, checkOllamaAvailability } = require("../../../ai/ollamaService");
const { redactSecretsForAi } = require("../../../ai/aiFoundationService");
const { detectInvestigationCryptographicAlgorithms } = require("../quantumSecurityService");
const { assessQuantumVulnerabilities } = require("../assessment/quantumVulnerabilityService");
const { assessPqcReadiness } = require("../readiness/pqcReadinessService");
const { assessQuantumRisk } = require("../risk/quantumRiskService");
const { listInvestigationSignatures, listUserMlDsaKeys } = require("../signatures/pqcSignatureService");
const { listProtectedEvidence, listUserMlKemKeys } = require("../evidenceProtection/quantumEvidenceProtectionService");

async function getUnifiedQuantumSecurityBundle(investigation = {}, userId = null, options = {}) {
    const detections = detectInvestigationCryptographicAlgorithms(investigation, options);
    const vulnerabilities = assessQuantumVulnerabilities(investigation, { ...options, inventory: detections });
    const readiness = assessPqcReadiness(investigation, { ...options, inventory: detections, vulnerabilities });
    const risk = assessQuantumRisk(investigation, { ...options, inventory: detections, vulnerabilities, readiness });

    const invId = investigation._id || null;
    const [signatures, protectedEvidence, mlDsaKeys, mlKemKeys] = await Promise.all([
        invId ? listInvestigationSignatures(invId).catch(() => []) : Promise.resolve([]),
        invId ? listProtectedEvidence(invId).catch(() => []) : Promise.resolve([]),
        userId ? listUserMlDsaKeys(userId).catch(() => []) : Promise.resolve([]),
        userId ? listUserMlKemKeys(userId).catch(() => []) : Promise.resolve([]),
    ]);

    return {
        investigationId: detections.investigationId,
        target: detections.target,
        generatedAt: new Date().toISOString(),
        inventoryStatus: detections.inventoryStatus,
        inventory: detections,
        categorizedDetections: detections.categorizedDetections,
        vulnerabilities,
        readiness,
        risk,
        signatures: {
            records: signatures,
            activeKeys: mlDsaKeys.filter((k) => k.status === "ACTIVE"),
            allKeysCount: mlDsaKeys.length,
        },
        evidenceProtection: {
            protectedRecords: protectedEvidence,
            activeKeys: mlKemKeys.filter((k) => k.status === "ACTIVE"),
            allKeysCount: mlKemKeys.length,
        },
    };
}

async function buildQuantumSecurityReport(investigation = {}, userId = null, options = {}) {
    const bundle = await getUnifiedQuantumSecurityBundle(investigation, userId, options);
    const summaryLines = [
        `Target: ${bundle.target || "Unknown"}`,
        `Inventory Status: ${bundle.inventoryStatus}`,
        `Observed/Inferred Algorithms: ${bundle.inventory.observations.length}`,
        `Quantum Vulnerable Algorithms: ${bundle.vulnerabilities.countsByStatus.QUANTUM_VULNERABLE}`,
        `PQC Readiness: ${bundle.readiness.readinessStatus} (${bundle.readiness.readinessScore !== null ? `${bundle.readiness.readinessScore}/100` : "Unavailable"})`,
        `Overall Quantum Risk: ${bundle.risk.riskLevel} (${bundle.risk.dimensions.overallQuantumRisk !== null ? `${bundle.risk.dimensions.overallQuantumRisk}/100` : "Unavailable"})`,
        `HNDL Exposure: ${bundle.risk.hndlExposure.level}`,
        `ML-DSA Signed Artifacts: ${bundle.signatures.records.length}`,
        `ML-KEM Protected Evidence Items: ${bundle.evidenceProtection.protectedRecords.length}`,
    ];

    return {
        reportVersion: "1.0.0",
        generatedAt: bundle.generatedAt,
        investigationId: bundle.investigationId,
        target: bundle.target,
        executiveSummary: {
            status: bundle.inventoryStatus,
            summaryText: summaryLines.join(" | "),
            readinessStatus: bundle.readiness.readinessStatus,
            riskLevel: bundle.risk.riskLevel,
            hndlLevel: bundle.risk.hndlExposure.level,
        },
        cryptographicInventory: {
            tlsVersion: bundle.inventory.tlsVersion,
            cipherSuite: bundle.inventory.cipherSuite,
            certificateMetadata: bundle.inventory.certificateMetadata,
            algorithmClassifications: bundle.inventory.algorithmClassifications,
            observations: bundle.inventory.observations,
        },
        detectedAlgorithms: bundle.categorizedDetections,
        quantumVulnerabilityFindings: bundle.vulnerabilities,
        pqcReadiness: bundle.readiness,
        quantumRiskAssessment: bundle.risk,
        migrationRoadmap: bundle.risk.migrationRoadmap,
        signatureVerification: bundle.signatures,
        evidenceProtectionStatus: bundle.evidenceProtection,
        provenanceAndConfidence: {
            averageConfidence: bundle.inventory.confidence,
            evidenceReferences: bundle.inventory.evidenceReferences,
            provenance: bundle.inventory.provenance,
        },
        limitationsAndAssumptions: [
            ...(bundle.inventory.warnings || []),
            ...(bundle.vulnerabilities.limitations || []),
            "Theoretical quantum vulnerability (Shor/Grover) does not equate to immediate classical compromise.",
        ],
    };
}

function buildQuantumSecurityPdfBuffer(report = {}) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true });
        const chunks = [];
        doc.on("data", (c) => chunks.push(c));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        doc.font("Helvetica-Bold").fontSize(18).fillColor("#0f172a").text("ForenX AI LearnOSINT — Quantum Security Report");
        doc.moveDown(0.3);
        doc.font("Helvetica").fontSize(10).fillColor("#475569").text(
            `Target: ${report.target || "Unknown"} | Generated: ${report.generatedAt || new Date().toISOString()}`
        );
        doc.moveDown(0.8);

        const sections = [
            ["1. Executive Summary", report.executiveSummary?.summaryText || "Unavailable"],
            [
                "2. Cryptographic Inventory & TLS",
                `TLS: ${report.cryptographicInventory?.tlsVersion || "Unavailable"} | Cipher: ${report.cryptographicInventory?.cipherSuite || "Unavailable"} | Observations: ${report.cryptographicInventory?.observations?.length || 0}`,
            ],
            [
                "3. Quantum Vulnerability Assessment",
                `Vulnerable: ${report.quantumVulnerabilityFindings?.countsByStatus?.QUANTUM_VULNERABLE ?? 0} | Standardized PQC: ${report.quantumVulnerabilityFindings?.countsByStatus?.QUANTUM_RESISTANT_STANDARDIZED ?? 0} | Legacy Weak: ${report.quantumVulnerabilityFindings?.countsByStatus?.LEGACY_WEAK ?? 0}`,
            ],
            [
                "4. PQC Readiness & Quantum Risk",
                `Readiness: ${report.pqcReadiness?.readinessStatus || "UNKNOWN"} | Risk: ${report.quantumRiskAssessment?.riskLevel || "UNKNOWN"} | HNDL: ${report.quantumRiskAssessment?.hndlExposure?.level || "UNKNOWN"}`,
            ],
            [
                "5. Migration Roadmap",
                (report.migrationRoadmap || []).length > 0
                    ? report.migrationRoadmap.map((m) => `Step ${m.step} [${m.priority}]: ${m.affectedAlgorithm} -> ${m.recommendedCategory}`).join("\n")
                    : "No migration actions generated (insufficient evidence).",
            ],
            [
                "6. ML-DSA Signatures & ML-KEM Evidence Protection",
                `Signed Artifacts: ${report.signatureVerification?.records?.length || 0} | ML-KEM Protected Evidence: ${report.evidenceProtectionStatus?.protectedRecords?.length || 0}`,
            ],
            [
                "7. Limitations & Assumptions",
                (report.limitationsAndAssumptions || []).join("\n"),
            ],
        ];

        for (const [heading, body] of sections) {
            if (doc.y > 720) doc.addPage();
            doc.font("Helvetica-Bold").fontSize(12).fillColor("#0f172a").text(heading);
            doc.moveDown(0.2);
            doc.font("Helvetica").fontSize(9.5).fillColor("#1e293b").text(String(body), { width: 495 });
            doc.moveDown(0.6);
        }

        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            doc.font("Helvetica").fontSize(8).fillColor("#64748b").text(
                `ForenX Quantum Security Report — Page ${i + 1} of ${range.count}`,
                50,
                790,
                { align: "center", width: 495 }
            );
        }
        doc.end();
    });
}

async function explainQuantumSecurityWithAi(bundle, topic = "overview") {
    const deterministicSummary = {
        target: bundle.target,
        inventoryStatus: bundle.inventoryStatus,
        readinessStatus: bundle.readiness?.readinessStatus,
        riskLevel: bundle.risk?.riskLevel,
        hndlLevel: bundle.risk?.hndlExposure?.level,
        vulnerableCount: bundle.vulnerabilities?.countsByStatus?.QUANTUM_VULNERABLE ?? 0,
        pqcCount: bundle.vulnerabilities?.countsByStatus?.QUANTUM_RESISTANT_STANDARDIZED ?? 0,
        topRoadmap: (bundle.risk?.migrationRoadmap || []).slice(0, 3),
    };

    const fallbackExplanation =
        `Deterministic Summary (${topic}): Target ${bundle.target || "unknown"} has readiness ${deterministicSummary.readinessStatus}, ` +
        `quantum risk ${deterministicSummary.riskLevel}, HNDL exposure ${deterministicSummary.hndlLevel}, ` +
        `${deterministicSummary.vulnerableCount} quantum-vulnerable observation(s), and ${deterministicSummary.pqcCount} standardized PQC observation(s). ` +
        `All scores and statuses are derived deterministically from persisted TLS/X.509 telemetry.`;

    try {
        const avail = await checkOllamaAvailability({ timeout: 1500 });
        if (!avail?.available) {
            return {
                mode: "deterministic_fallback",
                classification: "DETERMINISTIC_INFERENCE",
                explanation: fallbackExplanation,
                aiUsed: false,
            };
        }
        const safeFacts = JSON.stringify(redactSecretsForAi(deterministicSummary));
        const prompt =
            `You are a cybersecurity mentor. Explain these deterministic ForenX Quantum Security results for topic "${topic}" ` +
            `in 3 concise, beginner-friendly sentences. Do NOT invent algorithms, scores, or claim present-day classical compromise.\nFacts: ${safeFacts}`;
        const aiText = await askOllama(prompt, { timeout: 6000 });
        return {
            mode: "ollama_grounded",
            classification: "AI_HYPOTHESIS",
            explanation: (aiText && String(aiText).trim()) || fallbackExplanation,
            aiUsed: Boolean(aiText),
        };
    } catch {
        return {
            mode: "deterministic_fallback",
            classification: "DETERMINISTIC_INFERENCE",
            explanation: fallbackExplanation,
            aiUsed: false,
        };
    }
}

module.exports = {
    getUnifiedQuantumSecurityBundle,
    buildQuantumSecurityReport,
    buildQuantumSecurityPdfBuffer,
    explainQuantumSecurityWithAi,
};
