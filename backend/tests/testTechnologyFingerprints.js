const assert = require("assert");
const { detectTechnology, analyzeTechnologyEvidence, buildTechnologyStackGraph } = require("../services/recon/technology/technologyService");
const { classifyConfidenceStatus, calculateConfidence } = require("../services/recon/technology/confidenceEngine");
const { correlateReconFindings } = require("../services/recon/correlationEngine");

function findTech(res, name) {
  return res.technologies.find((t) => t.name === name);
}

async function runTests() {
  console.log("=== Technology Fingerprint Engine Tests ===");

  // 1. Confidence classification thresholds
  assert.strictEqual(classifyConfidenceStatus(95), "Confirmed");
  assert.strictEqual(classifyConfidenceStatus(90), "Confirmed");
  assert.strictEqual(classifyConfidenceStatus(89), "Probable");
  assert.strictEqual(classifyConfidenceStatus(70), "Probable");
  assert.strictEqual(classifyConfidenceStatus(69), "Possible");
  assert.strictEqual(classifyConfidenceStatus(40), "Possible");
  assert.strictEqual(classifyConfidenceStatus(39), "Insufficient");
  assert.ok(calculateConfidence({ detectedBy: "HTML", signalStrength: "weak", signalCount: 1 }) < 70);
  assert.ok(calculateConfidence({ detectedBy: "Header", signalStrength: "strong", signalCount: 2 }) >= 90);
  console.log("[PASS] Confidence classification & scoring calibration");

  // 2. WordPress (multi-signal + version extraction)
  const wp = await detectTechnology("wp.example", {
    finalUrl: "https://wp.example",
    headers: { link: '<https://wp.example/wp-json/>; rel="https://api.w.org/"' },
    html: `<html><head><meta name="generator" content="WordPress 6.4.2" /><script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script><link rel="stylesheet" href="/wp-content/themes/twentytwentyfour/style.css?ver=1.0" /></head><body></body></html>`,
  });
  const wpTech = findTech(wp, "WordPress");
  assert.ok(wpTech, "WordPress should be detected");
  assert.strictEqual(wpTech.version, "6.4.2");
  assert.strictEqual(wpTech.versionDetails.major, 6);
  assert.strictEqual(wpTech.versionDetails.minor, 4);
  assert.strictEqual(wpTech.versionDetails.patch, 2);
  assert.strictEqual(wpTech.status, "Confirmed");
  assert.ok(wpTech.signals.length >= 2, "WordPress should have multiple independent signals");
  const jqTech = findTech(wp, "jQuery");
  assert.ok(jqTech, "jQuery should be detected alongside WordPress");
  console.log("[PASS] WordPress + jQuery + version extraction");

  // 3. Drupal
  const drupal = await detectTechnology("drupal.example", {
    finalUrl: "https://drupal.example",
    headers: { "x-generator": "Drupal 10", "x-drupal-cache": "HIT" },
    html: `<html><head><meta name="generator" content="Drupal 10 (https://www.drupal.org)" /></head><body><script src="/core/misc/drupal.js"></script></body></html>`,
  });
  const drupalTech = findTech(drupal, "Drupal");
  assert.ok(drupalTech);
  assert.strictEqual(drupalTech.version, "10");
  assert.strictEqual(drupalTech.status, "Confirmed");
  console.log("[PASS] Drupal detection & version");

  // 4. React (weak id="root" alone vs strong bundle/devtools)
  const weakReact = analyzeTechnologyEvidence({
    finalUrl: "https://spa.example",
    headers: {},
    html: `<html><body><div id="root"></div></body></html>`,
  });
  const weakReactTech = findTech(weakReact, "React");
  assert.ok(weakReactTech, "Weak id=root should still be Possible");
  assert.strictEqual(weakReactTech.status, "Possible");
  assert.strictEqual(weakReactTech.version, null);

  const strongReact = analyzeTechnologyEvidence({
    finalUrl: "https://react.example",
    headers: {},
    html: `<html><body><div id="root" data-reactroot=""></div><script src="/assets/react-dom.production.min.js"></script></body></html>`,
  });
  const strongReactTech = findTech(strongReact, "React");
  assert.ok(strongReactTech);
  assert.strictEqual(strongReactTech.status, "Confirmed");
  console.log("[PASS] React weak vs strong confidence");

  // 5. Angular with version
  const angular = analyzeTechnologyEvidence({
    finalUrl: "https://ng.example",
    headers: {},
    html: `<html><body><app-root ng-version="17.2.0"></app-root></body></html>`,
  });
  const ngTech = findTech(angular, "Angular");
  assert.ok(ngTech);
  assert.strictEqual(ngTech.version, "17.2.0");
  assert.strictEqual(ngTech.status, "Confirmed");
  console.log("[PASS] Angular detection & version");

  // 6. Vue.js
  const vue = analyzeTechnologyEvidence({
    finalUrl: "https://vue.example",
    headers: {},
    html: `<html><body><div data-v-7ba5bd90=""></div><script>window.__VUE__ = true;</script></body></html>`,
  });
  assert.ok(findTech(vue, "Vue.js"));
  console.log("[PASS] Vue.js detection");

  // 7. Next.js + Nginx + Cloudflare + Google Analytics + jQuery (multi-tech & stackGraph)
  const multi = await detectTechnology("multi.example", {
    finalUrl: "https://multi.example",
    headers: {
      server: "nginx/1.24.0",
      "cf-ray": "8a1b2c3d4e5f-SIN",
      "x-powered-by": "Next.js 14.1.0",
    },
    html: `<html><body><div id="__next" data-reactroot=""></div><script id="__NEXT_DATA__" type="application/json">{}</script><script src="/_next/static/chunks/main.js"></script><script src="https://code.jquery.com/jquery-3.7.1.min.js"></script><script src="https://www.googletagmanager.com/gtag/js?id=G-ABC12345"></script></body></html>`,
  });
  assert.strictEqual(findTech(multi, "Next.js").version, "14.1.0");
  assert.strictEqual(findTech(multi, "Nginx").version, "1.24.0");
  assert.strictEqual(findTech(multi, "jQuery").version, "3.7.1");
  assert.ok(findTech(multi, "Cloudflare"));
  assert.ok(findTech(multi, "Google Analytics"));
  assert.ok(findTech(multi, "React"));
  const parentEdge = multi.stackGraph.edges.find(
    (e) => e.from === "tech:React" && e.to === "tech:Next.js"
  );
  assert.ok(parentEdge, "stackGraph should connect React -> Next.js when both detected");
  console.log("[PASS] Multi-technology stack, versions, and stackGraph relationships");

  // 8. Apache with version
  const apache = analyzeTechnologyEvidence({
    finalUrl: "https://apache.example",
    headers: { server: "Apache/2.4.58 (Ubuntu)" },
    html: "<html><body>OK</body></html>",
  });
  assert.strictEqual(findTech(apache, "Apache").version, "2.4.58");
  console.log("[PASS] Apache version extraction");

  // 9. Duplicate fingerprint elimination (same tech matched by rules + JSON)
  const techNames = multi.technologies.map((t) => `${t.name}:${t.stackCategory}`);
  assert.strictEqual(new Set(techNames).size, techNames.length, "Must deduplicate technologies");
  console.log("[PASS] Duplicate fingerprint elimination");

  // 10. Generic strings must NOT cause false positives
  const prose = analyzeTechnologyEvidence({
    finalUrl: "https://blog.example",
    headers: {},
    html: `<html><body><article><h1>How to bootstrap a react and vue app with tailwind css, analytics, nginx, and wordpress</h1><p>This article mentions bootstrap, tailwind, analytics, and jquery in plain prose.</p></article><script src="/js/app-metrics.js"></script></body></html>`,
  });
  assert.strictEqual(prose.technologies.length, 0, `Generic prose should yield 0 detections, got: ${JSON.stringify(prose.technologies)}`);
  console.log("[PASS] Generic strings produce 0 false positives");

  // 11. Conflicting signals (Multiple CMS + conflicting frontend)
  const conflictsRes = analyzeTechnologyEvidence({
    finalUrl: "https://conflict.example",
    headers: {},
    html: `<html><head><meta name="generator" content="Drupal 10" /><link rel="stylesheet" href="/wp-content/themes/x/style.css" /></head><body><div id="root"></div><app-root ng-version="17.0.0"></app-root></body></html>`,
  });
  assert.ok(conflictsRes.conflictDetails.length >= 2, "Should detect CMS and Frontend conflicts");
  assert.ok(conflictsRes.conflictDetails.some((c) => c.type === "Multiple CMS"));
  assert.ok(conflictsRes.conflictDetails.some((c) => c.type === "Conflicting Frontend Frameworks"));
  console.log("[PASS] Conflicting signals detected & explained");

  // 12. Missing HTML, Malformed HTML, Missing Headers, No identifiable tech
  const emptyRes = analyzeTechnologyEvidence({ finalUrl: "https://empty.example" });
  assert.strictEqual(emptyRes.technologies.length, 0);

  const malformed = analyzeTechnologyEvidence({
    finalUrl: "https://malformed.example",
    headers: undefined,
    html: `<html><head><title>Broken<script src="/_next/static/app.js"<<<<div`,
  });
  assert.ok(Array.isArray(malformed.technologies));
  console.log("[PASS] Missing HTML, malformed HTML, missing headers handled safely");

  // 13. Cross-module correlation with CDN header & DNS
  const corrs = correlateReconFindings({
    scanMeta: { target: "multi.example" },
    domain: { nameServers: ["ns1.cloudflare.com"], cnameRecords: [] },
    website: { server: "nginx/1.24.0", headers: { "cf-ray": "8a1b2c3d4e5f-SIN" } },
    technology: { technologies: multi.technologies },
  });
  assert.ok(corrs.some((c) => c.id === "corr-cdn-header-cloudflare"));
  assert.ok(corrs.some((c) => c.id === "corr-dns-infra-cloudflare"));
  console.log("[PASS] Cross-module CDN header & DNS correlations");

  // 14. Supplementary live domains
  for (const domain of ["wordpress.org", "github.com", "google.com", "example.com"]) {
    const live = await detectTechnology(domain);
    assert.strictEqual(live.success, true, `${domain} scan should succeed`);
    console.log(
      `[PASS] Live ${domain}: ${live.totalDetected} detected (${live.technologies.map((t) => t.name).slice(0, 6).join(", ")})`
    );
  }

  console.log("\nALL TECHNOLOGY FINGERPRINT ENGINE TESTS PASSED!");
}

runTests().catch((err) => {
  console.error("TECHNOLOGY TEST FAILED:", err);
  process.exit(1);
});
