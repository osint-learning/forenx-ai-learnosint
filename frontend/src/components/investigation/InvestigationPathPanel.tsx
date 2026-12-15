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

interface AnalystStepGuidance {
  technicalReasoning: string;
  entityRelationshipContext: string;
  evidenceProvenance: string;
  confidenceAndRiskContext: string;
  limitationsAndValidation: string;
  advancedToolGuidance?: {
    recommendedTool: string;
    parameters: string;
    expectedOutput: string;
    technicalInterpretation: string;
    falsePositivesAndLimitations: string;
    activityClassification: string;
    authorizationRequirement: string;
    autoExecuted?: boolean;
  };
}

interface NextStepRecommendations {
  recommendedNextAction: string;
  reason: string;
  supportingContext: string[];
  expectedOutcome: string;
  recommendedModule: string;
  recommendedTool: string;
  priority: string;
  confidence: number;
  alternativeActions?: Array<{
    title: string;
    reason: string;
    targetModule: string;
    recommendedTool?: string;
  }>;
  limitations: string;
  guidanceSource: string;
  mode?: "beginner" | "analyst";
  aiModel?: string | null;
  relatedFindingsCount?: number | null;
  relatedEvidenceCount?: number | null;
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
  dependsOn?: string[];
  prerequisites?: Array<{
    stepId: string;
    ruleKey?: string | null;
    title: string;
    status: string;
  }>;
  prerequisitesMet?: boolean;
  relatedFindingsCount?: number | null;
  relatedEvidenceCount?: number | null;
  relatedFindings?: Array<{
    findingId: string;
    title: string;
    severity?: string;
    confidence?: number | null;
  }>;
  relatedEvidence?: Array<{
    evidenceId?: string | null;
    title: string;
    sourceModule?: string;
  }>;
  beginnerGuidance?: BeginnerStepGuidance;
  analystGuidance?: AnalystStepGuidance;
}

interface InvestigationPathPanelProps {
  data: {
    pathId?: string;
    target?: string;
    experienceLevel?: "beginner" | "analyst";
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
    nextStepRecommendations?: NextStepRecommendations;
    guidanceSource?: string;
  } | null;
  experienceLevel: "beginner" | "analyst";
  isLoading?: boolean;
  isRefreshingRecs?: boolean;
  error?: string | null;
  onRefresh?: (useAi?: boolean) => void;
  onRefreshRecommendations?: (useAi?: boolean) => void;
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
  isRefreshingRecs = false,
  error = null,
  onRefresh,
  onRefreshRecommendations,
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
            Adaptive Guided Investigation Path ({experienceLevel === "beginner" ? "Beginner" : "Analyst"})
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

      {/* AI-Powered Next-Step Recommendations */}
      {data.nextStepRecommendations && (
        <div className="p-2.5 rounded bg-[#03131b]/80 border border-[#7efeff]/30 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase font-bold text-[#7efeff]">
                AI-Powered Next-Step Recommendations
              </div>
              <div className="text-[9px] text-slate-400 font-mono">
                Source: {data.nextStepRecommendations.guidanceSource}
                {data.nextStepRecommendations.aiModel ? ` (${data.nextStepRecommendations.aiModel})` : ""} •{" "}
                {experienceLevel === "analyst" ? "Analyst Technical Brief" : "Beginner Plain Guide"}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-mono">
              <span className={`px-1.5 py-0.5 rounded border uppercase ${PRIORITY_STYLES[data.nextStepRecommendations.priority] || PRIORITY_STYLES.Medium}`}>
                Priority: {data.nextStepRecommendations.priority}
              </span>
              <span className="px-1.5 py-0.5 rounded border border-cyan-400/35 bg-cyan-950/35 text-cyan-200">
                Rec Confidence: {data.nextStepRecommendations.confidence}%
              </span>
              {onRefreshRecommendations && (
                <button
                  type="button"
                  disabled={isRefreshingRecs || isLoading}
                  onClick={() => onRefreshRecommendations(true)}
                  className="px-2 py-0.5 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50 cursor-pointer"
                >
                  {isRefreshingRecs ? "Updating..." : "Refresh AI Rec"}
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] font-semibold text-white">
            {data.nextStepRecommendations.recommendedNextAction}
          </div>
          <div className="text-[10px] text-slate-200">
            {data.nextStepRecommendations.reason}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[9px] font-mono text-slate-400">
            <span>Module: <span className="text-[#00ff99]">{data.nextStepRecommendations.recommendedModule}</span></span>
            <span>• Tool: <span className="text-[#7efeff]">{data.nextStepRecommendations.recommendedTool}</span></span>
            <span>
              • Findings:{" "}
              <span className="text-white">
                {data.nextStepRecommendations.relatedFindingsCount !== null &&
                data.nextStepRecommendations.relatedFindingsCount !== undefined
                  ? data.nextStepRecommendations.relatedFindingsCount
                  : "Unavailable"}
              </span>
            </span>
            <span>
              • Evidence:{" "}
              <span className="text-white">
                {data.nextStepRecommendations.relatedEvidenceCount !== null &&
                data.nextStepRecommendations.relatedEvidenceCount !== undefined
                  ? data.nextStepRecommendations.relatedEvidenceCount
                  : "Unavailable"}
              </span>
            </span>
            {onNavigateModule && (
              <button
                type="button"
                onClick={() => onNavigateModule(data.nextStepRecommendations!.recommendedModule)}
                className="px-2 py-0.5 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer"
              >
                Open {data.nextStepRecommendations.recommendedModule} →
              </button>
            )}
          </div>

          <div className="text-[9px] text-slate-300">
            <span className="text-slate-400 font-semibold">Expected Outcome:</span>{" "}
            {data.nextStepRecommendations.expectedOutcome}
          </div>

          {Array.isArray(data.nextStepRecommendations.supportingContext) &&
            data.nextStepRecommendations.supportingContext.length > 0 && (
              <div className="space-y-0.5">
                <div className="text-[9px] font-mono uppercase text-slate-400">Supporting Investigation Context</div>
                <ul className="list-disc list-inside text-[9px] text-slate-300 space-y-0.5">
                  {data.nextStepRecommendations.supportingContext.map((ctx, idx) => (
                    <li key={idx}>{ctx}</li>
                  ))}
                </ul>
              </div>
            )}

          {Array.isArray(data.nextStepRecommendations.alternativeActions) &&
            data.nextStepRecommendations.alternativeActions.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-white/10">
                <div className="text-[9px] font-mono uppercase text-slate-400">Alternative Actions</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {data.nextStepRecommendations.alternativeActions.map((alt, idx) => (
                    <div key={idx} className="p-1.5 rounded bg-black/45 border border-white/10 text-[9px]">
                      <div className="font-semibold text-[#7efeff]">{alt.title}</div>
                      <div className="text-slate-300 mt-0.5">{alt.reason}</div>
                      <div className="text-slate-500 font-mono mt-0.5">Module: {alt.targetModule}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          <div className="text-[9px] font-mono text-amber-200/80 border-t border-white/10 pt-1">
            Limitation: {data.nextStepRecommendations.limitations}
          </div>
        </div>
      )}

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

      {/* Visual Investigation Roadmap */}
      {data.steps.length > 0 && (
        <div className="p-2.5 rounded bg-black/45 border border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] font-mono">
            <span className="uppercase font-bold text-[#00ff99]">Visual Investigation Roadmap</span>
            <span className="text-slate-400">Click any step node to inspect dependencies &amp; details</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {data.steps.map((step, idx) => {
              const isRecommended =
                data.adaptiveSummary?.mostImportantPendingAction?.title === step.title ||
                (step.status === "pending" && data.steps.findIndex((s) => s.status === "pending") === idx);
              return (
                <button
                  key={`roadmap-${step.stepId}`}
                  type="button"
                  onClick={() => setExpandedStepIds((p) => ({ ...p, [step.stepId]: true }))}
                  className={`text-left p-2 rounded border transition-all cursor-pointer space-y-1 ${
                    isRecommended
                      ? "border-[#00ff99] bg-[#00ff99]/10"
                      : step.status === "completed"
                        ? "border-emerald-500/40 bg-emerald-950/20"
                        : step.status === "blocked"
                          ? "border-red-500/40 bg-red-950/20"
                          : step.status === "skipped"
                            ? "border-slate-600/40 bg-black/30 opacity-75"
                            : "border-white/15 bg-black/50 hover:border-[#7efeff]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-[9px]">
                    <span className="text-slate-400">
                      #{idx + 1} {isRecommended ? "• RECOMMENDED" : ""}
                    </span>
                    <span className={`px-1.5 py-0.2 rounded border uppercase ${STATUS_STYLES[step.status] || STATUS_STYLES.pending}`}>
                      {step.status}
                    </span>
                  </div>
                  <div className="text-[10px] font-semibold text-white truncate">{step.title}</div>
                  <div className="text-[9px] font-mono text-slate-400 flex flex-wrap gap-2">
                    <span>{step.priority}</span>
                    <span>
                      • Findings:{" "}
                      {step.relatedFindingsCount !== null && step.relatedFindingsCount !== undefined
                        ? step.relatedFindingsCount
                        : "Unavailable"}
                    </span>
                    <span>
                      • Evidence:{" "}
                      {step.relatedEvidenceCount !== null && step.relatedEvidenceCount !== undefined
                        ? step.relatedEvidenceCount
                        : "Unavailable"}
                    </span>
                  </div>
                  {Array.isArray(step.prerequisites) && step.prerequisites.length > 0 && (
                    <div className="text-[8px] font-mono text-cyan-300/90 truncate">
                      Requires: {step.prerequisites.map((p) => p.title).join(", ")}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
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
                Module: {step.targetModule} • Tool: {step.recommendedTool} • Findings:{" "}
                <span className="text-white">
                  {step.relatedFindingsCount !== null && step.relatedFindingsCount !== undefined
                    ? step.relatedFindingsCount
                    : "Unavailable"}
                </span>{" "}
                • Evidence:{" "}
                <span className="text-white">
                  {step.relatedEvidenceCount !== null && step.relatedEvidenceCount !== undefined
                    ? step.relatedEvidenceCount
                    : "Unavailable"}
                </span>
              </div>
              {Array.isArray(step.prerequisites) && step.prerequisites.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[9px] font-mono">
                  <span className="text-slate-400">Prerequisites:</span>
                  {step.prerequisites.map((pr) => (
                    <span
                      key={pr.stepId}
                      className={`px-1.5 py-0.5 rounded border ${
                        pr.status === "completed" || pr.status === "skipped"
                          ? "border-emerald-500/35 bg-emerald-950/30 text-emerald-300"
                          : "border-amber-500/35 bg-amber-950/30 text-amber-300"
                      }`}
                    >
                      {pr.title} ({pr.status})
                    </span>
                  ))}
                </div>
              )}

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
                  {Array.isArray(step.relatedFindings) && step.relatedFindings.length > 0 && (
                    <div>
                      <span className="text-slate-400 font-semibold">Related Findings:</span>{" "}
                      {step.relatedFindings.map((rf) => `${rf.title} (${rf.severity || "Info"})`).join(" ; ")}
                    </div>
                  )}
                  {Array.isArray(step.relatedEvidence) && step.relatedEvidence.length > 0 && (
                    <div>
                      <span className="text-slate-400 font-semibold">Related Evidence:</span>{" "}
                      {step.relatedEvidence.map((re) => `[${re.sourceModule || "Evidence"}] ${re.title}`).join(" ; ")}
                    </div>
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
                  {experienceLevel === "analyst" && step.analystGuidance && (
                    <div className="p-2 rounded bg-cyan-950/25 border border-[#7efeff]/25 space-y-1 mt-1">
                      <div className="text-[#7efeff] font-bold uppercase">Analyst Technical Brief</div>
                      <div><span className="text-slate-400">Technical Reasoning:</span> {step.analystGuidance.technicalReasoning}</div>
                      <div><span className="text-slate-400">Entity &amp; Relationship Context:</span> {step.analystGuidance.entityRelationshipContext}</div>
                      <div><span className="text-slate-400">Evidence Provenance:</span> {step.analystGuidance.evidenceProvenance}</div>
                      <div><span className="text-slate-400">Confidence &amp; Risk Context:</span> {step.analystGuidance.confidenceAndRiskContext}</div>
                      <div><span className="text-slate-400">Limitations &amp; Validation:</span> {step.analystGuidance.limitationsAndValidation}</div>
                      {step.analystGuidance.advancedToolGuidance && (
                        <div className="pt-1 border-t border-white/10 space-y-0.5 font-mono">
                          <div className="text-cyan-300 font-semibold">Tool Guidance ({step.analystGuidance.advancedToolGuidance.activityClassification})</div>
                          <div><span className="text-slate-400">Parameters:</span> {step.analystGuidance.advancedToolGuidance.parameters}</div>
                          <div><span className="text-slate-400">Expected Output:</span> {step.analystGuidance.advancedToolGuidance.expectedOutput}</div>
                          <div><span className="text-slate-400">Interpretation:</span> {step.analystGuidance.advancedToolGuidance.technicalInterpretation}</div>
                          <div><span className="text-slate-400">False Positives:</span> {step.analystGuidance.advancedToolGuidance.falsePositivesAndLimitations}</div>
                          <div><span className="text-slate-400">Authorization:</span> {step.analystGuidance.advancedToolGuidance.authorizationRequirement}</div>
                        </div>
                      )}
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
