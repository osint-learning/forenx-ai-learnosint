const assert = require("assert");
const dns = require("dns");
const path = require("path");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const User = require("../models/User");
const {
    getUnifiedDashboardOverview,
    getAggregatedFindings,
    getAggregatedRisk,
    getAggregatedAttackSurface,
} = require("../services/investigation/intelligenceDashboardService");
const {
    getDashboardOverviewEndpoint,
    getDashboardFindingsEndpoint,
    getDashboardRiskEndpoint,
    getDashboardAttackSurfaceEndpoint,
} = require("../controllers/intelligenceDashboardController");

function createMockRes() {
    const res = {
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
    return res;
}

async function runTests() {
    await mongoose.connect(process.env.MONGO_URI);
    const ts = Date.now();
    const userA = await User.create({
        fullName: "Phase6 User A",
        email: `p6_a_${ts}@example.com`,
        password: "Password123!",
    });
    const userB = await User.create({
        fullName: "Phase6 User B",
        email: `p6_b_${ts}@example.com`,
        password: "Password123!",
    });

    const createdInvIds = [];
    try {
        console.log("=== Phase 6: Unified Intelligence Dashboard Tests ===");

        // 1. Empty user dashboard
        const emptyOverview = await getUnifiedDashboardOverview(userA._id);
        assert.strictEqual(emptyOverview.investigationStats.totalInvestigations, 0);
        assert.strictEqual(emptyOverview.findingStats.totalFindings, 0);
        assert.strictEqual(emptyOverview.riskStats.averageRiskScore, null);
        assert.strictEqual(emptyOverview.assetStats.totalUniqueAssets, 0);

        // 2. Create multi-investigation dataset for User A (with duplicate finding in inv1, overlapping asset across inv1 & inv2, and unassessed inv3)
        const inv1 = await Investigation.create({
            user: userA._id,
            target: "alpha.example",
            domain: "alpha.example",
            status: "In Progress",
            progress: 50,
            reconData: { scanMeta: { target: "alpha.example" } },
            osintCorrelation: {
                entities: [
                    { id: "ent-dom-1", type: "Domain", value: "alpha.example", label: "alpha.example", sources: ["DNS"], evidences: ["A record"] },
                    { id: "ent-ip-1", type: "IP", value: "93.184.216.34", label: "93.184.216.34", sources: ["DNS"], evidences: ["IPv4"] },
                ],
                relationships: [{ id: "rel-1", source: "ent-dom-1", target: "ent-ip-1", type: "resolves_to" }],
            },
            generatedFindings: {
                findings: [
                    {
                        findingId: "f-csp-alpha",
                        title: "Missing Content-Security-Policy",
                        category: "HTTP Headers",
                        severity: "High",
                        confidence: 85,
                        validationStatus: "validated",
                        evidenceReferences: ["CSP header missing"],
                        affectedAssets: ["alpha.example"],
                        supportingEntities: ["ent-dom-1"],
                    },
                    // Duplicate ID inside same investigation -> must NOT double-count
                    {
                        findingId: "f-csp-alpha",
                        title: "Missing Content-Security-Policy",
                        category: "HTTP Headers",
                        severity: "High",
                        confidence: 85,
                        validationStatus: "validated",
                        evidenceReferences: ["CSP header missing"],
                    },
                    {
                        findingId: "f-tls-alpha",
                        title: "Weak TLS Cipher",
                        category: "SSL/TLS",
                        severity: "Critical",
                        confidence: 35,
                        validationStatus: "unvalidated",
                        evidenceReferences: [],
                        affectedAssets: ["alpha.example"],
                        supportingEntities: ["ent-dom-1"],
                    },
                ],
                evidenceCatalog: [{ id: "ev-1", title: "CSP Missing" }],
            },
            customRiskAssessment: {
                assessedAt: "2026-12-13T00:00:00.000Z",
                summary: { overallRiskScore: 82, overallRiskCategory: "High", counts: { critical: 1, high: 1, medium: 0, low: 0, informational: 0, insufficientEvidence: 0 } },
                assessments: [
                    {
                        assessmentId: "risk-1",
                        title: "Weak TLS Cipher",
                        category: "SSL/TLS",
                        riskScore: 91,
                        riskCategory: "Critical",
                        severity: "Critical",
                        exposureLabel: "External Exposure",
                        evidenceReferences: ["TLS 1.0"],
                        relatedEntities: ["ent-dom-1"],
                    },
                ],
            },
            attackSurfaceMap: {
                nodes: [
                    {
                        id: "ent-dom-1",
                        type: "Domain",
                        value: "alpha.example",
                        label: "alpha.example",
                        sources: ["DNS", "HTTP"],
                        evidences: ["A record"],
                        maxRiskScore: 91,
                        riskCategory: "Critical",
                        exposureStatus: "External Exposure",
                        linkedFindings: [{ findingId: "f-csp-alpha", title: "Missing Content-Security-Policy", severity: "High", confidence: 85 }],
                    },
                    {
                        id: "ent-ip-1",
                        type: "IP",
                        value: "93.184.216.34",
                        label: "93.184.216.34",
                        sources: ["DNS"],
                        evidences: ["IPv4"],
                        maxRiskScore: null,
                        riskCategory: null,
                        exposureStatus: "Observed",
                        linkedFindings: [],
                    },
                ],
                edges: [{ id: "rel-1", source: "ent-dom-1", target: "ent-ip-1", type: "resolves_to" }],
            },
        });
        createdInvIds.push(inv1._id);

        const inv2 = await Investigation.create({
            user: userA._id,
            target: "beta.example",
            domain: "beta.example",
            status: "Completed",
            progress: 100,
            reconData: { scanMeta: { target: "beta.example" } },
            osintCorrelation: {
                entities: [
                    { id: "ent-dom-2", type: "Domain", value: "beta.example", label: "beta.example", sources: ["DNS"] },
                    // Shared IP across inv1 and inv2 -> global unique assets must deduplicate!
                    { id: "ent-ip-2", type: "IP", value: "93.184.216.34", label: "93.184.216.34", sources: ["WHOIS"] },
                ],
                relationships: [],
            },
            generatedFindings: {
                findings: [
                    {
                        findingId: "f-csp-beta",
                        title: "Missing Content-Security-Policy",
                        category: "HTTP Headers",
                        severity: "Medium",
                        confidence: 65,
                        validationStatus: "unvalidated",
                        evidenceReferences: ["CSP header missing on beta"],
                        affectedAssets: ["beta.example"],
                    },
                ],
                evidenceCatalog: [{ id: "ev-2", title: "CSP Beta" }],
            },
            customRiskAssessment: {
                assessedAt: "2026-12-13T01:00:00.000Z",
                summary: { overallRiskScore: 50, overallRiskCategory: "Medium" },
                assessments: [
                    {
                        assessmentId: "risk-2",
                        title: "Missing Content-Security-Policy",
                        category: "HTTP Headers",
                        riskScore: 50,
                        riskCategory: "Medium",
                        severity: "Medium",
                        exposureLabel: "HTTP Header Exposure",
                        evidenceReferences: ["CSP"],
                        relatedEntities: ["ent-dom-2"],
                    },
                ],
            },
        });
        createdInvIds.push(inv2._id);

        // Unassessed investigation
        const inv3 = await Investigation.create({
            user: userA._id,
            target: "unassessed.example",
            domain: "unassessed.example",
            status: "In Progress",
            progress: 10,
            reconData: { scanMeta: { target: "unassessed.example" } },
        });
        createdInvIds.push(inv3._id);

        // User B investigation (must NEVER leak into User A's dashboard)
        const invB = await Investigation.create({
            user: userB._id,
            target: "secret-b.example",
            domain: "secret-b.example",
            status: "In Progress",
            reconData: { scanMeta: { target: "secret-b.example" } },
            generatedFindings: {
                findings: [{ findingId: "f-secret-b", title: "User B Secret Finding", category: "DNS", severity: "Critical", confidence: 99 }],
            },
        });
        createdInvIds.push(invB._id);

        // 3. Overview assertions
        const ovAll = await getUnifiedDashboardOverview(userA._id);
        assert.strictEqual(ovAll.investigationStats.totalInvestigations, 3);
        assert.strictEqual(ovAll.investigationStats.activeInvestigations, 2);
        assert.strictEqual(ovAll.investigationStats.completedInvestigations, 1);
        assert.strictEqual(ovAll.findingStats.totalFindings, 3, "Duplicate findingId inside inv1 must not double-count");
        assert.strictEqual(ovAll.findingStats.critical, 1);
        assert.strictEqual(ovAll.findingStats.high, 1);
        assert.strictEqual(ovAll.findingStats.medium, 1);
        assert.strictEqual(ovAll.findingStats.validated, 1);
        assert.strictEqual(ovAll.findingStats.unresolved, 2);
        assert.strictEqual(ovAll.riskStats.assessedInvestigations, 2);
        assert.strictEqual(ovAll.riskStats.unassessedInvestigations, 1);
        assert.strictEqual(ovAll.riskStats.averageRiskScore, 66, "Mean of 82 and 50 only (unassessed excluded)");
        assert.strictEqual(ovAll.assetStats.totalUniqueAssets, 3, "alpha.example + beta.example + shared 93.184.216.34 = 3 unique");
        assert.strictEqual(ovAll.dataCompleteness.withoutRiskAssessment, 1);
        assert.strictEqual(ovAll.dataCompleteness.withoutFindings, 1);

        // Single investigation scope
        const ovSingle = await getUnifiedDashboardOverview(userA._id, { investigationId: String(inv1._id) });
        assert.strictEqual(ovSingle.scope, "investigation");
        assert.strictEqual(ovSingle.investigationStats.totalInvestigations, 1);
        assert.strictEqual(ovSingle.findingStats.totalFindings, 2);

        // 4. Findings aggregation, filters, pagination, patterns & evidence coverage
        const fAll = await getAggregatedFindings(userA._id, { page: 1, limit: 2 });
        assert.strictEqual(fAll.pagination.total, 3);
        assert.strictEqual(fAll.findings.length, 2);
        assert.strictEqual(fAll.evidenceCoverage.totalWithEvidence, 2);
        assert.strictEqual(fAll.evidenceCoverage.totalWithoutEvidence, 1);
        assert.ok(fAll.correlationAnalytics.repeatedPatterns.some((p) => p.title === "Missing Content-Security-Policy" && p.investigationCount === 2));

        const fCrit = await getAggregatedFindings(userA._id, { severity: "Critical", confidenceMax: 40 });
        assert.strictEqual(fCrit.pagination.total, 1);
        assert.strictEqual(fCrit.findings[0].findingId, "f-tls-alpha");

        const fSearch = await getAggregatedFindings(userA._id, { search: "beta" });
        assert.strictEqual(fSearch.pagination.total, 1);
        assert.strictEqual(fSearch.findings[0].investigationTarget, "beta.example");

        // 5. Risk aggregation, matrix dimensions, immutability
        const rAll = await getAggregatedRisk(userA._id);
        assert.strictEqual(rAll.overallOverview.assessedInvestigations, 2);
        assert.strictEqual(rAll.overallOverview.unassessedInvestigations, 1);
        assert.strictEqual(rAll.overallOverview.averageRiskScore, 66);
        assert.deepStrictEqual(rAll.riskMatrix.dimensions, { rows: "severity", columns: "exposureLabel" });
        assert.strictEqual(rAll.riskMatrix.cells.length, 2);
        assert.strictEqual(rAll.assessments[0].riskScore, 91, "Persisted risk score must remain unmodified");

        const rHigh = await getAggregatedRisk(userA._id, { riskLevel: "Critical" });
        assert.strictEqual(rHigh.pagination.total, 1);

        // 6. Attack surface deduplication & filters
        const asAll = await getAggregatedAttackSurface(userA._id);
        assert.strictEqual(asAll.summary.totalUniqueAssets, 3);
        const sharedIp = asAll.assets.find((a) => a.value === "93.184.216.34");
        assert.ok(sharedIp && sharedIp.investigationCount === 2, "Shared IP must preserve both investigation references");
        assert.ok(sharedIp.sources.includes("DNS") && sharedIp.sources.includes("WHOIS"));

        const asDomains = await getAggregatedAttackSurface(userA._id, { entityType: "Domain", riskLevel: "Critical" });
        assert.strictEqual(asDomains.assets.length, 1);
        assert.strictEqual(asDomains.assets[0].value, "alpha.example");

        const asExp = await getAggregatedAttackSurface(userA._id, { exposureStatus: "External Exposure", search: "alpha" });
        assert.strictEqual(asExp.assets.length, 1);

        // 7. Security & Controller validation tests (cross-user isolation, 400, 404)
        const resCross = createMockRes();
        await getDashboardOverviewEndpoint({ user: { _id: userA._id }, query: { investigationId: String(invB._id) } }, resCross);
        assert.strictEqual(resCross.statusCode, 404, "Querying another user's investigationId must return 404");

        const resBadId = createMockRes();
        await getDashboardFindingsEndpoint({ user: { _id: userA._id }, query: { investigationId: "not-an-objectid" } }, resBadId);
        assert.strictEqual(resBadId.statusCode, 400);

        const resBadLimit = createMockRes();
        await getDashboardRiskEndpoint({ user: { _id: userA._id }, query: { limit: "999" } }, resBadLimit);
        assert.strictEqual(resBadLimit.statusCode, 400);

        const resOk = createMockRes();
        await getDashboardAttackSurfaceEndpoint({ user: { _id: userA._id }, query: { page: "1", limit: "10" } }, resOk);
        assert.strictEqual(resOk.statusCode, 200);
        assert.strictEqual(resOk.body.success, true);

        console.log("ALL PHASE 6 UNIFIED DASHBOARD TESTS PASSED!");
    } finally {
        if (createdInvIds.length > 0) {
            await Investigation.deleteMany({ _id: { $in: createdInvIds } });
        }
        await User.deleteMany({ _id: { $in: [userA._id, userB._id] } });
        await mongoose.disconnect();
    }
}

runTests().catch((err) => {
    console.error("Phase 6 test failed:", err);
    process.exit(1);
});
