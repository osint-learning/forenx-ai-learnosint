const { executeStructuredAiTask, sanitizeUntrustedOsintText } = require("../../ai/aiFoundationService");
const { getTechniqueById, listTechniques } = require("./mitreKnowledgeBaseService");

/**
 * Use the centralized Phase 1 AI integration layer to suggest additional or
 * refined MITRE ATT&CK mappings from normalized findings, strictly validating
 * all technique IDs and finding/evidence references against actual records.
 */
async function suggestAiMitreMappings(normalizedRecords = [], deterministicCandidates = [], options = {}) {
    const findingRecords = (Array.isArray(normalizedRecords) ? normalizedRecords : [])
        .filter((r) => r.recordType === "finding")
        .slice(0, 12);

    if (findingRecords.length === 0) {
        return {
            suggestions: [],
            rejectedSuggestionsCount: 0,
            aiExecution: {
                provider: "deterministic",
                model: "none",
                status: "skipped",
                fallbackUsed: true,
                reason: "No findings available for AI ATT&CK mapping",
            },
        };
    }

    const relevantTactics = new Set(["TA0043", "TA0042", "TA0001", "TA0007", "TA0006"]);
    const detIds = new Set((Array.isArray(deterministicCandidates) ? deterministicCandidates : []).map((c) => c.techniqueId));
    const allActive = listTechniques({ includeRevoked: false, includeDeprecated: false });
    const prioritized = allActive.filter(
        (t) => detIds.has(t.techniqueId) || (t.tactics || []).some((tac) => relevantTactics.has(tac.tacticId))
    );
    const kbTechniques = (prioritized.length > 0 ? prioritized : allActive).slice(0, 30);
    const compactFindings = findingRecords.map((f) => ({
        recordId: f.recordId,
        title: sanitizeUntrustedOsintText(f.title, 120),
        summary: sanitizeUntrustedOsintText(f.summary || "", 160),
        evidenceIds: (f.provenance?.evidenceIds || []).slice(0, 5),
    }));
    const validFindingIds = new Set(compactFindings.map((f) => f.recordId));
    const allValidEvidenceIds = new Set(
        (normalizedRecords || [])
            .filter((r) => r.recordType === "evidence")
            .map((r) => r.payload?.evidenceId || r.recordId)
    );
    for (const f of findingRecords) {
        for (const eid of f.provenance?.evidenceIds || []) allValidEvidenceIds.add(eid);
    }

    const compactKb = kbTechniques.map((t) => ({
        techniqueId: t.techniqueId,
        name: t.name,
        tactic: t.tactics[0]?.name || "",
        tacticId: t.tactics[0]?.tacticId || "",
    }));

    const validateSchema = (parsed) => {
        if (!Array.isArray(parsed.mappings)) return "mappings must be an array";
        for (const m of parsed.mappings) {
            if (!m || typeof m !== "object") return "mapping entry must be an object";
            if (typeof m.techniqueId !== "string" || !m.techniqueId.trim()) return "techniqueId required";
            if (!Array.isArray(m.supportingFindingIds) || m.supportingFindingIds.length === 0) {
                return "supportingFindingIds must be a non-empty array";
            }
            if (typeof m.rationale !== "string" || !m.rationale.trim()) return "rationale required";
        }
        return true;
    };

    const res = await executeStructuredAiTask({
        taskName: "Phase3_MITRE_ATTCK_Mapping",
        promptVersion: "1.0.0",
        schemaVersion: "1.0.0",
        taskInstruction:
            "Map only findings with a defensible behavioural relationship to the provided MITRE ATT&CK Enterprise techniques. Never invent technique IDs or evidence IDs, never claim confirmed adversary activity from exposure alone, and note missing evidence.",
        untrustedContext: {
            findings: compactFindings,
            availableTechniques: compactKb,
        },
        schemaDescription:
            '{ "mappings": [{ "techniqueId": "T1595", "supportingFindingIds": ["recordId"], "supportingEvidenceIds": ["evId"], "rationale": "string", "observedBehaviour": "string", "inferredBehaviour": "string", "missingEvidence": ["string"], "aiConfidence": 0-100 }] }',
        validateSchema,
        fallbackFn: () => ({ mappings: [] }),
        timeoutMs: options.timeoutMs || 12000,
        maxRetries: options.maxRetries ?? 0,
        numPredict: 360,
        cacheNamespace: options.skipCache ? null : "p3_mitre_map",
        cacheKeyPayload: options.skipCache ? null : compactFindings.map((f) => `${f.recordId}:${f.title}`),
        askFn: options.askFn,
    });

    const validSuggestions = [];
    let rejectedSuggestionsCount = 0;

    for (const m of res.data?.mappings || []) {
        const tech = getTechniqueById(m.techniqueId);
        if (!tech) {
            rejectedSuggestionsCount++;
            continue;
        }
        const validRefs = (m.supportingFindingIds || []).filter((id) => validFindingIds.has(id));
        if (validRefs.length === 0) {
            rejectedSuggestionsCount++;
            continue;
        }
        const validEvRefs = (Array.isArray(m.supportingEvidenceIds) ? m.supportingEvidenceIds : [])
            .filter((eid) => allValidEvidenceIds.has(eid));

        validSuggestions.push({
            techniqueId: tech.techniqueId,
            techniqueName: tech.name,
            parentTechniqueId: tech.parentTechniqueId || null,
            tacticId: tech.tactics[0]?.tacticId || "TA0043",
            tacticName: tech.tactics[0]?.name || "Reconnaissance",
            supportingFindingIds: validRefs,
            supportingEvidenceIds: validEvRefs,
            rationale: sanitizeUntrustedOsintText(m.rationale, 300),
            observedBehaviour: sanitizeUntrustedOsintText(m.observedBehaviour || "", 240),
            inferredBehaviour: sanitizeUntrustedOsintText(m.inferredBehaviour || "", 240),
            missingEvidence: Array.isArray(m.missingEvidence)
                ? m.missingEvidence.slice(0, 5).map((x) => sanitizeUntrustedOsintText(x, 160))
                : [],
            aiSuggestionConfidence:
                typeof m.aiConfidence === "number" && Number.isFinite(m.aiConfidence)
                    ? Math.max(0, Math.min(100, Math.round(m.aiConfidence)))
                    : null,
            sourceType: res.aiGenerated ? "ai_assisted" : "deterministic",
            adversaryActivityConfirmed: false,
        });
    }

    return {
        suggestions: validSuggestions,
        rejectedSuggestionsCount,
        aiExecution: res.execution,
    };
}

module.exports = {
    suggestAiMitreMappings,
};
