const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");

async function loadOwnedInvestigation(id, userId) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        const err = new Error("Invalid investigation ID");
        err.statusCode = 400;
        throw err;
    }
    const investigation = await Investigation.findById(id);
    if (!investigation) {
        const err = new Error("Investigation not found");
        err.statusCode = 404;
        throw err;
    }
    if (String(investigation.user) !== String(userId)) {
        const err = new Error("Not authorized to access this investigation");
        err.statusCode = 403;
        throw err;
    }
    return investigation;
}
const { normalizeInvestigationIntelligence, SUPPORTED_RECORD_TYPES } = require("../services/intelligence/intelligenceNormalizer");
const { getInvestigationContext, getUserIntelligenceOverview } = require("../services/intelligence/intelligenceContextManager");
const { buildUnifiedRelationshipContracts } = require("../services/intelligence/relationshipContractService");
const { checkOllamaAvailability } = require("../services/ai/aiFoundationService");
const {
    buildMultiToolCorrelationReport,
    reviewMultiToolCorrelation,
} = require("../services/intelligence/correlation/multiToolCorrelationService");
const {
    getKnowledgeBaseMetadata,
    listTactics,
    listTechniques,
    getTechniqueById,
    TECH_ID_REGEX,
} = require("../services/intelligence/mitre/mitreKnowledgeBaseService");
const {
    buildMitreMappingReport,
    reviewMitreMapping,
} = require("../services/intelligence/mitre/mitreMappingService");
const {
    indexInvestigationRecords,
    getSemanticIndexStatus,
} = require("../services/intelligence/search/semanticIndexService");
const {
    searchInvestigationSemantics,
} = require("../services/intelligence/search/semanticSearchService");
const {
    buildEntityClusteringReport,
    getClusterById,
    reviewEntityCluster,
    getClusterHistory,
} = require("../services/intelligence/clustering/entityClusteringService");
const {
    buildUnifiedIntelligenceReport,
    getUnifiedIntelligenceStatus,
} = require("../services/intelligence/unifiedIntelligenceService");
const {
    getCryptographicInventory,
    detectInvestigationCryptographicAlgorithms,
    getAlgorithmRegistryCatalog,
} = require("../services/intelligence/quantumSecurity/quantumSecurityService");
const {
    evaluateSecondOpinion,
    reviewSecondOpinion,
} = require("../services/intelligence/secondOpinion/secondOpinionService");

// @desc    Check AI provider and configured model availability
// @route   GET /api/intelligence/ai/status
// @access  Private
const getAiStatusEndpoint = asyncHandler(async (req, res) => {
    const status = await checkOllamaAvailability({ timeout: 3000 });
    res.json({
        success: true,
        data: status,
    });
});

// @desc    Get bounded user-level intelligence overview
// @route   GET /api/intelligence/overview
// @access  Private
const getUserIntelligenceOverviewEndpoint = asyncHandler(async (req, res) => {
    try {
        const overview = await getUserIntelligenceOverview(req.user?._id, {
            page: req.query.page,
            limit: req.query.limit,
        });
        res.json({ success: true, data: overview });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve intelligence overview",
        });
    }
});

// @desc    Get normalized intelligence records for an owned investigation
// @route   GET /api/intelligence/investigations/:id/normalized
// @access  Private
const getNormalizedIntelligenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const recordType = req.query.recordType ? String(req.query.recordType).trim() : null;
        if (recordType && !SUPPORTED_RECORD_TYPES.includes(recordType)) {
            return res.status(400).json({
                success: false,
                message: `Invalid recordType '${recordType}'.`,
            });
        }

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const normalized = normalizeInvestigationIntelligence(investigation, { recordType });
        const start = (page - 1) * limit;
        const pagedRecords = normalized.records.slice(start, start + limit);

        res.json({
            success: true,
            data: {
                ...normalized,
                page,
                limit,
                records: pagedRecords,
            },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to normalize investigation intelligence",
        });
    }
});

// @desc    Get bounded intelligence context for an owned investigation
// @route   GET /api/intelligence/investigations/:id/context
// @access  Private
const getInvestigationContextEndpoint = asyncHandler(async (req, res) => {
    try {
        const context = await getInvestigationContext(req.params.id, req.user?._id, {
            limit: req.query.limit,
            offset: req.query.offset,
        });
        res.json({ success: true, data: context });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation context",
        });
    }
});

// @desc    Get provenance records for an owned investigation
// @route   GET /api/intelligence/investigations/:id/provenance
// @access  Private
const getInvestigationProvenanceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const recordType = req.query.recordType ? String(req.query.recordType).trim() : null;
        const normalized = normalizeInvestigationIntelligence(investigation, { recordType });
        const provenanceRecords = normalized.records.map((r) => ({
            recordId: r.recordId,
            recordType: r.recordType,
            title: r.title,
            provenance: r.provenance,
        }));

        res.json({
            success: true,
            data: {
                investigationId: normalized.investigationId,
                total: provenanceRecords.length,
                records: provenanceRecords,
            },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve provenance metadata",
        });
    }
});

// @desc    Get confidence and validation metadata for an owned investigation
// @route   GET /api/intelligence/investigations/:id/validation
// @access  Private
const getInvestigationValidationEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const recordType = req.query.recordType ? String(req.query.recordType).trim() : null;
        const normalized = normalizeInvestigationIntelligence(investigation, { recordType });
        const records = normalized.records.map((r) => ({
            recordId: r.recordId,
            recordType: r.recordType,
            title: r.title,
            confidenceValidation: r.confidenceValidation,
        }));

        res.json({
            success: true,
            data: {
                investigationId: normalized.investigationId,
                total: records.length,
                records,
            },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve validation metadata",
        });
    }
});

// @desc    Get unified intelligence relationship contracts
// @route   GET /api/intelligence/investigations/:id/relationships
// @access  Private
const getIntelligenceRelationshipsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = buildUnifiedRelationshipContracts(investigation, {
            search: req.query.search,
            entityType: req.query.entityType,
            relType: req.query.relType,
            confidenceCategory: req.query.confidenceCategory,
            observationKind: req.query.observationKind,
            reviewStatus: req.query.reviewStatus,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve relationship contracts",
        });
    }
});

// @desc    Get AI-assisted multi-tool finding correlations
// @route   GET /api/intelligence/investigations/:id/multi-tool-correlations
// @access  Private
const getMultiToolCorrelationsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildMultiToolCorrelationReport(investigation, {
            sourceTool: req.query.sourceTool,
            correlationType: req.query.correlationType,
            limit: req.query.limit,
            offset: req.query.offset,
            useAiExplanations: req.query.useAiExplanations === "true",
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve multi-tool correlations",
        });
    }
});

// @desc    Refresh AI-assisted multi-tool finding correlations
// @route   POST /api/intelligence/investigations/:id/multi-tool-correlations/refresh
// @access  Private
const refreshMultiToolCorrelationsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildMultiToolCorrelationReport(investigation, {
            sourceTool: req.body?.sourceTool || req.query.sourceTool,
            correlationType: req.body?.correlationType || req.query.correlationType,
            limit: req.body?.limit || req.query.limit,
            offset: req.body?.offset || req.query.offset,
            useAiExplanations: Boolean(req.body?.useAiExplanations),
            skipCache: true,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh multi-tool correlations",
        });
    }
});

// @desc    Review or dispute a multi-tool correlation (append-only audit trail)
// @route   POST /api/intelligence/investigations/:id/multi-tool-correlations/:correlationId/review
// @access  Private
const reviewMultiToolCorrelationEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { action, note } = req.body || {};
        const result = await reviewMultiToolCorrelation({
            investigation,
            correlationId: req.params.correlationId,
            action,
            note,
            userId: req.user?._id,
        });

        investigation.relationshipReviews = result.updatedReviews;
        investigation.markModified("relationshipReviews");
        await investigation.save();

        res.json({
            success: true,
            data: result.correlation,
            auditRecord: result.auditRecord,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to review multi-tool correlation",
        });
    }
});

// @desc    Get MITRE ATT&CK knowledge base metadata, tactics, and techniques
// @route   GET /api/intelligence/mitre/knowledge-base
// @access  Private
const getMitreKnowledgeBaseEndpoint = asyncHandler(async (req, res) => {
    const metadata = getKnowledgeBaseMetadata();
    const tactics = listTactics();
    const techniques = listTechniques({
        tactic: req.query.tactic || null,
        search: req.query.search || "",
        includeRevoked: req.query.includeRevoked === "true",
        includeDeprecated: req.query.includeDeprecated === "true",
    }).slice(0, 100);

    res.json({
        success: true,
        data: {
            metadata,
            tactics,
            techniques,
        },
    });
});

// @desc    Get official MITRE ATT&CK technique details by ID
// @route   GET /api/intelligence/mitre/techniques/:techniqueId
// @access  Private
const getMitreTechniqueByIdEndpoint = asyncHandler(async (req, res) => {
    const rawId = String(req.params.techniqueId || "").trim().toUpperCase();
    if (!TECH_ID_REGEX.test(rawId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid MITRE ATT&CK technique ID format (expected T#### or T####.###).",
        });
    }
    const technique = getTechniqueById(rawId, { allowRevoked: true, allowDeprecated: true });
    if (!technique) {
        return res.status(404).json({
            success: false,
            message: `MITRE ATT&CK technique '${rawId}' not found in knowledge base.`,
        });
    }
    res.json({ success: true, data: technique });
});

// @desc    Get MITRE ATT&CK mappings for an owned investigation
// @route   GET /api/intelligence/investigations/:id/mitre-mappings
// @access  Private
const getMitreMappingsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildMitreMappingReport(investigation, {
            tactic: req.query.tactic,
            techniqueId: req.query.techniqueId,
            validationStatus: req.query.validationStatus,
            reviewStatus: req.query.reviewStatus,
            minConfidence: req.query.minConfidence,
            hasEvidence: req.query.hasEvidence,
            useAiExplanations: req.query.useAiExplanations === "true",
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve MITRE ATT&CK mappings",
        });
    }
});

// @desc    Refresh MITRE ATT&CK mappings for an owned investigation
// @route   POST /api/intelligence/investigations/:id/mitre-mappings/refresh
// @access  Private
const refreshMitreMappingsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildMitreMappingReport(investigation, {
            tactic: req.body?.tactic || req.query.tactic,
            techniqueId: req.body?.techniqueId || req.query.techniqueId,
            validationStatus: req.body?.validationStatus || req.query.validationStatus,
            reviewStatus: req.body?.reviewStatus || req.query.reviewStatus,
            minConfidence: req.body?.minConfidence ?? req.query.minConfidence,
            hasEvidence: req.body?.hasEvidence ?? req.query.hasEvidence,
            useAiExplanations: Boolean(req.body?.useAiExplanations),
            skipCache: true,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh MITRE ATT&CK mappings",
        });
    }
});

// @desc    Review or dispute a MITRE ATT&CK mapping (append-only audit trail)
// @route   POST /api/intelligence/investigations/:id/mitre-mappings/:mappingId/review
// @access  Private
const reviewMitreMappingEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { action, note } = req.body || {};
        const result = await reviewMitreMapping({
            investigation,
            mappingId: req.params.mappingId,
            action,
            note,
            userId: req.user?._id,
        });

        investigation.relationshipReviews = result.updatedReviews;
        investigation.markModified("relationshipReviews");
        await investigation.save();

        res.json({
            success: true,
            data: result.mapping,
            auditRecord: result.auditRecord,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to review MITRE ATT&CK mapping",
        });
    }
});

// @desc    Execute AI-powered hybrid semantic search within an owned investigation
// @route   POST /api/intelligence/investigations/:id/semantic-search
// @access  Private
const semanticSearchEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const body = req.body || {};
        const result = await searchInvestigationSemantics(investigation, {
            query: body.query,
            searchType: body.searchType,
            recordType: body.recordType,
            minConfidence: body.minConfidence,
            startDate: body.startDate,
            endDate: body.endDate,
            sortBy: body.sortBy,
            limit: body.limit,
            useAiQueryInterpretation: body.useAiQueryInterpretation !== false,
        });
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Semantic search failed",
        });
    }
});

// @desc    Incrementally index investigation records for semantic search
// @route   POST /api/intelligence/investigations/:id/semantic-search/index
// @access  Private
const indexInvestigationSemanticEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const summary = await indexInvestigationRecords(investigation, { forceReindex: false });
        res.json({ success: true, data: summary });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to index investigation records",
        });
    }
});

// @desc    Force full re-index of investigation records for semantic search
// @route   POST /api/intelligence/investigations/:id/semantic-search/reindex
// @access  Private
const reindexInvestigationSemanticEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const summary = await indexInvestigationRecords(investigation, { forceReindex: true });
        res.json({ success: true, data: summary });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to re-index investigation records",
        });
    }
});

// @desc    Get semantic search indexing status for an owned investigation
// @route   GET /api/intelligence/investigations/:id/semantic-search/status
// @access  Private
const getSemanticSearchStatusEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const status = await getSemanticIndexStatus(investigation._id);
        res.json({ success: true, data: status });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to fetch semantic search status",
        });
    }
});

// @desc    Get XAI + OSINT Second-Opinion assessments and review history
// @route   GET /api/intelligence/investigations/:id/second-opinion
// @access  Private
const getSecondOpinionEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await evaluateSecondOpinion(investigation, {
            findingId: req.query.findingId,
            verdict: req.query.verdict,
            useAi: req.query.useAi === "true",
            includeSemanticSearch: req.query.includeSemanticSearch === "true",
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve second-opinion assessments",
        });
    }
});

// @desc    Run XAI + OSINT Second-Opinion validation engine
// @route   POST /api/intelligence/investigations/:id/second-opinion/evaluate
// @access  Private
const evaluateSecondOpinionEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const body = req.body || {};
        const report = await evaluateSecondOpinion(investigation, {
            findingId: body.findingId || req.query.findingId,
            verdict: body.verdict || req.query.verdict,
            useAi: Boolean(body.useAi),
            includeSemanticSearch: Boolean(body.includeSemanticSearch),
            skipCache: true,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to evaluate second-opinion validation",
        });
    }
});

// @desc    Submit analyst review on a second-opinion assessment (append-only)
// @route   POST /api/intelligence/investigations/:id/second-opinion/:findingId/review
// @access  Private
const reviewSecondOpinionEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { action, note } = req.body || {};
        const result = await reviewSecondOpinion({
            investigation,
            findingId: req.params.findingId,
            action,
            note,
            userId: req.user?._id,
        });

        investigation.relationshipReviews = result.updatedReviews;
        investigation.markModified("relationshipReviews");
        await investigation.save();

        res.json({
            success: true,
            data: result.assessment,
            auditRecord: result.auditRecord,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to save second-opinion review",
        });
    }
});

// @desc    Retrieve entity and event clusters for an owned investigation
// @route   GET /api/intelligence/investigations/:id/entity-clusters
// @access  Private
const getEntityClustersEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildEntityClusteringReport(investigation, {
            reviewStatus: req.query.reviewStatus,
            minConfidence: req.query.minConfidence,
            timeWindowMinutes: req.query.timeWindowMinutes,
            useAi: req.query.useAi === "true",
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve entity clusters",
        });
    }
});

// @desc    Generate or refresh entity and event clusters
// @route   POST /api/intelligence/investigations/:id/entity-clusters/refresh
// @access  Private
const refreshEntityClustersEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const body = req.body || {};
        const report = await buildEntityClusteringReport(investigation, {
            reviewStatus: body.reviewStatus || req.query.reviewStatus,
            minConfidence: body.minConfidence ?? req.query.minConfidence,
            timeWindowMinutes: body.timeWindowMinutes ?? req.query.timeWindowMinutes,
            useAi: Boolean(body.useAi),
            skipCache: true,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh entity clusters",
        });
    }
});

// @desc    Retrieve single cluster details
// @route   GET /api/intelligence/investigations/:id/entity-clusters/:clusterId
// @access  Private
const getEntityClusterByIdEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { cluster } = await getClusterById(investigation, req.params.clusterId, {
            useAi: req.query.useAi === "true",
        });
        res.json({ success: true, data: cluster });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve entity cluster",
        });
    }
});

// @desc    Retrieve event clusters linked to an entity cluster
// @route   GET /api/intelligence/investigations/:id/entity-clusters/:clusterId/events
// @access  Private
const getEntityClusterEventsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { cluster, report } = await getClusterById(investigation, req.params.clusterId, { useAi: false });
        const linkedIds = new Set(cluster.relatedEventClusterIds || []);
        const relatedEvents = (report.eventClustering?.eventClusters || []).filter((ec) => linkedIds.has(ec.eventClusterId));
        res.json({
            success: true,
            data: {
                clusterId: cluster.clusterId,
                relatedEventClusters: relatedEvents,
                unscheduledGroup: report.eventClustering?.unscheduledGroup || null,
            },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve cluster events",
        });
    }
});

// @desc    Submit analyst review on an entity cluster (append-only)
// @route   POST /api/intelligence/investigations/:id/entity-clusters/:clusterId/review
// @access  Private
const reviewEntityClusterEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { action, note, targetClusterId, splitGroups, relationshipIds } = req.body || {};
        const result = await reviewEntityCluster({
            investigation,
            clusterId: req.params.clusterId,
            action,
            note,
            userId: req.user?._id,
            targetClusterId,
            splitGroups,
            relationshipIds,
        });

        investigation.relationshipReviews = result.updatedReviews;
        investigation.markModified("relationshipReviews");
        await investigation.save();

        res.json({
            success: true,
            data: result.cluster,
            auditRecord: result.auditRecord,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to save cluster review",
        });
    }
});

// @desc    Retrieve append-only review history for an entity cluster
// @route   GET /api/intelligence/investigations/:id/entity-clusters/:clusterId/history
// @access  Private
const getEntityClusterHistoryEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const history = getClusterHistory(investigation, req.params.clusterId);
        res.json({ success: true, data: history });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve cluster history",
        });
    }
});

// @desc    Retrieve unified intelligence orchestration report (deterministic by default)
// @route   GET /api/intelligence/investigations/:id/unified
// @access  Private
const getUnifiedIntelligenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report = await buildUnifiedIntelligenceReport(investigation, {
            useAi: req.query.useAi === "true",
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve unified intelligence",
        });
    }
});

// @desc    Explicitly refresh unified intelligence orchestration
// @route   POST /api/intelligence/investigations/:id/unified/refresh
// @access  Private
const refreshUnifiedIntelligenceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const body = req.body || {};
        const report = await buildUnifiedIntelligenceReport(investigation, {
            useAi: Boolean(body.useAi),
            forceRefresh: true,
            skipCache: true,
        });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh unified intelligence",
        });
    }
});

// @desc    Retrieve lightweight unified intelligence status and review namespace counts
// @route   GET /api/intelligence/investigations/:id/unified/status
// @access  Private
const getUnifiedIntelligenceStatusEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const status = await getUnifiedIntelligenceStatus(investigation);
        res.json({ success: true, data: status });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve unified intelligence status",
        });
    }
});

// @desc    Retrieve Phase 1 Quantum Security cryptographic inventory for an owned investigation
// @route   GET /api/intelligence/investigations/:id/quantum-security/inventory
// @access  Private
const getCryptoInventoryEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const inventory = getCryptographicInventory(investigation);
        res.json({ success: true, data: inventory });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve cryptographic inventory",
        });
    }
});

// @desc    Run deterministic cryptographic algorithm detection on persisted Recon evidence
// @route   POST /api/intelligence/investigations/:id/quantum-security/detect
// @access  Private
const detectCryptoAlgorithmsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const detected = detectInvestigationCryptographicAlgorithms(investigation);
        res.json({ success: true, data: detected });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to detect cryptographic algorithms",
        });
    }
});

// @desc    Retrieve Quantum Security classical & post-quantum algorithm registry
// @route   GET /api/intelligence/investigations/:id/quantum-security/algorithms
// @access  Private
const getCryptoAlgorithmsEndpoint = asyncHandler(async (req, res) => {
    try {
        await loadOwnedInvestigation(req.params.id, req.user?._id);
        const catalog = getAlgorithmRegistryCatalog({
            family: req.query.family,
            classification: req.query.classification,
            q: req.query.q,
        });
        res.json({ success: true, data: catalog });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve algorithm registry",
        });
    }
});

module.exports = {
    getAiStatusEndpoint,
    getUserIntelligenceOverviewEndpoint,
    getNormalizedIntelligenceEndpoint,
    getInvestigationContextEndpoint,
    getInvestigationProvenanceEndpoint,
    getInvestigationValidationEndpoint,
    getIntelligenceRelationshipsEndpoint,
    getMultiToolCorrelationsEndpoint,
    refreshMultiToolCorrelationsEndpoint,
    reviewMultiToolCorrelationEndpoint,
    getMitreKnowledgeBaseEndpoint,
    getMitreTechniqueByIdEndpoint,
    getMitreMappingsEndpoint,
    refreshMitreMappingsEndpoint,
    reviewMitreMappingEndpoint,
    semanticSearchEndpoint,
    indexInvestigationSemanticEndpoint,
    reindexInvestigationSemanticEndpoint,
    getSemanticSearchStatusEndpoint,
    getSecondOpinionEndpoint,
    evaluateSecondOpinionEndpoint,
    reviewSecondOpinionEndpoint,
    getEntityClustersEndpoint,
    refreshEntityClustersEndpoint,
    getEntityClusterByIdEndpoint,
    getEntityClusterEventsEndpoint,
    reviewEntityClusterEndpoint,
    getEntityClusterHistoryEndpoint,
    getUnifiedIntelligenceEndpoint,
    refreshUnifiedIntelligenceEndpoint,
    getUnifiedIntelligenceStatusEndpoint,
    getCryptoInventoryEndpoint,
    detectCryptoAlgorithmsEndpoint,
    getCryptoAlgorithmsEndpoint,
};
