import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Layers,
    RefreshCw,
    AlertTriangle,
    CheckCircle2,
    Sparkles,
    ArrowUpRight,
    Shield,
    Search,
    Network,
    GitCompare,
    FileCheck2,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
    UnifiedFindingCrossReference,
    UnifiedIntelligenceReport,
    UnifiedModuleStatus,
} from "../../types/unifiedIntelligence";

interface Props {
    investigationId: string;
    riskScore?: number | null;
    onNavigateTab?: (tab: string) => void;
}

const STATUS_BADGE: Record<UnifiedModuleStatus, string> = {
    SUCCESS: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    PARTIAL: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    FAILED: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    NOT_AVAILABLE: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

const MODULE_LABELS: Record<keyof UnifiedIntelligenceReport["moduleExecution"], { label: string; tab: string }> = {
    multiToolCorrelation: { label: "Multi-Tool Correlation", tab: "correlation" },
    mitreMapping: { label: "MITRE ATT&CK v20.1", tab: "mitre-attack" },
    semanticSearch: { label: "Semantic Search Index", tab: "semantic-search" },
    secondOpinion: { label: "Second-Opinion XAI", tab: "second-opinion" },
    entityClustering: { label: "Entity & Event Clustering", tab: "entity-clusters" },
};

export const UnifiedIntelligencePanel: React.FC<Props> = ({
    investigationId,
    riskScore = null,
    onNavigateTab,
}) => {
    const [report, setReport] = useState<UnifiedIntelligenceReport | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [isStaleResult, setIsStaleResult] = useState<boolean>(false);
    const [useAi, setUseAi] = useState<boolean>(false);
    const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);

    const reqSeqRef = useRef<number>(0);

    const loadUnified = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const data = await OsintService.getUnifiedIntelligence(investigationId, { useAi: false });
            if (seq !== reqSeqRef.current) return;
            setReport(data);
            setIsStaleResult(false);
            const firstId = Object.keys(data.findingCrossReferenceIndex || {})[0] || null;
            setSelectedFindingId((prev) => (prev && data.findingCrossReferenceIndex?.[prev] ? prev : firstId));
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to load unified intelligence.");
        } finally {
            if (seq === reqSeqRef.current) setLoading(false);
        }
    }, [investigationId]);

    useEffect(() => {
        loadUnified();
    }, [loadUnified]);

    const handleRefresh = async () => {
        if (refreshing) return;
        const seq = ++reqSeqRef.current;
        setRefreshing(true);
        setError(null);
        try {
            const data = await OsintService.refreshUnifiedIntelligence(investigationId, { useAi });
            if (seq !== reqSeqRef.current) return;
            setReport(data);
            setIsStaleResult(false);
            const firstId = Object.keys(data.findingCrossReferenceIndex || {})[0] || null;
            setSelectedFindingId((prev) => (prev && data.findingCrossReferenceIndex?.[prev] ? prev : firstId));
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            // Preserve previous usable result and mark it stale
            if (report) setIsStaleResult(true);
            setError(err?.response?.data?.message || err?.message || "Failed to refresh unified intelligence.");
        } finally {
            if (seq === reqSeqRef.current) setRefreshing(false);
        }
    };

    const crossRefList = useMemo<UnifiedFindingCrossReference[]>(
        () => Object.values(report?.findingCrossReferenceIndex || {}),
        [report]
    );

    const selectedFinding = useMemo<UnifiedFindingCrossReference | null>(() => {
        if (!selectedFindingId) return crossRefList[0] || null;
        return report?.findingCrossReferenceIndex?.[selectedFindingId] || crossRefList[0] || null;
    }, [report, crossRefList, selectedFindingId]);

    if (loading && !report) {
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-6 text-center text-xs text-slate-400">
                Orchestrating unified intelligence across all five modules...
            </div>
        );
    }

    return (
        <div className="space-y-4 text-slate-200">
            {/* Header & Refresh */}
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <Layers className="w-4 h-4 text-[#00ff99]" />
                            <span className="text-xs font-bold text-[#00ff99]">UNIFIED INTELLIGENCE ORCHESTRATOR</span>
                            {report && (
                                <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${STATUS_BADGE[report.overallStatus]}`}>
                                    {report.overallStatus}
                                </span>
                            )}
                            {isStaleResult && (
                                <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                                    STALE (REFRESH FAILED)
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-400">
                            Consolidated cross-module intelligence view. Original finding confidence, risk score, MITRE confidence, Second-Opinion score, and cluster confidence are preserved independently.
                        </p>
                        {report && (
                            <div className="text-[10px] text-slate-500">
                                Generated: {new Date(report.generatedAt).toLocaleString()} • Duration: {report.executionDurationMs}ms • Mode: {report.aiMetadata.mode}
                                {report.fromCache ? " (Cached)" : ""}
                            </div>
                        )}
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
                            AI Enrichment (qwen3:4b)
                        </label>
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={refreshing}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-[#7efeff] text-[11px] font-bold hover:bg-cyan-500/25 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                            {refreshing ? "Refreshing..." : "Refresh Unified"}
                        </button>
                    </div>
                </div>

                {error && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-[11px] text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                {report && report.warnings.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5 text-[10px] text-amber-200">
                        {report.warnings.join(" | ")}
                    </div>
                )}

                {/* Overview KPIs */}
                {report && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Correlated Pairs</div>
                            <div className="text-sm font-bold text-white">
                                {report.summaries.multiToolCorrelation?.totalCorrelations ?? "Unavailable"}
                            </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">MITRE Techniques</div>
                            <div className="text-sm font-bold text-[#7efeff]">
                                {report.summaries.mitreMapping?.totalMappings ?? "Unavailable"}
                            </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">SO Challenged</div>
                            <div className="text-sm font-bold text-amber-300">
                                {report.summaries.secondOpinion
                                    ? (report.summaries.secondOpinion.contradictedCount || 0) +
                                      (report.summaries.secondOpinion.partiallySupportedCount || 0)
                                    : "Unavailable"}
                            </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Entity Clusters</div>
                            <div className="text-sm font-bold text-emerald-300">
                                {report.summaries.entityClustering?.totalClusters ?? "Unavailable"}
                            </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Event Clusters</div>
                            <div className="text-sm font-bold text-cyan-300">
                                {report.summaries.entityClustering?.totalEventClusters ?? "Unavailable"}
                            </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Contradictions</div>
                            <div className="text-sm font-bold text-rose-300">
                                {report.summaries.sharedContradictionsCount}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Five Advanced Intelligence Modules */}
            {report && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(Object.keys(MODULE_LABELS) as Array<keyof UnifiedIntelligenceReport["moduleExecution"]>).map((key) => {
                        const exec = report.moduleExecution[key];
                        const meta = MODULE_LABELS[key];
                        return (
                            <div key={key} className="rounded-xl border border-white/10 bg-[#0b101b] p-2.5 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                                        {key === "multiToolCorrelation" && <GitCompare className="w-3.5 h-3.5 text-cyan-400" />}
                                        {key === "mitreMapping" && <Shield className="w-3.5 h-3.5 text-emerald-400" />}
                                        {key === "semanticSearch" && <Search className="w-3.5 h-3.5 text-purple-400" />}
                                        {key === "secondOpinion" && <FileCheck2 className="w-3.5 h-3.5 text-amber-400" />}
                                        {key === "entityClustering" && <Network className="w-3.5 h-3.5 text-[#00ff99]" />}
                                        <span>{meta.label}</span>
                                    </span>
                                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${STATUS_BADGE[exec.status]}`}>
                                        {exec.status}
                                    </span>
                                </div>

                                <div className="text-[10px] text-slate-400">
                                    {exec.status === "FAILED" && (
                                        <span className="text-rose-300">Error: {exec.error || "Module execution failed"}</span>
                                    )}
                                    {exec.status === "NOT_AVAILABLE" && (
                                        <span>{exec.reason || "Module unavailable"}</span>
                                    )}
                                    {exec.status === "SUCCESS" && key === "multiToolCorrelation" && (
                                        <span>
                                            {report.summaries.multiToolCorrelation?.totalCorrelations ?? 0} correlation(s) •{" "}
                                            {report.summaries.multiToolCorrelation?.pendingReviewCount ?? 0} pending review
                                        </span>
                                    )}
                                    {exec.status === "SUCCESS" && key === "mitreMapping" && (
                                        <span>
                                            {report.summaries.mitreMapping?.totalMappings ?? 0} technique(s) •{" "}
                                            {report.summaries.mitreMapping?.evidenceSupportedCount ?? 0} evidence-supported
                                        </span>
                                    )}
                                    {exec.status === "SUCCESS" && key === "semanticSearch" && (
                                        <span>
                                            {report.summaries.semanticSearch?.totalIndexedRecords ?? 0} indexed •{" "}
                                            {report.summaries.semanticSearch?.embeddedRecords ?? 0} embedded ({report.summaries.semanticSearch?.configuredEmbeddingModel || "nomic-embed-text"})
                                        </span>
                                    )}
                                    {exec.status === "SUCCESS" && key === "secondOpinion" && (
                                        <span>
                                            {report.summaries.secondOpinion?.totalEvaluated ?? 0} evaluated •{" "}
                                            {report.summaries.secondOpinion?.supportedCount ?? 0} supported
                                        </span>
                                    )}
                                    {exec.status === "SUCCESS" && key === "entityClustering" && (
                                        <span>
                                            {report.summaries.entityClustering?.totalEntities ?? 0} entities •{" "}
                                            {report.summaries.entityClustering?.totalClusters ?? 0} clusters •{" "}
                                            {report.summaries.entityClustering?.unscheduledEventCount ?? 0} unscheduled events
                                        </span>
                                    )}
                                </div>

                                {onNavigateTab && (
                                    <button
                                        type="button"
                                        onClick={() => onNavigateTab(meta.tab)}
                                        className="inline-flex items-center gap-1 text-[10px] text-[#7efeff] hover:underline cursor-pointer"
                                    >
                                        Open Module <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Cross-Module Finding Explorer */}
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff99]" />
                        <span>Cross-Module Finding Explorer ({crossRefList.length})</span>
                    </div>
                    {riskScore !== null && (
                        <span className="text-[10px] text-slate-400">
                            Investigation Risk Score: <b className="text-amber-300">{riskScore}/100</b> (Separate from finding confidence)
                        </span>
                    )}
                </div>

                {crossRefList.length === 0 ? (
                    <div className="text-[11px] text-slate-400 py-2">
                        No correlated findings available yet for cross-module exploration.
                    </div>
                ) : (
                    <>
                        <div className="flex flex-wrap gap-1.5">
                            {crossRefList.map((f) => {
                                const isSel = selectedFinding?.findingId === f.findingId;
                                return (
                                    <button
                                        key={f.findingId}
                                        type="button"
                                        onClick={() => setSelectedFindingId(f.findingId)}
                                        className={`px-2 py-1 rounded-lg border text-[10px] transition-all cursor-pointer ${
                                            isSel
                                                ? "border-[#00ff99]/60 bg-emerald-950/30 text-white font-bold"
                                                : "border-white/10 bg-black/30 text-slate-300 hover:border-white/25"
                                        }`}
                                    >
                                        {f.title}
                                    </button>
                                );
                            })}
                        </div>

                        {selectedFinding && (
                            <div className="rounded-xl border border-white/10 bg-black/35 p-3 space-y-2.5 text-[11px]">
                                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/10 pb-2">
                                    <div>
                                        <div className="font-bold text-white">{selectedFinding.title}</div>
                                        <div className="text-[10px] font-mono text-slate-400">
                                            ID: {selectedFinding.findingId} • Severity: {selectedFinding.severity || "Unknown"}
                                        </div>
                                    </div>
                                    <div className="text-right text-[10px]">
                                        <div className="text-slate-400">
                                            Original Confidence:{" "}
                                            <b className="text-white">
                                                {selectedFinding.originalConfidence !== null ? `${selectedFinding.originalConfidence}%` : "Unavailable"}
                                            </b>
                                        </div>
                                        {selectedFinding.secondOpinion && (
                                            <div className="text-cyan-300">
                                                Second-Opinion Proposed:{" "}
                                                <b>
                                                    {selectedFinding.secondOpinion.proposedConfidence !== null
                                                        ? `${selectedFinding.secondOpinion.proposedConfidence}%`
                                                        : "Insufficient Data"}
                                                </b>{" "}
                                                ({selectedFinding.secondOpinion.verdict})
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Evidence & Provenance */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                                    <div className="rounded border border-emerald-500/25 bg-emerald-950/15 p-2">
                                        <div className="font-bold text-emerald-300 mb-1">
                                            Supporting Evidence ({selectedFinding.supportingEvidence.length})
                                        </div>
                                        {selectedFinding.supportingEvidence.length === 0 ? (
                                            <div className="text-slate-500">None linked</div>
                                        ) : (
                                            <div className="text-slate-300 break-all">
                                                {selectedFinding.supportingEvidence.slice(0, 4).join(" | ")}
                                            </div>
                                        )}
                                    </div>
                                    <div className="rounded border border-rose-500/25 bg-rose-950/15 p-2">
                                        <div className="font-bold text-rose-300 mb-1">
                                            Contradictory Evidence ({selectedFinding.contradictoryEvidence.length})
                                        </div>
                                        {selectedFinding.contradictoryEvidence.length === 0 ? (
                                            <div className="text-slate-500">No contradictions detected</div>
                                        ) : (
                                            <div className="text-rose-200 break-all">
                                                {selectedFinding.contradictoryEvidence.slice(0, 4).join(" | ")}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Cross-Module References */}
                                <div className="space-y-1.5 text-[10px]">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                            OBSERVED_FACT
                                        </span>
                                        <span className="text-slate-300">
                                            Source: {selectedFinding.provenance?.sourceModule || "Correlated Findings"}
                                        </span>
                                    </div>

                                    {selectedFinding.mitreTechniques.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                                                DETERMINISTIC_INFERENCE
                                            </span>
                                            <span className="text-slate-300">
                                                MITRE ATT&CK:{" "}
                                                {selectedFinding.mitreTechniques
                                                    .map((m) => `${m.techniqueId} (${m.moduleConfidence ?? "N/A"}% conf, ${m.status})`)
                                                    .join(", ")}
                                            </span>
                                        </div>
                                    )}

                                    {selectedFinding.correlations.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                                                DETERMINISTIC_INFERENCE
                                            </span>
                                            <span className="text-slate-300">
                                                Multi-Tool Correlations: {selectedFinding.correlations.length} ({selectedFinding.correlations[0].status})
                                            </span>
                                        </div>
                                    )}

                                    {selectedFinding.entityClusters.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-bold">
                                                CLUSTER_LINK
                                            </span>
                                            <span className="text-slate-300">
                                                Clusters:{" "}
                                                {selectedFinding.entityClusters
                                                    .map((c) => `${c.neutralLabel} (${c.moduleConfidence ?? "N/A"}% conf, ${c.status})`)
                                                    .join(", ")}
                                            </span>
                                        </div>
                                    )}

                                    {selectedFinding.semanticRecords.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[9px] font-bold">
                                                SEMANTIC_SUGGESTION
                                            </span>
                                            <span className="text-slate-300">
                                                Semantic Index: {selectedFinding.semanticRecords.length} record(s) indexed (relevance separate from evidence confidence)
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};
