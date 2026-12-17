import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  FileSearch,
  History,
  HelpCircle,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
  ClassifiedStatement,
  SecondOpinionAssessment,
  SecondOpinionReport,
  SecondOpinionReviewAction,
} from "../../types/secondOpinion";

interface SecondOpinionPanelProps {
  investigationId: string;
  onNavigateTab?: (tab: "correlated-findings" | "evidence" | "correlation" | "mitre-attack") => void;
}

const VERDICT_STYLE: Record<string, string> = {
  Supported: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  "Partially Supported": "border-amber-500/40 bg-amber-500/15 text-amber-300",
  Contradicted: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  "Insufficient Evidence": "border-slate-500/40 bg-slate-500/15 text-slate-300",
  "Unable to Assess": "border-slate-600/40 bg-slate-700/20 text-slate-400",
};

const STATEMENT_BADGE: Record<ClassifiedStatement["classification"], { label: string; cls: string }> = {
  OBSERVED_FACT: { label: "OBSERVED_FACT", cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" },
  DETERMINISTIC_INFERENCE: { label: "DETERMINISTIC_INFERENCE", cls: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300" },
  AI_HYPOTHESIS: { label: "AI_HYPOTHESIS", cls: "border-purple-500/40 bg-purple-500/15 text-purple-300" },
};

const DIMENSION_LABELS: Array<{ key: keyof SecondOpinionAssessment["xaiExplanation"]["evidenceReliabilityBreakdown"]["items"][number]["dimensions"]; label: string }> = [
  { key: "sourceQuality", label: "Source Quality" },
  { key: "sourceIndependence", label: "Source Independence" },
  { key: "evidenceFreshness", label: "Evidence Freshness" },
  { key: "evidenceDirectness", label: "Evidence Directness" },
  { key: "crossToolCorroboration", label: "Cross-Tool Corroboration" },
  { key: "evidenceConsistency", label: "Evidence Consistency" },
  { key: "provenanceCompleteness", label: "Provenance Completeness" },
];

export const SecondOpinionPanel: React.FC<SecondOpinionPanelProps> = ({
  investigationId,
  onNavigateTab,
}) => {
  const [report, setReport] = useState<SecondOpinionReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [useAi, setUseAi] = useState<boolean>(false);

  const [verdictFilter, setVerdictFilter] = useState<string>("All");
  const [severityFilter, setSeverityFilter] = useState<string>("All");
  const [reviewFilter, setReviewFilter] = useState<string>("All");
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);

  const [xaiExpanded, setXaiExpanded] = useState<boolean>(false);
  const [reviewNote, setReviewNote] = useState<string>("");
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const reqCounterRef = useRef<number>(0);

  const loadAssessments = useCallback(async () => {
    if (!investigationId) return;
    const reqId = ++reqCounterRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await OsintService.getSecondOpinion(investigationId, { useAi: false });
      if (reqId !== reqCounterRef.current) return;
      setReport(data);
      if (data.assessments.length > 0) {
        setSelectedFindingId((prev) =>
          prev && data.assessments.some((a) => a.findingId === prev) ? prev : data.assessments[0].findingId
        );
      }
    } catch (err: any) {
      if (reqId !== reqCounterRef.current) return;
      setError(err?.response?.data?.message || err?.message || "Failed to load second-opinion validation.");
    } finally {
      if (reqId === reqCounterRef.current) setLoading(false);
    }
  }, [investigationId]);

  useEffect(() => {
    loadAssessments();
  }, [loadAssessments]);

  const handleEvaluate = async () => {
    if (!investigationId || evaluating) return;
    const reqId = ++reqCounterRef.current;
    setEvaluating(true);
    setError(null);
    try {
      const data = await OsintService.evaluateSecondOpinion(investigationId, {
        useAi,
        includeSemanticSearch: true,
      });
      if (reqId !== reqCounterRef.current) return;
      setReport(data);
      if (data.assessments.length > 0) {
        setSelectedFindingId((prev) =>
          prev && data.assessments.some((a) => a.findingId === prev) ? prev : data.assessments[0].findingId
        );
      }
    } catch (err: any) {
      if (reqId !== reqCounterRef.current) return;
      setError(err?.response?.data?.message || err?.message || "Second-opinion evaluation failed.");
    } finally {
      if (reqId === reqCounterRef.current) setEvaluating(false);
    }
  };

  const handleReview = async (assessment: SecondOpinionAssessment, action: SecondOpinionReviewAction) => {
    if (submittingReview) return;
    const cleanNote = reviewNote.trim();
    if ((action === "Rejected" || action === "Disputed") && !cleanNote) {
      setReviewError(`Please enter a reason before selecting "${action}".`);
      return;
    }

    setSubmittingReview(true);
    setReviewError(null);
    try {
      const res = await OsintService.reviewSecondOpinion(investigationId, assessment.findingId, {
        action,
        note: cleanNote,
      });
      setReport((prev) => {
        if (!prev) return prev;
        const updated = prev.assessments.map((a) =>
          a.findingId === assessment.findingId ? res.data : a
        );
        return {
          ...prev,
          assessments: updated,
          summary: {
            ...prev.summary,
            pendingReviewCount: updated.filter((a) => a.analystReviewStatus === "Pending Review").length,
          },
        };
      });
      setReviewNote("");
    } catch (err: any) {
      setReviewError(err?.response?.data?.message || err?.message || "Failed to save analyst review.");
    } finally {
      setSubmittingReview(false);
    }
  };

  const filteredAssessments = (report?.assessments || []).filter((a) => {
    if (verdictFilter !== "All" && a.verdict !== verdictFilter) return false;
    if (severityFilter !== "All" && a.originalSeverity !== severityFilter) return false;
    if (reviewFilter !== "All" && a.analystReviewStatus !== reviewFilter) return false;
    return true;
  });

  const activeAssessment =
    filteredAssessments.find((a) => a.findingId === selectedFindingId) ||
    filteredAssessments[0] ||
    null;

  const fallbackMode = report?.aiExecution?.fallbackUsed !== false;

  return (
    <div className="space-y-3 text-xs">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#7efeff]" />
          <div>
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-[#7efeff]">
              XAI + OSINT Second-Opinion Validation
            </h4>
            <p className="text-[11px] text-slate-400">
              Independently challenges findings against evidence reliability, contradictions, and unsupported assumptions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useAi}
              onChange={(e) => setUseAi(e.target.checked)}
              className="rounded border-white/20 bg-black/50"
            />
            <span>Include AI Hypotheses (qwen3:4b)</span>
          </label>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              !fallbackMode
                ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            <Cpu className="h-3 w-3" />
            <span>{!fallbackMode ? "AI Hypotheses Active" : "Deterministic Mode"}</span>
          </span>
          <button
            type="button"
            onClick={handleEvaluate}
            disabled={loading || evaluating}
            className="inline-flex items-center gap-1 rounded border border-[#7efeff]/40 bg-[#7efeff]/10 px-2.5 py-1 text-[11px] font-mono text-[#7efeff] hover:bg-[#7efeff]/20 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${evaluating ? "animate-spin" : ""}`} />
            <span>{evaluating ? "Evaluating..." : "Evaluate / Refresh"}</span>
          </button>
        </div>
      </div>

      {/* A. Overview KPIs */}
      {report && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Evaluated</div>
            <div className="text-sm font-bold text-white">{report.summary.totalEvaluated}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Supported</div>
            <div className="text-sm font-bold text-emerald-300">{report.summary.supportedCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Partial</div>
            <div className="text-sm font-bold text-amber-300">{report.summary.partiallySupportedCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Contradicted</div>
            <div className="text-sm font-bold text-rose-300">{report.summary.contradictedCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Insufficient</div>
            <div className="text-sm font-bold text-slate-300">{report.summary.insufficientEvidenceCount}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
            <div className="text-slate-400 truncate">Pending Review</div>
            <div className="text-sm font-bold text-cyan-300">{report.summary.pendingReviewCount}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && !report && (
        <div className="py-6 text-center text-xs font-mono text-slate-400">
          Running deterministic second-opinion verification across findings and evidence...
        </div>
      )}

      {!loading && report && report.assessments.length === 0 && (
        <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center text-xs text-slate-400">
          No findings are available in this investigation to evaluate. Generate correlated findings or run reconnaissance first.
        </div>
      )}

      {/* B. Filters & Finding Selection */}
      {report && report.assessments.length > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <select
              aria-label="Filter by validation status"
              value={verdictFilter}
              onChange={(e) => setVerdictFilter(e.target.value)}
              className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="All">All Validation Outcomes</option>
              <option value="Supported">Supported</option>
              <option value="Partially Supported">Partially Supported</option>
              <option value="Contradicted">Contradicted</option>
              <option value="Insufficient Evidence">Insufficient Evidence</option>
              <option value="Unable to Assess">Unable to Assess</option>
            </select>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="All">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
              <option value="Informational">Informational</option>
            </select>

            <select
              aria-label="Filter by analyst review status"
              value={reviewFilter}
              onChange={(e) => setReviewFilter(e.target.value)}
              className="rounded border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="All">All Review Statuses</option>
              <option value="Pending Review">Pending Review</option>
              <option value="Accepted">Accepted</option>
              <option value="Needs More Evidence">Needs More Evidence</option>
              <option value="Disputed">Disputed</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {filteredAssessments.length === 0 ? (
            <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center text-xs text-slate-400">
              No second-opinion assessments matched the selected filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Finding List */}
              <div className="lg:col-span-4 space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                {filteredAssessments.map((item) => {
                  const selected = activeAssessment?.findingId === item.findingId;
                  const vCls = VERDICT_STYLE[item.verdict] || VERDICT_STYLE["Insufficient Evidence"];
                  return (
                    <button
                      key={item.findingId}
                      type="button"
                      onClick={() => setSelectedFindingId(item.findingId)}
                      className={`w-full text-left rounded-lg border p-2.5 transition-all cursor-pointer space-y-1.5 ${
                        selected
                          ? "border-[#7efeff]/60 bg-[#7efeff]/10"
                          : "border-white/10 bg-black/35 hover:border-white/25"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${vCls}`}>
                          {item.verdict}
                        </span>
                        <span className="text-[10px] text-slate-400">{item.originalSeverity || "Info"}</span>
                      </div>
                      <div className="text-xs font-medium text-white line-clamp-2">{item.findingTitle}</div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400">
                        <span>
                          Orig: {item.confidenceAnalysis.originalConfidence !== null ? `${item.confidenceAnalysis.originalConfidence}%` : "N/A"} → Prop:{" "}
                          {item.confidenceAnalysis.proposedSecondOpinionConfidence !== null
                            ? `${item.confidenceAnalysis.proposedSecondOpinionConfidence}%`
                            : "Insufficient"}
                        </span>
                        <span className="text-cyan-300">{item.analystReviewStatus}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Assessment Detail */}
              {activeAssessment && (
                <div className="lg:col-span-8 space-y-3 rounded-xl border border-white/10 bg-[#0b101b] p-3">
                  {/* Detail Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/10 pb-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${VERDICT_STYLE[activeAssessment.verdict] || ""}`}>
                          {activeAssessment.verdict}
                        </span>
                        <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300">
                          Review: {activeAssessment.analystReviewStatus}
                        </span>
                      </div>
                      <h5 className="text-sm font-semibold text-white">{activeAssessment.findingTitle}</h5>
                    </div>
                    {onNavigateTab && (
                      <div className="flex items-center gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={() => onNavigateTab("correlated-findings")}
                          className="inline-flex items-center gap-1 text-[#00ff99] hover:underline cursor-pointer"
                        >
                          <span>Findings</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateTab("evidence")}
                          className="inline-flex items-center gap-1 text-[#7efeff] hover:underline cursor-pointer"
                        >
                          <FileSearch className="h-3 w-3" />
                          <span>Evidence</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* H. Confidence Comparison */}
                  <div className="rounded-lg border border-white/10 bg-black/35 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-cyan-300 font-semibold">
                        Confidence Comparison (Assessment Only — Original Preserved)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Corroboration: {activeAssessment.confidenceAnalysis.corroborationStrength}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                      <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                        <div className="text-[10px] text-slate-400">Original</div>
                        <div className="font-mono font-bold text-white">
                          {activeAssessment.confidenceAnalysis.originalConfidence !== null
                            ? `${activeAssessment.confidenceAnalysis.originalConfidence}%`
                            : "Unavailable"}
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                        <div className="text-[10px] text-slate-400">Reliability</div>
                        <div className="font-mono font-bold text-cyan-300">
                          {activeAssessment.confidenceAnalysis.evidenceReliability !== null
                            ? `${activeAssessment.confidenceAnalysis.evidenceReliability}%`
                            : "Unavailable"}
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                        <div className="text-[10px] text-slate-400">Corroboration</div>
                        <div className="font-mono font-bold text-indigo-300">
                          {activeAssessment.confidenceAnalysis.corroborationStrength}
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                        <div className="text-[10px] text-slate-400">Conflict Impact</div>
                        <div className="font-mono font-bold text-rose-300">
                          {activeAssessment.confidenceAnalysis.contradictionImpact}%
                        </div>
                      </div>
                      <div className="rounded border border-white/10 bg-[#0b101b] p-2">
                        <div className="text-[10px] text-slate-400">Proposed</div>
                        <div className="font-mono font-bold text-[#00ff99]">
                          {activeAssessment.confidenceAnalysis.recalibrationAvailable &&
                          activeAssessment.confidenceAnalysis.proposedSecondOpinionConfidence !== null
                            ? `${activeAssessment.confidenceAnalysis.proposedSecondOpinionConfidence}%`
                            : "Insufficient Data"}
                        </div>
                      </div>
                    </div>
                    <ul className="text-[10px] text-slate-400 list-disc pl-4 space-y-0.5">
                      {activeAssessment.confidenceAnalysis.recalibrationReasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>

                  {/* C. Seven-Dimension Evidence Reliability Breakdown */}
                  <div className="rounded-lg border border-white/10 bg-black/35 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase text-[#00ff99] font-semibold">
                        7-Dimension Evidence Reliability Breakdown
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {activeAssessment.xaiExplanation.evidenceReliabilityBreakdown.uniqueEvidenceCount} unique •{" "}
                        {activeAssessment.xaiExplanation.evidenceReliabilityBreakdown.duplicateEvidenceCount} duplicates excluded
                      </span>
                    </div>

                    {activeAssessment.xaiExplanation.evidenceReliabilityBreakdown.items.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic">
                        No evidence items available to compute dimension scores.
                      </div>
                    ) : (
                      (() => {
                        const primaryEv = activeAssessment.xaiExplanation.evidenceReliabilityBreakdown.items[0];
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {DIMENSION_LABELS.map(({ key, label }) => {
                              const dim = primaryEv.dimensions[key];
                              return (
                                <div key={key} className="rounded border border-white/10 bg-[#0b101b] p-2 space-y-1">
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span className="text-slate-200 font-medium">{label}</span>
                                    <span className="font-mono text-cyan-300">{dim.score}/100</span>
                                  </div>
                                  <div className="h-1.5 w-full rounded bg-white/10 overflow-hidden">
                                    <div
                                      className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                                      style={{ width: `${Math.min(100, Math.max(0, dim.score))}%` }}
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-400">{dim.explanation}</div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()
                    )}
                  </div>

                  {/* D & E. Supporting vs Contradictory Evidence */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div className="rounded-lg border border-white/10 bg-black/35 p-2.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Supporting Evidence ({activeAssessment.xaiExplanation.supportingEvidence.length})</span>
                      </div>
                      {activeAssessment.xaiExplanation.supportingEvidence.length === 0 ? (
                        <div className="text-[10px] text-slate-400">No supporting evidence available.</div>
                      ) : (
                        <ul className="space-y-1">
                          {activeAssessment.xaiExplanation.supportingEvidence.map((ev, idx) => (
                            <li key={idx} className="rounded bg-white/5 px-2 py-1 text-[10px] text-slate-300">
                              <span className="font-mono text-cyan-300">[{ev.sourceModule || "Recon"}]</span>{" "}
                              {ev.description || ev.evidenceId}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-lg border border-rose-500/25 bg-rose-950/15 p-2.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Contradictory Evidence ({activeAssessment.xaiExplanation.contradictoryEvidence.length})</span>
                      </div>
                      {activeAssessment.xaiExplanation.contradictoryEvidence.length === 0 ? (
                        <div className="text-[10px] text-slate-400">No contradictory evidence found.</div>
                      ) : (
                        <ul className="space-y-1">
                          {activeAssessment.xaiExplanation.contradictoryEvidence.map((ev, idx) => (
                            <li key={idx} className="rounded border border-rose-500/20 bg-rose-950/30 px-2 py-1 text-[10px] text-rose-200">
                              <span className="font-mono text-rose-300">[{ev.sourceModule}]</span> {ev.description}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  {/* F. Unsupported Claims & Triggered Rules */}
                  {(activeAssessment.xaiExplanation.rulesTriggered.length > 0 ||
                    activeAssessment.xaiExplanation.unsupportedClaims.length > 0) && (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-950/15 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-semibold text-amber-300">
                        Challenge Rules & Unsupported Claims ({activeAssessment.xaiExplanation.rulesTriggered.length})
                      </div>
                      <ul className="space-y-1 text-[10px] text-amber-100">
                        {activeAssessment.xaiExplanation.rulesTriggered.map((rule, idx) => (
                          <li key={idx} className="rounded bg-black/30 px-2 py-1">
                            <span className="font-mono text-amber-300">[{rule.ruleId}]</span> {rule.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* G. Alternative Explanations (OBSERVED_FACT vs DETERMINISTIC_INFERENCE vs AI_HYPOTHESIS) */}
                  <div className="rounded-lg border border-white/10 bg-black/35 p-2.5 space-y-2">
                    <div className="text-[11px] font-mono uppercase text-slate-200 font-semibold">
                      Observed Facts, Deductions & Alternative Explanations
                    </div>
                    <div className="space-y-1.5">
                      {[
                        ...activeAssessment.xaiExplanation.observedFacts.slice(0, 2),
                        ...activeAssessment.xaiExplanation.alternativeExplanations,
                        ...activeAssessment.xaiExplanation.aiHypotheses,
                      ].map((stmt, idx) => {
                        const badge = STATEMENT_BADGE[stmt.classification];
                        return (
                          <div key={idx} className="flex flex-wrap items-start gap-2 rounded bg-white/[0.03] px-2 py-1.5 text-[10px]">
                            <span className={`rounded border px-1.5 py-0.5 font-mono shrink-0 ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="text-slate-200 flex-1">{stmt.statement}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* I. Expandable XAI Explanation */}
                  <div className="rounded-lg border border-white/10 bg-[#070b13] p-2.5">
                    <button
                      type="button"
                      onClick={() => setXaiExpanded((prev) => !prev)}
                      className="w-full flex items-center justify-between text-[11px] font-semibold text-cyan-300 cursor-pointer"
                    >
                      <span>{xaiExpanded ? "Hide Full XAI Explanation & Next Steps" : "Show Full XAI Explanation & Next Steps"}</span>
                      {xaiExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                    {xaiExpanded && (
                      <div className="mt-2 pt-2 border-t border-white/10 space-y-2 text-[11px] text-slate-300">
                        <div>
                          <div className="font-semibold text-white mb-0.5">Missing Evidence</div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                            {activeAssessment.xaiExplanation.missingEvidence.length > 0 ? (
                              activeAssessment.xaiExplanation.missingEvidence.map((m, i) => <li key={i}>{m}</li>)
                            ) : (
                              <li className="text-slate-500">None identified.</li>
                            )}
                          </ul>
                        </div>
                        <div>
                          <div className="font-semibold text-[#00ff99] mb-0.5">Recommended Next Steps</div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                            {activeAssessment.xaiExplanation.recommendedNextSteps.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="font-semibold text-slate-300 mb-0.5">Limitations</div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-slate-400">
                            {activeAssessment.xaiExplanation.investigationLimitations.map((l, i) => (
                              <li key={i}>{l}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Analyst Review Controls & Append-Only Audit History */}
                  <div className="rounded-lg border border-white/10 bg-black/35 p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-white">Analyst Validation Decision</div>
                    {reviewError && (
                      <div className="rounded border border-amber-500/40 bg-amber-950/40 p-2 text-[10px] text-amber-200">
                        {reviewError}
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder="Analyst note (required for Reject / Dispute)..."
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        className="flex-1 rounded border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] text-white placeholder-slate-500"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={submittingReview}
                          onClick={() => handleReview(activeAssessment, "Accepted")}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Accept Validation</span>
                        </button>
                        <button
                          type="button"
                          disabled={submittingReview}
                          onClick={() => handleReview(activeAssessment, "Needs More Evidence")}
                          className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          <HelpCircle className="h-3 w-3" />
                          <span>Needs More Evidence</span>
                        </button>
                        <button
                          type="button"
                          disabled={submittingReview}
                          onClick={() => handleReview(activeAssessment, "Disputed")}
                          className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldAlert className="h-3 w-3" />
                          <span>Dispute Assessment</span>
                        </button>
                        <button
                          type="button"
                          disabled={submittingReview}
                          onClick={() => handleReview(activeAssessment, "Rejected")}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Reject Validation</span>
                        </button>
                      </div>
                    </div>

                    {activeAssessment.reviewAuditTrail.length > 0 && (
                      <div className="pt-2 border-t border-white/10 space-y-1">
                        <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                          <History className="h-3 w-3 text-cyan-300" />
                          <span>Validation History ({activeAssessment.reviewAuditTrail.length})</span>
                        </div>
                        <ul className="space-y-1">
                          {activeAssessment.reviewAuditTrail.map((entry, idx) => (
                            <li key={idx} className="rounded bg-white/5 px-2 py-1 text-[10px] text-slate-300 flex flex-wrap justify-between gap-1">
                              <span>
                                <strong className="text-white">{entry.action}</strong>
                                {entry.note ? ` — ${entry.note}` : ""}
                              </span>
                              <span className="text-slate-500">{new Date(entry.reviewedAt).toLocaleString()}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
