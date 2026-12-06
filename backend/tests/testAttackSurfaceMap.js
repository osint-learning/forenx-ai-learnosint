const assert = require("assert");
const { buildAttackSurfaceMap } = require("../services/investigation/attackSurfaceService");

function runTests() {
  console.log("=== Phase 2 Task 3: Attack Surface Map Tests ===");

  const inv = {
    target: "app.example.com",
    domain: "app.example.com",
    reconData: {
      domain: {
        ipv4: ["93.184.216.34", "93.184.216.34"], // duplicate IP
        nameServers: ["ns1.cloudflare.com"],
        mxRecords: [{ priority: 10, exchange: "mail.example.com" }],
      },
      website: { finalUrl: "https://app.example.com", server: "nginx/1.24.0" },
      ssl: { fingerprint256: "AA:BB", subjectAltNames: ["app.example.com", "other.example.net"] },
      technology: {
        technologies: [{ name: "Nginx", category: "Web Server", stackCategory: "Web Server", evidence: "server: nginx/1.24.0" }],
      },
    },
  };

  const fullMap = buildAttackSurfaceMap(inv);
  const nodeIds = fullMap.nodes.map((n) => n.id);
  const edgeIds = fullMap.edges.map((e) => e.id);

  assert.strictEqual(new Set(nodeIds).size, nodeIds.length, "Nodes must be deduplicated");
  assert.strictEqual(new Set(edgeIds).size, edgeIds.length, "Edges must be deduplicated");
  assert.strictEqual(fullMap.nodes.filter((n) => n.type === "IPv4").length, 1, "Duplicate IPv4 must be merged");

  // Shared infrastructure / SAN disclaimers
  const sanEdge = fullMap.edges.find((e) => e.type === "contains_san");
  assert.ok(sanEdge && /does not prove common ownership/i.test(sanEdge.limitations));

  // Filtering by entityTypes and relationshipTypes
  const filteredIp = buildAttackSurfaceMap(inv, { entityTypes: ["Domain", "Subdomain", "IPv4"], relationshipTypes: ["resolves_to"] });
  assert.ok(filteredIp.edges.every((e) => e.type === "resolves_to"));
  assert.ok(filteredIp.nodes.every((n) => ["Domain", "Subdomain", "IPv4"].includes(n.type)));

  // Empty investigation
  const emptyMap = buildAttackSurfaceMap({});
  assert.deepStrictEqual(emptyMap.nodes, []);
  assert.deepStrictEqual(emptyMap.edges, []);
  console.log(`[PASS] Attack surface graph (${fullMap.summary.nodeCount} nodes, ${fullMap.summary.edgeCount} edges), deduplication, filtering & disclaimers verified`);

  console.log("\nALL ATTACK SURFACE MAP TESTS PASSED!");
}

runTests();
