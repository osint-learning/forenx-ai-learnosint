require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);

const assert = require("assert");
const mongoose = require("mongoose");
const User = require("../models/User");
const Investigation = require("../models/Investigation");
const InvestigationSemanticRecord = require("../models/InvestigationSemanticRecord");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const { cosineSimilarityPercent, embedTextsBatch } = require("../services/intelligence/search/embeddingService");
const { indexInvestigationRecords, getSemanticIndexStatus } = require("../services/intelligence/search/semanticIndexService");
const { searchInvestigationSemantics } = require("../services/intelligence/search/semanticSearchService");
const { semanticSearchEndpoint } = require("../controllers/intelligenceFoundationController");

function deterministicMockEmbedder(modelName = "nomic-embed-text", dims = 4) {
    return async (text) => {
        const lower = String(text || "").toLowerCase();
        // Deterministic 4D semantic concept vector
        const v = [
            lower.includes("csp") || lower.includes("header") || lower.includes("xss") || lower.includes("t1190") ? 0.9 : 0.1,
            lower.includes("dns") || lower.includes("93.184.216.34") || lower.includes("nameserver") || lower.includes("t1590") ? 0.9 : 0.1,
            lower.includes("nginx") || lower.includes("outdated") || lower.includes("software") || lower.includes("technology") ? 0.9 : 0.1,
            lower.includes("ssl") || lower.includes("certificate") || lower.includes("tls") ? 0.9 : 0.1,
        ];
        return {
            success: true,
            model: modelName,
            embedding: dims === 4 ? v : [...v, ...new Array(dims - 4).fill(0.2)],
            dimensions: dims,
        };
    };
}

async function runTests() {
    console.log("Running Phase 4 Semantic Search tests...");
    await mongoose.connect(process.env.MONGO_URI);

    const userA = await User.create({
        fullName: "SemSearch User A",
        email: `sem_a_${Date.now()}@example.com`,
        password: "Password123!",
        role: "student",
    });
    const userB = await User.create({
        fullName: "SemSearch User B",
        email: `sem_b_${Date.now()}@example.com`,
        password: "Password123!",
        role: "student",
    });

    const baseA = {
        user: userA._id,
        target: "sem-a.example",
        domain: "sem-a.example",
        status: "In Progress",
        reconData: {
            scanMeta: { target: "sem-a.example", scannedAt: "2026-12-01T10:05:00.000Z" },
            domain: { domain: "sem-a.example", ipAddresses: ["93.184.216.34"], nameServers: ["ns1.sem-a.example"] },
            website: { finalUrl: "https://sem-a.example", statusCode: 200, server: "nginx" },
            ssl: { valid: true, expired: false, issuer: { O: "Let's Encrypt" }, subject: { CN: "sem-a.example" } },
            headers: { server: "nginx", findings: [{ header: "Content-Security-Policy", status: "Missing" }] },
            technology: [{ name: "Nginx", category: "Web Servers" }],
        },
        relationshipReviews: {
            "mitre:sample": {
                status: "Accepted",
                auditTrail: [{ action: "Accepted", note: "Outdated nginx banner observed on public endpoint", reviewedBy: String(userA._id), reviewedAt: "2026-12-01T10:20:00.000Z" }],
            },
        },
    };
    baseA.osintCorrelation = runInvestigationCorrelation(baseA);
    baseA.generatedFindings = generateCorrelatedFindingsReport(baseA);
    const invA = await Investigation.create(baseA);

    const invB = await Investigation.create({
        user: userB._id,
        target: "secret-b.example",
        domain: "secret-b.example",
        reconData: { domain: { domain: "secret-b.example", ipAddresses: ["198.51.100.77"] } },
    });

    try {
        // 1. Dimension mismatch & model incompatibility check
        assert.strictEqual(cosineSimilarityPercent([1, 0], [1, 0, 0]), null, "Mismatched dimensions must return null");
        assert.strictEqual(cosineSimilarityPercent([1, 0], [1, 0], "model-a", "model-b"), null, "Incompatible models must return null");
        assert.strictEqual(cosineSimilarityPercent([1, 0], [1, 0], "nomic-embed-text", "nomic-embed-text"), 100);

        // 2. Initial Indexing with mock embeddings
        const idx1 = await indexInvestigationRecords(invA, { embedFn: deterministicMockEmbedder("nomic-embed-text", 4) });
        assert.ok(idx1.upsertedCount > 5, "Should index normalized, MITRE, correlation, and relationship records");
        assert.strictEqual(idx1.embeddingsAvailable, true);
        assert.strictEqual(idx1.embeddingDimensions, 4);

        // Verify Investigation document itself remains lean (no vectors stored on Investigation)
        const rawInvDoc = await Investigation.findById(invA._id).lean();
        assert.strictEqual(rawInvDoc.semanticSearchIndex, undefined, "Vectors must not bloat Investigation document");

        // 3. Unique compound index enforcement
        const sampleRec = await InvestigationSemanticRecord.findOne({ investigationId: invA._id }).lean();
        await assert.rejects(
            () =>
                InvestigationSemanticRecord.create({
                    ...sampleRec,
                    _id: new mongoose.Types.ObjectId(),
                }),
            (err) => err.code === 11000,
            "Unique compound index (investigationId + recordId) must reject duplicates"
        );

        // 4. Incremental Indexing (unchanged records skipped)
        const idx2 = await indexInvestigationRecords(invA, { embedFn: deterministicMockEmbedder("nomic-embed-text", 4) });
        assert.strictEqual(idx2.upsertedCount, 0, "Unchanged records must not be re-embedded");
        assert.strictEqual(idx2.skippedUnchangedCount, idx1.totalSourceRecords);

        // 5. Update & Deletion synchronization
        invA.reconData.technology.push({ name: "React", category: "Frontend" });
        await indexInvestigationRecords(invA, { embedFn: deterministicMockEmbedder("nomic-embed-text", 4) });
        // Simulate stale record deletion
        await InvestigationSemanticRecord.create({
            investigationId: invA._id,
            userId: userA._id,
            recordId: "stale_deleted_rec",
            recordType: "finding",
            title: "Stale Deleted Finding",
            searchableContent: "Should be removed on sync",
            contentHash: "stale",
        });
        const idxSync = await indexInvestigationRecords(invA, { embedFn: deterministicMockEmbedder("nomic-embed-text", 4) });
        assert.strictEqual(idxSync.deletedStaleCount, 1, "Stale deleted records must be cleaned up");

        // 6. Model version change & Re-indexing
        const idxReindex = await indexInvestigationRecords(invA, {
            model: "all-minilm",
            embedFn: deterministicMockEmbedder("all-minilm", 6),
        });
        assert.strictEqual(idxReindex.upsertedCount, idxReindex.totalSourceRecords, "Model change must re-embed all records");
        assert.strictEqual(idxReindex.embeddingDimensions, 6);

        // 7. Hybrid Semantic Search, Exact Identifier, Entity, Evidence, MITRE, Relationship
        const hybridRes = await searchInvestigationSemantics(invA, {
            query: "Find exposed nginx software and missing security headers",
            embedFn: deterministicMockEmbedder("all-minilm", 6),
            askFn: async () => ({ success: false, message: "offline" }),
        });
        assert.ok(hybridRes.results.length > 0, "Hybrid search should return relevant results");
        assert.strictEqual(hybridRes.embeddingsAvailable, true);
        assert.ok(hybridRes.results[0].matchExplanation, "Must include match explanation");
        assert.ok("evidenceConfidence" in hybridRes.results[0].scores, "Must separate evidenceConfidence from finalScore");

        const exactIp = await searchInvestigationSemantics(invA, {
            query: "93.184.216.34",
            searchType: "exact",
            askFn: async () => ({ success: false }),
        });
        assert.ok(exactIp.results.length > 0, "Exact IP search must match");
        assert.ok(exactIp.results.every((r) => !r.searchableContent?.includes("198.51.100.77")), "Must never leak invB data");

        const mitreRes = await searchInvestigationSemantics(invA, {
            query: "T1590.002",
            searchType: "relationship",
            embedFn: deterministicMockEmbedder("all-minilm", 6),
            askFn: async () => ({ success: false }),
        });
        assert.ok(mitreRes.results.some((r) => r.recordType === "mitre_mapping"), "Must match MITRE ATT&CK mappings");

        // 8. Ollama Offline during indexing & search
        const offlineBatch = await embedTextsBatch(["a", "b"], {
            embedFn: async () => ({ success: false, message: "ECONNREFUSED" }),
        });
        assert.ok(offlineBatch.every((r) => r.available === false && r.embedding === null));

        const offlineSearch = await searchInvestigationSemantics(invA, {
            query: "93.184.216.34",
            embedFn: async () => ({ success: false, message: "ECONNREFUSED" }),
            askFn: async () => ({ success: false, message: "ECONNREFUSED" }),
        });
        assert.strictEqual(offlineSearch.retrievalMode, "deterministic_keyword_fallback");
        assert.ok(offlineSearch.results.length > 0, "Deterministic fallback search must still return matches");

        // 9. Empty investigation & Invalid query handling
        await assert.rejects(() => searchInvestigationSemantics(invA, { query: "   " }), (err) => err.statusCode === 400);
        const emptyInv = await Investigation.create({ user: userA._id, target: "empty-sem.example", reconData: {} });
        try {
            const emptyRes = await searchInvestigationSemantics(emptyInv, {
                query: "nonexistentxyz123",
                embedFn: async () => ({ success: false }),
                askFn: async () => ({ success: false }),
            });
            assert.strictEqual(emptyRes.results.length, 0);
        } finally {
            await InvestigationSemanticRecord.deleteMany({ investigationId: emptyInv._id });
            await Investigation.deleteOne({ _id: emptyInv._id });
        }

        // 10. Cross-user isolation & cross-investigation isolation via controller
        await indexInvestigationRecords(invB, { embedFn: deterministicMockEmbedder("all-minilm", 6) });
        const invASearchForB = await searchInvestigationSemantics(invA, {
            query: "198.51.100.77",
            embedFn: deterministicMockEmbedder("all-minilm", 6),
            askFn: async () => ({ success: false }),
        });
        assert.strictEqual(invASearchForB.results.length, 0, "invA search must never return invB records");

        const mockRes = () => {
            const r = { statusCode: 200, body: null };
            r.status = (c) => { r.statusCode = c; return r; };
            r.json = (b) => { r.body = b; return r; };
            return r;
        };
        const resCross = mockRes();
        await semanticSearchEndpoint(
            { params: { id: String(invA._id) }, body: { query: "nginx" }, user: { _id: userB._id } },
            resCross
        );
        assert.strictEqual(resCross.statusCode, 403, "Cross-user semantic search must return 403");

        // 11. Status endpoint check
        const status = await getSemanticIndexStatus(invA._id);
        assert.ok(status.totalIndexedRecords > 0);

        // 12. Large investigation simulation (220 records) without bloating Investigation doc
        const largeEntities = Array.from({ length: 220 }, (_, i) => ({
            id: `ent_lg_${i}`,
            type: "Subdomain",
            value: `sub${i}.large-sem.example`,
            category: "DNS",
            sources: ["DNS"],
        }));
        const largeInv = await Investigation.create({
            user: userA._id,
            target: "large-sem.example",
            reconData: { domain: { domain: "large-sem.example" } },
            osintCorrelation: { entities: largeEntities, relationships: [] },
        });
        try {
            const lgIdx = await indexInvestigationRecords(largeInv, {
                embedFn: deterministicMockEmbedder("nomic-embed-text", 4),
            });
            assert.ok(lgIdx.totalSourceRecords >= 220);
        } finally {
            await InvestigationSemanticRecord.deleteMany({ investigationId: largeInv._id });
            await Investigation.deleteOne({ _id: largeInv._id });
        }

        console.log("ALL PHASE 4 SEMANTIC SEARCH TESTS PASSED!");
    } finally {
        await InvestigationSemanticRecord.deleteMany({ investigationId: { $in: [invA._id, invB._id] } });
        await Investigation.deleteMany({ _id: { $in: [invA._id, invB._id] } });
        await User.deleteMany({ _id: { $in: [userA._id, userB._id] } });
        await mongoose.disconnect();
    }
}

runTests().catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
});
