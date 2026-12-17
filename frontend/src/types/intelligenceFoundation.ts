export type IntelligenceRecordType =
  | "domain_recon"
  | "dns_analysis"
  | "whois"
  | "ssl_tls"
  | "security_headers"
  | "technology"
  | "metadata"
  | "finding"
  | "risk_assessment"
  | "entity"
  | "evidence"
  | "event";

export type IntelligenceValidationState =
  | "pending"
  | "supported"
  | "contradicted"
  | "inconclusive"
  | "unverified";

export interface ProvenanceSourceEntry {
  sourceModule: string;
  sourceTool: string | null;
  originalRecordId: string | null;
  observedAt: string | null;
  collectedAt: string | null;
}

export interface ProvenanceTransformation {
  step: string;
  module: string;
  timestamp: string | null;
  note: string | null;
}

export interface IntelligenceProvenance {
  provenanceId: string;
  sourceModule: string | null;
  sourceTool: string | null;
  originalRecordId: string | null;
  investigationId: string | null;
  userId: string | null;
  observedAt: string | null;
  collectedAt: string | null;
  timestampDistinction: {
    hasObservedTimestamp: boolean;
    hasCollectedTimestamp: boolean;
    timestampsUnavailable: boolean;
  };
  sourceTarget: string | null;
  evidenceIds: string[];
  sources: ProvenanceSourceEntry[];
  transformations: ProvenanceTransformation[];
  originalConfidence: number | string | null;
  isLegacyPartial: boolean;
}

export interface ConfidenceValidationMetadata {
  originalConfidenceScore: number | null;
  originalConfidenceLabel: string;
  confidenceAvailable: boolean;
  confidenceSource: string;
  evidenceStrength: "Strong" | "Moderate" | "Weak" | "Contradicted" | "None";
  validationStatus: IntelligenceValidationState;
  validationTimestamp: string | null;
  supportingEvidenceIds: string[];
  conflictingEvidenceIds: string[];
  aiAssisted: boolean;
  aiConfidenceScore: number | null;
  analystReviewStatus: string;
  analystReviewNote: string | null;
  validationExplanation: string | null;
}

export interface NormalizedIntelligenceRecord<TPayload = Record<string, unknown>> {
  recordId: string;
  recordType: IntelligenceRecordType;
  investigationId: string | null;
  target: string | null;
  title: string;
  summary: string | null;
  payload: TPayload;
  rawReference: unknown;
  provenance: IntelligenceProvenance;
  confidenceValidation: ConfidenceValidationMetadata;
  tags: string[];
  normalizedAt: string;
}

export interface AiAvailabilityStatus {
  available: boolean;
  provider: string;
  configuredModel: string;
  modelAvailable: boolean;
  availableModels: string[];
  checkedAt: string;
  durationMs: number;
  errorCategory: string | null;
  message?: string;
}

export interface AiExecutionMetadata {
  provider: string;
  model: string;
  status: "completed" | "fallback";
  executedAt: string;
  durationMs: number;
  promptVersion: string;
  schemaVersion: string;
  errorCategory: string | null;
  errorMessage: string | null;
  fallbackUsed: boolean;
  fromCache: boolean;
}

export interface IntelligenceRelationshipContract {
  id: string;
  type: string;
  relationshipPair: string;
  source: { id: string; kind: string; label: string };
  target: { id: string; kind: string; label: string };
  originatingModule: string;
  supportingEvidence: unknown[];
  confidence: number | null;
  confidenceLabel: string | null;
  directed: boolean;
  createdAt: string | null;
  reviewStatus: string;
  isMachineGenerated: boolean;
  isAnalystConfirmed: boolean;
  explanation: string | null;
  provenance: IntelligenceProvenance;
}

export type MultiToolReviewAction = "Accepted" | "Rejected" | "Investigate" | "Disputed";

export interface MultiToolCorrelationExplanation {
  summary: string;
  relatedFindingReferences: Array<{ id: string; recordId: string; title: string; severity: string | null }>;
  sourceToolsInvolved: string[];
  supportingEvidence: Array<{ evidenceId: string | null; sourceModule: string; description: string; verificationStatus: string }>;
  conflictingEvidence: Array<{ evidenceId: string | null; sourceModule: string; description: string; verificationStatus: string }>;
  whyRelated: string;
  directlyObserved: string[];
  inferred: string[];
  missingInformation: string[];
  confidenceLimitations: string[];
  aiGenerated: boolean;
}

export interface MultiToolCorrelationItem {
  correlationId: string;
  investigationId: string | null;
  correlationType: string;
  relatedRecordIds: string[];
  relatedFindingReferences: Array<{ id: string; recordId: string; title: string; severity: string | null }>;
  relatedEntityReferences: Array<{ id: string; type: string; value: string }>;
  sourceTools: string[];
  sourceModules: string[];
  sharedIndicators: string[];
  observationClassification: "Direct Observation" | "Inferred";
  supportingEvidenceReferences: Array<{ evidenceId: string | null; sourceModule: string; description: string; verificationStatus: string }>;
  conflictingEvidenceReferences: Array<{ evidenceId: string | null; sourceModule: string; description: string; verificationStatus: string }>;
  independentSourceCount: number;
  deterministicScore: number;
  deterministicLabel: string;
  deterministicBreakdown: Record<string, unknown>;
  evidenceConfidence: number | null;
  aiSemanticSimilarity: number | null;
  duplicateClassification: string | null;
  contradiction: {
    contradictionId: string;
    attribute: string;
    validationStatus: string;
    temporalNote: string;
    explanation: string;
    resolutionEvidenceNeeded: string;
  } | null;
  validationStatus: string;
  analystReviewStatus: string;
  reviewAuditTrail: Array<{
    action: string;
    status: string;
    note: string;
    reviewedBy: string;
    reviewedAt: string;
  }>;
  aiExplanation: MultiToolCorrelationExplanation;
  createdAt: string;
}

export interface MultiToolCorrelationReport {
  investigationId: string | null;
  target: string | null;
  summary: {
    totalCorrelations: number;
    filteredCount: number;
    crossToolLinks: number;
    semanticSuggestions: number;
    duplicateOrOverlappingCount: number;
    contradictionsCount: number;
    pendingReviewCount: number;
  };
  correlations: MultiToolCorrelationItem[];
  duplicates: Array<{
    pairId: string;
    findingAId: string;
    findingBId: string;
    findingATitle: string;
    findingBTitle: string;
    classification: string;
    similarityScore: number;
    requiresAnalystReview: boolean;
    autoMerged: boolean;
    explanation: string;
  }>;
  contradictions: Array<{
    contradictionId: string;
    attribute: string;
    validationStatus: string;
    sourceA: string;
    sourceB: string;
    temporalNote: string;
    explanation: string;
    resolutionEvidenceNeeded: string;
  }>;
  availableSourceTools: string[];
  availableCorrelationTypes: string[];
  aiExecution?: {
    provider?: string;
    status?: string;
    fallbackUsed?: boolean;
  };
  generatedAt: string;
}

export type MitreReviewAction = "Accepted" | "Rejected" | "Investigate" | "Disputed";

export interface MitreKnowledgeBaseMetadata {
  bundleId?: string | null;
  domain: string;
  source: string;
  sourceUrl: string;
  version: string;
  specVersion: string;
  datasetScope: string;
  isPartialSubset: boolean;
  retrievedAt: string | null;
  importedAt: string;
  totalStixObjects?: number;
  tacticsCount: number;
  techniquesCount: number;
  parentTechniquesCount?: number;
  subTechniquesCount?: number;
  revokedCount?: number;
  deprecatedCount?: number;
  relationshipsCount?: number;
}

export interface MitreMappingConfidence {
  evidenceSupportScore: number;
  behaviouralRelevanceScore: number;
  mappingConfidenceScore: number;
  mappingConfidenceLabel: string;
  aiSuggestionConfidence: number | null;
  analystValidationStatus: string;
  breakdown: {
    evidenceWeight: number;
    behaviouralWeight: number;
    conflictPenalty: number;
    formula: string;
  };
}

export interface MitreMappingItem {
  mappingId: string;
  investigationId: string | null;
  techniqueId: string;
  techniqueName: string;
  techniqueUrl: string;
  techniqueDescription: string;
  isSubtechnique: boolean;
  parentTechniqueId: string | null;
  subTechniques: Array<{ techniqueId: string; name: string; url: string }>;
  tacticId: string;
  tacticName: string;
  tactics: Array<{ tacticId: string; name: string; shortname: string }>;
  dataSources: string[];
  behaviourCategory: string;
  sourceType: "deterministic" | "ai_assisted" | "hybrid";
  adversaryActivityConfirmed: boolean;
  supportingFindings: Array<{
    recordId: string;
    findingId: string;
    recordType: string;
    title: string;
    severity: string | null;
    confidence: number | null;
    sourceModule: string;
  }>;
  supportingEvidenceIds: string[];
  observedBehaviour: string;
  inferredBehaviour: string;
  prerequisites: string[];
  missingEvidence: string[];
  contradictions: Array<{
    contradictionId?: string;
    attribute: string;
    explanation: string;
  }>;
  validationStatus: string;
  validationReasons: string[];
  confidence: MitreMappingConfidence;
  analystReviewStatus: string;
  reviewAuditTrail: Array<{
    action: string;
    status: string;
    note: string;
    reviewedBy: string;
    reviewedAt: string;
  }>;
  explanation: {
    whySuggested: string;
    supportingFindings: Array<{ id: string; title: string }>;
    supportingEvidenceIds: string[];
    directlyObserved: string;
    inferredBehaviour: string;
    missingEvidence: string[];
    contradictoryEvidence: string[];
    confidenceLimitations: string[];
    additionalEvidenceToValidate: string[];
    aiGenerated: boolean;
  };
}

export interface MitreMappingReport {
  investigationId: string | null;
  target: string | null;
  knowledgeBase: MitreKnowledgeBaseMetadata;
  summary: {
    totalMappings: number;
    filteredCount: number;
    supportedCount: number;
    inferredCount: number;
    contradictedCount: number;
    inconclusiveCount: number;
    acceptedCount: number;
    rejectedCount: number;
    pendingReviewCount: number;
    unmappedFindingsCount: number;
    rejectedAiSuggestionsCount: number;
  };
  tacticSummary: Array<{
    tacticId: string;
    name: string;
    totalMappings: number;
    supportedCount: number;
    acceptedCount: number;
  }>;
  mappings: MitreMappingItem[];
  unmappedFindings: Array<{ recordId: string; title: string; reason: string }>;
  aiExecution?: {
    provider?: string;
    status?: string;
    fallbackUsed?: boolean;
  };
  generatedAt: string;
}

export type SemanticSearchType =
  | "all"
  | "exact"
  | "semantic"
  | "contextual"
  | "entity"
  | "evidence"
  | "relationship";

export interface SemanticSearchResultItem {
  recordId: string;
  recordType: string;
  title: string;
  excerpt: string;
  entities: string[];
  metadata: Record<string, unknown>;
  provenance: IntelligenceProvenance | null;
  sourceUpdatedAt: string | null;
  indexedAt: string | null;
  scores: {
    finalScore: number;
    semanticSimilarity: number | null;
    keywordRelevance: number;
    entityRelevance: number;
    contextualRelevance: number;
    evidenceConfidence: number | null;
  };
  matchExplanation: string;
  targetTab: string;
  originalRecordId: string;
}

export interface SemanticSearchResponse {
  investigationId: string;
  query: string;
  searchType: SemanticSearchType;
  sortBy: "relevance" | "newest";
  totalCandidatesEvaluated: number;
  totalMatches: number;
  results: SemanticSearchResultItem[];
  queryInterpretation: {
    intentSummary: string;
    expandedTerms: string[];
    aiInterpreted: boolean;
  };
  retrievalMode: "hybrid_vector_and_keyword" | "deterministic_keyword_fallback";
  embeddingModel: string;
  embeddingsAvailable: boolean;
  searchedAt: string;
}

export interface SemanticIndexStatus {
  investigationId: string;
  totalIndexedRecords: number;
  embeddedRecords: number;
  configuredEmbeddingModel: string;
  modelsPresent: Array<{ model: string; dimensions: number | null; count: number }>;
  reindexRequired: boolean;
  ollamaEmbeddingStatus: {
    available: boolean;
    ollamaReachable: boolean;
    model: string;
    modelInstalled: boolean;
    checkedAt: string;
    errorCategory: string | null;
    message: string | null;
  };
}
