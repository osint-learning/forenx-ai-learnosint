const assert = require("assert");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const {
    lookupAlgorithm,
    listRegisteredAlgorithms,
} = require("../services/intelligence/quantumSecurity/cryptoAlgorithmRegistry");
const {
    TRUST_CLASSIFICATIONS,
    parseCipherSuiteComponents,
    extractSignatureHashAlgorithm,
    normalizeSingleObservation,
} = require("../services/intelligence/quantumSecurity/cryptoNormalizerService");
const {
    detectTlsAlgorithms,
} = require("../services/intelligence/quantumSecurity/detectors/tlsAlgorithmDetector");
const {
    detectCertificateAlgorithms,
} = require("../services/intelligence/quantumSecurity/detectors/certificateAlgorithmDetector");
const {
    buildCryptoEvidenceRecords,
} = require("../services/intelligence/quantumSecurity/cryptoEvidenceService");
const {
    getCryptographicInventory,
    detectInvestigationCryptographicAlgorithms,
} = require("../services/intelligence/quantumSecurity/quantumSecurityService");
const {
    getCryptoInventoryEndpoint,
    detectCryptoAlgorithmsEndpoint,
    getCryptoAlgorithmsEndpoint,
} = require("../controllers/intelligenceFoundationController");

function createMockRes() {
    return {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
}

async function runTests() {
    console.log("Running Phase 2 Cryptographic Algorithm Detection tests...");

    // 1. Registry extensions (legacy + X25519/X448 + X.509 OIDs) without breaking PQC count
    assert.strictEqual(listRegisteredAlgorithms({ classification: "Post-Quantum" }).length, 3);
    assert.strictEqual(lookupAlgorithm("3DES")?.id, "ALG_3DES");
    assert.strictEqual(lookupAlgorithm("RC4")?.id, "ALG_RC4");
    assert.strictEqual(lookupAlgorithm("SHA-1")?.id, "ALG_SHA1");
    assert.strictEqual(lookupAlgorithm("MD5")?.id, "ALG_MD5");
    assert.strictEqual(lookupAlgorithm("DSA")?.id, "ALG_DSA");
    assert.strictEqual(lookupAlgorithm("X25519")?.id, "ALG_X25519");
    assert.strictEqual(lookupAlgorithm("X448")?.id, "ALG_X448");
    assert.strictEqual(lookupAlgorithm("1.2.840.113549.1.1.11")?.id, "ALG_RSA");
    assert.strictEqual(lookupAlgorithm("1.2.840.10045.4.3.2")?.id, "ALG_ECDSA");
    assert.strictEqual(lookupAlgorithm("1.3.6.1.4.1.99999.42"), null, "Unsupported OID returns null");

    // 2. TLS 1.2 cipher detection
    const tls12 = detectTlsAlgorithms(
        { protocol: "TLSv1.2", cipher: "ECDHE-RSA-AES128-GCM-SHA256" },
        { target: "tls12.example", observedAt: "2026-12-10T10:00:00.000Z" }
    );
    assert.strictEqual(tls12.tlsVersion, "TLSv1.2");
    assert(tls12.observations.some((o) => o.role === "TLS Key Exchange" && o.algorithmId === "ALG_ECDH" && o.trustClassification === TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE));
    assert(tls12.observations.some((o) => o.role === "TLS Authentication" && o.algorithmId === "ALG_RSA"));
    assert(tls12.observations.some((o) => o.role === "TLS Symmetric" && o.algorithmId === "ALG_AES" && o.keySize === 128));
    assert(tls12.observations.some((o) => o.role === "TLS Hash" && o.algorithmId === "ALG_SHA256"));

    // 3. TLS 1.3 cipher detection & missing ephemeral key info
    const tls13NoEph = detectTlsAlgorithms(
        { protocol: "TLSv1.3", cipher: "TLS_AES_256_GCM_SHA384" },
        { target: "tls13.example", observedAt: "2026-12-10T10:00:00.000Z" }
    );
    assert.strictEqual(tls13NoEph.tlsVersion, "TLSv1.3");
    assert.strictEqual(tls13NoEph.ephemeralKexObserved, false);
    assert(!tls13NoEph.observations.some((o) => o.role === "TLS Key Exchange"), "TLS 1.3 cipher does not fabricate KEX");
    assert(tls13NoEph.unknownParameters.some((u) => /Ephemeral Key Exchange Group/i.test(u.scope)));

    // 4. Key exchange detection via ephemeralKeyInfo
    const tls13WithEph = detectTlsAlgorithms(
        {
            protocol: "TLSv1.3",
            cipher: "TLS_CHACHA20_POLY1305_SHA256",
            ephemeralKeyInfo: { type: "ECDH", name: "X25519", size: 253 },
        },
        { target: "tls13-eph.example", observedAt: "2026-12-10T10:00:00.000Z" }
    );
    assert.strictEqual(tls13WithEph.ephemeralKexObserved, true);
    assert(tls13WithEph.observations.some((o) => o.role === "TLS Key Exchange" && o.algorithmId === "ALG_X25519" && o.trustClassification === TRUST_CLASSIFICATIONS.OBSERVED_FACT));
    assert(tls13WithEph.observations.some((o) => o.role === "TLS Symmetric" && o.algorithmId === "ALG_CHACHA20"));

    // 5. Legacy cipher detection (3DES / RC4 / SHA-1 / MD5)
    const legacyComps1 = parseCipherSuiteComponents("DES-CBC3-SHA");
    assert(legacyComps1.some((c) => c.alg === "3DES") && legacyComps1.some((c) => c.alg === "SHA-1"));
    const legacyComps2 = parseCipherSuiteComponents("RC4-MD5");
    assert(legacyComps2.some((c) => c.alg === "RC4") && legacyComps2.some((c) => c.alg === "MD5"));

    // 6. RSA, ECDSA, EdDSA certificate detection + no KEX conflation + chain certificates
    const rsaCert = detectCertificateAlgorithms(
        {
            publicKeyAlgorithm: "rsa",
            keySize: 2048,
            signatureAlgorithm: "sha256WithRSAEncryption",
            fingerprint256: "AA:11",
            chain: [
                { role: "Leaf", fingerprint256: "AA:11", publicKeyAlgorithm: "rsa", signatureAlgorithm: "sha256WithRSAEncryption", keySize: 2048 },
                { role: "Intermediate", fingerprint256: "BB:22", publicKeyAlgorithm: "ec", signatureAlgorithm: "ecdsa-with-SHA384", keySize: "secp384r1" },
            ],
        },
        { target: "rsa.example", observedAt: "2026-12-10T10:00:00.000Z", tlsVersion: "TLSv1.3" }
    );
    assert(rsaCert.observations.some((o) => o.role === "Certificate Public Key" && o.algorithmId === "ALG_RSA" && o.keySize === 2048));
    assert(rsaCert.observations.some((o) => o.role === "Certificate Signature" && o.algorithmId === "ALG_RSA"));
    assert(rsaCert.observations.some((o) => o.role === "Certificate Signature Hash" && o.algorithmId === "ALG_SHA256" && o.trustClassification === TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE));
    assert.strictEqual(rsaCert.chainCertificatesInspected, 1);
    assert(rsaCert.observations.some((o) => o.role === "Chain Intermediate Public Key" && o.algorithmId === "ALG_ECC" && o.keySize === 384));

    const ecdsaCert = detectCertificateAlgorithms({
        publicKeyAlgorithm: "ec",
        keySize: "prime256v1",
        signatureAlgorithm: "ecdsa-with-SHA256",
    });
    assert(ecdsaCert.observations.some((o) => o.role === "Certificate Public Key" && o.keySize === 256));

    const eddsaCert = detectCertificateAlgorithms({
        publicKeyAlgorithm: "ed25519",
        signatureAlgorithm: "Ed25519",
    });
    assert(eddsaCert.observations.some((o) => o.role === "Certificate Public Key" && o.algorithmId === "ALG_EDDSA" && o.keySize === 256));

    // 7. Missing certificate metadata & unknown algorithm / unsupported OID preservation
    const missingCertMeta = detectCertificateAlgorithms({ publicKeyAlgorithm: "1.3.6.1.4.1.99999.42" });
    assert(missingCertMeta.observations.some((o) => o.algorithmId === "ALG_UNKNOWN" && o.isKnownAlgorithm === false && o.originalObservedValue === "1.3.6.1.4.1.99999.42"));
    assert(missingCertMeta.unknownParameters.some((u) => /Public-Key Size/i.test(u.scope)));

    const unknownObs = normalizeSingleObservation({ rawValue: "CustomQuantumCipher99", role: "TLS Symmetric", target: "u.example" });
    assert.strictEqual(unknownObs.algorithmId, "ALG_UNKNOWN");
    assert.strictEqual(unknownObs.isKnownAlgorithm, false);

    // 8. Duplicate evidence handling & source-aware distinction
    const dupRes = buildCryptoEvidenceRecords({ _id: new mongoose.Types.ObjectId() }, [unknownObs, unknownObs]);
    assert.strictEqual(dupRes.duplicateCount, 1);
    const sameAlgDifferentSource = [
        normalizeSingleObservation({ rawValue: "RSA", role: "Certificate Public Key", source: "X.509 Leaf Certificate", evidenceRef: "cert:AA", target: "s.example" }),
        normalizeSingleObservation({ rawValue: "RSA", role: "Certificate Public Key", source: "X.509 Certificate Chain", evidenceRef: "cert:BB", target: "s.example" }),
    ];
    const diffRes = buildCryptoEvidenceRecords({ _id: new mongoose.Types.ObjectId() }, sameAlgDifferentSource);
    assert.strictEqual(diffRes.duplicateCount, 0, "Different sources/evidenceRefs are not merged");

    // 9. Partial SSL vs Missing SSL + categorized detections
    const ownerId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const invPartial = {
        _id: new mongoose.Types.ObjectId(),
        user: ownerId,
        target: "partial.example",
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
        reconData: {
            scanMeta: { target: "partial.example", scannedAt: "2026-12-10T10:00:00.000Z" },
            ssl: {
                protocol: "TLSv1.2",
                cipher: "ECDHE-RSA-AES128-GCM-SHA256",
                publicKeyAlgorithm: "rsa",
                keySize: 2048,
                signatureAlgorithm: "sha256WithRSAEncryption",
                fingerprint256: "CC:DD:EE",
                chain: [{ role: "Leaf" }, { role: "Intermediate" }], // Legacy chain without crypto fields
            },
        },
    };
    const detected = detectInvestigationCryptographicAlgorithms(invPartial);
    assert.strictEqual(detected.inventoryStatus, "PARTIAL");
    assert(detected.categorizedDetections.keyExchange.length >= 1);
    assert(detected.categorizedDetections.certificatePublicKey.length === 1);
    assert(detected.categorizedDetections.certificateSignature.length === 1);

    const noSsl = getCryptographicInventory({ _id: new mongoose.Types.ObjectId(), user: ownerId, reconData: {} });
    assert.strictEqual(noSsl.inventoryStatus, "NOT_AVAILABLE");
    assert.strictEqual(noSsl.observations.length, 0);
    assert.strictEqual(extractSignatureHashAlgorithm("sha256WithRSAEncryption")?.alg, "SHA-256");

    // 10. API authentication, ownership, and Phase 1 backward compatibility
    const originalFindById = Investigation.findById;
    try {
        Investigation.findById = async (id) => (String(id) === String(invPartial._id) ? invPartial : null);

        // Invalid ObjectId -> 400
        const badRes = createMockRes();
        await detectCryptoAlgorithmsEndpoint({ params: { id: "bad-id" }, user: { _id: ownerId } }, badRes);
        assert.strictEqual(badRes.statusCode, 400);

        // Cross-user -> 403
        const crossRes = createMockRes();
        await detectCryptoAlgorithmsEndpoint({ params: { id: String(invPartial._id) }, user: { _id: otherId } }, crossRes);
        assert.strictEqual(crossRes.statusCode, 403);

        // Owner POST /detect -> 200
        const okDetectRes = createMockRes();
        await detectCryptoAlgorithmsEndpoint({ params: { id: String(invPartial._id) }, user: { _id: ownerId } }, okDetectRes);
        assert.strictEqual(okDetectRes.statusCode, 200);
        assert(okDetectRes.body?.success === true && okDetectRes.body?.data?.categorizedDetections);

        // Backward-compatible Phase 1 GET /inventory and GET /algorithms
        const okInvRes = createMockRes();
        await getCryptoInventoryEndpoint({ params: { id: String(invPartial._id) }, user: { _id: ownerId } }, okInvRes);
        assert.strictEqual(okInvRes.statusCode, 200);
        assert(okInvRes.body?.data?.detectionSummary);

        const okAlgRes = createMockRes();
        await getCryptoAlgorithmsEndpoint({ params: { id: String(invPartial._id) }, user: { _id: ownerId }, query: {} }, okAlgRes);
        assert.strictEqual(okAlgRes.statusCode, 200);
        assert(okAlgRes.body?.data?.algorithms?.length >= 20);
    } finally {
        Investigation.findById = originalFindById;
    }

    console.log("ALL PHASE 2 CRYPTOGRAPHIC ALGORITHM DETECTION TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("Phase 2 Crypto Detection tests failed:", err);
    process.exit(1);
});
