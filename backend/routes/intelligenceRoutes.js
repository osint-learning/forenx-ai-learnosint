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
} = require("../controllers/intelligenceFoundationController");

router.get("/ai/status", protect, getAiStatusEndpoint);
router.get("/overview", protect, getUserIntelligenceOverviewEndpoint);
router.get("/investigations/:id/normalized", protect, getNormalizedIntelligenceEndpoint);
router.get("/investigations/:id/context", protect, getInvestigationContextEndpoint);
router.get("/investigations/:id/provenance", protect, getInvestigationProvenanceEndpoint);
router.get("/investigations/:id/validation", protect, getInvestigationValidationEndpoint);
router.get("/investigations/:id/relationships", protect, getIntelligenceRelationshipsEndpoint);

module.exports = router;
