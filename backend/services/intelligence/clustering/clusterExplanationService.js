const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");

function classifyClusterStatement(classification, statement, sourceRef = null) {
    return {
        classification, // "OBSERVED_FACT" | "DETERMINISTIC_INFERENCE" | "SEMANTIC_SUGGESTION" | "AI_HYPOTHESIS"
        statement: String(statement || "").trim(),
        sourceRef,
    };
}

function buildDeterministicClusterExplanation(cluster = {}, confidence = {}, context = {}) {
    const members = Array.isArray(cluster.members) ? cluster.members : [];
    const rels = Array.isArray(cluster.relationships) ? cluster.relationships : [];
    const excludedHubRels = Array.isArray(cluster.excludedHubRelationships) ? cluster.excludedHubRelationships : [];
    const weakRels = Array.isArray(cluster.weakRelationships) ? cluster.weakRelationships : [];
    const weakEntities = Array.isArray(cluster.weaklyConnectedEntities) ? cluster.weaklyConnectedEntities : [];

    const entityTypes = Array.from(new Set(members.map((m) => m.type))).sort();
    const sourceTools = Array.from(new Set(members.flatMap((m) => m.sources || []).filter(Boolean))).sort();
    const evidenceRefs = Array.from(new Set(members.flatMap((m) => m.evidences || []).filter(Boolean))).slice(0, 20);
    const contradictoryEvidence = rels
        .filter((r) => r.hasContradiction)
        .map((r) => ({ relationshipId: r.id, source: r.sourceLabel, target: r.targetLabel, reason: "Cross-tool contradiction detected on linked attribute." }));

    const observedFacts = rels
        .filter((r) => r.classification === "OBSERVED_RELATIONSHIP")
        .map((r) => classifyClusterStatement("OBSERVED_FACT", `${r.sourceLabel} --[${r.type}]--> ${r.targetLabel}`, r.id));

    const deterministicInferences = rels
        .filter((r) => r.classification === "DETERMINISTIC_INFERENCE")
        .map((r) => classifyClusterStatement("DETERMINISTIC_INFERENCE", `${r.sourceLabel} --[${r.type}]--> ${r.targetLabel} (inferred from shared indicator)`, r.id));

    const semanticSuggestions = weakRels
        .filter((r) => r.classification === "SEMANTIC_SUGGESTION")
        .map((r) => classifyClusterStatement("SEMANTIC_SUGGESTION", `Semantic similarity hint between ${r.sourceLabel} and ${r.targetLabel} (not merged).`, r.id));

    const missingInformation = [];
    if (sourceTools.length < 2) missingInformation.push("Independent confirmation from a second OSINT tool or data source.");
    if (members.some((m) => !m.firstObservedAt)) missingInformation.push("Observation timestamps are missing on one or more entities.");
    if (contradictoryEvidence.length > 0) missingInformation.push("Tie-breaker verification to resolve contradictory observations.");

    const limitations = [
        "Shared IP, hosting, certificate, or technology indicators do not establish common ownership, threat-actor attribution, or malicious intent.",
        "Cluster membership is derived deterministically from persisted investigation records; no external network scans were performed.",
    ];
    if (excludedHubRels.length > 0) {
        limitations.push(`${excludedHubRels.length} primary-target hub relationship(s) were excluded from transitive merging to prevent unrelated infrastructure collapse.`);
    }

    const recommendedNextSteps = [
        ...missingInformation,
        "Review supporting evidence provenance and record an analyst cluster decision.",
    ];

    return {
        clusterId: cluster.clusterId,
        neutralLabel: cluster.neutralLabel,
        associationClassification: observedFacts.length > 0 ? "Observed Infrastructure Relationship" : "Evidence-Backed Technical Association",
        entityCount: members.length,
        entityTypes,
        relationshipCount: rels.length,
        supportingRelationships: rels,
        excludedHubRelationships: excludedHubRels,
        evidenceReferences: evidenceRefs,
        sourceTools,
        relationshipConfidence: confidence.breakdown?.relationshipConfidence ?? null,
        clusterConfidence: confidence.score,
        contradictoryEvidence,
        weaklyConnectedEntities: weakEntities,
        observedFacts,
        deterministicInferences,
        semanticSuggestions,
        aiHypotheses: [],
        missingInformation,
        limitations,
        recommendedNextSteps: Array.from(new Set(recommendedNextSteps)),
        aiAssisted: false,
    };
}

/**
 * Generate cluster explanation with optional bounded qwen3:4b enrichment
 * and deterministic offline fallback.
 */
async function buildClusterExplanation(cluster = {}, confidence = {}, options = {}) {
    const base = buildDeterministicClusterExplanation(cluster, confidence, options);
    if (options.useAi !== true) {
        return {
            explanation: base,
            aiExecution: { provider: "deterministic", model: "none", status: "deterministic", fallbackUsed: true },
        };
    }

    const compactContext = {
        neutralLabel: base.neutralLabel,
        entityTypes: base.entityTypes,
        entities: (cluster.members || []).slice(0, 8).map((m) => sanitizeUntrustedOsintText(`${m.type}:${m.value}`, 80)),
        relationshipCount: base.relationshipCount,
        clusterConfidence: base.clusterConfidence,
        contradictions: base.contradictoryEvidence.length,
    };

    const res = await executeStructuredAiTask({
        taskName: "Phase6_Entity_Cluster_Explanation",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Provide a neutral, non-attributive cybersecurity summary of why these entities are grouped, possible benign interpretations, and next investigative checks. Never invent evidence or claim threat-actor attribution.",
        untrustedContext: compactContext,
        schemaDescription: '{ "summary": "string", "alternativeInterpretations": ["string"], "nextChecks": ["string"] }',
        validateSchema: (d) => typeof d.summary === "string" && d.summary.trim().length > 0 && Array.isArray(d.alternativeInterpretations),
        fallbackFn: () => ({ summary: "", alternativeInterpretations: [], nextChecks: [] }),
        timeoutMs: options.timeoutMs || 12000,
        maxRetries: 0,
        numPredict: 240,
        cacheNamespace: options.skipCache ? null : "p6_entity_cluster_exp",
        cacheKeyPayload: options.skipCache ? null : `${cluster.clusterId}:${cluster.membershipHash}`,
        askFn: options.askFn,
    });

    const aiHypotheses = res.aiGenerated && Array.isArray(res.data?.alternativeInterpretations)
        ? res.data.alternativeInterpretations
              .slice(0, 3)
              .map((h) => classifyClusterStatement("AI_HYPOTHESIS", sanitizeUntrustedOsintText(h, 220), `ollama:${res.execution?.model || "qwen3:4b"}`))
        : [];

    const aiChecks = res.aiGenerated && Array.isArray(res.data?.nextChecks)
        ? res.data.nextChecks.slice(0, 3).map((c) => sanitizeUntrustedOsintText(c, 160)).filter(Boolean)
        : [];

    return {
        explanation: {
            ...base,
            aiSummary: res.aiGenerated ? sanitizeUntrustedOsintText(res.data.summary, 320) : null,
            aiHypotheses,
            recommendedNextSteps: Array.from(new Set([...base.recommendedNextSteps, ...aiChecks])),
            aiAssisted: Boolean(res.aiGenerated),
        },
        aiExecution: res.execution,
    };
}

module.exports = {
    classifyClusterStatement,
    buildDeterministicClusterExplanation,
    buildClusterExplanation,
};
