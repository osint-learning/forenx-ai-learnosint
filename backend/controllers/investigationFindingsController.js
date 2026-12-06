const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const { buildAttackSurfaceMap } = require("../services/investigation/attackSurfaceService");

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

// @desc    Generate advanced correlated findings & attack surface map
// @route   POST /api/investigations/:id/generate-findings
// @access  Private
const generateFindingsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);

        if (!investigation.osintCorrelation || !Array.isArray(investigation.osintCorrelation.entities)) {
            investigation.osintCorrelation = runInvestigationCorrelation(investigation.toObject());
            investigation.markModified("osintCorrelation");
        }

        const invObj = investigation.toObject();
        const report = generateCorrelatedFindingsReport(invObj);
        const attackSurface = buildAttackSurfaceMap({ ...invObj, generatedFindings: report });

        investigation.generatedFindings = report;
        investigation.attackSurfaceMap = attackSurface;
        investigation.markModified("generatedFindings");
        investigation.markModified("attackSurfaceMap");
        await investigation.save();

        res.json({
            success: true,
            data: report,
            attackSurface,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to generate correlated findings",
        });
    }
});

// @desc    Get correlated findings (supports category & severity query filters)
// @route   GET /api/investigations/:id/correlated-findings
// @access  Private
const getAdvancedCorrelatedFindings = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let report = investigation.generatedFindings;
        if (!report || !Array.isArray(report.findings)) {
            report = generateCorrelatedFindingsReport(investigation.toObject());
            investigation.generatedFindings = report;
            investigation.markModified("generatedFindings");
            await investigation.save();
        }

        let findings = report.findings;
        if (req.query.category && req.query.category !== "All") {
            const catLower = String(req.query.category).toLowerCase();
            findings = findings.filter((f) => String(f.category || "").toLowerCase() === catLower);
        }
        if (req.query.severity && req.query.severity !== "All") {
            const sevLower = String(req.query.severity).toLowerCase();
            findings = findings.filter((f) => String(f.severity || "").toLowerCase() === sevLower);
        }

        res.json({
            success: true,
            count: findings.length,
            summary: report.summary,
            generatedAt: report.generatedAt,
            data: findings,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlated findings",
        });
    }
});

// @desc    Get single correlated finding by findingId
// @route   GET /api/investigations/:id/correlated-findings/:findingId
// @access  Private
const getCorrelatedFindingById = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report =
            investigation.generatedFindings && Array.isArray(investigation.generatedFindings.findings)
                ? investigation.generatedFindings
                : generateCorrelatedFindingsReport(investigation.toObject());

        const item = report.findings.find((f) => f.findingId === req.params.findingId);
        if (!item) {
            return res.status(404).json({ success: false, message: "Correlated finding not found" });
        }
        res.json({ success: true, data: item });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlated finding",
        });
    }
});

// @desc    Get attack surface graph for an investigation
// @route   GET /api/investigations/:id/attack-surface
// @access  Private
const getAttackSurfaceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const entityTypes = req.query.entityTypes
            ? String(req.query.entityTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];
        const relationshipTypes = req.query.relationshipTypes
            ? String(req.query.relationshipTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];

        const data = buildAttackSurfaceMap(investigation.toObject(), {
            entityTypes,
            relationshipTypes,
        });

        if (entityTypes.length === 0 && relationshipTypes.length === 0) {
            investigation.attackSurfaceMap = data;
            investigation.markModified("attackSurfaceMap");
            await investigation.save();
        }

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve attack surface map",
        });
    }
});

module.exports = {
    generateFindingsEndpoint,
    getAdvancedCorrelatedFindings,
    getCorrelatedFindingById,
    getAttackSurfaceEndpoint,
};
