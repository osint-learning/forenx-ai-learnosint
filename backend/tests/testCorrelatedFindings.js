const assert = require("assert");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const { calculateFindingConfidence } = require("../services/investigation/findings/findingConfidenceEngine");
const { assessInvestigationRisk } = require("../services/investigation/risk/riskAssessmentEngine");

function runTests() {
  console.log("=== Phase 2 Task 3: Correlated Findings Tests ===");

  // 1. Multi-source evidence generates findings across all 8 categories
  const inv = {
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
        technologies: [{ name: "Nginx", category: "Web Server", stackCategory: "Web Server", version: "1.24.0", evidence: "server: nginx/1.24.0" }],
        conflictDetails: [{ type: "Server Header Disagreement", explanation: "Edge vs origin server mismatch" }],
      },
      whois: { whois: { nameServers: ["ns1.cloudflare.com"] } },
      findings: [
        { id: "header-content-security-policy", category: "Security Headers", title: "Missing Content-Security-Policy", severity: "High", evidence: "-", sourceModule: "Security Header Analysis" },
        { id: "spf-softfail", category: "Email Security", title: "SPF Policy: SoftFail (~all)", severity: "Low", evidence: "v=spf1 ~all", sourceModule: "Domain & DNS" },
        { id: "robots-paths", category: "OSINT Discovery Lead", title: "Interesting Disallowed Paths in robots.txt", severity: "Info", evidence: "/admin, /internal", sourceModule: "robots.txt" },
      ],
    },
  };

  const report1 = generateCorrelatedFindingsReport(inv);
  const report2 = generateCorrelatedFindingsReport(inv);

  assert.ok(report1.findings.length >= 6, `Expected >=6 findings, got ${report1.findings.length}`);
  assert.strictEqual(report1.findings.length, report2.findings.length, "Repeated generation must be idempotent");
  assert.deepStrictEqual(
    report1.findings.map((f) => f.findingId),
    report2.findings.map((f) => f.findingId),
    "Deterministic findingIds must match across repeated runs"
  );

  // Verify evidence references (no '-' placeholder)
  for (const f of report1.findings) {
    assert.ok(f.findingId && f.title && f.category && f.severity);
    assert.ok(f.confidence >= 40, `Excluded <40 finding leaked: ${f.title}`);
    assert.ok(Array.isArray(f.evidenceReferences) && f.evidenceReferences.length > 0, `Missing evidence on ${f.title}`);
    assert.ok(!f.evidenceReferences.includes("-"), `Placeholder '-' leaked into ${f.title}`);
  }

  // Verify shared SAN / CDN disclaimer
  const sslFinding = report1.findings.find((f) => f.category === "SSL Certificate and Hostname Relationships");
  assert.ok(sslFinding && sslFinding.limitations.some((l) => /do not prove common/i.test(l)));
  const infraFinding = report1.findings.find((f) => f.category === "Domain Infrastructure Exposure");
  assert.ok(infraFinding && infraFinding.limitations.some((l) => /do not imply common/i.test(l)));
  console.log(`[PASS] Generated ${report1.findings.length} idempotent findings with real evidence & ownership disclaimers`);

  // 2. Confidence rules: weak/inferred single source, duplicate anti-inflation, conflict penalty, <40 exclusion
  const weakSingle = calculateFindingConfidence({ sourceModules: ["Manual Evidence"], directObservation: false, evidenceCount: 1 });
  assert.ok(weakSingle.score < 70, `Weak single source must stay <70, got ${weakSingle.score}`);

  const singleSrc = calculateFindingConfidence({ sourceModules: ["Domain & DNS"], directObservation: true, evidenceCount: 1 });
  const dupSrc = calculateFindingConfidence({ sourceModules: ["Domain & DNS", "Domain & DNS"], directObservation: true, evidenceCount: 3 });
  assert.strictEqual(singleSrc.score, dupSrc.score, "Duplicate same source must not inflate confidence");

  const conflicted = calculateFindingConfidence({ sourceModules: ["Domain & DNS"], directObservation: true, hasConflict: true, evidenceCount: 1 });
  assert.ok(conflicted.score < singleSrc.score, "Conflicting evidence must reduce confidence");

  const insufficient = calculateFindingConfidence({ sourceModules: [], evidenceCount: 0 });
  assert.strictEqual(insufficient.score, 0);
  console.log("[PASS] Finding confidence scoring, anti-inflation, conflict penalty & exclusion verified");

  // 3. Risk integration does not double-count Recon observations
  const riskBefore = assessInvestigationRisk(inv);
  const riskAfter = assessInvestigationRisk({ ...inv, generatedFindings: report1 });
  assert.strictEqual(riskBefore.assessments.length, riskAfter.assessments.length, "Risk assessment must not double-count Recon observations");
  console.log("[PASS] Risk assessment integration avoids double-counting");

  // 4. Empty / incomplete investigation safety
  const emptyReport = generateCorrelatedFindingsReport({});
  assert.deepStrictEqual(emptyReport.findings, []);
  console.log("[PASS] Empty investigation handled safely");

  console.log("\nALL CORRELATED FINDINGS TESTS PASSED!");
}

runTests();
