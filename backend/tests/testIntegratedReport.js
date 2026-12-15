const assert = require("assert");
const dns = require("dns");
const path = require("path");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const User = require("../models/User");
const { buildIntegratedReport } = require("../services/investigation/integratedReportService");
const { getIntegratedReportEndpoint, getInvestigationReport } = require("../controllers/investigationController");

function createMockRes() {
    return {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
}

function buildCompleteSample(userId) {
    return {
        _id: new mongoose.Types.ObjectId(),
        user: userId,
        target: "report-test.example",
        domain: "report-test.example",
        status: "In Progress",
        progress: 65,
        investigationState: "RISK_ASSESSMENT",
        mission: { title: "Stage 4 Report Verification", description: "Verify integrated report assembly" },
        objectives: [
            { title: "Check DNS", completed: true },
            { title: "Review Risk", completed: false },
        ],
        reconData: {
            scanMeta: { target: "report-test.example", scannedAt: "2026-12-15T00:00:00.000Z" },
            domain: { ipv4: ["93.184.216.34"], subdomains: ["api.report-test.example"] },
            headers: { findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "Bearer super_secret_token_12345" }] },
            ssl: { valid: true, issuer: "Let's Encrypt" },
            whois: { registrar: "Example Registrar" },
        },
        osintCorrelation: {
            entities: [
                { id: "ent-dom", type: "Domain", value: "report-test.example", sources: ["DNS"], confidence: 95 },
                { id: "ent-ip", type: "IP", value: "93.184.216.34", sources: ["DNS"], confidence: 90 },
            ],
            relationships: [
                { id: "rel-direct", sourceId: "ent-dom", targetId: "ent-ip", sourceValue: "report-test.example", targetValue: "93.184.216.34", type: "resolves_to", confidence: 95, directObservation: true, evidences: ["A record 93.184.216.34"] },
                { id: "rel-inferred", sourceId: "ent-dom", targetId: "ent-ip", sourceValue: "report-test.example", targetValue: "93.184.216.34", type: "shares_infrastructure", confidence: 60, directObservation: false, evidences: ["Shared subnet heuristic"] },
            ],
        },
        relationshipReviews: {
            "rel-inferred": { status: "Reviewed", auditTrail: [{ action: "Reviewed", note: "Verified manually", reviewedAt: "2026-12-15T01:00:00.000Z" }] },
        },
        generatedFindings: {
            findings: [
                {
                    findingId: "f-csp-1",
                    title: "Missing Content-Security-Policy",
                    description: "Header absent; apiKey=sk_test_abcdef1234567890abcd",
                    severity: "High",
                    category: "HTTP Headers",
                    confidence: 85,
                    confidenceLabel: "High",
                    validationStatus: "validated",
                    evidenceReferences: ["CSP header missing"],
                    supportingEntities: ["ent-dom"],
                    recommendations: ["Add strict CSP header"],
                },
            ],
            evidenceCatalog: [
                {
                    evidenceId: "ev-1",
                    sourceType: "http_header",
                    sourceModule: "Security Headers",
                    originalReference: "Missing CSP on report-test.example",
                    collectedAt: "2026-12-15T00:05:00.000Z",
                    verificationStatus: "Verified",
                    findingIds: ["f-csp-1"],
                },
            ],
            evidenceValidation: { totalEvidenceRecords: 1, missingReferenceCount: 0, brokenReferenceCount: 0, conflictingEvidenceCount: 0, isIntegrityValid: true },
        },
        customRiskAssessment: {
            assessedAt: "2026-12-15T00:10:00.000Z",
            summary: { overallRiskScore: 76, overallRiskCategory: "High" },
            scoringConfig: { weights: { severity: 0.35 } },
            assessments: [
                {
                    assessmentId: "risk-1",
                    title: "Missing Content-Security-Policy",
                    category: "HTTP Headers",
                    riskScore: 76,
                    riskCategory: "High",
                    severity: "High",
                    exposureLabel: "External Exposure",
                    evidenceConfidence: 85,
                    calculationBreakdown: { severity: 75, exposure: 77 },
                    assessedAt: "2026-12-15T00:10:00.000Z",
                },
            ],
        },
        attackSurfaceMap: {
            nodes: [{ id: "ent-dom", type: "Domain", value: "report-test.example", exposureStatus: "External Exposure", maxRiskScore: 76, riskCategory: "High", sources: ["DNS"], linkedFindings: [{ findingId: "f-csp-1" }] }],
            edges: [],
        },
        investigationTimeline: [
            { stage: "RECON_ANALYSIS", event: "Recon Started", description: "Initial recon run", timestamp: "2026-12-15T00:00:00.000Z" },
        ],
        guidanceState: {
            activePath: {
                summary: { totalSteps: 2, completedCount: 1, pendingCount: 1, skippedCount: 0, blockedCount: 0 },
                steps: [{ stepId: "step_1", title: "Verify Recon", status: "completed", priority: "Medium", targetModule: "Recon", rationale: "Baseline check" }],
                nextStepRecommendations: { recommendedNextAction: "Review Risk", priority: "High" },
            },
        },
        report: {
            executiveSummary: "Legacy AI executive summary.",
            target: "report-test.example",
        },
        createdAt: new Date("2026-12-15T00:00:00.000Z"),
        updatedAt: new Date("2026-12-15T01:00:00.000Z"),
    };
}

async function runTests() {
    console.log("=== Phase 6+ Stage 4: Integrated Investigation Report Tests ===");

    const fakeUserId = new mongoose.Types.ObjectId();
    const completeSample = buildCompleteSample(fakeUserId);
    const snapshotBefore = JSON.stringify(completeSample);

    // 1. Complete investigation report (Beginner & Analyst modes)
    const repBeginner1 = buildIntegratedReport(completeSample, { mode: "beginner" });
    const repBeginner2 = buildIntegratedReport(completeSample, { mode: "beginner" });
    const repAnalyst = buildIntegratedReport(completeSample, { mode: "analyst" });

    assert.strictEqual(repBeginner1.mode, "beginner");
    assert.strictEqual(repAnalyst.mode, "analyst");
    assert.strictEqual(repBeginner1.deterministicHash, repBeginner2.deterministicHash, "Output must be deterministic");
    assert.strictEqual(JSON.stringify(completeSample), snapshotBefore, "Must never mutate investigation");

    // Overview, Recon, Entities, Relationships, Findings, Evidence, Risk, Attack Surface, Graph, Timeline, Guidance
    assert.strictEqual(repBeginner1.overview.objectivesCompleted, 1);
    assert.strictEqual(repBeginner1.reconnaissanceIntelligence.availability, "Available");
    assert.strictEqual(repBeginner1.discoveredEntities.totalCount, 2);
    assert.strictEqual(repBeginner1.correlatedRelationships.totalCount, 2);
    assert.strictEqual(repBeginner1.correlatedRelationships.relationships[1].reviewStatus, "Reviewed");
    assert.strictEqual(repBeginner1.securityFindings.totalCount, 1);
    assert.strictEqual(repBeginner1.evidenceAndValidation.totalCount, 1);
    assert.strictEqual(repBeginner1.riskAssessment.overallRiskScore, 76);
    assert.strictEqual(repBeginner1.attackSurface.totalAssets, 1);
    assert.ok(repBeginner1.investigationTimeline.totalEvents >= 1);
    assert.strictEqual(repBeginner1.guidanceAndProgress.availability, "Available");

    // 6 & 7. Beginner vs Analyst differences (same underlying scores)
    assert.strictEqual(repBeginner1.riskAssessment.overallRiskScore, repAnalyst.riskAssessment.overallRiskScore);
    assert.ok(repBeginner1.limitationsAndCompleteness.beginnerGlossary, "Beginner mode includes glossary");
    assert.strictEqual(repAnalyst.limitationsAndCompleteness.beginnerGlossary, undefined, "Analyst mode omits beginner glossary");
    assert.ok(repAnalyst.riskAssessment.scoringConfig, "Analyst mode includes technical scoringConfig");
    assert.strictEqual(repBeginner1.riskAssessment.scoringConfig, null);

    // 8. Fact vs inference classification
    assert.ok(repBeginner1.factClassification.observedFacts.length >= 2);
    assert.strictEqual(repBeginner1.factClassification.inferredRelationships.length, 1);
    assert.strictEqual(repBeginner1.factClassification.aiGeneratedExplanations.length, 1);

    // 14. Secret redaction
    const serialized = JSON.stringify(repAnalyst);
    assert.ok(!serialized.includes("super_secret_token_12345"), "Bearer token must be redacted");
    assert.ok(!serialized.includes("sk_test_abcdef1234567890abcd"), "API key must be redacted");

    // 2-5, 13. Partial, no findings, no evidence, no risk assessment (never defaults to 50 or 0!)
    const minimal = buildIntegratedReport({ _id: new mongoose.Types.ObjectId(), target: "minimal.example" }, { mode: "analyst" });
    assert.strictEqual(minimal.securityFindings.availability, "Unavailable");
    assert.strictEqual(minimal.evidenceAndValidation.availability, "Unavailable");
    assert.strictEqual(minimal.riskAssessment.status, "unassessed");
    assert.strictEqual(minimal.riskAssessment.overallRiskScore, null, "Unassessed must stay null, never default score");
    assert.strictEqual(minimal.reconnaissanceIntelligence.availability, "Unavailable");

    const emptyFindingsInv = buildIntegratedReport({
        _id: new mongoose.Types.ObjectId(),
        target: "empty-findings.example",
        generatedFindings: { findings: [], evidenceCatalog: [] },
    });
    assert.strictEqual(emptyFindingsInv.securityFindings.availability, "Empty");

    // Database-backed API & Security Tests
    await mongoose.connect(process.env.MONGO_URI);
    const ts = Date.now();
    const userA = await User.create({ fullName: "IR User A", email: `ir_a_${ts}@example.com`, password: "Password123!" });
    const userB = await User.create({ fullName: "IR User B", email: `ir_b_${ts}@example.com`, password: "Password123!" });
    const invA = await Investigation.create({ ...buildCompleteSample(userA._id), _id: undefined });

    try {
        // 19. Invalid ObjectId -> 400
        const resBadId = createMockRes();
        await getIntegratedReportEndpoint({ params: { id: "bad-id" }, query: {}, user: { _id: userA._id } }, resBadId);
        assert.strictEqual(resBadId.statusCode, 400);

        // 20. Invalid mode -> 400
        const resBadMode = createMockRes();
        await getIntegratedReportEndpoint({ params: { id: String(invA._id) }, query: { mode: "standard" }, user: { _id: userA._id } }, resBadMode);
        assert.strictEqual(resBadMode.statusCode, 400);

        // 18. Ownership isolation -> 404
        const resCross = createMockRes();
        await getIntegratedReportEndpoint({ params: { id: String(invA._id) }, query: { mode: "analyst" }, user: { _id: userB._id } }, resCross);
        assert.strictEqual(resCross.statusCode, 404);

        // 16 & 17. Valid request -> 200 and no DB mutation
        const resOk = createMockRes();
        await getIntegratedReportEndpoint({ params: { id: String(invA._id) }, query: { mode: "analyst" }, user: { _id: userA._id } }, resOk);
        assert.strictEqual(resOk.statusCode, 200);
        assert.strictEqual(resOk.body.success, true);
        assert.strictEqual(resOk.body.data.riskAssessment.overallRiskScore, 76);

        // 21. Legacy /report compatibility
        const resLegacy = createMockRes();
        await getInvestigationReport({ params: { id: String(invA._id) }, user: { _id: userA._id } }, resLegacy);
        assert.strictEqual(resLegacy.statusCode, 200);
        assert.ok(resLegacy.body.report.executiveSummary);

        console.log("ALL INTEGRATED REPORT TESTS PASSED!");
    } finally {
        await Investigation.deleteOne({ _id: invA._id });
        await User.deleteMany({ _id: { $in: [userA._id, userB._id] } });
        await mongoose.disconnect();
    }
}

runTests().catch((err) => {
    console.error("Integrated Report test failed:", err);
    process.exit(1);
});
