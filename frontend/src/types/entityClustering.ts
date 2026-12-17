export type ClusterClassification =
    | "OBSERVED_FACT"
    | "DETERMINISTIC_INFERENCE"
    | "SEMANTIC_SUGGESTION"
    | "AI_HYPOTHESIS";

export type RelationshipClassification =
    | "OBSERVED_RELATIONSHIP"
    | "DETERMINISTIC_INFERENCE"
    | "SEMANTIC_SUGGESTION";

export type EntityType =
    | "Domain"
    | "Subdomain"
    | "IPv4"
    | "IPv6"
    | "MailServer"
    | "NameServer"
    | "Hostname"
    | "SOA"
    | "CAA"
    | "SPF"
    | "DMARC"
    | "URL"
    | "WebServer"
    | "Certificate"
    | "Infrastructure"
    | "Technology"
    | "Metadata"
    | "Organization"
    | "Email"
    | "ASN"
    | "Port"
    | "Service"
    | "FileHash"
    | "Vulnerability"
    | "MitreTechnique"
    | "ThreatIndicator"
    | "Finding"
    | string;

export type RelationshipType = string;

export type ClusterStatus =
    | "Pending Review"
    | "Accepted"
    | "Rejected"
    | "Disputed"
    | "Merged (Analyst Decision)"
    | "Separated (Analyst Decision)"
    | "Needs More Evidence"
    | string;

export type ClusterReviewDecision =
    | "Accept Cluster"
    | "Reject Cluster"
    | "Dispute Relationship"
    | "Merge Clusters"
    | "Separate Clusters"
    | "Needs More Evidence";

export interface ClusterProvenance {
    provenanceId?: string;
    sourceModule?: string | null;
    sourceTool?: string | null;
    originalRecordId?: string | null;
    observedAt?: string | null;
    collectedAt?: string | null;
}

export interface ClusterEntity {
    id: string;
    type: EntityType;
    category: string;
    value: string;
    label: string;
    sources: string[];
    evidences: string[];
    firstObservedAt: string | null;
    lastObservedAt: string | null;
    confidence: number | null;
    isPrimaryTarget: boolean;
    attributes: Record<string, unknown>;
    provenance?: ClusterProvenance | null;
}

export interface ClusterRelationship {
    id: string;
    sourceId: string;
    targetId: string;
    sourceLabel: string;
    targetLabel: string;
    type: RelationshipType;
    directed: boolean;
    originatingTool: string;
    originatingTools: string[];
    evidenceReferences: string[];
    observedAt: string | null;
    confidence: number;
    classification: RelationshipClassification;
    hasContradiction: boolean;
    weight: number;
    explanation: string;
    provenance?: ClusterProvenance | null;
}

export interface ExcludedHubRelationship extends ClusterRelationship {
    exclusionReason: string;
}

export interface ClusterEvidence {
    relationshipId?: string;
    source?: string;
    target?: string;
    reason?: string;
    evidenceId?: string;
}

export interface ConfidenceFactor {
    relationshipConfidence: number | null;
    evidenceReliability: number | null;
    evidenceReliabilityLabel?: string;
    independentSourceCount: number;
    sourceDiversityScore?: number;
    temporalConsistency: number | null;
    temporalNote?: string;
    contradictionPenalty: number;
    duplicatePenalty: number;
    duplicateEvidenceExcluded?: number;
    formula?: string;
}

export interface ClusterConfidence {
    score: number | null;
    label: string;
    confidenceAvailable: boolean;
    explanation: string;
    breakdown: ConfidenceFactor;
}

export interface ClassifiedClusterStatement {
    classification: ClusterClassification;
    statement: string;
    sourceRef: string | null;
}

export interface ClusterExplanation {
    clusterId: string;
    neutralLabel: string;
    associationClassification: string;
    entityCount: number;
    entityTypes: EntityType[];
    relationshipCount: number;
    supportingRelationships: ClusterRelationship[];
    excludedHubRelationships: ExcludedHubRelationship[];
    evidenceReferences: string[];
    sourceTools: string[];
    relationshipConfidence: number | null;
    clusterConfidence: number | null;
    contradictoryEvidence: ClusterEvidence[];
    weaklyConnectedEntities: ClusterEntity[];
    observedFacts: ClassifiedClusterStatement[];
    deterministicInferences: ClassifiedClusterStatement[];
    semanticSuggestions: ClassifiedClusterStatement[];
    aiHypotheses: ClassifiedClusterStatement[];
    aiSummary?: string | null;
    missingInformation: string[];
    limitations: string[];
    recommendedNextSteps: string[];
    aiAssisted: boolean;
}

export interface ClusterEvent {
    id: string;
    timestamp: string | null;
    timestampMs: number | null;
    timestampAvailable: boolean;
    timestampLabel: string;
    timestampKind: "Event Occurrence" | "Processing / Recorded" | string;
    category: string;
    title: string;
    description: string;
    sourceModule: string;
    relatedEntity: string | null;
    relatedFindingId: string | null;
    evidenceId: string | null;
    evidenceRef: string | null;
    anchors: string[];
}

export interface EventGrouping {
    eventClusterId: string;
    neutralLabel: string;
    status: "Scheduled" | "Unscheduled";
    timeWindowMinutes: number;
    windowStart: string | null;
    windowEnd: string | null;
    durationMs: number | null;
    eventCount: number;
    sharedAnchors: string[];
    timestampKinds: string[];
    events: ClusterEvent[];
    note?: string;
}

export interface ClusterEvolution {
    previousMembershipHash?: string | null;
    currentMembershipHash?: string | null;
    previousClusterId?: string | null;
    previousStatus?: string | null;
    addedEntityIds?: string[];
    removedEntityIds?: string[];
}

export interface ClusterReview {
    action: ClusterReviewDecision;
    status: ClusterStatus;
    note: string;
    reviewedBy: string;
    reviewedAt: string;
    clusterId: string;
    entityIds: string[];
    relationshipIds: string[];
    membershipHash: string;
    assessmentVersion: string;
    clusterConfidence: number | null;
    targetClusterId: string | null;
    splitGroups: string[][] | null;
}

export interface EntityCluster {
    clusterId: string;
    assessmentVersion: string;
    membershipHash: string;
    neutralLabel: string;
    entityCount: number;
    memberIds: string[];
    entities: ClusterEntity[];
    relationshipCount: number;
    relationships: ClusterRelationship[];
    excludedHubRelationships: ExcludedHubRelationship[];
    weaklyConnectedEntities: ClusterEntity[];
    confidence: ClusterConfidence;
    explanation: ClusterExplanation;
    relatedEventClusterIds: string[];
    reviewStatus: ClusterStatus;
    requiresReassessment: boolean;
    evolutionStatus: string;
    evolutionDiff: ClusterEvolution | null;
    reviewAuditTrail: ClusterReview[];
}

export interface EntityClusteringReport {
    investigationId: string;
    target: string | null;
    assessmentVersion: string;
    limits: {
        maxEntities: number;
        truncated: boolean;
    };
    summary: {
        totalEntities: number;
        totalRelationships: number;
        totalClusters: number;
        filteredClusters: number;
        highConfidenceClusters: number;
        contradictedClusters: number;
        pendingReviewCount: number;
        totalEventClusters: number;
        unscheduledEventCount: number;
    };
    clusters: EntityCluster[];
    eventClustering: {
        timeWindowMinutes: number;
        totalEvents: number;
        scheduledEventCount: number;
        unscheduledEventCount: number;
        eventClusters: EventGrouping[];
        unscheduledGroup: EventGrouping | null;
    };
    aiExecution: {
        provider: string;
        model: string;
        status: string;
        fallbackUsed: boolean;
        durationMs?: number;
        errorMessage?: string | null;
    };
    generatedAt: string;
}
