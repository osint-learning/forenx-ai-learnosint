const assert = require("assert");
const {
  classifyDnsError,
  isResolverFailureStatus,
  resolveAllDomainRecords,
} = require("../services/recon/dnsResolverService");
const { getDomainInfo } = require("../services/reconService");
const { fullScan } = require("../services/recon/scanManager");

function makeDnsErr(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function createMockResolver({
  a = ["93.184.216.34"],
  aaaa = ["2606:2800:220:1:248:1893:25c8:1946"],
  mx = [{ exchange: "mail.example.com", priority: 10 }],
  ns = ["ns1.example.com"],
  txt = [["v=spf1 -all"]],
  dmarcTxt = [["v=DMARC1; p=reject;"]],
  cname = null,
  soa = { nsname: "ns1.example.com", hostmaster: "hostmaster.example.com", serial: 1 },
  caa = [{ critical: 0, issue: "letsencrypt.org" }],
} = {}) {
  const resolveVal = async (val) => {
    if (val instanceof Error) throw val;
    if (typeof val === "function") return val();
    return val;
  };
  return {
    setServers() {},
    resolve4: () => resolveVal(a),
    resolve6: () => resolveVal(aaaa),
    resolveMx: () => resolveVal(mx),
    resolveNs: () => resolveVal(ns),
    resolveTxt: (name) => {
      if (String(name).startsWith("_dmarc.")) return resolveVal(dmarcTxt);
      return resolveVal(txt);
    },
    resolveCname: () => resolveVal(cname || makeDnsErr("ENODATA", "ENODATA")),
    resolveSoa: () => resolveVal(soa),
    resolveCaa: () => resolveVal(caa),
  };
}

async function runTests() {
  console.log("=== Recon DNS Reliability Tests ===");

  // 1. Error classification unit checks
  assert.strictEqual(classifyDnsError(makeDnsErr("ENODATA")), "NO_RECORDS");
  assert.strictEqual(classifyDnsError(makeDnsErr("ENOTFOUND")), "NXDOMAIN");
  assert.strictEqual(classifyDnsError(makeDnsErr("ETIMEOUT")), "TIMEOUT");
  assert.strictEqual(classifyDnsError(makeDnsErr("ECONNREFUSED")), "CONNECTION_REFUSED");
  assert.strictEqual(classifyDnsError(makeDnsErr("ESERVFAIL")), "RESOLVER_ERROR");
  assert.strictEqual(isResolverFailureStatus("TIMEOUT"), true);
  assert.strictEqual(isResolverFailureStatus("CONNECTION_REFUSED"), true);
  assert.strictEqual(isResolverFailureStatus("RESOLVER_ERROR"), true);
  assert.strictEqual(isResolverFailureStatus("NO_RECORDS"), false);
  assert.strictEqual(isResolverFailureStatus("NXDOMAIN"), false);
  console.log("[PASS] Error classification & resolver failure helpers");

  // 2. Live domain tests: google.com, github.com, example.com
  for (const domain of ["google.com", "github.com", "example.com"]) {
    const info = await getDomainInfo(domain);
    assert.strictEqual(info.domain, domain);
    assert.ok(info.ipv4.length > 0, `${domain} should resolve IPv4`);
    assert.ok(info.nameServers.length > 0, `${domain} should resolve NS`);
    assert.ok(info.mxRecords.length > 0, `${domain} should resolve MX`);
    assert.ok(info.txtFlat.length > 0, `${domain} should resolve TXT`);
    assert.ok(info.soaRecord, `${domain} should resolve SOA`);
    assert.ok(info.resolverMeta, `${domain} should include resolverMeta`);
    assert.strictEqual(
      info.errors.length,
      0,
      `${domain} should have no resolver errors, got: ${JSON.stringify(info.errors)}`
    );
    console.log(
      `[PASS] Live DNS ${domain}: A=${info.ipv4.length}, AAAA=${info.ipv6.length}, MX=${info.mxRecords.length}, NS=${info.nameServers.length}, TXT=${info.txtFlat.length}, DMARC=${Boolean(info.dmarc?.raw || info.dmarc?.record || info.dmarc?.detected)}, fallback=${info.resolverMeta.usedPublicFallback}`
    );
  }

  // 3. scanManager.fullScan domain module status check on example.com
  const scanRes = await fullScan("example.com", "dns-reliability-test");
  assert.ok(scanRes.scanMeta && Array.isArray(scanRes.scanMeta.moduleStatus), "fullScan should include scanMeta.moduleStatus");
  const domainStatus = scanRes.scanMeta.moduleStatus.find((m) => m.key === "domain" || m.module === "Domain Information");
  assert.ok(domainStatus, "scanMeta.moduleStatus should include domain entry");
  assert.strictEqual(
    domainStatus.status,
    "Resolved",
    `Expected example.com domain status Resolved, got ${JSON.stringify(domainStatus)}`
  );
  console.log(`[PASS] fullScan('example.com') domain status: ${domainStatus.status}`);

  // 4. Domain with no MX record (www.example.com live + mock ENODATA)
  const wwwInfo = await getDomainInfo("www.example.com");
  assert.ok(wwwInfo.ipv4.length > 0, "www.example.com should resolve IPv4");
  assert.strictEqual(wwwInfo.lookupStatus.MX, "NO_RECORDS", `Expected www.example.com MX NO_RECORDS, got ${wwwInfo.lookupStatus.MX}`);
  assert.strictEqual(wwwInfo.errors.length, 0, "NO_RECORDS on MX should not be treated as resolver error");
  console.log(`[PASS] Domain with no MX (www.example.com): MX status=${wwwInfo.lookupStatus.MX}, errors=0`);

  // 5. Nonexistent domain
  const nxInfo = await getDomainInfo("nonexistent-recon-dns-987654.invalid");
  assert.strictEqual(nxInfo.ipv4.length, 0);
  assert.ok(
    nxInfo.lookupStatus.A === "NXDOMAIN" || nxInfo.lookupStatus.MX === "NXDOMAIN",
    `Expected NXDOMAIN status, got ${JSON.stringify(nxInfo.lookupStatus)}`
  );
  console.log(`[PASS] Nonexistent domain: lookupStatus=${JSON.stringify(nxInfo.lookupStatus)}`);

  // 6. Simulated DNS timeout
  const timeoutInfo = await getDomainInfo("example.com", {
    allowPublicFallback: false,
    resolverFactory: () =>
      createMockResolver({
        mx: makeDnsErr("ETIMEOUT", "queryMx ETIMEOUT"),
        txt: makeDnsErr("ETIMEOUT", "queryTxt ETIMEOUT"),
        dmarcTxt: makeDnsErr("ETIMEOUT", "queryTxt ETIMEOUT"),
        caa: makeDnsErr("ETIMEOUT", "queryCaa ETIMEOUT"),
      }),
    osLookup: async () => [],
  });
  assert.strictEqual(timeoutInfo.lookupStatus.MX, "TIMEOUT");
  assert.strictEqual(timeoutInfo.lookupStatus.TXT, "TIMEOUT");
  assert.strictEqual(timeoutInfo.lookupStatus.DMARC, "TIMEOUT");
  assert.strictEqual(timeoutInfo.lookupStatus.CAA, "TIMEOUT");
  assert.ok(timeoutInfo.ipv4.length > 0, "Partial A record should be preserved on MX/TXT timeout");
  const timeoutFindingTitles = timeoutInfo.findings.map((f) => f.title);
  assert.ok(!timeoutFindingTitles.includes("Missing SPF Record"), "Must not emit Missing SPF Record on TIMEOUT");
  assert.ok(!timeoutFindingTitles.includes("Missing DMARC Record"), "Must not emit Missing DMARC Record on TIMEOUT");
  assert.ok(!timeoutFindingTitles.includes("Missing CAA Record"), "Must not emit Missing CAA Record on TIMEOUT");
  console.log("[PASS] Simulated DNS TIMEOUT: partial A preserved, no false Missing SPF/DMARC/CAA findings");

  // 7. Simulated connection refusal (partial DNS resolution: A/AAAA via osLookup, MX/NS/TXT/CAA ECONNREFUSED)
  const refusedInfo = await getDomainInfo("example.com", {
    allowPublicFallback: false,
    resolverFactory: () =>
      createMockResolver({
        a: makeDnsErr("ECONNREFUSED", "queryA ECONNREFUSED"),
        aaaa: makeDnsErr("ECONNREFUSED", "queryAaaa ECONNREFUSED"),
        mx: makeDnsErr("ECONNREFUSED", "queryMx ECONNREFUSED"),
        ns: makeDnsErr("ECONNREFUSED", "queryNs ECONNREFUSED"),
        txt: makeDnsErr("ECONNREFUSED", "queryTxt ECONNREFUSED"),
        dmarcTxt: makeDnsErr("ECONNREFUSED", "queryTxt ECONNREFUSED"),
        soa: makeDnsErr("ECONNREFUSED", "querySoa ECONNREFUSED"),
        caa: makeDnsErr("ECONNREFUSED", "queryCaa ECONNREFUSED"),
      }),
    osLookup: async (hostname, opts) => {
      if (opts && opts.all) {
        return [
          { address: "93.184.216.34", family: 4 },
          { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
        ];
      }
      return [];
    },
  });
  assert.deepStrictEqual(refusedInfo.ipv4, ["93.184.216.34"]);
  assert.deepStrictEqual(refusedInfo.ipv6, ["2606:2800:220:1:248:1893:25c8:1946"]);
  assert.strictEqual(refusedInfo.lookupStatus.MX, "CONNECTION_REFUSED");
  assert.strictEqual(refusedInfo.lookupStatus.NS, "CONNECTION_REFUSED");
  assert.strictEqual(refusedInfo.lookupStatus.TXT, "CONNECTION_REFUSED");
  const refusedTitles = refusedInfo.findings.map((f) => f.title);
  assert.ok(!refusedTitles.includes("Missing SPF Record"), "Must not emit Missing SPF Record on CONNECTION_REFUSED");
  assert.ok(!refusedTitles.includes("Missing DMARC Record"), "Must not emit Missing DMARC Record on CONNECTION_REFUSED");
  assert.ok(!refusedTitles.includes("Missing CAA Record"), "Must not emit Missing CAA Record on CONNECTION_REFUSED");
  assert.ok(!refusedTitles.includes("No Authoritative Name Servers Found"), "Must not emit No NS on CONNECTION_REFUSED");
  assert.ok(refusedInfo.errors.length > 0, "Resolver failures should be recorded in errors");
  console.log("[PASS] Simulated ECONNREFUSED partial resolution: OS A/AAAA preserved, no false missing findings");

  // 8. Resolver completely unavailable (all queries + osLookup fail)
  const unavailInfo = await getDomainInfo("example.com", {
    allowPublicFallback: false,
    resolverFactory: () =>
      createMockResolver({
        a: makeDnsErr("ECONNREFUSED"),
        aaaa: makeDnsErr("ECONNREFUSED"),
        mx: makeDnsErr("ECONNREFUSED"),
        ns: makeDnsErr("ECONNREFUSED"),
        txt: makeDnsErr("ECONNREFUSED"),
        dmarcTxt: makeDnsErr("ECONNREFUSED"),
        soa: makeDnsErr("ECONNREFUSED"),
        caa: makeDnsErr("ECONNREFUSED"),
      }),
    osLookup: async () => {
      throw makeDnsErr("ECONNREFUSED");
    },
  });
  const unavailTitles = unavailInfo.findings.map((f) => f.title);
  assert.ok(!unavailTitles.includes("No A or AAAA Address Records Found"), "Must not claim no A/AAAA when resolver unavailable");
  assert.ok(!unavailTitles.includes("Missing SPF Record"));
  assert.ok(!unavailTitles.includes("Missing DMARC Record"));
  assert.ok(unavailInfo.errors.length > 0);
  console.log("[PASS] Resolver completely unavailable: no false missing-record findings");

  console.log("\nALL RECON DNS RELIABILITY TESTS PASSED!");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
