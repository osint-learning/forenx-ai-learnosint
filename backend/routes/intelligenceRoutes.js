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
    getMitreKnowledgeBaseEndpoint,
    getMitreTechniqueByIdEndpoint,
    getMitreMappingsEndpoint,
    refreshMitreMappingsEndpoint,
    reviewMitreMappingEndpoint,
    semanticSearchEndpoint,
    indexInvestigationSemanticEndpoint,
    reindexInvestigationSemanticEndpoint,
    getSemanticSearchStatusEndpoint,
    getSecondOpinionEndpoint,
    evaluateSecondOpinionEndpoint,
    reviewSecondOpinionEndpoint,
    getEntityClustersEndpoint,
    refreshEntityClustersEndpoint,
    getEntityClusterByIdEndpoint,
    getEntityClusterEventsEndpoint,
    reviewEntityClusterEndpoint,
    getEntityClusterHistoryEndpoint,
    getUnifiedIntelligenceEndpoint,
    refreshUnifiedIntelligenceEndpoint,
    getUnifiedIntelligenceStatusEndpoint,
    getCryptoInventoryEndpoint,
    detectCryptoAlgorithmsEndpoint,
    getCryptoAlgorithmsEndpoint,
} = require("../controllers/intelligenceFoundationController");

router.get("/ai/status", protect, getAiStatusEndpoint);
router.get("/overview", protect, getUserIntelligenceOverviewEndpoint);
router.get("/mitre/knowledge-base", protect, getMitreKnowledgeBaseEndpoint);
router.get("/mitre/techniques/:techniqueId", protect, getMitreTechniqueByIdEndpoint);
router.get("/investigations/:id/normalized", protect, getNormalizedIntelligenceEndpoint);
router.get("/investigations/:id/context", protect, getInvestigationContextEndpoint);
router.get("/investigations/:id/provenance", protect, getInvestigationProvenanceEndpoint);
router.get("/investigations/:id/validation", protect, getInvestigationValidationEndpoint);
router.get("/investigations/:id/relationships", protect, getIntelligenceRelationshipsEndpoint);
router.get("/investigations/:id/multi-tool-correlations", protect, getMultiToolCorrelationsEndpoint);
router.post("/investigations/:id/multi-tool-correlations/refresh", protect, refreshMultiToolCorrelationsEndpoint);
router.post("/investigations/:id/multi-tool-correlations/:correlationId/review", protect, reviewMultiToolCorrelationEndpoint);
router.get("/investigations/:id/mitre-mappings", protect, getMitreMappingsEndpoint);
router.post("/investigations/:id/mitre-mappings/refresh", protect, refreshMitreMappingsEndpoint);
router.post("/investigations/:id/mitre-mappings/:mappingId/review", protect, reviewMitreMappingEndpoint);
router.post("/investigations/:id/semantic-search", protect, semanticSearchEndpoint);
router.post("/investigations/:id/semantic-search/index", protect, indexInvestigationSemanticEndpoint);
router.post("/investigations/:id/semantic-search/reindex", protect, reindexInvestigationSemanticEndpoint);
router.get("/investigations/:id/semantic-search/status", protect, getSemanticSearchStatusEndpoint);
router.get("/investigations/:id/second-opinion", protect, getSecondOpinionEndpoint);
router.post("/investigations/:id/second-opinion/evaluate", protect, evaluateSecondOpinionEndpoint);
router.post("/investigations/:id/second-opinion/:findingId/review", protect, reviewSecondOpinionEndpoint);
router.get("/investigations/:id/entity-clusters", protect, getEntityClustersEndpoint);
router.post("/investigations/:id/entity-clusters/refresh", protect, refreshEntityClustersEndpoint);
router.get("/investigations/:id/entity-clusters/:clusterId", protect, getEntityClusterByIdEndpoint);
router.get("/investigations/:id/entity-clusters/:clusterId/events", protect, getEntityClusterEventsEndpoint);
router.post("/investigations/:id/entity-clusters/:clusterId/review", protect, reviewEntityClusterEndpoint);
router.get("/investigations/:id/entity-clusters/:clusterId/history", protect, getEntityClusterHistoryEndpoint);
router.get("/investigations/:id/unified", protect, getUnifiedIntelligenceEndpoint);
router.post("/investigations/:id/unified/refresh", protect, refreshUnifiedIntelligenceEndpoint);
router.get("/investigations/:id/unified/status", protect, getUnifiedIntelligenceStatusEndpoint);
router.get("/investigations/:id/quantum-security/inventory", protect, getCryptoInventoryEndpoint);
router.post("/investigations/:id/quantum-security/detect", protect, detectCryptoAlgorithmsEndpoint);
router.get("/investigations/:id/quantum-security/algorithms", protect, getCryptoAlgorithmsEndpoint);

module.exports = router;
