const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const {
    getUnifiedDashboardOverview,
    getAggregatedFindings,
    getAggregatedRisk,
    getAggregatedAttackSurface,
} = require("../services/investigation/intelligenceDashboardService");

function validateCommonQuery(query = {}) {
    const investigationId = query.investigationId ? String(query.investigationId).trim() : null;
    if (investigationId && !mongoose.Types.ObjectId.isValid(investigationId)) {
        const err = new Error("Invalid investigationId parameter");
        err.statusCode = 400;
        throw err;
    }

    let page = 1;
    if (query.page !== undefined) {
        page = Number(query.page);
        if (!Number.isInteger(page) || page < 1) {
            const err = new Error("Invalid page parameter (must be a positive integer)");
            err.statusCode = 400;
            throw err;
        }
    }

    let limit = 25;
    if (query.limit !== undefined) {
        limit = Number(query.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            const err = new Error("Invalid limit parameter (must be an integer between 1 and 100)");
            err.statusCode = 400;
            throw err;
        }
    }

    return { investigationId, page, limit };
}

function handleControllerError(res, err, fallbackMessage) {
    const status = err.statusCode || 500;
    res.status(status).json({
        success: false,
        message: status >= 500 ? fallbackMessage : err.message || fallbackMessage,
    });
}

// @desc    Get Unified Intelligence Dashboard Overview
// @route   GET /api/dashboard/overview
// @access  Private
const getDashboardOverviewEndpoint = asyncHandler(async (req, res) => {
    try {
        const { investigationId } = validateCommonQuery(req.query);
        const data = await getUnifiedDashboardOverview(req.user._id, { investigationId });
        res.json({ success: true, data });
    } catch (err) {
        handleControllerError(res, err, "Failed to load dashboard overview");
    }
});

// @desc    Get Aggregated Correlated Findings
// @route   GET /api/dashboard/findings
// @access  Private
const getDashboardFindingsEndpoint = asyncHandler(async (req, res) => {
    try {
        const { investigationId, page, limit } = validateCommonQuery(req.query);
        const confidenceMin = req.query.confidenceMin !== undefined ? Number(req.query.confidenceMin) : undefined;
        const confidenceMax = req.query.confidenceMax !== undefined ? Number(req.query.confidenceMax) : undefined;
        if (confidenceMin !== undefined && (!Number.isFinite(confidenceMin) || confidenceMin < 0 || confidenceMin > 100)) {
            return res.status(400).json({ success: false, message: "Invalid confidenceMin (0-100)" });
        }
        if (confidenceMax !== undefined && (!Number.isFinite(confidenceMax) || confidenceMax < 0 || confidenceMax > 100)) {
            return res.status(400).json({ success: false, message: "Invalid confidenceMax (0-100)" });
        }

        const data = await getAggregatedFindings(req.user._id, {
            investigationId,
            page,
            limit,
            severity: req.query.severity,
            category: req.query.category,
            validationStatus: req.query.validationStatus,
            confidenceMin,
            confidenceMax,
            search: req.query.search,
            sortBy: req.query.sortBy,
            sortOrder: req.query.sortOrder,
        });
        res.json({ success: true, data });
    } catch (err) {
        handleControllerError(res, err, "Failed to load aggregated findings");
    }
});

// @desc    Get Aggregated Risk Analytics
// @route   GET /api/dashboard/risk
// @access  Private
const getDashboardRiskEndpoint = asyncHandler(async (req, res) => {
    try {
        const { investigationId, page, limit } = validateCommonQuery(req.query);
        const data = await getAggregatedRisk(req.user._id, {
            investigationId,
            page,
            limit,
            riskLevel: req.query.riskLevel,
        });
        res.json({ success: true, data });
    } catch (err) {
        handleControllerError(res, err, "Failed to load risk analytics");
    }
});

// @desc    Get Aggregated Global Attack Surface
// @route   GET /api/dashboard/attack-surface
// @access  Private
const getDashboardAttackSurfaceEndpoint = asyncHandler(async (req, res) => {
    try {
        const { investigationId, page, limit } = validateCommonQuery(req.query);
        const data = await getAggregatedAttackSurface(req.user._id, {
            investigationId,
            page,
            limit,
            entityType: req.query.entityType,
            riskLevel: req.query.riskLevel,
            exposureStatus: req.query.exposureStatus,
            search: req.query.search,
        });
        res.json({ success: true, data });
    } catch (err) {
        handleControllerError(res, err, "Failed to load attack surface inventory");
    }
});

module.exports = {
    getDashboardOverviewEndpoint,
    getDashboardFindingsEndpoint,
    getDashboardRiskEndpoint,
    getDashboardAttackSurfaceEndpoint,
};
