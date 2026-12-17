const mongoose = require("mongoose");
const Investigation = require("../../models/Investigation");
const { buildUnifiedIntelligenceReport } = require("../intelligence/unifiedIntelligenceService");

const DASHBOARD_PROJECTION =
    "_id user target domain status progress investigationState createdAt updatedAt osintCorrelation.entities osintCorrelation.relationships generatedFindings customRiskAssessment attackSurfaceMap relationshipReviews reconData";

const SEVERITY_RANK = {
    Critical: 5,
    High: 4,
    Medium: 3,
    Low: 2,
    Info: 1,
    Informational: 1,
};

const RISK_RANK = {
    Critical: 6,
    High: 5,
    Medium: 4,
    Low: 3,
    Informational: 2,
    "Insufficient Evidence": 1,
};

function sanitizeSearch(raw, maxLen = 100) {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\x00-\x1F\x7F]/g, " ").trim().slice(0, maxLen).toLowerCase();
}

function normalizePagination(pageRaw, limitRaw) {
    const page = Math.max(1, parseInt(pageRaw, 10) || 1);
    const parsedLimit = parseInt(limitRaw, 10);
    const limit = Math.min(100, Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 25));
    return { page, limit };
}

async function fetchOwnedInvestigations(userId, investigationId = null) {
    const query = { user: userId };
    if (investigationId) {
        if (!mongoose.Types.ObjectId.isValid(investigationId)) {
            const err = new Error("Invalid investigation ID");
            err.statusCode = 400;
            throw err;
        }
        query._id = investigationId;
    }

    const docs = await Investigation.find(query)
        .select(DASHBOARD_PROJECTION)
        .sort({ updatedAt: -1 })
        .lean();

    if (investigationId && docs.length === 0) {
        const err = new Error("Investigation not found");
        err.statusCode = 404;
        throw err;
    }

    return docs;
}

function normalizeSeverity(sev) {
    const s = String(sev || "").trim().toLowerCase();
    if (s === "critical") return "Critical";
    if (s === "high") return "High";
    if (s === "medium") return "Medium";
    if (s === "low") return "Low";
    return "Informational";
}

function extractUniqueFindingsFromDoc(inv) {
    const rawList = Array.isArray(inv.generatedFindings?.findings) ? inv.generatedFindings.findings : [];
    const seen = new Set();
    const out = [];
    for (const f of rawList) {
        if (!f || typeof f !== "object") continue;
        const fid = String(f.findingId || f.id || f.title || "").trim();
        if (!fid || seen.has(fid)) continue;
        seen.add(fid);
        out.push(f);
    }
    return out;
}

function extractAssetsFromDoc(inv) {
    const nodes = Array.isArray(inv.attackSurfaceMap?.nodes) ? inv.attackSurfaceMap.nodes : null;
    const entities = Array.isArray(inv.osintCorrelation?.entities) ? inv.osintCorrelation.entities : [];
    const sourceList = nodes || entities;
    const seen = new Set();
    const out = [];

    for (const item of sourceList) {
        if (!item || typeof item !== "object") continue;
        const type = String(item.type || "Unknown").trim();
        const value = String(item.value || item.label || item.id || "").trim();
        if (!value) continue;
        const normKey = `${type.toLowerCase()}:${value.toLowerCase()}`;
        if (seen.has(normKey)) continue;
        seen.add(normKey);
        out.push({ item, type, value, normKey });
    }
    return out;
}

async function getUnifiedDashboardOverview(userId, options = {}) {
    const docs = await fetchOwnedInvestigations(userId, options.investigationId || null);

    let activeInvestigations = 0;
    let completedInvestigations = 0;
    let withFindings = 0;
    let withRiskAssessments = 0;
    let withDiscoveredAssets = 0;

    let withoutCorrelation = 0;
    let withoutFindings = 0;
    let withoutRiskAssessment = 0;
    let withoutAttackSurface = 0;

    const findingStats = {
        totalFindings: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        informational: 0,
        validated: 0,
        unresolved: 0,
    };

    const riskDistribution = {
        Critical: 0,
        High: 0,
        Medium: 0,
        Low: 0,
        Informational: 0,
        "Insufficient Evidence": 0,
        Unassessed: 0,
    };

    const assessedScores = [];
    const highestRiskInvestigations = [];
    const globalAssetMap = new Map();
    const highRiskAssetMap = new Map();
    const investigationSummaries = [];

    for (const inv of docs) {
        const invId = String(inv._id);
        const target = inv.target || inv.domain || "Unknown Target";
        const statusLower = String(inv.status || "").toLowerCase();
        if (statusLower === "completed" || statusLower === "finalized" || inv.investigationState === "COMPLETED") {
            completedInvestigations++;
        } else {
            activeInvestigations++;
        }

        const hasCorrelation = Boolean(inv.osintCorrelation && Array.isArray(inv.osintCorrelation.entities) && inv.osintCorrelation.entities.length > 0);
        const uniqueFindings = extractUniqueFindingsFromDoc(inv);
        const hasFindings = Boolean(inv.generatedFindings && Array.isArray(inv.generatedFindings.findings));
        const hasRisk = Boolean(inv.customRiskAssessment && Array.isArray(inv.customRiskAssessment.assessments));
        const hasAttackSurface = Boolean(inv.attackSurfaceMap && Array.isArray(inv.attackSurfaceMap.nodes));

        if (!hasCorrelation) withoutCorrelation++;
        if (!hasFindings) withoutFindings++;
        if (!hasRisk) withoutRiskAssessment++;
        if (!hasAttackSurface) withoutAttackSurface++;

        if (uniqueFindings.length > 0) withFindings++;
        if (hasRisk) withRiskAssessments++;

        for (const f of uniqueFindings) {
            findingStats.totalFindings++;
            const sev = normalizeSeverity(f.severity);
            if (sev === "Critical") findingStats.critical++;
            else if (sev === "High") findingStats.high++;
            else if (sev === "Medium") findingStats.medium++;
            else if (sev === "Low") findingStats.low++;
            else findingStats.informational++;

            const vStatus = String(f.validationStatus || "").toLowerCase();
            if (vStatus === "validated" || vStatus === "confirmed" || vStatus === "verified") {
                findingStats.validated++;
            } else {
                findingStats.unresolved++;
            }
        }

        let invRiskScore = null;
        let invRiskCategory = "Unassessed";
        if (hasRisk) {
            const summary = inv.customRiskAssessment.summary || {};
            invRiskScore = typeof summary.overallRiskScore === "number" ? summary.overallRiskScore : null;
            invRiskCategory = summary.overallRiskCategory || "Insufficient Evidence";
            if (invRiskScore !== null) {
                assessedScores.push(invRiskScore);
            }
            riskDistribution[invRiskCategory] = (riskDistribution[invRiskCategory] || 0) + 1;
            highestRiskInvestigations.push({
                investigationId: invId,
                target,
                overallRiskScore: invRiskScore,
                overallRiskCategory: invRiskCategory,
                assessedAt: inv.customRiskAssessment.assessedAt || null,
            });
        } else {
            riskDistribution.Unassessed++;
        }

        const invAssets = extractAssetsFromDoc(inv);
        if (invAssets.length > 0) withDiscoveredAssets++;

        for (const { item, type, value, normKey } of invAssets) {
            if (!globalAssetMap.has(normKey)) {
                globalAssetMap.set(normKey, {
                    id: normKey,
                    type,
                    value,
                    investigationIds: new Set([invId]),
                    maxRiskScore: typeof item.maxRiskScore === "number" ? item.maxRiskScore : null,
                    riskCategory: item.riskCategory || null,
                });
            } else {
                const entry = globalAssetMap.get(normKey);
                entry.investigationIds.add(invId);
                if (typeof item.maxRiskScore === "number" && (entry.maxRiskScore === null || item.maxRiskScore > entry.maxRiskScore)) {
                    entry.maxRiskScore = item.maxRiskScore;
                    entry.riskCategory = item.riskCategory || entry.riskCategory;
                }
            }

            if (item.riskCategory === "Critical" || item.riskCategory === "High") {
                if (!highRiskAssetMap.has(normKey) || (item.maxRiskScore ?? -1) > (highRiskAssetMap.get(normKey).maxRiskScore ?? -1)) {
                    highRiskAssetMap.set(normKey, {
                        assetKey: normKey,
                        type,
                        value,
                        riskCategory: item.riskCategory,
                        maxRiskScore: item.maxRiskScore ?? null,
                        investigationId: invId,
                        target,
                    });
                }
            }
        }

        investigationSummaries.push({
            _id: invId,
            target,
            domain: inv.domain || target,
            status: inv.status || "In Progress",
            progress: inv.progress ?? 0,
            updatedAt: inv.updatedAt,
            findingCount: uniqueFindings.length,
            overallRiskScore: invRiskScore,
            overallRiskCategory: invRiskCategory,
            assetCount: invAssets.length,
        });
    }

    highestRiskInvestigations.sort((a, b) => (b.overallRiskScore ?? -1) - (a.overallRiskScore ?? -1));

    const assetTypeCounts = {};
    let uniqueDomains = 0;
    let uniqueSubdomains = 0;
    let uniqueIps = 0;
    for (const entry of globalAssetMap.values()) {
        const tLower = entry.type.toLowerCase();
        assetTypeCounts[entry.type] = (assetTypeCounts[entry.type] || 0) + 1;
        if (tLower === "domain") uniqueDomains++;
        else if (tLower === "subdomain") uniqueSubdomains++;
        else if (tLower === "ip" || tLower === "ipaddress" || tLower === "ip_address") uniqueIps++;
    }

    const averageRiskScore =
        assessedScores.length > 0
            ? Math.round((assessedScores.reduce((s, v) => s + v, 0) / assessedScores.length) * 10) / 10
            : null;

    let unifiedIntelligence = null;
    if (options.investigationId && docs.length === 1) {
        try {
            const unified = await buildUnifiedIntelligenceReport(docs[0], { useAi: false });
            const availableModuleCount = Object.values(unified.moduleExecution || {}).filter((m) => m?.status === "SUCCESS").length;
            unifiedIntelligence = {
                scope: "investigation",
                overallStatus: unified.overallStatus,
                generatedAt: unified.generatedAt,
                availableModuleCount,
                totalModules: 5,
                correlatedFindingCount: unified.summaries?.multiToolCorrelation?.totalCorrelations ?? 0,
                mitreMappingCount: unified.summaries?.mitreMapping?.totalMappings ?? 0,
                secondOpinionChallengedCount:
                    (unified.summaries?.secondOpinion?.contradictedCount ?? 0) +
                    (unified.summaries?.secondOpinion?.partiallySupportedCount ?? 0),
                entityClusterCount: unified.summaries?.entityClustering?.totalClusters ?? 0,
                eventClusterCount: unified.summaries?.entityClustering?.totalEventClusters ?? 0,
                crossModuleFindingReferenceCount: Object.keys(unified.findingCrossReferenceIndex || {}).length,
                contradictionsCount: unified.summaries?.sharedContradictionsCount ?? 0,
                incompleteIntelligenceWarnings: unified.warnings || [],
            };
        } catch {
            unifiedIntelligence = {
                scope: "investigation",
                overallStatus: "NOT_AVAILABLE",
                availableModuleCount: 0,
                totalModules: 5,
                incompleteIntelligenceWarnings: ["Unified intelligence summary unavailable for this investigation."],
            };
        }
    } else {
        const reviewKeys = docs.flatMap((d) =>
            d.relationshipReviews && typeof d.relationshipReviews === "object" ? Object.keys(d.relationshipReviews) : []
        );
        unifiedIntelligence = {
            scope: "global",
            overallStatus: docs.length > 0 ? "SUMMARY_ONLY" : "NOT_AVAILABLE",
            availableModuleCount: 5,
            totalModules: 5,
            persistedReviewCounts: {
                multiToolCorrelation: reviewKeys.filter((k) => k.startsWith("mtc:")).length,
                mitreMapping: reviewKeys.filter((k) => k.startsWith("mitre:")).length,
                secondOpinion: reviewKeys.filter((k) => k.startsWith("secondopinion:")).length,
                entityCluster: reviewKeys.filter((k) => k.startsWith("cluster:")).length,
            },
            correlatedFindingCount: findingStats.totalFindings,
            incompleteIntelligenceWarnings:
                docs.length === 0 ? ["No investigations found for user."] : [],
        };
    }

    return {
        scope: options.investigationId ? "investigation" : "global",
        investigationId: options.investigationId || null,
        investigationStats: {
            totalInvestigations: docs.length,
            activeInvestigations,
            completedInvestigations,
            withFindings,
            withRiskAssessments,
            withDiscoveredAssets,
        },
        findingStats,
        riskStats: {
            assessedInvestigations: withRiskAssessments,
            unassessedInvestigations: withoutRiskAssessment,
            riskDistribution,
            averageRiskScore,
            averageRiskLabel:
                averageRiskScore !== null
                    ? `Aggregate mean across ${assessedScores.length} assessed investigation(s); unassessed investigations excluded`
                    : "No assessed investigations available",
            highestRiskInvestigations: highestRiskInvestigations.slice(0, 5),
            highRiskAssets: Array.from(highRiskAssetMap.values())
                .sort((a, b) => (b.maxRiskScore ?? -1) - (a.maxRiskScore ?? -1))
                .slice(0, 10),
        },
        assetStats: {
            uniqueDomains,
            uniqueSubdomains,
            uniqueIps,
            otherEntityTypes: assetTypeCounts,
            totalUniqueAssets: globalAssetMap.size,
        },
        dataCompleteness: {
            withoutCorrelation,
            withoutFindings,
            withoutRiskAssessment,
            withoutAttackSurface,
        },
        investigations: investigationSummaries,
        unifiedIntelligence,
    };
}

async function getAggregatedFindings(userId, options = {}) {
    const docs = await fetchOwnedInvestigations(userId, options.investigationId || null);
    const { page, limit } = normalizePagination(options.page, options.limit);

    const sevFilter = options.severity && options.severity !== "All" ? normalizeSeverity(options.severity) : null;
    const catFilter = options.category && options.category !== "All" ? String(options.category).trim().toLowerCase() : null;
    const valFilter = options.validationStatus && options.validationStatus !== "All" ? String(options.validationStatus).trim().toLowerCase() : null;
    const confMin = options.confidenceMin !== undefined && options.confidenceMin !== "" ? Number(options.confidenceMin) : null;
    const confMax = options.confidenceMax !== undefined && options.confidenceMax !== "" ? Number(options.confidenceMax) : null;
    const search = sanitizeSearch(options.search);
    const sortBy = ["confidence", "severity", "title"].includes(options.sortBy) ? options.sortBy : "severity";
    const sortOrder = options.sortOrder === "asc" ? 1 : -1;

    const allFindings = [];
    const titlePatternMap = new Map();
    const sharedInfraMap = new Map();
    let totalEvidenceCatalogRecords = 0;

    for (const inv of docs) {
        const invId = String(inv._id);
        const target = inv.target || inv.domain || "Unknown Target";
        const uniqueFindings = extractUniqueFindingsFromDoc(inv);
        totalEvidenceCatalogRecords += Array.isArray(inv.generatedFindings?.evidenceCatalog)
            ? inv.generatedFindings.evidenceCatalog.length
            : 0;

        for (const f of uniqueFindings) {
            const severity = normalizeSeverity(f.severity);
            const confidence = typeof f.confidence === "number" ? f.confidence : 0;
            const validationStatus = f.validationStatus || "unvalidated";
            const evidenceRefs = Array.isArray(f.evidenceReferences) ? f.evidenceReferences : [];
            const linkedEvidence = Array.isArray(f.linkedEvidence) ? f.linkedEvidence : [];
            const supportingEntities = Array.isArray(f.supportingEntities) ? f.supportingEntities : [];
            const affectedAssets = Array.isArray(f.affectedAssets) ? f.affectedAssets : [];

            const item = {
                findingId: f.findingId || f.id,
                investigationId: invId,
                investigationTarget: target,
                title: f.title || "Untitled Finding",
                description: f.description || "",
                category: f.category || "General",
                severity,
                confidence,
                confidenceLabel: f.confidenceLabel || (confidence >= 70 ? "High" : confidence >= 40 ? "Medium" : "Low"),
                validationStatus,
                evidenceCount: Math.max(evidenceRefs.length, linkedEvidence.length),
                evidenceReferences: evidenceRefs.slice(0, 6),
                supportingEntities,
                affectedAssets,
                linkedRiskScore: f.linkedRiskScore ?? null,
                linkedRiskCategory: f.linkedRiskCategory ?? null,
                generatedAt: inv.generatedFindings?.generatedAt || inv.updatedAt,
            };

            allFindings.push(item);

            const tKey = item.title.toLowerCase();
            if (!titlePatternMap.has(tKey)) {
                titlePatternMap.set(tKey, { title: item.title, category: item.category, investigationIds: new Set([invId]), count: 1 });
            } else {
                const p = titlePatternMap.get(tKey);
                p.investigationIds.add(invId);
                p.count++;
            }

            for (const asset of affectedAssets) {
                const aKey = String(asset || "").trim().toLowerCase();
                if (!aKey) continue;
                if (!sharedInfraMap.has(aKey)) {
                    sharedInfraMap.set(aKey, { asset, findingCount: 1, investigationIds: new Set([invId]) });
                } else {
                    const s = sharedInfraMap.get(aKey);
                    s.findingCount++;
                    s.investigationIds.add(invId);
                }
            }
        }
    }

    const filtered = allFindings.filter((f) => {
        if (sevFilter && f.severity !== sevFilter) return false;
        if (catFilter && f.category.toLowerCase() !== catFilter) return false;
        if (valFilter && f.validationStatus.toLowerCase() !== valFilter) return false;
        if (confMin !== null && Number.isFinite(confMin) && f.confidence < confMin) return false;
        if (confMax !== null && Number.isFinite(confMax) && f.confidence > confMax) return false;
        if (search) {
            const hay = `${f.title} ${f.description} ${f.category} ${f.investigationTarget}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        if (sortBy === "confidence") return (a.confidence - b.confidence) * sortOrder;
        if (sortBy === "title") return a.title.localeCompare(b.title) * sortOrder;
        const sDiff = ((SEVERITY_RANK[a.severity] || 0) - (SEVERITY_RANK[b.severity] || 0)) * sortOrder;
        if (sDiff !== 0) return sDiff;
        return b.confidence - a.confidence;
    });

    const severityDistribution = { Critical: 0, High: 0, Medium: 0, Low: 0, Informational: 0 };
    const confidenceDistribution = { High: 0, Medium: 0, Low: 0 };
    const validationDistribution = {};
    const categoryDistribution = {};
    let totalWithEvidence = 0;

    for (const f of filtered) {
        severityDistribution[f.severity] = (severityDistribution[f.severity] || 0) + 1;
        if (f.confidence >= 70) confidenceDistribution.High++;
        else if (f.confidence >= 40) confidenceDistribution.Medium++;
        else confidenceDistribution.Low++;
        validationDistribution[f.validationStatus] = (validationDistribution[f.validationStatus] || 0) + 1;
        categoryDistribution[f.category] = (categoryDistribution[f.category] || 0) + 1;
        if (f.evidenceCount > 0) totalWithEvidence++;
    }

    const total = filtered.length;
    const start = (page - 1) * limit;
    const paginated = filtered.slice(start, start + limit);

    return {
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        findings: paginated,
        severityDistribution,
        confidenceDistribution,
        validationDistribution,
        categoryDistribution,
        evidenceCoverage: {
            totalWithEvidence,
            totalWithoutEvidence: total - totalWithEvidence,
            coveragePercent: total > 0 ? Math.round((totalWithEvidence / total) * 100) : 0,
            totalEvidenceCatalogRecords,
        },
        correlationAnalytics: {
            repeatedPatterns: Array.from(titlePatternMap.values())
                .filter((p) => p.investigationIds.size > 1 || p.count > 1)
                .map((p) => ({
                    title: p.title,
                    category: p.category,
                    occurrences: p.count,
                    investigationCount: p.investigationIds.size,
                }))
                .sort((a, b) => b.occurrences - a.occurrences)
                .slice(0, 10),
            sharedInfrastructure: Array.from(sharedInfraMap.values())
                .filter((s) => s.findingCount > 1)
                .map((s) => ({
                    asset: s.asset,
                    findingCount: s.findingCount,
                    investigationCount: s.investigationIds.size,
                }))
                .sort((a, b) => b.findingCount - a.findingCount)
                .slice(0, 10),
        },
    };
}

async function getAggregatedRisk(userId, options = {}) {
    const docs = await fetchOwnedInvestigations(userId, options.investigationId || null);
    const { page, limit } = normalizePagination(options.page, options.limit);
    const riskLevelFilter = options.riskLevel && options.riskLevel !== "All" ? String(options.riskLevel).trim().toLowerCase() : null;

    let assessedInvestigations = 0;
    let unassessedInvestigations = 0;
    const riskDistribution = {
        Critical: 0,
        High: 0,
        Medium: 0,
        Low: 0,
        Informational: 0,
        "Insufficient Evidence": 0,
        Unassessed: 0,
    };

    const assessedScores = [];
    const investigationBreakdown = [];
    const allAssessments = [];
    const highRiskAssetMap = new Map();
    const matrixMap = new Map();

    for (const inv of docs) {
        const invId = String(inv._id);
        const target = inv.target || inv.domain || "Unknown Target";
        const risk = inv.customRiskAssessment;

        if (!risk || !Array.isArray(risk.assessments)) {
            unassessedInvestigations++;
            riskDistribution.Unassessed++;
            investigationBreakdown.push({
                investigationId: invId,
                target,
                assessed: false,
                overallRiskScore: null,
                overallRiskCategory: "Unassessed",
                assessmentCount: 0,
                assessedAt: null,
            });
            continue;
        }

        assessedInvestigations++;
        const summary = risk.summary || {};
        const overallRiskScore = typeof summary.overallRiskScore === "number" ? summary.overallRiskScore : null;
        const overallRiskCategory = summary.overallRiskCategory || "Insufficient Evidence";
        if (overallRiskScore !== null) assessedScores.push(overallRiskScore);
        riskDistribution[overallRiskCategory] = (riskDistribution[overallRiskCategory] || 0) + 1;

        investigationBreakdown.push({
            investigationId: invId,
            target,
            assessed: true,
            overallRiskScore,
            overallRiskCategory,
            assessmentCount: risk.assessments.length,
            assessedAt: risk.assessedAt || null,
            counts: summary.counts || null,
        });

        for (const a of risk.assessments) {
            if (!a || typeof a !== "object") continue;
            const cat = a.riskCategory || "Insufficient Evidence";
            const severity = normalizeSeverity(a.severity);
            const exposureLabel = a.exposureLabel || "Unknown Exposure";

            const mKey = `${severity}::${exposureLabel}`;
            if (!matrixMap.has(mKey)) {
                matrixMap.set(mKey, { severity, exposureLabel, count: 1, maxRiskScore: a.riskScore ?? null });
            } else {
                const cell = matrixMap.get(mKey);
                cell.count++;
                if (typeof a.riskScore === "number" && (cell.maxRiskScore === null || a.riskScore > cell.maxRiskScore)) {
                    cell.maxRiskScore = a.riskScore;
                }
            }

            if (!riskLevelFilter || cat.toLowerCase() === riskLevelFilter) {
                allAssessments.push({
                    assessmentId: a.assessmentId,
                    investigationId: invId,
                    investigationTarget: target,
                    title: a.title,
                    category: a.category,
                    riskScore: a.riskScore ?? null,
                    riskCategory: cat,
                    severity,
                    exposureLabel,
                    evidenceCount: Array.isArray(a.evidenceReferences) ? a.evidenceReferences.length : 0,
                    relatedEntities: Array.isArray(a.relatedEntities) ? a.relatedEntities : [],
                    linkedCorrelatedFindings: Array.isArray(a.linkedCorrelatedFindings) ? a.linkedCorrelatedFindings : [],
                    calculationBreakdown: a.calculationBreakdown || null,
                    explanation: a.explanation || null,
                    assessedAt: a.assessedAt || risk.assessedAt || null,
                });
            }
        }

        const nodes = Array.isArray(inv.attackSurfaceMap?.nodes) ? inv.attackSurfaceMap.nodes : [];
        for (const n of nodes) {
            if (n.riskCategory === "Critical" || n.riskCategory === "High") {
                const key = `${String(n.type || "").toLowerCase()}:${String(n.value || "").toLowerCase()}`;
                if (!highRiskAssetMap.has(key) || (n.maxRiskScore ?? -1) > (highRiskAssetMap.get(key).maxRiskScore ?? -1)) {
                    highRiskAssetMap.set(key, {
                        assetKey: key,
                        type: n.type,
                        value: n.value,
                        riskCategory: n.riskCategory,
                        maxRiskScore: n.maxRiskScore ?? null,
                        investigationId: invId,
                        target,
                    });
                }
            }
        }
    }

    allAssessments.sort((a, b) => {
        const sDiff = (b.riskScore ?? -1) - (a.riskScore ?? -1);
        if (sDiff !== 0) return sDiff;
        return (RISK_RANK[b.riskCategory] || 0) - (RISK_RANK[a.riskCategory] || 0);
    });

    const total = allAssessments.length;
    const start = (page - 1) * limit;
    const paginatedAssessments = allAssessments.slice(start, start + limit);

    return {
        overallOverview: {
            assessedInvestigations,
            unassessedInvestigations,
            averageRiskScore:
                assessedScores.length > 0
                    ? Math.round((assessedScores.reduce((s, v) => s + v, 0) / assessedScores.length) * 10) / 10
                    : null,
            totalRiskAssessments: total,
        },
        riskDistribution,
        investigationBreakdown: [...investigationBreakdown].sort((a, b) => (b.overallRiskScore ?? -1) - (a.overallRiskScore ?? -1)),
        highestRiskInvestigations: investigationBreakdown
            .filter((i) => i.assessed)
            .sort((a, b) => (b.overallRiskScore ?? -1) - (a.overallRiskScore ?? -1))
            .slice(0, 5),
        highRiskAssets: Array.from(highRiskAssetMap.values())
            .sort((a, b) => (b.maxRiskScore ?? -1) - (a.maxRiskScore ?? -1))
            .slice(0, 15),
        riskMatrix: {
            dimensions: { rows: "severity", columns: "exposureLabel" },
            cells: Array.from(matrixMap.values()),
        },
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        assessments: paginatedAssessments,
        limitations: [
            "Risk scores reflect persisted Custom Risk Scoring Engine outputs and are never recalculated on dashboard read.",
            "Unassessed investigations are excluded from aggregate average risk and are never treated as zero-risk.",
            "Historical multi-point risk trend lines are unavailable because only the latest assessment per investigation is persisted.",
        ],
    };
}

async function getAggregatedAttackSurface(userId, options = {}) {
    const docs = await fetchOwnedInvestigations(userId, options.investigationId || null);
    const { page, limit } = normalizePagination(options.page, options.limit);

    const typeFilter = options.entityType && options.entityType !== "All" ? String(options.entityType).trim().toLowerCase() : null;
    const riskFilter = options.riskLevel && options.riskLevel !== "All" ? String(options.riskLevel).trim().toLowerCase() : null;
    const expFilter = options.exposureStatus && options.exposureStatus !== "All" ? String(options.exposureStatus).trim().toLowerCase() : null;
    const search = sanitizeSearch(options.search);

    const globalAssets = new Map();
    let totalRelationships = 0;

    for (const inv of docs) {
        const invId = String(inv._id);
        const target = inv.target || inv.domain || "Unknown Target";
        const rels = Array.isArray(inv.attackSurfaceMap?.edges)
            ? inv.attackSurfaceMap.edges
            : Array.isArray(inv.osintCorrelation?.relationships)
                ? inv.osintCorrelation.relationships
                : [];
        totalRelationships += rels.length;

        const assets = extractAssetsFromDoc(inv);
        for (const { item, type, value, normKey } of assets) {
            const relCount = rels.filter((r) => r.source === item.id || r.target === item.id).length;
            const linkedFindings = Array.isArray(item.linkedFindings) ? item.linkedFindings : [];
            const sources = Array.isArray(item.sources) ? item.sources : [];
            const evidences = Array.isArray(item.evidences) ? item.evidences : [];
            const maxRiskScore = typeof item.maxRiskScore === "number" ? item.maxRiskScore : null;
            const riskCategory = item.riskCategory || "Unassessed";
            const exposureStatus = item.exposureStatus || "Observed";

            if (!globalAssets.has(normKey)) {
                globalAssets.set(normKey, {
                    assetId: normKey,
                    type,
                    value,
                    label: item.label || value,
                    isPrimaryTarget: Boolean(item.isPrimaryTarget),
                    isSharedInfrastructure: Boolean(item.isSharedInfrastructure),
                    maxRiskScore,
                    riskCategory,
                    exposureStatus,
                    relationshipCount: relCount,
                    sources: new Set(sources),
                    evidences: new Set(evidences),
                    linkedFindings: linkedFindings.map((lf) => ({ ...lf, investigationId: invId })),
                    investigations: [
                        {
                            investigationId: invId,
                            target,
                            maxRiskScore,
                            riskCategory,
                            exposureStatus,
                            findingCount: linkedFindings.length,
                        },
                    ],
                });
            } else {
                const entry = globalAssets.get(normKey);
                entry.relationshipCount += relCount;
                if (item.isPrimaryTarget) entry.isPrimaryTarget = true;
                if (item.isSharedInfrastructure) entry.isSharedInfrastructure = true;
                for (const s of sources) entry.sources.add(s);
                for (const e of evidences) entry.evidences.add(e);
                for (const lf of linkedFindings) entry.linkedFindings.push({ ...lf, investigationId: invId });
                entry.investigations.push({
                    investigationId: invId,
                    target,
                    maxRiskScore,
                    riskCategory,
                    exposureStatus,
                    findingCount: linkedFindings.length,
                });
                if (maxRiskScore !== null && (entry.maxRiskScore === null || maxRiskScore > entry.maxRiskScore)) {
                    entry.maxRiskScore = maxRiskScore;
                    entry.riskCategory = riskCategory;
                } else if ((RISK_RANK[riskCategory] || 0) > (RISK_RANK[entry.riskCategory] || 0)) {
                    entry.riskCategory = riskCategory;
                }
                if (exposureStatus !== "Observed") entry.exposureStatus = exposureStatus;
            }
        }
    }

    const materialized = Array.from(globalAssets.values()).map((a) => ({
        ...a,
        sources: Array.from(a.sources),
        evidences: Array.from(a.evidences).slice(0, 8),
        investigationCount: a.investigations.length,
        findingCount: a.linkedFindings.length,
    }));

    const filtered = materialized.filter((a) => {
        if (typeFilter && a.type.toLowerCase() !== typeFilter) return false;
        if (riskFilter && a.riskCategory.toLowerCase() !== riskFilter) return false;
        if (expFilter && a.exposureStatus.toLowerCase() !== expFilter) return false;
        if (search) {
            const hay = `${a.value} ${a.label} ${a.type} ${a.sources.join(" ")}`.toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        const rDiff = (b.maxRiskScore ?? -1) - (a.maxRiskScore ?? -1);
        if (rDiff !== 0) return rDiff;
        return b.findingCount - a.findingCount;
    });

    const entityTypeDistribution = {};
    const riskDistribution = {};
    const exposureDistribution = {};
    for (const a of filtered) {
        entityTypeDistribution[a.type] = (entityTypeDistribution[a.type] || 0) + 1;
        riskDistribution[a.riskCategory] = (riskDistribution[a.riskCategory] || 0) + 1;
        exposureDistribution[a.exposureStatus] = (exposureDistribution[a.exposureStatus] || 0) + 1;
    }

    const total = filtered.length;
    const start = (page - 1) * limit;
    const paginatedAssets = filtered.slice(start, start + limit);

    return {
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        summary: {
            totalUniqueAssets: total,
            totalRelationships,
            entityTypeDistribution,
            riskDistribution,
            exposureDistribution,
        },
        assets: paginatedAssets,
        selectedAttackSurfaceMap: options.investigationId && docs[0]?.attackSurfaceMap ? docs[0].attackSurfaceMap : null,
    };
}

module.exports = {
    getUnifiedDashboardOverview,
    getAggregatedFindings,
    getAggregatedRisk,
    getAggregatedAttackSurface,
};
