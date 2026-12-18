const assert = require("assert");
const crypto = require("crypto");
const mongoose = require("mongoose");
const { performance } = require("perf_hooks");
const { ml_dsa44, ml_dsa65, ml_dsa87 } = require("@noble/post-quantum/ml-dsa.js");
const { ml_kem512, ml_kem768, ml_kem1024 } = require("@noble/post-quantum/ml-kem.js");

const {
    VULNERABILITY_STATUS,
    assessQuantumVulnerabilities,
} = require("../services/intelligence/quantumSecurity/assessment/quantumVulnerabilityService");
const {
    READINESS_STATUS,
    assessPqcReadiness,
} = require("../services/intelligence/quantumSecurity/readiness/pqcReadinessService");
const {
    QUANTUM_RISK_LEVEL,
    assessQuantumRisk,
} = require("../services/intelligence/quantumSecurity/risk/quantumRiskService");
const {
    canonicalSerialize,
    verifyDetachedPayload,
} = require("../services/intelligence/quantumSecurity/signatures/pqcSignatureService");
const {
    encryptPrivateKey,
    decryptPrivateKey,
    sanitizeKeyRecord,
} = require("../services/intelligence/quantumSecurity/keyVaultHelper");
const {
    buildQuantumSecurityReport,
    buildQuantumSecurityPdfBuffer,
    explainQuantumSecurityWithAi,
} = require("../services/intelligence/quantumSecurity/reporting/quantumSecurityReportService");

async function runTests() {
    console.log("Running Phases 3-8 Quantum Security Intelligence tests...");

    const invClassical = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "classical.example",
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
        reconData: {
            scanMeta: { target: "classical.example", scannedAt: "2026-12-10T10:00:00.000Z" },
            ssl: {
                protocol: "TLSv1.2",
                cipher: "ECDHE-RSA-AES128-GCM-SHA256",
                publicKeyAlgorithm: "rsa",
                keySize: 2048,
                signatureAlgorithm: "sha256WithRSAEncryption",
                fingerprint256: "AA:BB:CC",
            },
        },
    };

    const invPqcReady = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "pqc-ready.example",
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
        reconData: {
            scanMeta: { target: "pqc-ready.example", scannedAt: "2026-12-10T10:00:00.000Z" },
            ssl: {
                protocol: "TLSv1.3",
                cipher: "TLS_AES_256_GCM_SHA384",
                publicKeyAlgorithm: "ML-DSA-65",
                signatureAlgorithm: "ML-DSA-65",
                ephemeralKeyInfo: { type: "KEM", name: "X25519MLKEM768", size: 768 },
                fingerprint256: "DD:EE:FF",
            },
        },
    };

    const invLegacyWeak = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "legacy.example",
        reconData: {
            ssl: {
                protocol: "TLSv1.0",
                cipher: "RC4-MD5",
                publicKeyAlgorithm: "dsa",
                signatureAlgorithm: "dsa-with-sha1",
            },
        },
    };

    const invEmpty = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "empty.example",
        reconData: {},
    };

    // Phase 3: Quantum Vulnerability Assessment
    const t0 = performance.now();
    const vulnClassical = assessQuantumVulnerabilities(invClassical);
    const t1 = performance.now();
    assert(vulnClassical.countsByStatus.QUANTUM_VULNERABLE >= 3, "RSA/ECDHE classified QUANTUM_VULNERABLE");
    assert(vulnClassical.assessments.some((a) => a.algorithmId === "ALG_AES" && a.quantumStatus === VULNERABILITY_STATUS.CONDITIONAL), "AES-128 classified CONDITIONAL");
    const vulnLegacy = assessQuantumVulnerabilities(invLegacyWeak);
    assert(vulnLegacy.countsByStatus.LEGACY_WEAK >= 3, "RC4/MD5/DSA classified LEGACY_WEAK");
    const vulnPqc = assessQuantumVulnerabilities(invPqcReady);
    assert(vulnPqc.countsByStatus.QUANTUM_RESISTANT_STANDARDIZED >= 3, "ML-DSA & ML-KEM classified QUANTUM_RESISTANT_STANDARDIZED");

    // Phase 4: PQC Readiness Scanner
    const readyClassical = assessPqcReadiness(invClassical);
    assert.strictEqual(readyClassical.readinessStatus, READINESS_STATUS.NOT_READY);
    const readyPqc = assessPqcReadiness(invPqcReady);
    assert.strictEqual(readyPqc.readinessStatus, READINESS_STATUS.PQC_READY);
    const readyEmpty = assessPqcReadiness(invEmpty);
    assert.strictEqual(readyEmpty.readinessStatus, READINESS_STATUS.INSUFFICIENT_EVIDENCE);
    assert.strictEqual(readyEmpty.readinessScore, null);

    // Phase 5: Quantum Risk & HNDL
    const tRisk0 = performance.now();
    const riskClassical = assessQuantumRisk(invClassical);
    const tRisk1 = performance.now();
    assert(riskClassical.riskLevel === QUANTUM_RISK_LEVEL.HIGH || riskClassical.riskLevel === QUANTUM_RISK_LEVEL.CRITICAL);
    assert.strictEqual(riskClassical.hndlExposure.level, "HIGH");
    assert(riskClassical.migrationRoadmap.length >= 1);
    const riskEmpty = assessQuantumRisk(invEmpty);
    assert.strictEqual(riskEmpty.riskLevel, QUANTUM_RISK_LEVEL.UNKNOWN);
    assert.strictEqual(riskEmpty.dimensions.overallQuantumRisk, null);
    const riskLegacy = assessQuantumRisk(invLegacyWeak);
    assert.strictEqual(riskLegacy.riskLevel, QUANTUM_RISK_LEVEL.CRITICAL);

    // Phase 6: ML-DSA (FIPS 204) + Vault Encryption
    const tDsa0 = performance.now();
    for (const [algName, impl] of [["ML-DSA-44", ml_dsa44], ["ML-DSA-65", ml_dsa65], ["ML-DSA-87", ml_dsa87]]) {
        const kp = impl.keygen();
        const enc = encryptPrivateKey(kp.secretKey, { userId: "u1", keyId: "k1", algorithm: algName });
        assert(!JSON.stringify(enc).includes(Buffer.from(kp.secretKey).toString("base64")), "Private key must never appear in plaintext");
        const dec = decryptPrivateKey(enc, { userId: "u1", keyId: "k1", algorithm: algName });
        assert(Buffer.from(dec).equals(Buffer.from(kp.secretKey)), "Decrypted private key matches");

        const sanitized = sanitizeKeyRecord({ keyId: "k1", purpose: "ML-DSA", algorithm: algName, standard: "FIPS 204", status: "ACTIVE", publicKeyB64: "pk", publicKeyFingerprint: "fp", encryptedPrivateKey: enc });
        assert.strictEqual(sanitized.encryptedPrivateKey, undefined, "Sanitized key never exposes encryptedPrivateKey");

        const payload = { b: 2, a: 1 };
        const canonical = canonicalSerialize(payload);
        assert.strictEqual(canonical, '{"a":1,"b":2}');
        const sig = impl.sign(new Uint8Array(Buffer.from(canonical, "utf8")), dec);
        const ok = verifyDetachedPayload({
            payload: { a: 1, b: 2 },
            signatureB64: Buffer.from(sig).toString("base64"),
            publicKeyB64: Buffer.from(kp.publicKey).toString("base64"),
            algorithm: algName,
        });
        assert.strictEqual(ok.valid, true, `${algName} valid signature accepted`);

        const tampered = verifyDetachedPayload({
            payload: { a: 1, b: 999 },
            signatureB64: Buffer.from(sig).toString("base64"),
            publicKeyB64: Buffer.from(kp.publicKey).toString("base64"),
            algorithm: algName,
        });
        assert.strictEqual(tampered.valid, false, `${algName} tampered payload rejected`);
    }
    const tDsa1 = performance.now();

    // Phase 7: ML-KEM (FIPS 203) + AES-256-GCM AEAD
    const tKem0 = performance.now();
    for (const [algName, impl] of [["ML-KEM-512", ml_kem512], ["ML-KEM-768", ml_kem768], ["ML-KEM-1024", ml_kem1024]]) {
        const kp = impl.keygen();
        const enc = impl.encapsulate(kp.publicKey);
        const dec = impl.decapsulate(enc.cipherText, kp.secretKey);
        assert(Buffer.from(enc.sharedSecret).equals(Buffer.from(dec)), `${algName} shared secret matches`);

        // Hybrid AEAD test + tampered ciphertext rejection
        const dek = crypto.randomBytes(32);
        const iv = crypto.randomBytes(12);
        const aad = Buffer.from(`inv:${algName}`, "utf8");
        const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv);
        cipher.setAAD(aad);
        const ct = Buffer.concat([cipher.update(Buffer.from('{"secret":"evidence"}')), cipher.final()]);
        const tag = cipher.getAuthTag();

        // Tamper ciphertext byte
        const badCt = Buffer.from(ct);
        badCt[0] ^= 0xff;
        assert.throws(() => {
            const decipher = crypto.createDecipheriv("aes-256-gcm", dek, iv);
            decipher.setAAD(aad);
            decipher.setAuthTag(tag);
            Buffer.concat([decipher.update(badCt), decipher.final()]);
        }, "Tampered AEAD ciphertext must fail authentication");
    }
    const tKem1 = performance.now();

    // Phase 8: Reporting & PDF & AI deterministic fallback
    const report = await buildQuantumSecurityReport(invClassical, null);
    assert(report.executiveSummary && report.quantumVulnerabilityFindings && report.pqcReadiness && report.quantumRiskAssessment);
    const pdfBuf = await buildQuantumSecurityPdfBuffer(report);
    assert(pdfBuf.subarray(0, 5).toString("utf8") === "%PDF-", "Quantum PDF starts with %PDF-");

    const aiRes = await explainQuantumSecurityWithAi({
        target: "classical.example",
        inventoryStatus: "PARTIAL",
        readiness: readyClassical,
        risk: riskClassical,
        vulnerabilities: vulnClassical,
    });
    assert(aiRes.explanation && aiRes.explanation.length > 20, "AI explanation or deterministic fallback returned");

    console.log(
        `Perf (ms) -> vuln: ${(t1 - t0).toFixed(2)}ms, risk: ${(tRisk1 - tRisk0).toFixed(2)}ms, ` +
        `mldsa-all3: ${(tDsa1 - tDsa0).toFixed(2)}ms, mlkem-all3: ${(tKem1 - tKem0).toFixed(2)}ms`
    );
    console.log("ALL PHASES 3-8 QUANTUM SECURITY TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("Phases 3-8 Quantum Security tests failed:", err);
    process.exit(1);
});
