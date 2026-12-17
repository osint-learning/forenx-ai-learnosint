const {
    TRUST_CLASSIFICATIONS,
    extractSignatureHashAlgorithm,
    normalizeSingleObservation,
} = require("../cryptoNormalizerService");

const MAX_CHAIN_CERTS = 10;

/**
 * Detect cryptographic algorithms from persisted X.509 leaf and chain
 * certificate metadata without conflating certificate signatures with TLS key exchange.
 */
function detectCertificateAlgorithms(ssl = null, context = {}) {
    const target = context.target || null;
    const observedAt = context.observedAt || null;
    const tlsVersion = context.tlsVersion || null;
    const cipherSuite = context.cipherSuite || null;

    if (!ssl || typeof ssl !== "object") {
        return {
            observations: [],
            unknownParameters: [],
            chainCertificatesInspected: 0,
        };
    }

    const observations = [];
    const unknownParameters = [];
    const leafRef = ssl.fingerprint256 ? `cert:${ssl.fingerprint256}` : `ssl:${target || "target"}`;

    // 1. Leaf Certificate Public Key Algorithm
    if (ssl.publicKeyAlgorithm) {
        observations.push(
            normalizeSingleObservation({
                rawValue: ssl.publicKeyAlgorithm,
                role: "Certificate Public Key",
                keySize: ssl.keySize,
                tlsVersion,
                cipherSuite,
                source: "X.509 Leaf Certificate",
                observedAt,
                target,
                trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                evidenceRef: leafRef,
            })
        );
    }

    // 2. Leaf Certificate Signature Algorithm + Deterministic Hash Extraction
    if (ssl.signatureAlgorithm) {
        observations.push(
            normalizeSingleObservation({
                rawValue: ssl.signatureAlgorithm,
                role: "Certificate Signature",
                keySize: ssl.keySize,
                tlsVersion,
                cipherSuite,
                source: "X.509 Leaf Certificate",
                observedAt,
                target,
                trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                evidenceRef: leafRef,
            })
        );

        const sigHash = extractSignatureHashAlgorithm(ssl.signatureAlgorithm);
        if (sigHash) {
            observations.push(
                normalizeSingleObservation({
                    rawValue: sigHash.alg,
                    role: "Certificate Signature Hash",
                    keySize: sigHash.keySize,
                    tlsVersion,
                    cipherSuite,
                    source: "X.509 Leaf Certificate",
                    observedAt,
                    target,
                    trustClassification: TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE,
                    evidenceRef: leafRef,
                })
            );
        }
    }

    // 3. Intermediate / Root Certificate Chain Metadata (when present)
    let chainCertificatesInspected = 0;
    const chain = Array.isArray(ssl.chain) ? ssl.chain.slice(0, MAX_CHAIN_CERTS) : [];
    for (let idx = 0; idx < chain.length; idx++) {
        const entry = chain[idx];
        if (!entry || typeof entry !== "object") continue;
        // Skip Leaf entry when it duplicates the top-level leaf cert already processed
        if (idx === 0 && entry.role === "Leaf" && (!entry.fingerprint256 || entry.fingerprint256 === ssl.fingerprint256)) {
            continue;
        }
        if (!entry.publicKeyAlgorithm && !entry.signatureAlgorithm) continue;

        chainCertificatesInspected++;
        const chainRoleLabel = entry.role || `Chain[${idx}]`;
        const chainRef = entry.fingerprint256 ? `cert:${entry.fingerprint256}` : `${leafRef}:chain:${idx}`;

        if (entry.publicKeyAlgorithm) {
            observations.push(
                normalizeSingleObservation({
                    rawValue: entry.publicKeyAlgorithm,
                    role: `Chain ${chainRoleLabel} Public Key`,
                    keySize: entry.keySize || null,
                    tlsVersion,
                    cipherSuite,
                    source: "X.509 Certificate Chain",
                    observedAt,
                    target,
                    trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                    evidenceRef: chainRef,
                })
            );
        }

        if (entry.signatureAlgorithm) {
            observations.push(
                normalizeSingleObservation({
                    rawValue: entry.signatureAlgorithm,
                    role: `Chain ${chainRoleLabel} Signature`,
                    keySize: entry.keySize || null,
                    tlsVersion,
                    cipherSuite,
                    source: "X.509 Certificate Chain",
                    observedAt,
                    target,
                    trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                    evidenceRef: chainRef,
                })
            );
        }
    }

    if (!ssl.keySize && (ssl.publicKeyAlgorithm || ssl.signatureAlgorithm)) {
        unknownParameters.push({
            scope: "Public-Key Size / Curve",
            classification: TRUST_CLASSIFICATIONS.UNKNOWN,
            reason: "Key size or named curve was not captured in persisted TLS metadata.",
        });
    }

    return {
        observations,
        unknownParameters,
        chainCertificatesInspected,
    };
}

module.exports = {
    detectCertificateAlgorithms,
};
