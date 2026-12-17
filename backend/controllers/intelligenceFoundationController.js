const asyncHandler = require("express-async-handler");
const { loadOwnedInvestigation } = require("./investigationFindingsController");
const { normalizeInvestigationIntelligence, SUPPORTED_RECORD_TYPES } = require("../services/intelligence/intelligenceNormalizer");
const { getInvestigationContext, getUserIntelligenceOverview } = require("../services/intelligence/intelligenceContextManager");
const { buildUnifiedRelationshipContracts } = require("../services/intelligence/relationshipContractService");
const { checkOllamaAvailability } = require("../services/ai/aiFoundationService");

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

module.exports = {
    getAiStatusEndpoint,
    getUserIntelligenceOverviewEndpoint,
    getNormalizedIntelligenceEndpoint,
    getInvestigationContextEndpoint,
    getInvestigationProvenanceEndpoint,
    getInvestigationValidationEndpoint,
    getIntelligenceRelationshipsEndpoint,
};
