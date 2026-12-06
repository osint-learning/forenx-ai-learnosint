const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { assessInvestigationRisk } = require("../services/investigation/risk/riskAssessmentEngine");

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

function sanitizeManualFindings(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList
        .slice(0, 50)
        .filter((item) => item && typeof item === "object" && typeof item.title === "string")
        .map((item) => ({
            title: item.title.slice(0, 200),
            description: typeof item.description === "string" ? item.description.slice(0, 1000) : "",
            severity: typeof item.severity === "string" ? item.severity : "Medium",
            category: typeof item.category === "string" ? item.category.slice(0, 80) : "Manual",
            confidence: item.confidence,
            source: "Manual Finding",
            evidenceData: Array.isArray(item.evidenceData)
                ? item.evidenceData.filter((x) => typeof x === "string").slice(0, 20)
                : [],
        }));
}

function sanitizeWeights(rawWeights) {
    if (!rawWeights || typeof rawWeights !== "object") return undefined;
    const out = {};
    for (const k of ["severity", "confidence", "exposure", "correlation", "evidenceQuality"]) {
        if (typeof rawWeights[k] === "number" && Number.isFinite(rawWeights[k]) && rawWeights[k] >= 0) {
            out[k] = rawWeights[k];
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

// @desc    Run Custom Risk Scoring Engine on an investigation
// @route   POST /api/investigations/:id/assess-risk
// @access  Private
const assessInvestigationRiskEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const manualFindings = sanitizeManualFindings(req.body?.manualFindings);
        const weights = sanitizeWeights(req.body?.weights);

        const result = assessInvestigationRisk(investigation.toObject(), {
            manualFindings,
            weights,
        });

        investigation.customRiskAssessment = result;
        investigation.markModified("customRiskAssessment");
        await investigation.save();

        res.json({
            success: true,
            data: result,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to assess investigation risk",
        });
    }
});

// @desc    Get custom risk assessment (computes & caches if not yet run)
// @route   GET /api/investigations/:id/risk-assessment
// @access  Private
const getCustomRiskAssessment = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let result = investigation.customRiskAssessment;
        if (!result || !Array.isArray(result.assessments)) {
            result = assessInvestigationRisk(investigation.toObject());
            investigation.customRiskAssessment = result;
            investigation.markModified("customRiskAssessment");
            await investigation.save();
        }
        res.json({
            success: true,
            data: result,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve risk assessment",
        });
    }
});

// @desc    Get individual risk finding assessments
// @route   GET /api/investigations/:id/risk-findings
// @access  Private
const getRiskFindings = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const result =
            investigation.customRiskAssessment && Array.isArray(investigation.customRiskAssessment.assessments)
                ? investigation.customRiskAssessment
                : assessInvestigationRisk(investigation.toObject());
        res.json({
            success: true,
            count: result.assessments.length,
            data: result.assessments,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve risk findings",
        });
    }
});

// @desc    Get investigation risk summary
// @route   GET /api/investigations/:id/risk-summary
// @access  Private
const getRiskSummary = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const result =
            investigation.customRiskAssessment && investigation.customRiskAssessment.summary
                ? investigation.customRiskAssessment
                : assessInvestigationRisk(investigation.toObject());
        res.json({
            success: true,
            data: {
                assessmentVersion: result.assessmentVersion,
                assessedAt: result.assessedAt,
                summary: result.summary,
            },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve risk summary",
        });
    }
});

// @desc    Get single risk assessment item by assessmentId
// @route   GET /api/investigations/:id/risk-assessment/:assessmentId
// @access  Private
const getRiskAssessmentById = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const result =
            investigation.customRiskAssessment && Array.isArray(investigation.customRiskAssessment.assessments)
                ? investigation.customRiskAssessment
                : assessInvestigationRisk(investigation.toObject());
        const item = result.assessments.find((a) => a.assessmentId === req.params.assessmentId);
        if (!item) {
            return res.status(404).json({ success: false, message: "Risk assessment item not found" });
        }
        res.json({
            success: true,
            data: item,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve risk assessment item",
        });
    }
});

module.exports = {
    assessInvestigationRiskEndpoint,
    getCustomRiskAssessment,
    getRiskFindings,
    getRiskSummary,
    getRiskAssessmentById,
};
