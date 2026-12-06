const assert = require("assert");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { scoreRelationship, classifyCorrelationConfidence } = require("../services/investigation/correlation/correlationScorer");
const { normalizeDomain, extractRootDomain, normalizeIp, normalizeUrl, normalizeEmail } = require("../services/investigation/correlation/entityNormalizer");

function runTests() {
  console.log("=== Phase 2 Task 1: OSINT Correlation Engine Tests ===");

  // 1. Normalization
  assert.strictEqual(normalizeDomain("  API.Example.COM. "), "api.example.com");
  assert.strictEqual(normalizeDomain("*.example.com"), "example.com");
  assert.strictEqual(normalizeDomain("not a domain"), null);
  assert.strictEqual(extractRootDomain("api.example.com"), "example.com");
  assert.strictEqual(extractRootDomain("app.example.co.uk"), "example.co.uk");
  assert.deepStrictEqual(normalizeIp(" 93.184.216.34 "), { ip: "93.184.216.34", version: 4 });
  assert.strictEqual(normalizeUrl("https://user:pass@Example.COM/login?a=1"), "https://example.com/login?a=1");
  assert.strictEqual(normalizeEmail("  Security@Example.COM "), "security@example.com");
  console.log("[PASS] Entity normalization & invalid entity rejection");

  // 2. Full Investigation Correlation (all 8 rules + graph integrity)
  const sampleInvestigation = {
    target: "app.example.com",
    domain: "app.example.com",
    reconData: {
      scanMeta: { target: "app.example.com", scannedAt: "2026-12-05T10:00:00.000Z" },
      domain: {
        ipv4: ["93.184.216.34", "93.184.216.34"], // duplicate IP
        ipv6: ["2606:2800:220:1:248:1893:25c8:1946"],
        mxRecords: [{ priority: 10, exchange: "MAIL.Example.COM." }],
        nameServers: ["ns1.cloudflare.com", "ns2.cloudflare.com"],
        cnameRecords: ["edge.example.com"],
        soaRecord: { nsname: "ns1.cloudflare.com" },
        caaRecords: [{ issue: "digicert.com" }],
        spf: { raw: "v=spf1 -all" },
        dmarc: { raw: "v=DMARC1; p=reject;" },
      },
      website: {
        finalUrl: "https://app.example.com/",
        server: "nginx/1.24.0",
      },
      ssl: {
        valid: true,
        fingerprint256: "AA:BB:CC:DD",
        subject: "CN=app.example.com",
        issuer: "DigiCert",
        subjectAltNames: ["app.example.com", "other-tenant.example.net"],
      },
      technology: {
        technologies: [
          { name: "WordPress", category: "CMS", stackCategory: "CMS", version: "6.4.2", evidence: "WordPress 6.4.2" },
          { name: "Nginx", category: "Web Server", stackCategory: "Web Server", version: "1.24.0", evidence: "server: nginx/1.24.0" },
          { name: "Cloudflare", category: "CDN", stackCategory: "CDN", evidence: "cf-ray: 123" },
        ],
      },
      metadata: {
        metadata: { generator: "WordPress 6.4.2", author: "Example Org" },
      },
      whois: {
        whois: { registrar: "Example Registrar", nameServers: ["ns1.cloudflare.com"] },
      },
    },
    evidence: [
      {
        title: "Manual note",
        description: "Contact security@example.com; cookie laravel_session=TOP_SECRET_VALUE",
        evidenceData: ["https://app.example.com/admin", "https://app.example.com/admin"],
        source: "Student Evidence",
      },
    ],
  };

  const result = runInvestigationCorrelation(sampleInvestigation, {
    manualEvidence: [{ title: "ASN Note", value: "AS13335", evidenceData: ["AS13335"] }],
  });

  // No secret cookie leakage
  assert.ok(!JSON.stringify(result).includes("TOP_SECRET_VALUE"), "Raw cookie/session token must be redacted!");

  // Entities & deduplication
  const ipv4Entities = result.entities.filter((e) => e.type === "IPv4");
  assert.strictEqual(ipv4Entities.length, 1, "Duplicate IPv4 must be deduplicated");
  assert.ok(result.entities.some((e) => e.type === "Subdomain" && e.value === "app.example.com"));
  assert.ok(result.entities.some((e) => e.type === "Domain" && e.value === "example.com"));
  assert.ok(result.entities.some((e) => e.type === "Email" && e.value === "security@example.com"));
  assert.ok(result.entities.some((e) => e.type === "ASN" && e.value === "AS13335"));

  // Relationships & valid IDs
  const entityIds = new Set(result.entities.map((e) => e.id));
  for (const rel of result.relationships) {
    assert.ok(entityIds.has(rel.sourceId) && entityIds.has(rel.targetId), `Invalid entity ref in ${rel.id}`);
    assert.notStrictEqual(rel.sourceId, rel.targetId);
  }
  const relTypes = new Set(result.relationships.map((r) => r.type));
  for (const expected of ["resolves_to", "belongs_to", "has_mx", "has_ns", "has_cname", "contains_san", "uses_technology", "served_by", "hosted_on", "references", "contains_metadata"]) {
    assert.ok(relTypes.has(expected), `Missing relationship type: ${expected}`);
  }

  // False relationship prevention: app.example.com and other-tenant.example.net must NOT have ownership/belongs_to relationship
  const badOwnershipRel = result.relationships.find(
    (r) =>
      (r.sourceValue === "other-tenant.example.net" && r.targetValue === "app.example.com") ||
      (r.sourceValue === "app.example.com" && r.targetValue === "other-tenant.example.net")
  );
  assert.strictEqual(badOwnershipRel, undefined, "Shared SAN must NOT create direct domain-to-domain ownership relationship");

  // Multi-source corroboration (ns1.cloudflare.com in both DNS & WHOIS; WordPress in Tech & Metadata; Nginx in Tech & Website)
  const multiSrcRels = result.relationships.filter((r) => r.evidenceSources.length >= 2);
  assert.ok(multiSrcRels.length >= 2, "Expected cross-source corroborated relationships");

  // Correlated findings
  assert.ok(result.correlatedFindings.length >= 4);
  assert.ok(result.correlatedFindings.some((f) => f.title.includes("Multi-Hostname SSL Certificate Coverage")));
  console.log(
    `[PASS] Correlation graph: ${result.summary.entityCount} entities, ${result.summary.relationshipCount} relationships, ${result.summary.correlatedFindingCount} correlated findings`
  );

  // 3. Confidence Scoring Rules
  const directSingle = scoreRelationship({ evidenceSources: ["Domain & DNS"], directObservation: true, independentSourceCount: 1 });
  const directMulti = scoreRelationship({ evidenceSources: ["Domain & DNS", "WHOIS"], directObservation: true, independentSourceCount: 2 });
  const duplicateSameSource = scoreRelationship({ evidenceSources: ["Domain & DNS", "Domain & DNS"], directObservation: true, independentSourceCount: 1 });
  const conflicted = scoreRelationship({ evidenceSources: ["Domain & DNS"], directObservation: true, independentSourceCount: 1, hasConflict: true });
  const stale = scoreRelationship({ evidenceSources: ["Domain & DNS"], directObservation: true, independentSourceCount: 1, isStale: true });

  assert.strictEqual(directSingle.score, duplicateSameSource.score, "Duplicate same source must NOT inflate confidence");
  assert.ok(directMulti.score > directSingle.score, "Independent corroborating sources should increase confidence");
  assert.ok(conflicted.score < directSingle.score, "Conflicting evidence must reduce confidence");
  assert.ok(stale.score < directSingle.score, "Stale evidence must reduce confidence");
  assert.strictEqual(classifyCorrelationConfidence(95), "Very High");
  assert.strictEqual(classifyCorrelationConfidence(75), "High");
  assert.strictEqual(classifyCorrelationConfidence(50), "Moderate");
  assert.strictEqual(classifyCorrelationConfidence(30), "Low");
  console.log("[PASS] Confidence scoring & anti-inflation rules verified");

  // 1b. Multi-part ccTLD & WebServer alias regression checks
  assert.strictEqual(extractRootDomain("google.com.ar"), "google.com.ar");
  assert.strictEqual(extractRootDomain("google.com.co"), "google.com.co");
  assert.strictEqual(extractRootDomain("google.com.tr"), "google.com.tr");
  assert.strictEqual(extractRootDomain("google.com.vn"), "google.com.vn");
  assert.strictEqual(extractRootDomain("mail.google.com.ar"), "google.com.ar");

  const gwsDedupe = runInvestigationCorrelation({
    target: "google.com",
    reconData: {
      website: { server: "gws" },
      ssl: { fingerprint256: "AA:BB", subjectAltNames: ["*.google.com", "*.google.com.ar"] },
      technology: { technologies: [{ name: "Google Web Server", category: "Web Server", stackCategory: "Web Server", evidence: "server: gws" }] },
    },
  });
  const wsEnts = gwsDedupe.entities.filter((e) => e.type === "WebServer");
  assert.strictEqual(wsEnts.length, 1, "gws and Google Web Server must deduplicate into one WebServer entity");
  assert.strictEqual(wsEnts[0].value, "Google Web Server");
  const servedByRels = gwsDedupe.relationships.filter((r) => r.type === "served_by");
  assert.strictEqual(servedByRels.length, 1);
  assert.ok(servedByRels[0].evidenceSources.includes("Website Inspector") && servedByRels[0].evidenceSources.includes("Technology Detection"));
  assert.ok(!gwsDedupe.entities.some((e) => e.value === "com.ar"), "Must not emit public TLD com.ar as Domain entity");

  // 4. Empty & malformed investigation safety
  const emptyRes = runInvestigationCorrelation({});
  assert.deepStrictEqual(emptyRes.entities, []);
  assert.deepStrictEqual(emptyRes.relationships, []);
  assert.deepStrictEqual(emptyRes.correlatedFindings, []);
  const malformedRes = runInvestigationCorrelation({ target: "   ", reconData: "invalid", evidence: [null, 123] });
  assert.strictEqual(malformedRes.summary.entityCount, 0);
  console.log("[PASS] Empty & malformed investigations handled safely");

  console.log("\nALL OSINT CORRELATION ENGINE TESTS PASSED!");
}

runTests();
