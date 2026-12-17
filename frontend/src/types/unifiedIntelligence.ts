export type UnifiedModuleStatus = "SUCCESS" | "PARTIAL" | "FAILED" | "NOT_AVAILABLE";

export interface UnifiedModuleExecutionEntry {
    status: UnifiedModuleStatus;
    durationMs: number;
    error?: string;
    reason?: string;
}

export interface UnifiedFindingCorrelationRef {
    module: "multiToolCorrelation";
    recordId: string;
    relationshipType: string;
    deterministicScore: number | null;
    evidenceConfidence: number | null;
    aiSemanticSimilarity: number | null;
    status: string;
    classification: "SEMANTIC_SUGGESTION" | "DETERMINISTIC_INFERENCE";
    evidenceReferences: string[];
}

export interface UnifiedFindingMitreRef {
    module: "mitreMapping";
    recordId: string;
    techniqueId: string;
    techniqueName: string;
    tacticName: string;
    relationshipType: string;
    moduleConfidence: number | null;
    status: string;
    classification: "AI_HYPOTHESIS" | "DETERMINISTIC_INFERENCE";
    evidenceReferences: string[];
}

export interface UnifiedFindingSecondOpinionRef {
    module: "secondOpinion";
    recordId: string;
    verdict: string;
    originalConfidence: number | null;
    proposedConfidence: number | null;
    status: string;
    contradictoryEvidenceCount: number;
    evidenceReferences: string[];
}

export interface UnifiedFindingClusterRef {
    module: "entityClustering";
    recordId: string;
    neutralLabel: string;
    relationshipType: string;
    moduleConfidence: number | null;
    status: string;
    entityCount: number;
}

export interface UnifiedFindingEventClusterRef {
    module: "eventClustering";
    recordId: string;
    neutralLabel: string;
    eventCount: number;
}

export interface UnifiedFindingSemanticRef {
    module: "semanticSearch";
    recordId: string;
    recordType: string;
    title: string;
    classification: "SEMANTIC_SUGGESTION";
}

export interface UnifiedFindingCrossReference {
    findingId: string;
    title: string;
    severity: string | null;
    originalConfidence: number | null;
    correlations: UnifiedFindingCorrelationRef[];
    mitreTechniques: UnifiedFindingMitreRef[];
    secondOpinion: UnifiedFindingSecondOpinionRef | null;
    entityClusters: UnifiedFindingClusterRef[];
    eventClusters: UnifiedFindingEventClusterRef[];
    semanticRecords: UnifiedFindingSemanticRef[];
    supportingEvidence: string[];
    contradictoryEvidence: string[];
    provenance?: {
        provenanceId?: string;
        sourceModule?: string | null;
        originalRecordId?: string | null;
        collectedAt?: string | null;
    } | null;
}

export interface UnifiedIntelligenceReport {
    unifiedVersion: string;
    investigationId: string | null;
    target: string | null;
    generatedAt: string;
    fromCache?: boolean;
    overallStatus: UnifiedModuleStatus;
    executionDurationMs: number;
    aiMetadata: {
        useAiRequested: boolean;
        mode: "ai_assisted" | "deterministic";
        chatModel: string;
        embeddingModel: string;
    };
    moduleExecution: {
        multiToolCorrelation: UnifiedModuleExecutionEntry;
        mitreMapping: UnifiedModuleExecutionEntry;
        semanticSearch: UnifiedModuleExecutionEntry;
        secondOpinion: UnifiedModuleExecutionEntry;
        entityClustering: UnifiedModuleExecutionEntry;
    };
    summaries: {
        baseContextAvailability: Record<string, string>;
        sharedContradictionsCount: number;
        multiToolCorrelation: {
            totalCorrelations?: number;
            duplicateCount?: number;
            contradictionCount?: number;
            pendingReviewCount?: number;
        } | null;
        mitreMapping: {
            totalMappings?: number;
            evidenceSupportedCount?: number;
            pendingReviewCount?: number;
            tacticsCovered?: string[];
        } | null;
        semanticSearch: {
            totalIndexedRecords?: number;
            embeddedRecords?: number;
            configuredEmbeddingModel?: string;
            reindexRequired?: boolean;
        } | null;
        secondOpinion: {
            totalEvaluated?: number;
            supportedCount?: number;
            partiallySupportedCount?: number;
            contradictedCount?: number;
            insufficientEvidenceCount?: number;
            pendingReviewCount?: number;
        } | null;
        entityClustering: {
            totalEntities?: number;
            totalRelationships?: number;
            totalClusters?: number;
            totalEventClusters?: number;
            unscheduledEventCount?: number;
            pendingReviewCount?: number;
        } | null;
    };
    modules: {
        multiToolCorrelation: any | null;
        mitreMapping: any | null;
        semanticSearch: {
            available: boolean;
            status?: any;
            records?: Array<{ recordId: string; recordType: string; title: string; indexedAt?: string }>;
        } | null;
        secondOpinion: any | null;
        entityClustering: any | null;
    };
    findingCrossReferenceIndex: Record<string, UnifiedFindingCrossReference>;
    warnings: string[];
    errors: Array<{ module: string; message: string }>;
    provenance?: {
        provenanceId?: string;
        sourceModule?: string | null;
        collectedAt?: string | null;
    } | null;
}

export interface UnifiedIntelligenceStatusResponse {
    unifiedVersion: string;
    investigationId: string | null;
    target: string | null;
    baseContextAvailability: Record<string, string>;
    reviewNamespaceCounts: {
        relationship: number;
        multiToolCorrelation: number;
        mitreMapping: number;
        secondOpinion: number;
        entityCluster: number;
    };
    semanticIndex: Record<string, unknown> | null;
    checkedAt: string;
}
