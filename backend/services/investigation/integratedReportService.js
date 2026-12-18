const crypto = require("crypto");
const { redactSensitiveText } = require("./correlation/entityNormalizer");
const { buildInvestigationTimeline } = require("./investigationTimelineService");
const { getAllBeginnerGlossary } = require("./guidance/beginnerGuidanceService");

const VALID_REPORT_MODES = new Set(["beginner", "analyst"]);

function redactSecretsDeep(value, depth = 0) {
    if (depth > 8 || value === null || value === undefined) return value;
    if (typeof value === "string") {
        let s = redactSensitiveText(value);
        s = s
            .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
            .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
            .replace(/\b(sk|pk|api|tok|sec|key)[-_][A-Za-z0-9]{16,}\b/gi, "[REDACTED_KEY]")
            .replace(/(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*["']?[^\s"',;]{4,}["']?/gi, "$1=[REDACTED]");
        return s;
    }
    if (Array.isArray(value)) {
        return value.map((item) => redactSecretsDeep(item, depth + 1));
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (typeof value === "object") {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (/^(password|passwordHash|secret|token|jwt|apiKey|authorization|cookie|privateKey)$/i.test(k)) {
                out[k] = "[REDACTED]";
            } else {
                out[k] = redactSecretsDeep(v, depth + 1);
            }
        }
        return out;
    }
    return value;
}

function classifyAvailability(persistedValue, itemsArray = null) {
    if (persistedValue === null || persistedValue === undefined) {
        return "Unavailable";
    }
    if (typeof persistedValue === "object" && Object.keys(persistedValue).length === 0) {
        return "Empty";
    }
    if (Array.isArray(itemsArray) && itemsArray.length === 0) {
        return "Empty";
    }
    return "Available";
}

const { buildUnifiedIntelligenceReport } = require("../intelligence/unifiedIntelligenceService");
const { getCryptographicInventory } = require("../intelligence/quantumSecurity/quantumSecurityService");
const { assessQuantumVulnerabilities } = require("../intelligence/quantumSecurity/assessment/quantumVulnerabilityService");
const { assessPqcReadiness } = require("../intelligence/quantumSecurity/readiness/pqcReadinessService");
const { assessQuantumRisk } = require("../intelligence/quantumSecurity/risk/quantumRiskService");

function buildUnifiedReportSection(unified = null) {
    if (!unified || typeof unified !== "object") {
        return {
            availability: "Unavailable",
            overallStatus: "NOT_AVAILABLE",
            generatedAt: null,
            moduleExecution: {},
            multiToolCorrelation: null,
            mitreAttack: null,
            semanticSearch: { availability: "Unavailable", note: "Semantic search relevance is distinct from evidence confidence." },
            secondOpinionValidation: null,
            entityAndEventClustering: null,
            crossModuleFindingReferences: {},
            provenanceAndLimitations: [
                "Unified intelligence orchestration was not executed for this synchronous report call.",
            ],
        };
    }

    const mtc = unified.modules?.multiToolCorrelation;
    const mitre = unified.modules?.mitreMapping;
    const sem = unified.modules?.semanticSearch;
    const so = unified.modules?.secondOpinion;
    const clu = unified.modules?.entityClustering;

    return redactSecretsDeep({
        availability: unified.overallStatus === "SUCCESS" ? "Available" : unified.overallStatus === "PARTIAL" ? "Partial" : "Unavailable",
        overallStatus: unified.overallStatus,
        generatedAt: unified.generatedAt,
        executionDurationMs: unified.executionDurationMs,
        moduleExecution: unified.moduleExecution,
        multiToolCorrelation: mtc
            ? {
                  summary: mtc.summary,
                  correlations: (mtc.correlations || []).slice(0, 20).map((c) => ({
                      correlationId: c.correlationId,
                      correlationType: c.correlationType,
                      deterministicScore: c.deterministicScore,
                      evidenceConfidence: c.evidenceConfidence,
                      aiSemanticSimilarity: c.aiSemanticSimilarity,
                      analystReviewStatus: c.analystReviewStatus,
                      sharedIndicators: (c.sharedIndicators || []).slice(0, 6),
                  })),
              }
            : null,
        mitreAttack: mitre
            ? {
                  summary: mitre.summary,
                  mappings: (mitre.mappings || []).slice(0, 20).map((m) => ({
                      mappingId: m.mappingId,
                      techniqueId: m.techniqueId,
                      techniqueName: m.techniqueName,
                      tacticName: m.tacticName,
                      validationStatus: m.validationStatus,
                      analystValidationStatus: m.analystValidationStatus,
                      mappingConfidenceScore: m.confidence?.mappingConfidenceScore ?? null,
                      supportingEvidenceIds: (m.supportingEvidenceIds || []).slice(0, 6),
                  })),
              }
            : null,
        semanticSearch: sem
            ? {
                  availability: sem.available ? "Available" : "Unavailable",
                  status: sem.status || null,
                  indexedSample: (sem.records || []).slice(0, 10),
                  note: "Semantic search relevance is supplementary and distinct from verified evidence confidence.",
              }
            : {
                  availability: "Unavailable",
                  note: "Semantic index unavailable; no fabricated search history is included.",
              },
        secondOpinionValidation: so
            ? {
                  summary: so.summary,
                  assessments: (so.assessments || []).slice(0, 20).map((a) => ({
                      validationId: a.validationId,
                      findingId: a.findingId,
                      findingTitle: a.findingTitle,
                      verdict: a.verdict,
                      originalConfidence: a.confidenceAnalysis?.originalConfidence ?? null,
                      proposedConfidence: a.confidenceAnalysis?.proposedSecondOpinionConfidence ?? null,
                      analystReviewStatus: a.analystReviewStatus,
                      contradictoryEvidenceCount: a.xaiExplanation?.contradictoryEvidence?.length || 0,
                      unsupportedClaims: (a.xaiExplanation?.unsupportedClaims || []).slice(0, 5),
                  })),
              }
            : null,
        entityAndEventClustering: clu
            ? {
                  summary: clu.summary,
                  clusters: (clu.clusters || []).slice(0, 15).map((c) => ({
                      clusterId: c.clusterId,
                      neutralLabel: c.neutralLabel,
                      entityCount: c.entityCount,
                      relationshipCount: c.relationshipCount,
                      confidenceScore: c.confidence?.score ?? null,
                      reviewStatus: c.reviewStatus,
                  })),
                  eventClustersCount: clu.eventClustering?.eventClusters?.length || 0,
                  unscheduledEventCount: clu.eventClustering?.unscheduledEventCount || 0,
              }
            : null,
        crossModuleFindingReferences: unified.findingCrossReferenceIndex || {},
        provenanceAndLimitations: [
            ...(unified.warnings || []),
            "Original finding confidence, risk scores, MITRE confidence, Second-Opinion proposed confidence, and cluster confidence are preserved independently.",
            "AI hypotheses are strictly separated from observed facts and deterministic inferences.",
        ],
    });
}

function buildIntegratedReport(investigation = {}, options = {}) {
    const requestedMode = typeof options.mode === "string" ? options.mode.trim().toLowerCase() : "beginner";
    if (!VALID_REPORT_MODES.has(requestedMode)) {
        const err = new Error("Invalid report mode. Expected 'beginner' or 'analyst'.");
        err.statusCode = 400;
        throw err;
    }
    const mode = requestedMode;
    const isAnalyst = mode === "analyst";

    const inv = investigation && typeof investigation.toObject === "function" ? investigation.toObject() : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const target = redactSecretsDeep(inv.target || inv.domain || null);

    // A. Investigation Overview
    const objectives = Array.isArray(inv.objectives) ? inv.objectives : [];
    const completedObjectivesCount = objectives.filter((o) => Boolean(o && o.completed)).length;
    const overview = {
        investigationId: invId,
        title: redactSecretsDeep(inv.mission?.title || (target ? `OSINT Investigation: ${target}` : "OSINT Investigation")),
        description: redactSecretsDeep(inv.mission?.description || null),
        target,
        status: inv.status || null,
        investigationState: inv.investigationState || null,
        createdAt: inv.createdAt ? new Date(inv.createdAt).toISOString() : null,
        updatedAt: inv.updatedAt ? new Date(inv.updatedAt).toISOString() : null,
        objectives: objectives.map((o) => ({
            title: redactSecretsDeep(o?.title || ""),
            completed: Boolean(o?.completed),
        })),
        objectivesTotal: objectives.length,
        objectivesCompleted: completedObjectivesCount,
        progress: typeof inv.progress === "number" ? inv.progress : null,
        experienceLevel: inv.experienceLevel === "analyst" ? "analyst" : "beginner",
    };

    // B. Reconnaissance Intelligence (persisted only, never re-runs recon)
    const recon = inv.reconData && typeof inv.reconData === "object" ? inv.reconData : null;
    const reconSubmodules = {
        domain: recon?.domain && Object.keys(recon.domain).length > 0 ? "Available" : "Unavailable",
        dns: recon?.dns && Object.keys(recon.dns).length > 0 ? "Available" : recon?.domain?.ipv4 || recon?.domain?.mx ? "Available" : "Unavailable",
        ipAddresses: Array.isArray(recon?.domain?.ipv4) && recon.domain.ipv4.length > 0 ? "Available" : "Unavailable",
        subdomains: Array.isArray(recon?.domain?.subdomains) && recon.domain.subdomains.length > 0 ? "Available" : "Unavailable",
        technologies: Array.isArray(recon?.technologies) && recon.technologies.length > 0 ? "Available" : recon?.website?.technologies?.length ? "Available" : "Unavailable",
        httpHeaders: recon?.headers && (Array.isArray(recon.headers.findings) || Object.keys(recon.headers).length > 0) ? "Available" : "Unavailable",
        sslTls: recon?.ssl && Object.keys(recon.ssl).length > 0 ? "Available" : "Unavailable",
        whois: recon?.whois && Object.keys(recon.whois).length > 0 ? "Available" : "Unavailable",
    };
    const reconnaissanceIntelligence = {
        availability: recon ? (Object.values(reconSubmodules).includes("Available") ? "Available" : "Empty") : "Unavailable",
        scannedAt: recon?.scanMeta?.scannedAt || null,
        moduleAvailability: reconSubmodules,
        domainInfo: recon?.domain ? redactSecretsDeep(recon.domain) : null,
        dnsRecords: recon?.dns ? redactSecretsDeep(recon.dns) : null,
        ipAddresses: Array.isArray(recon?.domain?.ipv4) ? redactSecretsDeep(recon.domain.ipv4) : [],
        subdomains: Array.isArray(recon?.domain?.subdomains) ? redactSecretsDeep(recon.domain.subdomains) : [],
        technologies: redactSecretsDeep(recon?.technologies || recon?.website?.technologies || []),
        securityHeaders: recon?.headers ? redactSecretsDeep(recon.headers) : null,
        sslTls: recon?.ssl ? redactSecretsDeep(recon.ssl) : null,
        whois: recon?.whois ? redactSecretsDeep(recon.whois) : null,
        rawFindingsCount: Array.isArray(recon?.findings) ? recon.findings.length : 0,
    };

    // C. Discovered Entities & D. Correlated Relationships (persisted only)
    const corr = inv.osintCorrelation && typeof inv.osintCorrelation === "object" ? inv.osintCorrelation : null;
    const rawEntities = Array.isArray(corr?.entities) ? corr.entities : [];
    const rawRelationships = Array.isArray(corr?.relationships) ? corr.relationships : [];
    const reviewsMap = inv.relationshipReviews && typeof inv.relationshipReviews === "object" ? inv.relationshipReviews : {};

    const gen = inv.generatedFindings && typeof inv.generatedFindings === "object" ? inv.generatedFindings : null;
    const rawFindings = Array.isArray(gen?.findings) ? gen.findings : [];
    const rawEvidenceCatalog = Array.isArray(gen?.evidenceCatalog) ? gen.evidenceCatalog : [];
    const evidenceValidation = gen?.evidenceValidation || null;

    const discoveredEntities = {
        availability: classifyAvailability(corr, rawEntities),
        totalCount: rawEntities.length,
        entities: rawEntities.map((ent) => {
            const relatedFindingIds = rawFindings
                .filter((f) => Array.isArray(f.supportingEntities) && f.supportingEntities.includes(ent.id))
                .map((f) => f.findingId || f.id);
            const relatedRelationshipIds = rawRelationships
                .filter((r) => r.sourceId === ent.id || r.targetId === ent.id)
                .map((r) => r.id);
            return {
                id: ent.id,
                type: ent.type || "Entity",
                value: redactSecretsDeep(ent.value || ent.label || ent.id),
                sources: redactSecretsDeep(Array.isArray(ent.sources) ? ent.sources : []),
                discoveryContext: redactSecretsDeep(ent.attributes || {}),
                confidence: typeof ent.confidence === "number" ? ent.confidence : null,
                relatedFindings: relatedFindingIds,
                relatedRelationships: relatedRelationshipIds,
            };
        }),
    };

    const correlatedRelationships = {
        availability: classifyAvailability(corr, rawRelationships),
        totalCount: rawRelationships.length,
        relationships: rawRelationships.map((rel) => {
            const rev = reviewsMap[rel.id] && typeof reviewsMap[rel.id] === "object" ? reviewsMap[rel.id] : null;
            const isDirect = rel.directObservation !== false;
            return {
                id: rel.id,
                sourceEntity: redactSecretsDeep(rel.sourceValue || rel.sourceId),
                targetEntity: redactSecretsDeep(rel.targetValue || rel.targetId),
                relationshipType: rel.type,
                confidence: typeof rel.confidence === "number" ? rel.confidence : null,
                confidenceLabel: rel.confidenceLabel || null,
                classification: isDirect ? "Observed Direct Correlation" : "Machine-Inferred Relationship",
                directObservation: isDirect,
                supportingEvidence: redactSecretsDeep(Array.isArray(rel.evidences) ? rel.evidences : []),
                conflictingEvidence: redactSecretsDeep(Array.isArray(rel.conflictingEvidence) ? rel.conflictingEvidence : []),
                reviewStatus: rev?.status || "Unreviewed",
                reviewAuditTrail: redactSecretsDeep(Array.isArray(rev?.auditTrail) ? rev.auditTrail : []),
                explanation: redactSecretsDeep(rel.explanation || null),
            };
        }),
    };

    // E. Security Findings (persisted only, scores preserved)
    const securityFindings = {
        availability: classifyAvailability(gen, rawFindings),
        totalCount: rawFindings.length,
        findings: rawFindings.map((f) => ({
            findingId: f.findingId || f.id,
            title: redactSecretsDeep(f.title),
            description: redactSecretsDeep(f.description || ""),
            severity: f.severity || "Info",
            category: f.category || "General",
            confidence: typeof f.confidence === "number" ? f.confidence : null,
            confidenceLabel: f.confidenceLabel || null,
            validationStatus: f.validationStatus || f.validation?.validationStatus || "unvalidated",
            deduplication: f.deduplication ? redactSecretsDeep(f.deduplication) : null,
            supportingEvidence: redactSecretsDeep(Array.isArray(f.evidenceReferences) ? f.evidenceReferences : []),
            relatedEntities: Array.isArray(f.supportingEntities) ? f.supportingEntities : [],
            recommendations: redactSecretsDeep(Array.isArray(f.recommendations) ? f.recommendations : []),
            plainLanguageSignificance: isAnalyst
                ? null
                : `This ${String(f.severity || "Info").toLowerCase()} finding affects ${target || "the target"} and should be verified against its linked evidence.`,
        })),
    };

    // F. Evidence and Validation
    const manualEvidence = Array.isArray(inv.evidence) ? inv.evidence : [];
    const combinedEvidence = [
        ...rawEvidenceCatalog.map((ev) => ({
            evidenceId: ev.evidenceId || ev.id || null,
            evidenceType: ev.sourceType || "osint_evidence",
            source: redactSecretsDeep(ev.sourceModule || "Evidence Linking"),
            originalReference: redactSecretsDeep(ev.originalReference || ev.description || ""),
            collectedAt: ev.collectedAt || null,
            validationStatus: ev.verificationStatus || "Unverified",
            relatedFindings: Array.isArray(ev.findingIds) ? ev.findingIds : ev.findingId ? [ev.findingId] : [],
            provenance: redactSecretsDeep(ev.description || ev.originalReference || ""),
        })),
        ...manualEvidence.map((ev) => ({
            evidenceId: ev.id || null,
            evidenceType: "manual_analyst_evidence",
            source: redactSecretsDeep(ev.source || "Analyst"),
            originalReference: redactSecretsDeep(ev.title || ""),
            collectedAt: ev.collectedAt || ev.createdAt || null,
            validationStatus: "Analyst Recorded",
            relatedFindings: ev.findingId ? [ev.findingId] : [],
            provenance: redactSecretsDeep(ev.description || ""),
        })),
    ];
    const evidenceAndValidation = {
        availability: combinedEvidence.length > 0 ? "Available" : gen || manualEvidence.length > 0 ? "Empty" : "Unavailable",
        totalCount: combinedEvidence.length,
        evidence: combinedEvidence,
        integrityValidation: evidenceValidation
            ? redactSecretsDeep(evidenceValidation)
            : {
                  isIntegrityValid: null,
                  note: "Evidence validation metrics unavailable until findings/evidence linking is run.",
              },
    };

    // G. Risk Assessment (never substitute default score when unassessed)
    const risk = inv.customRiskAssessment && Array.isArray(inv.customRiskAssessment.assessments) ? inv.customRiskAssessment : null;
    const riskAssessment = risk
        ? {
              availability: "Available",
              status: "assessed",
              overallRiskScore: typeof risk.summary?.overallRiskScore === "number" ? risk.summary.overallRiskScore : null,
              riskCategory: risk.summary?.overallRiskCategory || null,
              assessedAt: risk.assessedAt || null,
              scoringConfig: isAnalyst ? redactSecretsDeep(risk.scoringConfig || null) : null,
              assessments: risk.assessments.map((a) => ({
                  assessmentId: a.assessmentId,
                  title: redactSecretsDeep(a.title),
                  category: a.category,
                  riskScore: typeof a.riskScore === "number" ? a.riskScore : null,
                  riskCategory: a.riskCategory || null,
                  severity: a.severity || null,
                  exposure: a.exposureLabel || null,
                  confidence: typeof a.evidenceConfidence === "number" ? a.evidenceConfidence : null,
                  scoringFactors: isAnalyst ? redactSecretsDeep(a.calculationBreakdown || null) : null,
                  assessedAt: a.assessedAt || risk.assessedAt || null,
              })),
              plainLanguageExplanation: isAnalyst
                  ? null
                  : "Risk scores reflect how severe and exposed each verified issue is, without assuming unverified issues are confirmed exploits.",
          }
        : {
              availability: "Unassessed",
              status: "unassessed",
              overallRiskScore: null,
              riskCategory: "Unassessed",
              assessedAt: null,
              assessments: [],
              plainLanguageExplanation: isAnalyst
                  ? null
                  : "No risk assessment has been run yet. An unassessed investigation does not mean zero risk.",
          };

    // H. Attack Surface (persisted only)
    const asMap = inv.attackSurfaceMap && typeof inv.attackSurfaceMap === "object" ? inv.attackSurfaceMap : null;
    const asNodes = Array.isArray(asMap?.nodes) ? asMap.nodes : [];
    const attackSurface = {
        availability: classifyAvailability(asMap, asNodes),
        totalAssets: asNodes.length,
        assets: asNodes.map((n) => ({
            id: n.id,
            assetType: n.type || "Asset",
            assetValue: redactSecretsDeep(n.value || n.label),
            exposureStatus: n.exposureStatus || "Observed",
            riskScore: typeof n.maxRiskScore === "number" ? n.maxRiskScore : null,
            riskCategory: n.riskCategory || null,
            linkedFindings: redactSecretsDeep(Array.isArray(n.linkedFindings) ? n.linkedFindings : []),
            provenance: redactSecretsDeep(Array.isArray(n.sources) ? n.sources : []),
        })),
    };

    // I. Investigation Graph and Relationships (derived from persisted structures only)
    const graphSummary = {
        availability: corr || gen ? "Available" : "Unavailable",
        entityNodesCount: rawEntities.length,
        findingNodesCount: rawFindings.length,
        evidenceNodesCount: rawEvidenceCatalog.length,
        relationshipEdgesCount: rawRelationships.length,
        reviewCounts: {
            reviewed: correlatedRelationships.relationships.filter((r) => r.reviewStatus === "Reviewed").length,
            disputed: correlatedRelationships.relationships.filter((r) => r.reviewStatus === "Disputed").length,
            unreviewed: correlatedRelationships.relationships.filter((r) => r.reviewStatus === "Unreviewed").length,
        },
    };

    // J. Investigation Timeline (read-only over persisted timestamps)
    const timelineResult = buildInvestigationTimeline(inv);
    const timelineEvents = Array.isArray(timelineResult?.events) ? timelineResult.events : [];
    const investigationTimeline = {
        availability: timelineEvents.length > 0 ? "Available" : "Empty",
        totalEvents: timelineEvents.length,
        events: timelineEvents.map((ev) => ({
            id: ev.id,
            timestamp: ev.timestamp,
            timestampKind: ev.timestampKind,
            timestampAvailable: ev.timestampAvailable,
            category: ev.category,
            title: redactSecretsDeep(ev.title),
            description: redactSecretsDeep(ev.description),
            sourceModule: ev.sourceModule,
        })),
    };

    // K. Investigation Guidance and Progress (persisted guidanceState only)
    const activePath = inv.guidanceState?.activePath || null;
    const pathSteps = Array.isArray(activePath?.steps) ? activePath.steps : [];
    const investigationGuidanceAndProgress = {
        availability: activePath ? (pathSteps.length > 0 ? "Available" : "Empty") : "Unavailable",
        summary: activePath?.summary || null,
        recommendedNextAction: activePath?.nextStepRecommendations
            ? redactSecretsDeep(activePath.nextStepRecommendations)
            : null,
        alternativePaths: redactSecretsDeep(Array.isArray(activePath?.alternativePaths) ? activePath.alternativePaths : []),
        steps: pathSteps.map((s) => ({
            stepId: s.stepId,
            title: redactSecretsDeep(s.title),
            status: s.status,
            priority: s.priority,
            targetModule: s.targetModule,
            prerequisites: Array.isArray(s.prerequisites) ? s.prerequisites : [],
            blockedReason: s.blockedReason ? redactSecretsDeep(s.blockedReason) : null,
            explanation: isAnalyst ? redactSecretsDeep(s.rationale) : redactSecretsDeep(s.rationale),
        })),
    };

    // L. Limitations and Data Completeness
    const sectionAvailability = {
        overview: "Available",
        reconnaissance: reconnaissanceIntelligence.availability,
        discoveredEntities: discoveredEntities.availability,
        correlatedRelationships: correlatedRelationships.availability,
        securityFindings: securityFindings.availability,
        evidenceAndValidation: evidenceAndValidation.availability,
        riskAssessment: riskAssessment.availability,
        attackSurface: attackSurface.availability,
        investigationGraph: graphSummary.availability,
        investigationTimeline: investigationTimeline.availability,
        guidanceAndProgress: investigationGuidanceAndProgress.availability,
    };

    const missingReasons = [];
    if (reconnaissanceIntelligence.availability !== "Available") missingReasons.push("Reconnaissance modules have not been fully populated.");
    if (discoveredEntities.availability === "Unavailable") missingReasons.push("OSINT Correlation Engine has not been run yet.");
    if (securityFindings.availability === "Unavailable") missingReasons.push("Correlated Findings Engine has not been run yet.");
    if (riskAssessment.availability === "Unassessed") missingReasons.push("Custom Risk Scoring Engine has not been run; unassessed investigations are never assigned a default score.");
    if (attackSurface.availability === "Unavailable") missingReasons.push("Attack Surface Map has not been persisted yet.");

    const limitationsAndCompleteness = {
        sectionAvailability,
        missingDataReasons: missingReasons,
        limitations: [
            "Report consolidates only persisted investigation records without re-running reconnaissance, correlation, or risk engines.",
            "Observed facts are strictly separated from machine-inferred relationships and AI-generated explanations.",
            ...(isAnalyst
                ? ["Technical risk/confidence scores preserve original deterministic outputs and reflect passive OSINT scope limitations."]
                : ["Beginner Mode summarizes technical concepts in plain language without altering any scores or evidence."]),
        ],
        ...(mode === "beginner" ? { beginnerGlossary: getAllBeginnerGlossary() } : {}),
    };

    // Fact Classification & Trustworthiness
    const factClassification = {
        observedFacts: [
            ...combinedEvidence.map((e) => ({ type: "evidence", id: e.evidenceId, summary: e.originalReference, source: e.source })),
            ...correlatedRelationships.relationships
                .filter((r) => r.directObservation)
                .map((r) => ({ type: "direct_relationship", id: r.id, summary: `${r.sourceEntity} [${r.relationshipType}] ${r.targetEntity}` })),
        ],
        inferredRelationships: correlatedRelationships.relationships
            .filter((r) => !r.directObservation)
            .map((r) => ({ id: r.id, summary: `${r.sourceEntity} [${r.relationshipType}] ${r.targetEntity}`, reviewStatus: r.reviewStatus, confidence: r.confidence })),
        aiGeneratedExplanations: inv.report?.executiveSummary
            ? [{ source: "Legacy AI Report", text: redactSecretsDeep(inv.report.executiveSummary) }]
            : [],
        analystObservations: manualEvidence.map((ev) => ({
            id: ev.id || null,
            title: redactSecretsDeep(ev.title || ""),
            description: redactSecretsDeep(ev.description || ""),
        })),
    };

    let quantumSecuritySection = { availability: "Unavailable" };
    try {
        const qInv = getCryptographicInventory(inv);
        const qVuln = assessQuantumVulnerabilities(inv, { inventory: qInv });
        const qReady = assessPqcReadiness(inv, { inventory: qInv, vulnerabilities: qVuln });
        const qRisk = assessQuantumRisk(inv, { inventory: qInv, vulnerabilities: qVuln, readiness: qReady });
        quantumSecuritySection = {
            availability: qInv.inventoryStatus === "NOT_AVAILABLE" ? "Unavailable" : "Available",
            inventoryStatus: qInv.inventoryStatus,
            tlsVersion: qInv.tlsVersion,
            cipherSuite: qInv.cipherSuite,
            totalObservations: qInv.observations.length,
            vulnerableCount: qVuln.countsByStatus.QUANTUM_VULNERABLE,
            pqcCount: qInv.algorithmClassifications.postQuantumCount,
            readinessStatus: qReady.readinessStatus,
            readinessScore: qReady.readinessScore,
            riskLevel: qRisk.riskLevel,
            overallQuantumRisk: qRisk.dimensions.overallQuantumRisk,
            hndlLevel: qRisk.hndlExposure.level,
            topRoadmap: (qRisk.migrationRoadmap || []).slice(0, 5),
        };
    } catch {
        quantumSecuritySection = { availability: "Unavailable" };
    }

    const reportPayload = {
        schemaVersion: "1.0.0",
        mode,
        generatedAt: options.generatedAt || overview.updatedAt || overview.createdAt || null,
        overview,
        reconnaissanceIntelligence,
        discoveredEntities,
        correlatedRelationships,
        securityFindings,
        evidenceAndValidation,
        riskAssessment,
        attackSurface,
        investigationGraph: graphSummary,
        investigationTimeline,
        guidanceAndProgress: investigationGuidanceAndProgress,
        limitationsAndCompleteness,
        factClassification,
        unifiedIntelligence: buildUnifiedReportSection(options.unifiedIntelligence || null),
        quantumSecurity: quantumSecuritySection,
    };

    reportPayload.deterministicHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(reportPayload))
        .digest("hex")
        .slice(0, 16);

    return reportPayload;
}

async function buildIntegratedReportWithUnifiedIntelligence(investigation = {}, options = {}) {
    let unified = options.unifiedIntelligence || null;
    if (!unified) {
        try {
            unified = await buildUnifiedIntelligenceReport(investigation, { useAi: false });
        } catch {
            unified = null;
        }
    }
    return buildIntegratedReport(investigation, { ...options, unifiedIntelligence: unified });
}

module.exports = {
    buildIntegratedReport,
    buildIntegratedReportWithUnifiedIntelligence,
    buildUnifiedReportSection,
    redactSecretsDeep,
    VALID_REPORT_MODES,
};
