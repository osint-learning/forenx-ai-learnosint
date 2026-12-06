import React, { useMemo, useState } from "react";

export interface TimelineEventItem {
  id: string;
  timestamp: string | null;
  timestampMs: number | null;
  timestampAvailable: boolean;
  timestampLabel: string;
  timestampKind: "Event Occurrence" | "Processing / Recorded";
  category: string;
  title: string;
  description: string;
  sourceModule: string;
  relatedEntity?: string | null;
  relatedFindingId?: string | null;
  relatedFindingTitle?: string | null;
  findingSeverity?: string | null;
  evidenceRef?: string | null;
  evidenceId?: string | null;
}

interface InvestigationTimelineProps {
  data: {
    target?: string;
    events: TimelineEventItem[];
    categories?: string[];
    sourceModules?: string[];
    entities?: string[];
    severities?: string[];
    summary?: {
      totalEvents: number;
      filteredEvents: number;
      timestampedEvents: number;
      unavailableTimestampEvents: number;
      occurrenceEvents: number;
      processingEvents: number;
    };
    historicalLimitations?: string;
  } | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  onNavigateFinding?: () => void;
  onNavigateEvidence?: () => void;
  onNavigateGraph?: () => void;
}

const KIND_BADGE: Record<string, string> = {
  "Event Occurrence": "border-emerald-500/40 bg-emerald-950/40 text-emerald-300",
  "Processing / Recorded": "border-sky-500/40 bg-sky-950/40 text-sky-300",
};

export const InvestigationTimeline: React.FC<InvestigationTimelineProps> = ({
  data,
  isLoading = false,
  onRefresh,
  onNavigateFinding,
  onNavigateEvidence,
  onNavigateGraph,
}) => {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [sourceFilter, setSourceFilter] = useState("All");
  const [entityFilter, setEntityFilter] = useState("All");
  const [severityFilter, setSeverityFilter] = useState("All");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const allEvents = useMemo(() => data?.events || [], [data]);
  const categories = useMemo(() => data?.categories || [], [data]);
  const sourceModules = useMemo(() => data?.sourceModules || [], [data]);
  const entities = useMemo(() => data?.entities || [], [data]);
  const severities = useMemo(() => data?.severities || [], [data]);

  const filtered = useMemo(() => {
    const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00.000Z`) : null;
    const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59.999Z`) : null;
    return allEvents.filter((ev) => {
      if (categoryFilter !== "All" && ev.category !== categoryFilter) return false;
      if (sourceFilter !== "All" && ev.sourceModule !== sourceFilter) return false;
      if (entityFilter !== "All" && ev.relatedEntity !== entityFilter) return false;
      if (severityFilter !== "All" && ev.findingSeverity !== severityFilter) return false;
      if (fromMs !== null && Number.isFinite(fromMs) && (ev.timestampMs === null || ev.timestampMs < fromMs)) return false;
      if (toMs !== null && Number.isFinite(toMs) && (ev.timestampMs === null || ev.timestampMs > toMs)) return false;
      return true;
    });
  }, [allEvents, dateFrom, dateTo, categoryFilter, sourceFilter, entityFilter, severityFilter]);

  const selectedEvent = useMemo(
    () => (selectedEventId ? allEvents.find((e) => e.id === selectedEventId) || null : null),
    [allEvents, selectedEventId]
  );

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Building chronological Investigation Timeline from persisted records...
      </div>
    );
  }

  if (!data || allEvents.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No persisted timeline events recorded yet.</div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer"
          >
            Load Timeline
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {/* Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase text-[#00ff99] font-bold">
          Chronological Investigation Timeline
        </span>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer"
          >
            Refresh
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10px]">
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white" />
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Source Modules</option>
          {sourceModules.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Entities</option>
          {entities.map((en) => <option key={en} value={en}>{en}</option>)}
        </select>
        <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Severities</option>
          {severities.map((sv) => <option key={sv} value={sv}>{sv}</option>)}
        </select>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-white">Events: {filtered.length}/{allEvents.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-emerald-300">Occurred: {data.summary?.occurrenceEvents ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-sky-300">Processed: {data.summary?.processingEvents ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-amber-300">No TS: {data.summary?.unavailableTimestampEvents ?? 0}</div>
      </div>

      {data.historicalLimitations && (
        <div className="px-2 py-1 rounded bg-black/40 border border-white/10 text-[9px] text-slate-400">
          {data.historicalLimitations}
        </div>
      )}

      {/* Chronological Event List */}
      <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1 font-mono">
        {filtered.length === 0 ? (
          <div className="py-5 text-center text-slate-500 text-[11px]">No timeline events match active filters.</div>
        ) : (
          filtered.map((ev) => {
            const isSel = selectedEventId === ev.id;
            return (
              <div
                key={ev.id}
                onClick={() => setSelectedEventId(ev.id)}
                className={`p-2 rounded border cursor-pointer space-y-1 transition-colors ${
                  isSel ? "bg-black/70 border-[#00ff99]/60" : "bg-black/40 border-white/10 hover:border-white/25"
                }`}
              >
                <div className="flex items-start justify-between gap-2 text-[10px]">
                  <span className="text-white font-bold">{ev.title}</span>
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${KIND_BADGE[ev.timestampKind] || "border-white/15 text-slate-300"}`}>
                    {ev.timestampKind}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-400">
                  <span>{ev.category} • {ev.sourceModule}{ev.findingSeverity ? ` • ${ev.findingSeverity}` : ""}</span>
                  <span className={ev.timestampAvailable ? "text-slate-300" : "text-amber-300"}>
                    {ev.timestampAvailable ? new Date(ev.timestamp!).toLocaleString() : "Timestamp unavailable"}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Selected Event Details Panel */}
      {selectedEvent && (
        <div className="p-3 rounded bg-black/60 border border-[#00ff99]/35 space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-white text-[11px]">{selectedEvent.title}</span>
            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${KIND_BADGE[selectedEvent.timestampKind]}`}>
              {selectedEvent.timestampKind}
            </span>
          </div>
          {selectedEvent.description && <p className="text-slate-300">{selectedEvent.description}</p>}
          <div className="font-mono text-[9px] text-slate-400 space-y-0.5">
            <div>Original Timestamp: {selectedEvent.timestampAvailable ? selectedEvent.timestamp : "Timestamp unavailable"}</div>
            <div>Source Module: {selectedEvent.sourceModule} • Category: {selectedEvent.category}</div>
            {selectedEvent.relatedEntity && <div>Related Entity: {selectedEvent.relatedEntity}</div>}
            {selectedEvent.relatedFindingTitle && <div>Related Finding: {selectedEvent.relatedFindingTitle} ({selectedEvent.findingSeverity || "N/A"})</div>}
            {selectedEvent.evidenceRef && <div className="break-all">Evidence Reference: {selectedEvent.evidenceRef}</div>}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {selectedEvent.relatedEntity && onNavigateGraph && (
              <button type="button" onClick={onNavigateGraph} className="text-[9px] px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer">
                View in Investigation Graph →
              </button>
            )}
            {selectedEvent.relatedFindingId && onNavigateFinding && (
              <button type="button" onClick={onNavigateFinding} className="text-[9px] px-2 py-0.5 rounded border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 cursor-pointer">
                View Finding →
              </button>
            )}
            {(selectedEvent.evidenceId || selectedEvent.evidenceRef) && onNavigateEvidence && (
              <button type="button" onClick={onNavigateEvidence} className="text-[9px] px-2 py-0.5 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer">
                View Evidence →
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
