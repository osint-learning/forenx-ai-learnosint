const { TRUST_CLASSIFICATIONS } = require("./cryptoNormalizerService");
const { buildCryptoEvidenceRecords } = require("./cryptoEvidenceService");
const { detectTlsAlgorithms } = require("./detectors/tlsAlgorithmDetector");
const { detectCertificateAlgorithms } = require("./detectors/certificateAlgorithmDetector");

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
            detectionMetadata: {
                ephemeralKexObserved: false,
                chainCertificatesInspected: 0,
                negotiatedOnlyNotice: "No persisted TLS/X.509 observations available.",
            },
            warnings: ["No persisted SSL/TLS reconnaissance observations are available for this investigation."],
        };
    }

    const tlsResult = detectTlsAlgorithms(ssl, { target, observedAt });
    const certResult = detectCertificateAlgorithms(ssl, {
        target,
        observedAt,
        tlsVersion: tlsResult.tlsVersion,
        cipherSuite: tlsResult.cipherSuite,
    });

    const rawObservations = [...tlsResult.observations, ...certResult.observations];
    const { records, duplicateCount } = buildCryptoEvidenceRecords(inv, rawObservations, options);

    const certificateMetadata = {
        subject: ssl.subject || null,
        issuer: ssl.issuer || null,
        validFrom: ssl.validFrom || null,
        validTo: ssl.validTo || null,
        fingerprint256: ssl.fingerprint256 || null,
        serialNumber: ssl.serialNumber || null,
        chainLength: Array.isArray(ssl.chain) ? ssl.chain.length : 0,
        ephemeralKeyInfo: ssl.ephemeralKeyInfo || null,
    };

    const unknownParameters = [
        ...REMOTE_BLINDNESS_LIMITATIONS,
        ...certResult.unknownParameters,
        ...tlsResult.unknownParameters,
    ];

    // Explicitly report PARTIAL when only remote TLS observations exist (never complete SUCCESS)
    const status = records.length > 0 ? "PARTIAL" : "NOT_AVAILABLE";

    return {
        status,
        target,
        tlsVersion: tlsResult.tlsVersion,
        cipherSuite: tlsResult.cipherSuite,
        certificateMetadata,
        observations: records,
        unknownParameters,
        duplicateObservationsExcluded: duplicateCount,
        detectionMetadata: {
            ephemeralKexObserved: tlsResult.ephemeralKexObserved,
            chainCertificatesInspected: certResult.chainCertificatesInspected,
            negotiatedOnlyNotice: "Algorithms reflect the single negotiated TLS handshake and presented X.509 certificates, not all server-advertised capabilities.",
        },
        warnings: [
            "Inventory covers persisted remote TLS/X.509 observations only; internal application, database, and KMS cryptography remain UNKNOWN.",
        ],
    };
}

module.exports = {
    REMOTE_BLINDNESS_LIMITATIONS,
    buildCryptoInventory,
};
