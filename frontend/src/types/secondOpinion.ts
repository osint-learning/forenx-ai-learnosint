export type SecondOpinionVerdict =
  | "Supported"
  | "Partially Supported"
  | "Contradicted"
  | "Insufficient Evidence"
  | "Unable to Assess";

export type SecondOpinionReviewAction =
  | "Accepted"
  | "Rejected"
  | "Needs More Evidence"
  | "Disputed";

export type StatementClassification =
  | "OBSERVED_FACT"
  | "DETERMINISTIC_INFERENCE"
  | "AI_HYPOTHESIS";

export interface ReliabilityDimension {
  score: number;
  weight: number;
  explanation: string;
}

export interface EvaluatedEvidenceItem {
  evidenceId: string;
  sourceModule: string;
  description: string | null;
  observedAt: string | null;
  collectedAt: string | null;
  freshnessAvailable: boolean;
  isDuplicateInFinding: boolean;
  overallReliabilityScore: number;
  reliabilityLabel: string;
  dimensions: {
    sourceQuality: ReliabilityDimension;
    sourceIndependence: ReliabilityDimension;
    evidenceFreshness: ReliabilityDimension;
    evidenceDirectness: ReliabilityDimension;
    crossToolCorroboration: ReliabilityDimension;
    evidenceConsistency: ReliabilityDimension;
    provenanceCompleteness: ReliabilityDimension;
  };
  limitations: string[];
}

export interface EvidenceReliabilityReport {
  totalRawEvidence: number;
  uniqueEvidenceCount: number;
  duplicateEvidenceCount: number;
  independentSourceCount: number;
  averageReliabilityScore: number | null;
  reliabilityLabel: string;
  items: EvaluatedEvidenceItem[];
  limitations: string[];
}

export interface SupportingEvidenceRecord {
  evidenceId?: string | null;
  id?: string | null;
  sourceModule?: string;
  sourceType?: string;
  description?: string;
  observedAt?: string | null;
  collectedAt?: string | null;
  verificationStatus?: string;
}

export interface ContradictoryEvidenceRecord {
  evidenceId: string | null;
  sourceModule: string;
  description: string;
}

export interface TriggeredRuleRecord {
  ruleId: string;
  severity: string;
  message: string;
}

export interface ClassifiedStatement {
  classification: StatementClassification;
  statement: string;
  sourceRef: string | null;
}

export interface SecondOpinionConfidenceAnalysis {
  originalConfidence: number | null;
  originalConfidenceLabel: string;
  evidenceReliability: number | null;
  evidenceReliabilityLabel: string;
  corroborationStrength: string;
  contradictionImpact: number;
  proposedSecondOpinionConfidence: number | null;
  proposedConfidenceLabel: string;
  confidenceDelta: number | null;
  recalibrationAvailable: boolean;
  recalibrationReasons: string[];
  formula: string;
}

export interface SecondOpinionXaiExplanation {
  findingEvaluated: {
    findingId: string;
    title: string;
    severity: string | null;
    category: string | null;
  };
  validationOutcome: SecondOpinionVerdict;
  supportingEvidence: SupportingEvidenceRecord[];
  contradictoryEvidence: ContradictoryEvidenceRecord[];
  evidenceReliabilityBreakdown: EvidenceReliabilityReport;
  rulesTriggered: TriggeredRuleRecord[];
  confidenceAnalysis: SecondOpinionConfidenceAnalysis;
  missingEvidence: string[];
  unsupportedClaims: string[];
  observedFacts: ClassifiedStatement[];
  deterministicInferences: ClassifiedStatement[];
  alternativeExplanations: ClassifiedStatement[];
  aiHypotheses: ClassifiedStatement[];
  aiChallengeSummary?: string | null;
  investigationLimitations: string[];
  recommendedNextSteps: string[];
  aiAssisted: boolean;
}

export interface SecondOpinionAuditEntry {
  action: SecondOpinionReviewAction;
  status: string;
  note: string;
  reviewedBy: string;
  reviewedAt: string;
  validationId: string;
  assessmentVersion: string;
  preservedOriginalConfidence: number | null;
  proposedConfidence: number | null;
}

export interface SecondOpinionAssessment {
  validationId: string;
  assessmentVersion: string;
  investigationId: string | null;
  findingId: string;
  findingTitle: string;
  originalSeverity: string | null;
  verdict: SecondOpinionVerdict;
  confidenceAnalysis: SecondOpinionConfidenceAnalysis;
  xaiExplanation: SecondOpinionXaiExplanation;
  analystReviewStatus: string;
  reviewAuditTrail: SecondOpinionAuditEntry[];
  evaluatedAt: string;
}

export interface SecondOpinionReport {
  investigationId: string | null;
  target: string | null;
  assessmentVersion: string;
  summary: {
    totalEvaluated: number;
    filteredCount: number;
    supportedCount: number;
    partiallySupportedCount: number;
    contradictedCount: number;
    insufficientEvidenceCount: number;
    unableToAssessCount: number;
    pendingReviewCount: number;
  };
  assessments: SecondOpinionAssessment[];
  aiExecution?: {
    provider?: string;
    model?: string;
    status?: string;
    fallbackUsed?: boolean;
  };
  generatedAt: string;
}
