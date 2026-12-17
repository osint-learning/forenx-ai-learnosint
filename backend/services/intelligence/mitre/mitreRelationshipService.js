const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { buildProvenance } = require("../provenanceService");
const { getTechniqueById } = require("./mitreKnowledgeBaseService");

/**
 * Build structured ATT&CK relationships (Tactic->Technique, Technique->Sub-technique,
 * Finding->Technique, Evidence->Technique, Technique->Related Technique, Technique->Investigation).
 */
function buildMitreRelationships(mappings = [], investigationId = null) {
    const relationships = [];
    const seen = new Set();

    const addRel = ({ type, sourceId, sourceKind, sourceLabel, targetId, targetKind, targetLabel, confidence = null, validationStatus = "Inferred", sourceModule = "MITRE ATT&CK Mapping" }) => {
        const key = `${sourceId}:${type}:${targetId}`;
        if (seen.has(key)) return;
        seen.add(key);
        const relId = stableId("mrel", key);
        relationships.push({
            id: relId,
            type,
            source: { id: sourceId, kind: sourceKind, label: sourceLabel },
            target: { id: targetId, kind: targetKind, label: targetLabel },
            confidence,
            validationStatus,
            directed: true,
            provenance: buildProvenance({
                sourceModule,
                originalRecordId: relId,
                investigationId,
            }),
        });
    };

    for (const m of Array.isArray(mappings) ? mappings : []) {
        const tech = getTechniqueById(m.techniqueId);
        if (!tech) continue;

        // Tactic -> Technique
        for (const tac of tech.tactics || []) {
            addRel({
                type: "includes_technique",
                sourceId: tac.tacticId,
                sourceKind: "Tactic",
                sourceLabel: `${tac.tacticId} (${tac.name})`,
                targetId: tech.techniqueId,
                targetKind: "Technique",
                targetLabel: `${tech.techniqueId} (${tech.name})`,
                confidence: 100,
                validationStatus: "Official STIX",
                sourceModule: "MITRE ATT&CK STIX KB",
            });
        }

        // Technique -> Sub-technique
        if (tech.parentTechniqueId) {
            const parent = getTechniqueById(tech.parentTechniqueId);
            addRel({
                type: "has_subtechnique",
                sourceId: tech.parentTechniqueId,
                sourceKind: "Technique",
                sourceLabel: parent ? `${parent.techniqueId} (${parent.name})` : tech.parentTechniqueId,
                targetId: tech.techniqueId,
                targetKind: "Sub-technique",
                targetLabel: `${tech.techniqueId} (${tech.name})`,
                confidence: 100,
                validationStatus: "Official STIX",
                sourceModule: "MITRE ATT&CK STIX KB",
            });
        }

        // Technique -> Related Technique
        for (const relTech of tech.relatedTechniques || []) {
            addRel({
                type: relTech.relationshipType || "related_technique",
                sourceId: tech.techniqueId,
                sourceKind: "Technique",
                sourceLabel: `${tech.techniqueId} (${tech.name})`,
                targetId: relTech.targetTechniqueId,
                targetKind: "Technique",
                targetLabel: relTech.targetTechniqueId,
                confidence: 100,
                validationStatus: "Official STIX",
                sourceModule: "MITRE ATT&CK STIX KB",
            });
        }

        // Finding -> Technique
        for (const f of m.supportingFindings || []) {
            addRel({
                type: "maps_to_technique",
                sourceId: f.recordId || f.findingId,
                sourceKind: "Finding",
                sourceLabel: f.title,
                targetId: tech.techniqueId,
                targetKind: "Technique",
                targetLabel: `${tech.techniqueId} (${tech.name})`,
                confidence: m.confidence?.mappingConfidenceScore ?? null,
                validationStatus: m.validationStatus,
            });
        }

        // Evidence -> Technique
        for (const evId of m.supportingEvidenceIds || []) {
            addRel({
                type: "supports_technique_mapping",
                sourceId: evId,
                sourceKind: "Evidence",
                sourceLabel: evId,
                targetId: tech.techniqueId,
                targetKind: "Technique",
                targetLabel: `${tech.techniqueId} (${tech.name})`,
                confidence: m.confidence?.evidenceSupportScore ?? null,
                validationStatus: m.validationStatus,
            });
        }

        // Technique -> Investigation
        if (investigationId) {
            addRel({
                type: "mapped_in_investigation",
                sourceId: tech.techniqueId,
                sourceKind: "Technique",
                sourceLabel: `${tech.techniqueId} (${tech.name})`,
                targetId: String(investigationId),
                targetKind: "Investigation",
                targetLabel: `Investigation ${String(investigationId).slice(-6)}`,
                confidence: m.confidence?.mappingConfidenceScore ?? null,
                validationStatus: m.validationStatus,
            });
        }
    }

    return relationships;
}

module.exports = {
    buildMitreRelationships,
};
