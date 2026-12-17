const {
    TRUST_CLASSIFICATIONS,
    normalizeTlsVersion,
    parseCipherSuiteComponents,
    normalizeSingleObservation,
} = require("../cryptoNormalizerService");

/**
 * Detect cryptographic algorithms from persisted TLS handshake metadata
 * (negotiated protocol, cipher suite, and optional ephemeral key info).
 * Never conflates TLS key exchange with certificate signature algorithms.
 */
function detectTlsAlgorithms(ssl = null, context = {}) {
    const target = context.target || null;
    const observedAt = context.observedAt || null;

    if (!ssl || typeof ssl !== "object") {
        return {
            tlsVersion: null,
            cipherSuite: null,
            ephemeralKexObserved: false,
            observations: [],
            unknownParameters: [],
        };
    }

    const tlsVersion = normalizeTlsVersion(ssl.protocol);
    const cipherSuite = typeof ssl.cipher === "string" && ssl.cipher.trim() ? ssl.cipher.trim() : null;
    const observations = [];
    const unknownParameters = [];

    if (cipherSuite) {
        const cipherRef = `tls:${cipherSuite}`;
        const components = parseCipherSuiteComponents(cipherSuite);

        if (components.length === 0) {
            // Preserve unrecognized cipher suite verbatim instead of dropping or guessing
            observations.push(
                normalizeSingleObservation({
                    rawValue: cipherSuite,
                    role: "TLS Cipher Suite",
                    tlsVersion,
                    cipherSuite,
                    source: "SSL/TLS Handshake",
                    observedAt,
                    target,
                    trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                    evidenceRef: cipherRef,
                })
            );
        } else {
            for (const comp of components) {
                const roleLabel = comp.role === "KeyExchange" ? "TLS Key Exchange" : `TLS ${comp.role}`;
                observations.push(
                    normalizeSingleObservation({
                        rawValue: comp.alg,
                        role: roleLabel,
                        keySize: comp.keySize,
                        tlsVersion,
                        cipherSuite,
                        source: "SSL/TLS Handshake",
                        observedAt,
                        target,
                        trustClassification: TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE,
                        evidenceRef: cipherRef,
                    })
                );
            }
        }
    }

    // Ephemeral key exchange info (only when actually captured by Recon Engine)
    const eph = ssl.ephemeralKeyInfo && typeof ssl.ephemeralKeyInfo === "object" ? ssl.ephemeralKeyInfo : null;
    let ephemeralKexObserved = false;
    if (eph && (eph.name || eph.type)) {
        const rawEph = eph.name || eph.type;
        const normalizedType = String(eph.type || "").toUpperCase();
        const lookupCandidate =
            /X25519|X448|MLKEM/i.test(String(rawEph))
                ? String(rawEph)
                : normalizedType === "ECDH"
                  ? "ECDH"
                  : normalizedType === "DH"
                    ? "DH"
                    : String(rawEph);

        observations.push(
            normalizeSingleObservation({
                rawValue: lookupCandidate,
                role: "TLS Key Exchange",
                keySize: Number.isFinite(Number(eph.size)) ? Number(eph.size) : null,
                namedCurve: eph.name || null,
                tlsVersion,
                cipherSuite,
                source: "SSL/TLS Handshake",
                observedAt,
                target,
                trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                evidenceRef: "tls:ephemeral-kex",
            })
        );
        ephemeralKexObserved = true;
    }

    if (tlsVersion === "TLSv1.3" && !ephemeralKexObserved) {
        unknownParameters.push({
            scope: "TLS 1.3 Ephemeral Key Exchange Group",
            classification: TRUST_CLASSIFICATIONS.UNKNOWN,
            reason: "TLS 1.3 cipher suite names omit key exchange group (e.g. X25519 vs X25519MLKEM768) when ephemeral key info is not recorded.",
        });
    }

    return {
        tlsVersion,
        cipherSuite,
        ephemeralKexObserved,
        observations,
        unknownParameters,
    };
}

module.exports = {
    detectTlsAlgorithms,
};
