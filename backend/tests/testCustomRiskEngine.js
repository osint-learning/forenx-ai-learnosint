const assert = require("assert");
const { assessInvestigationRisk } = require("../services/investigation/risk/riskAssessmentEngine");
const { calculateRiskScore } = require("../services/investigation/risk/riskScorer");
const { categorizeRiskScore, aggregateInvestigationRisk } = require("../services/investigation/risk/riskCategorizer");
const { evaluateEvidenceQuality } = require("../services/investigation/risk/evidenceQualityEvaluator");
const { evaluateCorrelationRisk } = require("../services/investigation/risk/correlationRiskEvaluator");

function runTests() {
  console.log("=== Phase 2 Task 2: Custom Risk Scoring Engine Tests ===");

  // 1. Weighted calculation & configurable weights
  const calc = calculateRiskScore({
    severityEval: { label: "High", score: 80, isInformational: false },
    evidenceConfidence: 90,
    exposureEval: { label: "Internet-facing (Direct)", score: 90 },
    correlationEval: { score: 80 },
    evidenceQualityEval: { isSufficient: true, score: 85 },
  });
  // 80*0.35 + 90*0.25 + 90*0.20 + 80*0.10 + 85*0.10 = 28 + 22.5 + 18 + 8 + 8.5 = 85
  assert.strictEqual(calc.riskScore, 85);
  assert.strictEqual(categorizeRiskScore(calc.riskScore), "High");

  const customWeightsCalc = calculateRiskScore({
    severityEval: { label: "Critical", score: 100, isInformational: false },
    evidenceConfidence: 100,
    exposureEval: { label: "Internet-facing (Direct)", score: 90 },
    correlationEval: { score: 100 },
    evidenceQualityEval: { isSufficient: true, score: 100 },
    weights: { severity: 0.5, confidence: 0.2, exposure: 0.1, correlation: 0.1, evidenceQuality: 0.1 },
  });
  assert.strictEqual(customWeightsCalc.riskScore, 99);
  assert.strictEqual(categorizeRiskScore(customWeightsCalc.riskScore), "Critical");
  assert.strictEqual(categorizeRiskScore(90), "Critical");
  assert.strictEqual(categorizeRiskScore(89), "High");
  assert.strictEqual(categorizeRiskScore(70), "High");
  assert.strictEqual(categorizeRiskScore(40), "Medium");
  assert.strictEqual(categorizeRiskScore(1), "Low");
  assert.strictEqual(categorizeRiskScore(0), "Informational");
  assert.strictEqual(categorizeRiskScore(null, true), "Insufficient Evidence");
  console.log("[PASS] Weighted formula, configurable weights & category boundaries");

  // 2. Evidence Quality: duplicate, stale, conflicting, incomplete
  const now = Date.now();
  const staleIso = new Date(now - 45 * 24 * 60 * 60 * 1000).toISOString();
  const qDirect = evaluateEvidenceQuality({
    evidenceData: ["Header: missing CSP"],
    sourceModule: "Security Header Analysis",
  }, now);
  const qDup = evaluateEvidenceQuality({
    evidenceData: ["Header: missing CSP", "Header: missing CSP", "Header: missing CSP"],
    sourceModule: "Security Header Analysis",
  }, now);
  const qStale = evaluateEvidenceQuality({
    evidenceData: ["Header: missing CSP"],
    sourceModule: "Security Header Analysis",
    observedAt: staleIso,
  }, now);
  const qConflict = evaluateEvidenceQuality({
    evidenceData: ["Header: missing CSP"],
    sourceModule: "Security Header Analysis",
    hasConflict: true,
  }, now);
  const qInsufficient = evaluateEvidenceQuality({
    title: "Unverified claim",
    explicitlyUnsupported: true,
  }, now);

  assert.strictEqual(qDirect.score, qDup.score, "Duplicate identical evidence must not inflate quality score");
  assert.ok(qStale.score < qDirect.score, "Stale evidence must reduce quality score");
  assert.ok(qConflict.score < qDirect.score, "Conflicting evidence must reduce quality score");
  assert.strictEqual(qInsufficient.isSufficient, false);
  console.log("[PASS] Evidence quality, anti-duplication, staleness, conflict & insufficiency");

  // 3. Informational observations with high confidence must NOT become High/Critical
  const infoRes = assessInvestigationRisk({
    target: "example.com",
    reconData: {
      domain: { ipv4: ["93.184.216.34"], nameServers: ["ns1.example.com"] },
      technology: {
        technologies: [
          { name: "Nginx", category: "Web Server", stackCategory: "Web Server", confidence: 98, evidence: "server: nginx" },
        ],
      },
      findings: [
        {
          id: "tech-nginx",
          title: "Nginx 1.24.0 Detected",
          category: "Technology Fingerprinting",
          severity: "Info",
          confidence: "Confirmed",
          evidence: "server: nginx/1.24.0",
          sourceModule: "Technology Detection",
        },
      ],
    },
  });
  for (const a of infoRes.assessments) {
    assert.ok(a.riskScore <= 25, `Informational observation ${a.title} must stay <= 25, got ${a.riskScore}`);
    assert.ok(["Informational", "Low"].includes(a.riskCategory));
  }
  console.log("[PASS] High-confidence informational observations never inflated to Medium/High/Critical");

  // 4. Aggregation: 1 Critical finding + 10 Informational observations must NOT appear safe
  const criticalPlusManyInfo = [
    { assessmentId: "r1", title: "Expired SSL Certificate", riskScore: 93, riskCategory: "Critical", severity: "Critical", exposureLabel: "Internet-facing (Direct)" },
    ...Array.from({ length: 10 }, (_, i) => ({
      assessmentId: `i${i}`,
      title: `Info ${i}`,
      riskScore: 18,
      riskCategory: "Informational",
      severity: "Informational",
      exposureLabel: "Publicly observable (Limited)",
    })),
  ];
  const agg = aggregateInvestigationRisk(criticalPlusManyInfo);
  assert.ok(agg.overallRiskScore >= 90, `1 Critical + 10 Info must remain Critical (>=90), got ${agg.overallRiskScore}`);
  assert.strictEqual(agg.overallRiskCategory, "Critical");
  assert.strictEqual(agg.counts.critical, 1);
  assert.strictEqual(agg.counts.informational, 10);
  console.log("[PASS] Aggregation prevents dilution of Critical finding by Informational items");

  // 5. Full realistic investigation + deduplication + insufficient evidence + empty
  const fullRes = assessInvestigationRisk({
    target: "app.example.com",
    reconData: {
      website: { finalUrl: "https://app.example.com", server: "nginx/1.24.0" },
      ssl: { valid: true, fingerprint256: "AA:BB", subjectAltNames: ["app.example.com"] },
      findings: [
        {
          id: "h1",
          title: "Missing Content-Security-Policy",
          category: "Security Headers",
          severity: "Medium",
          confidence: "Confirmed",
          evidence: "Content-Security-Policy header absent",
          sourceModule: "Security Header Analysis",
        },
        {
          id: "h1-dup",
          title: "Missing Content-Security-Policy",
          category: "Security Headers",
          severity: "Medium",
          confidence: "Confirmed",
          evidence: "Content-Security-Policy header absent",
          sourceModule: "Security Header Analysis",
        },
      ],
    },
    identifiedFindings: [
      {
        title: "Missing Strict-Transport-Security",
        category: "Security Headers",
        severity: "High",
        description: "HSTS header is missing on HTTPS endpoint.",
        evidenceData: ["Strict-Transport-Security header not returned"],
        source: "Security Header Analysis",
      },
      {
        title: "Speculative Rumor",
        category: "General",
        severity: "High",
        description: "Short",
        evidenceData: [],
        explicitlyUnsupported: true,
      },
    ],
  });

  const cspItems = fullRes.assessments.filter((a) => a.title === "Missing Content-Security-Policy");
  assert.strictEqual(cspItems.length, 1, "Duplicate findings must be deduplicated");
  const rumor = fullRes.assessments.find((a) => a.title === "Speculative Rumor");
  assert.strictEqual(rumor.riskCategory, "Insufficient Evidence");
  assert.strictEqual(rumor.riskScore, null);
  assert.ok(cspItems[0].recommendations.length >= 2);
  assert.ok(cspItems[0].explanation.summary.includes("Missing Content-Security-Policy"));

  const emptyRes = assessInvestigationRisk({});
  assert.strictEqual(emptyRes.assessments.length, 0);
  assert.strictEqual(emptyRes.summary.overallRiskScore, 0);
  // 5b. Placeholder '-' evidence & correlation strength anti-inflation regression checks
  const qPlaceholder = evaluateEvidenceQuality({
    evidenceData: ["-", "N/A"],
    sourceModule: "Security Header Analysis",
  }, now);
  assert.strictEqual(qPlaceholder.isSufficient, false, "Placeholder '-' alone must not count as concrete evidence");

  const corrSingleSourceTwoRels = evaluateCorrelationRisk(
    { title: "Missing Content-Security-Policy", category: "Security Headers" },
    {
      entities: [{ id: "e1" }, { id: "e2" }, { id: "e3" }],
      relationships: [
        { id: "r1", type: "references", sourceId: "e1", targetId: "e2", targetValue: "https://a.test", confidence: 90, evidenceSources: ["Website Inspector"] },
        { id: "r2", type: "served_by", sourceId: "e1", targetId: "e3", targetValue: "nginx", confidence: 90, evidenceSources: ["Website Inspector"] },
      ],
    }
  );
  assert.ok(corrSingleSourceTwoRels.score < 80, `Single-source 2 rels must stay <80, got ${corrSingleSourceTwoRels.score}`);

  const corrTwoSourcesTwoRels = evaluateCorrelationRisk(
    { title: "Missing Content-Security-Policy", category: "Security Headers" },
    {
      entities: [{ id: "e1" }, { id: "e2" }, { id: "e3" }],
      relationships: [
        { id: "r1", type: "references", sourceId: "e1", targetId: "e2", targetValue: "https://a.test", confidence: 90, evidenceSources: ["Website Inspector"] },
        { id: "r2", type: "served_by", sourceId: "e1", targetId: "e3", targetValue: "nginx", confidence: 96, evidenceSources: ["Website Inspector", "Technology Detection"] },
      ],
    }
  );
  assert.ok(corrTwoSourcesTwoRels.score < 100, `2 rels from 2 sources must not hit 100, got ${corrTwoSourcesTwoRels.score}`);

  const cspReconEnriched = assessInvestigationRisk({
    target: "example.com",
    reconData: {
      headers: { findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "-" }] },
      findings: [{ id: "header-content-security-policy", category: "Security Headers", title: "Missing Content-Security-Policy", severity: "High", evidence: "-", sourceModule: "Security Header Analysis" }],
    },
  });
  const cspEnrichedItem = cspReconEnriched.assessments.find((a) => a.title === "Missing Content-Security-Policy");
  assert.ok(cspEnrichedItem.evidenceReferences[0].includes("Content-Security-Policy") && !cspEnrichedItem.evidenceReferences.includes("-"));

  console.log("[PASS] Full investigation assessment, deduplication, recommendations & empty safety verified");

  console.log("\nALL CUSTOM RISK SCORING ENGINE TESTS PASSED!");
}

runTests();
