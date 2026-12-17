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
    // Symmetric AEAD / Block / Stream Cipher
    if (cipher.includes("AES_256_GCM") || cipher.includes("AES256-GCM")) {
        components.push({ role: "Symmetric", alg: "AES-256-GCM", keySize: 256, mode: "GCM" });
    } else if (cipher.includes("AES_128_GCM") || cipher.includes("AES128-GCM")) {
        components.push({ role: "Symmetric", alg: "AES-128-GCM", keySize: 128, mode: "GCM" });
    } else if (cipher.includes("AES_256_CCM") || cipher.includes("AES256-CCM")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 256, mode: "CCM" });
    } else if (cipher.includes("AES_128_CCM") || cipher.includes("AES128-CCM")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 128, mode: "CCM" });
    } else if (cipher.includes("AES256") || cipher.includes("AES_256")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 256, mode: cipher.includes("CBC") ? "CBC" : null });
    } else if (cipher.includes("AES128") || cipher.includes("AES_128")) {
        components.push({ role: "Symmetric", alg: "AES", keySize: 128, mode: cipher.includes("CBC") ? "CBC" : null });
    } else if (cipher.includes("CHACHA20_POLY1305") || cipher.includes("CHACHA20-POLY1305")) {
        components.push({ role: "Symmetric", alg: "ChaCha20-Poly1305", keySize: 256, mode: "AEAD" });
    } else if (cipher.includes("DES-CBC3") || cipher.includes("3DES")) {
        components.push({ role: "Symmetric", alg: "3DES", keySize: 168, mode: "CBC" });
    } else if (cipher.includes("RC4")) {
        components.push({ role: "Symmetric", alg: "RC4", keySize: cipher.includes("RC4-40") ? 40 : 128, mode: "Stream" });
    }

    // Hash / PRF / MAC
    if (cipher.endsWith("SHA512") || cipher.includes("_SHA512")) {
        components.push({ role: "Hash", alg: "SHA-512", keySize: 512 });
    } else if (cipher.endsWith("SHA384") || cipher.includes("_SHA384")) {
        components.push({ role: "Hash", alg: "SHA-384", keySize: 384 });
    } else if (cipher.endsWith("SHA256") || cipher.includes("_SHA256")) {
        components.push({ role: "Hash", alg: "SHA-256", keySize: 256 });
    } else if (cipher.endsWith("-SHA") || cipher.endsWith("_SHA") || cipher.endsWith("SHA1")) {
        components.push({ role: "Hash", alg: "SHA-1", keySize: 160 });
    } else if (cipher.endsWith("-MD5") || cipher.endsWith("_MD5")) {
        components.push({ role: "Hash", alg: "MD5", keySize: 128 });
    }

    // TLS 1.2 / Legacy Key Exchange & Authentication tokens (never for TLS 1.3 TLS_* suites)
    const isTls13Suite = cipher.startsWith("TLS_AES_") || cipher.startsWith("TLS_CHACHA20_");
    if (!isTls13Suite) {
        if (cipher.startsWith("ECDHE-") || cipher.includes("_ECDHE_")) {
            components.push({ role: "KeyExchange", alg: "ECDHE", keySize: null });
        } else if (cipher.startsWith("ECDH-") || cipher.includes("_ECDH_")) {
            components.push({ role: "KeyExchange", alg: "ECDH", keySize: null });
        } else if (cipher.startsWith("DHE-") || cipher.startsWith("EDH-") || cipher.includes("_DHE_")) {
            components.push({ role: "KeyExchange", alg: "DHE", keySize: null });
        }

        if (cipher.includes("-RSA-") || cipher.includes("_RSA_WITH_") || cipher.startsWith("RSA-")) {
            components.push({ role: "Authentication", alg: "RSA", keySize: null });
        } else if (cipher.includes("-ECDSA-") || cipher.includes("_ECDSA_")) {
            components.push({ role: "Authentication", alg: "ECDSA", keySize: null });
        } else if (cipher.includes("-DSS-") || cipher.includes("_DSS_")) {
            components.push({ role: "Authentication", alg: "DSA", keySize: null });
        }
    }

    return components;
}

function extractSignatureHashAlgorithm(rawSig) {
    if (!rawSig || typeof rawSig !== "string") return null;
    const lower = rawSig.trim().toLowerCase();
    if (lower.includes("sha512") || lower === "1.2.840.113549.1.1.13" || lower === "1.2.840.10045.4.3.4") {
        return { alg: "SHA-512", keySize: 512 };
    }
    if (lower.includes("sha384") || lower === "1.2.840.113549.1.1.12" || lower === "1.2.840.10045.4.3.3") {
        return { alg: "SHA-384", keySize: 384 };
    }
    if (lower.includes("sha256") || lower === "1.2.840.113549.1.1.11" || lower === "1.2.840.10045.4.3.2" || lower === "2.16.840.1.101.3.4.3.2") {
        return { alg: "SHA-256", keySize: 256 };
    }
    if (lower.includes("sha1") || lower === "1.2.840.113549.1.1.5" || lower === "1.2.840.10045.4.1") {
        return { alg: "SHA-1", keySize: 160 };
    }
    if (lower.includes("md5") || lower === "1.2.840.113549.1.1.4") {
        return { alg: "MD5", keySize: 128 };
    }
    return null;
}

function mapCurveToBitSize(namedCurve) {
    if (!namedCurve || typeof namedCurve !== "string") return null;
    const c = namedCurve.trim().toLowerCase();
    if (c === "prime256v1" || c === "secp256r1" || c === "p-256" || c === "x25519" || c === "ed25519") return 256;
    if (c === "secp384r1" || c === "p-384") return 384;
    if (c === "secp521r1" || c === "p-521") return 521;
    if (c === "x448" || c === "ed448") return 448;
    return null;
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
        else if (lower.includes("dsa")) resolvedAlg = lookupAlgorithm("DSA");
    }

    const numericKeySize = Number.isFinite(Number(keySize)) && Number(keySize) > 0 ? Number(keySize) : null;
    const curveStr = typeof keySize === "string" && !numericKeySize ? keySize.trim() : (namedCurve || null);
    const effectiveKeySize = numericKeySize || mapCurveToBitSize(curveStr || cleanRaw);

    const obsKey = `${target || "none"}:${source || "none"}:${evidenceRef || "none"}:${role}:${resolvedAlg?.id || cleanRaw || "unknown"}:${effectiveKeySize || curveStr || ""}`;
    return {
        observationId: stableId("cobs", obsKey),
        algorithmId: resolvedAlg ? resolvedAlg.id : "ALG_UNKNOWN",
        algorithmName: resolvedAlg ? resolvedAlg.name : (cleanRaw || "Unknown"),
        algorithmFamily: resolvedAlg ? resolvedAlg.family : "Unknown",
        classification: resolvedAlg ? resolvedAlg.classification : "Unknown",
        pqcStandard: resolvedAlg ? resolvedAlg.pqcStandard : null,
        role,
        originalObservedValue: cleanRaw,
        keySize: effectiveKeySize,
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
    extractSignatureHashAlgorithm,
    mapCurveToBitSize,
    normalizeSingleObservation,
};
