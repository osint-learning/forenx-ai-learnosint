const { extractEntitiesFromInvestigation } = require("./entityExtractor");
const { createRelationshipBuilder } = require("./relationshipBuilder");
const { CORRELATION_RULES } = require("./correlationRules");
const { generateCorrelatedFindings } = require("./correlationEvidence");
const { validateCorrelationGraph } = require("./correlationValidator");

/**
 * Run investigation-level OSINT correlation strictly on stored investigation
 * and supplied manual evidence (no outbound network probing).
 */
function runInvestigationCorrelation(investigation = {}, options = {}) {
    const manualEvidence = Array.isArray(options.manualEvidence) ? options.manualEvidence : [];
    const entities = extractEntitiesFromInvestigation(investigation, manualEvidence);
    const builder = createRelationshipBuilder(entities);

    for (const rule of CORRELATION_RULES) {
        try {
            rule.run({ entities, investigation, builder });
        } catch (err) {
            console.error(`[OSINT Correlation] Rule ${rule.id} failed:`, err.message);
        }
    }

    const relationships = builder.getRelationships();
    const correlatedFindings = generateCorrelatedFindings({ entities, relationships });
    const validated = validateCorrelationGraph({
        entities,
        relationships,
        correlatedFindings,
    });

    const entityCategories = {};
    for (const ent of validated.entities) {
        entityCategories[ent.category] = (entityCategories[ent.category] || 0) + 1;
    }

    const relationshipTypes = {};
    for (const rel of validated.relationships) {
        relationshipTypes[rel.type] = (relationshipTypes[rel.type] || 0) + 1;
    }

    return {
        ...validated,
        summary: {
            ...validated.summary,
            entityCategories,
            relationshipTypes,
        },
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    runInvestigationCorrelation,
};
