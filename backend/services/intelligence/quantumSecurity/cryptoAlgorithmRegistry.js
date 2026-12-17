const CRYPTO_ALGORITHMS = [
    // Classical Asymmetric
    {
        id: "ALG_RSA",
        name: "RSA",
        family: "Asymmetric",
        purpose: "Digital Signature / Key Transport",
        standard: "PKCS#1 v2.2 (RFC 8017)",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["rsa", "rsaencryption", "sha256withrsaencryption", "sha384withrsaencryption", "sha512withrsaencryption", "sha1withrsaencryption", "rsassa-pss"],
        oids: ["1.2.840.113549.1.1.1", "1.2.840.113549.1.1.11", "1.2.840.113549.1.1.12", "1.2.840.113549.1.1.13"],
        requiredParameters: ["modulusLength"],
        quantumConsiderations: "Vulnerable to Shor's algorithm on fault-tolerant quantum computers regardless of classical key size.",
        observableMethods: ["X.509 publicKeyAlgorithm", "X.509 signatureAlgorithm", "TLS cipher suite auth component"],
        limitations: ["Internal backend RSA signing keys (JWT, API) cannot be observed via remote TLS."],
    },
    {
        id: "ALG_ECC",
        name: "ECC",
        family: "Asymmetric",
        purpose: "Elliptic Curve Public-Key Family",
        standard: "FIPS 186-5 / SEC 1",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["ec", "ecc", "id-ecpublickey"],
        oids: ["1.2.840.10045.2.1"],
        requiredParameters: ["namedCurve"],
        quantumConsiderations: "Elliptic curve discrete logarithm problem is solvable in polynomial time by Shor's algorithm.",
        observableMethods: ["X.509 publicKeyAlgorithm", "X.509 namedCurve"],
        limitations: ["Specific curve usage (ECDSA vs ECDH) depends on certificate keyUsage or TLS handshake context."],
    },
    {
        id: "ALG_ECDSA",
        name: "ECDSA",
        family: "Asymmetric",
        purpose: "Digital Signature",
        standard: "FIPS 186-5",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["ecdsa", "ecdsa-with-sha256", "ecdsa-with-sha384", "ecdsa-with-sha512"],
        oids: ["1.2.840.10045.4.3.2", "1.2.840.10045.4.3.3", "1.2.840.10045.4.3.4"],
        requiredParameters: ["namedCurve", "hashAlgorithm"],
        quantumConsiderations: "Vulnerable to Shor's algorithm; vulnerable to Harvest-Now-Decrypt-Later only indirectly if used for long-lived identity.",
        observableMethods: ["X.509 signatureAlgorithm", "TLS 1.2 cipher suite auth component"],
        limitations: ["Internal code-signing or token-signing ECDSA keys are not remotely observable."],
    },
    {
        id: "ALG_ECDH",
        name: "ECDH",
        family: "Asymmetric",
        purpose: "Key Agreement / Ephemeral Key Exchange",
        standard: "NIST SP 800-56A Rev. 3",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["ecdh", "ecdhe", "x25519", "x448"],
        oids: ["1.3.132.1.12", "1.3.101.110", "1.3.101.111"],
        requiredParameters: ["namedCurve"],
        quantumConsiderations: "Ephemeral ECDHE sessions without PQC hybrid key exchange are exposed to Harvest-Now-Decrypt-Later (HNDL) attacks via Shor's algorithm.",
        observableMethods: ["TLS 1.2 ECDHE cipher suite", "TLS ephemeral key info"],
        limitations: ["TLS 1.3 cipher suite names omit key exchange group unless ephemeral key info is captured."],
    },
    {
        id: "ALG_EDDSA",
        name: "EdDSA",
        family: "Asymmetric",
        purpose: "Digital Signature",
        standard: "RFC 8032 / FIPS 186-5",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["eddsa", "ed25519", "ed448"],
        oids: ["1.3.101.112", "1.3.101.113"],
        requiredParameters: ["curve"],
        quantumConsiderations: "Edwards-curve discrete logarithm is vulnerable to Shor's algorithm.",
        observableMethods: ["X.509 publicKeyAlgorithm", "X.509 signatureAlgorithm"],
        limitations: ["SSH or internal Ed25519 keys are not visible via HTTPS TLS."],
    },

    // Symmetric
    {
        id: "ALG_AES",
        name: "AES",
        family: "Symmetric",
        purpose: "Authenticated / Block Encryption",
        standard: "FIPS 197 / NIST SP 800-38D (GCM)",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["aes", "aes-128-gcm", "aes-256-gcm", "aes128", "aes256", "aes_128_gcm", "aes_256_gcm"],
        oids: ["2.16.840.1.101.3.4.1.6", "2.16.840.1.101.3.4.1.46"],
        requiredParameters: ["keySize", "mode"],
        quantumConsiderations: "Grover's algorithm halves effective brute-force security: AES-256 (~128-bit quantum) remains strong; AES-128 (~64-bit quantum) has reduced margin.",
        observableMethods: ["TLS negotiated cipher suite"],
        limitations: ["Data-at-rest AES encryption (DB, disk, backups) CANNOT be detected via remote TLS."],
    },
    {
        id: "ALG_CHACHA20",
        name: "ChaCha20",
        family: "Symmetric",
        purpose: "Stream / AEAD Encryption (ChaCha20-Poly1305)",
        standard: "RFC 8439",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["chacha20", "chacha20-poly1305", "chacha20_poly1305"],
        oids: [],
        requiredParameters: ["keySize"],
        quantumConsiderations: "256-bit key retains ~128-bit security margin under Grover's algorithm.",
        observableMethods: ["TLS negotiated cipher suite"],
        limitations: ["Internal application-level ChaCha20 usage cannot be observed remotely."],
    },

    // Hash Functions
    {
        id: "ALG_SHA256",
        name: "SHA-256",
        family: "Hash",
        purpose: "Cryptographic Digest / PRF / Signature Hashing",
        standard: "FIPS 180-4",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["sha256", "sha-256", "sha2-256"],
        oids: ["2.16.840.1.101.3.4.2.1"],
        requiredParameters: ["digestBits"],
        quantumConsiderations: "Grover's / BHT bounds reduce collision margin; generally considered adequate for signatures when paired with PQC, though SHA-384/512 offer higher margin.",
        observableMethods: ["TLS cipher suite hash/PRF", "X.509 signatureAlgorithm"],
        limitations: ["Internal password hashing or DB integrity hashes cannot be determined remotely."],
    },
    {
        id: "ALG_SHA384",
        name: "SHA-384",
        family: "Hash",
        purpose: "Cryptographic Digest / PRF / Signature Hashing",
        standard: "FIPS 180-4",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["sha384", "sha-384", "sha2-384"],
        oids: ["2.16.840.1.101.3.4.2.2"],
        requiredParameters: ["digestBits"],
        quantumConsiderations: "Provides >= 192-bit quantum preimage and ~128-bit collision resistance margin.",
        observableMethods: ["TLS cipher suite hash/PRF", "X.509 signatureAlgorithm"],
        limitations: ["Internal storage digests are not observable remotely."],
    },
    {
        id: "ALG_SHA512",
        name: "SHA-512",
        family: "Hash",
        purpose: "Cryptographic Digest / Signature Hashing",
        standard: "FIPS 180-4",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["sha512", "sha-512", "sha2-512"],
        oids: ["2.16.840.1.101.3.4.2.3"],
        requiredParameters: ["digestBits"],
        quantumConsiderations: "High quantum security margin against Grover's algorithm.",
        observableMethods: ["X.509 signatureAlgorithm"],
        limitations: ["Internal storage digests are not observable remotely."],
    },
    {
        id: "ALG_SHA3",
        name: "SHA-3",
        family: "Hash",
        purpose: "Keccak Sponge Cryptographic Digest",
        standard: "FIPS 202",
        classification: "Classical",
        pqcStandard: null,
        aliases: ["sha3", "sha-3", "sha3-256", "sha3-384", "sha3-512"],
        oids: ["2.16.840.1.101.3.4.2.8", "2.16.840.1.101.3.4.2.9", "2.16.840.1.101.3.4.2.10"],
        requiredParameters: ["digestBits"],
        quantumConsiderations: "Sponge construction; SHA3-256/384/512 maintain strong post-quantum hash margins.",
        observableMethods: ["X.509 signatureAlgorithm (rare in public TLS)"],
        limitations: ["Rarely negotiated in public TLS; internal usage is UNKNOWN remotely."],
    },

    // Post-Quantum Cryptography (NIST FIPS 203, 204, 205)
    {
        id: "ALG_ML_KEM",
        name: "ML-KEM",
        family: "Post-Quantum KEM",
        purpose: "Key Encapsulation Mechanism",
        standard: "NIST FIPS 203",
        classification: "Post-Quantum",
        pqcStandard: "FIPS 203",
        aliases: ["ml-kem", "mlkem", "ml-kem-512", "ml-kem-768", "ml-kem-1024", "x25519mlkem768"],
        oids: ["2.16.840.1.101.3.4.4.1", "2.16.840.1.101.3.4.4.2", "2.16.840.1.101.3.4.4.3"],
        requiredParameters: ["parameterSet"],
        quantumConsiderations: "Quantum-resistant Module-LWE key encapsulation protecting against Shor's algorithm and HNDL.",
        observableMethods: ["TLS 1.3 hybrid key share group (e.g. X25519MLKEM768)"],
        limitations: ["Establishes shared key material only; requires AEAD (AES-256-GCM / ChaCha20-Poly1305) for bulk encryption."],
    },
    {
        id: "ALG_ML_DSA",
        name: "ML-DSA",
        family: "Post-Quantum Signature",
        purpose: "Digital Signature",
        standard: "NIST FIPS 204",
        classification: "Post-Quantum",
        pqcStandard: "FIPS 204",
        aliases: ["ml-dsa", "mldsa", "ml-dsa-44", "ml-dsa-65", "ml-dsa-87"],
        oids: ["2.16.840.1.101.3.4.3.17", "2.16.840.1.101.3.4.3.18", "2.16.840.1.101.3.4.3.19"],
        requiredParameters: ["parameterSet"],
        quantumConsiderations: "Quantum-resistant Module-LWE digital signature.",
        observableMethods: ["X.509 signatureAlgorithm / OID"],
        limitations: ["Not yet widely deployed in public WebPKI certificates."],
    },
    {
        id: "ALG_SLH_DSA",
        name: "SLH-DSA",
        family: "Post-Quantum Signature",
        purpose: "Stateless Hash-Based Digital Signature",
        standard: "NIST FIPS 205",
        classification: "Post-Quantum",
        pqcStandard: "FIPS 205",
        aliases: ["slh-dsa", "slhdsa", "slh-dsa-sha2-128s", "slh-dsa-sha2-128f", "slh-dsa-shake-128s", "slh-dsa-sha2-256s"],
        oids: ["2.16.840.1.101.3.4.3.20", "2.16.840.1.101.3.4.3.21", "2.16.840.1.101.3.4.3.26"],
        requiredParameters: ["parameterSet"],
        quantumConsiderations: "Conservative stateless hash-based signature relying solely on hash security.",
        observableMethods: ["X.509 signatureAlgorithm / OID"],
        limitations: ["Large signature sizes limit interactive TLS use; suited for long-lived archival signing."],
    },
];

const BY_ID = new Map(CRYPTO_ALGORITHMS.map((a) => [a.id, a]));
const EXACT_ALIAS_MAP = new Map();
const EXACT_OID_MAP = new Map();

for (const alg of CRYPTO_ALGORITHMS) {
    EXACT_ALIAS_MAP.set(alg.name.toLowerCase(), alg);
    for (const alias of alg.aliases) {
        EXACT_ALIAS_MAP.set(alias.toLowerCase(), alg);
    }
    for (const oid of alg.oids) {
        EXACT_OID_MAP.set(oid, alg);
    }
}

/**
 * Exact controlled lookup by algorithm ID, OID, or explicit alias.
 * Never classifies an algorithm as PQC merely by substring matching.
 */
function lookupAlgorithm(rawIdentifier) {
    if (!rawIdentifier || typeof rawIdentifier !== "string") return null;
    const cleaned = rawIdentifier.trim();
    if (!cleaned) return null;
    if (BY_ID.has(cleaned)) return BY_ID.get(cleaned);
    if (EXACT_OID_MAP.has(cleaned)) return EXACT_OID_MAP.get(cleaned);
    const lower = cleaned.toLowerCase();
    if (EXACT_ALIAS_MAP.has(lower)) return EXACT_ALIAS_MAP.get(lower);
    return null;
}

function listRegisteredAlgorithms({ family = null, classification = null } = {}) {
    return CRYPTO_ALGORITHMS.filter((a) => {
        if (family && a.family.toLowerCase() !== String(family).toLowerCase()) return false;
        if (classification && a.classification.toLowerCase() !== String(classification).toLowerCase()) return false;
        return true;
    });
}

module.exports = {
    CRYPTO_ALGORITHMS,
    lookupAlgorithm,
    listRegisteredAlgorithms,
};
