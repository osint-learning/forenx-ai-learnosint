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
