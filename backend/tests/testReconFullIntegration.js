const assert = require("assert");
const { fullScan } = require("../services/recon/scanManager");
const { validateTarget, isUnsafeIp } = require("../services/recon/targetValidator");
const {
  recordAndCompareScan,
  getUserScanHistory,
  compareScans,
  summarizeScan,
} = require("../services/recon/scanHistoryService");
const { correlateReconFindings } = require("../services/recon/correlationEngine");
const { generateCandidateFindingsFromRecon } = require("../services/ai/investigationAiService");

const EXPECTED_MODULES = [
  "domain",
  "website",
  "headers",
  "ssl",
  "robots",
  "technology",
  "metadata",
  "whois",
];

async function runTests() {
  console.log("=== 1. Live 8-Module Full Scan & Schema Validation ===");
  for (const domain of ["google.com", "github.com", "example.com"]) {
    const res = await fullScan(domain, "integration-suite");
    assert.ok(res.scanMeta, `${domain}: missing scanMeta`);
    assert.strictEqual(res.scanMeta.target, domain);
    assert.strictEqual(res.scanMeta.moduleStatus.length, 8, `${domain}: expected 8 moduleStatus entries`);

    for (const key of EXPECTED_MODULES) {
      const mod = res[key];
      assert.ok(mod && typeof mod === "object", `${domain}: missing module ${key}`);
      assert.ok(typeof mod.module === "string", `${domain}.${key}: missing module name`);
      assert.ok(typeof mod.success === "boolean", `${domain}.${key}: missing success boolean`);
      assert.ok(Array.isArray(mod.findings), `${domain}.${key}: findings must be array`);
      assert.ok(Array.isArray(mod.errors), `${domain}.${key}: errors must be array`);
      assert.ok(typeof mod.status === "string", `${domain}.${key}: missing status`);
    }

    const s = res.scanMeta.summary;
    assert.strictEqual(s.totalModules, 8);
    assert.strictEqual(s.successfulModules + s.partialModules + s.failedModules, 8);
    assert.ok(["Completed", "Partial", "Failed"].includes(s.overallStatus));
    assert.strictEqual(res.website.status, "Online", `${domain} website should be Online`);
    assert.ok(Array.isArray(res.correlations), `${domain}: correlations must be array`);

    console.log(
      `[PASS] ${domain}: overall=${s.overallStatus} (${s.successfulModules} ok, ${s.partialModules} partial, ${s.failedModules} failed), findings=${s.totalFindings}, correlations=${res.correlations.length}, duration=${res.scanMeta.totalDuration}ms`
    );
  }

  console.log("\n=== 2. Invalid Domains & SSRF Security Controls ===");
  for (const bad of [
    "",
    "not a domain",
    "http://",
    "ftp://example.com",
    "file:///etc/passwd",
    "http://user:pass@example.com",
    "127.0.0.1",
    "localhost",
    "10.0.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "[::1]",
  ]) {
    let rejected = false;
    try {
      await fullScan(bad, "integration-suite");
    } catch {
      rejected = true;
    }
    assert.strictEqual(rejected, true, `Unsafe/invalid target must be rejected: ${bad}`);
  }
  assert.strictEqual(isUnsafeIp("127.0.0.1"), true);
  assert.strictEqual(isUnsafeIp("8.8.8.8"), false);

  const nxRes = await fullScan("nonexistent-recon-xyz-99999.invalid", "integration-suite");
  assert.notStrictEqual(nxRes.website.status, "Online", "Nonexistent domain must NEVER be Online");
  assert.strictEqual(nxRes.website.success, false);
  assert.ok(nxRes.scanMeta.summary.failedModules > 0);
  console.log(`[PASS] Invalid/SSRF targets blocked; nonexistent domain website status=${nxRes.website.status}`);

  console.log("\n=== 3. Independent Module Failure Isolation & Status Accuracy ===");
  const partialRes = await fullScan("example.com", "integration-partial", {
    timeoutMs: 300,
    moduleOverrides: {
      whois: () => new Promise((resolve) => setTimeout(() => resolve({ success: true }), 2000)),
      ssl: async () => ({ module: "SSL Certificate", success: false, error: "TLS handshake failed", errors: ["TLS handshake failed"], findings: [] }),
      robots: async () => ({ module: "robots.txt", success: true, exists: false, statusCategory: "Missing", totalRules: 0, disallow: [], findings: [], errors: [] }),
      technology: async () => ({ module: "Technology Detection", success: true, technologies: [], totalDetected: 0, findings: [], errors: [] }),
    },
  });
  const byKey = Object.fromEntries(partialRes.scanMeta.moduleStatus.map((m) => [m.key, m]));
  assert.strictEqual(byKey.whois.status, "Unavailable");
  assert.strictEqual(byKey.whois.outcome, "failed");
  assert.strictEqual(byKey.ssl.status, "Unavailable");
  assert.strictEqual(byKey.ssl.outcome, "failed");
  assert.strictEqual(byKey.robots.status, "Not Found", "404 robots.txt must be Not Found, not Failed");
  assert.strictEqual(byKey.robots.outcome, "success");
  assert.strictEqual(byKey.technology.status, "None Detected", "0 techs must be None Detected, not Failed");
  assert.strictEqual(byKey.technology.outcome, "success");
  assert.strictEqual(byKey.domain.outcome, "success", "Unrelated DNS module must remain successful");
  assert.strictEqual(partialRes.scanMeta.summary.overallStatus, "Partial");
  console.log("[PASS] Partial failures isolated; robots 404 & 0 techs remain success; overallStatus=Partial");

  // All modules fail -> overallStatus=Failed
  const allFailOverrides = {};
  for (const k of EXPECTED_MODULES) {
    allFailOverrides[k] = async () => ({ module: k, success: false, error: "Simulated outage", errors: ["Simulated outage"], findings: [] });
  }
  const allFailRes = await fullScan("example.com", "integration-allfail", { moduleOverrides: allFailOverrides });
  assert.strictEqual(allFailRes.scanMeta.summary.failedModules, 8);
  assert.strictEqual(allFailRes.scanMeta.summary.overallStatus, "Failed");
  console.log("[PASS] Total module outage produces overallStatus=Failed");

  console.log("\n=== 4. Cross-Module Correlation Engine ===");
  const corrs = correlateReconFindings({
    scanMeta: { target: "app.example.com" },
    domain: { nameServers: ["ns1.cloudflare.com"], cnameRecords: [] },
    ssl: { success: true, protocol: "TLSv1.3", subjectAltNames: ["*.example.com"] },
    website: { server: "nginx/1.24.0", httpsEnforced: true, finalUrl: "https://app.example.com", headers: { "cf-ray": "abc-SIN" } },
    headers: { findings: [{ header: "Strict-Transport-Security", status: "Missing" }] },
    technology: {
      technologies: [
        { name: "Nginx", confidence: 92, signals: ["Header"], evidences: ["server: nginx/1.24.0"] },
        { name: "Cloudflare", confidence: 96, signals: ["Header"], evidences: ["cf-ray: abc-SIN"] },
        { name: "WordPress", confidence: 95, signals: ["Meta Tag", "HTML"], evidences: ["WordPress 6.4.2", "/wp-content/"] },
      ],
    },
    metadata: { metadata: { generator: "WordPress 6.4.2" } },
  });
  const corrIds = corrs.map((c) => c.id);
  assert.ok(corrIds.includes("corr-dns-ssl-san"));
  assert.ok(corrIds.includes("corr-http-tech-server"));
  assert.ok(corrIds.includes("corr-tls-hsts"));
  assert.ok(corrIds.includes("corr-meta-tech-generator"));
  assert.ok(corrIds.includes("corr-cdn-header-cloudflare"));
  assert.ok(corrIds.includes("corr-dns-infra-cloudflare"));
  const emptyCorrs = correlateReconFindings({});
  assert.strictEqual(emptyCorrs.length, 0, "Empty scan must not fabricate correlations");
  console.log(`[PASS] All ${corrs.length} cross-module correlations verified; empty scan produces 0`);

  console.log("\n=== 5. Scan History & Comparison Edge Cases ===");
  const histUser = `hist-int-${Date.now()}`;
  const s1 = {
    domain: { ipv4: ["1.1.1.1", "2.2.2.2"], ipv6: [], mxRecords: [], nameServers: ["ns1.a.com", "ns2.a.com"] },
    technology: { technologies: [{ name: "Nginx" }] },
    headers: { findings: [{ header: "Content-Security-Policy", status: "Missing" }] },
    ssl: { valid: true, fingerprint256: "AA:BB", issuer: "DigiCert" },
    robots: { exists: true, totalRules: 1, disallow: ["/admin"] },
    metadata: { metadata: { title: "Example", charset: "UTF-8", openGraph: {} } },
    findings: [{ id: "f1", title: "Missing CSP", severity: "Medium", sourceModule: "Headers" }],
  };
  const s2Reordered = {
    ...s1,
    domain: { ipv4: ["2.2.2.2", "1.1.1.1"], ipv6: [], mxRecords: [], nameServers: ["ns2.a.com", "ns1.a.com"] },
  };
  recordAndCompareScan(histUser, "example.com", s1);
  const { comparison: compSame } = recordAndCompareScan(histUser, "example.com", s2Reordered);
  assert.strictEqual(compSame.hasChanges, false, "Reordered IPv4/NS arrays must NOT trigger false changes");

  const s3Changed = {
    ...s1,
    technology: { technologies: [{ name: "Nginx" }, { name: "Cloudflare" }] },
    findings: [{ id: "f2", title: "New Header Issue", severity: "Low", sourceModule: "Headers" }],
  };
  const { comparison: compDiff } = recordAndCompareScan(histUser, "example.com", s3Changed);
  assert.strictEqual(compDiff.hasChanges, true);
  assert.deepStrictEqual(compDiff.technologies.added, ["Cloudflare"]);
  assert.deepStrictEqual(compDiff.findings.newFindings, ["New Header Issue"]);
  assert.deepStrictEqual(compDiff.findings.resolvedFindings, ["Missing CSP"]);

  // Malformed / incomplete history record comparison must not throw
  const malformedDiff = compareScans({ target: "x.com" }, summarizeScan("x.com", {}));
  assert.ok(malformedDiff && typeof malformedDiff.hasChanges === "boolean");
  assert.strictEqual(getUserScanHistory(histUser, "example.com").length, 3);
  console.log("[PASS] Scan history, order-insensitive diff, and malformed record safety verified");

  console.log("\n=== 6. Send to Investigation Integration ===");
  const exampleScan = await fullScan("example.com", "integration-investigate");
  const candidateFindings = generateCandidateFindingsFromRecon(exampleScan, "example.com");
  assert.ok(Array.isArray(candidateFindings) && candidateFindings.length > 0, "Should extract candidate findings for Investigation");
  for (const cf of candidateFindings) {
    assert.ok(cf.title && cf.severity && cf.source, "Each Investigation finding must have title, severity, source");
    assert.ok(Array.isArray(cf.evidenceData) && cf.evidenceData.length > 0, "Each finding must preserve evidenceData");
  }
  const emptyCandidates = generateCandidateFindingsFromRecon({}, "empty.example");
  assert.ok(Array.isArray(emptyCandidates));
  console.log(`[PASS] Send to Investigation extracted ${candidateFindings.length} evidence-backed findings`);

  console.log("\nALL RECON ENGINE INTEGRATION TESTS PASSED!");
}

runTests().catch((err) => {
  console.error("INTEGRATION TEST FAILED:", err);
  process.exit(1);
});
