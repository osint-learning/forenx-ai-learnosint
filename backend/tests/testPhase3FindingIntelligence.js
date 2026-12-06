const assert = require("assert");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const {
  buildFindingExplanation,
  enrichExplanationWithAi,
} = require("../services/investigation/findings/findingExplanationEngine");
const {
  mapFindingEvidence,
  validateAndCatalogEvidence,
  cleanEvidenceList,
} = require("../services/investigation/findings/findingEvidenceMapper");
const {
  classifyFindingConfidence,
  calculateFindingConfidence,
  recalculateFindingConfidence,
} = require("../services/investigation/findings/findingConfidenceEngine");
const {
  validateSingleFinding,
  validateFindingsBatch,
} = require("../services/investigation/findings/findingValidator");
const {
  deduplicateFindingsWithAudit,
} = require("../services/investigation/findings/findingDeduplicator");
const { assessInvestigationRisk } = require("../services/investigation/risk/riskAssessmentEngine");

const EXPLANATION_KEYS = [
  "findingSummary",
  "technicalExplanation",
  "securitySignificance",
  "potentialImpact",
  "remediationGuidance",
  "evidenceBasedReasoning",
  "confidenceExplanation",
  "falsePositiveConsiderations",
];

function buildSampleInvestigation() {
  return {
    _id: "inv-phase3-001",
    target: "app.example.com",
    domain: "app.example.com",
    reconData: {
      scanMeta: { target: "app.example.com", scannedAt: "2026-12-06T00:00:00.000Z" },
      domain: {
        ipv4: ["93.184.216.34"],
        mxRecords: [{ priority: 10, exchange: "mail.example.com" }],
        nameServers: ["ns1.cloudflare.com"],
        spf: { raw: "v=spf1 ~all" },
      },
      website: { finalUrl: "https://app.example.com", server: "nginx/1.24.0" },
      headers: {
        findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "-" }],
      },
      ssl: {
        success: true,
        valid: true,
        hostnameMatch: false,
        fingerprint256: "AA:BB:CC",
        issuer: "DigiCert",
        subjectAltNames: ["app.example.com", "unrelated-tenant.example.org"],
      },
      robots: { exists: true, disallow: ["/admin", "/internal"] },
      technology: {
        technologies: [
          {
            name: "Nginx",
            category: "Web Server",
            stackCategory: "Web Server",
            version: "1.24.0",
            evidence: "server: nginx/1.24.0",
          },
        ],
        conflictDetails: [
          { type: "Server Header Disagreement", explanation: "Edge vs origin server mismatch" },
        ],
      },
      whois: { whois: { nameServers: ["ns1.cloudflare.com"] } },
      findings: [
        {
          id: "header-content-security-policy",
          category: "Security Headers",
          title: "Missing Content-Security-Policy",
          severity: "High",
          evidence: "-",
          sourceModule: "Security Header Analysis",
        },
        {
          id: "spf-softfail",
          category: "Email Security",
          title: "SPF Policy: SoftFail (~all)",
          severity: "Low",
          evidence: "v=spf1 ~all",
          sourceModule: "Domain & DNS",
        },
        {
          id: "robots-paths",
          category: "OSINT Discovery Lead",
          title: "Interesting Disallowed Paths in robots.txt",
          severity: "Info",
          evidence: "/admin, /internal",
          sourceModule: "robots.txt",
        },
      ],
    },
  };
}

async function runTests() {
  console.log("=== Phase 3: Finding Intelligence & Evidence Management Tests ===");

  const inv = buildSampleInvestigation();
  const report = generateCorrelatedFindingsReport(inv);

  assert.ok(report.findings.length >= 6, `Expected >=6 findings, got ${report.findings.length}`);
  assert.ok(Array.isArray(report.evidenceCatalog) && report.evidenceCatalog.length > 0, "evidenceCatalog should be populated");
  assert.ok(report.evidenceValidation, "evidenceValidation should be present");
  assert.strictEqual(report.evidenceValidation.isIntegrityValid, true, "Sample investigation should pass evidence integrity validation");
  assert.strictEqual(report.evidenceValidation.missingReferenceCount, 0);
  assert.strictEqual(report.evidenceValidation.brokenReferenceCount, 0);

  // 1. Finding explanation completeness (all 8 sections non-empty across every generated finding/category)
  for (const finding of report.findings) {
    assert.ok(finding.explanation, `Finding ${finding.findingId} missing explanation`);
    for (const key of EXPLANATION_KEYS) {
      if (key === "remediationGuidance") {
        assert.ok(Array.isArray(finding.explanation[key]) && finding.explanation[key].length > 0, `${finding.findingId}.explanation.remediationGuidance must be non-empty array`);
        assert.ok(finding.explanation[key].every((r) => typeof r === "string" && r.trim().length > 5));
      } else {
        assert.strictEqual(typeof finding.explanation[key], "string", `${finding.findingId}.explanation.${key} must be string`);
        assert.ok(finding.explanation[key].trim().length > 10, `${finding.findingId}.explanation.${key} must be non-empty`);
      }
    }
    const directExp = buildFindingExplanation(finding);
    for (const key of EXPLANATION_KEYS) {
      if (key === "remediationGuidance") {
        assert.ok(Array.isArray(directExp[key]) && directExp[key].length > 0);
      } else {
        assert.ok(directExp[key] && directExp[key].trim().length > 10);
      }
    }

    // 2. Structured linkedEvidence records
    assert.ok(Array.isArray(finding.linkedEvidence) && finding.linkedEvidence.length > 0, `${finding.findingId} missing linkedEvidence`);
    for (const ev of finding.linkedEvidence) {
      assert.ok(ev.evidenceId, "evidenceId required");
      assert.strictEqual(ev.findingId, finding.findingId, "findingId must match parent finding");
      assert.strictEqual(ev.investigationId, inv._id, "investigationId must match investigation");
      assert.ok(ev.sourceModule, "sourceModule required");
      assert.ok(ev.sourceType, "sourceType required");
      assert.ok(ev.originalReference, "originalReference required");
      assert.ok(ev.description, "description required");
      assert.ok(ev.collectedAt, "collectedAt required");
      assert.strictEqual(typeof ev.confidence, "number", "confidence must be numeric");
      assert.ok(ev.verificationStatus, "verificationStatus required");
      assert.ok(ev.relationshipType, "relationshipType required");
      assert.notStrictEqual(ev.description.trim(), "-", "Placeholder '-' must not appear in linkedEvidence");
      assert.notStrictEqual(ev.description.trim().toUpperCase(), "N/A", "Placeholder 'N/A' must not appear in linkedEvidence");
    }
  }

  // 3. Placeholder rejection
  const cleaned = cleanEvidenceList(["-", "N/A", "unknown", "  ", "Valid DNS MX record"]);
  assert.deepStrictEqual(cleaned, ["Valid DNS MX record"]);

  // 4. Many-to-many evidenceCatalog deduplication & provenance
  const sharedMapped = mapFindingEvidence({
    findingId: "f-shared-1",
    investigationId: inv._id,
    extraEvidence: ["Shared IP 93.184.216.34"],
    fallbackTarget: "app.example.com",
  });
  assert.ok(sharedMapped.linkedEvidence.length > 0, "sharedMapped should produce linkedEvidence");
  const sharedEv = sharedMapped.linkedEvidence[0];
  const dupCatalog = validateAndCatalogEvidence({
    investigation: inv,
    findings: [
      {
        findingId: "f-shared-1",
        title: "Shared Finding A",
        linkedEvidence: [sharedEv],
        supportingEntities: [],
        supportingRelationships: [],
        reconFindingIds: [],
      },
      {
        findingId: "f-shared-2",
        title: "Shared Finding B",
        linkedEvidence: [{ ...sharedEv, findingId: "f-shared-2" }],
        supportingEntities: [],
        supportingRelationships: [],
        reconFindingIds: [],
      },
    ],
    osintCorrelation: inv.osintCorrelation || {},
  });
  assert.strictEqual(dupCatalog.evidenceCatalog.length, 1, "Shared evidenceId should deduplicate in evidenceCatalog");
  assert.deepStrictEqual(dupCatalog.evidenceCatalog[0].findingIds, ["f-shared-1", "f-shared-2"]);

  // 5. Missing reference detection
  const missingRes = validateAndCatalogEvidence({
    investigation: inv,
    findings: [
      {
        findingId: "f-missing",
        title: "Missing Evidence Finding",
        linkedEvidence: [],
        supportingEntities: [],
        supportingRelationships: [],
        reconFindingIds: [],
      },
    ],
    osintCorrelation: {},
  });
  assert.strictEqual(missingRes.evidenceValidation.missingReferenceCount, 1);
  assert.strictEqual(missingRes.evidenceValidation.isIntegrityValid, false);

  // 6. Broken reference detection (non-existent entity, relationship, recon_finding)
  const brokenRes = validateAndCatalogEvidence({
    investigation: inv,
    findings: [
      {
        findingId: "f-broken",
        title: "Broken Ref Finding",
        linkedEvidence: [sharedEv],
        supportingEntities: ["ent-does-not-exist"],
        supportingRelationships: ["rel-does-not-exist"],
        reconFindingIds: ["recon-does-not-exist"],
      },
    ],
    osintCorrelation: { entities: [], relationships: [] },
  });
  assert.strictEqual(brokenRes.evidenceValidation.brokenReferenceCount, 3);
  assert.strictEqual(brokenRes.evidenceValidation.isIntegrityValid, false);

  // 7. Conflicting evidence flagging
  const conflictingFinding = report.findings.find((f) =>
    (f.linkedEvidence || []).some((e) => e.verificationStatus === "Conflicting")
  );
  assert.ok(conflictingFinding, "Expected at least one finding with Conflicting verificationStatus from technology conflictDetails");
  assert.ok(report.evidenceValidation.conflictingEvidenceCount >= 1, "conflictingEvidenceCount should be >= 1");

  // 8. AI explanation enrichment (valid mock + failing fallback)
  const sampleFinding = report.findings[0];
  const enriched = await enrichExplanationWithAi(sampleFinding, sampleFinding.explanation, async () => ({
    success: true,
    model: "mock-llama3",
    response: "This finding indicates missing CSP protection across the primary domain, increasing XSS exposure.",
  }));
  assert.strictEqual(enriched.explanationSource, "ai_enriched");
  assert.strictEqual(enriched.aiModel, "mock-llama3");
  assert.ok(enriched.aiSummary.includes("missing CSP protection"));

  const fallback = await enrichExplanationWithAi(sampleFinding, sampleFinding.explanation, async () => {
    throw new Error("Ollama offline");
  });
  assert.strictEqual(fallback.explanationSource, "deterministic_fallback");
  assert.strictEqual(fallback.findingSummary, sampleFinding.explanation.findingSummary);

  // 9. Risk assessment integration without double-counting or score change
  const invWithoutCorrelatedFindings = buildSampleInvestigation();
  const baseRisk = assessInvestigationRisk(invWithoutCorrelatedFindings);

  const invWithCorrelatedFindings = buildSampleInvestigation();
  invWithCorrelatedFindings.generatedFindings = { findings: report.findings };
  const linkedRisk = assessInvestigationRisk(invWithCorrelatedFindings);

  // Scores for identical recon findings must not be double-counted or altered by Phase 3 linking
  const baseReconAssessment = baseRisk.assessments.find((a) => a.originalFindingId === "header-content-security-policy");
  const linkedReconAssessment = linkedRisk.assessments.find((a) => a.originalFindingId === "header-content-security-policy");
  assert.ok(baseReconAssessment && linkedReconAssessment);
  assert.strictEqual(linkedReconAssessment.riskScore, baseReconAssessment.riskScore, "Risk score must remain unchanged");
  assert.strictEqual(linkedRisk.assessments.length, baseRisk.assessments.length, "Assessment count must not double-count generatedFindings");
  assert.ok(Array.isArray(linkedReconAssessment.linkedCorrelatedFindings) && linkedReconAssessment.linkedCorrelatedFindings.length > 0, "linkedCorrelatedFindings should link matching generated finding");

  // 10. Advanced Confidence Scoring (Task 2) - all 5 categories and exact boundaries
  assert.strictEqual(classifyFindingConfidence(100), "Very High");
  assert.strictEqual(classifyFindingConfidence(90), "Very High");
  assert.strictEqual(classifyFindingConfidence(89), "High");
  assert.strictEqual(classifyFindingConfidence(70), "High");
  assert.strictEqual(classifyFindingConfidence(69), "Moderate");
  assert.strictEqual(classifyFindingConfidence(40), "Moderate");
  assert.strictEqual(classifyFindingConfidence(39), "Low");
  assert.strictEqual(classifyFindingConfidence(1), "Low");
  assert.strictEqual(classifyFindingConfidence(0), "Insufficient Evidence");

  // 10b. Low confidence (1-39) and Insufficient Evidence (0) validation consistency
  const lowConfValidation = validateSingleFinding({
    findingId: "f-low-conf",
    category: "OSINT Discovery Lead",
    title: "Low Confidence Lead on example.com",
    description: "Weak indirect observation.",
    severity: "Informational",
    confidence: 25,
    status: "Observed Lead",
    firstObserved: "2026-12-06T00:00:00.000Z",
    sourceModules: ["robots.txt"],
    evidenceReferences: ["/internal path in robots.txt"],
  });
  assert.strictEqual(lowConfValidation.validationStatus, "Valid with Warnings");
  assert.ok(lowConfValidation.validationWarnings.some((w) => /Low confidence/i.test(w)));

  const zeroConfNonConfirmed = validateSingleFinding({
    findingId: "f-zero-ok",
    category: "OSINT Discovery Lead",
    title: "Unverified Lead on example.com",
    description: "Insufficient corroboration.",
    severity: "Informational",
    confidence: 0,
    status: "Insufficient Evidence",
    firstObserved: "2026-12-06T00:00:00.000Z",
    sourceModules: ["Manual Evidence"],
    evidenceReferences: ["Unverified note"],
  });
  assert.strictEqual(zeroConfNonConfirmed.validationStatus, "Valid with Warnings");
  assert.ok(zeroConfNonConfirmed.validationWarnings.some((w) => /Insufficient Evidence/i.test(w)));

  const zeroConfConfirmedRejected = validateSingleFinding({
    findingId: "f-zero-bad",
    category: "Web Security Configuration Weakness",
    title: "Missing CSP",
    description: "Claimed confirmed with 0 confidence.",
    severity: "High",
    confidence: 0,
    status: "Confirmed Finding",
    firstObserved: "2026-12-06T00:00:00.000Z",
    sourceModules: ["Manual Evidence"],
    evidenceReferences: ["Unverified note"],
  });
  assert.strictEqual(zeroConfConfirmedRejected.validationStatus, "Invalid");
  assert.ok(zeroConfConfirmedRejected.validationErrors.some((e) => /cannot be presented as a confirmed/i.test(e)));

  const now = new Date("2026-12-06T00:00:00.000Z");
  const freshConf = calculateFindingConfidence({
    sourceModules: ["Domain & DNS", "SSL/TLS Inspector"],
    directObservation: true,
    evidenceTimestamps: ["2026-12-05T00:00:00.000Z"],
    referenceTime: now,
  });
  const staleConf = calculateFindingConfidence({
    sourceModules: ["Domain & DNS", "SSL/TLS Inspector"],
    directObservation: true,
    evidenceTimestamps: ["2026-10-01T00:00:00.000Z"],
    referenceTime: now,
  });
  assert.ok(freshConf.score > staleConf.score, "Stale evidence (>30d) must reduce confidence");
  assert.ok(Array.isArray(freshConf.breakdown.contributions) && freshConf.breakdown.contributions.length >= 5);

  const dupLinked = calculateFindingConfidence({
    sourceModules: ["Domain & DNS"],
    directObservation: true,
    linkedEvidence: [
      { evidenceId: "ev_1", sourceModule: "Domain & DNS", description: "A 93.184.216.34", verificationStatus: "Verified" },
      { evidenceId: "ev_1", sourceModule: "Domain & DNS", description: "A 93.184.216.34", verificationStatus: "Verified" },
    ],
  });
  assert.strictEqual(dupLinked.breakdown.supportingEvidenceCount, 1, "Duplicate linkedEvidence must not inflate supporting count");

  // 11. Finding Validation Engine (Task 3)
  const invalidMissing = validateSingleFinding({ title: "Only title" });
  assert.strictEqual(invalidMissing.validationStatus, "Invalid");
  assert.ok(invalidMissing.validationErrors.length >= 4);

  const invalidSeverityAndConf = validateSingleFinding({
    findingId: "f-bad-1",
    category: "Web Security Configuration Weakness",
    title: "Confirmed exploit CVE-2026-99999 on example.com",
    description: "Active breach confirmed.",
    severity: "SuperCritical",
    confidence: 150,
    firstObserved: "2026-12-06T00:00:00.000Z",
    sourceModules: ["Security Header Analysis"],
    evidenceReferences: ["Missing CSP"],
  });
  assert.strictEqual(invalidSeverityAndConf.validationStatus, "Invalid");
  assert.ok(invalidSeverityAndConf.validationErrors.some((e) => /Invalid severity/i.test(e)));
  assert.ok(invalidSeverityAndConf.validationErrors.some((e) => /Invalid confidence/i.test(e)));
  assert.ok(invalidSeverityAndConf.validationErrors.some((e) => /Unsupported/i.test(e)));

  const batchWithInvalid = validateFindingsBatch([
    {
      findingId: "f-broken-ref",
      category: "Domain Infrastructure Exposure",
      title: "Broken Ref Finding",
      description: "Has broken entity reference.",
      severity: "Low",
      confidence: 80,
      firstObserved: "2026-12-06T00:00:00.000Z",
      sourceModules: ["Domain & DNS"],
      evidenceReferences: ["A 93.184.216.34"],
      supportingEntities: ["ent_missing_999"],
    },
  ], { entities: [{ id: "ent_valid_1" }], relationships: [] });
  assert.strictEqual(batchWithInvalid.validFindings.length, 0, "Invalid finding with broken entity ref must be rejected");
  assert.strictEqual(batchWithInvalid.rejectedFindings.length, 1);

  // 12. Advanced Deduplication (Task 4)
  const semanticDupResult = deduplicateFindingsWithAudit([
    {
      findingId: "f-sem-1",
      investigationId: "inv-A",
      category: "Web Security Configuration Weakness",
      title: "Missing Content-Security-Policy on example.com",
      description: "CSP header is missing.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: 85,
      sourceModules: ["Security Header Analysis"],
      evidenceReferences: ["Missing CSP"],
      linkedEvidence: [{ evidenceId: "ev_a", sourceModule: "Security Header Analysis", description: "Missing CSP", verificationStatus: "Verified" }],
    },
    {
      findingId: "f-sem-2",
      investigationId: "inv-A",
      category: "Web Security Configuration Weakness",
      title: "Absent CSP Header Detected on example.com",
      description: "Content-Security-Policy is absent.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: 82,
      sourceModules: ["Website Inspector"],
      evidenceReferences: ["No CSP header in HTTP response"],
      linkedEvidence: [{ evidenceId: "ev_b", sourceModule: "Website Inspector", description: "No CSP header in HTTP response", verificationStatus: "Verified" }],
    },
    {
      findingId: "f-other-inv",
      investigationId: "inv-B",
      category: "Web Security Configuration Weakness",
      title: "Missing Content-Security-Policy on example.com",
      description: "CSP header is missing in inv-B.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: 85,
      sourceModules: ["Security Header Analysis"],
      evidenceReferences: ["Missing CSP"],
      linkedEvidence: [{ evidenceId: "ev_c", sourceModule: "Security Header Analysis", description: "Missing CSP", verificationStatus: "Verified" }],
    },
  ]);
  assert.strictEqual(semanticDupResult.findings.length, 2, "Semantic duplicates in inv-A should merge; inv-B must stay isolated");
  const mergedInvA = semanticDupResult.findings.find((f) => f.investigationId === "inv-A");
  assert.strictEqual(mergedInvA.linkedEvidence.length, 2, "All linked evidence must be preserved after merge");
  assert.strictEqual(mergedInvA.deduplication.status, "Merged");
  assert.deepStrictEqual(mergedInvA.deduplication.mergedFindingIds, ["f-sem-2"]);

  // Same-source duplicate merge preserves all evidence references without inflating confidence
  const sameSourceBase = calculateFindingConfidence({ sourceModules: ["Security Header Analysis"], directObservation: true, evidenceCount: 1 });
  const sameSourceDup = deduplicateFindingsWithAudit([
    {
      findingId: "f-ss-1",
      investigationId: "inv-S",
      category: "Web Security Configuration Weakness",
      title: "Missing Content-Security-Policy on example.com",
      description: "CSP missing.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: sameSourceBase.score,
      sourceModules: ["Security Header Analysis"],
      evidenceReferences: ["Missing CSP header (obs 1)"],
      linkedEvidence: [{ evidenceId: "ev_ss1", sourceModule: "Security Header Analysis", description: "Missing CSP header (obs 1)", verificationStatus: "Verified" }],
    },
    {
      findingId: "f-ss-2",
      investigationId: "inv-S",
      category: "Web Security Configuration Weakness",
      title: "Missing Content-Security-Policy on example.com",
      description: "CSP missing.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: sameSourceBase.score,
      sourceModules: ["Security Header Analysis"],
      evidenceReferences: ["Missing CSP header (obs 2)"],
      linkedEvidence: [{ evidenceId: "ev_ss2", sourceModule: "Security Header Analysis", description: "Missing CSP header (obs 2)", verificationStatus: "Verified" }],
    },
  ]);
  assert.strictEqual(sameSourceDup.findings.length, 1);
  assert.strictEqual(sameSourceDup.findings[0].evidenceReferences.length, 2, "Every valid evidenceReference must be preserved");
  assert.strictEqual(sameSourceDup.findings[0].linkedEvidence.length, 2, "Every valid linkedEvidence must be preserved");
  assert.strictEqual(sameSourceDup.findings[0].confidence, sameSourceBase.score, "Same-source deduplication must not inflate confidence");

  // Contradictory observation test
  const conflictMerge = deduplicateFindingsWithAudit([
    {
      findingId: "f-con-1",
      investigationId: "inv-A",
      category: "Web Security Configuration Weakness",
      title: "Missing Content-Security-Policy on example.com",
      description: "CSP missing.",
      affectedAssets: ["example.com"],
      severity: "Medium",
      confidence: 85,
      sourceModules: ["Security Header Analysis"],
      evidenceReferences: ["Missing CSP"],
      linkedEvidence: [{ evidenceId: "ev_con1", sourceModule: "Security Header Analysis", description: "Missing CSP", verificationStatus: "Verified" }],
    },
    {
      findingId: "f-con-2",
      investigationId: "inv-A",
      category: "Web Security Configuration Weakness",
      title: "Content-Security-Policy present on example.com (absent on fallback)",
      description: "CSP present on edge.",
      affectedAssets: ["example.com"],
      severity: "Low",
      confidence: 80,
      sourceModules: ["Website Inspector"],
      evidenceReferences: ["CSP present on edge"],
      linkedEvidence: [{ evidenceId: "ev_con2", sourceModule: "Website Inspector", description: "CSP present on edge", verificationStatus: "Verified" }],
    },
  ]);
  assert.strictEqual(conflictMerge.findings[0].deduplication.status, "Merged with Conflict");
  assert.ok(conflictMerge.findings[0].confidenceBreakdown.conflictPenalty < 0);

  // Recalculate helper preserves structure
  const recalc = recalculateFindingConfidence(mergedInvA);
  assert.ok(recalc.confidence >= 40 && recalc.confidence <= 100);

  console.log("All Phase 3 tests PASSED!");
}

runTests().catch((err) => {
  console.error("Phase 3 test failed:", err);
  process.exit(1);
});
