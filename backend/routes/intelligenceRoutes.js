const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const {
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
} = require("../controllers/intelligenceFoundationController");

router.get("/ai/status", protect, getAiStatusEndpoint);
router.get("/overview", protect, getUserIntelligenceOverviewEndpoint);
router.get("/investigations/:id/normalized", protect, getNormalizedIntelligenceEndpoint);
router.get("/investigations/:id/context", protect, getInvestigationContextEndpoint);
router.get("/investigations/:id/provenance", protect, getInvestigationProvenanceEndpoint);
router.get("/investigations/:id/validation", protect, getInvestigationValidationEndpoint);
router.get("/investigations/:id/relationships", protect, getIntelligenceRelationshipsEndpoint);
router.get("/investigations/:id/multi-tool-correlations", protect, getMultiToolCorrelationsEndpoint);
router.post("/investigations/:id/multi-tool-correlations/refresh", protect, refreshMultiToolCorrelationsEndpoint);
router.post("/investigations/:id/multi-tool-correlations/:correlationId/review", protect, reviewMultiToolCorrelationEndpoint);

module.exports = router;
