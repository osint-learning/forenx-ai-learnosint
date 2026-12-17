const { buildProvenance } = require("../provenanceService");
const { CRYPTO_ALGORITHMS, listRegisteredAlgorithms, lookupAlgorithm } = require("./cryptoAlgorithmRegistry");
const { TRUST_CLASSIFICATIONS } = require("./cryptoNormalizerService");
const { buildCryptoInventory } = require("./cryptoInventoryService");

const QUANTUM_FOUNDATION_VERSION = "1.0.0";

/**
 * Lightweight Phase 1 Cryptographic Intelligence Foundation orchestrator.
 * Deterministic only; never performs quantum risk scoring or PQC operations.
 */
function getCryptographicInventory(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const inventory = buildCryptoInventory(inv, options);

    const algorithmClassifications = {
        classicalCount: inventory.observations.filter((o) => o.classification === "Classical").length,
        postQuantumCount: inventory.observations.filter((o) => o.classification === "Post-Quantum").length,
        unknownCount: inventory.observations.filter((o) => !o.isKnownAlgorithm).length,
        trustBreakdown: {
            OBSERVED_FACT: inventory.observations.filter((o) => o.trustClassification === TRUST_CLASSIFICATIONS.OBSERVED_FACT).length,
            DETERMINISTIC_INFERENCE: inventory.observations.filter((o) => o.trustClassification === TRUST_CLASSIFICATIONS.DETERMINISTIC_INFERENCE).length,
            AI_HYPOTHESIS: 0,
            UNKNOWN: inventory.unknownParameters.length,
        },
    };

    const evidenceReferences = Array.from(
        new Set(inventory.observations.map((o) => o.evidenceRef).filter(Boolean))
    );

    const numericConfidences = inventory.observations
        .map((o) => o.confidence?.score)
        .filter((s) => Number.isFinite(s));
    const averageConfidence = numericConfidences.length > 0
        ? Math.round(numericConfidences.reduce((sum, s) => sum + s, 0) / numericConfidences.length)
        : null;

    const byRole = {};
    const bySource = {};
    for (const obs of inventory.observations) {
        byRole[obs.role] = (byRole[obs.role] || 0) + 1;
        bySource[obs.source] = (bySource[obs.source] || 0) + 1;
    }

    return {
        foundationVersion: QUANTUM_FOUNDATION_VERSION,
        investigationId: invId,
        target: inventory.target,
        generatedAt: new Date().toISOString(),
        inventoryStatus: inventory.status, // PARTIAL (TLS-only) or NOT_AVAILABLE
        tlsVersion: inventory.tlsVersion,
        cipherSuite: inventory.cipherSuite,
        certificateMetadata: inventory.certificateMetadata,
        observations: inventory.observations,
        algorithmClassifications,
        detectionSummary: {
            totalObservations: inventory.observations.length,
            byRole,
            bySource,
            ephemeralKexObserved: Boolean(inventory.detectionMetadata?.ephemeralKexObserved),
            chainCertificatesInspected: Number(inventory.detectionMetadata?.chainCertificatesInspected || 0),
        },
        detectionMetadata: inventory.detectionMetadata,
        evidenceReferences,
        unknownParameters: inventory.unknownParameters,
        confidence: {
            averageScore: averageConfidence,
            available: averageConfidence !== null,
            note: averageConfidence !== null
                ? "Deterministic observation confidence across remote TLS/X.509 evidence."
                : "Unavailable (no cryptographic observations present).",
        },
        warnings: inventory.warnings,
        processingMetadata: {
            deterministic: true,
            aiUsed: false,
            registrySize: CRYPTO_ALGORITHMS.length,
            duplicateObservationsExcluded: inventory.duplicateObservationsExcluded,
        },
        provenance: buildProvenance({
            sourceModule: "Quantum Security Intelligence Foundation",
            originalRecordId: invId,
            investigationId: invId,
            userId: inv.user ? String(inv.user) : null,
            collectedAt: inv.updatedAt || inv.createdAt || null,
            sourceTarget: inventory.target,
            evidenceIds: evidenceReferences,
        }),
    };
}

function getAlgorithmRegistryCatalog(filters = {}) {
    const algorithms = listRegisteredAlgorithms({
        family: filters.family || null,
        classification: filters.classification || null,
    });
    return {
        foundationVersion: QUANTUM_FOUNDATION_VERSION,
        totalCount: algorithms.length,
        algorithms,
        lookup: filters.q ? lookupAlgorithm(filters.q) : null,
    };
}

/**
 * Categorized cryptographic algorithm detection summary built on top of
 * the deterministic Phase 1/2 inventory (no duplicate scanning or AI fabrication).
 */
function detectInvestigationCryptographicAlgorithms(investigation = {}, options = {}) {
    const inventory = getCryptographicInventory(investigation, options);
    const obs = inventory.observations;

    return {
        ...inventory,
        categorizedDetections: {
            tlsProtocol: inventory.tlsVersion,
            keyExchange: obs.filter((o) => o.role === "TLS Key Exchange"),
            authentication: obs.filter((o) => o.role === "TLS Authentication"),
            symmetricEncryption: obs.filter((o) => o.role === "TLS Symmetric"),
            hashAndMac: obs.filter((o) => o.role === "TLS Hash" || o.role === "Certificate Signature Hash"),
            certificatePublicKey: obs.filter((o) => o.role === "Certificate Public Key"),
            certificateSignature: obs.filter((o) => o.role === "Certificate Signature"),
            chainCertificates: obs.filter((o) => String(o.role || "").startsWith("Chain ")),
            unknownAlgorithms: obs.filter((o) => !o.isKnownAlgorithm),
        },
    };
}

module.exports = {
    QUANTUM_FOUNDATION_VERSION,
    getCryptographicInventory,
    detectInvestigationCryptographicAlgorithms,
    getAlgorithmRegistryCatalog,
};
