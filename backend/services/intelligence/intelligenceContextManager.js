const mongoose = require("mongoose");
const Investigation = require("../../models/Investigation");
const { buildInvestigationTimeline } = require("../investigation/investigationTimelineService");
const { buildProvenance } = require("./provenanceService");

const CONTEXT_PROJECTION =
    "_id user target domain status progress investigationState experienceLevel mission objectives reconData osintCorrelation generatedFindings customRiskAssessment attackSurfaceMap relationshipReviews guidanceState evidence identifiedFindings deepFindings findings investigationTimeline createdAt updatedAt";

const USER_OVERVIEW_PROJECTION =
    "_id user target domain status progress investigationState experienceLevel createdAt updatedAt osintCorrelation.summary generatedFindings.summary customRiskAssessment.overallScore customRiskAssessment.riskCategory";

function classifyModuleState(value, arrayCheck = null) {
    if (value === null || value === undefined) return "Unavailable";
    if (Array.isArray(arrayCheck)) {
        return arrayCheck.length === 0 ? "Empty" : "Available";
    }
    if (typeof value === "object" && Object.keys(value).length === 0) return "Empty";
    return "Available";
}

function paginateSlice(list, offset = 0, limit = 50) {
    const arr = Array.isArray(list) ? list : [];
    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    return {
        items: arr.slice(safeOffset, safeOffset + safeLimit),
        total: arr.length,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: safeOffset + safeLimit < arr.length,
    };
}

/**
 * Assemble a bounded, read-only intelligence context from an already-loaded
 * investigation object without re-running recon or mutating records.
 */
function buildInvestigationContextFromDoc(inv = {}, options = {}) {
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 50));
    const offset = Math.max(0, Number(options.offset) || 0);
    const invId = inv._id ? String(inv._id) : null;
    const userId = inv.user ? String(inv.user) : null;
    const target = inv.target || inv.domain || null;

    const entitiesRaw = Array.isArray(inv.osintCorrelation?.entities) ? inv.osintCorrelation.entities : null;
    const relationshipsRaw = Array.isArray(inv.osintCorrelation?.relationships) ? inv.osintCorrelation.relationships : null;
    const findingsRaw = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings : null;
    const catalogEvRaw = Array.isArray(inv.generatedFindings?.evidenceCatalog) ? inv.generatedFindings.evidenceCatalog : [];
    const manualEvRaw = Array.isArray(inv.evidence) ? inv.evidence : [];
    const combinedEvidence = inv.generatedFindings || manualEvRaw.length > 0 ? [...catalogEvRaw, ...manualEvRaw] : null;
    const timelineResult = buildInvestigationTimeline(inv, {});
    const eventsRaw = Array.isArray(timelineResult?.events) ? timelineResult.events : [];

    const entitiesPage = paginateSlice(entitiesRaw || [], offset, limit);
    const findingsPage = paginateSlice(findingsRaw || [], offset, limit);
    const evidencePage = paginateSlice(combinedEvidence || [], offset, limit);
    const relationshipsPage = paginateSlice(relationshipsRaw || [], offset, limit);
    const eventsPage = paginateSlice(eventsRaw, offset, limit);

    return {
        scope: "investigation",
        investigationId: invId,
        userId,
        metadata: {
            target,
            domain: inv.domain || null,
            status: inv.status || null,
            progress: inv.progress ?? null,
            investigationState: inv.investigationState || null,
            experienceLevel: inv.experienceLevel || "beginner",
            mission: inv.mission || null,
            objectives: Array.isArray(inv.objectives) ? inv.objectives : [],
            createdAt: inv.createdAt ? new Date(inv.createdAt).toISOString() : null,
            updatedAt: inv.updatedAt ? new Date(inv.updatedAt).toISOString() : null,
        },
        moduleAvailability: {
            recon: classifyModuleState(inv.reconData),
            entities: classifyModuleState(inv.osintCorrelation, entitiesRaw || []),
            relationships: classifyModuleState(inv.osintCorrelation, relationshipsRaw || []),
            findings: classifyModuleState(inv.generatedFindings, findingsRaw || []),
            evidence: classifyModuleState(combinedEvidence, combinedEvidence || []),
            riskAssessment: classifyModuleState(inv.customRiskAssessment),
            attackSurface: classifyModuleState(inv.attackSurfaceMap),
            timeline: eventsRaw.length > 0 ? "Available" : "Empty",
            guidance: classifyModuleState(inv.guidanceState),
            multiToolCorrelation: findingsRaw && findingsRaw.length > 0 ? "Available" : "Empty",
            mitreMapping: findingsRaw && findingsRaw.length > 0 ? "Available" : "Empty",
            secondOpinion: findingsRaw && findingsRaw.length > 0 ? "Available" : "Empty",
            entityClustering: entitiesRaw && entitiesRaw.length > 0 ? "Available" : (inv.reconData ? "Available" : "Empty"),
            semanticSearch: "Available",
        },
        entities: entitiesPage,
        findings: findingsPage,
        evidence: evidencePage,
        relationships: relationshipsPage,
        events: eventsPage,
        riskAssessment: inv.customRiskAssessment
            ? {
                  overallScore: inv.customRiskAssessment.overallScore ?? inv.customRiskAssessment.investigationRisk?.score ?? null,
                  riskCategory: inv.customRiskAssessment.riskCategory || inv.customRiskAssessment.investigationRisk?.category || null,
                  assessmentsCount: Array.isArray(inv.customRiskAssessment.assessments) ? inv.customRiskAssessment.assessments.length : 0,
                  assessedAt: inv.customRiskAssessment.assessedAt || null,
              }
            : null,
        guidance: inv.guidanceState
            ? {
                  pathSummary: inv.guidanceState.summary || null,
                  stepsCount: Array.isArray(inv.guidanceState.steps) ? inv.guidanceState.steps.length : 0,
                  updatedAt: inv.guidanceState.updatedAt || null,
              }
            : null,
        provenance: buildProvenance({
            sourceModule: "Intelligence Context Manager",
            originalRecordId: invId,
            investigationId: invId,
            userId,
            collectedAt: inv.updatedAt || inv.createdAt || null,
            sourceTarget: target,
        }),
    };
}

/**
 * Retrieve bounded intelligence context for a single owned investigation.
 */
async function getInvestigationContext(investigationId, userId, options = {}) {
    if (!mongoose.Types.ObjectId.isValid(investigationId)) {
        const err = new Error("Invalid investigation ID");
        err.statusCode = 400;
        throw err;
    }
    if (!userId) {
        const err = new Error("Authentication required");
        err.statusCode = 401;
        throw err;
    }

    const doc = await Investigation.findById(investigationId)
        .select(CONTEXT_PROJECTION)
        .lean();

    if (!doc) {
        const err = new Error("Investigation not found");
        err.statusCode = 404;
        throw err;
    }
    if (String(doc.user) !== String(userId)) {
        const err = new Error("Not authorized to access this investigation");
        err.statusCode = 403;
        throw err;
    }

    return buildInvestigationContextFromDoc(doc, options);
}

/**
 * Retrieve bounded user-level intelligence overview across owned investigations.
 */
async function getUserIntelligenceOverview(userId, options = {}) {
    if (!userId) {
        const err = new Error("Authentication required");
        err.statusCode = 401;
        throw err;
    }
    const limit = Math.min(50, Math.max(1, Number(options.limit) || 20));
    const page = Math.max(1, Number(options.page) || 1);
    const skip = (page - 1) * limit;

    const [total, docs] = await Promise.all([
        Investigation.countDocuments({ user: userId }),
        Investigation.find({ user: userId })
            .select(USER_OVERVIEW_PROJECTION)
            .sort({ updatedAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
    ]);

    return {
        scope: "user",
        userId: String(userId),
        page,
        limit,
        total,
        investigations: docs.map((d) => ({
            investigationId: String(d._id),
            target: d.target || d.domain || null,
            status: d.status || null,
            progress: d.progress ?? null,
            experienceLevel: d.experienceLevel || "beginner",
            entityCount: d.osintCorrelation?.summary?.totalEntities ?? null,
            findingCount: d.generatedFindings?.summary?.totalFindings ?? null,
            riskScore: d.customRiskAssessment?.overallScore ?? null,
            riskCategory: d.customRiskAssessment?.riskCategory || null,
            updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : null,
        })),
    };
}

module.exports = {
    CONTEXT_PROJECTION,
    buildInvestigationContextFromDoc,
    getInvestigationContext,
    getUserIntelligenceOverview,
};
