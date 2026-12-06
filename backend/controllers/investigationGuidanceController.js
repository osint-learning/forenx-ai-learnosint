const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const {
    generateInvestigationPath,
    updateGuidanceStepStatus,
} = require("../services/investigation/guidance/investigationPathService");
const {
    buildBeginnerStepGuidance,
    getAllBeginnerGlossary,
    explainCommandForBeginner,
} = require("../services/investigation/guidance/beginnerGuidanceService");

const VALID_MODES = new Set(["beginner", "standard"]);

function attachModePresentation(activePath, mode) {
    if (mode !== "beginner" || !activePath) {
        return { ...activePath, experienceLevel: mode };
    }
    return {
        ...activePath,
        experienceLevel: "beginner",
        steps: (activePath.steps || []).map((s) => ({
            ...s,
            beginnerGuidance: buildBeginnerStepGuidance(s),
        })),
        glossary: getAllBeginnerGlossary(),
    };
}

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

// @desc    Get current or newly generated Investigation Path
// @route   GET /api/investigations/:id/guidance/path
// @access  Private
const getGuidancePathEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let activePath = investigation.guidanceState?.activePath;

        if (!activePath || !Array.isArray(activePath.steps)) {
            const generated = await generateInvestigationPath(investigation.toObject(), { useAi: false });
            activePath = generated.activePath;
            investigation.guidanceState = generated.nextGuidanceState;
            investigation.markModified("guidanceState");
            await investigation.save();
        }

        const requestedMode = req.query?.mode ? String(req.query.mode).trim().toLowerCase() : null;
        if (requestedMode && !VALID_MODES.has(requestedMode)) {
            return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'standard'." });
        }
        const effectiveMode = requestedMode || investigation.experienceLevel || "standard";

        res.json({
            success: true,
            data: attachModePresentation(activePath, effectiveMode),
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation path",
        });
    }
});

// @desc    Regenerate / refresh Investigation Path from latest persisted data
// @route   POST /api/investigations/:id/guidance/path/refresh
// @access  Private
const refreshGuidancePathEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const useAi = Boolean(req.body?.useAi);
        const requestedMode = req.body?.mode ? String(req.body.mode).trim().toLowerCase() : null;
        if (requestedMode && !VALID_MODES.has(requestedMode)) {
            return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'standard'." });
        }
        const effectiveMode = requestedMode || investigation.experienceLevel || "standard";
        const generated = await generateInvestigationPath(investigation.toObject(), { useAi });

        investigation.guidanceState = generated.nextGuidanceState;
        investigation.markModified("guidanceState");
        await investigation.save();

        res.json({
            success: true,
            data: attachModePresentation(generated.activePath, effectiveMode),
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh investigation path",
        });
    }
});

// @desc    Update status of a step in the generated Investigation Path
// @route   PATCH /api/investigations/:id/guidance/steps/:stepId
// @access  Private
const updateGuidanceStepEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { stepId } = req.params;
        if (!stepId || !/^step_[a-f0-9]{12}$/i.test(stepId)) {
            return res.status(400).json({ success: false, message: "Invalid step ID format" });
        }

        const { status, note } = req.body || {};
        const { step, historyEntry, nextGuidanceState } = updateGuidanceStepStatus({
            investigation: investigation.toObject(),
            stepId,
            status,
            note,
            userId: req.user?._id,
        });

        investigation.guidanceState = nextGuidanceState;
        investigation.markModified("guidanceState");
        await investigation.save();

        res.json({
            success: true,
            historyEntry,
            data: step,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to update investigation step",
        });
    }
});

// @desc    Persist user experience level ('beginner' | 'standard') on investigation
// @route   PATCH /api/investigations/:id/guidance/mode
// @access  Private
const updateGuidanceModeEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const rawMode = req.body?.experienceLevel;
        const experienceLevel = typeof rawMode === "string" ? rawMode.trim().toLowerCase() : "";

        if (!VALID_MODES.has(experienceLevel)) {
            return res.status(400).json({
                success: false,
                message: "Invalid experienceLevel. Expected 'beginner' or 'standard'.",
            });
        }

        investigation.experienceLevel = experienceLevel;
        await investigation.save();

        res.json({
            success: true,
            data: { experienceLevel: investigation.experienceLevel },
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to update experience level",
        });
    }
});

// @desc    Explain an OSINT tool command and its safety considerations for beginners
// @route   POST /api/investigations/:id/guidance/explain-command
// @access  Private
const explainGuidanceCommandEndpoint = asyncHandler(async (req, res) => {
    try {
        await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { toolName = "", command = "", useAi = false } = req.body || {};
        if (typeof command !== "string" || !command.trim() || command.length > 500) {
            return res.status(400).json({
                success: false,
                message: "A valid command string (1-500 chars) is required.",
            });
        }
        if (typeof toolName !== "string" || toolName.length > 80) {
            return res.status(400).json({
                success: false,
                message: "Invalid toolName (max 80 chars).",
            });
        }

        const data = await explainCommandForBeginner({
            toolName,
            command,
            useAi: Boolean(useAi),
        });

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to explain command",
        });
    }
});

module.exports = {
    getGuidancePathEndpoint,
    refreshGuidancePathEndpoint,
    updateGuidanceStepEndpoint,
    updateGuidanceModeEndpoint,
    explainGuidanceCommandEndpoint,
};
