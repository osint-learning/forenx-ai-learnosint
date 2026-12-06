import React, { useMemo, useState } from "react";

interface LinkedRiskSummary {
  assessmentId: string;
  title: string;
  riskScore: number | null;
  riskCategory: string;
  severity: string;
  exposureLabel?: string;
}

interface LinkedFindingSummary {
  findingId: string;
  title: string;
  category: string;
  severity: string;
  confidence: number;
  confidenceLabel?: string;
}

interface AttackNode {
  id: string;
  type: string;
  category: string;
  value: string;
  label: string;
  sources: string[];
  evidences: string[];
  isPrimaryTarget?: boolean;
  isSharedInfrastructure?: boolean;
  linkedRiskCount?: number;
  maxRiskScore?: number | null;
  riskCategory?: string | null;
  severity?: string | null;
  exposureStatus?: string;
  riskAssessments?: LinkedRiskSummary[];
  linkedFindings?: LinkedFindingSummary[];
  confidence?: number | null;
  confidenceLabel?: string | null;
  technicalDetails?: Record<string, string | number | boolean>;
}

interface AttackEdge {
  id: string;
  source: string;
  target: string;
  sourceValue: string;
  targetValue: string;
  type: string;
  confidence: number;
  confidenceLabel: string;
  directObservation: boolean;
  observationKind: string;
  evidenceSources: string[];
  evidences: string[];
  explanation: string;
  limitations?: string;
}

interface AttackSurfaceGraphProps {
  data: {
    target?: string;
    nodes: AttackNode[];
    edges: AttackEdge[];
    summary?: {
      nodeCount: number;
      edgeCount: number;
      entityTypes?: Record<string, number>;
      relationshipTypes?: Record<string, number>;
      riskDistribution?: Record<string, number>;
      severityDistribution?: Record<string, number>;
      exposureDistribution?: Record<string, number>;
      sourceModules?: string[];
      directEdges: number;
      inferredEdges: number;
    };
  } | null;
  isLoading?: boolean;
  onRefresh?: () => void;
}

const NODE_COLORS: Record<string, string> = {
  Domain: "#00ff99",
  Subdomain: "#7efeff",
  IPv4: "#38bdf8",
  IPv6: "#818cf8",
  Certificate: "#f59e0b",
  NameServer: "#a78bfa",
  MailServer: "#c084fc",
  Technology: "#34d399",
  WebServer: "#2dd4bf",
  Infrastructure: "#fb923c",
  URL: "#94a3b8",
};

const RISK_STROKE_COLORS: Record<string, string> = {
  Critical: "#ef4444",
  High: "#f97316",
  Medium: "#f59e0b",
  Low: "#38bdf8",
  Informational: "#10b981",
  "Insufficient Evidence": "#64748b",
};

const RISK_BADGE_CLASSES: Record<string, string> = {
  Critical: "border-red-500/50 bg-red-950/60 text-red-300",
  High: "border-orange-500/50 bg-orange-950/60 text-orange-300",
  Medium: "border-amber-500/50 bg-amber-950/60 text-amber-300",
  Low: "border-sky-500/50 bg-sky-950/60 text-sky-300",
  Informational: "border-emerald-500/50 bg-emerald-950/60 text-emerald-300",
  "Insufficient Evidence": "border-slate-500/50 bg-slate-900/60 text-slate-300",
};

export const AttackSurfaceGraph: React.FC<AttackSurfaceGraphProps> = ({
  data,
  isLoading = false,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [entityFilter, setEntityFilter] = useState<string>("All");
  const [relFilter, setRelFilter] = useState<string>("All");
  const [riskFilter, setRiskFilter] = useState<string>("All");
  const [severityFilter, setSeverityFilter] = useState<string>("All");
  const [exposureFilter, setExposureFilter] = useState<string>("All");
  const [sourceFilter, setSourceFilter] = useState<string>("All");

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [collapseToNeighborhood, setCollapseToNeighborhood] = useState<boolean>(false);

  const allNodes = useMemo(() => data?.nodes || [], [data]);
  const allEdges = useMemo(() => data?.edges || [], [data]);

  const entityTypes = useMemo(() => Array.from(new Set(allNodes.map((n) => n.type))).sort(), [allNodes]);
  const relTypes = useMemo(() => Array.from(new Set(allEdges.map((e) => e.type))).sort(), [allEdges]);
  const riskCategories = useMemo(
    () => Array.from(new Set(allNodes.map((n) => n.riskCategory || "Unassessed"))),
    [allNodes]
  );
  const severities = useMemo(
    () => Array.from(new Set(allNodes.map((n) => n.severity || "Unassessed"))),
    [allNodes]
  );
  const exposureStatuses = useMemo(
    () => Array.from(new Set(allNodes.map((n) => n.exposureStatus || "Observed"))).sort(),
    [allNodes]
  );
  const sourceModules = useMemo(
    () => Array.from(new Set(allNodes.flatMap((n) => n.sources || []))).sort(),
    [allNodes]
  );

  const neighborIdsOfSelected = useMemo(() => {
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const e of allEdges) {
      if (e.source === selectedNodeId) set.add(e.target);
      if (e.target === selectedNodeId) set.add(e.source);
    }
    return set;
  }, [allEdges, selectedNodeId]);

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = allNodes.filter((n) => {
      if (collapseToNeighborhood && neighborIdsOfSelected && !neighborIdsOfSelected.has(n.id)) {
        return false;
      }
      if (entityFilter !== "All" && n.type !== entityFilter && !n.isPrimaryTarget) return false;
      if (riskFilter !== "All" && (n.riskCategory || "Unassessed") !== riskFilter) return false;
      if (severityFilter !== "All" && (n.severity || "Unassessed") !== severityFilter) return false;
      if (exposureFilter !== "All" && (n.exposureStatus || "Observed") !== exposureFilter) return false;
      if (sourceFilter !== "All" && !(n.sources || []).includes(sourceFilter)) return false;
      if (q) {
        const hay = `${n.label} ${n.value} ${n.type} ${(n.sources || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return base.slice(0, 40);
  }, [
    allNodes,
    collapseToNeighborhood,
    neighborIdsOfSelected,
    entityFilter,
    riskFilter,
    severityFilter,
    exposureFilter,
    sourceFilter,
    searchQuery,
  ]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return allEdges.filter(
      (e) =>
        filteredNodeIds.has(e.source) &&
        filteredNodeIds.has(e.target) &&
        (relFilter === "All" || e.type === relFilter)
    );
  }, [allEdges, filteredNodeIds, relFilter]);

  const positionedNodes = useMemo(() => {
    const cx = 320;
    const cy = 200;
    const primary = filteredNodes.find((n) => n.isPrimaryTarget) || filteredNodes[0];
    const others = filteredNodes.filter((n) => n.id !== primary?.id);
    const map = new Map<string, AttackNode & { x: number; y: number }>();

    if (primary) {
      map.set(primary.id, { ...primary, x: cx, y: cy });
    }

    const total = others.length || 1;
    others.forEach((n, idx) => {
      const ring = idx % 2 === 0 ? 128 : 184;
      const angle = (2 * Math.PI * idx) / total - Math.PI / 2;
      map.set(n.id, {
        ...n,
        x: cx + Math.cos(angle) * ring,
        y: cy + Math.sin(angle) * (ring * 0.78),
      });
    });

    return map;
  }, [filteredNodes]);

  const selectedNode = selectedNodeId ? allNodes.find((n) => n.id === selectedNodeId) || null : null;
  const selectedEdge = selectedEdgeId ? filteredEdges.find((e) => e.id === selectedEdgeId) || null : null;

  const relatedAssets = useMemo(() => {
    if (!selectedNode) return [];
    const nodeById = new Map(allNodes.map((n) => [n.id, n]));
    const items: Array<{ edgeId: string; relType: string; direction: string; asset: AttackNode; confidence: number; observationKind: string }> = [];
    for (const e of allEdges) {
      if (e.source === selectedNode.id && nodeById.has(e.target)) {
        items.push({ edgeId: e.id, relType: e.type, direction: "outgoing", asset: nodeById.get(e.target)!, confidence: e.confidence, observationKind: e.observationKind });
      } else if (e.target === selectedNode.id && nodeById.has(e.source)) {
        items.push({ edgeId: e.id, relType: e.type, direction: "incoming", asset: nodeById.get(e.source)!, confidence: e.confidence, observationKind: e.observationKind });
      }
    }
    return items;
  }, [selectedNode, allEdges, allNodes]);

  const handleFitToScreen = () => {
    const pts = Array.from(positionedNodes.values());
    if (pts.length === 0) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const minX = Math.min(...pts.map((p) => p.x)) - 45;
    const maxX = Math.max(...pts.map((p) => p.x)) + 45;
    const minY = Math.min(...pts.map((p) => p.y)) - 40;
    const maxY = Math.max(...pts.map((p) => p.y)) + 40;
    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(100, maxY - minY);
    const nextZoom = Math.max(0.6, Math.min(1.8, Number(Math.min(620 / spanX, 380 / spanY).toFixed(2))));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    setZoom(nextZoom);
    setPan({ x: 320 - midX * nextZoom, y: 200 - midY * nextZoom });
  };

  const handleReset = () => {
    setSearchQuery("");
    setEntityFilter("All");
    setRelFilter("All");
    setRiskFilter("All");
    setSeverityFilter("All");
    setExposureFilter("All");
    setSourceFilter("All");
    setCollapseToNeighborhood(false);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Building Attack Surface Map from OSINT entities, relationships, and risk assessments...
      </div>
    );
  }

  if (!data || allNodes.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No attack surface assets available yet.</div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
          >
            Generate Attack Surface Map
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {/* Search + Interactive Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search assets, IPs, domains, tech..."
          className="flex-1 min-w-[170px] rounded bg-black/50 border border-white/15 px-2 py-1 text-[10px] text-white placeholder-slate-500"
        />

        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(1))))}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
            title="Zoom out"
          >
            -
          </button>
          <button
            type="button"
            onClick={handleFitToScreen}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
          >
            Fit
          </button>
          {selectedNode && (
            <button
              type="button"
              onClick={() => setCollapseToNeighborhood((v) => !v)}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                collapseToNeighborhood
                  ? "border-[#00ff99]/50 text-[#00ff99] bg-[#00ff99]/10"
                  : "border-white/15 text-slate-300 hover:text-white"
              }`}
            >
              {collapseToNeighborhood ? "Expand All" : "Focus Neighbors"}
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
          >
            Reset
          </button>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
            >
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Multi-Facet Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10px]">
        <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Asset Types ({allNodes.length})</option>
          {entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={relFilter} onChange={(e) => setRelFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Relationships ({allEdges.length})</option>
          {relTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Risk Categories</option>
          {riskCategories.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Severities</option>
          {severities.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={exposureFilter} onChange={(e) => setExposureFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Exposure</option>
          {exposureStatuses.map((ex) => <option key={ex} value={ex}>{ex}</option>)}
        </select>
        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Sources</option>
          {sourceModules.map((src) => <option key={src} value={src}>{src}</option>)}
        </select>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-white">Assets: {filteredNodes.length}/{allNodes.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-[#7efeff]">Edges: {filteredEdges.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-emerald-300">Direct: {data.summary?.directEdges ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-amber-300">Inferred: {data.summary?.inferredEdges ?? 0}</div>
      </div>

      {/* Asset-Type & Risk Distribution Chips */}
      {(data.summary?.entityTypes || data.summary?.riskDistribution) && (
        <div className="flex flex-wrap gap-1 text-[9px] font-mono">
          {Object.entries(data.summary?.entityTypes || {}).slice(0, 6).map(([type, count]) => (
            <span key={`t-${type}`} className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-slate-300">
              {type}: {count}
            </span>
          ))}
          {Object.entries(data.summary?.riskDistribution || {})
            .filter(([cat]) => cat !== "Unassessed")
            .map(([cat, count]) => (
              <span key={`r-${cat}`} className={`px-1.5 py-0.5 rounded border ${RISK_BADGE_CLASSES[cat] || "border-white/15 text-slate-300"}`}>
                Risk {cat}: {count}
              </span>
            ))}
        </div>
      )}

      {/* SVG Graph Canvas */}
      <div
        className="relative rounded-lg border border-white/15 bg-black/60 overflow-hidden cursor-grab active:cursor-grabbing select-none"
        style={{ height: 320 }}
        onMouseDown={(e) => setDragging({ active: true, startX: e.clientX - pan.x, startY: e.clientY - pan.y })}
        onMouseMove={(e) => {
          if (dragging.active) {
            setPan({ x: e.clientX - dragging.startX, y: e.clientY - dragging.startY });
          }
        }}
        onMouseUp={() => setDragging((d) => ({ ...d, active: false }))}
        onMouseLeave={() => setDragging((d) => ({ ...d, active: false }))}
      >
        <svg viewBox="0 0 640 400" className="w-full h-full">
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Edges */}
            {filteredEdges.map((edge) => {
              const s = positionedNodes.get(edge.source);
              const t = positionedNodes.get(edge.target);
              if (!s || !t) return null;
              const isSel = selectedEdgeId === edge.id;
              return (
                <g
                  key={edge.id}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedNodeId(null); }}
                  className="cursor-pointer"
                >
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={isSel ? "#00ff99" : edge.directObservation ? "#38bdf8" : "#f59e0b"}
                    strokeOpacity={isSel ? 1 : 0.45}
                    strokeWidth={isSel ? 2.4 : 1.2}
                    strokeDasharray={edge.directObservation ? undefined : "4 3"}
                  />
                </g>
              );
            })}

            {/* Nodes */}
            {Array.from(positionedNodes.values()).map((node) => {
              const baseColor = NODE_COLORS[node.type] || "#94a3b8";
              const riskColor = node.riskCategory ? RISK_STROKE_COLORS[node.riskCategory] : null;
              const strokeColor = selectedNodeId === node.id ? "#ffffff" : riskColor || baseColor;
              const r = node.isPrimaryTarget ? 14 : node.linkedRiskCount && node.linkedRiskCount > 0 ? 10 : 8;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedNodeId(node.id); setSelectedEdgeId(null); }}
                  className="cursor-pointer"
                >
                  <circle
                    r={r}
                    fill={baseColor}
                    fillOpacity={0.22}
                    stroke={strokeColor}
                    strokeWidth={selectedNodeId === node.id ? 2.6 : riskColor ? 2.1 : 1.5}
                  />
                  {node.maxRiskScore !== null && node.maxRiskScore !== undefined && (
                    <text y={3} textAnchor="middle" fill="#ffffff" fontSize="6.5" fontFamily="monospace" fontWeight="bold">
                      {node.maxRiskScore}
                    </text>
                  )}
                  <text
                    y={r + 10}
                    textAnchor="middle"
                    fill="#cbd5e1"
                    fontSize="8"
                    fontFamily="monospace"
                  >
                    {node.value.length > 18 ? `${node.value.slice(0, 16)}..` : node.value}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        {allNodes.length > 40 && (
          <div className="absolute bottom-1.5 right-2 text-[9px] text-slate-400 bg-black/70 px-1.5 py-0.5 rounded">
            Showing up to 40 of {allNodes.length} assets (use search/filters to narrow)
          </div>
        )}
      </div>

      {/* Selected Asset Details Panel */}
      {selectedNode && (
        <div className="p-3 rounded bg-black/50 border border-[#7efeff]/30 space-y-2 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-white text-[11px]">{selectedNode.label}</span>
              <div className="text-slate-400 font-mono text-[9px]">
                Type: {selectedNode.type} • Exposure: {selectedNode.exposureStatus || "Observed"}
                {selectedNode.confidence !== null && selectedNode.confidence !== undefined
                  ? ` • Confidence: ${selectedNode.confidence}% (${selectedNode.confidenceLabel || "Assessed"})`
                  : ""}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {selectedNode.riskCategory && (
                <span className={`px-1.5 py-0.5 rounded border font-mono text-[9px] ${RISK_BADGE_CLASSES[selectedNode.riskCategory] || "border-white/15 text-slate-300"}`}>
                  {selectedNode.riskCategory}{selectedNode.maxRiskScore !== null && selectedNode.maxRiskScore !== undefined ? ` (${selectedNode.maxRiskScore}/100)` : ""}
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[#7efeff]">
                {selectedNode.type}
              </span>
            </div>
          </div>

          <div className="text-slate-400">
            <span className="text-slate-300 font-semibold">Discovery Sources:</span> {(selectedNode.sources || []).join(", ") || "Unknown"}
          </div>

          {selectedNode.isSharedInfrastructure && (
            <div className="p-1.5 rounded bg-amber-950/30 border border-amber-500/30 text-amber-300">
              Shared infrastructure notice: Shared DNS, CDN, mail, or certificate SAN coverage does not imply common organizational ownership.
            </div>
          )}

          {selectedNode.technicalDetails && Object.keys(selectedNode.technicalDetails).length > 0 && (
            <div>
              <div className="text-slate-300 font-semibold mb-0.5">Technical Details:</div>
              <div className="flex flex-wrap gap-1 font-mono text-[9px]">
                {Object.entries(selectedNode.technicalDetails).slice(0, 8).map(([k, v]) => (
                  <span key={k} className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 text-slate-300">
                    {k}: {String(v)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {relatedAssets.length > 0 && (
            <div>
              <div className="text-slate-300 font-semibold mb-0.5">Related Assets ({relatedAssets.length}):</div>
              <div className="flex flex-wrap gap-1">
                {relatedAssets.slice(0, 8).map((ra) => (
                  <button
                    key={ra.edgeId}
                    type="button"
                    onClick={() => setSelectedNodeId(ra.asset.id)}
                    className="px-1.5 py-0.5 rounded bg-black/60 border border-white/10 hover:border-[#7efeff]/50 text-[9px] font-mono text-slate-200 cursor-pointer"
                  >
                    {ra.relType} → {ra.asset.value} ({ra.observationKind})
                  </button>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(selectedNode.riskAssessments) && selectedNode.riskAssessments.length > 0 && (
            <div>
              <div className="text-amber-300 font-semibold mb-0.5">Linked Risk Assessments ({selectedNode.riskAssessments.length}):</div>
              <div className="space-y-0.5 font-mono text-[9px]">
                {selectedNode.riskAssessments.map((r) => (
                  <div key={r.assessmentId} className="text-slate-300">
                    • {r.title} — <span className="text-white">{r.riskCategory}</span> ({r.riskScore ?? "N/A"}/100, {r.severity})
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(selectedNode.linkedFindings) && selectedNode.linkedFindings.length > 0 && (
            <div>
              <div className="text-[#00ff99] font-semibold mb-0.5">Associated Findings ({selectedNode.linkedFindings.length}):</div>
              <div className="space-y-0.5 font-mono text-[9px]">
                {selectedNode.linkedFindings.map((lf) => (
                  <div key={lf.findingId} className="text-slate-300">
                    • [{lf.severity}] {lf.title} ({lf.confidence}% {lf.confidenceLabel || ""})
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedNode.evidences?.length > 0 && (
            <div className="text-slate-300 font-mono break-all text-[9px]">
              <span className="text-slate-400">Evidence References:</span> {selectedNode.evidences.slice(0, 3).join(" ; ")}
            </div>
          )}
        </div>
      )}

      {selectedEdge && (
        <div className="p-3 rounded bg-black/50 border border-[#00ff99]/30 space-y-1 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">
              {selectedEdge.sourceValue} [{selectedEdge.type}] {selectedEdge.targetValue}
            </span>
            <span className="text-[#00ff99] font-mono">
              {selectedEdge.confidence}% ({selectedEdge.observationKind})
            </span>
          </div>
          <div className="text-slate-300">{selectedEdge.explanation}</div>
          <div className="text-slate-400">Sources: {(selectedEdge.evidenceSources || []).join(", ")}</div>
          {selectedEdge.limitations && (
            <div className="text-amber-300/80">Limitation: {selectedEdge.limitations}</div>
          )}
        </div>
      )}
    </div>
  );
};
