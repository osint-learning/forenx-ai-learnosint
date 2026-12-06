const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const {
    generateInvestigationPath,
    generateNextStepRecommendations,
    updateGuidanceStepStatus,
    computeInvestigationSnapshot,
} = require("../services/investigation/guidance/investigationPathService");
const {
    buildBeginnerStepGuidance,
    getAllBeginnerGlossary,
    explainCommandForBeginner,
} = require("../services/investigation/guidance/beginnerGuidanceService");
const {
    buildAnalystStepGuidance,
    explainCommandForAnalyst,
} = require("../services/investigation/guidance/analystGuidanceService");

const VALID_MODES = new Set(["beginner", "analyst"]);

function normalizeExperienceLevel(raw) {
    const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    return val === "analyst" ? "analyst" : "beginner";
}

async function attachModePresentation(activePath, mode, investigationObj = null) {
    if (!activePath) {
        return { experienceLevel: mode };
    }

    let nextStepRecommendations = activePath.nextStepRecommendations;
    if (
        investigationObj &&
        (!nextStepRecommendations || nextStepRecommendations.mode !== mode)
    ) {
        nextStepRecommendations = await generateNextStepRecommendations(investigationObj, {
            mode,
            useAi: false,
        });
    }

    if (mode === "analyst") {
        const snapshotSummary = activePath.snapshotSummary || {};
        return {
            ...activePath,
            experienceLevel: "analyst",
            nextStepRecommendations,
            steps: (activePath.steps || []).map((s) => ({
                ...s,
                analystGuidance: buildAnalystStepGuidance(s, snapshotSummary),
            })),
        };
    }

    return {
        ...activePath,
        experienceLevel: "beginner",
        nextStepRecommendations,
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
    const normalized = normalizeExperienceLevel(investigation.experienceLevel);
    if (investigation.experienceLevel !== normalized) {
        investigation.experienceLevel = normalized;
        await investigation.save();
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
        const requestedMode = req.query?.mode ? String(req.query.mode).trim().toLowerCase() : null;
        if (requestedMode && !VALID_MODES.has(requestedMode)) {
            return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'analyst'." });
        }
        const effectiveMode = requestedMode || normalizeExperienceLevel(investigation.experienceLevel);

        const currentSnap = computeInvestigationSnapshot(investigation.toObject());
        const isStale =
            !activePath ||
            !Array.isArray(activePath.steps) ||
            activePath.snapshotSummary?.dataFingerprint !== currentSnap.dataFingerprint;

        if (isStale) {
            const generated = await generateInvestigationPath(investigation.toObject(), {
                useAi: false,
                mode: effectiveMode,
            });
            activePath = generated.activePath;
            investigation.guidanceState = generated.nextGuidanceState;
            investigation.markModified("guidanceState");
            await investigation.save();
        }

        res.json({
            success: true,
            data: await attachModePresentation(activePath, effectiveMode, investigation.toObject()),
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
            return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'analyst'." });
        }
        const effectiveMode = requestedMode || normalizeExperienceLevel(investigation.experienceLevel);
        const generated = await generateInvestigationPath(investigation.toObject(), {
            useAi,
            mode: effectiveMode,
        });

        investigation.guidanceState = generated.nextGuidanceState;
        investigation.markModified("guidanceState");
        await investigation.save();

        res.json({
            success: true,
            data: await attachModePresentation(generated.activePath, effectiveMode, investigation.toObject()),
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

// @desc    Persist user experience level ('beginner' | 'analyst') on investigation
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
                message: "Invalid experienceLevel. Expected 'beginner' or 'analyst'.",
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

// @desc    Refresh AI-powered next-step recommendations from persisted state
// @route   POST /api/investigations/:id/guidance/recommendations/refresh
// @access  Private
const refreshGuidanceRecommendationsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const useAi = req.body?.useAi !== undefined ? Boolean(req.body.useAi) : true;
        const requestedMode = req.body?.mode ? String(req.body.mode).trim().toLowerCase() : null;
        if (requestedMode && !VALID_MODES.has(requestedMode)) {
            return res.status(400).json({
                success: false,
                message: "Invalid mode. Expected 'beginner' or 'analyst'.",
            });
        }
        const effectiveMode = requestedMode || normalizeExperienceLevel(investigation.experienceLevel);

        const nextStepRecommendations = await generateNextStepRecommendations(investigation.toObject(), {
            mode: effectiveMode,
            useAi,
        });

        if (investigation.guidanceState?.activePath) {
            investigation.guidanceState.activePath.nextStepRecommendations = nextStepRecommendations;
            investigation.markModified("guidanceState");
            await investigation.save();
        }

        res.json({
            success: true,
            data: nextStepRecommendations,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to refresh next-step recommendations",
        });
    }
});

// @desc    Explain an OSINT tool command and its safety considerations
// @route   POST /api/investigations/:id/guidance/explain-command
// @access  Private
const explainGuidanceCommandEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { toolName = "", command = "", useAi = false, mode } = req.body || {};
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

        const effectiveMode =
            typeof mode === "string" && VALID_MODES.has(mode.trim().toLowerCase())
                ? mode.trim().toLowerCase()
                : normalizeExperienceLevel(investigation.experienceLevel);

        const data =
            effectiveMode === "analyst"
                ? explainCommandForAnalyst({ toolName, command })
                : await explainCommandForBeginner({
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
    refreshGuidanceRecommendationsEndpoint,
    updateGuidanceStepEndpoint,
    updateGuidanceModeEndpoint,
    explainGuidanceCommandEndpoint,
};
