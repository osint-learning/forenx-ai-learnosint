const express = require("express");
const router = express.Router();
const {
    createInvestigation,
    getInvestigations,
    getInvestigationById,
    updateInvestigationObjectives,
    deleteInvestigation,
    submitStudentAnswer,
    requestFindingHint,
    markFindingEvidence,
    startDeepInvestigation,
    executeDeepTool,
    analyzeDeepOutput,
    submitDeepAnswer,
    markDeepEvidence,
    advanceToAttackAnalysis,
    getAttackScenarios,
    selectAttackScenario,
    generateRiskAssessment,
    finalizeInvestigation,
    getInvestigationReport,
    getAllUserReports,
} = require("../controllers/investigationController");
const {
    getToolSelection,
    analyzeOutput,
    mentorChat,
    getProgressiveHint,
    getNextStep,
    correlateFindings,
    getFindings,
    addFinding,
    deleteFinding,
    logStudentAction,
    getEvaluation,
    createConclusion,
    getConclusion,
    createReport,
    getReport
} = require("../controllers/investigationAiController");
const { protect } = require("../middleware/authMiddleware");

// Reports list for Dashboard & Reports page
router.get("/reports/all", protect, getAllUserReports);

// Core investigation routes
router.route("/")
    .post(protect, createInvestigation)
    .get(protect, getInvestigations);

router.route("/:id")
    .get(protect, getInvestigationById)
    .delete(protect, deleteInvestigation);

router.route("/:id/objectives")
    .patch(protect, updateInvestigationObjectives)
    .put(protect, updateInvestigationObjectives);

// AI-Guided Vulnerability Investigation Workflow routes
router.post("/:id/answer", protect, submitStudentAnswer);
router.post("/:id/request-hint", protect, requestFindingHint);
router.post("/:id/hint", protect, requestFindingHint);
router.post("/:id/mark-evidence", protect, markFindingEvidence);

// Deep Investigation routes
router.post("/:id/deep/start", protect, startDeepInvestigation);
router.post("/:id/deep/execute-tool", protect, executeDeepTool);
router.post("/:id/deep/analyze-output", protect, analyzeDeepOutput);
router.post("/:id/deep/answer", protect, submitDeepAnswer);
router.post("/:id/deep/mark-evidence", protect, markDeepEvidence);

// Attack Scenario routes
router.get("/:id/attack-scenarios", protect, getAttackScenarios);
router.post("/:id/attack-scenarios/start", protect, advanceToAttackAnalysis);
router.post("/:id/attack-scenarios/select", protect, selectAttackScenario);

// Risk Assessment route
router.post("/:id/risk-assessment", protect, generateRiskAssessment);

// Finalization and Professional Report routes
router.post("/:id/finalize", protect, finalizeInvestigation);
router.get("/:id/report", protect, getInvestigationReport);
router.post("/:id/report", protect, createReport);

// Phase 5: AI-Assisted Investigation endpoints
router.post("/:id/ai/recommend-tools", protect, getToolSelection);
router.post("/:id/ai/analyze-output", protect, analyzeOutput);
router.post("/:id/ai/mentor", protect, mentorChat);
router.post("/:id/ai/hint", protect, getProgressiveHint);
router.post("/:id/ai/next-step", protect, getNextStep);

// Phase 6: Findings & Correlation endpoints
router.post("/:id/findings", protect, addFinding);
router.delete("/:id/findings/:findingId", protect, deleteFinding);
router.post("/:id/findings/correlate", protect, correlateFindings);
router.get("/:id/findings", protect, getFindings);

// Phase 7: Student Evaluation endpoints
router.post("/:id/actions/log", protect, logStudentAction);
router.get("/:id/evaluation", protect, getEvaluation);
router.post("/:id/evaluation/evaluate", protect, getEvaluation);

// Phase 9: Conclusion and Report endpoints
router.post("/:id/conclusion", protect, createConclusion);
router.get("/:id/conclusion", protect, getConclusion);

module.exports = router;
