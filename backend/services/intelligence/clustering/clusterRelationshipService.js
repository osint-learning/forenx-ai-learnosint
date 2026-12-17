const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { buildInvestigationGraph } = require("../../investigation/investigationGraphService");
const { buildProvenance, parseIsoOrNull } = require("../provenanceService");
const { analyzeCrossToolRecords } = require("../correlation/crossToolAnalyzer");
const { detectContradictions } = require("../correlation/contradictionDetector");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");

const RELATIONSHIP_CLASSIFICATIONS = {
    OBSERVED: "OBSERVED_RELATIONSHIP",
    INFERRED: "DETERMINISTIC_INFERENCE",
    SEMANTIC: "SEMANTIC_SUGGESTION",
};

const MAX_SEMANTIC_WEIGHT = 0.35;

/**
 * Compute transparent deterministic relationship weight in [0, 1].
 * Semantic suggestions are strictly capped at <= 0.35 so they can never merge clusters alone.
 */
function computeRelationshipWeight({
    classification,
    confidence = 75,
    independentSourcesCount = 1,
    hasContradiction = false,
    semanticSimilarity = 0,
}) {
    if (classification === RELATIONSHIP_CLASSIFICATIONS.SEMANTIC) {
        const scaled = Math.min(MAX_SEMANTIC_WEIGHT, Math.max(0.1, (Number(semanticSimilarity) || 0) * MAX_SEMANTIC_WEIGHT));
        return Number(scaled.toFixed(3));
    }

    const base = classification === RELATIONSHIP_CLASSIFICATIONS.OBSERVED ? 0.65 : 0.48;
    const confFactor = (Math.min(100, Math.max(0, Number(confidence) || 60)) / 100) * 0.25;
    const indepBonus = Math.min(0.15, Math.max(0, independentSourcesCount - 1) * 0.08);
    const conflictPenalty = hasContradiction ? 0.28 : 0;

    const raw = base + confFactor + indepBonus - conflictPenalty;
    return Number(Math.max(0.1, Math.min(1.0, raw)).toFixed(3));
}

/**
 * Discover evidence-backed relationships across collected entities, reusing
 * Phase 4 graph edges, Phase 2 cross-tool indicators, and contradiction detection.
 */
function discoverClusterRelationships(investigation = {}, entities = [], options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : { ...investigation };
    const invId = inv._id ? String(inv._id) : null;
    const entityById = new Map(entities.map((e) => [e.id, e]));
    const byTypeAndVal = new Map(entities.map((e) => [`${e.type}:${String(e.value).toLowerCase()}`, e]));

    const normalized = options.normalized || normalizeInvestigationIntelligence(inv);
    const contradictions = options.contradictions || detectContradictions(normalized.records || []);
    const crossTool = options.crossTool || analyzeCrossToolRecords(inv, { normalized });
    const graph = options.graph || buildInvestigationGraph(inv, {});

    const contradictionTerms = new Set(
        contradictions.flatMap((c) => [c.attribute, c.observationA, c.observationB]).filter(Boolean).map((s) => String(s).toLowerCase())
    );

    const relMap = new Map();

    const addRel = ({
        sourceId,
        targetId,
        type,
        directed = true,
        originatingTool = "Correlation Engine",
        evidenceRefs = [],
        observedAt = null,
        confidence = 78,
        classification = RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
        semanticSimilarity = 0,
        explanation = "",
    }) => {
        if (!sourceId || !targetId || !type || sourceId === targetId) return;
        if (!entityById.has(sourceId) || !entityById.has(targetId)) return;

        // Canonical key for undirected relationships prevents duplicate A->B and B->A
        const pair = directed ? [sourceId, targetId] : [sourceId, targetId].sort();
        const dedupKey = `${pair[0]}:${type}:${pair[1]}`;

        const srcEnt = entityById.get(sourceId);
        const tgtEnt = entityById.get(targetId);
        const hasContradiction =
            contradictionTerms.has(String(srcEnt.value).toLowerCase()) ||
            contradictionTerms.has(String(tgtEnt.value).toLowerCase());

        if (relMap.has(dedupKey)) {
            const cur = relMap.get(dedupKey);
            for (const r of evidenceRefs) {
                if (r && !cur.evidenceReferences.includes(r)) cur.evidenceReferences.push(r);
            }
            if (originatingTool && !cur.originatingTools.includes(originatingTool)) {
                cur.originatingTools.push(originatingTool);
            }
            cur.weight = computeRelationshipWeight({
                classification: cur.classification,
                confidence: cur.confidence,
                independentSourcesCount: cur.originatingTools.length,
                hasContradiction: cur.hasContradiction,
                semanticSimilarity,
            });
            return;
        }

        const relId = stableId("crel", dedupKey);
        const tsIso = parseIsoOrNull(observedAt) || srcEnt.firstObservedAt || tgtEnt.firstObservedAt || null;
        const cleanRefs = Array.from(new Set((evidenceRefs || []).filter(Boolean).map(String)));
        const weight = computeRelationshipWeight({
            classification,
            confidence,
            independentSourcesCount: 1,
            hasContradiction,
            semanticSimilarity,
        });

        relMap.set(dedupKey, {
            id: relId,
            sourceId: pair[0],
            targetId: pair[1],
            sourceLabel: entityById.get(pair[0]).label,
            targetLabel: entityById.get(pair[1]).label,
            type,
            directed: Boolean(directed),
            originatingTool,
            originatingTools: [originatingTool],
            evidenceReferences: cleanRefs,
            observedAt: tsIso,
            confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 75,
            classification,
            hasContradiction,
            weight,
            explanation: explanation || `${type} (${classification})`,
            provenance: buildProvenance({
                sourceModule: originatingTool,
                originalRecordId: relId,
                investigationId: invId,
                observedAt: tsIso,
                evidenceIds: cleanRefs,
            }),
        });
    };

    // 1. Reuse existing Investigation Graph edges (Entity<->Entity, Entity<->Finding)
    for (const edge of graph.edges || []) {
        if (!entityById.has(edge.source) || !entityById.has(edge.target)) continue;
        addRel({
            sourceId: edge.source,
            targetId: edge.target,
            type: edge.type || "related_to",
            directed: edge.directed !== false,
            originatingTool: (Array.isArray(edge.evidenceSources) && edge.evidenceSources[0]) || edge.sourceModule || "Investigation Graph",
            evidenceRefs: edge.evidences || [],
            observedAt: edge.firstObservedAt || null,
            confidence: edge.confidence ?? 78,
            classification: edge.directObservation === false ? RELATIONSHIP_CLASSIFICATIONS.INFERRED : RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
            explanation: edge.explanation || "",
        });
    }

    // 2. Deterministic structural relationships from recon & entity attributes
    const primaryTarget = entities.find((e) => e.isPrimaryTarget);
    const domainEntities = entities.filter((e) => e.type === "Domain" || e.type === "Subdomain");
    const ipEntities = entities.filter((e) => e.type === "IPv4" || e.type === "IPv6");
    const certEntities = entities.filter((e) => e.type === "Certificate");
    const techAndSvc = entities.filter((e) => e.type === "Technology" || e.type === "WebServer" || e.type === "Service" || e.type === "Port");

    // Subdomain -> Root Domain
    for (const sub of entities.filter((e) => e.type === "Subdomain" && e.attributes?.rootDomain)) {
        const rootEnt = byTypeAndVal.get(`Domain:${String(sub.attributes.rootDomain).toLowerCase()}`);
        if (rootEnt) {
            addRel({
                sourceId: sub.id,
                targetId: rootEnt.id,
                type: "subdomain_of",
                directed: true,
                originatingTool: sub.sources[0] || "Domain & DNS",
                evidenceRefs: sub.evidences,
                observedAt: sub.firstObservedAt,
                confidence: 95,
                classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
            });
        }
    }

    // Certificate -> SAN domains & primary domain
    for (const cert of certEntities) {
        const sans = Array.isArray(cert.attributes?.sans) ? cert.attributes.sans : [];
        for (const san of sans) {
            const normSan = String(san).replace(/^\*\./, "").toLowerCase();
            const dom = byTypeAndVal.get(`Domain:${normSan}`) || byTypeAndVal.get(`Subdomain:${normSan}`);
            if (dom) {
                addRel({
                    sourceId: cert.id,
                    targetId: dom.id,
                    type: "certificate_associated_with",
                    directed: true,
                    originatingTool: "SSL Certificate",
                    evidenceRefs: cert.evidences,
                    observedAt: cert.firstObservedAt,
                    confidence: 92,
                    classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
                });
            }
        }
        if (primaryTarget && sans.length === 0) {
            addRel({
                sourceId: cert.id,
                targetId: primaryTarget.id,
                type: "certificate_associated_with",
                directed: true,
                originatingTool: "SSL Certificate",
                evidenceRefs: cert.evidences,
                observedAt: cert.firstObservedAt,
                confidence: 88,
                classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
            });
        }
    }

    // Hostname/CNAME -> IP when both share recon DNS observations
    if (primaryTarget && ipEntities.length > 0 && (investigation.reconData?.domain?.ipv4 || investigation.reconData?.domain?.ipAddresses)) {
        for (const ip of ipEntities) {
            addRel({
                sourceId: primaryTarget.id,
                targetId: ip.id,
                type: "resolves_to",
                directed: true,
                originatingTool: "Domain & DNS",
                evidenceRefs: ip.evidences,
                observedAt: ip.firstObservedAt,
                confidence: 94,
                classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
            });
        }
    }

    // Technology / Service / Port -> Primary host or matching finding host
    for (const ts of techAndSvc) {
        const hostTarget = primaryTarget || domainEntities[0] || ipEntities[0];
        if (!hostTarget) continue;
        const relType = ts.type === "Port" ? "port_exposed_on" : ts.type === "Service" ? "service_runs_on" : "technology_detected_on";
        addRel({
            sourceId: ts.id,
            targetId: hostTarget.id,
            type: relType,
            directed: true,
            originatingTool: ts.sources[0] || "Recon Engine",
            evidenceRefs: ts.evidences,
            observedAt: ts.firstObservedAt,
            confidence: 86,
            classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
        });
    }

    // 3. Finding -> Entity links (including newly extracted CVEs, FileHashes, Ports, MITRE)
    const findingEntities = entities.filter((e) => e.type === "Finding");
    const nonFindingEntities = entities.filter((e) => e.type !== "Finding");
    for (const fEnt of findingEntities) {
        const blob = `${fEnt.value} ${(fEnt.evidences || []).join(" ")}`.toLowerCase();
        for (const ent of nonFindingEntities) {
            const needle = String(ent.value || "").toLowerCase();
            if (needle.length >= 3 && blob.includes(needle)) {
                const relType = ent.type === "MitreTechnique" ? "mitre_associated_with_finding" : "finding_references_entity";
                addRel({
                    sourceId: fEnt.id,
                    targetId: ent.id,
                    type: relType,
                    directed: true,
                    originatingTool: fEnt.sources[0] || "Correlated Findings",
                    evidenceRefs: fEnt.evidences,
                    observedAt: fEnt.firstObservedAt,
                    confidence: fEnt.confidence ?? 80,
                    classification: RELATIONSHIP_CLASSIFICATIONS.OBSERVED,
                });
            }
        }
    }

    // 4. Cross-tool shared indicator inference (deterministic)
    for (const pair of crossTool.candidatePairs || []) {
        const ind = (pair.sharedIndicators || [])[0];
        if (!ind) continue;
        const val = ind.split(":").slice(1).join(":");
        const matchingEnt = entities.find((e) => String(e.value).toLowerCase() === val);
        if (matchingEnt && pair.recordA?.payload?.findingId && entityById.has(pair.recordA.payload.findingId)) {
            addRel({
                sourceId: pair.recordA.payload.findingId,
                targetId: matchingEnt.id,
                type: "shares_verified_indicator",
                directed: false,
                originatingTool: (pair.sourceTools || [])[0] || "Cross-Tool Analyzer",
                evidenceRefs: [ind],
                confidence: 74,
                classification: RELATIONSHIP_CLASSIFICATIONS.INFERRED,
            });
        }
    }

    // 5. Optional supplementary semantic similarity edges (capped <= 0.35)
    for (const sug of Array.isArray(options.semanticSuggestions) ? options.semanticSuggestions : []) {
        addRel({
            sourceId: sug.sourceId,
            targetId: sug.targetId,
            type: "semantic_similarity_hint",
            directed: false,
            originatingTool: "Semantic Search",
            evidenceRefs: sug.evidenceRefs || [],
            confidence: Math.round((Number(sug.similarity) || 0.7) * 50),
            classification: RELATIONSHIP_CLASSIFICATIONS.SEMANTIC,
            semanticSimilarity: sug.similarity,
            explanation: "Supplementary semantic similarity hint only; does not establish a verified relationship.",
        });
    }

    return Array.from(relMap.values()).sort((a, b) => a.id.localeCompare(b.id));
}

module.exports = {
    RELATIONSHIP_CLASSIFICATIONS,
    MAX_SEMANTIC_WEIGHT,
    computeRelationshipWeight,
    discoverClusterRelationships,
};
