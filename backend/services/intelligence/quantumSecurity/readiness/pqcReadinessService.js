const { VULNERABILITY_STATUS, assessQuantumVulnerabilities } = require("../assessment/quantumVulnerabilityService");
const { getCryptographicInventory } = require("../quantumSecurityService");

const READINESS_STATUS = {
    PQC_READY: "PQC_READY",
    PARTIALLY_READY: "PARTIALLY_READY",
    NOT_READY: "NOT_READY",
    UNKNOWN: "UNKNOWN",
    INSUFFICIENT_EVIDENCE: "INSUFFICIENT_EVIDENCE",
};

function mapReplacementCategory(assessment) {
    const role = String(assessment.role || "").toLowerCase();
    const status = assessment.quantumStatus;
    if (status === VULNERABILITY_STATUS.QUANTUM_RESISTANT_STANDARDIZED) {
        return { priority: "None", category: "Standardized PQC (Retain)", notes: "Already aligned with NIST PQC standards." };
    }
    if (status === VULNERABILITY_STATUS.UNKNOWN) {
        return { priority: "Review", category: "Manual Algorithm Identification Required", notes: "Unmapped identifier cannot be assigned a replacement without verification." };
    }
    if (role.includes("key exchange")) {
        return { priority: "High", category: "ML-KEM (NIST FIPS 203) / Hybrid KEM", notes: "Deploy hybrid ECDHE + ML-KEM (e.g. X25519MLKEM768) to mitigate HNDL." };
    }
    if (role.includes("signature") && !role.includes("hash")) {
        return { priority: "Medium", category: "ML-DSA (NIST FIPS 204) / SLH-DSA (FIPS 205)", notes: "Plan certificate & CA chain migration to FIPS 204 ML-DSA as WebPKI ecosystem matures." };
    }
    if (role.includes("public key")) {
        return { priority: "Medium", category: "ML-DSA / ML-KEM Subject Key", notes: "Plan asymmetric keypair transition to NIST PQC standards." };
    }
    if (status === VULNERABILITY_STATUS.LEGACY_WEAK) {
        return { priority: "Critical", category: "Modern AEAD (AES-256-GCM) / SHA-384", notes: "Classically broken/deprecated; remediate immediately regardless of quantum timelines." };
    }
    if (assessment.algorithmId === "ALG_AES" && assessment.keySize === 128) {
        return { priority: "Low", category: "AES-256-GCM / ChaCha20-Poly1305", notes: "Upgrade 128-bit symmetric encryption to 256-bit for >=128-bit post-quantum margin." };
    }
    if (assessment.algorithmCategory === "Hash Functions" && assessment.quantumStatus === VULNERABILITY_STATUS.CONDITIONAL) {
        return { priority: "Low", category: "SHA-384 / SHA-512 / SHA-3", notes: "Consider SHA-384+ for long-lived signatures." };
    }
    return { priority: "Info", category: "Monitor & Maintain", notes: "Acceptable post-quantum security margin under Grover's algorithm." };
}

function assessPqcReadiness(investigation = {}, options = {}) {
    const inventory = options.inventory || getCryptographicInventory(investigation, options);
    const vuln = options.vulnerabilities || assessQuantumVulnerabilities(investigation, { ...options, inventory });
    const assessedAt = new Date().toISOString();

    if (inventory.inventoryStatus === "NOT_AVAILABLE" || vuln.assessments.length === 0) {
        return {
            investigationId: inventory.investigationId,
            target: inventory.target,
            readinessStatus: READINESS_STATUS.INSUFFICIENT_EVIDENCE,
            readinessScore: null,
            assessedAt,
            criteriaSummary: "No persisted TLS/X.509 cryptographic observations exist for this investigation.",
            coverage: { classicalCount: 0, postQuantumCount: 0, unknownCount: 0, pqcPercentage: null },
            migrationInventory: [],
            missingDataWarnings: (inventory.unknownParameters || []).map((u) => `${u.scope}: ${u.reason}`),
        };
    }

    const obs = inventory.observations || [];
    const classicalCount = obs.filter((o) => o.classification === "Classical").length;
    const pqcObs = obs.filter((o) => o.classification === "Post-Quantum");
    const postQuantumCount = pqcObs.length;
    const unknownCount = obs.filter((o) => !o.isKnownAlgorithm).length;

    const hasPqcKex = pqcObs.some((o) => String(o.role || "").toLowerCase().includes("key exchange"));
    const hasPqcAuthOrSig = pqcObs.some((o) => {
        const r = String(o.role || "").toLowerCase();
        return r.includes("signature") || r.includes("authentication") || r.includes("public key");
    });
    const hasLegacyWeak = vuln.countsByStatus.LEGACY_WEAK > 0;
    const hasQuantumVulnerable = vuln.countsByStatus.QUANTUM_VULNERABLE > 0;

    let readinessStatus = READINESS_STATUS.NOT_READY;
    let readinessScore = 0;
    let criteriaSummary = "";

    if (unknownCount === obs.length) {
        readinessStatus = READINESS_STATUS.UNKNOWN;
        readinessScore = null;
        criteriaSummary = "All observed algorithms are unmapped/unknown; readiness cannot be determined.";
    } else if (hasPqcKex && hasPqcAuthOrSig && !hasQuantumVulnerable && !hasLegacyWeak) {
        readinessStatus = READINESS_STATUS.PQC_READY;
        readinessScore = 95;
        criteriaSummary = "Observed key exchange and signature/authentication algorithms use standardized PQC without classical quantum-vulnerable dependencies.";
    } else if (postQuantumCount > 0) {
        readinessStatus = READINESS_STATUS.PARTIALLY_READY;
        readinessScore = hasLegacyWeak ? 35 : 55;
        criteriaSummary = "At least one PQC/hybrid mechanism was observed, but classical quantum-vulnerable components remain.";
    } else {
        readinessStatus = READINESS_STATUS.NOT_READY;
        // Deterministic baseline from symmetric/TLS hygiene only (never inflated to ready)
        const hasTls13 = inventory.tlsVersion === "TLSv1.3";
        const has256BitSym = obs.some((o) => o.algorithmFamily === "Symmetric" && (o.keySize || 0) >= 256);
        readinessScore = hasLegacyWeak ? 5 : (hasTls13 ? 25 : 15) + (has256BitSym ? 10 : 0);
        criteriaSummary = "No PQC key exchange or PQC signature algorithms were observed in remote TLS/X.509 evidence.";
    }

    const migrationInventory = vuln.assessments.map((a, idx) => {
        const matchedObs = obs[idx] || {};
        const rec = mapReplacementCategory(a);
        return {
            affectedAlgorithm: a.algorithmName,
            algorithmId: a.algorithmId,
            detectionSource: matchedObs.source || "TLS/X.509 Analysis",
            currentRole: a.role,
            quantumExposure: a.quantumStatus,
            migrationPriority: rec.priority,
            suggestedReplacementCategory: rec.category,
            migrationNotes: rec.notes,
            evidenceRef: a.evidenceReferences?.[0] || null,
        };
    });

    const missingDataWarnings = (inventory.unknownParameters || []).map((u) => `${u.scope}: ${u.reason}`);
    const pqcPercentage = obs.length > 0 ? Math.round((postQuantumCount / obs.length) * 100) : null;

    return {
        investigationId: inventory.investigationId,
        target: inventory.target,
        readinessStatus,
        readinessScore,
        assessedAt,
        criteriaSummary,
        coverage: {
            classicalCount,
            postQuantumCount,
            unknownCount,
            pqcPercentage,
        },
        migrationInventory,
        missingDataWarnings,
    };
}

module.exports = {
    READINESS_STATUS,
    assessPqcReadiness,
};
