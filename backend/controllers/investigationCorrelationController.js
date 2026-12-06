const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");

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

function sanitizeManualEvidence(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList
        .slice(0, 50)
        .filter((item) => item && typeof item === "object")
        .map((item) => ({
            title: typeof item.title === "string" ? item.title.slice(0, 200) : "Manual Evidence",
            description: typeof item.description === "string" ? item.description.slice(0, 1000) : "",
            value: typeof item.value === "string" ? item.value.slice(0, 500) : "",
            source: "Manual Evidence",
            evidenceData: Array.isArray(item.evidenceData)
                ? item.evidenceData.filter((x) => typeof x === "string").slice(0, 20)
                : [],
            timestamp: new Date().toISOString(),
        }));
}

// @desc    Run OSINT correlation engine on an investigation
// @route   POST /api/investigations/:id/correlate
// @access  Private
const runOsintCorrelation = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const manualEvidence = sanitizeManualEvidence(req.body?.manualEvidence);
        const result = runInvestigationCorrelation(investigation.toObject(), { manualEvidence });

        investigation.osintCorrelation = result;
        investigation.markModified("osintCorrelation");
        await investigation.save();

        res.json({
            success: true,
            data: result,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to correlate investigation",
        });
    }
});

// @desc    Get OSINT correlation graph (computes if not yet cached)
// @route   GET /api/investigations/:id/correlations
// @access  Private
const getOsintCorrelations = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let result = investigation.osintCorrelation;
        if (!result || !Array.isArray(result.entities)) {
            result = runInvestigationCorrelation(investigation.toObject());
            investigation.osintCorrelation = result;
            investigation.markModified("osintCorrelation");
            await investigation.save();
        }
        res.json({
            success: true,
            data: result,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlations",
        });
    }
});

// @desc    Get correlated OSINT findings for an investigation
// @route   GET /api/investigations/:id/correlated-findings
// @access  Private
const getOsintCorrelatedFindings = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const result =
            investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.correlatedFindings)
                ? investigation.osintCorrelation
                : runInvestigationCorrelation(investigation.toObject());

        res.json({
            success: true,
            count: result.correlatedFindings.length,
            data: result.correlatedFindings,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlated findings",
        });
    }
});

// @desc    Get normalized OSINT entities for an investigation
// @route   GET /api/investigations/:id/entities
// @access  Private
const getOsintEntities = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const result =
            investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
                ? investigation.osintCorrelation
                : runInvestigationCorrelation(investigation.toObject());

        res.json({
            success: true,
            count: result.entities.length,
            data: result.entities,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation entities",
        });
    }
});

module.exports = {
    runOsintCorrelation,
    getOsintCorrelations,
    getOsintCorrelatedFindings,
    getOsintEntities,
};
