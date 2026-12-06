const assert = require("assert");
const { validateTarget } = require("../services/recon/targetValidator");
const { getDomainInfo } = require("../services/reconService");
const { getSecurityHeaders, analyzeCspValue, analyzeHstsValue } = require("../services/recon/headerService");
const { getSSLInfo } = require("../services/recon/sslService");
const { getRobotsInfo } = require("../services/recon/robotsService");
const { detectTechnology } = require("../services/recon/technology/technologyService");
const { detectFingerprints } = require("../services/recon/technology/fingerprintDetector");
const { getMetadata } = require("../services/recon/metadata/metadataService");
const { fullScan } = require("../services/recon/scanManager");

async function runTests() {
    console.log("=== 1. SSRF & Target Validation ===");
    for (const bad of [
        "127.0.0.1",
        "localhost",
        "10.0.0.1",
        "169.254.169.254",
        "192.168.1.1",
        "file:///etc/passwd",
        "ftp://example.com",
        "http://user:pass@example.com",
        "not a domain",
    ]) {
        let blocked = false;
        try {
            await validateTarget(bad, { resolveDns: false });
        } catch {
            blocked = true;
        }
        assert.strictEqual(blocked, true, `Must block unsafe/invalid target: ${bad}`);
    }
    const valid = await validateTarget("example.com", { resolveDns: true });
    assert.strictEqual(valid.domain, "example.com");
    console.log("SSRF & target validation passed.");

    console.log("=== 2. Cookie Fingerprint Bug Fix & Weak Header Analyzers ===");
    const fpRes = detectFingerprints({
        html: "<html></html>",
        headers: { server: "nginx/1.24.0" },
        scripts: [],
        stylesheets: [],
        metaTags: {},
        cookies: ["PHPSESSID=abc123; Path=/"],
    });
    assert.ok(Array.isArray(fpRes));
    assert.strictEqual(analyzeCspValue("default-src 'self' 'unsafe-inline'").weak, true);
    assert.strictEqual(analyzeHstsValue("max-age=300").weak, true);
    assert.strictEqual(analyzeHstsValue("max-age=31536000; includeSubDomains").weak, false);
    console.log("Fingerprint cookie fix & header analyzers passed.");

    console.log("=== 3. Individual Recon Modules (example.com) ===");
    const dom = await getDomainInfo("example.com");
    assert.ok(dom.ipv4.length > 0, "example.com must resolve IPv4");
    assert.ok(dom.dnsAnalysis && dom.dnsAnalysis.module === "DNS Analysis");

    const hdrs = await getSecurityHeaders("example.com");
    assert.strictEqual(hdrs.success, true);
    assert.strictEqual(hdrs.findings.length, 9, "Should check all 9 security headers");

    const ssl = await getSSLInfo("example.com");
    assert.strictEqual(ssl.success, true);
    assert.strictEqual(ssl.hostnameMatch, true);
    assert.strictEqual(ssl.valid, true);
    assert.ok(ssl.fingerprint256);

    const robotsMissing = await getRobotsInfo("example.com");
    assert.strictEqual(robotsMissing.statusCategory, "Missing");

    const robotsFound = await getRobotsInfo("google.com");
    assert.strictEqual(robotsFound.exists, true);
    assert.strictEqual(robotsFound.statusCategory, "Found");
    assert.ok(robotsFound.totalRules > 0);

    const tech = await detectTechnology("example.com");
    assert.strictEqual(tech.success, true);

    const meta = await getMetadata("example.com");
    assert.strictEqual(meta.success, true);
    assert.ok(meta.metadata.title);
    console.log("All 7 individual Recon modules passed.");

    console.log("=== 4. Full Scan, Nonexistent Domain & Scan Comparison ===");
    const scan1 = await fullScan("example.com", "recon-test-user");
    assert.ok(scan1.scanMeta.moduleStatus.length === 8);
    const scan2 = await fullScan("example.com", "recon-test-user");
    assert.ok(scan2.comparison, "Second scan must include comparison");
    assert.strictEqual(scan2.comparison.hasChanges, false);

    const nxScan = await fullScan("nonexistent-recon-xyz-99999.invalid", "recon-test-user");
    assert.ok(nxScan.scanMeta.moduleStatus.length === 8, "Nonexistent domain fullScan must not crash");
    console.log("Full scan & comparison passed.");
    console.log("ALL RECON ENGINE UPGRADE TESTS PASSED.");
}

runTests().catch((err) => {
    console.error("RECON TEST FAILED:", err);
    process.exit(1);
});
