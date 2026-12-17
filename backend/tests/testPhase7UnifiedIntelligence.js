const assert = require("assert");
const mongoose = require("mongoose");
const {
    MODULE_STATUS,
    invalidateUnifiedCache,
    buildUnifiedIntelligenceReport,
    getUnifiedIntelligenceStatus,
} = require("../services/intelligence/unifiedIntelligenceService");
const { buildInvestigationContextFromDoc } = require("../services/intelligence/intelligenceContextManager");
const { generateNextStepRecommendations } = require("../services/investigation/guidance/investigationPathService");
const { buildIntegratedReportWithUnifiedIntelligence } = require("../services/investigation/integratedReportService");
const { generatePdfBuffer } = require("../services/investigation/reportExportService");
const {
    getUnifiedIntelligenceEndpoint,
    refreshUnifiedIntelligenceEndpoint,
    getUnifiedIntelligenceStatusEndpoint,
} = require("../controllers/intelligenceFoundationController");

function createTestInvestigation() {
    const baseTime = "2026-12-12T10:00:00.000Z";
    return {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "unified-test.example",
        createdAt: baseTime,
        updatedAt: baseTime,
        reconData: {
            scanMeta: { target: "unified-test.example", scannedAt: baseTime },
            domain: {
                domain: "unified-test.example",
                ipv4: ["203.0.113.77"],
                openPorts: [{ port: 443, protocol: "tcp", service: "https" }],
            },
            ssl: {
                fingerprint256: "AA:BB:CC:DD:11:22",
                subject: "unified-test.example",
                issuer: "Let's Encrypt",
                valid: true,
                subjectAltNames: ["unified-test.example", "api.unified-test.example"],
                scannedAt: baseTime,
            },
        },
        generatedFindings: {
            generatedAt: baseTime,
            findings: [
                {
                    findingId: "f_u1",
                    title: "Exposed SSH Port 22/tcp and CVE-2024-6387",
                    severity: "High",
                    confidence: 86,
                    sourceModules: ["Port Scan", "Vulnerability Scanner"],
                    createdAt: baseTime,
                    linkedEvidence: [
                        {
                            evidenceId: "ev_u1",
                            sourceModule: "Port Scan",
                            description: "Open port 22/tcp running ssh with CVE-2024-6387 and T1190 on 203.0.113.77",
                            observedAt: baseTime,
                        },
                    ],
                },
                {
                    findingId: "f_u2",
                    title: "Conflicting HTTP Banner Observation",
                    severity: "Medium",
                    confidence: 72,
                    sourceModules: ["Website Inspector"],
                    createdAt: baseTime,
                    linkedEvidence: [
                        {
                            evidenceId: "ev_u2",
                            sourceModule: "Website Inspector",
                            description: "Server banner nginx disagrees with proxy header",
                            observedAt: baseTime,
                            verificationStatus: "Conflicting",
                        },
                    ],
                },
            ],
        },
        investigationTimeline: [
            { stage: "Recon", event: "DNS A Query", description: "Resolved 203.0.113.77", timestamp: baseTime },
        ],
        relationshipReviews: {
            rel_1: { status: "Reviewed", auditTrail: [{ action: "Reviewed" }] },
            "mtc:c1": { status: "Accepted", auditTrail: [{ action: "Accepted" }] },
            "mitre:T1190": { status: "Reviewed", auditTrail: [{ action: "Reviewed" }] },
            "secondopinion:f_u1": { status: "Accepted", auditTrail: [{ action: "Accepted" }] },
            "cluster:clu_1": { status: "Accepted", auditTrail: [{ action: "Accepted" }] },
        },
    };
}

async function runTests() {
    console.log("Running Phase 7 Unified Intelligence Orchestrator tests...");
    const inv = createTestInvestigation();
    const originalReviewsSnapshot = JSON.stringify(inv.relationshipReviews);
    const originalConf1 = inv.generatedFindings.findings[0].confidence;
    const originalConf2 = inv.generatedFindings.findings[1].confidence;

    // 1. All 4 deterministic modules succeed (semanticSearch NOT_AVAILABLE without live DB)
    const report1 = await buildUnifiedIntelligenceReport(inv, { useAi: false });
    assert.strictEqual(report1.overallStatus, MODULE_STATUS.PARTIAL, "Partial when DB semanticSearch is offline");
    assert.strictEqual(report1.moduleExecution.multiToolCorrelation.status, MODULE_STATUS.SUCCESS);
    assert.strictEqual(report1.moduleExecution.mitreMapping.status, MODULE_STATUS.SUCCESS);
    assert.strictEqual(report1.moduleExecution.secondOpinion.status, MODULE_STATUS.SUCCESS);
    assert.strictEqual(report1.moduleExecution.entityClustering.status, MODULE_STATUS.SUCCESS);
    assert.strictEqual(report1.moduleExecution.semanticSearch.status, MODULE_STATUS.NOT_AVAILABLE);
    assert.strictEqual(report1.aiMetadata.mode, "deterministic");

    // 2. All 5 modules succeed when semanticSearch mock/service is available
    const fullSuccess = await buildUnifiedIntelligenceReport(inv, {
        useAi: false,
        services: {
            semanticSearch: async () => ({
                available: true,
                status: { totalIndexedRecords: 2, embeddedRecords: 2 },
                records: [{ recordId: "f_u1", recordType: "finding", title: "Exposed SSH Port 22/tcp" }],
            }),
        },
    });
    assert.strictEqual(fullSuccess.overallStatus, MODULE_STATUS.SUCCESS, "All 5 modules SUCCESS");

    // 3. Cross-Reference Index checks
    const idx1 = fullSuccess.findingCrossReferenceIndex.f_u1;
    const idx2 = fullSuccess.findingCrossReferenceIndex.f_u2;
    assert(idx1 && idx2, "Both findings indexed");
    assert.strictEqual(idx1.originalConfidence, 86, "Original finding confidence preserved");
    assert(idx1.secondOpinion && idx1.secondOpinion.recordId, "Second-opinion linked");
    assert(idx1.mitreTechniques.length > 0, "MITRE techniques linked to f_u1");
    assert(idx1.entityClusters.length > 0, "Entity cluster linked to f_u1");
    assert(idx1.semanticRecords.length === 1, "Semantic record linked to f_u1");
    assert(idx1.provenance && idx1.provenance.provenanceId, "Provenance preserved");
    assert(idx2.contradictoryEvidence.length > 0, "Contradictory evidence surfaced on f_u2");

    // 4. Individual & Multiple Module Failure Isolation
    const partialFail = await buildUnifiedIntelligenceReport(inv, {
        useAi: false,
        bypassInFlightDedup: true,
        services: {
            mitreMapping: async () => { throw new Error("Simulated MITRE failure"); },
            semanticSearch: async () => ({ available: true, status: { totalIndexedRecords: 0 }, records: [] }),
        },
    });
    assert.strictEqual(partialFail.overallStatus, MODULE_STATUS.PARTIAL);
    assert.strictEqual(partialFail.moduleExecution.mitreMapping.status, MODULE_STATUS.FAILED);
    assert.strictEqual(partialFail.modules.mitreMapping, null, "Failed module returns null, not fake empty success");
    assert(partialFail.errors.some((e) => e.module === "mitreMapping"));

    const allFail = await buildUnifiedIntelligenceReport(inv, {
        useAi: false,
        bypassInFlightDedup: true,
        services: {
            multiToolCorrelation: async () => { throw new Error("Fail 1"); },
            mitreMapping: async () => { throw new Error("Fail 2"); },
            semanticSearch: async () => { throw new Error("Fail 3"); },
            secondOpinion: async () => { throw new Error("Fail 4"); },
            entityClustering: async () => { throw new Error("Fail 5"); },
        },
    });
    assert.strictEqual(allFail.overallStatus, MODULE_STATUS.FAILED);
    assert.strictEqual(allFail.errors.length, 5);

    // 5. In-flight Duplicate Execution Protection
    let callCount = 0;
    const slowSvc = {
        multiToolCorrelation: async () => {
            callCount++;
            await new Promise((r) => setTimeout(r, 40));
            return { summary: {}, correlations: [] };
        },
        mitreMapping: async () => ({ summary: {}, mappings: [] }),
        semanticSearch: async () => ({ available: true, status: {}, records: [] }),
        secondOpinion: async () => ({ summary: {}, assessments: [] }),
        entityClustering: async () => ({ summary: {}, clusters: [], eventClustering: { eventClusters: [] } }),
    };
    const [p1, p2] = await Promise.all([
        buildUnifiedIntelligenceReport(inv, { useAi: false, services: slowSvc }),
        buildUnifiedIntelligenceReport(inv, { useAi: false, services: slowSvc }),
    ]);
    assert.strictEqual(callCount, 1, "Concurrent identical calls coalesced to 1 execution");
    assert.strictEqual(p1.generatedAt, p2.generatedAt);

    // 6. Data Integrity & Immutability
    assert.strictEqual(JSON.stringify(inv.relationshipReviews), originalReviewsSnapshot, "Review namespaces untouched");
    assert.strictEqual(inv.generatedFindings.findings[0].confidence, originalConf1, "Original confidence 1 untouched");
    assert.strictEqual(inv.generatedFindings.findings[1].confidence, originalConf2, "Original confidence 2 untouched");

    // 7. Context Manager & Lightweight Status
    const ctx = buildInvestigationContextFromDoc(inv);
    assert.strictEqual(ctx.moduleAvailability.multiToolCorrelation, "Available");
    assert.strictEqual(ctx.moduleAvailability.entityClustering, "Available");

    const status = await getUnifiedIntelligenceStatus(inv);
    assert.deepStrictEqual(status.reviewNamespaceCounts, {
        relationship: 1,
        multiToolCorrelation: 1,
        mitreMapping: 1,
        secondOpinion: 1,
        entityCluster: 1,
    });

    assert(
        typeof getUnifiedIntelligenceEndpoint === "function" &&
        typeof refreshUnifiedIntelligenceEndpoint === "function" &&
        typeof getUnifiedIntelligenceStatusEndpoint === "function",
        "Controller endpoints exported"
    );

    // 8. Stage 3: TTL Cache hit & invalidation verification
    const cached1 = await buildUnifiedIntelligenceReport(inv, { useAi: false });
    const cached2 = await buildUnifiedIntelligenceReport(inv, { useAi: false });
    assert.strictEqual(cached2.fromCache, true, "Second identical call uses 30s TTL cache");
    assert.strictEqual(cached1.generatedAt, cached2.generatedAt);

    // Mutate review status without changing key count -> must miss cache via revDigest
    inv.relationshipReviews["cluster:clu_1"].status = "Rejected";
    const afterReviewChange = await buildUnifiedIntelligenceReport(inv, { useAi: false });
    assert.strictEqual(afterReviewChange.fromCache, false, "Review status change invalidates cache");

    const cleared = invalidateUnifiedCache(inv._id);
    assert(cleared >= 1, "invalidateUnifiedCache clears cached entries");

    // 9. Stage 3: Investigation Guidance integration
    const guidanceRec = await generateNextStepRecommendations(inv, {
        mode: "analyst",
        useAi: false,
        unifiedIntelligence: fullSuccess,
    });
    assert(guidanceRec.unifiedEvidenceContext, "Guidance includes unifiedEvidenceContext");
    assert(guidanceRec.unifiedEvidenceContext.mitreTechniques.includes("T1190"), "Guidance surfaces MITRE T1190");
    assert(guidanceRec.unifiedEvidenceContext.contradictedFindings.some((f) => f.findingId === "f_u2"), "Guidance surfaces contradicted finding f_u2");
    assert.strictEqual(guidanceRec.unifiedEvidenceContext.recommendationBasis, "deterministic");

    // 10. Stage 3: Integrated Report & PDF Export integration
    const integrated = await buildIntegratedReportWithUnifiedIntelligence(inv, {
        mode: "analyst",
        unifiedIntelligence: fullSuccess,
    });
    assert.strictEqual(integrated.unifiedIntelligence.overallStatus, MODULE_STATUS.SUCCESS, "Report includes unifiedIntelligence section");
    assert(integrated.unifiedIntelligence.crossModuleFindingReferences.f_u1, "Report preserves cross-module finding index");
    assert(integrated.unifiedIntelligence.mitreAttack.mappings.length > 0, "Report includes MITRE mappings");
    assert(integrated.unifiedIntelligence.secondOpinionValidation.assessments.length > 0, "Report includes Second-Opinion");
    assert(integrated.unifiedIntelligence.entityAndEventClustering.clusters.length > 0, "Report includes Entity Clusters");

    const pdfOut = await generatePdfBuffer(inv, { mode: "analyst", unifiedIntelligence: fullSuccess });
    assert(Buffer.isBuffer(pdfOut.buffer) && pdfOut.buffer.slice(0, 5).toString("utf8") === "%PDF-", "PDF export with unified intelligence valid");

    console.log(`Unified deterministic duration: ${report1.executionDurationMs}ms`);
    console.log("ALL PHASE 7 UNIFIED INTELLIGENCE TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
