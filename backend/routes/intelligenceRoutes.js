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
const {
    getQuantumVulnerabilitiesEndpoint,
    getPqcReadinessEndpoint,
    getQuantumRiskEndpoint,
    listMlDsaKeysEndpoint,
    generateMlDsaKeyEndpoint,
    listInvestigationSignaturesEndpoint,
    signInvestigationArtifactEndpoint,
    verifyInvestigationSignatureEndpoint,
    listMlKemKeysEndpoint,
    generateMlKemKeyEndpoint,
    listProtectedEvidenceEndpoint,
    encryptEvidenceEndpoint,
    decryptEvidenceEndpoint,
    rotateProtectedEvidenceKeyEndpoint,
    getUnifiedQuantumBundleEndpoint,
    explainQuantumSecurityEndpoint,
    exportQuantumReportJsonEndpoint,
    exportQuantumReportPdfEndpoint,
} = require("../controllers/quantumSecurityController");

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

// Quantum Security Phases 3-8
router.get("/investigations/:id/quantum-security/vulnerabilities", protect, getQuantumVulnerabilitiesEndpoint);
router.get("/investigations/:id/quantum-security/readiness", protect, getPqcReadinessEndpoint);
router.get("/investigations/:id/quantum-security/risk", protect, getQuantumRiskEndpoint);

router.get("/quantum-security/keys/mldsa", protect, listMlDsaKeysEndpoint);
router.post("/quantum-security/keys/mldsa", protect, generateMlDsaKeyEndpoint);
router.get("/investigations/:id/quantum-security/signatures", protect, listInvestigationSignaturesEndpoint);
router.post("/investigations/:id/quantum-security/signatures/sign", protect, signInvestigationArtifactEndpoint);
router.post("/investigations/:id/quantum-security/signatures/:signatureId/verify", protect, verifyInvestigationSignatureEndpoint);

router.get("/quantum-security/keys/mlkem", protect, listMlKemKeysEndpoint);
router.post("/quantum-security/keys/mlkem", protect, generateMlKemKeyEndpoint);
router.get("/investigations/:id/quantum-security/evidence-protection", protect, listProtectedEvidenceEndpoint);
router.post("/investigations/:id/quantum-security/evidence-protection/encrypt", protect, encryptEvidenceEndpoint);
router.post("/investigations/:id/quantum-security/evidence-protection/:protectionId/decrypt", protect, decryptEvidenceEndpoint);
router.post("/investigations/:id/quantum-security/evidence-protection/:protectionId/rotate", protect, rotateProtectedEvidenceKeyEndpoint);

router.get("/investigations/:id/quantum-security/unified", protect, getUnifiedQuantumBundleEndpoint);
router.post("/investigations/:id/quantum-security/explain", protect, explainQuantumSecurityEndpoint);
router.get("/investigations/:id/quantum-security/report/json", protect, exportQuantumReportJsonEndpoint);
router.get("/investigations/:id/quantum-security/report/pdf", protect, exportQuantumReportPdfEndpoint);

module.exports = router;
