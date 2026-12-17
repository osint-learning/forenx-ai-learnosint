export type CryptoTrustClassification =
    | "OBSERVED_FACT"
    | "DETERMINISTIC_INFERENCE"
    | "AI_HYPOTHESIS"
    | "UNKNOWN";

export type CryptoInventoryStatus =
    | "SUCCESS"
    | "PARTIAL"
    | "FAILED"
    | "NOT_AVAILABLE";

export interface CryptoObservationConfidence {
    score: number | null;
    label: string;
    reason: string;
}

export interface CryptoProvenance {
    provenanceId?: string;
    sourceModule?: string | null;
    sourceTool?: string | null;
    originalRecordId?: string | null;
    investigationId?: string | null;
    observedAt?: string | null;
    collectedAt?: string | null;
    sourceTarget?: string | null;
    evidenceIds?: string[];
}

export interface CryptoObservation {
    observationId: string;
    algorithmId: string;
    algorithmName: string;
    algorithmFamily: string;
    classification: "Classical" | "Post-Quantum" | "Unknown" | string;
    pqcStandard: string | null;
    role: string;
    originalObservedValue: string | null;
    keySize: number | null;
    namedCurve: string | null;
    tlsVersion: string | null;
    cipherSuite: string | null;
    source: string;
    observedAt: string | null;
    target: string | null;
    trustClassification: CryptoTrustClassification;
    evidenceRef: string | null;
    isKnownAlgorithm: boolean;
    investigationId: string | null;
    confidence: CryptoObservationConfidence;
    provenance: CryptoProvenance;
}

export interface CryptoDetectionResponse extends CryptoInventoryResponse {
    categorizedDetections: CryptoCategorizedDetections;
}

export interface CryptoUnknownParameter {
    scope: string;
    classification: CryptoTrustClassification;
    reason: string;
}

export interface CryptoEphemeralKeyInfo {
    type: string | null;
    name: string | null;
    size: number | null;
}

export interface CryptoCertificateMetadata {
    subject: string | null;
    issuer: string | null;
    validFrom: string | null;
    validTo: string | null;
    fingerprint256: string | null;
    serialNumber: string | null;
    chainLength: number;
    ephemeralKeyInfo?: CryptoEphemeralKeyInfo | null;
}

export interface CryptoDetectionSummary {
    totalObservations: number;
    byRole: Record<string, number>;
    bySource: Record<string, number>;
    ephemeralKexObserved: boolean;
    chainCertificatesInspected: number;
}

export interface CryptoDetectionMetadata {
    ephemeralKexObserved: boolean;
    chainCertificatesInspected: number;
    negotiatedOnlyNotice: string;
}

export interface CryptoCategorizedDetections {
    tlsProtocol: string | null;
    keyExchange: CryptoObservation[];
    authentication: CryptoObservation[];
    symmetricEncryption: CryptoObservation[];
    hashAndMac: CryptoObservation[];
    certificatePublicKey: CryptoObservation[];
    certificateSignature: CryptoObservation[];
    chainCertificates: CryptoObservation[];
    unknownAlgorithms: CryptoObservation[];
}

export interface CryptoInventoryResponse {
    foundationVersion: string;
    investigationId: string | null;
    target: string | null;
    generatedAt: string;
    inventoryStatus: CryptoInventoryStatus;
    tlsVersion: string | null;
    cipherSuite: string | null;
    certificateMetadata: CryptoCertificateMetadata | null;
    observations: CryptoObservation[];
    algorithmClassifications: {
        classicalCount: number;
        postQuantumCount: number;
        unknownCount: number;
        trustBreakdown: Record<CryptoTrustClassification, number>;
    };
    detectionSummary?: CryptoDetectionSummary;
    detectionMetadata?: CryptoDetectionMetadata;
    evidenceReferences: string[];
    unknownParameters: CryptoUnknownParameter[];
    confidence: {
        averageScore: number | null;
        available: boolean;
        note: string;
    };
    warnings: string[];
    processingMetadata: {
        deterministic: boolean;
        aiUsed: boolean;
        registrySize: number;
        duplicateObservationsExcluded: number;
    };
    provenance: CryptoProvenance;
}

export interface CryptoDetectionResponse extends CryptoInventoryResponse {
    categorizedDetections: CryptoCategorizedDetections;
}

export interface CryptoAlgorithmRegistryEntry {
    id: string;
    name: string;
    family: string;
    purpose: string;
    standard: string;
    classification: "Classical" | "Post-Quantum" | string;
    pqcStandard: string | null;
    aliases: string[];
    oids: string[];
    requiredParameters: string[];
    quantumConsiderations: string;
    observableMethods: string[];
    limitations: string[];
}

export interface CryptoAlgorithmRegistryResponse {
    foundationVersion: string;
    totalCount: number;
    algorithms: CryptoAlgorithmRegistryEntry[];
    lookup: CryptoAlgorithmRegistryEntry | null;
}
