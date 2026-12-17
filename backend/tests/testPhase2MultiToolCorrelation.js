const assert = require("assert");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const { analyzeCrossToolRecords } = require("../services/intelligence/correlation/crossToolAnalyzer");
const { correlateEvidenceForPair } = require("../services/intelligence/correlation/evidenceCorrelator");
const { classifyFindingDuplicatePair, DUPLICATE_CATEGORIES } = require("../services/intelligence/correlation/duplicateDetector");
const { detectContradictions } = require("../services/intelligence/correlation/contradictionDetector");
const { correlateFindingsSemantically } = require("../services/intelligence/correlation/semanticCorrelator");
const { buildMultiToolCorrelationReport, reviewMultiToolCorrelation, MTC_REVIEW_PREFIX } = require("../services/intelligence/correlation/multiToolCorrelationService");
const { getMultiToolCorrelationsEndpoint } = require("../controllers/intelligenceFoundationController");
const { aiCache } = require("../services/ai/aiCache");

function createTestInvestigation() {
    const invId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const inv = {
        _id: invId,
        user: userId,
        target: "correlate-test.example",
        domain: "correlate-test.example",
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T11:00:00.000Z",
        reconData: {
            scanMeta: { target: "correlate-test.example", scannedAt: "2026-12-01T10:05:00.000Z" },
            domain: {
                domain: "correlate-test.example",
                ipAddresses: ["93.184.216.34"],
                nameServers: ["ns1.correlate-test.example"],
                mxRecords: [{ exchange: "mail.correlate-test.example", priority: 10 }],
            },
            website: {
                finalUrl: "https://correlate-test.example",
                statusCode: 200,
                server: "nginx",
            },
            ssl: { valid: true, expired: false, issuer: { O: "Let's Encrypt" }, subject: { CN: "correlate-test.example" }, validTo: "2027-01-01" },
            headers: {
                server: "nginx",
                findings: [{ header: "Content-Security-Policy", status: "Missing" }],
            },
            technology: [{ name: "Nginx", category: "Web Servers" }],
            findings: [
                {
                    id: "f-csp-1",
                    title: "Missing Content-Security-Policy Header",
                    category: "Security Headers",
                    severity: "Medium",
                    description: "CSP header is not configured on https://correlate-test.example",
                    affectedAsset: "https://correlate-test.example",
                    sourceModule: "Security Header Analysis",
                    evidence: "Content-Security-Policy header missing",
                },
                {
                    id: "f-csp-2",
                    title: "Script Injection Protection Absent",
                    category: "Security Headers",
                    severity: "Medium",
                    description: "Website lacks Content Security Policy controls against XSS",
                    affectedAsset: "https://correlate-test.example",
                    sourceModule: "Website Inspector",
                    evidence: "No CSP directive observed",
                },
            ],
        },
        relationshipReviews: {
            "rel_existing_phase4": {
                status: "Reviewed",
                auditTrail: [{ action: "Reviewed", note: "Phase 4 review", reviewedBy: String(userId), reviewedAt: "2026-12-01T10:30:00.000Z" }],
            },
        },
    };
    inv.osintCorrelation = runInvestigationCorrelation(inv);
    inv.generatedFindings = generateCorrelatedFindingsReport(inv);
    return inv;
}

async function runTests() {
    console.log("Running Phase 2 Multi-Tool Finding Correlation tests...");
    aiCache.clear();

    // 1. Cross-Tool Analyzer Tests
    {
        const inv = createTestInvestigation();
        const xt = analyzeCrossToolRecords(inv);
        assert.ok(xt.candidatePairs.length > 0, "Should detect cross-tool pairs with shared indicators");
        assert.ok(
            xt.candidatePairs.every((p) => p.attributionDisclaimer.includes("do not by themselves establish common ownership")),
            "Must include non-attribution disclaimer"
        );

        // Unrelated records should not be correlated just because they share an investigation
        const unrelated = analyzeCrossToolRecords({
            _id: new mongoose.Types.ObjectId(),
            reconData: {
                whois: { registrar: "RegistrarA" },
                technology: [{ name: "React" }],
            },
        });
        assert.strictEqual(unrelated.candidatePairs.length, 0, "Unrelated records must not be correlated");
    }

    // 2. Semantic Correlation Tests (AI valid, Ollama offline, malformed AI JSON)
    {
        const recA = { recordId: "norm_fnd_1", title: "Missing Content-Security-Policy Header", summary: "CSP absent", payload: { category: "Headers" }, provenance: { sourceModule: "Security Header Analysis" } };
        const recB = { recordId: "norm_fnd_2", title: "XSS Script Policy Not Enforced", summary: "No content security policy directive", payload: { category: "Headers" }, provenance: { sourceModule: "Website Inspector" } };

        const aiOk = await correlateFindingsSemantically([recA, recB], {
            skipCache: true,
            askFn: async () => ({
                success: true,
                model: "qwen3:4b",
                response: JSON.stringify({
                    matches: [{ recordAId: "norm_fnd_1", recordBId: "norm_fnd_2", similarityScore: 84, explanation: "Both refer to missing CSP protection." }],
                }),
            }),
        });
        assert.strictEqual(aiOk.matches.length, 1);
        assert.strictEqual(aiOk.matches[0].isVerifiedRelationship, false, "Semantic match must not be marked verified");

        const offline = await correlateFindingsSemantically([recA, recB], {
            skipCache: true,
            askFn: async () => ({ success: false, message: "connect ECONNREFUSED" }),
        });
        assert.strictEqual(offline.aiExecution.fallbackUsed, true);
        assert.ok(offline.matches.length >= 1, "Deterministic semantic fallback should detect CSP synonym overlap");

        const malformed = await correlateFindingsSemantically([recA, recB], {
            skipCache: true,
            askFn: async () => ({ success: true, response: '{"matches":[{"recordAId":"bad_id","recordBId":"norm_fnd_2","similarityScore":999,"explanation":""}]}' }),
        });
        assert.strictEqual(malformed.aiExecution.fallbackUsed, true, "Invalid AI schema must fall back deterministically");
    }

    // 3. Evidence Correlation Tests (deduplication + conflict)
    {
        const ev1 = { evidenceId: "ev_1", sourceModule: "Security Header Analysis", description: "Missing CSP", verificationStatus: "Verified" };
        const ev2 = { evidenceId: "ev_2", sourceModule: "Website Inspector", description: "Conflicting CSP", verificationStatus: "Conflicting" };
        const rA = { recordType: "finding", payload: { linkedEvidence: [ev1, ev1] }, provenance: { sourceModule: "Security Header Analysis" } };
        const rB = { recordType: "finding", payload: { linkedEvidence: [ev1, ev2] }, provenance: { sourceModule: "Website Inspector" } };

        const evCorr = correlateEvidenceForPair(rA, rB);
        assert.strictEqual(evCorr.supportingEvidenceIds.length, 1, "Duplicate evidence must not inflate count");
        assert.strictEqual(evCorr.conflictingEvidenceIds.length, 1, "Conflicting evidence must be preserved");
        assert.strictEqual(evCorr.sharedEvidenceIds.length, 1);
    }

    // 4. Duplicate Detection Tests (all 5 classifications, non-destructive)
    {
        const f1 = { recordId: "f1", title: "Missing CSP Header", summary: "CSP not found", payload: { category: "Headers" } };
        const f2 = { recordId: "f2", title: "Missing CSP Header", summary: "CSP not found", payload: { category: "Headers" } };
        const f3 = { recordId: "f3", title: "missing csp header!", summary: "Different wording", payload: { category: "Headers" } };
        const f4 = { recordId: "f4", title: "Script Policy Absent", summary: "XSS defense missing", payload: { category: "Headers" } };
        const f5 = { recordId: "f5", title: "Missing CSP and HSTS Headers", summary: "CSP missing on site", payload: { category: "Headers" } };
        const f6 = { recordId: "f6", title: "Open SSH Port 22", summary: "Network service exposed", payload: { category: "Network" } };

        assert.strictEqual(classifyFindingDuplicatePair(f1, f2).classification, DUPLICATE_CATEGORIES.EXACT);
        assert.strictEqual(classifyFindingDuplicatePair(f1, f3).classification, DUPLICATE_CATEGORIES.NORMALIZED);
        assert.strictEqual(
            classifyFindingDuplicatePair(f1, f4, { similarityScore: 78, explanation: "Semantic match" }).classification,
            DUPLICATE_CATEGORIES.SEMANTIC
        );
        assert.strictEqual(classifyFindingDuplicatePair(f1, f5).classification, DUPLICATE_CATEGORIES.PARTIAL_OVERLAP);
        assert.strictEqual(classifyFindingDuplicatePair(f1, f6).classification, DUPLICATE_CATEGORIES.DISTINCT);
        assert.strictEqual(classifyFindingDuplicatePair(f1, f2).autoMerged, false);
    }

    // 5. Contradiction Detection Tests (direct conflict, temporal difference, missing timestamp)
    {
        const sameTimeConflicts = detectContradictions([
            {
                recordId: "dom1",
                recordType: "domain_recon",
                payload: { ipAddresses: ["1.1.1.1"] },
                provenance: { sourceModule: "Recon Engine", observedAt: "2026-12-01T10:00:00.000Z" },
            },
            {
                recordId: "dns1",
                recordType: "dns_analysis",
                payload: { a: ["2.2.2.2"] },
                provenance: { sourceModule: "Domain & DNS", observedAt: "2026-12-01T10:00:10.000Z" },
            },
        ]);
        assert.strictEqual(sameTimeConflicts.length, 1);
        assert.strictEqual(sameTimeConflicts[0].validationStatus, "Contradicted");

        const temporalDiff = detectContradictions([
            {
                recordId: "hdr1",
                recordType: "security_headers",
                payload: { server: "nginx" },
                provenance: { sourceModule: "Security Header Analysis", observedAt: "2026-12-01T10:00:00.000Z" },
            },
            {
                recordId: "tech1",
                recordType: "technology",
                payload: { technologies: [{ name: "Apache" }] },
                provenance: { sourceModule: "Technology Detection", observedAt: "2026-12-01T12:00:00.000Z" },
            },
        ]);
        assert.strictEqual(temporalDiff.length, 1);
        assert.strictEqual(temporalDiff[0].validationStatus, "Pending Review");
        assert.strictEqual(temporalDiff[0].timestamps.temporalDifferenceDetected, true);

        const missingTs = detectContradictions([
            { recordId: "ssl1", recordType: "ssl_tls", payload: { valid: true, expired: false }, provenance: { sourceModule: "SSL/TLS" } },
            { recordId: "f_exp", recordType: "finding", title: "Expired SSL Certificate", provenance: { sourceModule: "Finding Generator" } },
        ]);
        assert.strictEqual(missingTs.length, 1);
        assert.strictEqual(missingTs[0].validationStatus, "Inconclusive");
    }

    // 6. Full Report, Score Separation & Analyst Review Namespace Preservation
    {
        const inv = createTestInvestigation();
        const report = await buildMultiToolCorrelationReport(inv, {
            skipCache: true,
            askFn: async () => ({ success: false, message: "offline" }),
        });

        assert.ok(report.correlations.length > 0, "Should generate multi-tool correlations");
        const first = report.correlations[0];
        assert.ok(typeof first.deterministicScore === "number");
        assert.ok(first.deterministicBreakdown);
        assert.ok("evidenceConfidence" in first);
        assert.ok("aiSemanticSimilarity" in first);
        assert.strictEqual(first.analystReviewStatus, "Pending Review");

        const reviewRes = await reviewMultiToolCorrelation({
            investigation: inv,
            correlationId: first.correlationId,
            action: "Accepted",
            note: "Confirmed cross-tool link",
            userId: inv.user,
        });

        assert.ok(reviewRes.updatedReviews["rel_existing_phase4"], "Existing Phase 4 relationship review must be preserved");
        assert.strictEqual(reviewRes.updatedReviews["rel_existing_phase4"].status, "Reviewed");
        assert.strictEqual(reviewRes.updatedReviews[`${MTC_REVIEW_PREFIX}${first.correlationId}`].status, "Accepted");
        assert.strictEqual(reviewRes.correlation.reviewAuditTrail.length, 1);
    }

    // 7. Security: Cross-user isolation & invalid ID via controller
    {
        const origFindById = Investigation.findById;
        try {
            const ownerId = new mongoose.Types.ObjectId();
            const otherId = new mongoose.Types.ObjectId();
            const invId = new mongoose.Types.ObjectId();
            Investigation.findById = async () => ({ _id: invId, user: ownerId, target: "private.example" });

            const mockRes = () => {
                const r = { statusCode: 200, body: null };
                r.status = (c) => { r.statusCode = c; return r; };
                r.json = (b) => { r.body = b; return r; };
                return r;
            };

            const resCross = mockRes();
            await getMultiToolCorrelationsEndpoint({ params: { id: String(invId) }, query: {}, user: { _id: otherId } }, resCross);
            if (resCross.statusCode !== 403) console.error("Unexpected resCross:", resCross.statusCode, resCross.body);
            assert.strictEqual(resCross.statusCode, 403);

            const resBadId = mockRes();
            await getMultiToolCorrelationsEndpoint({ params: { id: "bad-id" }, query: {}, user: { _id: ownerId } }, resBadId);
            assert.strictEqual(resBadId.statusCode, 400);
        } finally {
            Investigation.findById = origFindById;
        }
    }

    console.log("ALL PHASE 2 MULTI-TOOL CORRELATION TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
