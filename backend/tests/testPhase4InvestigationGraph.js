const assert = require("assert");
const {
  buildInvestigationGraph,
  findInvestigationPaths,
} = require("../services/investigation/investigationGraphService");

function runTests() {
  console.log("=== Phase 4 Stage 3: Investigation Graph Tests ===");

  // 1. Entity, Finding, and Evidence node generation + all 4 relationship types
  const inv = {
    _id: "inv-graph-001",
    target: "app.example.com",
    domain: "app.example.com",
    reconData: {
      scanMeta: { target: "app.example.com", scannedAt: "2026-12-06T00:00:00.000Z" },
      domain: {
        ipv4: ["93.184.216.34", "93.184.216.34"], // duplicate IP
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
        hostnameMatch: true,
        fingerprint256: "AA:BB:CC",
        issuer: "DigiCert",
        subjectAltNames: ["app.example.com", "api.example.com"],
      },
      technology: {
        technologies: [{ name: "Nginx", category: "Web Server", stackCategory: "Web Server", version: "1.24.0", evidence: "server: nginx/1.24.0" }],
      },
      findings: [
        {
          id: "header-content-security-policy",
          category: "Security Headers",
          title: "Missing Content-Security-Policy",
          severity: "High",
          evidence: "-",
          sourceModule: "Security Header Analysis",
        },
      ],
    },
  };

  const graph = buildInvestigationGraph(inv);
  assert.ok(graph.summary.entityCount >= 5, "Should generate Entity nodes");
  assert.ok(graph.summary.findingCount >= 3, "Should generate Finding nodes");
  assert.ok(graph.summary.evidenceCount >= 3, "Should generate Evidence nodes");

  // Duplicate node & duplicate edge prevention
  const nodeIds = graph.nodes.map((n) => n.id);
  const edgeIds = graph.edges.map((e) => e.id);
  assert.strictEqual(new Set(nodeIds).size, nodeIds.length, "Nodes must be deduplicated");
  assert.strictEqual(new Set(edgeIds).size, edgeIds.length, "Edges must be deduplicated");

  // Relationship groups
  assert.ok(graph.edges.some((e) => e.relationshipGroup === "entity_entity"), "Entity->Entity edges required");
  assert.ok(graph.edges.some((e) => e.relationshipGroup === "entity_finding"), "Entity->Finding edges required");
  assert.ok(graph.edges.some((e) => e.relationshipGroup === "finding_evidence"), "Finding->Evidence edges required");
  console.log(`[PASS] Generated ${graph.summary.nodeCount} nodes and ${graph.summary.edgeCount} edges with zero duplicates`);

  // 2. Validated Finding -> Finding relationship when sharing reconFindingId or >=2 evidenceIds
  const sharedFindingsInv = {
    _id: "inv-graph-ff",
    target: "example.com",
    osintCorrelation: {
      entities: [{ id: "ent_dom", type: "Domain", category: "Domain", value: "example.com", attributes: { isPrimaryTarget: true } }],
      relationships: [],
    },
    generatedFindings: {
      findings: [
        {
          findingId: "f1",
          title: "Finding One",
          category: "Web Security Configuration Weakness",
          severity: "Medium",
          confidence: 88,
          confidenceLabel: "High",
          reconFindingIds: ["recon-1"],
          supportingEntities: ["ent_dom"],
          linkedEvidence: [
            { evidenceId: "ev_1", sourceModule: "Security Header Analysis", description: "Header missing", verificationStatus: "Verified", confidence: 85 },
          ],
        },
        {
          findingId: "f2",
          title: "Finding Two",
          category: "Cross-Source Corroborated Observations",
          severity: "Low",
          confidence: 80,
          confidenceLabel: "High",
          reconFindingIds: ["recon-1"],
          supportingEntities: ["ent_dom"],
          linkedEvidence: [
            { evidenceId: "ev_1", sourceModule: "Security Header Analysis", description: "Header missing", verificationStatus: "Verified", confidence: 85 },
          ],
        },
      ],
      evidenceCatalog: [
        { evidenceId: "ev_1", sourceModule: "Security Header Analysis", description: "Header missing", verificationStatus: "Verified", confidence: 85, findingIds: ["f1", "f2"] },
      ],
      evidenceValidation: { totalEvidenceRecords: 1, missingReferenceCount: 0, brokenReferenceCount: 0, conflictingEvidenceCount: 0, isIntegrityValid: true },
    },
  };
  const ffGraph = buildInvestigationGraph(sharedFindingsInv);
  const ffEdge = ffGraph.edges.find((e) => e.relationshipGroup === "finding_finding" && e.type === "corroborates_finding");
  assert.ok(ffEdge, "Shared validated recon/evidence should create Finding->Finding edge");
  assert.strictEqual(ffEdge.isDirected, false, "Cross-finding corroboration should be undirected");

  // 2b. Review status enrichment, directed vs undirected, and filters
  const reviewedGraph = buildInvestigationGraph({
    ...sharedFindingsInv,
    relationshipReviews: {
      [ffEdge.id]: { status: "Reviewed" },
      [graph.edges[0].id]: { status: "Disputed" },
    },
  });
  const revFf = reviewedGraph.edges.find((e) => e.id === ffEdge.id);
  assert.strictEqual(revFf.reviewStatus, "Reviewed");
  assert.strictEqual(revFf.confidence, ffEdge.confidence, "Review status must never modify machine confidence");
  assert.ok(reviewedGraph.summary.reviewSummary.reviewedCount >= 1);

  const disputedOnly = buildInvestigationGraph(
    {
      ...sharedFindingsInv,
      relationshipReviews: { [ffEdge.id]: { status: "Disputed" } },
    },
    { reviewStatus: "Disputed" }
  );
  assert.strictEqual(disputedOnly.edges.length, 1);
  assert.strictEqual(disputedOnly.edges[0].reviewStatus, "Disputed");

  const efOnly = buildInvestigationGraph(sharedFindingsInv, { relationshipGroups: ["finding_finding"] });
  assert.ok(efOnly.edges.every((e) => e.relationshipGroup === "finding_finding"));

  // 3. Path Exploration & Cyclic Relationship Safety
  const cyclicEdges = [
    { id: "e1", source: "nA", target: "nB", type: "resolves_to" },
    { id: "e2", source: "nB", target: "nC", type: "supports_finding" },
    { id: "e3", source: "nC", target: "nA", type: "cycle_back" }, // cycle!
    { id: "e4", source: "nC", target: "nD", type: "evidenced_by" },
  ];
  const validPath = findInvestigationPaths(cyclicEdges, "nA", "nD", 6);
  assert.strictEqual(validPath.found, true, "Cycle-safe BFS should find shortest path nA -> nC -> nD");
  assert.deepStrictEqual(validPath.pathNodeIds, ["nA", "nC", "nD"]);

  const noPath = findInvestigationPaths(cyclicEdges, "nA", "nUnreachable", 6);
  assert.strictEqual(noPath.found, false, "Unreachable target must return found=false without inventing edges");
  console.log("[PASS] Validated Finding->Finding links and cycle-safe path exploration verified");

  // 4. Broken evidence references preserved in evidenceValidation
  const brokenInv = {
    _id: "inv-broken",
    target: "broken.example.com",
    osintCorrelation: { entities: [], relationships: [] },
    generatedFindings: {
      findings: [],
      evidenceCatalog: [],
      evidenceValidation: {
        totalEvidenceRecords: 0,
        missingReferenceCount: 1,
        brokenReferenceCount: 2,
        conflictingEvidenceCount: 0,
        isIntegrityValid: false,
      },
    },
  };
  const brokenGraph = buildInvestigationGraph(brokenInv);
  assert.strictEqual(brokenGraph.evidenceValidation.isIntegrityValid, false);
  assert.strictEqual(brokenGraph.evidenceValidation.brokenReferenceCount, 2);

  // 5. Empty investigation safety
  const emptyGraph = buildInvestigationGraph({});
  assert.deepStrictEqual(emptyGraph.nodes, []);
  assert.deepStrictEqual(emptyGraph.edges, []);

  // 6. Large graph dataset handling (70 entities + findings)
  const manyIps = Array.from({ length: 70 }, (_, i) => `192.0.2.${i + 1}`);
  const largeGraph = buildInvestigationGraph({
    _id: "inv-large",
    target: "large.example.com",
    domain: "large.example.com",
    reconData: { domain: { ipv4: manyIps } },
  });
  assert.ok(largeGraph.summary.entityCount >= 70);
  assert.strictEqual(new Set(largeGraph.nodes.map((n) => n.id)).size, largeGraph.nodes.length);
  console.log(`[PASS] Empty, broken-ref, and large (${largeGraph.summary.nodeCount} nodes) graphs handled safely`);

  console.log("\nALL PHASE 4 INVESTIGATION GRAPH TESTS PASSED!");
}

runTests();
