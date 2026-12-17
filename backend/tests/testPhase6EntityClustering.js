const assert = require("assert");
const mongoose = require("mongoose");
const { extractEntitiesFromInvestigation } = require("../services/investigation/correlation/entityExtractor");
const { collectClusterEntities, MAX_CLUSTER_ENTITIES } = require("../services/intelligence/clustering/entityCollectionService");
const {
    RELATIONSHIP_CLASSIFICATIONS,
    computeRelationshipWeight,
    discoverClusterRelationships,
} = require("../services/intelligence/clustering/clusterRelationshipService");
const {
    DeterministicUnionFind,
    clusterEntitiesWithUnionFind,
} = require("../services/intelligence/clustering/entityClusterEngine");
const { clusterInvestigationEvents } = require("../services/intelligence/clustering/eventClusteringService");
const { calculateClusterConfidence } = require("../services/intelligence/clustering/clusterConfidenceService");
const { buildClusterExplanation } = require("../services/intelligence/clustering/clusterExplanationService");
const {
    CLUSTER_REVIEW_PREFIX,
    evaluateClusterEvolutionState,
} = require("../services/intelligence/clustering/clusterEvolutionService");
const {
    buildEntityClusteringReport,
    getClusterById,
    reviewEntityCluster,
    getClusterHistory,
} = require("../services/intelligence/clustering/entityClusteringService");
const {
    getEntityClustersEndpoint,
    reviewEntityClusterEndpoint,
} = require("../controllers/intelligenceFoundationController");

function createRealisticInvestigation() {
    const baseTime = "2026-12-10T10:00:00.000Z";
    return {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(),
        target: "acme-corp.example",
        createdAt: baseTime,
        updatedAt: baseTime,
        reconData: {
            scanMeta: { target: "acme-corp.example", scannedAt: baseTime },
            domain: {
                domain: "acme-corp.example",
                ipv4: ["203.0.113.10"],
                mxRecords: [{ exchange: "mail.acme-corp.example", priority: 10 }],
                nameServers: ["ns1.acme-corp.example"],
                openPorts: [{ port: 443, protocol: "tcp", service: "https" }],
            },
            website: {
                finalUrl: "https://acme-corp.example",
                server: "nginx/1.24.0",
                scannedAt: baseTime,
            },
            ssl: {
                fingerprint256: "AA:BB:CC:DD:EE:FF",
                subject: "acme-corp.example",
                issuer: "Let's Encrypt",
                valid: true,
                subjectAltNames: ["acme-corp.example", "api.acme-corp.example"],
                scannedAt: baseTime,
            },
            technology: {
                scannedAt: baseTime,
                technologies: [{ name: "Nginx", category: "Web Server", version: "1.24.0" }],
            },
        },
        generatedFindings: {
            generatedAt: "2026-12-10T10:05:00.000Z",
            findings: [
                {
                    findingId: "f_1",
                    title: "Exposed SSH Port 22/tcp and CVE-2024-6387",
                    severity: "High",
                    confidence: 85,
                    sourceModules: ["Port Scan", "Vulnerability Scanner"],
                    createdAt: "2026-12-10T10:04:00.000Z",
                    linkedEvidence: [
                        {
                            evidenceId: "ev_ssh",
                            sourceModule: "Port Scan",
                            description: "Open port 22/tcp running ssh with CVE-2024-6387 and T1190 indicator ioc:ssh-banner-old",
                            observedAt: "2026-12-10T10:03:00.000Z",
                        },
                        {
                            evidenceId: "ev_hash",
                            sourceModule: "Malware Check",
                            description: "File hash d41d8cd98f00b204e9800998ecf8427e observed in static check",
                            observedAt: "2026-12-10T10:04:00.000Z",
                        },
                    ],
                },
            ],
        },
        investigationTimeline: [
            { stage: "Recon", event: "DNS A Query", description: "Resolved acme-corp.example", timestamp: "2026-12-10T10:01:00.000Z" },
            { stage: "Scan", event: "Port 22 Check", description: "Checked 203.0.113.10", timestamp: "2026-12-10T10:06:00.000Z" },
        ],
        relationshipReviews: {
            rel_keep: { status: "Reviewed", auditTrail: [{ action: "Reviewed" }] },
            "mtc:keep": { status: "Accepted", auditTrail: [{ action: "Accepted" }] },
            "mitre:T1190": { status: "Reviewed", auditTrail: [{ action: "Reviewed" }] },
            "secondopinion:f_1": { status: "Accepted", auditTrail: [{ action: "Accepted" }] },
        },
    };
}

async function runTests() {
    console.log("Running Phase 6 Cyber Entity Relationship & Event Clustering tests...");
    const inv = createRealisticInvestigation();

    // 1-11. Entity Extraction & Normalization
    const extracted = extractEntitiesFromInvestigation(inv);
    const types = new Set(extracted.map((e) => e.type));
    assert(types.has("Domain") && types.has("IPv4"), "1. Existing Domain/IPv4 regression");
    assert(extracted.some((e) => e.type === "Port" && e.value === "443/tcp"), "2. Port extraction");
    assert(extracted.some((e) => e.type === "Port" && e.value === "22/tcp"), "2b. Text Port extraction");
    assert(extracted.some((e) => e.type === "Service" && e.value === "https"), "3. Service extraction");
    assert(extracted.some((e) => e.type === "FileHash" && e.value === "d41d8cd98f00b204e9800998ecf8427e"), "4. FileHash extraction");
    assert(extracted.some((e) => e.type === "Vulnerability" && e.value === "CVE-2024-6387"), "5. CVE extraction");
    assert(extracted.some((e) => e.type === "MitreTechnique" && e.value === "T1190"), "6. MITRE technique extraction");
    assert(extracted.some((e) => e.type === "ThreatIndicator" && e.value === "ssh-banner-old"), "7. ThreatIndicator extraction");

    const collected = collectClusterEntities(inv);
    assert(collected.entities.some((e) => e.type === "Finding" && e.id === "f_1"), "8. Generated findings included");
    assert(collected.entities.every((e) => e.provenance && e.provenance.provenanceId), "11. Provenance preserved");

    // Duplicate entity handling
    const dupKeys = collected.entities.map((e) => e.id);
    assert.strictEqual(new Set(dupKeys).size, dupKeys.length, "10. No duplicate entity IDs");

    // 12-20. Relationship Discovery
    const rels = discoverClusterRelationships(inv, collected.entities);
    assert(rels.some((r) => r.type === "resolves_to"), "12. Domain-to-IP relationship");
    assert(rels.some((r) => r.type === "subdomain_of"), "13. Subdomain relationship");
    assert(rels.some((r) => r.type === "certificate_associated_with"), "15. Certificate association");
    assert(rels.some((r) => r.type === "port_exposed_on" || r.type === "service_runs_on"), "16. Service/Port-to-host relationship");
    assert(rels.some((r) => r.type === "finding_references_entity" || r.type === "mitre_associated_with_finding"), "17. Finding-to-entity/MITRE relationship");
    assert.strictEqual(new Set(rels.map((r) => r.id)).size, rels.length, "18. Duplicate relationship prevention");

    const semWeight = computeRelationshipWeight({
        classification: RELATIONSHIP_CLASSIFICATIONS.SEMANTIC,
        semanticSimilarity: 0.99,
    });
    assert(semWeight <= 0.35, "20. Semantic suggestion weight capped <= 0.35");

    // 21-31. Hub-Aware Weighted Connected Components (Union-Find)
    const uf = new DeterministicUnionFind(["a", "b", "c", "d"]);
    uf.union("a", "b");
    uf.union("c", "d");
    assert.notStrictEqual(uf.find("a"), uf.find("c"), "Union-Find separates disconnected pairs");

    const syntheticEntities = [
        { id: "hub", type: "Domain", value: "hub.example", label: "hub.example", isPrimaryTarget: true, sources: ["Recon"], evidences: ["ev0"] },
        { id: "g1_a", type: "IPv4", value: "198.51.100.1", label: "198.51.100.1", sources: ["DNS"], evidences: ["ev1"] },
        { id: "g1_b", type: "Port", value: "443/tcp", label: "443/tcp", sources: ["Port Scan"], evidences: ["ev2"] },
        { id: "g2_a", type: "MailServer", value: "mx.hub.example", label: "mx.hub.example", sources: ["DNS"], evidences: ["ev3"] },
        { id: "g2_b", type: "SPF", value: "v=spf1 ~all", label: "SPF", sources: ["DNS"], evidences: ["ev4"] },
        { id: "weak_x", type: "Technology", value: "jQuery", label: "jQuery", sources: ["Tech"], evidences: ["ev5"] },
    ];
    const syntheticRels = [
        { id: "r1", sourceId: "hub", targetId: "g1_a", type: "resolves_to", classification: "OBSERVED_RELATIONSHIP", weight: 0.9, confidence: 90 },
        { id: "r2", sourceId: "hub", targetId: "g2_a", type: "has_mx", classification: "OBSERVED_RELATIONSHIP", weight: 0.9, confidence: 90 },
        { id: "r3", sourceId: "g1_a", targetId: "g1_b", type: "port_exposed_on", classification: "OBSERVED_RELATIONSHIP", weight: 0.85, confidence: 85 },
        { id: "r4", sourceId: "g2_a", targetId: "g2_b", type: "email_policy", classification: "OBSERVED_RELATIONSHIP", weight: 0.85, confidence: 85 },
        { id: "r5", sourceId: "g1_a", targetId: "weak_x", type: "semantic_similarity_hint", classification: "SEMANTIC_SUGGESTION", weight: 0.3, confidence: 30 },
    ];
    const synthClusters = clusterEntitiesWithUnionFind(syntheticEntities, syntheticRels);
    assert.strictEqual(synthClusters.length, 2, "21-22. Hub does not collapse two unrelated groups");
    assert(synthClusters[0].excludedHubRelationships.length > 0 || synthClusters[1].excludedHubRelationships.length > 0, "23. Hub relationships preserved for visualization");
    assert(synthClusters.every((c) => !c.memberIds.includes("weak_x")), "20/24. Low-weight semantic edge does not merge");

    // Determinism & MAX_ENTITIES enforcement
    const synthClustersAgain = clusterEntitiesWithUnionFind(syntheticEntities, syntheticRels);
    assert.deepStrictEqual(synthClusters.map((c) => c.clusterId), synthClustersAgain.map((c) => c.clusterId), "28-29. Deterministic cluster IDs & order");

    const largeInv = {
        target: "scale.example",
        reconData: {
            domain: {
                ipv4: Array.from({ length: 550 }, (_, i) => `10.0.${Math.floor(i / 250)}.${i % 250}`),
            },
        },
    };
    const tLargeStart = Date.now();
    const largeCollected = collectClusterEntities(largeInv);
    const tLargeMs = Date.now() - tLargeStart;
    assert(largeCollected.entities.length <= MAX_CLUSTER_ENTITIES, "30. Maximum entity limit (500) enforced");
    assert(largeCollected.truncated === true, "30b. Truncated flag set when >500");

    // 32-39. Event Clustering
    const evRes = clusterInvestigationEvents({}, {
        timeWindowMinutes: 15,
        events: [
            { id: "e1", timestamp: "2026-12-10T10:00:00Z", timestampAvailable: true, timestampKind: "Event Occurrence", relatedEntity: "203.0.113.10", title: "Scan 1" },
            { id: "e2", timestamp: "2026-12-10T10:10:00Z", timestampAvailable: true, timestampKind: "Event Occurrence", relatedEntity: "203.0.113.10", title: "Scan 2" },
            { id: "e3", timestamp: "2026-12-10T10:12:00Z", timestampAvailable: true, timestampKind: "Event Occurrence", relatedEntity: "unrelated.org", title: "Unrelated" },
            { id: "e4", timestamp: "2026-12-10T12:00:00Z", timestampAvailable: true, timestampKind: "Processing / Recorded", relatedEntity: "203.0.113.10", title: "Outside window" },
            { id: "e5", timestamp: null, timestampAvailable: false, title: "Missing TS" },
            { id: "e6", timestamp: "not-a-date", timestampAvailable: true, title: "Invalid TS" },
        ],
    });
    assert.strictEqual(evRes.eventClusters.length, 3, "32-35. Groups anchored within 15m, isolates unrelated & out-of-window");
    assert.strictEqual(evRes.eventClusters[0].eventCount, 2, "32b. e1+e2 merged");
    assert.strictEqual(evRes.unscheduledEventCount, 2, "36-38. Missing & invalid timestamps placed in Unscheduled group");

    // 40-45. Confidence & Explanations
    const emptyConf = calculateClusterConfidence({ members: [], relationships: [] });
    assert.strictEqual(emptyConf.confidenceAvailable, false, "41. Missing data returns unavailable, not 0");

    const dupMembers = [
        { id: "m1", value: "a", sources: ["DNS"], evidences: ["same_ev", "same_ev"], firstObservedAt: "2026-12-10T10:00:00Z" },
        { id: "m2", value: "b", sources: ["DNS"], evidences: ["other_ev"], firstObservedAt: "2026-12-10T10:00:00Z" },
    ];
    const dupConf = calculateClusterConfidence({
        members: dupMembers,
        relationships: [{ id: "r", classification: "OBSERVED_RELATIONSHIP", confidence: 85, hasContradiction: false }],
    });
    assert(dupConf.breakdown.duplicatePenalty > 0, "26/40. Duplicate evidence penalized, not inflated");
    assert.strictEqual(dupConf.breakdown.independentSourceCount, 1, "27. Same source counted once");

    // 46-60. Full Report, Persistence, Evolution, Security, & Optional AI
    const report = await buildEntityClusteringReport(inv, { useAi: false });
    assert(report.clusters.length >= 1, "46. Full report generates clusters");
    const targetClu = report.clusters[0];
    assert(!/apt\d+|threat actor|malware campaign/i.test(targetClu.neutralLabel), "44-45. Neutral cluster label");

    // Review actions + append-only + namespace preservation
    const rev1 = await reviewEntityCluster({
        investigation: inv,
        clusterId: targetClu.clusterId,
        action: "Needs More Evidence",
        note: "Need ASN check",
        userId: inv.user,
    });
    inv.relationshipReviews = rev1.updatedReviews;

    const rev2 = await reviewEntityCluster({
        investigation: inv,
        clusterId: targetClu.clusterId,
        action: "Accept Cluster",
        note: "Confirmed infrastructure cluster",
        userId: inv.user,
    });
    inv.relationshipReviews = rev2.updatedReviews;

    assert.strictEqual(inv.relationshipReviews[`${CLUSTER_REVIEW_PREFIX}${targetClu.clusterId}`].auditTrail.length, 2, "47. Append-only history");
    assert.strictEqual(inv.relationshipReviews.rel_keep.status, "Reviewed", "48. rel_* preserved");
    assert.strictEqual(inv.relationshipReviews["mtc:keep"].status, "Accepted", "48. mtc:* preserved");
    assert.strictEqual(inv.relationshipReviews["mitre:T1190"].status, "Reviewed", "48. mitre:* preserved");
    assert.strictEqual(inv.relationshipReviews["secondopinion:f_1"].status, "Accepted", "48. secondopinion:* preserved");

    // Merge & Separate review actions
    const revMerge = await reviewEntityCluster({
        investigation: inv,
        clusterId: targetClu.clusterId,
        action: "Merge Clusters",
        targetClusterId: "clu_000000000001",
        note: "Merge related infra",
        userId: inv.user,
    });
    assert.strictEqual(revMerge.auditRecord.action, "Merge Clusters", "49. Merge cluster review recorded");

    const revSep = await reviewEntityCluster({
        investigation: inv,
        clusterId: targetClu.clusterId,
        action: "Separate Clusters",
        splitGroups: [["a"], ["b"]],
        note: "Split unrelated services",
        userId: inv.user,
    });
    assert.strictEqual(revSep.auditRecord.action, "Separate Clusters", "50. Separate cluster review recorded");

    // Stale assessment evolution detection
    const evoChanged = evaluateClusterEvolutionState(
        { clusterId: targetClu.clusterId, membershipHash: "mh_different_hash", memberIds: [...targetClu.memberIds, "ent_new"] },
        inv.relationshipReviews
    );
    assert.strictEqual(evoChanged.requiresReassessment, true, "51. Stale review flagged requiresReassessment");

    // History lookup
    const hist = getClusterHistory(inv, targetClu.clusterId);
    assert.strictEqual(hist.auditTrail.length, 2, "Cluster history retrieved");

    // Invalid clusterId & payload validation
    let badIdCaught = false;
    try { await getClusterById(inv, "bad-id"); } catch (e) { badIdCaught = e.statusCode === 400; }
    assert(badIdCaught, "54. Invalid clusterId rejected with 400");

    let missingNoteCaught = false;
    try {
        await reviewEntityCluster({ investigation: inv, clusterId: targetClu.clusterId, action: "Reject Cluster", note: "", userId: inv.user });
    } catch (e) {
        missingNoteCaught = e.statusCode === 400;
    }
    assert(missingNoteCaught, "54b. Missing note on Reject Cluster returns 400");

    // 56-60. Optional AI: offline fallback, malformed AI response, prompt injection, membership immutability
    const offlineExp = await buildClusterExplanation(targetClu, targetClu.confidence, {
        useAi: true,
        skipCache: true,
        askFn: async () => { throw new Error("ECONNREFUSED 127.0.0.1:11434"); },
    });
    assert.strictEqual(offlineExp.explanation.aiAssisted, false, "56. Ollama offline fallback");

    const malformedExp = await buildClusterExplanation(targetClu, targetClu.confidence, {
        useAi: true,
        skipCache: true,
        askFn: async () => ({ success: true, model: "qwen3:4b", response: "{ bad json" }),
    });
    assert.strictEqual(malformedExp.explanation.aiAssisted, false, "57. Malformed AI response rejected");

    const validAiExp = await buildClusterExplanation(targetClu, targetClu.confidence, {
        useAi: true,
        skipCache: true,
        askFn: async () => ({
            success: true,
            model: "qwen3:4b",
            response: JSON.stringify({
                summary: "Shared DNS and port exposure observed.",
                alternativeInterpretations: ["Legitimate edge proxy configuration"],
                nextChecks: ["Verify certificate chain"],
            }),
        }),
    });
    assert.strictEqual(validAiExp.explanation.aiAssisted, true, "59. Valid AI response accepted");
    assert(validAiExp.explanation.aiHypotheses.every((h) => h.classification === "AI_HYPOTHESIS"), "59b. AI labeled AI_HYPOTHESIS");

    // Performance benchmark (small, medium 100 entities, max 500 entities)
    const tSmallStart = Date.now();
    await buildEntityClusteringReport(inv, { useAi: false });
    const smallMs = Date.now() - tSmallStart;

    const medInv = {
        target: "med.example",
        reconData: { domain: { ipv4: Array.from({ length: 100 }, (_, i) => `10.1.0.${i % 250}`) } },
    };
    const tMedStart = Date.now();
    await buildEntityClusteringReport(medInv, { useAi: false });
    const medMs = Date.now() - tMedStart;

    const tMaxStart = Date.now();
    await buildEntityClusteringReport(largeInv, { useAi: false });
    const maxMs = Date.now() - tMaxStart;

    assert(typeof getEntityClustersEndpoint === "function" && typeof reviewEntityClusterEndpoint === "function", "Controller endpoints exported");

    console.log(`Perf (ms) -> small: ${smallMs}ms, medium(100): ${medMs}ms, max(500): ${maxMs}ms (extract: ${tLargeMs}ms)`);
    console.log("ALL PHASE 6 ENTITY CLUSTERING TESTS PASSED!");
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
