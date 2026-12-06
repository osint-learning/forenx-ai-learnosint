import React, { useState } from "react";

interface BeginnerStepGuidance {
  whatItMeans: string;
  whyNecessary: string;
  whatUserWillDo: string;
  whatToLookFor: string;
  expectedOutput: string;
  whatToDoNext: string;
  beginnerTip?: string;
}

export interface GuidanceStepItem {
  stepId: string;
  ruleKey: string;
  title: string;
  category: string;
  priority: "Critical" | "High" | "Medium" | "Low";
  priorityScore: number;
  priorityReason?: string;
  expectedValue: string;
  rationale: string;
  targetModule: string;
  recommendedTool: string;
  status: "pending" | "completed" | "skipped" | "blocked";
  blockedReason?: string | null;
  reopenedReason?: string | null;
  rationaleSource?: string;
  isVerifiedFact?: boolean;
  beginnerGuidance?: BeginnerStepGuidance;
}

interface InvestigationPathPanelProps {
  data: {
    pathId?: string;
    target?: string;
    experienceLevel?: "beginner" | "standard";
    steps: GuidanceStepItem[];
    summary?: {
      totalSteps: number;
      pendingCount: number;
      completedCount: number;
      skippedCount: number;
      blockedCount: number;
    };
    bottlenecks?: Array<{
      type: string;
      severity: string;
      explanation: string;
      recommendedResolution: string;
    }>;
    alternativePaths?: Array<{
      forStepId: string;
      forStepTitle: string;
      alternativeAction: string;
      targetModule: string;
      whyUseful: string;
    }>;
    priorityChanges?: Array<{
      stepId: string;
      title: string;
      previousPriority: string;
      newPriority: string;
      reason: string;
    }>;
    adaptiveSummary?: {
      progressPercent: number;
      completedCount: number;
      totalSteps: number;
      mostImportantPendingAction?: { title: string; priority: string; targetModule: string } | null;
      recentlyDiscoveredLeads?: {
        entities: number;
        relationships: number;
        findings: number;
        highSeverityFindings: number;
        unreviewedInferredRelationships: number;
      };
      recommendedNextAction?: string;
    };
    guidanceSource?: string;
  } | null;
  experienceLevel: "beginner" | "standard";
  isLoading?: boolean;
  error?: string | null;
  onRefresh?: (useAi?: boolean) => void;
  onUpdateStep?: (stepId: string, status: "pending" | "completed" | "skipped") => Promise<void>;
  onNavigateModule?: (targetModule: string) => void;
}

const PRIORITY_STYLES: Record<string, string> = {
  Critical: "border-red-500/50 bg-red-950/50 text-red-300",
  High: "border-orange-500/50 bg-orange-950/50 text-orange-300",
  Medium: "border-amber-500/50 bg-amber-950/50 text-amber-300",
  Low: "border-sky-500/50 bg-sky-950/50 text-sky-300",
};

const STATUS_STYLES: Record<string, string> = {
  completed: "border-emerald-500/50 bg-emerald-950/40 text-emerald-300",
  pending: "border-[#7efeff]/40 bg-black/50 text-[#7efeff]",
  skipped: "border-slate-500/40 bg-black/50 text-slate-400",
  blocked: "border-red-500/40 bg-red-950/30 text-red-300",
};

export const InvestigationPathPanel: React.FC<InvestigationPathPanelProps> = ({
  data,
  experienceLevel,
  isLoading = false,
  error = null,
  onRefresh,
  onUpdateStep,
  onNavigateModule,
}) => {
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [updatingStepId, setUpdatingStepId] = useState<string | null>(null);
  const [stepFeedback, setStepFeedback] = useState<string | null>(null);

  const handleStepAction = async (stepId: string, status: "pending" | "completed" | "skipped") => {
    if (!onUpdateStep) return;
    try {
      setUpdatingStepId(stepId);
      setStepFeedback(null);
      await onUpdateStep(stepId, status);
      setStepFeedback(`Step marked ${status}.`);
    } catch (err: any) {
      setStepFeedback(err?.message || "Failed to update step.");
    } finally {
      setUpdatingStepId(null);
    }
  };

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Generating adaptive investigation path from persisted evidence and findings...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-3 rounded bg-red-950/40 border border-red-500/40 text-red-200 text-[11px] font-mono space-y-2">
        <div>{error}</div>
        {onRefresh && (
          <button type="button" onClick={() => onRefresh(false)} className="px-2 py-0.5 rounded border border-red-400/50 text-red-200 cursor-pointer">
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!data || !Array.isArray(data.steps) || data.steps.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No investigation path generated yet.</div>
        {onRefresh && (
          <button
            type="button"
            onClick={() => onRefresh(false)}
            className="text-[10px] px-2.5 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer"
          >
            Generate Investigation Path
          </button>
        )}
      </div>
    );
  }

  const pct = data.adaptiveSummary?.progressPercent ?? 0;
  const leads = data.adaptiveSummary?.recentlyDiscoveredLeads;

  return (
    <div className="space-y-2.5 text-xs">
      {/* Header & Refresh Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-mono uppercase text-[#00ff99] font-bold">
            Adaptive Guided Investigation Path ({experienceLevel === "beginner" ? "Beginner" : "Standard"})
          </span>
          <div className="text-[9px] text-slate-400 font-mono">
            Source: {data.guidanceSource || "deterministic"} • Recommendations do not alter verified findings or scores
          </div>
        </div>
        {onRefresh && (
          <div className="flex items-center gap-1.5 text-[10px]">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => onRefresh(false)}
              className="px-2 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? "Refreshing..." : "Refresh Path"}
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => onRefresh(true)}
              className="px-2 py-1 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50 cursor-pointer"
            >
              AI Enrich Path
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-2 rounded bg-red-950/40 border border-red-500/40 text-red-200 text-[10px] font-mono">{error}</div>}
      {stepFeedback && <div className="p-1.5 rounded bg-emerald-950/40 border border-emerald-500/30 text-emerald-200 text-[10px] font-mono">{stepFeedback}</div>}

      {/* Progress & Most Important Action */}
      <div className="p-2.5 rounded bg-black/50 border border-white/10 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="text-slate-300">Guided Progress: {data.summary?.completedCount ?? 0}/{data.summary?.totalSteps ?? data.steps.length} steps ({pct}%)</span>
          <span className="text-[#00ff99]">Pending: {data.summary?.pendingCount ?? 0} • Blocked: {data.summary?.blockedCount ?? 0}</span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-black/70 overflow-hidden border border-white/10">
          <div className="h-full bg-[#00ff99] transition-all" style={{ width: `${pct}%` }} />
        </div>
        {data.adaptiveSummary?.recommendedNextAction && (
          <div className="text-[10px] text-[#7efeff] font-mono">
            Recommended Next Action: <span className="text-white">{data.adaptiveSummary.recommendedNextAction}</span>
          </div>
        )}
        {leads && (
          <div className="text-[9px] text-slate-400 font-mono">
            Persisted State: {leads.entities} entities • {leads.relationships} relationships • {leads.findings} findings • {leads.unreviewedInferredRelationships} unreviewed inferred links
          </div>
        )}
      </div>

      {/* Bottlenecks, Priority Changes & Alternative Paths */}
      {Array.isArray(data.bottlenecks) && data.bottlenecks.length > 0 && (
        <div className="p-2 rounded bg-amber-950/25 border border-amber-500/30 space-y-1 text-[10px]">
          <div className="font-mono uppercase text-[9px] text-amber-300 font-bold">
            Detected Bottlenecks ({data.bottlenecks.length})
          </div>
          {data.bottlenecks.map((b, idx) => (
            <div key={idx} className="text-slate-300 text-[9px] font-mono">
              • [{b.severity}] {b.explanation} → <span className="text-amber-200">{b.recommendedResolution}</span>
            </div>
          ))}
        </div>
      )}

      {Array.isArray(data.priorityChanges) && data.priorityChanges.length > 0 && (
        <div className="p-2 rounded bg-cyan-950/25 border border-cyan-500/30 space-y-1 text-[10px]">
          <div className="font-mono uppercase text-[9px] text-cyan-300 font-bold">
            Adaptive Priority Adjustments ({data.priorityChanges.length})
          </div>
          {data.priorityChanges.map((pc, idx) => (
            <div key={idx} className="text-slate-300 text-[9px] font-mono">
              • {pc.title}: {pc.previousPriority} → <span className="text-white">{pc.newPriority}</span> ({pc.reason})
            </div>
          ))}
        </div>
      )}

      {Array.isArray(data.alternativePaths) && data.alternativePaths.length > 0 && (
        <div className="p-2 rounded bg-black/40 border border-white/10 space-y-1 text-[10px]">
          <div className="font-mono uppercase text-[9px] text-[#7efeff] font-bold">
            Alternative Paths ({data.alternativePaths.length})
          </div>
          {data.alternativePaths.map((ap, idx) => (
            <div key={idx} className="text-slate-300 text-[9px] font-mono">
              • For "{ap.forStepTitle}": {ap.alternativeAction} ({ap.whyUseful})
            </div>
          ))}
        </div>
      )}

      {/* Steps List */}
      <div className="space-y-2">
        {data.steps.map((step) => {
          const isExp = Boolean(expandedStepIds[step.stepId]);
          const isBusy = updatingStepId === step.stepId;
          return (
            <div key={step.stepId} className="p-2.5 rounded bg-black/45 border border-white/10 space-y-1.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="font-bold text-white text-[11px]">{step.title}</span>
                <div className="flex items-center gap-1 font-mono text-[9px] shrink-0">
                  <span className={`px-1.5 py-0.5 rounded border ${PRIORITY_STYLES[step.priority] || PRIORITY_STYLES.Medium}`}>
                    {step.priority}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border uppercase ${STATUS_STYLES[step.status] || STATUS_STYLES.pending}`}>
                    {step.status}
                  </span>
                </div>
              </div>

              <div className="text-[10px] text-slate-300">{step.rationale}</div>
              <div className="text-[9px] font-mono text-slate-400">
                Module: {step.targetModule} • Tool: {step.recommendedTool}
              </div>

              {step.blockedReason && (
                <div className="text-[9px] font-mono text-red-300">Blocked: {step.blockedReason}</div>
              )}
              {step.reopenedReason && (
                <div className="text-[9px] font-mono text-amber-300">Reopened: {step.reopenedReason}</div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[9px]">
                {step.status !== "completed" && step.status !== "blocked" && onUpdateStep && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleStepAction(step.stepId, "completed")}
                    className="px-2 py-0.5 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    Mark Done
                  </button>
                )}
                {step.status === "pending" && onUpdateStep && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleStepAction(step.stepId, "skipped")}
                    className="px-2 py-0.5 rounded border border-slate-500/40 text-slate-300 hover:bg-white/5 disabled:opacity-50 cursor-pointer"
                  >
                    Skip
                  </button>
                )}
                {(step.status === "completed" || step.status === "skipped") && onUpdateStep && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleStepAction(step.stepId, "pending")}
                    className="px-2 py-0.5 rounded border border-white/15 text-slate-400 hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    Reopen
                  </button>
                )}
                {onNavigateModule && (
                  <button
                    type="button"
                    onClick={() => onNavigateModule(step.targetModule)}
                    className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
                  >
                    Open {step.targetModule} →
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpandedStepIds((p) => ({ ...p, [step.stepId]: !p[step.stepId] }))}
                  className="text-slate-400 hover:text-white cursor-pointer ml-auto"
                >
                  {isExp ? "Hide Details ▲" : "View Details ▼"}
                </button>
              </div>

              {isExp && (
                <div className="pt-2 mt-1 border-t border-white/10 space-y-1 text-[9px] text-slate-300">
                  <div><span className="text-slate-400 font-semibold">Expected Value:</span> {step.expectedValue}</div>
                  {step.priorityReason && (
                    <div><span className="text-slate-400 font-semibold">Priority Basis:</span> {step.priorityReason}</div>
                  )}
                  {experienceLevel === "beginner" && step.beginnerGuidance && (
                    <div className="p-2 rounded bg-emerald-950/25 border border-[#00ff99]/25 space-y-1 mt-1">
                      <div className="text-[#00ff99] font-bold uppercase">Beginner Step Guide</div>
                      <div><span className="text-slate-400">What this means:</span> {step.beginnerGuidance.whatItMeans}</div>
                      <div><span className="text-slate-400">Why necessary:</span> {step.beginnerGuidance.whyNecessary}</div>
                      <div><span className="text-slate-400">What you will do:</span> {step.beginnerGuidance.whatUserWillDo}</div>
                      <div><span className="text-slate-400">What to look for:</span> {step.beginnerGuidance.whatToLookFor}</div>
                      <div><span className="text-slate-400">Expected output:</span> {step.beginnerGuidance.expectedOutput}</div>
                      <div><span className="text-slate-400">Next step:</span> {step.beginnerGuidance.whatToDoNext}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
