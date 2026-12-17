import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  GitMerge,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
  MultiToolCorrelationItem,
  MultiToolCorrelationReport,
  MultiToolReviewAction,
} from "../../types/intelligenceFoundation";

interface MultiToolCorrelationPanelProps {
  investigationId: string;
  onNavigateToFindings?: () => void;
}

const REVIEW_BADGE_CLASS: Record<string, string> = {
  Accepted: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  Rejected: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  Disputed: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  "Further Investigation": "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  "Pending Review": "border-slate-500/40 bg-slate-500/15 text-slate-300",
};

export const MultiToolCorrelationPanel: React.FC<MultiToolCorrelationPanelProps> = ({
  investigationId,
  onNavigateToFindings,
}) => {
  const [report, setReport] = useState<MultiToolCorrelationReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [sourceToolFilter, setSourceToolFilter] = useState<string>("All");
  const [typeFilter, setTypeFilter] = useState<string>("All");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const requestCounterRef = useRef<number>(0);

  const fetchCorrelations = useCallback(
    async (isRefresh = false) => {
      if (!investigationId) return;
      const reqId = ++requestCounterRef.current;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = {
          sourceTool: sourceToolFilter !== "All" ? sourceToolFilter : undefined,
          correlationType: typeFilter !== "All" ? typeFilter : undefined,
        };
        const data = isRefresh
          ? await OsintService.refreshMultiToolCorrelations(investigationId, params)
          : await OsintService.getMultiToolCorrelations(investigationId, params);

        if (reqId !== requestCounterRef.current) return;
        setReport(data);
      } catch (err: any) {
        if (reqId !== requestCounterRef.current) return;
        setError(err?.response?.data?.message || err?.message || "Failed to load multi-tool correlations.");
      } finally {
        if (reqId === requestCounterRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [investigationId, sourceToolFilter, typeFilter]
  );

  useEffect(() => {
    fetchCorrelations(false);
  }, [fetchCorrelations]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleReview = async (item: MultiToolCorrelationItem, action: MultiToolReviewAction) => {
    if (submittingId) return;
    const note = (reviewNotes[item.correlationId] || "").trim();
    if ((action === "Rejected" || action === "Disputed") && !note) {
      setReviewError(`Please enter a brief analyst note before marking "${action}".`);
      return;
    }

    setSubmittingId(item.correlationId);
    setReviewError(null);
    try {
      const res = await OsintService.reviewMultiToolCorrelation(investigationId, item.correlationId, {
        action,
        note,
      });
      setReport((prev) => {
        if (!prev) return prev;
        const updatedList = prev.correlations.map((c) =>
          c.correlationId === item.correlationId ? res.data : c
        );
        return {
          ...prev,
          correlations: updatedList,
          summary: {
            ...prev.summary,
            pendingReviewCount: updatedList.filter((c) => c.analystReviewStatus === "Pending Review").length,
          },
        };
      });
      setReviewNotes((prev) => ({ ...prev, [item.correlationId]: "" }));
    } catch (err: any) {
      setReviewError(err?.response?.data?.message || err?.message || "Failed to save correlation review.");
    } finally {
      setSubmittingId(null);
    }
  };

  const fallbackActive = Boolean(report?.aiExecution?.fallbackUsed);

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-[#0b101b]/90 p-3 sm:p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <GitMerge className="h-4 w-4 text-[#7efeff]" />
          <div>
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-[#7efeff]">
              Multi-Tool Finding Correlation
            </h4>
            <p className="text-[11px] text-slate-400">
              Cross-tool indicator links, semantic suggestions, duplicates, and contradictions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {report && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                fallbackActive
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
              }`}
            >
              <Cpu className="h-3 w-3" />
              <span>{fallbackActive ? "Deterministic Mode (Ollama Offline)" : "AI-Assisted Active"}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => fetchCorrelations(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1 rounded border border-[#7efeff]/40 bg-[#7efeff]/10 px-2.5 py-1 text-[11px] font-mono text-[#7efeff] hover:bg-[#7efeff]/20 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      {report && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Correlations</div>
            <div className="text-sm font-bold text-white">{report.summary.totalCorrelations}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Cross-Tool</div>
            <div className="text-sm font-bold text-[#7efeff]">{report.summary.crossToolLinks}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Semantic</div>
            <div className="text-sm font-bold text-indigo-300">{report.summary.semanticSuggestions}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Duplicates</div>
            <div className="text-sm font-bold text-amber-300">{report.summary.duplicateOrOverlappingCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Contradictions</div>
            <div className="text-sm font-bold text-rose-300">{report.summary.contradictionsCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <div className="text-slate-400">Pending Review</div>
            <div className="text-sm font-bold text-slate-200">{report.summary.pendingReviewCount}</div>
          </div>
        </div>
      )}

      {/* Filters */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Source Tool</span>
            <select
              aria-label="Filter by source tool"
              value={sourceToolFilter}
              onChange={(e) => setSourceToolFilter(e.target.value)}
              className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="All">All Source Tools</option>
              {(report.availableSourceTools || []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Correlation Type</span>
            <select
              aria-label="Filter by correlation type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="All">All Correlation Types</option>
              {(report.availableCorrelationTypes || []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {reviewError && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-2 text-xs text-amber-200">
          {reviewError}
        </div>
      )}

      {loading && !report && (
        <div className="py-6 text-center text-xs font-mono text-slate-400">
          Analyzing normalized multi-tool intelligence records...
        </div>
      )}

      {!loading && report && report.correlations.length === 0 && (
        <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center text-xs text-slate-400">
          No multi-tool correlations matched the current filters or available evidence.
        </div>
      )}

      {/* Correlation Cards */}
      {report && report.correlations.length > 0 && (
        <div className="space-y-2.5">
          {report.correlations.map((item) => {
            const isExpanded = Boolean(expandedIds[item.correlationId]);
            const reviewBadge = REVIEW_BADGE_CLASS[item.analystReviewStatus] || REVIEW_BADGE_CLASS["Pending Review"];

            return (
              <div
                key={item.correlationId}
                className="rounded-lg border border-white/10 bg-black/40 p-3 space-y-2.5"
              >
                {/* Card Top */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[#7efeff]/30 bg-[#7efeff]/10 px-1.5 py-0.5 text-[10px] font-mono text-[#7efeff]">
                        {item.correlationType}
                      </span>
                      {item.duplicateClassification && (
                        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {item.duplicateClassification}
                        </span>
                      )}
                      {item.contradiction && (
                        <span className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300">
                          <AlertTriangle className="h-3 w-3" />
                          <span>Contradiction: {item.contradiction.validationStatus}</span>
                        </span>
                      )}
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] ${reviewBadge}`}>
                        {item.analystReviewStatus}
                      </span>
                    </div>

                    <div className="text-xs font-medium text-white break-words">
                      {item.aiExplanation?.summary || item.correlationId}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                      <span>Tools:</span>
                      {item.sourceTools.map((tool) => (
                        <span key={tool} className="rounded bg-white/5 px-1.5 py-0.5 text-slate-300">
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleExpand(item.correlationId)}
                    className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <span>{isExpanded ? "Hide Details" : "Explain"}</span>
                    {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Four Separate Scoring & Validation Dimensions */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Deterministic Score</div>
                    <div className="font-mono font-bold text-[#00ff99]">
                      {item.deterministicScore}% ({item.deterministicLabel})
                    </div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Evidence Confidence</div>
                    <div className="font-mono font-bold text-cyan-300">
                      {item.evidenceConfidence !== null ? `${item.evidenceConfidence}%` : "Unavailable"}
                    </div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">AI Semantic Similarity</div>
                    <div className="font-mono font-bold text-indigo-300">
                      {item.aiSemanticSimilarity !== null ? `${item.aiSemanticSimilarity}%` : "Unavailable"}
                    </div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Validation Status</div>
                    <div className="font-mono font-bold text-slate-200">{item.validationStatus}</div>
                  </div>
                </div>

                {/* Related Findings & Navigation */}
                {item.relatedFindingReferences.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-slate-400" />
                      <span className="text-slate-400">Related Findings:</span>
                      {item.relatedFindingReferences.map((rf) => (
                        <span key={rf.recordId} className="rounded bg-white/5 px-1.5 py-0.5 text-slate-200">
                          {rf.title}
                        </span>
                      ))}
                    </div>
                    {onNavigateToFindings && (
                      <button
                        type="button"
                        onClick={onNavigateToFindings}
                        className="inline-flex items-center gap-1 text-[10px] text-[#00ff99] hover:underline cursor-pointer"
                      >
                        <span>Open Findings</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

                {/* Expandable Explanation & Evidence */}
                {isExpanded && item.aiExplanation && (
                  <div className="space-y-2 rounded-lg border border-white/10 bg-[#070b13] p-3 text-[11px] text-slate-300">
                    <div>
                      <span className="font-semibold text-white">Why Related: </span>
                      <span>{item.aiExplanation.whyRelated}</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div>
                        <div className="font-semibold text-[#00ff99] mb-1">Directly Observed</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                          {(item.aiExplanation.directlyObserved || []).length > 0 ? (
                            item.aiExplanation.directlyObserved.map((d, idx) => <li key={idx}>{d}</li>)
                          ) : (
                            <li className="text-slate-500">No direct observations recorded.</li>
                          )}
                        </ul>
                      </div>
                      <div>
                        <div className="font-semibold text-amber-300 mb-1">Inferred & Limitations</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                          {[...(item.aiExplanation.inferred || []), ...(item.aiExplanation.confidenceLimitations || [])].map(
                            (inf, idx) => (
                              <li key={idx}>{inf}</li>
                            )
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 border-t border-white/10">
                      <div>
                        <div className="font-semibold text-cyan-300 mb-1">
                          Supporting Evidence ({item.supportingEvidenceReferences.length})
                        </div>
                        {item.supportingEvidenceReferences.length > 0 ? (
                          <ul className="space-y-1">
                            {item.supportingEvidenceReferences.map((ev, idx) => (
                              <li key={idx} className="rounded bg-white/5 px-2 py-1 text-[10px]">
                                <span className="text-cyan-300 font-mono">[{ev.sourceModule}]</span>{" "}
                                {ev.description || ev.evidenceId}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="text-slate-500">None linked.</div>
                        )}
                      </div>
                      <div>
                        <div className="font-semibold text-rose-300 mb-1">
                          Conflicting Evidence ({item.conflictingEvidenceReferences.length})
                        </div>
                        {item.conflictingEvidenceReferences.length > 0 ? (
                          <ul className="space-y-1">
                            {item.conflictingEvidenceReferences.map((ev, idx) => (
                              <li key={idx} className="rounded bg-rose-950/30 border border-rose-500/20 px-2 py-1 text-[10px]">
                                <span className="text-rose-300 font-mono">[{ev.sourceModule}]</span>{" "}
                                {ev.description || ev.evidenceId}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="text-slate-500">No conflicting evidence.</div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Analyst Review Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-white/10">
                  <input
                    type="text"
                    placeholder="Analyst note (required for Reject / Dispute)..."
                    value={reviewNotes[item.correlationId] || ""}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [item.correlationId]: e.target.value }))
                    }
                    className="flex-1 rounded border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] text-white placeholder-slate-500"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={submittingId === item.correlationId}
                      onClick={() => handleReview(item, "Accepted")}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.correlationId}
                      onClick={() => handleReview(item, "Investigate")}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Search className="h-3 w-3" />
                      <span>Investigate</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.correlationId}
                      onClick={() => handleReview(item, "Disputed")}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldAlert className="h-3 w-3" />
                      <span>Dispute</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.correlationId}
                      onClick={() => handleReview(item, "Rejected")}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="h-3 w-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
