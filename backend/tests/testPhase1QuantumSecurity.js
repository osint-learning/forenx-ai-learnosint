const assert = require("assert");
const mongoose = require("mongoose");
const {
    CRYPTO_ALGORITHMS,
    lookupAlgorithm,
    listRegisteredAlgorithms,
} = require("../services/intelligence/quantumSecurity/cryptoAlgorithmRegistry");
const {
    TRUST_CLASSIFICATIONS,
    normalizeTlsVersion,
    parseCipherSuiteComponents,
    normalizeSingleObservation,
} = require("../services/intelligence/quantumSecurity/cryptoNormalizerService");
const {
    computeCryptoConfidence,
    buildCryptoEvidenceRecords,
} = require("../services/intelligence/quantumSecurity/cryptoEvidenceService");
const { buildCryptoInventory } = require("../services/intelligence/quantumSecurity/cryptoInventoryService");
const {
    getCryptographicInventory,
    getAlgorithmRegistryCatalog,
} = require("../services/intelligence/quantumSecurity/quantumSecurityService");
const {
    getCryptoInventoryEndpoint,
    getCryptoAlgorithmsEndpoint,
} = require("../controllers/intelligenceFoundationController");

async function runTests() {
    console.log("Running Phase 1 Quantum Security Foundation tests...");

    // 1. Algorithm Registry
    const requiredNames = ["RSA", "ECC", "ECDSA", "ECDH", "EdDSA", "AES", "ChaCha20", "SHA-256", "SHA-384", "SHA-512", "SHA-3", "ML-KEM", "ML-DSA", "SLH-DSA"];
    for (const name of requiredNames) {
        const alg = lookupAlgorithm(name);
        assert(alg && alg.name === name, `Registry includes ${name}`);
    }
    assert.strictEqual(lookupAlgorithm("ML-KEM")?.pqcStandard, "FIPS 203");
    assert.strictEqual(lookupAlgorithm("ML-DSA")?.pqcStandard, "FIPS 204");
    assert.strictEqual(lookupAlgorithm("SLH-DSA")?.pqcStandard, "FIPS 205");
    assert.strictEqual(lookupAlgorithm("2.16.840.1.101.3.4.4.2")?.id, "ALG_ML_KEM", "OID lookup works");
    assert.strictEqual(lookupAlgorithm("x25519mlkem768")?.id, "ALG_ML_KEM", "Known PQC hybrid alias works");
    // Must NOT classify arbitrary substring as PQC
    assert.strictEqual(lookupAlgorithm("custom-ml-kem-fake"), null, "Does not match arbitrary PQC substring");
    assert.strictEqual(listRegisteredAlgorithms({ classification: "Post-Quantum" }).length, 3);

    // 2. Normalization
    assert.strictEqual(normalizeTlsVersion("tlsv1.3"), "TLSv1.3");
    assert.strictEqual(normalizeTlsVersion("TLS 1.2"), "TLSv1.2");
    const tls13Comps = parseCipherSuiteComponents("TLS_AES_256_GCM_SHA384");
    assert(tls13Comps.some((c) => c.alg === "AES-256-GCM" && c.keySize === 256), "TLS 1.3 AES-256-GCM parsed");
    assert(tls13Comps.some((c) => c.alg === "SHA-384" && c.keySize === 384), "TLS 1.3 SHA-384 parsed");
    const unknownObs = normalizeSingleObservation({ rawValue: "ProprietaryCipherX", role: "Symmetric", target: "example.com" });
    assert.strictEqual(unknownObs.isKnownAlgorithm, false, "Unknown algorithm preserved safely");
    assert.strictEqual(unknownObs.originalObservedValue, "ProprietaryCipherX");

    const malformedObs = normalizeSingleObservation({ rawValue: null, role: "Symmetric" });
    assert.strictEqual(malformedObs.trustClassification, TRUST_CLASSIFICATIONS.UNKNOWN);

    // 3. Evidence, Provenance & Confidence
    const inv = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "quantum-test.example",
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
        reconData: {
            scanMeta: { target: "quantum-test.example", scannedAt: "2026-12-10T10:00:00.000Z" },
            ssl: {
                issuer: "Let's Encrypt",
                subject: "quantum-test.example",
                validFrom: "2026-11-01T00:00:00.000Z",
                validTo: "2027-02-01T00:00:00.000Z",
                fingerprint256: "AA:BB:CC:11:22:33",
                serialNumber: "123456",
                signatureAlgorithm: "ecdsa-with-SHA256",
                publicKeyAlgorithm: "ec",
                keySize: "prime256v1",
                protocol: "TLSv1.3",
                cipher: "TLS_AES_256_GCM_SHA384",
                chain: [{ role: "Leaf" }, { role: "Intermediate" }],
            },
        },
    };

    const dupTest = buildCryptoEvidenceRecords(inv, [unknownObs, unknownObs]);
    assert.strictEqual(dupTest.duplicateCount, 1, "Duplicate observation excluded");
    assert.strictEqual(computeCryptoConfidence({ trustClassification: TRUST_CLASSIFICATIONS.UNKNOWN }).score, null, "Unavailable confidence returns null");
    assert.strictEqual(computeCryptoConfidence({ trustClassification: TRUST_CLASSIFICATIONS.AI_HYPOTHESIS, originalObservedValue: "RSA" }).score, null, "AI hypothesis cannot establish confidence");

    // 4. Inventory & Determinism
    const inv1 = getCryptographicInventory(inv);
    const inv2 = getCryptographicInventory(inv);
    assert.strictEqual(inv1.inventoryStatus, "PARTIAL", "TLS-only inventory is PARTIAL, never complete SUCCESS");
    assert(inv1.observations.length >= 4, "Observations extracted from SSL/TLS");
    assert(inv1.observations.some((o) => o.trustClassification === TRUST_CLASSIFICATIONS.OBSERVED_FACT), "Direct observed facts present");
    assert(inv1.observations.some((o) => o.trustClassification === TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE), "Deterministic inferences present");
    assert(inv1.unknownParameters.some((u) => /Internal|Data-at-Rest/i.test(u.scope)), "Remote blindness UNKNOWN parameters explicit");
    assert.deepStrictEqual(
        inv1.observations.map((o) => o.observationId),
        inv2.observations.map((o) => o.observationId),
        "Deterministic observation IDs"
    );

    const missingInv = getCryptographicInventory({ _id: inv._id, target: "no-ssl.example", reconData: {} });
    assert.strictEqual(missingInv.inventoryStatus, "NOT_AVAILABLE");

    // 5. Security & Secret Redaction
    const secretObs = normalizeSingleObservation({ rawValue: "rsa token=supersecret123", target: "example.com" });
    assert(!secretObs.originalObservedValue.includes("supersecret123"), "Secrets redacted from observed values");
    assert(typeof getCryptoInventoryEndpoint === "function" && typeof getCryptoAlgorithmsEndpoint === "function", "Controller endpoints exported");
    assert.strictEqual(getAlgorithmRegistryCatalog().totalCount, CRYPTO_ALGORITHMS.length);

    console.log("ALL PHASE 1 QUANTUM SECURITY FOUNDATION TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
