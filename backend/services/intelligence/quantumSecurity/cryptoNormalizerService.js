const { stableId, redactSensitiveText } = require("../../investigation/correlation/entityNormalizer");
const { parseIsoOrNull } = require("../provenanceService");
const { lookupAlgorithm } = require("./cryptoAlgorithmRegistry");

const TRUST_CLASSIFICATIONS = {
    OBSERVED_FACT: "OBSERVED_FACT",
    DETERMINISTIC_INFERENCE: "DETERMINISTIC_INFERENCE",
    AI_HYPOTHESIS: "AI_HYPOTHESIS",
    UNKNOWN: "UNKNOWN",
};

function normalizeTlsVersion(raw) {
    if (!raw || typeof raw !== "string") return null;
    const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
    if (/^TLSV?1\.3$/.test(cleaned)) return "TLSv1.3";
    if (/^TLSV?1\.2$/.test(cleaned)) return "TLSv1.2";
    if (/^TLSV?1\.1$/.test(cleaned)) return "TLSv1.1";
    if (/^TLSV?1(\.0)?$/.test(cleaned)) return "TLSv1.0";
    return raw.trim().slice(0, 40);
}

/**
 * Deterministically decompose a standard TLS cipher suite name into its
 * constituent cryptographic primitives without fabricating missing fields.
 */
function parseCipherSuiteComponents(rawCipher) {
    if (!rawCipher || typeof rawCipher !== "string") return [];
    const cipher = rawCipher.trim().toUpperCase();
    if (!cipher) return [];

    const components = [];
    // Symmetric AEAD / Block Cipher
    if (cipher.includes("AES_256_GCM") || cipher.includes("AES256-GCM")) {
        components.push({ role: "Symmetric", alg: "AES-256-GCM", keySize: 256, mode: "GCM" });
    } else if (cipher.includes("AES_128_GCM") || cipher.includes("AES128-GCM")) {
        components.push({ role: "Symmetric", alg: "AES-128-GCM", keySize: 128, mode: "GCM" });
    } else if (cipher.includes("AES256")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 256, mode: null });
    } else if (cipher.includes("AES128")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 128, mode: null });
    } else if (cipher.includes("CHACHA20_POLY1305") || cipher.includes("CHACHA20-POLY1305")) {
        components.push({ role: "Symmetric", alg: "ChaCha20-Poly1305", keySize: 256, mode: "AEAD" });
    }

    // Hash / PRF
    if (cipher.endsWith("SHA384") || cipher.includes("_SHA384")) {
        components.push({ role: "Hash", alg: "SHA-384", keySize: 384 });
    } else if (cipher.endsWith("SHA256") || cipher.includes("_SHA256")) {
        components.push({ role: "Hash", alg: "SHA-256", keySize: 256 });
    }

    // TLS 1.2 Key Exchange & Auth tokens
    if (cipher.startsWith("ECDHE-")) {
        components.push({ role: "KeyExchange", alg: "ECDHE", keySize: null });
    }
    if (cipher.includes("-RSA-")) {
        components.push({ role: "Authentication", alg: "RSA", keySize: null });
    } else if (cipher.includes("-ECDSA-")) {
        components.push({ role: "Authentication", alg: "ECDSA", keySize: null });
    }

    return components;
}

function normalizeSingleObservation({
    rawValue,
    role = "Unknown",
    keySize = null,
    namedCurve = null,
    tlsVersion = null,
    cipherSuite = null,
    source = "SSL Certificate Analysis",
    observedAt = null,
    target = null,
    trustClassification = TRUST_CLASSIFICATIONS.OBSERVED_FACT,
    evidenceRef = null,
}) {
    const cleanRaw = rawValue ? redactSensitiveText(String(rawValue)).trim() : null;
    const matched = cleanRaw ? lookupAlgorithm(cleanRaw) : null;
    const parsedTs = parseIsoOrNull(observedAt);

    // Fallback check for X.509 signatureAlgorithm strings like "sha256WithRSAEncryption"
    let resolvedAlg = matched;
    if (!resolvedAlg && cleanRaw) {
        const lower = cleanRaw.toLowerCase();
        if (lower.includes("rsa")) resolvedAlg = lookupAlgorithm("RSA");
        else if (lower.includes("ecdsa")) resolvedAlg = lookupAlgorithm("ECDSA");
        else if (lower.includes("ed25519") || lower.includes("ed448")) resolvedAlg = lookupAlgorithm("EdDSA");
    }

    const numericKeySize = Number.isFinite(Number(keySize)) && Number(keySize) > 0 ? Number(keySize) : null;
    const curveStr = typeof keySize === "string" && !numericKeySize ? keySize.trim() : (namedCurve || null);

    const obsKey = `${target || "none"}:${role}:${resolvedAlg?.id || cleanRaw || "unknown"}:${numericKeySize || curveStr || ""}`;
    return {
        observationId: stableId("cobs", obsKey),
        algorithmId: resolvedAlg ? resolvedAlg.id : "ALG_UNKNOWN",
        algorithmName: resolvedAlg ? resolvedAlg.name : (cleanRaw || "Unknown"),
        algorithmFamily: resolvedAlg ? resolvedAlg.family : "Unknown",
        classification: resolvedAlg ? resolvedAlg.classification : "Unknown",
        pqcStandard: resolvedAlg ? resolvedAlg.pqcStandard : null,
        role,
        originalObservedValue: cleanRaw,
        keySize: numericKeySize,
        namedCurve: curveStr,
        tlsVersion: normalizeTlsVersion(tlsVersion),
        cipherSuite: cipherSuite ? redactSensitiveText(String(cipherSuite)).trim() : null,
        source,
        observedAt: parsedTs,
        target: target ? redactSensitiveText(String(target)).trim() : null,
        trustClassification: cleanRaw ? trustClassification : TRUST_CLASSIFICATIONS.UNKNOWN,
        evidenceRef: evidenceRef ? redactSensitiveText(String(evidenceRef)).slice(0, 200) : null,
        isKnownAlgorithm: Boolean(resolvedAlg),
    };
}

module.exports = {
    TRUST_CLASSIFICATIONS,
    normalizeTlsVersion,
    parseCipherSuiteComponents,
    normalizeSingleObservation,
};
