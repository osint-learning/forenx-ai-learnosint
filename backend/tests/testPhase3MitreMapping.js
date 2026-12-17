const assert = require("assert");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const {
    validateAndParseStixBundle,
    importStixBundle,
    resetKnowledgeBaseToDefault,
    getKnowledgeBaseMetadata,
    listTactics,
    getTechniqueById,
} = require("../services/intelligence/mitre/mitreKnowledgeBaseService");
const { analyzeFindingsForMitre } = require("../services/intelligence/mitre/findingTechniqueAnalyzer");
const { suggestAiMitreMappings } = require("../services/intelligence/mitre/aiMitreMapper");
const { validateMitreMapping, VALIDATION_STATUSES } = require("../services/intelligence/mitre/mitreMappingValidator");
const { buildMitreMappingReport, reviewMitreMapping, MITRE_REVIEW_PREFIX } = require("../services/intelligence/mitre/mitreMappingService");
const { getMitreMappingsEndpoint, getMitreTechniqueByIdEndpoint } = require("../controllers/intelligenceFoundationController");
const { aiCache } = require("../services/ai/aiCache");

function createTestInvestigation() {
    const invId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const inv = {
        _id: invId,
        user: userId,
        target: "mitre-test.example",
        domain: "mitre-test.example",
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T11:00:00.000Z",
        reconData: {
            scanMeta: { target: "mitre-test.example", scannedAt: "2026-12-01T10:05:00.000Z" },
            domain: {
                domain: "mitre-test.example",
                ipAddresses: ["93.184.216.34"],
                nameServers: ["ns1.mitre-test.example"],
                mxRecords: [{ exchange: "mail.mitre-test.example", priority: 10 }],
            },
            website: { finalUrl: "https://mitre-test.example", statusCode: 200, server: "nginx" },
            ssl: { valid: true, expired: false, issuer: { O: "Let's Encrypt" }, subject: { CN: "mitre-test.example" } },
            headers: {
                server: "nginx",
                findings: [{ header: "Content-Security-Policy", status: "Missing" }],
            },
            technology: [{ name: "Nginx", category: "Web Servers" }],
            findings: [
                {
                    id: "f-mitre-csp",
                    title: "Missing Content-Security-Policy Header",
                    category: "Security Headers",
                    severity: "Medium",
                    description: "CSP header absent on https://mitre-test.example",
                    affectedAsset: "https://mitre-test.example",
                    sourceModule: "Security Header Analysis",
                    evidence: "Content-Security-Policy missing",
                },
                {
                    id: "f-mitre-unrelated",
                    title: "Brand Copyright Year Notice",
                    category: "Informational",
                    severity: "Info",
                    description: "Footer contains copyright notice 2026",
                    affectedAsset: "https://mitre-test.example",
                    sourceModule: "Metadata Analysis",
                    evidence: "Copyright 2026",
                },
            ],
        },
        relationshipReviews: {
            "rel_phase4_sample": {
                status: "Reviewed",
                auditTrail: [{ action: "Reviewed", note: "Phase 4 review", reviewedBy: String(userId), reviewedAt: "2026-12-01T10:15:00.000Z" }],
            },
            "mtc:sample_mtc_1": {
                status: "Accepted",
                auditTrail: [{ action: "Accepted", note: "Phase 2 review", reviewedBy: String(userId), reviewedAt: "2026-12-01T10:20:00.000Z" }],
            },
        },
    };
    inv.osintCorrelation = runInvestigationCorrelation(inv);
    inv.generatedFindings = generateCorrelatedFindingsReport(inv);
    inv.generatedFindings.findings.push({
        findingId: "f-mitre-unrelated",
        title: "Brand Copyright Year Notice",
        category: "Informational",
        severity: "Informational",
        description: "Footer contains copyright notice 2026",
        confidence: 80,
        sourceModule: "Metadata Analysis",
        linkedEvidence: [],
    });
    return inv;
}

async function runTests() {
    console.log("Running Phase 3 MITRE ATT&CK Mapping tests...");
    aiCache.clear();

    // 1. Complete Official Enterprise Knowledge Base Tests
    {
        const meta = getKnowledgeBaseMetadata();
        assert.strictEqual(meta.domain, "enterprise-attack");
        assert.strictEqual(meta.isPartialSubset, false, "Full official Enterprise STIX bundle must not be marked partial");
        assert.strictEqual(meta.datasetScope, "complete_official_enterprise");
        assert.ok(meta.tacticsCount >= 14, `Expected >=14 Enterprise tactics, got ${meta.tacticsCount}`);
        assert.ok(meta.parentTechniquesCount >= 180, `Expected >=180 parent techniques, got ${meta.parentTechniquesCount}`);
        assert.ok(meta.subTechniquesCount >= 300, `Expected >=300 sub-techniques, got ${meta.subTechniquesCount}`);
        assert.ok(meta.revokedCount > 0, "Official bundle should contain revoked techniques");
        assert.ok(meta.deprecatedCount > 0, "Official bundle should contain deprecated techniques");
        assert.ok(meta.totalStixObjects > 20000, "Official bundle should contain >20k STIX objects");
        assert.ok(listTactics().length >= 14);

        const t0 = Date.now();
        const sub = getTechniqueById("T1590.002");
        assert.ok(Date.now() - t0 < 50, "Technique lookup must be fast (<50ms)");
        assert.strictEqual(sub.parentTechniqueId, "T1590");
        assert.ok(Array.isArray(sub.platforms), "Should preserve x_mitre_platforms");
        assert.ok(Array.isArray(sub.dataSources), "Should preserve x_mitre_data_sources");
        assert.strictEqual(getTechniqueById("T9999"), null);

        // Invalid STIX bundle rejection
        assert.throws(() => validateAndParseStixBundle({ type: "not-bundle" }), /Invalid STIX 2.1 bundle/);

        // Duplicate STIX IDs & revoked technique handling via custom STIX import (also tests partial fallback detection)
        const customMeta = importStixBundle({
            type: "bundle",
            spec_version: "2.1",
            x_forenx_metadata: { version: "99.0-test" },
            objects: [
                {
                    type: "x-mitre-tactic",
                    id: "x-mitre-tactic--ta0043",
                    name: "Reconnaissance",
                    x_mitre_shortname: "reconnaissance",
                    external_references: [{ source_name: "mitre-attack", external_id: "TA0043" }],
                },
                {
                    type: "attack-pattern",
                    id: "attack-pattern--t1595",
                    name: "Active Scanning",
                    revoked: true,
                    kill_chain_phases: [{ kill_chain_name: "mitre-attack", phase_name: "reconnaissance" }],
                    external_references: [{ source_name: "mitre-attack", external_id: "T1595" }],
                },
                {
                    type: "attack-pattern",
                    id: "attack-pattern--t1595",
                    name: "Active Scanning Duplicate",
                    revoked: true,
                    kill_chain_phases: [{ kill_chain_name: "mitre-attack", phase_name: "reconnaissance" }],
                    external_references: [{ source_name: "mitre-attack", external_id: "T1595" }],
                },
            ],
        });
        assert.strictEqual(customMeta.version, "99.0-test");
        assert.strictEqual(customMeta.isPartialSubset, true, "Small custom bundle must be marked partial");
        assert.strictEqual(getTechniqueById("T1595"), null, "Revoked techniques excluded by default");
        assert.ok(getTechniqueById("T1595", { allowRevoked: true }), "Revoked technique accessible when allowed");

        resetKnowledgeBaseToDefault();
    }

    // 2. Deterministic Finding-to-Technique Analysis
    {
        const inv = createTestInvestigation();
        const analysis = analyzeFindingsForMitre(inv);
        assert.ok(analysis.candidates.length > 0, "Should map relevant OSINT findings");
        assert.ok(analysis.candidates.every((c) => c.adversaryActivityConfirmed === false), "Must never claim confirmed adversary activity from OSINT alone");
        assert.ok(analysis.unmappedFindings.some((u) => u.title === "Brand Copyright Year Notice"), "Irrelevant findings must remain unmapped");
    }

    // 3. AI-Assisted Mapping Tests (valid, hallucinated ID rejected, malformed JSON, Ollama offline)
    {
        const inv = createTestInvestigation();
        const { normalizeInvestigationIntelligence } = require("../services/intelligence/intelligenceNormalizer");
        const norm = normalizeInvestigationIntelligence(inv);
        const fnd = norm.records.find((r) => r.recordType === "finding");

        const aiValid = await suggestAiMitreMappings(norm.records, [], {
            skipCache: true,
            askFn: async () => ({
                success: true,
                model: "qwen3:4b",
                response: JSON.stringify({
                    mappings: [
                        {
                            techniqueId: "T1190",
                            supportingFindingIds: [fnd.recordId],
                            supportingEvidenceIds: fnd.provenance.evidenceIds || [],
                            rationale: "Missing CSP increases exposure to web exploitation.",
                            observedBehaviour: "CSP missing",
                            inferredBehaviour: "Potential web attack surface",
                            missingEvidence: ["WAF logs"],
                            aiConfidence: 72,
                        },
                        {
                            techniqueId: "T9999",
                            supportingFindingIds: [fnd.recordId],
                            rationale: "Hallucinated technique ID should be rejected.",
                        },
                    ],
                }),
            }),
        });
        assert.strictEqual(aiValid.suggestions.length, 1, "Only valid KB technique IDs accepted");
        assert.strictEqual(aiValid.rejectedSuggestionsCount, 1, "Invented technique ID must be rejected");

        const aiOffline = await suggestAiMitreMappings(norm.records, [], {
            skipCache: true,
            askFn: async () => ({ success: false, message: "connect ECONNREFUSED" }),
        });
        assert.strictEqual(aiOffline.aiExecution.fallbackUsed, true);
        assert.deepStrictEqual(aiOffline.suggestions, []);

        const aiMalformed = await suggestAiMitreMappings(norm.records, [], {
            skipCache: true,
            askFn: async () => ({ success: true, response: "not-valid-json" }),
        });
        assert.strictEqual(aiMalformed.aiExecution.fallbackUsed, true);
    }

    // 4. Evidence-Based Validation Tests
    {
        const invalidTech = validateMitreMapping({ techniqueId: "T9999" }, { normalizedRecords: [] });
        assert.strictEqual(invalidTech.validationStatus, VALIDATION_STATUSES.REJECTED);

        const missingTs = validateMitreMapping(
            {
                techniqueId: "T1595",
                supportingFindings: [{ recordId: "r1" }],
                supportingEvidenceIds: [],
            },
            {
                normalizedRecords: [
                    { recordId: "r1", recordType: "finding", provenance: { timestampDistinction: { timestampsUnavailable: true } } },
                ],
                contradictions: [],
            }
        );
        assert.strictEqual(missingTs.validationStatus, VALIDATION_STATUSES.INCONCLUSIVE);

        const contradicted = validateMitreMapping(
            {
                techniqueId: "T1590.002",
                supportingFindings: [{ recordId: "r1" }],
                supportingEvidenceIds: ["ev1"],
            },
            {
                normalizedRecords: [
                    { recordId: "r1", recordType: "finding", provenance: { evidenceIds: ["ev1"] } },
                    { recordId: "ev1", recordType: "evidence", payload: { evidenceId: "ev1" } },
                ],
                contradictions: [{ recordAId: "r1", attribute: "DNS IP", explanation: "Conflict" }],
            }
        );
        assert.strictEqual(contradicted.validationStatus, VALIDATION_STATUSES.CONTRADICTED);

        const supported = validateMitreMapping(
            {
                techniqueId: "T1590.002",
                supportingFindings: [{ recordId: "r1" }],
                supportingEvidenceIds: ["ev1"],
                missingEvidence: [],
            },
            {
                normalizedRecords: [
                    { recordId: "r1", recordType: "finding", provenance: { evidenceIds: ["ev1"] } },
                    { recordId: "ev1", recordType: "evidence", payload: { evidenceId: "ev1" } },
                ],
                contradictions: [],
            }
        );
        assert.strictEqual(supported.validationStatus, VALIDATION_STATUSES.SUPPORTED);
    }

    // 5. Full Report, 5-Dimension Confidence & Review Namespace Preservation
    {
        const inv = createTestInvestigation();
        const report = await buildMitreMappingReport(inv, {
            skipCache: true,
            askFn: async () => ({ success: false, message: "offline" }),
        });

        assert.ok(report.mappings.length > 0, "Should produce MITRE mappings");
        assert.ok(report.relationships.length > 0, "Should produce ATT&CK relationships");

        const first = report.mappings[0];
        assert.ok(typeof first.confidence.evidenceSupportScore === "number");
        assert.ok(typeof first.confidence.behaviouralRelevanceScore === "number");
        assert.ok(typeof first.confidence.mappingConfidenceScore === "number");
        assert.strictEqual(first.confidence.aiSuggestionConfidence, null);
        assert.strictEqual(first.confidence.analystValidationStatus, "Pending Review");

        const revRes = await reviewMitreMapping({
            investigation: inv,
            mappingId: first.mappingId,
            action: "Accepted",
            note: "Confirmed relevant reconnaissance surface",
            userId: inv.user,
        });

        assert.ok(revRes.updatedReviews["rel_phase4_sample"], "Phase 4 review must be preserved");
        assert.ok(revRes.updatedReviews["mtc:sample_mtc_1"], "Phase 2 review must be preserved");
        assert.strictEqual(revRes.updatedReviews[`${MITRE_REVIEW_PREFIX}${first.mappingId}`].status, "Accepted");
        assert.strictEqual(revRes.mapping.reviewAuditTrail.length, 1);
    }

    // 6. Security: Cross-user isolation & Invalid IDs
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
            await getMitreMappingsEndpoint({ params: { id: String(invId) }, query: {}, user: { _id: otherId } }, resCross);
            assert.strictEqual(resCross.statusCode, 403);

            const resBadTech = mockRes();
            await getMitreTechniqueByIdEndpoint({ params: { techniqueId: "BAD-ID" } }, resBadTech);
            assert.strictEqual(resBadTech.statusCode, 400);
        } finally {
            Investigation.findById = origFindById;
        }
    }

    console.log("ALL PHASE 3 MITRE ATT&CK MAPPING TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
