const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");
const { runInvestigationCorrelation } = require("../services/investigation/correlation/correlationEngine");
const { generateCorrelatedFindingsReport } = require("../services/investigation/findings/findingGenerator");
const { buildFindingExplanation, enrichExplanationWithAi } = require("../services/investigation/findings/findingExplanationEngine");
const { buildAttackSurfaceMap } = require("../services/investigation/attackSurfaceService");
const { buildInvestigationGraph } = require("../services/investigation/investigationGraphService");
const {
    buildInvestigationRelationships,
    reviewInvestigationRelationship,
} = require("../services/investigation/investigationRelationshipsService");
const { buildInvestigationTimeline } = require("../services/investigation/investigationTimelineService");

async function loadOwnedInvestigation(id, userId) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        const err = new Error("Invalid investigation ID");
        err.statusCode = 400;
        throw err;
    }
    const investigation = await Investigation.findById(id);
    if (!investigation) {
        const err = new Error("Investigation not found");
        err.statusCode = 404;
        throw err;
    }
    if (String(investigation.user) !== String(userId)) {
        const err = new Error("Not authorized to access this investigation");
        err.statusCode = 403;
        throw err;
    }
    return investigation;
}

// @desc    Generate advanced correlated findings & attack surface map
// @route   POST /api/investigations/:id/generate-findings
// @access  Private
const generateFindingsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);

        if (!investigation.osintCorrelation || !Array.isArray(investigation.osintCorrelation.entities)) {
            investigation.osintCorrelation = runInvestigationCorrelation(investigation.toObject());
            investigation.markModified("osintCorrelation");
        }

        const invObj = investigation.toObject();
        const report = generateCorrelatedFindingsReport(invObj);
        const attackSurface = buildAttackSurfaceMap({ ...invObj, generatedFindings: report });

        investigation.generatedFindings = report;
        investigation.attackSurfaceMap = attackSurface;
        investigation.markModified("generatedFindings");
        investigation.markModified("attackSurfaceMap");
        await investigation.save();

        res.json({
            success: true,
            data: report,
            attackSurface,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to generate correlated findings",
        });
    }
});

// @desc    Get correlated findings (supports category & severity query filters)
// @route   GET /api/investigations/:id/correlated-findings
// @access  Private
const getAdvancedCorrelatedFindings = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let report = investigation.generatedFindings;
        if (!report || !Array.isArray(report.findings)) {
            report = generateCorrelatedFindingsReport(investigation.toObject());
            investigation.generatedFindings = report;
            investigation.markModified("generatedFindings");
            await investigation.save();
        }

        let findings = report.findings;
        if (req.query.category && req.query.category !== "All") {
            const catLower = String(req.query.category).toLowerCase();
            findings = findings.filter((f) => String(f.category || "").toLowerCase() === catLower);
        }
        if (req.query.severity && req.query.severity !== "All") {
            const sevLower = String(req.query.severity).toLowerCase();
            findings = findings.filter((f) => String(f.severity || "").toLowerCase() === sevLower);
        }

        res.json({
            success: true,
            count: findings.length,
            summary: report.summary,
            generatedAt: report.generatedAt,
            data: findings,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlated findings",
        });
    }
});

// @desc    Get single correlated finding by findingId
// @route   GET /api/investigations/:id/correlated-findings/:findingId
// @access  Private
const getCorrelatedFindingById = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const report =
            investigation.generatedFindings && Array.isArray(investigation.generatedFindings.findings)
                ? investigation.generatedFindings
                : generateCorrelatedFindingsReport(investigation.toObject());

        const item = report.findings.find((f) => f.findingId === req.params.findingId);
        if (!item) {
            return res.status(404).json({ success: false, message: "Correlated finding not found" });
        }
        res.json({ success: true, data: item });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve correlated finding",
        });
    }
});

// @desc    Get attack surface graph for an investigation
// @route   GET /api/investigations/:id/attack-surface
// @access  Private
const getAttackSurfaceEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const entityTypes = req.query.entityTypes
            ? String(req.query.entityTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];
        const relationshipTypes = req.query.relationshipTypes
            ? String(req.query.relationshipTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];

        const data = buildAttackSurfaceMap(investigation.toObject(), {
            entityTypes,
            relationshipTypes,
        });

        if (entityTypes.length === 0 && relationshipTypes.length === 0) {
            investigation.attackSurfaceMap = data;
            investigation.markModified("attackSurfaceMap");
            await investigation.save();
        }

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve attack surface map",
        });
    }
});

// @desc    Generate or enrich 8-part explanation for a correlated finding
// @route   POST /api/investigations/:id/correlated-findings/:findingId/explain
// @access  Private
const explainCorrelatedFindingEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let report = investigation.generatedFindings;
        if (!report || !Array.isArray(report.findings)) {
            report = generateCorrelatedFindingsReport(investigation.toObject());
            investigation.generatedFindings = report;
        }

        const idx = report.findings.findIndex((f) => f.findingId === req.params.findingId);
        if (idx === -1) {
            return res.status(404).json({ success: false, message: "Correlated finding not found" });
        }

        const finding = report.findings[idx];
        const baseExp = finding.explanation || buildFindingExplanation(finding);
        const useAi = Boolean(req.body?.useAi);
        const finalExp = useAi ? await enrichExplanationWithAi(finding, baseExp) : baseExp;

        report.findings[idx] = { ...finding, explanation: finalExp };
        investigation.generatedFindings = report;
        investigation.markModified("generatedFindings");
        await investigation.save();

        res.json({
            success: true,
            data: finalExp,
            finding: report.findings[idx],
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to explain correlated finding",
        });
    }
});

// @desc    Get many-to-many evidence catalog & link integrity report
// @route   GET /api/investigations/:id/evidence-links
// @access  Private
const getEvidenceLinksEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        let report = investigation.generatedFindings;
        if (!report || !Array.isArray(report.evidenceCatalog)) {
            report = generateCorrelatedFindingsReport(investigation.toObject());
            investigation.generatedFindings = report;
            investigation.markModified("generatedFindings");
            await investigation.save();
        }

        res.json({
            success: true,
            count: report.evidenceCatalog.length,
            validation: report.evidenceValidation,
            data: report.evidenceCatalog,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve evidence links",
        });
    }
});

// @desc    Get Phase 4 Investigation Graph (entities, findings, evidence & paths)
// @route   GET /api/investigations/:id/investigation-graph
// @access  Private
const getInvestigationGraphEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const nodeTypes = req.query.nodeTypes
            ? String(req.query.nodeTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];
        const relationshipTypes = req.query.relationshipTypes
            ? String(req.query.relationshipTypes).split(",").map((s) => s.trim()).filter(Boolean)
            : [];
        const confidenceCategory = req.query.confidenceCategory ? String(req.query.confidenceCategory).trim() : "All";

        const data = buildInvestigationGraph(investigation.toObject(), {
            nodeTypes,
            relationshipTypes,
            confidenceCategory,
        });

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation graph",
        });
    }
});

// @desc    Get Phase 4 Investigation Relationships explorer payload
// @route   GET /api/investigations/:id/relationships
// @access  Private
const getInvestigationRelationshipsEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const data = buildInvestigationRelationships(investigation.toObject(), {
            search: req.query.search,
            entityType: req.query.entityType,
            relType: req.query.relType,
            confidenceCategory: req.query.confidenceCategory,
            observationKind: req.query.observationKind,
            reviewStatus: req.query.reviewStatus,
        });

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation relationships",
        });
    }
});

// @desc    Record analyst review (Reviewed / Disputed) for an investigation relationship
// @route   POST /api/investigations/:id/relationships/:relationshipId/review
// @access  Private
const reviewInvestigationRelationshipEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const { action, note } = req.body || {};

        const { updatedReviews, auditRecord, relationship } = reviewInvestigationRelationship({
            investigation: investigation.toObject(),
            relationshipId: req.params.relationshipId,
            action,
            note,
            userId: req.user?._id,
        });

        investigation.relationshipReviews = updatedReviews;
        investigation.markModified("relationshipReviews");
        await investigation.save();

        res.json({
            success: true,
            auditRecord,
            data: relationship,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to record relationship review",
        });
    }
});

// @desc    Get Phase 4 chronological Investigation Timeline
// @route   GET /api/investigations/:id/timeline
// @access  Private
const getInvestigationTimelineEndpoint = asyncHandler(async (req, res) => {
    try {
        const investigation = await loadOwnedInvestigation(req.params.id, req.user?._id);
        const data = buildInvestigationTimeline(investigation.toObject(), {
            dateFrom: req.query.dateFrom,
            dateTo: req.query.dateTo,
            category: req.query.category,
            sourceModule: req.query.sourceModule,
            entity: req.query.entity,
            severity: req.query.severity,
        });

        res.json({
            success: true,
            data,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            message: err.message || "Failed to retrieve investigation timeline",
        });
    }
});

module.exports = {
    generateFindingsEndpoint,
    getAdvancedCorrelatedFindings,
    getCorrelatedFindingById,
    explainCorrelatedFindingEndpoint,
    getEvidenceLinksEndpoint,
    getAttackSurfaceEndpoint,
    getInvestigationGraphEndpoint,
    getInvestigationRelationshipsEndpoint,
    reviewInvestigationRelationshipEndpoint,
    getInvestigationTimelineEndpoint,
};
