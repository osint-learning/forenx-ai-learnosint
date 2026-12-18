const { VULNERABILITY_STATUS, assessQuantumVulnerabilities } = require("../assessment/quantumVulnerabilityService");
const { READINESS_STATUS, assessPqcReadiness } = require("../readiness/pqcReadinessService");
const { getCryptographicInventory } = require("../quantumSecurityService");

const QUANTUM_RISK_LEVEL = {
    CRITICAL: "CRITICAL",
    HIGH: "HIGH",
    MEDIUM: "MEDIUM",
    LOW: "LOW",
    INFORMATIONAL: "INFORMATIONAL",
    UNKNOWN: "UNKNOWN",
};

function scoreToRiskLevel(score) {
    if (score === null || score === undefined) return QUANTUM_RISK_LEVEL.UNKNOWN;
    if (score >= 80) return QUANTUM_RISK_LEVEL.CRITICAL;
    if (score >= 60) return QUANTUM_RISK_LEVEL.HIGH;
    if (score >= 35) return QUANTUM_RISK_LEVEL.MEDIUM;
    if (score >= 15) return QUANTUM_RISK_LEVEL.LOW;
    return QUANTUM_RISK_LEVEL.INFORMATIONAL;
}

function scoreAlgorithmRisk(assessment) {
    const status = assessment.quantumStatus;
    const role = String(assessment.role || "").toLowerCase();

    if (status === VULNERABILITY_STATUS.UNKNOWN) {
        return { score: null, level: QUANTUM_RISK_LEVEL.UNKNOWN, rationale: "Unmapped algorithm cannot be scored deterministically." };
    }
    if (status === VULNERABILITY_STATUS.LEGACY_WEAK) {
        return { score: 90, level: QUANTUM_RISK_LEVEL.CRITICAL, rationale: "Classically weak/prohibited primitive requires immediate remediation." };
    }
    if (status === VULNERABILITY_STATUS.QUANTUM_RESISTANT_STANDARDIZED) {
        return { score: 10, level: QUANTUM_RISK_LEVEL.INFORMATIONAL, rationale: "Standardized PQC algorithm with minimal quantum exposure." };
    }
    if (status === VULNERABILITY_STATUS.QUANTUM_VULNERABLE) {
        if (role.includes("key exchange")) {
            return { score: 75, level: QUANTUM_RISK_LEVEL.HIGH, rationale: "Key establishment without PQC hybrid KEM is directly exposed to Harvest-Now-Decrypt-Later (HNDL)." };
        }
        if (role.includes("public key") || role.includes("signature")) {
            return { score: 55, level: QUANTUM_RISK_LEVEL.MEDIUM, rationale: "Asymmetric authentication/signature is vulnerable to future Shor's algorithm attacks; plan FIPS 204 migration." };
        }
        return { score: 55, level: QUANTUM_RISK_LEVEL.MEDIUM, rationale: "Classical asymmetric algorithm vulnerable to Shor's algorithm." };
    }
    if (status === VULNERABILITY_STATUS.CONDITIONAL) {
        return { score: 35, level: QUANTUM_RISK_LEVEL.MEDIUM, rationale: "Reduced post-quantum margin (e.g., AES-128 or SHA-256); 256-bit symmetric / SHA-384+ recommended." };
    }
    return { score: 15, level: QUANTUM_RISK_LEVEL.LOW, rationale: "Symmetric/hash primitive retains adequate post-quantum margin under Grover's algorithm." };
}

function evaluateHndlExposure(inventory, assessments) {
    if (inventory.inventoryStatus === "NOT_AVAILABLE" || assessments.length === 0) {
        return {
            level: "UNKNOWN",
            applicable: null,
            explanation: "Insufficient TLS/X.509 evidence to evaluate Harvest Now, Decrypt Later (HNDL) exposure.",
            evidenceSupportedConditions: [],
            assumptions: ["Remote TLS handshake data is required to observe key-exchange confidentiality protection."],
        };
    }

    const kexObs = assessments.filter((a) => String(a.role || "").toLowerCase().includes("key exchange"));
    const hasPqcKex = kexObs.some((a) => a.quantumStatus === VULNERABILITY_STATUS.QUANTUM_RESISTANT_STANDARDIZED);
    const hasClassicalKex = kexObs.some((a) => a.quantumStatus === VULNERABILITY_STATUS.QUANTUM_VULNERABLE);
    const isTlsWithNoPqc = Boolean(inventory.tlsVersion) && !hasPqcKex;

    if (hasPqcKex && !hasClassicalKex) {
        return {
            level: "LOW",
            applicable: false,
            explanation: "Observed PQC key establishment mitigates Harvest-Now-Decrypt-Later (HNDL) exposure on the observed handshake.",
            evidenceSupportedConditions: kexObs.map((k) => `${k.algorithmName} (${k.role})`),
            assumptions: ["Assumes internal session-key handling and downstream storage are separately protected."],
        };
    }

    if (hasClassicalKex || (inventory.tlsVersion === "TLSv1.3" && isTlsWithNoPqc)) {
        const conditions = hasClassicalKex
            ? kexObs.map((k) => `Classical key exchange observed: ${k.algorithmName}`)
            : [`${inventory.tlsVersion} handshake observed without PQC hybrid key-exchange evidence`];
        return {
            level: "HIGH",
            applicable: true,
            explanation: "An adversary recording encrypted TLS traffic today could attempt future decryption once fault-tolerant quantum computers break classical key agreement (Shor's algorithm).",
            evidenceSupportedConditions: conditions,
            assumptions: [
                "HNDL urgency depends on whether transmitted data requires multi-year confidentiality.",
                "Remote inspection cannot observe internal backend or database encryption.",
            ],
        };
    }

    return {
        level: "MODERATE",
        applicable: true,
        explanation: "Classical TLS/X.509 cryptography detected without confirmed PQC key establishment.",
        evidenceSupportedConditions: [`TLS Version: ${inventory.tlsVersion || "Unknown"}`],
        assumptions: ["Data confidentiality lifetime is not directly observable from OSINT telemetry."],
    };
}

function assessQuantumRisk(investigation = {}, options = {}) {
    const inventory = options.inventory || getCryptographicInventory(investigation, options);
    const vuln = options.vulnerabilities || assessQuantumVulnerabilities(investigation, { ...options, inventory });
    const readiness = options.readiness || assessPqcReadiness(investigation, { ...options, inventory, vulnerabilities: vuln });
    const assessedAt = new Date().toISOString();

    if (inventory.inventoryStatus === "NOT_AVAILABLE" || vuln.assessments.length === 0) {
        return {
            investigationId: inventory.investigationId,
            target: inventory.target,
            assessedAt,
            riskLevel: QUANTUM_RISK_LEVEL.UNKNOWN,
            dimensions: {
                inherentExposure: null,
                evidenceConfidence: null,
                migrationReadiness: null,
                overallQuantumRisk: null,
            },
            hndlExposure: evaluateHndlExposure(inventory, []),
            algorithmRisks: [],
            riskDistribution: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFORMATIONAL: 0, UNKNOWN: 0 },
            migrationRoadmap: [],
            scoringRulesSummary: "Deterministic weighted model (only computed when cryptographic observations exist).",
        };
    }

    const algorithmRisks = vuln.assessments.map((a) => {
        const scored = scoreAlgorithmRisk(a);
        return {
            assessmentId: a.assessmentId,
            algorithmId: a.algorithmId,
            algorithmName: a.algorithmName,
            role: a.role,
            quantumStatus: a.quantumStatus,
            riskScore: scored.score,
            riskLevel: scored.level,
            rationale: scored.rationale,
            evidenceReferences: a.evidenceReferences,
            confidence: a.confidence,
        };
    });

    const riskDistribution = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFORMATIONAL: 0, UNKNOWN: 0 };
    for (const r of algorithmRisks) {
        riskDistribution[r.riskLevel] = (riskDistribution[r.riskLevel] || 0) + 1;
    }

    const numericRiskScores = algorithmRisks.map((r) => r.riskScore).filter((s) => Number.isFinite(s));
    const maxExposure = numericRiskScores.length > 0 ? Math.max(...numericRiskScores) : null;
    const avgExposure = numericRiskScores.length > 0
        ? Math.round(numericRiskScores.reduce((acc, s) => acc + s, 0) / numericRiskScores.length)
        : null;
    const inherentExposure = maxExposure !== null && avgExposure !== null
        ? Math.round(0.65 * maxExposure + 0.35 * avgExposure)
        : null;

    const evidenceConfidence = inventory.confidence?.averageScore ?? null;
    const migrationReadiness = readiness.readinessScore;

    // Overall quantum risk stays separate from confidence; if inherentExposure is null, overall is null
    const overallQuantumRisk = inherentExposure !== null
        ? Math.min(100, Math.max(0, Math.round(
            0.75 * inherentExposure +
            0.25 * (100 - (migrationReadiness ?? 0))
        )))
        : null;

    const riskLevel = scoreToRiskLevel(overallQuantumRisk);
    const hndlExposure = evaluateHndlExposure(inventory, vuln.assessments);

    // Deterministic Migration Roadmap ordered by severity/role
    const priorityOrder = { Critical: 1, High: 2, Medium: 3, Low: 4, Review: 5, Info: 6, None: 7 };
    const seenRoadmapKeys = new Set();
    const migrationRoadmap = readiness.migrationInventory
        .filter((item) => {
            const k = `${item.migrationPriority}:${item.suggestedReplacementCategory}`;
            if (seenRoadmapKeys.has(k)) return false;
            seenRoadmapKeys.add(k);
            return item.migrationPriority !== "None";
        })
        .sort((a, b) => (priorityOrder[a.migrationPriority] || 99) - (priorityOrder[b.migrationPriority] || 99))
        .map((item, idx) => ({
            step: idx + 1,
            priority: item.migrationPriority,
            affectedAlgorithm: item.affectedAlgorithm,
            currentRole: item.currentRole,
            recommendedCategory: item.suggestedReplacementCategory,
            remediationExplanation: item.migrationNotes,
            dependencyWarnings: [
                item.currentRole.toLowerCase().includes("signature")
                    ? "Certificate signature migration depends on CA & client trust-store PQC support."
                    : "Verify client/CDN TLS 1.3 hybrid key-share interoperability before rollout.",
            ],
        }));

    return {
        investigationId: inventory.investigationId,
        target: inventory.target,
        assessedAt,
        riskLevel,
        dimensions: {
            inherentExposure,
            evidenceConfidence,
            migrationReadiness,
            overallQuantumRisk,
        },
        hndlExposure,
        algorithmRisks,
        riskDistribution,
        migrationRoadmap,
        scoringRulesSummary: "Overall Quantum Risk = 75% Inherent Cryptographic Exposure (65% max + 35% mean algorithm score) + 25% Inverse PQC Readiness; Evidence Confidence is tracked independently.",
    };
}

module.exports = {
    QUANTUM_RISK_LEVEL,
    assessQuantumRisk,
};
