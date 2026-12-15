const assert = require("assert");
const dns = require("dns");
const path = require("path");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const User = require("../models/User");
const {
    buildSafeExportFilename,
    buildJsonExportPayload,
    generatePdfBuffer,
} = require("../services/investigation/reportExportService");
const {
    exportReportJsonEndpoint,
    exportReportPdfEndpoint,
    getInvestigationReport,
} = require("../controllers/investigationController");

function createMockRes() {
    return {
        statusCode: 200,
        headers: {},
        body: null,
        setHeader(k, v) {
            this.headers[k.toLowerCase()] = v;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        send(payload) {
            this.body = payload;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
}

function buildExportSample(userId) {
    const longDesc = "Long wrapping verification text ".repeat(20) + "Bearer secret_export_tok_12345";
    const manyFindings = Array.from({ length: 18 }, (_, i) => ({
        findingId: `f-exp-${i + 1}`,
        title: `Security Finding #${i + 1} on export-test.example`,
        description: i === 0 ? longDesc : `Detailed finding description #${i + 1}`,
        severity: i === 0 ? "Critical" : i < 5 ? "High" : "Medium",
        category: "HTTP Headers",
        confidence: 85,
        confidenceLabel: "High",
        validationStatus: "validated",
        evidenceReferences: [`Evidence reference #${i + 1}`],
        supportingEntities: ["ent-dom"],
        recommendations: ["Harden configuration"],
    }));

    return {
        user: userId,
        target: "../../evil/export-test.example?x=1",
        domain: "export-test.example",
        status: "In Progress",
        progress: 75,
        mission: { title: "Stage 5 Export Verification", description: "Verify PDF & JSON export" },
        objectives: [
            { title: "Inspect DNS", completed: true },
            { title: "Export Report", completed: false },
        ],
        reconData: {
            scanMeta: { target: "export-test.example", scannedAt: "2026-12-15T00:00:00.000Z" },
            domain: { ipv4: ["93.184.216.34"], subdomains: ["api.export-test.example"] },
            headers: { findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "-" }] },
            ssl: { valid: true },
            whois: { registrar: "Example Registrar" },
        },
        osintCorrelation: {
            entities: [
                { id: "ent-dom", type: "Domain", value: "export-test.example", sources: ["DNS"] },
                { id: "ent-ip", type: "IP", value: "93.184.216.34", sources: ["DNS"] },
            ],
            relationships: [
                { id: "rel-1", sourceId: "ent-dom", targetId: "ent-ip", sourceValue: "export-test.example", targetValue: "93.184.216.34", type: "resolves_to", confidence: 95, directObservation: true, evidences: ["A record"] },
            ],
        },
        relationshipReviews: { "rel-1": { status: "Reviewed" } },
        generatedFindings: {
            findings: manyFindings,
            evidenceCatalog: [
                { evidenceId: "ev-1", sourceType: "http_header", sourceModule: "Headers", originalReference: "Missing CSP", verificationStatus: "Verified", findingIds: ["f-exp-1"] },
            ],
            evidenceValidation: { totalEvidenceRecords: 1, missingReferenceCount: 0, brokenReferenceCount: 0, conflictingEvidenceCount: 0, isIntegrityValid: true },
        },
        customRiskAssessment: {
            assessedAt: "2026-12-15T00:10:00.000Z",
            summary: { overallRiskScore: 84, overallRiskCategory: "High" },
            assessments: [
                { assessmentId: "risk-1", title: "Missing CSP", category: "HTTP Headers", riskScore: 84, riskCategory: "High", severity: "Critical", exposureLabel: "External Exposure", calculationBreakdown: { severity: 85 } },
            ],
        },
        attackSurfaceMap: {
            nodes: [{ id: "ent-dom", type: "Domain", value: "export-test.example", exposureStatus: "External Exposure", maxRiskScore: 84, riskCategory: "High", sources: ["DNS"] }],
            edges: [],
        },
        guidanceState: {
            activePath: {
                summary: { totalSteps: 1, completedCount: 1, pendingCount: 0, skippedCount: 0, blockedCount: 0 },
                steps: [{ stepId: "step_1", title: "Verify Recon", status: "completed", priority: "Medium", targetModule: "Recon", rationale: "Done" }],
                nextStepRecommendations: { recommendedNextAction: "Finalize report" },
            },
        },
        createdAt: new Date("2026-12-15T00:00:00.000Z"),
        updatedAt: new Date("2026-12-15T01:00:00.000Z"),
    };
}

async function runTests() {
    console.log("=== Phase 6+ Stage 5: PDF and JSON Report Export Tests ===");

    // 1. Filename sanitization (path traversal & special chars blocked)
    const safePdf = buildSafeExportFilename("../../evil/target.com?x=1", "beginner", "pdf");
    assert.ok(!safePdf.includes("..") && !safePdf.includes("/") && !safePdf.includes("\\"));
    assert.match(safePdf, /^forenx_investigation_.*_\d{4}-\d{2}-\d{2}_beginner\.pdf$/);

    const safeJson = buildSafeExportFilename("example.com", "analyst", "json");
    assert.match(safeJson, /^forenx_investigation_example\.com_\d{4}-\d{2}-\d{2}_analyst\.json$/);

    const fakeUserId = new mongoose.Types.ObjectId();
    const sample = { _id: new mongoose.Types.ObjectId(), ...buildExportSample(fakeUserId) };
    const beforeSample = JSON.stringify(sample);

    // 2. JSON export tests
    const jsonBeg = buildJsonExportPayload(sample, { mode: "beginner" });
    const jsonAna = buildJsonExportPayload(sample, { mode: "analyst" });
    const parsedBeg = JSON.parse(jsonBeg.content);
    const parsedAna = JSON.parse(jsonAna.content);
    assert.strictEqual(parsedBeg.schemaVersion, "1.0.0");
    assert.strictEqual(parsedBeg.mode, "beginner");
    assert.strictEqual(parsedAna.mode, "analyst");
    assert.strictEqual(parsedBeg.securityFindings.totalCount, 18);
    assert.strictEqual(parsedBeg.correlatedRelationships.relationships[0].reviewStatus, "Reviewed");
    assert.strictEqual(parsedBeg.riskAssessment.overallRiskScore, 84);
    assert.ok(parsedBeg.deterministicHash);
    assert.ok(!jsonBeg.content.includes("secret_export_tok_12345"), "Secret token must be redacted in JSON export");

    // 3. PDF export tests (signature, multi-page, Beginner vs Analyst, missing-data safety)
    const pdfBeg = await generatePdfBuffer(sample, { mode: "beginner" });
    const pdfAna = await generatePdfBuffer(sample, { mode: "analyst" });
    assert.strictEqual(pdfBeg.buffer.slice(0, 5).toString("ascii"), "%PDF-", "Must start with %PDF- signature");
    assert.strictEqual(pdfAna.buffer.slice(0, 5).toString("ascii"), "%PDF-");
    assert.ok(pdfBeg.buffer.length > 4000, "Multi-page populated PDF should be substantial");
    assert.ok(pdfBeg.buffer.toString("latin1").includes("%%EOF"), "PDF must terminate cleanly with %%EOF");

    // Missing data PDF safety (unassessed risk, no findings)
    const minimalPdf = await generatePdfBuffer({ _id: new mongoose.Types.ObjectId(), target: "minimal.example" }, { mode: "analyst" });
    assert.strictEqual(minimalPdf.buffer.slice(0, 5).toString("ascii"), "%PDF-");
    assert.ok(minimalPdf.buffer.toString("latin1").includes("%%EOF"));

    assert.strictEqual(JSON.stringify(sample), beforeSample, "Export must never mutate investigation");

    // 4. Controller & Security tests (DB-backed)
    await mongoose.connect(process.env.MONGO_URI);
    const ts = Date.now();
    const userA = await User.create({ fullName: "Export User A", email: `exp_a_${ts}@example.com`, password: "Password123!" });
    const userB = await User.create({ fullName: "Export User B", email: `exp_b_${ts}@example.com`, password: "Password123!" });
    const invA = await Investigation.create(buildExportSample(userA._id));

    try {
        // Invalid ObjectId -> 400
        const rBadId = createMockRes();
        await exportReportPdfEndpoint({ params: { id: "bad-id" }, query: {}, user: { _id: userA._id } }, rBadId);
        assert.strictEqual(rBadId.statusCode, 400);

        // Invalid mode -> 400
        const rBadMode = createMockRes();
        await exportReportJsonEndpoint({ params: { id: String(invA._id) }, query: { mode: "standard" }, user: { _id: userA._id } }, rBadMode);
        assert.strictEqual(rBadMode.statusCode, 400);

        // Cross-user -> 404
        const rCross = createMockRes();
        await exportReportPdfEndpoint({ params: { id: String(invA._id) }, query: { mode: "analyst" }, user: { _id: userB._id } }, rCross);
        assert.strictEqual(rCross.statusCode, 404);

        // Valid JSON download headers & body -> 200
        const rJsonOk = createMockRes();
        await exportReportJsonEndpoint({ params: { id: String(invA._id) }, query: { mode: "analyst" }, user: { _id: userA._id } }, rJsonOk);
        assert.strictEqual(rJsonOk.statusCode, 200);
        assert.match(rJsonOk.headers["content-type"], /^application\/json/);
        assert.match(rJsonOk.headers["content-disposition"], /^attachment; filename="forenx_investigation_/);
        assert.ok(!String(rJsonOk.body).includes("secret_export_tok_12345"));

        // Valid PDF download headers & buffer -> 200
        const rPdfOk = createMockRes();
        await exportReportPdfEndpoint({ params: { id: String(invA._id) }, query: { mode: "beginner" }, user: { _id: userA._id } }, rPdfOk);
        assert.strictEqual(rPdfOk.statusCode, 200);
        assert.strictEqual(rPdfOk.headers["content-type"], "application/pdf");
        assert.match(rPdfOk.headers["content-disposition"], /^attachment; filename="forenx_investigation_.*_beginner\.pdf"$/);
        assert.strictEqual(rPdfOk.body.slice(0, 5).toString("ascii"), "%PDF-");

        // Legacy /report still works
        const rLeg = createMockRes();
        await getInvestigationReport({ params: { id: String(invA._id) }, user: { _id: userA._id } }, rLeg);
        assert.strictEqual(rLeg.statusCode, 200);

        console.log("ALL REPORT EXPORT TESTS PASSED!");
    } finally {
        await Investigation.deleteOne({ _id: invA._id });
        await User.deleteMany({ _id: { $in: [userA._id, userB._id] } });
        await mongoose.disconnect();
    }
}

runTests().catch((err) => {
    console.error("Report Export test failed:", err);
    process.exit(1);
});
