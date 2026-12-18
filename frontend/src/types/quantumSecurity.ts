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

export type QuantumVulnerabilityStatus =
    | "QUANTUM_VULNERABLE"
    | "QUANTUM_RESISTANT_STANDARDIZED"
    | "QUANTUM_IMPACT_REDUCED"
    | "LEGACY_WEAK"
    | "CONDITIONAL"
    | "UNKNOWN";

export interface QuantumVulnerabilityAssessmentItem {
    assessmentId: string;
    observationId: string;
    algorithmId: string;
    algorithmName: string;
    algorithmCategory: string;
    role: string;
    keySize: number | null;
    namedCurve: string | null;
    quantumStatus: QuantumVulnerabilityStatus;
    threatModel: string;
    threatExplanation: string;
    recommendedAction: string;
    evidenceReferences: string[];
    evidenceClassification: CryptoTrustClassification;
    confidence: CryptoObservationConfidence;
    assessedAt: string;
    limitations: string[];
}

export interface QuantumVulnerabilityReport {
    investigationId: string | null;
    target: string | null;
    inventoryStatus: CryptoInventoryStatus;
    assessedAt: string;
    totalAssessed: number;
    countsByStatus: Record<QuantumVulnerabilityStatus, number>;
    assessments: QuantumVulnerabilityAssessmentItem[];
    unknownParameters: CryptoUnknownParameter[];
    limitations: string[];
}

export type PqcReadinessStatus =
    | "PQC_READY"
    | "PARTIALLY_READY"
    | "NOT_READY"
    | "UNKNOWN"
    | "INSUFFICIENT_EVIDENCE";

export interface PqcMigrationInventoryItem {
    affectedAlgorithm: string;
    algorithmId: string;
    detectionSource: string;
    currentRole: string;
    quantumExposure: QuantumVulnerabilityStatus;
    migrationPriority: string;
    suggestedReplacementCategory: string;
    migrationNotes: string;
    evidenceRef: string | null;
}

export interface PqcReadinessReport {
    investigationId: string | null;
    target: string | null;
    readinessStatus: PqcReadinessStatus;
    readinessScore: number | null;
    assessedAt: string;
    criteriaSummary: string;
    coverage: {
        classicalCount: number;
        postQuantumCount: number;
        unknownCount: number;
        pqcPercentage: number | null;
    };
    migrationInventory: PqcMigrationInventoryItem[];
    missingDataWarnings: string[];
}

export type QuantumRiskLevel = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFORMATIONAL" | "UNKNOWN";

export interface QuantumRiskReport {
    investigationId: string | null;
    target: string | null;
    assessedAt: string;
    riskLevel: QuantumRiskLevel;
    dimensions: {
        inherentExposure: number | null;
        evidenceConfidence: number | null;
        migrationReadiness: number | null;
        overallQuantumRisk: number | null;
    };
    hndlExposure: {
        level: string;
        applicable: boolean | null;
        explanation: string;
        evidenceSupportedConditions: string[];
        assumptions: string[];
    };
    algorithmRisks: Array<{
        assessmentId: string;
        algorithmId: string;
        algorithmName: string;
        role: string;
        quantumStatus: QuantumVulnerabilityStatus;
        riskScore: number | null;
        riskLevel: QuantumRiskLevel;
        rationale: string;
        evidenceReferences: string[];
        confidence: CryptoObservationConfidence;
    }>;
    riskDistribution: Record<QuantumRiskLevel, number>;
    migrationRoadmap: Array<{
        step: number;
        priority: string;
        affectedAlgorithm: string;
        currentRole: string;
        recommendedCategory: string;
        remediationExplanation: string;
        dependencyWarnings: string[];
    }>;
    scoringRulesSummary: string;
}

export interface QuantumKeyMetadata {
    keyId: string;
    purpose: "ML-DSA" | "ML-KEM";
    algorithm: string;
    standard: string;
    status: "ACTIVE" | "ROTATED" | "REVOKED";
    publicKeyB64: string;
    publicKeyFingerprint: string;
    rotatedFromKeyId: string | null;
    createdAt: string | null;
}

export interface QuantumSignatureRecordItem {
    signatureId: string;
    artifactType: string;
    algorithm: string;
    keyId: string;
    objectHashSha256: string;
    signedAt: string;
    lastVerifiedAt: string | null;
    lastVerificationValid: boolean | null;
    disclaimer: string;
    publicKeyB64?: string;
    signatureB64?: string;
    verified?: boolean;
}

export interface QuantumProtectedEvidenceItem {
    protectionId: string;
    evidenceLabel: string;
    sourceEvidenceId: string | null;
    provenance: CryptoProvenance | null;
    kemAlgorithm: string;
    aeadAlgorithm: string;
    keyId: string;
    protectedAt: string;
    history: Array<{ action: string; keyId: string; at: string }>;
}

export interface UnifiedQuantumSecurityBundle {
    investigationId: string | null;
    target: string | null;
    generatedAt: string;
    inventoryStatus: CryptoInventoryStatus;
    inventory: CryptoInventoryResponse;
    categorizedDetections: CryptoCategorizedDetections;
    vulnerabilities: QuantumVulnerabilityReport;
    readiness: PqcReadinessReport;
    risk: QuantumRiskReport;
    signatures: {
        records: QuantumSignatureRecordItem[];
        activeKeys: QuantumKeyMetadata[];
        allKeysCount: number;
    };
    evidenceProtection: {
        protectedRecords: QuantumProtectedEvidenceItem[];
        activeKeys: QuantumKeyMetadata[];
        allKeysCount: number;
    };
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
