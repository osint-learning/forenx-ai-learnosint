import React, { useMemo, useState } from "react";

export interface InvestigationRelationshipItem {
  id: string;
  sourceId: string;
  targetId: string;
  sourceLabel: string;
  targetLabel: string;
  sourceKind: string;
  targetKind: string;
  sourceType: string;
  targetType: string;
  relationshipGroup: string;
  type: string;
  confidence: number;
  confidenceLabel: string;
  directObservation: boolean;
  observationKind: "Direct" | "Inferred";
  supportingEvidence: string[];
  conflictingEvidence: Array<{ evidenceId?: string; description?: string; sourceModule?: string }>;
  hasBrokenOrMissingRefs?: boolean;
  validationStatus: string;
  explanation: string;
  limitations?: string;
  sourceModule: string;
  requiresReview: boolean;
  reviewStatus: "Unreviewed" | "Reviewed" | "Disputed";
  reviewAuditTrail: Array<{
    action: string;
    note: string;
    reviewedBy: string;
    reviewedAt: string;
    preservedConfidence?: number;
    preservedObservationKind?: string;
  }>;
}

interface InvestigationRelationshipsProps {
  data: {
    target?: string;
    relationships: InvestigationRelationshipItem[];
    allEntityTypes?: string[];
    allRelationshipTypes?: string[];
    summary?: {
      totalCount: number;
      filteredCount: number;
      directCount: number;
      inferredCount: number;
      conflictingCount: number;
      requiresReviewCount: number;
      reviewedCount: number;
      disputedCount: number;
    };
  } | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  onReview?: (relationshipId: string, action: "Reviewed" | "Disputed", note: string) => Promise<void>;
  onOpenInGraph?: (relationshipId: string, sourceId: string) => void;
  onOpenFindings?: () => void;
  onOpenEvidence?: () => void;
}

const REVIEW_BADGE_STYLES: Record<string, string> = {
  Reviewed: "border-emerald-500/40 bg-emerald-950/40 text-emerald-300",
  Disputed: "border-red-500/40 bg-red-950/40 text-red-300",
  Unreviewed: "border-slate-500/40 bg-black/50 text-slate-300",
};

export const InvestigationRelationships: React.FC<InvestigationRelationshipsProps> = ({
  data,
  isLoading = false,
  onRefresh,
  onReview,
  onOpenInGraph,
  onOpenFindings,
  onOpenEvidence,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [entityTypeFilter, setEntityTypeFilter] = useState("All");
  const [relTypeFilter, setRelTypeFilter] = useState("All");
  const [confFilter, setConfFilter] = useState("All");
  const [obsFilter, setObsFilter] = useState("All");
  const [reviewFilter, setReviewFilter] = useState("All");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  const allRels = useMemo(() => data?.relationships || [], [data]);
  const entityTypes = useMemo(() => data?.allEntityTypes || [], [data]);
  const relTypes = useMemo(() => data?.allRelationshipTypes || [], [data]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRels.filter((r) => {
      if (entityTypeFilter !== "All" && r.sourceType !== entityTypeFilter && r.targetType !== entityTypeFilter) {
        return false;
      }
      if (relTypeFilter !== "All" && r.type !== relTypeFilter) return false;
      if (confFilter !== "All" && r.confidenceLabel !== confFilter) return false;
      if (obsFilter !== "All" && r.observationKind !== obsFilter) return false;
      if (reviewFilter !== "All" && r.reviewStatus !== reviewFilter) return false;
      if (q) {
        const hay = `${r.sourceLabel} ${r.targetLabel} ${r.type} ${r.sourceModule} ${r.explanation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRels, searchQuery, entityTypeFilter, relTypeFilter, confFilter, obsFilter, reviewFilter]);

  const selectedRel = useMemo(
    () => (selectedId ? allRels.find((r) => r.id === selectedId) || null : null),
    [allRels, selectedId]
  );

  const handleSubmitReview = async (action: "Reviewed" | "Disputed") => {
    if (!selectedRel || !onReview) return;
    const trimmed = reviewNote.trim();
    if (action === "Disputed" && !trimmed) {
      setReviewError("A review note is required when disputing a relationship.");
      return;
    }
    try {
      setSubmittingReview(true);
      setReviewError(null);
      await onReview(selectedRel.id, action, trimmed);
      setReviewNote("");
    } catch (err: any) {
      setReviewError(err?.message || "Failed to submit relationship review.");
    } finally {
      setSubmittingReview(false);
    }
  };

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Loading Investigation Relationships and evidence validation...
      </div>
    );
  }

  if (!data || allRels.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No investigation relationships available yet.</div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
          >
            Load Relationships
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {/* Search & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search source, target, relationship, module..."
          className="flex-1 min-w-[180px] rounded bg-black/50 border border-white/15 px-2 py-1 text-[10px] text-white placeholder-slate-500"
        />
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
          >
            Refresh
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10px]">
        <select value={entityTypeFilter} onChange={(e) => setEntityTypeFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Entity/Node Types</option>
          {entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={relTypeFilter} onChange={(e) => setRelTypeFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Relationship Types</option>
          {relTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={confFilter} onChange={(e) => setConfFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Confidence</option>
          <option value="Very High">Very High (90-100)</option>
          <option value="High">High (70-89)</option>
          <option value="Moderate">Moderate (40-69)</option>
          <option value="Low">Low (1-39)</option>
          <option value="Insufficient Evidence">Insufficient Evidence (0)</option>
        </select>
        <select value={obsFilter} onChange={(e) => setObsFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Direct / Inferred</option>
          <option value="Direct">Direct</option>
          <option value="Inferred">Inferred</option>
        </select>
        <select value={reviewFilter} onChange={(e) => setReviewFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Review Status</option>
          <option value="Unreviewed">Unreviewed</option>
          <option value="Reviewed">Reviewed</option>
          <option value="Disputed">Disputed</option>
        </select>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-white">Showing: {filtered.length}/{allRels.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-sky-300">Direct: {data.summary?.directCount ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-amber-300">Inferred: {data.summary?.inferredCount ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-emerald-300">Reviewed: {data.summary?.reviewedCount ?? 0}</div>
      </div>

      {/* Relationship List */}
      <div className="space-y-1.5 max-h-[230px] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="py-5 text-center text-slate-500 text-[11px]">No relationships match the active filters.</div>
        ) : (
          filtered.map((rel) => {
            const isSel = selectedId === rel.id;
            return (
              <div
                key={rel.id}
                onClick={() => { setSelectedId(rel.id); setReviewError(null); }}
                className={`p-2 rounded border cursor-pointer transition-colors space-y-1 ${
                  isSel ? "bg-black/70 border-[#7efeff]/60" : "bg-black/40 border-white/10 hover:border-white/25"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-mono text-[10px] text-slate-200 break-all">
                    <span className="text-white font-semibold">{rel.sourceLabel}</span>{" "}
                    <span className="text-[#7efeff]">[{rel.type}]</span>{" "}
                    <span className="text-[#00ff99] font-semibold">{rel.targetLabel}</span>
                  </div>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[#00ff99] shrink-0">
                    {rel.confidence}% ({rel.confidenceLabel})
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[9px] font-mono">
                  <span className="text-slate-400">
                    {rel.observationKind} • {rel.sourceModule} • Validation: {rel.validationStatus}
                    {rel.requiresReview && rel.reviewStatus === "Unreviewed" ? " • Review Recommended" : ""}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border ${REVIEW_BADGE_STYLES[rel.reviewStatus] || REVIEW_BADGE_STYLES.Unreviewed}`}>
                    {rel.reviewStatus}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Selected Relationship Details & Analyst Review */}
      {selectedRel && (
        <div className="p-3 rounded bg-black/60 border border-[#7efeff]/35 space-y-2 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-white text-[11px]">
                {selectedRel.sourceLabel} [{selectedRel.type}] {selectedRel.targetLabel}
              </div>
              <div className="font-mono text-[9px] text-slate-400">
                {selectedRel.sourceKind} ({selectedRel.sourceType}) → {selectedRel.targetKind} ({selectedRel.targetType}) • Machine Confidence: {selectedRel.confidence}% ({selectedRel.confidenceLabel}, {selectedRel.observationKind})
              </div>
            </div>
            <span className={`px-1.5 py-0.5 rounded border font-mono text-[9px] ${REVIEW_BADGE_STYLES[selectedRel.reviewStatus]}`}>
              {selectedRel.reviewStatus}
            </span>
          </div>

          <div className="text-slate-300">{selectedRel.explanation}</div>

          <div className="font-mono text-[9px] text-slate-400">
            Source: {selectedRel.sourceModule} • Validation Status: {selectedRel.validationStatus}
            {selectedRel.hasBrokenOrMissingRefs ? " • Broken/Missing Evidence Reference Detected" : ""}
          </div>

          {selectedRel.supportingEvidence.length > 0 && (
            <div>
              <div className="text-[#00ff99] font-semibold">Supporting Evidence ({selectedRel.supportingEvidence.length}):</div>
              <ul className="list-disc list-inside text-[9px] font-mono text-slate-300">
                {selectedRel.supportingEvidence.slice(0, 4).map((ev, i) => (
                  <li key={i} className="break-all">{ev}</li>
                ))}
              </ul>
            </div>
          )}

          {selectedRel.conflictingEvidence.length > 0 && (
            <div className="p-1.5 rounded bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[9px] font-mono">
              Conflicting Evidence ({selectedRel.conflictingEvidence.length}): {selectedRel.conflictingEvidence.map((c) => c.description).join(" ; ")}
            </div>
          )}

          {selectedRel.limitations && (
            <div className="text-amber-300/80 text-[9px]">Limitation: {selectedRel.limitations}</div>
          )}

          {/* Cross-Navigation */}
          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenInGraph && (
              <button
                type="button"
                onClick={() => onOpenInGraph(selectedRel.id, selectedRel.sourceId)}
                className="text-[9px] px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
              >
                Open in Investigation Graph →
              </button>
            )}
            {onOpenFindings && (
              <button
                type="button"
                onClick={onOpenFindings}
                className="text-[9px] px-2 py-0.5 rounded border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 cursor-pointer"
              >
                View Findings →
              </button>
            )}
            {onOpenEvidence && (
              <button
                type="button"
                onClick={onOpenEvidence}
                className="text-[9px] px-2 py-0.5 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
              >
                View Evidence →
              </button>
            )}
          </div>

          {/* Analyst Review Action & Audit Trail */}
          {onReview && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="text-[9px] font-mono uppercase text-slate-400 font-bold">Analyst Relationship Review</div>
              <textarea
                rows={2}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Enter analyst review note (required when disputing)..."
                className="w-full rounded bg-black/60 border border-white/15 px-2 py-1 text-[10px] text-white placeholder-slate-500"
              />
              {reviewError && <div className="text-[9px] text-red-300 font-mono">{reviewError}</div>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => handleSubmitReview("Reviewed")}
                  className="text-[9px] px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50 cursor-pointer"
                >
                  {submittingReview ? "Saving..." : "Mark Reviewed"}
                </button>
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => handleSubmitReview("Disputed")}
                  className="text-[9px] px-2.5 py-1 rounded border border-red-500/40 text-red-300 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
                >
                  Dispute Relationship
                </button>
              </div>
            </div>
          )}

          {selectedRel.reviewAuditTrail.length > 0 && (
            <div className="pt-1.5 border-t border-white/10 space-y-1">
              <div className="text-[9px] font-mono uppercase text-slate-400 font-bold">
                Review Audit Trail ({selectedRel.reviewAuditTrail.length})
              </div>
              {selectedRel.reviewAuditTrail.map((entry, idx) => (
                <div key={idx} className="text-[9px] font-mono text-slate-300 bg-black/40 p-1.5 rounded border border-white/5">
                  <span className={entry.action === "Disputed" ? "text-red-300" : "text-emerald-300"}>{entry.action}</span>{" "}
                  • {new Date(entry.reviewedAt).toLocaleString()} • User: {entry.reviewedBy}
                  {entry.note ? ` • Note: "${entry.note}"` : ""}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
