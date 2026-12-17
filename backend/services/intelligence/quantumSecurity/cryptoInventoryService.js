const {
    TRUST_CLASSIFICATIONS,
    normalizeTlsVersion,
    parseCipherSuiteComponents,
    normalizeSingleObservation,
} = require("./cryptoNormalizerService");
const { buildCryptoEvidenceRecords } = require("./cryptoEvidenceService");

const REMOTE_BLINDNESS_LIMITATIONS = [
    {
        scope: "Server-Internal & Data-at-Rest Encryption",
        classification: TRUST_CLASSIFICATIONS.UNKNOWN,
        reason: "Database, disk, backup, and internal application symmetric encryption cannot be observed via remote TLS inspection.",
    },
    {
        scope: "Internal Signing & Token Keys",
        classification: TRUST_CLASSIFICATIONS.UNKNOWN,
        reason: "Internal JWT, API, and code-signing keys are not exposed in public TLS handshakes.",
    },
    {
        scope: "Private-Key Material & KMS Rotation",
        classification: TRUST_CLASSIFICATIONS.UNKNOWN,
        reason: "Private keys, HSM protection, and KMS rotation schedules cannot be determined remotely.",
    },
];

/**
 * Generate a deterministic cryptographic inventory from persisted Recon Engine
 * SSL/TLS observations without modifying Recon Engine responses or inventing
 * non-observable server-internal algorithms.
 */
function buildCryptoInventory(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const target = inv.target || inv.domain || inv.reconData?.scanMeta?.target || null;
    const ssl = inv.reconData?.ssl && typeof inv.reconData.ssl === "object" ? inv.reconData.ssl : null;
    const observedAt = ssl?.scannedAt || inv.reconData?.scanMeta?.scannedAt || inv.updatedAt || null;

    if (!ssl || (!ssl.publicKeyAlgorithm && !ssl.signatureAlgorithm && !ssl.cipher && !ssl.protocol && !ssl.issuer)) {
        return {
            status: "NOT_AVAILABLE",
            target,
            tlsVersion: null,
            cipherSuite: null,
            certificateMetadata: null,
            observations: [],
            unknownParameters: REMOTE_BLINDNESS_LIMITATIONS,
            duplicateObservationsExcluded: 0,
            warnings: ["No persisted SSL/TLS reconnaissance observations are available for this investigation."],
        };
    }

    const rawObservations = [];
    const certRef = ssl.fingerprint256 ? `cert:${ssl.fingerprint256}` : `ssl:${target || "target"}`;
    const tlsVersion = normalizeTlsVersion(ssl.protocol);

    // 1. Observed Public-Key Algorithm
    if (ssl.publicKeyAlgorithm) {
        rawObservations.push(
            normalizeSingleObservation({
                rawValue: ssl.publicKeyAlgorithm,
                role: "Certificate Public Key",
                keySize: ssl.keySize,
                tlsVersion,
                cipherSuite: ssl.cipher,
                source: "SSL Certificate Analysis",
                observedAt,
                target,
                trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                evidenceRef: certRef,
            })
        );
    }

    // 2. Observed Certificate Signature Algorithm
    if (ssl.signatureAlgorithm) {
        rawObservations.push(
            normalizeSingleObservation({
                rawValue: ssl.signatureAlgorithm,
                role: "Certificate Signature",
                keySize: ssl.keySize,
                tlsVersion,
                cipherSuite: ssl.cipher,
                source: "SSL Certificate Analysis",
                observedAt,
                target,
                trustClassification: TRUST_CLASSIFICATIONS.OBSERVED_FACT,
                evidenceRef: certRef,
            })
        );
    }

    // 3. Deterministically Inferred Primitives from Negotiated TLS Cipher Suite
    if (ssl.cipher) {
        const components = parseCipherSuiteComponents(ssl.cipher);
        for (const comp of components) {
            rawObservations.push(
                normalizeSingleObservation({
                    rawValue: comp.alg,
                    role: `TLS ${comp.role}`,
                    keySize: comp.keySize,
                    tlsVersion,
                    cipherSuite: ssl.cipher,
                    source: "SSL Certificate Analysis",
                    observedAt,
                    target,
                    trustClassification: TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE,
                    evidenceRef: `tls:${ssl.cipher}`,
                })
            );
        }
    }

    const { records, duplicateCount } = buildCryptoEvidenceRecords(inv, rawObservations, options);

    const certificateMetadata = {
        subject: ssl.subject || null,
        issuer: ssl.issuer || null,
        validFrom: ssl.validFrom || null,
        validTo: ssl.validTo || null,
        fingerprint256: ssl.fingerprint256 || null,
        serialNumber: ssl.serialNumber || null,
        chainLength: Array.isArray(ssl.chain) ? ssl.chain.length : 0,
    };

    const unknownParameters = [...REMOTE_BLINDNESS_LIMITATIONS];
    if (!ssl.keySize) {
        unknownParameters.push({
            scope: "Public-Key Size / Curve",
            classification: TRUST_CLASSIFICATIONS.UNKNOWN,
            reason: "Key size or named curve was not captured in persisted TLS metadata.",
        });
    }
    if (tlsVersion === "TLSv1.3") {
        unknownParameters.push({
            scope: "TLS 1.3 Ephemeral Key Exchange Group",
            classification: TRUST_CLASSIFICATIONS.UNKNOWN,
            reason: "TLS 1.3 cipher suite names omit key exchange group (e.g. X25519 vs X25519MLKEM768) when ephemeral key info is not recorded.",
        });
    }

    // Explicitly report PARTIAL when only remote TLS observations exist (never complete SUCCESS)
    const status = records.length > 0 ? "PARTIAL" : "NOT_AVAILABLE";

    return {
        status,
        target,
        tlsVersion,
        cipherSuite: ssl.cipher || null,
        certificateMetadata,
        observations: records,
        unknownParameters,
        duplicateObservationsExcluded: duplicateCount,
        warnings: [
            "Inventory covers persisted remote TLS/X.509 observations only; internal application, database, and KMS cryptography remain UNKNOWN.",
        ],
    };
}

module.exports = {
    REMOTE_BLINDNESS_LIMITATIONS,
    buildCryptoInventory,
};
