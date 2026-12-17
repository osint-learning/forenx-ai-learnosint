import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Network,
    RefreshCw,
    ChevronDown,
    ChevronUp,
    AlertTriangle,
    CheckCircle2,
    History,
    Sparkles,
    ShieldAlert,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
    ClusterClassification,
    ClusterReviewDecision,
    EntityCluster,
    EntityClusteringReport,
} from "../../types/entityClustering";
import { EntityClusterGraph } from "./EntityClusterGraph";
import { ClusterEventTimeline } from "./ClusterEventTimeline";

interface Props {
    investigationId: string;
    onNavigateTab?: (tab: string) => void;
}

const CLASSIFICATION_BADGE: Record<ClusterClassification, string> = {
    OBSERVED_FACT: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    DETERMINISTIC_INFERENCE: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    SEMANTIC_SUGGESTION: "bg-purple-500/20 text-purple-300 border-purple-500/40",
    AI_HYPOTHESIS: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
};

const REVIEW_STATUS_BADGE: Record<string, string> = {
    Accepted: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    Rejected: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    Disputed: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    "Needs More Evidence": "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    "Merged (Analyst Decision)": "bg-indigo-500/20 text-indigo-300 border-indigo-500/40",
    "Separated (Analyst Decision)": "bg-purple-500/20 text-purple-300 border-purple-500/40",
    "Pending Review": "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

export const EntityClusteringPanel: React.FC<Props> = ({ investigationId, onNavigateTab }) => {
    const [report, setReport] = useState<EntityClusteringReport | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [useAi, setUseAi] = useState<boolean>(false);

    // Filters & sorting
    const [entityTypeFilter, setEntityTypeFilter] = useState<string>("All");
    const [reviewFilter, setReviewFilter] = useState<string>("All");
    const [minConfFilter, setMinConfFilter] = useState<string>("0");
    const [eventFilter, setEventFilter] = useState<"All" | "WithEvents" | "WithoutEvents">("All");
    const [sortBy, setSortBy] = useState<"confidence" | "entities" | "label">("confidence");

    // Selection & UI toggles
    const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
    const [showExplanationDetails, setShowExplanationDetails] = useState<boolean>(true);
    const [showConfidenceDetails, setShowConfidenceDetails] = useState<boolean>(true);

    // Review workflow state
    const [reviewNote, setReviewNote] = useState<string>("");
    const [targetClusterId, setTargetClusterId] = useState<string>("");
    const [disputeRelId, setDisputeRelId] = useState<string>("");
    const [splitGroupInput, setSplitGroupInput] = useState<string>("");
    const [pendingConfirmAction, setPendingConfirmAction] = useState<"Merge Clusters" | "Separate Clusters" | null>(null);
    const [submittingReview, setSubmittingReview] = useState<boolean>(false);
    const [reviewBanner, setReviewBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [refreshSummary, setRefreshSummary] = useState<string | null>(null);

    const reqSeqRef = useRef<number>(0);

    const loadClusters = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const data = await OsintService.getEntityClusters(investigationId, { useAi: false });
            if (seq !== reqSeqRef.current) return;
            setReport(data);
            setSelectedClusterId((prev) =>
                prev && data.clusters.some((c) => c.clusterId === prev)
                    ? prev
                    : (data.clusters[0]?.clusterId || null)
            );
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to load entity clusters.");
        } finally {
            if (seq === reqSeqRef.current) setLoading(false);
        }
    }, [investigationId]);

    useEffect(() => {
        loadClusters();
    }, [loadClusters]);

    const handleRefresh = async () => {
        if (refreshing) return;
        const seq = ++reqSeqRef.current;
        const prevCount = report?.clusters.length ?? 0;
        const prevId = selectedClusterId;
        setRefreshing(true);
        setError(null);
        setRefreshSummary(null);
        try {
            const data = await OsintService.refreshEntityClusters(investigationId, { useAi });
            if (seq !== reqSeqRef.current) return;
            setReport(data);
            const stillExists = prevId && data.clusters.some((c) => c.clusterId === prevId);
            setSelectedClusterId(stillExists ? prevId : (data.clusters[0]?.clusterId || null));
            setRefreshSummary(
                `Refreshed: ${data.clusters.length} cluster(s) (${data.clusters.length - prevCount >= 0 ? "+" : ""}${data.clusters.length - prevCount} vs prior view).`
            );
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to refresh entity clusters.");
        } finally {
            if (seq === reqSeqRef.current) setRefreshing(false);
        }
    };

    const availableEntityTypes = useMemo(() => {
        const set = new Set<string>();
        for (const c of report?.clusters || []) {
            for (const t of c.explanation?.entityTypes || []) set.add(t);
        }
        return ["All", ...Array.from(set).sort()];
    }, [report]);

    const filteredClusters = useMemo(() => {
        const list = (report?.clusters || []).filter((c) => {
            if (entityTypeFilter !== "All" && !(c.explanation?.entityTypes || []).includes(entityTypeFilter)) return false;
            if (reviewFilter !== "All" && c.reviewStatus !== reviewFilter) return false;
            const minC = Number(minConfFilter) || 0;
            if (minC > 0 && (c.confidence.score === null || c.confidence.score < minC)) return false;
            if (eventFilter === "WithEvents" && c.relatedEventClusterIds.length === 0) return false;
            if (eventFilter === "WithoutEvents" && c.relatedEventClusterIds.length > 0) return false;
            return true;
        });

        return [...list].sort((a, b) => {
            if (sortBy === "entities") return b.entityCount - a.entityCount;
            if (sortBy === "label") return a.neutralLabel.localeCompare(b.neutralLabel);
            return (b.confidence.score ?? -1) - (a.confidence.score ?? -1);
        });
    }, [report, entityTypeFilter, reviewFilter, minConfFilter, eventFilter, sortBy]);

    const selectedCluster: EntityCluster | null = useMemo(() => {
        return filteredClusters.find((c) => c.clusterId === selectedClusterId) || filteredClusters[0] || null;
    }, [filteredClusters, selectedClusterId]);

    const relatedEventClusters = useMemo(() => {
        if (!selectedCluster || !report) return [];
        const ids = new Set(selectedCluster.relatedEventClusterIds || []);
        return (report.eventClustering?.eventClusters || []).filter((ec) => ids.has(ec.eventClusterId));
    }, [selectedCluster, report]);

    const executeReview = async (action: ClusterReviewDecision) => {
        if (!selectedCluster || submittingReview) return;

        if ((action === "Reject Cluster" || action === "Dispute Relationship") && !reviewNote.trim()) {
            setReviewBanner({ type: "error", text: "Please provide an analyst reason before rejecting or disputing." });
            return;
        }
        if (action === "Merge Clusters" && (!targetClusterId || targetClusterId === selectedCluster.clusterId)) {
            setReviewBanner({ type: "error", text: "Select a distinct target cluster ID to merge with." });
            return;
        }
        let parsedSplitGroups: string[][] | undefined;
        if (action === "Separate Clusters") {
            const groups = splitGroupInput
                .split(";")
                .map((g) => g.split(",").map((s) => s.trim()).filter(Boolean))
                .filter((g) => g.length > 0);
            if (groups.length < 2) {
                setReviewBanner({ type: "error", text: "Enter at least two semicolon-separated entity ID groups (e.g. ent_1,ent_2; ent_3)." });
                return;
            }
            parsedSplitGroups = groups;
        }

        setSubmittingReview(true);
        setReviewBanner(null);
        try {
            const res = await OsintService.reviewEntityCluster(investigationId, selectedCluster.clusterId, {
                action,
                note: reviewNote.trim(),
                targetClusterId: action === "Merge Clusters" ? targetClusterId : undefined,
                splitGroups: parsedSplitGroups,
                relationshipIds: action === "Dispute Relationship" && disputeRelId ? [disputeRelId] : undefined,
            });

            setReport((prev) => {
                if (!prev) return prev;
                const updatedClusters = prev.clusters.map((c) =>
                    c.clusterId === res.data.clusterId ? res.data : c
                );
                return {
                    ...prev,
                    summary: {
                        ...prev.summary,
                        pendingReviewCount: updatedClusters.filter((c) => c.reviewStatus === "Pending Review").length,
                    },
                    clusters: updatedClusters,
                };
            });
            setReviewNote("");
            setPendingConfirmAction(null);
            setReviewBanner({ type: "success", text: `Saved decision '${action}' to append-only cluster history.` });
        } catch (err: any) {
            setReviewBanner({
                type: "error",
                text: err?.response?.data?.message || err?.message || "Failed to record cluster review.",
            });
        } finally {
            setSubmittingReview(false);
        }
    };

    const reviewedCount = useMemo(
        () => (report ? Math.max(0, report.summary.totalClusters - report.summary.pendingReviewCount) : 0),
        [report]
    );

    if (loading && !report) {
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-6 text-center text-xs text-slate-400">
                Analyzing entity relationships and event clusters...
            </div>
        );
    }

    return (
        <div className="space-y-4 text-slate-200">
            {/* Header & Refresh Controls */}
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#00ff99]">
                            <Network className="w-4 h-4" />
                            <span>CYBER ENTITY & EVENT CLUSTERING</span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                            Deterministic hub-aware grouping of entities, findings, and time-windowed events. Clustering identifies technical associations and does not automatically establish malicious intent.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={useAi}
                                onChange={(e) => setUseAi(e.target.checked)}
                                className="accent-cyan-400"
                            />
                            <Sparkles className="w-3 h-3 text-cyan-400" />
                            AI Summaries (qwen3:4b)
                        </label>
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={refreshing}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-[#7efeff] text-[11px] font-bold hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                            {refreshing ? "Refreshing..." : "Refresh Clusters"}
                        </button>
                    </div>
                </div>

                {refreshSummary && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1.5 text-[10px] text-emerald-300">
                        {refreshSummary}
                    </div>
                )}

                {error && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-[11px] text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                {/* A. Overview KPIs */}
                {report && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Total Clusters</div>
                            <div className="text-sm font-bold text-white">{report.summary.totalClusters}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Total Entities</div>
                            <div className="text-sm font-bold text-[#7efeff]">{report.summary.totalEntities}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Total Relationships</div>
                            <div className="text-sm font-bold text-emerald-300">{report.summary.totalRelationships}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Total Events</div>
                            <div className="text-sm font-bold text-amber-300">{report.eventClustering.totalEvents}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Reviewed Clusters</div>
                            <div className="text-sm font-bold text-[#00ff99]">{reviewedCount}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Requiring Review</div>
                            <div className="text-sm font-bold text-cyan-300">{report.summary.pendingReviewCount}</div>
                        </div>
                    </div>
                )}
            </div>

            {/* Filters & Sorting */}
            {report && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-2.5 grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px]">
                    <select
                        value={entityTypeFilter}
                        onChange={(e) => setEntityTypeFilter(e.target.value)}
                        aria-label="Filter by Entity Type"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        {availableEntityTypes.map((t) => (
                            <option key={t} value={t}>{t === "All" ? "Entity: All" : t}</option>
                        ))}
                    </select>
                    <select
                        value={reviewFilter}
                        onChange={(e) => setReviewFilter(e.target.value)}
                        aria-label="Filter by Review Status"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        <option value="All">Review: All</option>
                        <option value="Pending Review">Pending Review</option>
                        <option value="Accepted">Accepted</option>
                        <option value="Needs More Evidence">Needs More Evidence</option>
                        <option value="Disputed">Disputed</option>
                        <option value="Rejected">Rejected</option>
                    </select>
                    <select
                        value={minConfFilter}
                        onChange={(e) => setMinConfFilter(e.target.value)}
                        aria-label="Filter by Minimum Confidence"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        <option value="0">Confidence: All</option>
                        <option value="50">Confidence &ge; 50%</option>
                        <option value="75">Confidence &ge; 75%</option>
                    </select>
                    <select
                        value={eventFilter}
                        onChange={(e) => setEventFilter(e.target.value as "All" | "WithEvents" | "WithoutEvents")}
                        aria-label="Filter by Event Presence"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        <option value="All">Events: All</option>
                        <option value="WithEvents">With Events</option>
                        <option value="WithoutEvents">No Linked Events</option>
                    </select>
                    <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as "confidence" | "entities" | "label")}
                        aria-label="Sort Clusters"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        <option value="confidence">Sort: Confidence</option>
                        <option value="entities">Sort: Entity Count</option>
                        <option value="label">Sort: Name</option>
                    </select>
                </div>
            )}

            {/* Empty State */}
            {report && filteredClusters.length === 0 && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-5 text-center text-xs text-slate-400">
                    {report.summary.totalEntities === 0
                        ? "No normalized entities available yet for this investigation."
                        : "No entity clusters match the current filters."}
                </div>
            )}

            {/* Cluster List + Selected Cluster Details */}
            {filteredClusters.length > 0 && selectedCluster && (
                <div className="space-y-3">
                    {/* B. Cluster List */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {filteredClusters.map((clu) => {
                            const isSel = clu.clusterId === selectedCluster.clusterId;
                            return (
                                <button
                                    key={clu.clusterId}
                                    type="button"
                                    onClick={() => {
                                        setSelectedClusterId(clu.clusterId);
                                        setReviewBanner(null);
                                        setPendingConfirmAction(null);
                                    }}
                                    className={`text-left rounded-xl border p-2.5 transition-all cursor-pointer space-y-1.5 ${
                                        isSel
                                            ? "border-[#00ff99]/60 bg-emerald-950/20"
                                            : "border-white/10 bg-[#0b101b] hover:border-white/25"
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="text-xs font-bold text-white truncate">{clu.neutralLabel}</div>
                                            <div className="text-[10px] font-mono text-slate-400">{clu.clusterId}</div>
                                        </div>
                                        <span className={`px-1.5 py-0.5 rounded border text-[9px] shrink-0 ${REVIEW_STATUS_BADGE[clu.reviewStatus] || REVIEW_STATUS_BADGE["Pending Review"]}`}>
                                            {clu.reviewStatus}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-2 text-[10px] text-slate-300">
                                        <span>Entities: <b>{clu.entityCount}</b></span>
                                        <span>Rels: <b>{clu.relationshipCount}</b></span>
                                        <span>Events: <b>{clu.relatedEventClusterIds.length}</b></span>
                                        <span>
                                            Confidence:{" "}
                                            <b className="text-[#7efeff]">
                                                {clu.confidence.confidenceAvailable && clu.confidence.score !== null
                                                    ? `${clu.confidence.score}%`
                                                    : "Insufficient Data"}
                                            </b>
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                        {clu.explanation.entityTypes.slice(0, 4).map((t) => (
                                            <span key={t} className="px-1.5 py-0.5 rounded bg-white/5 text-slate-400 text-[9px]">{t}</span>
                                        ))}
                                        {clu.requiresReassessment && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px]">Stale Review</span>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    {/* C. Selected Cluster Details */}
                    <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <div>
                                <div className="text-sm font-bold text-white">{selectedCluster.neutralLabel}</div>
                                <div className="text-[10px] text-slate-400">
                                    {selectedCluster.explanation.associationClassification} • {selectedCluster.evolutionStatus}
                                </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${REVIEW_STATUS_BADGE[selectedCluster.reviewStatus] || REVIEW_STATUS_BADGE["Pending Review"]}`}>
                                {selectedCluster.reviewStatus}
                            </span>
                        </div>

                        {selectedCluster.requiresReassessment && (
                            <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-2 text-[10px] text-amber-200 flex items-center gap-2">
                                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                    Cluster membership or assessment version changed since last review ({selectedCluster.evolutionStatus}). Reassessment recommended.
                                </span>
                            </div>
                        )}

                        {/* Interactive Cluster Graph */}
                        <EntityClusterGraph cluster={selectedCluster} onNavigateTab={onNavigateTab} />

                        {/* Confidence Breakdown */}
                        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
                            <button
                                type="button"
                                onClick={() => setShowConfidenceDetails((v) => !v)}
                                className="w-full flex items-center justify-between text-left text-[11px] font-bold text-white cursor-pointer"
                            >
                                <span>
                                    Cluster Confidence:{" "}
                                    <span className="text-[#7efeff]">
                                        {selectedCluster.confidence.confidenceAvailable && selectedCluster.confidence.score !== null
                                            ? `${selectedCluster.confidence.score}% (${selectedCluster.confidence.label})`
                                            : "Insufficient Data"}
                                    </span>
                                </span>
                                {showConfidenceDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                            {showConfidenceDetails && (
                                <div className="space-y-1.5 text-[10px]">
                                    <p className="text-slate-300">{selectedCluster.confidence.explanation}</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Relationship Conf</div>
                                            <div className="font-bold text-slate-100">
                                                {selectedCluster.confidence.breakdown.relationshipConfidence !== null
                                                    ? `${selectedCluster.confidence.breakdown.relationshipConfidence}%`
                                                    : "Unavailable"}
                                            </div>
                                        </div>
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Evidence Reliability</div>
                                            <div className="font-bold text-slate-100">
                                                {selectedCluster.confidence.breakdown.evidenceReliability !== null
                                                    ? `${selectedCluster.confidence.breakdown.evidenceReliability}%`
                                                    : "Unavailable"}
                                            </div>
                                        </div>
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Independent Sources</div>
                                            <div className="font-bold text-slate-100">
                                                {selectedCluster.confidence.breakdown.independentSourceCount}
                                            </div>
                                        </div>
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Temporal Consistency</div>
                                            <div className="font-bold text-slate-100">
                                                {selectedCluster.confidence.breakdown.temporalConsistency !== null
                                                    ? `${selectedCluster.confidence.breakdown.temporalConsistency}%`
                                                    : "Unavailable"}
                                            </div>
                                        </div>
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Contradiction Penalty</div>
                                            <div className="font-bold text-rose-300">
                                                -{selectedCluster.confidence.breakdown.contradictionPenalty}%
                                            </div>
                                        </div>
                                        <div className="rounded bg-white/5 p-1.5">
                                            <div className="text-slate-400">Duplicate Penalty</div>
                                            <div className="font-bold text-amber-300">
                                                -{selectedCluster.confidence.breakdown.duplicatePenalty}%
                                            </div>
                                        </div>
                                    </div>
                                    <div className="text-[9px] text-slate-500">
                                        High cluster confidence reflects technical correlation quality and does not prove malicious intent.
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Event Clustering Timeline */}
                        <ClusterEventTimeline
                            relatedEventClusters={relatedEventClusters}
                            unscheduledGroup={report?.eventClustering?.unscheduledGroup || null}
                            timeWindowMinutes={report?.eventClustering?.timeWindowMinutes || 15}
                        />

                        {/* Expandable Cluster Explanation */}
                        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
                            <button
                                type="button"
                                onClick={() => setShowExplanationDetails((v) => !v)}
                                className="w-full flex items-center justify-between text-left text-[11px] font-bold text-white cursor-pointer"
                            >
                                <span>Cluster Explanation & Statements</span>
                                {showExplanationDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                            {showExplanationDetails && (
                                <div className="space-y-2 text-[10px]">
                                    {selectedCluster.explanation.aiSummary && (
                                        <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-2 text-cyan-200">
                                            <span className="px-1.5 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/20 text-[9px] font-bold mr-1.5">
                                                AI_HYPOTHESIS
                                            </span>
                                            {selectedCluster.explanation.aiSummary}
                                        </div>
                                    )}

                                    {[
                                        ...selectedCluster.explanation.observedFacts,
                                        ...selectedCluster.explanation.deterministicInferences,
                                        ...selectedCluster.explanation.semanticSuggestions,
                                        ...selectedCluster.explanation.aiHypotheses,
                                    ].map((st, idx) => (
                                        <div key={`${st.classification}-${idx}`} className="flex items-start gap-2 rounded border border-white/5 bg-white/5 p-1.5">
                                            <span className={`px-1.5 py-0.5 rounded border text-[8px] font-bold shrink-0 ${CLASSIFICATION_BADGE[st.classification]}`}>
                                                {st.classification}
                                            </span>
                                            <span className="text-slate-200">{st.statement}</span>
                                        </div>
                                    ))}

                                    {selectedCluster.explanation.contradictoryEvidence.length > 0 && (
                                        <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2 text-rose-200">
                                            <b>Contradictory Evidence ({selectedCluster.explanation.contradictoryEvidence.length}):</b>{" "}
                                            {selectedCluster.explanation.contradictoryEvidence.map((ce) => ce.reason || ce.relationshipId).join("; ")}
                                        </div>
                                    )}

                                    {selectedCluster.explanation.limitations.length > 0 && (
                                        <div className="text-slate-400">
                                            <b>Limitations:</b> {selectedCluster.explanation.limitations.join(" ")}
                                        </div>
                                    )}
                                    {selectedCluster.explanation.recommendedNextSteps.length > 0 && (
                                        <div className="text-slate-300">
                                            <b>Recommended Next Steps:</b> {selectedCluster.explanation.recommendedNextSteps.join(" • ")}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Analyst Review Workflow (6 actions) */}
                        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2.5">
                            <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff99]" />
                                <span>Analyst Cluster Review</span>
                            </div>

                            <textarea
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                                placeholder="Analyst reason / evidence note (required for Reject Cluster and Dispute Relationship)..."
                                rows={2}
                                className="w-full rounded-lg border border-white/10 bg-black/50 p-2 text-[11px] text-slate-200 placeholder-slate-500"
                            />

                            {/* Conditional Inputs for Merge / Separate / Dispute */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                                <select
                                    value={targetClusterId}
                                    onChange={(e) => setTargetClusterId(e.target.value)}
                                    aria-label="Target cluster for merge"
                                    className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                                >
                                    <option value="">Merge Target Cluster (optional)</option>
                                    {(report?.clusters || [])
                                        .filter((c) => c.clusterId !== selectedCluster.clusterId)
                                        .map((c) => (
                                            <option key={c.clusterId} value={c.clusterId}>
                                                {c.neutralLabel} ({c.clusterId})
                                            </option>
                                        ))}
                                </select>
                                <select
                                    value={disputeRelId}
                                    onChange={(e) => setDisputeRelId(e.target.value)}
                                    aria-label="Relationship to dispute"
                                    className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                                >
                                    <option value="">Dispute Relationship (optional)</option>
                                    {selectedCluster.relationships.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.sourceLabel} → {r.targetLabel} ({r.type})
                                        </option>
                                    ))}
                                </select>
                                <input
                                    type="text"
                                    value={splitGroupInput}
                                    onChange={(e) => setSplitGroupInput(e.target.value)}
                                    placeholder="Split IDs: ent_a,ent_b; ent_c"
                                    aria-label="Entity ID groups for separation"
                                    className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200 placeholder-slate-500"
                                />
                            </div>

                            {/* Merge / Separate Confirmation Step */}
                            {pendingConfirmAction && (
                                <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-amber-200">
                                    <span>Confirm recording <b>{pendingConfirmAction}</b> decision?</span>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={submittingReview}
                                            onClick={() => executeReview(pendingConfirmAction)}
                                            className="px-2 py-1 rounded bg-amber-500/30 border border-amber-400/50 text-white font-bold cursor-pointer"
                                        >
                                            Confirm
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPendingConfirmAction(null)}
                                            className="px-2 py-1 rounded bg-white/10 text-slate-300 cursor-pointer"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-wrap gap-1.5 text-[10px]">
                                <button type="button" disabled={submittingReview} onClick={() => executeReview("Accept Cluster")} className="px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 font-bold hover:bg-emerald-500/25 cursor-pointer">Accept Cluster</button>
                                <button type="button" disabled={submittingReview} onClick={() => executeReview("Needs More Evidence")} className="px-2.5 py-1 rounded border border-cyan-500/40 bg-cyan-500/15 text-cyan-300 font-bold hover:bg-cyan-500/25 cursor-pointer">Needs More Evidence</button>
                                <button type="button" disabled={submittingReview} onClick={() => executeReview("Dispute Relationship")} className="px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/15 text-amber-300 font-bold hover:bg-amber-500/25 cursor-pointer">Dispute Relationship</button>
                                <button type="button" disabled={submittingReview} onClick={() => executeReview("Reject Cluster")} className="px-2.5 py-1 rounded border border-rose-500/40 bg-rose-500/15 text-rose-300 font-bold hover:bg-rose-500/25 cursor-pointer">Reject Cluster</button>
                                <button type="button" disabled={submittingReview} onClick={() => setPendingConfirmAction("Merge Clusters")} className="px-2.5 py-1 rounded border border-indigo-500/40 bg-indigo-500/15 text-indigo-300 font-bold hover:bg-indigo-500/25 cursor-pointer">Merge Clusters</button>
                                <button type="button" disabled={submittingReview} onClick={() => setPendingConfirmAction("Separate Clusters")} className="px-2.5 py-1 rounded border border-purple-500/40 bg-purple-500/15 text-purple-300 font-bold hover:bg-purple-500/25 cursor-pointer">Separate Clusters</button>
                            </div>

                            {reviewBanner && (
                                <div className={`text-[10px] px-2.5 py-1.5 rounded border ${reviewBanner.type === "success" ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-300" : "border-rose-500/40 bg-rose-950/25 text-rose-300"}`}>
                                    {reviewBanner.text}
                                </div>
                            )}

                            {/* Append-Only Review History */}
                            <div className="pt-2 border-t border-white/10 space-y-1.5">
                                <div className="text-[10px] font-bold text-slate-300 flex items-center gap-1">
                                    <History className="w-3 h-3" />
                                    <span>Review History ({selectedCluster.reviewAuditTrail.length})</span>
                                </div>
                                {selectedCluster.reviewAuditTrail.length === 0 ? (
                                    <div className="text-[10px] text-slate-500">No analyst decisions recorded yet for this cluster.</div>
                                ) : (
                                    <div className="space-y-1 max-h-40 overflow-y-auto">
                                        {selectedCluster.reviewAuditTrail.map((entry, idx) => (
                                            <div key={`${entry.reviewedAt}-${idx}`} className="rounded border border-white/5 bg-black/40 p-1.5 text-[10px]">
                                                <div className="flex flex-wrap items-center justify-between gap-1">
                                                    <span className="font-bold text-white">{entry.action}</span>
                                                    <span className="text-slate-500">{new Date(entry.reviewedAt).toLocaleString()}</span>
                                                </div>
                                                {entry.note && <div className="text-slate-300">{entry.note}</div>}
                                                <div className="text-[9px] text-slate-500">
                                                    v{entry.assessmentVersion} • {entry.entityIds.length} entities • Cluster {entry.clusterId}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
