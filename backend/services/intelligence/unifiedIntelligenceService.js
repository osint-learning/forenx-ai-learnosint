const crypto = require("crypto");
const mongoose = require("mongoose");
const InvestigationSemanticRecord = require("../../models/InvestigationSemanticRecord");
const { normalizeInvestigationIntelligence } = require("./intelligenceNormalizer");
const { buildProvenance } = require("./provenanceService");
const { buildInvestigationContextFromDoc } = require("./intelligenceContextManager");
const { detectContradictions } = require("./correlation/contradictionDetector");
const { buildMultiToolCorrelationReport } = require("./correlation/multiToolCorrelationService");
const { buildMitreMappingReport } = require("./mitre/mitreMappingService");
const { getSemanticIndexStatus } = require("./search/semanticIndexService");
const { evaluateSecondOpinion } = require("./secondOpinion/secondOpinionService");
const { buildEntityClusteringReport } = require("./clustering/entityClusteringService");
const { getCryptographicInventory } = require("./quantumSecurity/quantumSecurityService");
const { assessQuantumVulnerabilities } = require("./quantumSecurity/assessment/quantumVulnerabilityService");
const { assessPqcReadiness } = require("./quantumSecurity/readiness/pqcReadinessService");
const { assessQuantumRisk } = require("./quantumSecurity/risk/quantumRiskService");

const UNIFIED_INTELLIGENCE_VERSION = "1.0.0";
const UNIFIED_CACHE_TTL_MS = 30000;
const MAX_CACHE_ENTRIES = 40;
const MODULE_STATUS = {
    SUCCESS: "SUCCESS",
    PARTIAL: "PARTIAL",
    FAILED: "FAILED",
    NOT_AVAILABLE: "NOT_AVAILABLE",
};

const inFlightOrchestrations = new Map();
const unifiedTtlCache = new Map();

function buildUnifiedCacheKey(inv = {}, useAi = false) {
    const invId = inv._id ? String(inv._id) : "none";
    if (invId === "none") return null;
    const updated = inv.updatedAt ? new Date(inv.updatedAt).getTime() : 0;
    const reviews = inv.relationshipReviews && typeof inv.relationshipReviews === "object"
        ? inv.relationshipReviews
        : {};
    const revDigest = crypto
        .createHash("sha256")
        .update(
            Object.entries(reviews)
                .map(([k, v]) => `${k}:${v?.status || ""}:${v?.lastReviewedAt || ""}:${Array.isArray(v?.auditTrail) ? v.auditTrail.length : 0}`)
                .sort()
                .join("|")
        )
        .digest("hex")
        .slice(0, 12);
    const findingsCount = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings.length : 0;
    const evidenceCount =
        (Array.isArray(inv.generatedFindings?.evidenceCatalog) ? inv.generatedFindings.evidenceCatalog.length : 0) +
        (Array.isArray(inv.evidence) ? inv.evidence.length : 0);
    const riskTs = inv.customRiskAssessment?.assessedAt || "";
    return `${invId}:${updated}:${findingsCount}:${evidenceCount}:${riskTs}:${revDigest}:${Boolean(useAi)}`;
}

function invalidateUnifiedCache(investigationId) {
    if (!investigationId) return 0;
    const prefix = `${String(investigationId)}:`;
    let removed = 0;
    for (const key of Array.from(unifiedTtlCache.keys())) {
        if (key.startsWith(prefix)) {
            unifiedTtlCache.delete(key);
            removed++;
        }
    }
    return removed;
}

function sanitizeErrorMessage(err) {
    const raw = err?.message ? String(err.message) : "Module execution failed";
    return raw.slice(0, 220);
}

function buildFindingCrossReferenceIndex(inv = {}, moduleOutputs = {}) {
    const genFindings = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings : [];
    const fallbackFindings = genFindings.length > 0
        ? genFindings
        : [
              ...(Array.isArray(inv.identifiedFindings) ? inv.identifiedFindings : []),
              ...(Array.isArray(inv.findings) ? inv.findings : []),
              ...(Array.isArray(inv.deepFindings) ? inv.deepFindings : []),
          ];

    const index = {};
    const correlations = Array.isArray(moduleOutputs.multiToolCorrelation?.correlations)
        ? moduleOutputs.multiToolCorrelation.correlations
        : [];
    const mitreMappings = Array.isArray(moduleOutputs.mitreMapping?.mappings)
        ? moduleOutputs.mitreMapping.mappings
        : [];
    const soAssessments = Array.isArray(moduleOutputs.secondOpinion?.assessments)
        ? moduleOutputs.secondOpinion.assessments
        : [];
    const clusters = Array.isArray(moduleOutputs.entityClustering?.clusters)
        ? moduleOutputs.entityClustering.clusters
        : [];
    const eventClusters = Array.isArray(moduleOutputs.entityClustering?.eventClustering?.eventClusters)
        ? moduleOutputs.entityClustering.eventClustering.eventClusters
        : [];
    const semanticRecords = Array.isArray(moduleOutputs.semanticSearch?.records)
        ? moduleOutputs.semanticSearch.records
        : [];

    for (const f of fallbackFindings.slice(0, 50)) {
        if (!f || typeof f !== "object") continue;
        const fid = String(f.findingId || f.id || f._id || "");
        if (!fid) continue;

        const linkedCorrs = correlations
            .filter((c) => c.recordA?.findingId === fid || c.recordB?.findingId === fid || c.recordAId === fid || c.recordBId === fid)
            .slice(0, 15)
            .map((c) => ({
                module: "multiToolCorrelation",
                recordId: c.correlationId,
                relationshipType: c.correlationType || "cross_tool_correlation",
                deterministicScore: c.deterministicScore ?? null,
                evidenceConfidence: c.evidenceConfidence ?? null,
                aiSemanticSimilarity: c.aiSemanticSimilarity ?? null,
                status: c.analystReviewStatus || "Pending Review",
                classification: c.isSemanticOnly ? "SEMANTIC_SUGGESTION" : "DETERMINISTIC_INFERENCE",
                evidenceReferences: (c.sharedIndicators || []).slice(0, 8),
            }));

        const linkedMitre = mitreMappings
            .filter((m) => Array.isArray(m.supportingFindings) && m.supportingFindings.some((sf) => sf.findingId === fid || sf.recordId === fid))
            .slice(0, 15)
            .map((m) => ({
                module: "mitreMapping",
                recordId: m.mappingId || m.techniqueId,
                techniqueId: m.techniqueId,
                techniqueName: m.techniqueName,
                tacticName: m.tacticName,
                relationshipType: "mapped_technique",
                moduleConfidence: m.confidence?.mappingConfidenceScore ?? null,
                status: m.analystValidationStatus || m.validationStatus || "Suggested",
                classification: m.sourceType === "ai_assisted" ? "AI_HYPOTHESIS" : "DETERMINISTIC_INFERENCE",
                evidenceReferences: (m.supportingEvidenceIds || []).slice(0, 8),
            }));

        const soMatch = soAssessments.find((a) => a.findingId === fid) || null;
        const secondOpinionRef = soMatch
            ? {
                  module: "secondOpinion",
                  recordId: soMatch.validationId,
                  verdict: soMatch.verdict,
                  originalConfidence: soMatch.confidenceAnalysis?.originalConfidence ?? null,
                  proposedConfidence: soMatch.confidenceAnalysis?.proposedSecondOpinionConfidence ?? null,
                  status: soMatch.analystReviewStatus || "Pending Review",
                  contradictoryEvidenceCount: soMatch.xaiExplanation?.contradictoryEvidence?.length || 0,
                  evidenceReferences: (soMatch.xaiExplanation?.supportingEvidence || []).map((e) => e.evidenceId).filter(Boolean).slice(0, 10),
              }
            : null;

        const linkedClusters = clusters
            .filter((c) => Array.isArray(c.memberIds) && c.memberIds.includes(fid))
            .slice(0, 10)
            .map((c) => ({
                module: "entityClustering",
                recordId: c.clusterId,
                neutralLabel: c.neutralLabel,
                relationshipType: "cluster_member",
                moduleConfidence: c.confidence?.score ?? null,
                status: c.reviewStatus || "Pending Review",
                entityCount: c.entityCount,
            }));

        const linkedEvents = eventClusters
            .filter((ec) => Array.isArray(ec.sharedAnchors) && ec.sharedAnchors.some((a) => a.includes(fid.toLowerCase())))
            .slice(0, 10)
            .map((ec) => ({
                module: "eventClustering",
                recordId: ec.eventClusterId,
                neutralLabel: ec.neutralLabel,
                eventCount: ec.eventCount,
            }));

        const linkedSemantic = semanticRecords
            .filter((sr) => sr.recordId === fid || String(sr.recordId || "").includes(fid))
            .slice(0, 5)
            .map((sr) => ({
                module: "semanticSearch",
                recordId: sr.recordId,
                recordType: sr.recordType,
                title: sr.title,
                classification: "SEMANTIC_SUGGESTION",
            }));

        const supportingEv = Array.isArray(f.linkedEvidence)
            ? f.linkedEvidence.filter((e) => e?.verificationStatus !== "Conflicting").map((e) => e.evidenceId || e.description).filter(Boolean)
            : [];
        const conflictingEv = Array.isArray(f.linkedEvidence)
            ? f.linkedEvidence.filter((e) => e?.verificationStatus === "Conflicting").map((e) => e.evidenceId || e.description).filter(Boolean)
            : [];

        index[fid] = {
            findingId: fid,
            title: f.title || "Untitled Finding",
            severity: f.severity || null,
            originalConfidence: Number.isFinite(Number(f.confidence)) ? Number(f.confidence) : null,
            correlations: linkedCorrs,
            mitreTechniques: linkedMitre,
            secondOpinion: secondOpinionRef,
            entityClusters: linkedClusters,
            eventClusters: linkedEvents,
            semanticRecords: linkedSemantic,
            supportingEvidence: Array.from(new Set(supportingEv)).slice(0, 15),
            contradictoryEvidence: Array.from(new Set(conflictingEv)).slice(0, 10),
            provenance: buildProvenance({
                sourceModule: (Array.isArray(f.sourceModules) && f.sourceModules[0]) || f.source || "Correlated Findings",
                originalRecordId: fid,
                investigationId: inv._id ? String(inv._id) : null,
                collectedAt: f.createdAt || null,
                originalConfidence: Number.isFinite(Number(f.confidence)) ? Number(f.confidence) : null,
            }),
        };
    }

    return index;
}

/**
 * Orchestrate all five read-only Advanced Intelligence systems for an owned
 * investigation, preserving individual module scores, review namespaces, and
 * partial results on individual module failures.
 */
async function buildUnifiedIntelligenceReport(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : "none";
    const useAi = Boolean(options.useAi);
    const dedupKey = `${invId}:${useAi}:${Boolean(options.forceRefresh)}`;
    const cacheKey = !options.forceRefresh && !options.services && !options.askFn
        ? buildUnifiedCacheKey(inv, useAi)
        : null;

    if (cacheKey && unifiedTtlCache.has(cacheKey)) {
        const cached = unifiedTtlCache.get(cacheKey);
        if (Date.now() - cached.storedAt < UNIFIED_CACHE_TTL_MS) {
            return { ...cached.data, fromCache: true };
        }
        unifiedTtlCache.delete(cacheKey);
    }

    if (!options.bypassInFlightDedup && inFlightOrchestrations.has(dedupKey)) {
        return inFlightOrchestrations.get(dedupKey);
    }

    const runner = (async () => {
        const startedAt = Date.now();
        const warnings = [];
        const errors = [];

        // Shared Phase 1 context computed once (read-only)
        const baseContext = buildInvestigationContextFromDoc(inv, { limit: 50, offset: 0 });
        const normalized = normalizeInvestigationIntelligence(inv);
        const sharedContradictions = detectContradictions(normalized.records || []);

        const deterministicAskFn = async () => ({ success: false, message: "Deterministic mode (useAi=false)" });
        const askFn = useAi ? options.askFn : (options.askFn || deterministicAskFn);

        const svc = options.services || {};
        const runMtc = svc.multiToolCorrelation || ((doc) => buildMultiToolCorrelationReport(doc, {
            useAiExplanations: useAi,
            askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        }));
        const runMitre = svc.mitreMapping || ((doc) => buildMitreMappingReport(doc, {
            useAiExplanations: useAi,
            askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        }));
        const runSecondOpinion = svc.secondOpinion || ((doc) => evaluateSecondOpinion(doc, {
            useAi,
            includeSemanticSearch: false,
            askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        }));
        const runClustering = svc.entityClustering || ((doc) => buildEntityClusteringReport(doc, {
            useAi,
            askFn,
            skipCache: options.skipCache,
            timeoutMs: options.timeoutMs,
        }));
        const runSemanticStatus = svc.semanticSearch || (async (doc) => {
            if (!doc._id || !mongoose.Types.ObjectId.isValid(doc._id) || mongoose.connection.readyState !== 1) {
                return { available: false, reason: "Database semantic index unavailable in current context." };
            }
            const [status, records] = await Promise.all([
                getSemanticIndexStatus(doc._id),
                InvestigationSemanticRecord.find({ investigationId: doc._id })
                    .select("recordId recordType title entities metadata indexedAt")
                    .sort({ indexedAt: -1 })
                    .limit(50)
                    .lean(),
            ]);
            return { available: true, status, records };
        });

        const tasks = [
            { key: "multiToolCorrelation", fn: () => runMtc(inv) },
            { key: "mitreMapping", fn: () => runMitre(inv) },
            { key: "semanticSearch", fn: () => runSemanticStatus(inv) },
            { key: "secondOpinion", fn: () => runSecondOpinion(inv) },
            { key: "entityClustering", fn: () => runClustering(inv) },
        ];

        const moduleDurations = {};
        const settled = await Promise.allSettled(
            tasks.map(async (t) => {
                const t0 = Date.now();
                const value = await t.fn();
                moduleDurations[t.key] = Date.now() - t0;
                return { key: t.key, value };
            })
        );

        const moduleExecution = {};
        const moduleResults = {};
        let successCount = 0;
        let failedCount = 0;
        let notAvailableCount = 0;

        settled.forEach((outcome, idx) => {
            const key = tasks[idx].key;
            if (outcome.status === "fulfilled") {
                const val = outcome.value.value;
                if (key === "semanticSearch" && val && val.available === false) {
                    moduleExecution[key] = { status: MODULE_STATUS.NOT_AVAILABLE, durationMs: moduleDurations[key] ?? 0, reason: val.reason };
                    moduleResults[key] = null;
                    notAvailableCount++;
                    warnings.push(`semanticSearch: ${val.reason}`);
                } else {
                    moduleExecution[key] = { status: MODULE_STATUS.SUCCESS, durationMs: moduleDurations[key] ?? 0 };
                    moduleResults[key] = val;
                    successCount++;
                }
            } else {
                const msg = sanitizeErrorMessage(outcome.reason);
                moduleExecution[key] = { status: MODULE_STATUS.FAILED, durationMs: 0, error: msg };
                moduleResults[key] = null;
                failedCount++;
                errors.push({ module: key, message: msg });
            }
        });

        let overallStatus = MODULE_STATUS.SUCCESS;
        if (successCount === 0 && failedCount > 0) overallStatus = MODULE_STATUS.FAILED;
        else if (successCount === 0 && notAvailableCount > 0) overallStatus = MODULE_STATUS.NOT_AVAILABLE;
        else if (failedCount > 0 || notAvailableCount > 0) overallStatus = MODULE_STATUS.PARTIAL;

        const findingCrossReferenceIndex = buildFindingCrossReferenceIndex(inv, moduleResults);
        let quantumSummary = null;
        try {
            const qInv = getCryptographicInventory(inv);
            const qVuln = assessQuantumVulnerabilities(inv, { inventory: qInv });
            const qReady = assessPqcReadiness(inv, { inventory: qInv, vulnerabilities: qVuln });
            const qRisk = assessQuantumRisk(inv, { inventory: qInv, vulnerabilities: qVuln, readiness: qReady });
            quantumSummary = {
                inventoryStatus: qInv.inventoryStatus,
                totalObservations: qInv.observations.length,
                vulnerableCount: qVuln.countsByStatus.QUANTUM_VULNERABLE,
                pqcCount: qInv.algorithmClassifications.postQuantumCount,
                readinessStatus: qReady.readinessStatus,
                readinessScore: qReady.readinessScore,
                riskLevel: qRisk.riskLevel,
                overallQuantumRisk: qRisk.dimensions.overallQuantumRisk,
                hndlLevel: qRisk.hndlExposure.level,
            };
        } catch {
            quantumSummary = null;
        }

        const result = {
            unifiedVersion: UNIFIED_INTELLIGENCE_VERSION,
            investigationId: invId === "none" ? null : invId,
            target: inv.target || inv.domain || null,
            generatedAt: new Date().toISOString(),
            fromCache: false,
            overallStatus,
            executionDurationMs: Date.now() - startedAt,
            aiMetadata: {
                useAiRequested: useAi,
                mode: useAi ? "ai_assisted" : "deterministic",
                chatModel: useAi ? (process.env.OLLAMA_MODEL || "qwen3:4b") : "none",
                embeddingModel: process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text",
            },
            moduleExecution,
            summaries: {
                baseContextAvailability: baseContext.moduleAvailability,
                sharedContradictionsCount: sharedContradictions.length,
                multiToolCorrelation: moduleResults.multiToolCorrelation?.summary || null,
                mitreMapping: moduleResults.mitreMapping?.summary || null,
                semanticSearch: moduleResults.semanticSearch?.status || null,
                secondOpinion: moduleResults.secondOpinion?.summary || null,
                entityClustering: moduleResults.entityClustering?.summary || null,
                quantumSecurity: quantumSummary,
            },
            modules: {
                multiToolCorrelation: moduleResults.multiToolCorrelation || null,
                mitreMapping: moduleResults.mitreMapping || null,
                semanticSearch: moduleResults.semanticSearch || null,
                secondOpinion: moduleResults.secondOpinion || null,
                entityClustering: moduleResults.entityClustering || null,
            },
            findingCrossReferenceIndex,
            warnings,
            errors,
            provenance: buildProvenance({
                sourceModule: "Unified Intelligence Orchestrator",
                originalRecordId: invId === "none" ? null : invId,
                investigationId: invId === "none" ? null : invId,
                userId: inv.user ? String(inv.user) : null,
                collectedAt: inv.updatedAt || inv.createdAt || null,
                sourceTarget: inv.target || inv.domain || null,
            }),
        };
        if (cacheKey && overallStatus !== MODULE_STATUS.FAILED) {
            if (unifiedTtlCache.size >= MAX_CACHE_ENTRIES) {
                const oldest = unifiedTtlCache.keys().next().value;
                unifiedTtlCache.delete(oldest);
            }
            unifiedTtlCache.set(cacheKey, { storedAt: Date.now(), data: result });
        }
        return result;
    })();

    inFlightOrchestrations.set(dedupKey, runner);
    try {
        return await runner;
    } finally {
        inFlightOrchestrations.delete(dedupKey);
    }
}

/**
 * Lightweight status endpoint helper that inspects persisted review namespaces,
 * module availability, and semantic index status without running full orchestration.
 */
async function getUnifiedIntelligenceStatus(investigation = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const reviews = inv.relationshipReviews && typeof inv.relationshipReviews === "object" ? inv.relationshipReviews : {};
    const keys = Object.keys(reviews);

    let semanticStatus = null;
    if (inv._id && mongoose.Types.ObjectId.isValid(inv._id) && mongoose.connection.readyState === 1) {
        try {
            semanticStatus = await getSemanticIndexStatus(inv._id);
        } catch {
            semanticStatus = null;
        }
    }

    return {
        unifiedVersion: UNIFIED_INTELLIGENCE_VERSION,
        investigationId: invId,
        target: inv.target || inv.domain || null,
        baseContextAvailability: buildInvestigationContextFromDoc(inv).moduleAvailability,
        reviewNamespaceCounts: {
            relationship: keys.filter((k) => k.startsWith("rel_")).length,
            multiToolCorrelation: keys.filter((k) => k.startsWith("mtc:")).length,
            mitreMapping: keys.filter((k) => k.startsWith("mitre:")).length,
            secondOpinion: keys.filter((k) => k.startsWith("secondopinion:")).length,
            entityCluster: keys.filter((k) => k.startsWith("cluster:")).length,
        },
        semanticIndex: semanticStatus,
        checkedAt: new Date().toISOString(),
    };
}

module.exports = {
    UNIFIED_INTELLIGENCE_VERSION,
    MODULE_STATUS,
    buildUnifiedCacheKey,
    invalidateUnifiedCache,
    buildFindingCrossReferenceIndex,
    buildUnifiedIntelligenceReport,
    getUnifiedIntelligenceStatus,
};
