import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  FileSearch,
  Layers,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
  MitreMappingItem,
  MitreMappingReport,
  MitreReviewAction,
} from "../../types/intelligenceFoundation";

interface MitreAttackPanelProps {
  investigationId: string;
  onNavigateToFindings?: () => void;
  onNavigateToEvidence?: () => void;
}

function getMatrixCellStyle(item: MitreMappingItem): { label: string; cls: string } {
  if (item.analystReviewStatus === "Rejected") {
    return { label: "Rejected", cls: "border-rose-500/40 bg-rose-500/15 text-rose-300" };
  }
  if (item.analystReviewStatus === "Accepted") {
    return { label: "Analyst-Accepted", cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" };
  }
  if (item.validationStatus === "Supported" || item.validationStatus === "Partially Supported") {
    return { label: "Evidence-Supported", cls: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300" };
  }
  if (item.validationStatus === "Inferred") {
    return { label: "Inferred", cls: "border-indigo-500/40 bg-indigo-500/15 text-indigo-300" };
  }
  return { label: "Suggested", cls: "border-amber-500/40 bg-amber-500/15 text-amber-300" };
}

export const MitreAttackPanel: React.FC<MitreAttackPanelProps> = ({
  investigationId,
  onNavigateToFindings,
  onNavigateToEvidence,
}) => {
  const [report, setReport] = useState<MitreMappingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [tacticFilter, setTacticFilter] = useState<string>("All");
  const [techniqueSearch, setTechniqueSearch] = useState<string>("");
  const [validationFilter, setValidationFilter] = useState<string>("All");
  const [minConfidence, setMinConfidence] = useState<string>("");
  const [evidenceFilter, setEvidenceFilter] = useState<string>("All");
  const [reviewFilter, setReviewFilter] = useState<string>("All");

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const requestCounterRef = useRef<number>(0);

  const fetchMappings = useCallback(
    async (isRefresh = false) => {
      if (!investigationId) return;
      const reqId = ++requestCounterRef.current;

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const params: Record<string, any> = {};
        if (tacticFilter !== "All") params.tactic = tacticFilter;
        if (techniqueSearch.trim()) params.techniqueId = techniqueSearch.trim();
        if (validationFilter !== "All") params.validationStatus = validationFilter;
        if (reviewFilter !== "All") params.reviewStatus = reviewFilter;
        if (minConfidence !== "") params.minConfidence = Number(minConfidence);
        if (evidenceFilter === "with") params.hasEvidence = true;
        if (evidenceFilter === "without") params.hasEvidence = false;

        const data = isRefresh
          ? await OsintService.refreshMitreMappings(investigationId, params)
          : await OsintService.getMitreMappings(investigationId, params);

        if (reqId !== requestCounterRef.current) return;
        setReport(data);
      } catch (err: any) {
        if (reqId !== requestCounterRef.current) return;
        setError(err?.response?.data?.message || err?.message || "Failed to load MITRE ATT&CK mappings.");
      } finally {
        if (reqId === requestCounterRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [investigationId, tacticFilter, techniqueSearch, validationFilter, minConfidence, evidenceFilter, reviewFilter]
  );

  useEffect(() => {
    fetchMappings(false);
  }, [fetchMappings]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleReview = async (item: MitreMappingItem, action: MitreReviewAction) => {
    if (submittingId) return;
    const note = (reviewNotes[item.mappingId] || "").trim();
    if ((action === "Rejected" || action === "Disputed") && !note) {
      setReviewError(`Please enter a brief analyst note before marking "${action}".`);
      return;
    }

    setSubmittingId(item.mappingId);
    setReviewError(null);
    try {
      const res = await OsintService.reviewMitreMapping(investigationId, item.mappingId, { action, note });
      setReport((prev) => {
        if (!prev) return prev;
        const updatedMappings = prev.mappings.map((m) =>
          m.mappingId === item.mappingId ? res.data : m
        );
        return {
          ...prev,
          mappings: updatedMappings,
          summary: {
            ...prev.summary,
            acceptedCount: updatedMappings.filter((m) => m.analystReviewStatus === "Accepted").length,
            rejectedCount: updatedMappings.filter((m) => m.analystReviewStatus === "Rejected").length,
            pendingReviewCount: updatedMappings.filter((m) => m.analystReviewStatus === "Pending Review").length,
          },
        };
      });
      setReviewNotes((prev) => ({ ...prev, [item.mappingId]: "" }));
    } catch (err: any) {
      setReviewError(err?.response?.data?.message || err?.message || "Failed to save ATT&CK review.");
    } finally {
      setSubmittingId(null);
    }
  };

  const fallbackActive = Boolean(report?.aiExecution?.fallbackUsed);

  return (
    <div className="space-y-3 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#00ff99]" />
          <div>
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-[#00ff99]">
              MITRE ATT&CK Mapping
            </h4>
            <p className="text-[11px] text-slate-400">
              Evidence-backed Enterprise ATT&CK technique analysis (exposure ≠ confirmed adversary activity)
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
            onClick={() => fetchMappings(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1 rounded border border-[#00ff99]/40 bg-[#00ff99]/10 px-2.5 py-1 text-[11px] font-mono text-[#00ff99] hover:bg-[#00ff99]/20 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* Knowledge Base & Caution Banner */}
      {report?.knowledgeBase && (
        <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-mono text-cyan-300">{report.knowledgeBase.source}</span>{" "}
            <span className="text-slate-400">
              (v{report.knowledgeBase.version} • {report.knowledgeBase.tacticsCount} tactics,{" "}
              {report.knowledgeBase.parentTechniquesCount ?? report.knowledgeBase.techniquesCount} techniques
              {report.knowledgeBase.subTechniquesCount !== undefined
                ? `, ${report.knowledgeBase.subTechniquesCount} sub-techniques`
                : ""}
              {" • "}
              {report.knowledgeBase.isPartialSubset
                ? "Curated Partial Dataset"
                : "Complete Official Enterprise Dataset"}
              )
            </span>
          </div>
          <span className="text-[10px] text-amber-300">
            Suggested mappings require analyst review and do not prove active attack.
          </span>
        </div>
      )}

      {/* Tactic-by-Technique Matrix Visualization */}
      {report && report.tacticSummary.length > 0 && (
        <div className="rounded-lg border border-white/10 bg-[#0b101b] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase text-slate-300 font-semibold">
              ATT&CK Tactic Matrix
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">Analyst-Accepted</span>
              <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">Evidence-Supported</span>
              <span className="rounded border border-indigo-500/40 bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">Inferred</span>
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">Suggested</span>
              <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-rose-300">Rejected</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {report.tacticSummary.map((tac) => {
              const tacItems = report.mappings.filter(
                (m) => m.tacticId === tac.tacticId || m.tactics.some((t) => t.tacticId === tac.tacticId)
              );
              return (
                <div key={tac.tacticId} className="rounded border border-white/10 bg-black/40 p-2 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setTacticFilter((prev) => (prev === tac.tacticId ? "All" : tac.tacticId))}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="text-[10px] font-mono text-[#7efeff]">{tac.tacticId}</div>
                    <div className="text-[11px] font-semibold text-white truncate">{tac.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {tac.totalMappings} mapped • {tac.acceptedCount} accepted
                    </div>
                  </button>
                  <div className="space-y-1">
                    {tacItems.length > 0 ? (
                      tacItems.map((item) => {
                        const style = getMatrixCellStyle(item);
                        return (
                          <button
                            key={item.mappingId}
                            type="button"
                            onClick={() => setExpandedIds((prev) => ({ ...prev, [item.mappingId]: true }))}
                            className={`w-full text-left rounded border px-1.5 py-1 text-[10px] cursor-pointer ${style.cls}`}
                          >
                            <div className="font-mono font-bold">{item.techniqueId}</div>
                            <div className="truncate">{item.techniqueName}</div>
                          </button>
                        );
                      })
                    ) : (
                      <div className="text-[10px] text-slate-600 italic">No mappings</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 6 Filters */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
          <select
            aria-label="Filter by tactic"
            value={tacticFilter}
            onChange={(e) => setTacticFilter(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="All">All Tactics</option>
            {report.tacticSummary.map((t) => (
              <option key={t.tacticId} value={t.tacticId}>
                {t.tacticId} — {t.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label="Filter by technique"
            placeholder="Filter technique ID or name..."
            value={techniqueSearch}
            onChange={(e) => setTechniqueSearch(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
          />

          <select
            aria-label="Filter by validation status"
            value={validationFilter}
            onChange={(e) => setValidationFilter(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="All">All Validation States</option>
            <option value="Supported">Supported</option>
            <option value="Partially Supported">Partially Supported</option>
            <option value="Inferred">Inferred</option>
            <option value="Inconclusive">Inconclusive</option>
            <option value="Contradicted">Contradicted</option>
          </select>

          <select
            aria-label="Filter by minimum confidence"
            value={minConfidence}
            onChange={(e) => setMinConfidence(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="">All Confidence Levels</option>
            <option value="40">Confidence ≥ 40%</option>
            <option value="60">Confidence ≥ 60%</option>
            <option value="80">Confidence ≥ 80%</option>
          </select>

          <select
            aria-label="Filter by evidence availability"
            value={evidenceFilter}
            onChange={(e) => setEvidenceFilter(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="All">All Evidence Availability</option>
            <option value="with">With Supporting Evidence</option>
            <option value="without">Without Linked Evidence</option>
          </select>

          <select
            aria-label="Filter by analyst review status"
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="All">All Review States</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Accepted">Accepted</option>
            <option value="Further Investigation">Further Investigation</option>
            <option value="Disputed">Disputed</option>
            <option value="Rejected">Rejected</option>
          </select>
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
          Mapping normalized findings against MITRE ATT&CK Enterprise knowledge base...
        </div>
      )}

      {!loading && report && report.mappings.length === 0 && (
        <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center text-xs text-slate-400">
          No MITRE ATT&CK mappings matched the current filters or available behavioural evidence.
        </div>
      )}

      {/* Technique Cards */}
      {report && report.mappings.length > 0 && (
        <div className="space-y-2.5">
          {report.mappings.map((item) => {
            const isExpanded = Boolean(expandedIds[item.mappingId]);
            const cellStyle = getMatrixCellStyle(item);

            return (
              <div key={item.mappingId} className="rounded-lg border border-white/10 bg-black/40 p-3 space-y-2.5">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={item.techniqueUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-[#7efeff]/40 bg-[#7efeff]/10 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#7efeff] hover:bg-[#7efeff]/20"
                      >
                        <span>{item.techniqueId}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                      <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {item.tacticId} • {item.tacticName}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] ${cellStyle.cls}`}>
                        {item.analystReviewStatus !== "Pending Review" ? item.analystReviewStatus : cellStyle.label}
                      </span>
                      <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {item.validationStatus}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-white">
                      {item.techniqueName}
                      {item.parentTechniqueId && (
                        <span className="ml-2 text-[10px] font-normal text-slate-400">
                          (Sub-technique of {item.parentTechniqueId})
                        </span>
                      )}
                    </div>

                    {item.subTechniques.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                        <span>Sub-techniques:</span>
                        {item.subTechniques.map((st) => (
                          <a
                            key={st.techniqueId}
                            href={st.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded bg-white/5 px-1.5 py-0.5 text-slate-300 hover:text-[#7efeff]"
                          >
                            {st.techniqueId} ({st.name})
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleExpand(item.mappingId)}
                    className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <span>{isExpanded ? "Hide Details" : "Explain"}</span>
                    {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Five Independent Mapping Dimensions */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-[11px]">
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Evidence Support</div>
                    <div className="font-mono font-bold text-cyan-300">{item.confidence.evidenceSupportScore}%</div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Behavioural Relevance</div>
                    <div className="font-mono font-bold text-indigo-300">{item.confidence.behaviouralRelevanceScore}%</div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Mapping Confidence</div>
                    <div className="font-mono font-bold text-[#00ff99]">
                      {item.confidence.mappingConfidenceScore}% ({item.confidence.mappingConfidenceLabel})
                    </div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">AI Suggestion Score</div>
                    <div className="font-mono font-bold text-amber-300">
                      {item.confidence.aiSuggestionConfidence !== null ? `${item.confidence.aiSuggestionConfidence}%` : "Unavailable"}
                    </div>
                  </div>
                  <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                    <div className="text-[10px] text-slate-400">Analyst Validation</div>
                    <div className="font-mono font-bold text-slate-200">{item.confidence.analystValidationStatus}</div>
                  </div>
                </div>

                {/* Navigation to Original Findings & Evidence */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-slate-400">Supporting Findings ({item.supportingFindings.length}):</span>
                    {item.supportingFindings.slice(0, 3).map((sf) => (
                      <span key={sf.recordId} className="rounded bg-white/5 px-1.5 py-0.5 text-slate-200">
                        {sf.title}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {onNavigateToFindings && (
                      <button
                        type="button"
                        onClick={onNavigateToFindings}
                        className="inline-flex items-center gap-1 text-[10px] text-[#00ff99] hover:underline cursor-pointer"
                      >
                        <span>Findings</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                    {onNavigateToEvidence && (
                      <button
                        type="button"
                        onClick={onNavigateToEvidence}
                        className="inline-flex items-center gap-1 text-[10px] text-[#7efeff] hover:underline cursor-pointer"
                      >
                        <FileSearch className="h-3 w-3" />
                        <span>Evidence ({item.supportingEvidenceIds.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Explanation */}
                {isExpanded && item.explanation && (
                  <div className="space-y-2 rounded-lg border border-white/10 bg-[#070b13] p-3 text-[11px] text-slate-300">
                    <div>
                      <span className="font-semibold text-white">Why Suggested: </span>
                      <span>{item.explanation.whySuggested}</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div>
                        <div className="font-semibold text-[#00ff99] mb-1">Directly Observed</div>
                        <p className="text-slate-300">{item.explanation.directlyObserved}</p>
                      </div>
                      <div>
                        <div className="font-semibold text-indigo-300 mb-1">Inferred Behaviour</div>
                        <p className="text-slate-300">{item.explanation.inferredBehaviour}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 border-t border-white/10">
                      <div>
                        <div className="font-semibold text-amber-300 mb-1">Missing Evidence & Prerequisites</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {(item.explanation.missingEvidence || []).length > 0 ? (
                            item.explanation.missingEvidence.map((m, idx) => <li key={idx}>{m}</li>)
                          ) : (
                            <li className="text-slate-500">None noted.</li>
                          )}
                        </ul>
                      </div>
                      <div>
                        <div className="font-semibold text-rose-300 mb-1">Limitations & Contradictions</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {[...(item.explanation.contradictoryEvidence || []), ...(item.explanation.confidenceLimitations || [])].map(
                            (lim, idx) => (
                              <li key={idx}>{lim}</li>
                            )
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="text-[10px] font-mono text-slate-400 pt-1 border-t border-white/10">
                      Score Formula: {item.confidence.breakdown.formula} (Conflict Penalty: {item.confidence.breakdown.conflictPenalty})
                    </div>
                  </div>
                )}

                {/* Analyst Review Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-white/10">
                  <input
                    type="text"
                    placeholder="Analyst note (required for Reject / Dispute)..."
                    value={reviewNotes[item.mappingId] || ""}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [item.mappingId]: e.target.value }))
                    }
                    className="flex-1 rounded border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] text-white placeholder-slate-500"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={submittingId === item.mappingId}
                      onClick={() => handleReview(item, "Accepted")}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.mappingId}
                      onClick={() => handleReview(item, "Investigate")}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <Search className="h-3 w-3" />
                      <span>Investigate</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.mappingId}
                      onClick={() => handleReview(item, "Disputed")}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldAlert className="h-3 w-3" />
                      <span>Dispute</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.mappingId}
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

      {report && report.unmappedFindings.length > 0 && (
        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 font-semibold text-slate-300 mb-1">
            <AlertTriangle className="h-3.5 w-3.5 text-slate-400" />
            <span>Unmapped Findings ({report.unmappedFindings.length})</span>
          </div>
          <p className="text-[10px] text-slate-500">
            The following findings were intentionally left unmapped because no defensible ATT&CK behavioural link exists:{" "}
            {report.unmappedFindings.map((u) => u.title).join(", ")}.
          </p>
        </div>
      )}
    </div>
  );
};
