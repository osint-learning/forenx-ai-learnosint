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
    getIntegratedReportEndpoint,
    exportReportJsonEndpoint,
    exportReportPdfEndpoint,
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
const {
    runOsintCorrelation,
    getOsintCorrelations,
    getOsintEntities,
} = require("../controllers/investigationCorrelationController");
const {
    generateFindingsEndpoint,
    getAdvancedCorrelatedFindings,
    getCorrelatedFindingById,
    explainCorrelatedFindingEndpoint,
    getEvidenceLinksEndpoint,
    getAttackSurfaceEndpoint,
    getInvestigationGraphEndpoint,
    getInvestigationRelationshipsEndpoint,
    reviewInvestigationRelationshipEndpoint,
    getInvestigationTimelineEndpoint,
} = require("../controllers/investigationFindingsController");
const {
    getGuidancePathEndpoint,
    refreshGuidancePathEndpoint,
    refreshGuidanceRecommendationsEndpoint,
    updateGuidanceStepEndpoint,
    updateGuidanceModeEndpoint,
    explainGuidanceCommandEndpoint,
} = require("../controllers/investigationGuidanceController");
const {
    assessInvestigationRiskEndpoint,
    getCustomRiskAssessment,
    getRiskFindings,
    getRiskSummary,
    getRiskAssessmentById,
} = require("../controllers/investigationRiskController");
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
router.get("/:id/report/integrated", protect, getIntegratedReportEndpoint);
router.get("/:id/report/export/json", protect, exportReportJsonEndpoint);
router.get("/:id/report/export/pdf", protect, exportReportPdfEndpoint);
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

// Phase 2 - Task 1: Investigation OSINT Correlation Engine endpoints
router.post("/:id/correlate", protect, runOsintCorrelation);
router.get("/:id/correlations", protect, getOsintCorrelations);
router.get("/:id/entities", protect, getOsintEntities);

// Phase 2 - Task 3 & Phase 3: Advanced Correlated Findings, Explanations, Evidence Links & Attack Surface Mapping
router.post("/:id/generate-findings", protect, generateFindingsEndpoint);
router.get("/:id/correlated-findings", protect, getAdvancedCorrelatedFindings);
router.get("/:id/correlated-findings/:findingId", protect, getCorrelatedFindingById);
router.post("/:id/correlated-findings/:findingId/explain", protect, explainCorrelatedFindingEndpoint);
router.get("/:id/evidence-links", protect, getEvidenceLinksEndpoint);
router.get("/:id/attack-surface", protect, getAttackSurfaceEndpoint);
router.get("/:id/investigation-graph", protect, getInvestigationGraphEndpoint);
router.get("/:id/relationships", protect, getInvestigationRelationshipsEndpoint);
router.post("/:id/relationships/:relationshipId/review", protect, reviewInvestigationRelationshipEndpoint);
router.get("/:id/timeline", protect, getInvestigationTimelineEndpoint);

// Phase 5 - Stage 2: Investigation Path Generator endpoints
router.get("/:id/guidance/path", protect, getGuidancePathEndpoint);
router.post("/:id/guidance/path/refresh", protect, refreshGuidancePathEndpoint);
router.post("/:id/guidance/recommendations/refresh", protect, refreshGuidanceRecommendationsEndpoint);
router.patch("/:id/guidance/steps/:stepId", protect, updateGuidanceStepEndpoint);
router.patch("/:id/guidance/mode", protect, updateGuidanceModeEndpoint);
router.post("/:id/guidance/explain-command", protect, explainGuidanceCommandEndpoint);

// Phase 2 - Task 2: Custom Risk Scoring Engine endpoints
router.post("/:id/assess-risk", protect, assessInvestigationRiskEndpoint);
router.get("/:id/risk-assessment", protect, getCustomRiskAssessment);
router.get("/:id/risk-findings", protect, getRiskFindings);
router.get("/:id/risk-summary", protect, getRiskSummary);
router.get("/:id/risk-assessment/:assessmentId", protect, getRiskAssessmentById);

// Phase 7: Student Evaluation endpoints
router.post("/:id/actions/log", protect, logStudentAction);
router.get("/:id/evaluation", protect, getEvaluation);
router.post("/:id/evaluation/evaluate", protect, getEvaluation);

// Phase 9: Conclusion and Report endpoints
router.post("/:id/conclusion", protect, createConclusion);
router.get("/:id/conclusion", protect, getConclusion);

module.exports = router;
