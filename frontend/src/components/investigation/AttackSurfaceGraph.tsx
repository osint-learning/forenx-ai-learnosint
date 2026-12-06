import React, { useMemo, useState } from "react";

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

export const AttackSurfaceGraph: React.FC<AttackSurfaceGraphProps> = ({
  data,
  isLoading = false,
  onRefresh,
}) => {
  const [entityFilter, setEntityFilter] = useState<string>("All");
  const [relFilter, setRelFilter] = useState<string>("All");
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const allNodes = data?.nodes || [];
  const allEdges = data?.edges || [];

  const entityTypes = useMemo(
    () => Array.from(new Set(allNodes.map((n) => n.type))).sort(),
    [allNodes]
  );
  const relTypes = useMemo(
    () => Array.from(new Set(allEdges.map((e) => e.type))).sort(),
    [allEdges]
  );

  const filteredNodes = useMemo(() => {
    const base = entityFilter === "All"
      ? allNodes
      : allNodes.filter((n) => n.type === entityFilter || n.isPrimaryTarget);
    // Bound displayed nodes for clear SVG layout while preserving primary target
    return base.slice(0, 40);
  }, [allNodes, entityFilter]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return allEdges.filter(
      (e) =>
        filteredNodeIds.has(e.source) &&
        filteredNodeIds.has(e.target) &&
        (relFilter === "All" || e.type === relFilter)
    );
  }, [allEdges, filteredNodeIds, relFilter]);

  // Deterministic radial layout centered on primary target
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
      const ring = idx % 2 === 0 ? 130 : 185;
      const angle = (2 * Math.PI * idx) / total - Math.PI / 2;
      map.set(n.id, {
        ...n,
        x: cx + Math.cos(angle) * ring,
        y: cy + Math.sin(angle) * (ring * 0.78),
      });
    });

    return map;
  }, [filteredNodes]);

  const selectedNode = selectedNodeId ? positionedNodes.get(selectedNodeId) || null : null;
  const selectedEdge = selectedEdgeId ? filteredEdges.find((e) => e.id === selectedEdgeId) || null : null;

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Building Attack Surface Map from OSINT entities and relationships...
      </div>
    );
  }

  if (!data || allNodes.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No attack surface entities available yet.</div>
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
    <div className="space-y-3 text-xs">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="rounded bg-black/50 border border-white/15 px-2 py-1 text-[10px] text-white"
          >
            <option value="All">All Entities ({allNodes.length})</option>
            {entityTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={relFilter}
            onChange={(e) => setRelFilter(e.target.value)}
            className="rounded bg-black/50 border border-white/15 px-2 py-1 text-[10px] text-white"
          >
            <option value="All">All Relationships ({allEdges.length})</option>
            {relTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 text-[10px]">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(1))))}
            className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
          >
            -
          </button>
          <button
            type="button"
            onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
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

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-white">Nodes: {allNodes.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-[#7efeff]">Edges: {allEdges.length}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-emerald-300">Direct: {data.summary?.directEdges ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-amber-300">Inferred: {data.summary?.inferredEdges ?? 0}</div>
      </div>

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
                <g key={edge.id} onClick={(ev) => { ev.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedNodeId(null); }} className="cursor-pointer">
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
              const color = NODE_COLORS[node.type] || "#94a3b8";
              const isSel = selectedNodeId === node.id;
              const r = node.isPrimaryTarget ? 14 : 8;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedNodeId(node.id); setSelectedEdgeId(null); }}
                  className="cursor-pointer"
                >
                  <circle
                    r={r}
                    fill={color}
                    fillOpacity={0.22}
                    stroke={isSel ? "#ffffff" : color}
                    strokeWidth={isSel ? 2.5 : 1.5}
                  />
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
            Showing 40 of {allNodes.length} entities (use Entity filter to focus)
          </div>
        )}
      </div>

      {/* Selected Node or Edge Details Panel */}
      {selectedNode && (
        <div className="p-3 rounded bg-black/50 border border-[#7efeff]/30 space-y-1 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">{selectedNode.label}</span>
            <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[#7efeff]">{selectedNode.type}</span>
          </div>
          <div className="text-slate-400">Sources: {(selectedNode.sources || []).join(", ") || "Unknown"}</div>
          {selectedNode.isSharedInfrastructure && (
            <div className="text-amber-300">Note: Shared DNS/CDN/mail infrastructure does not imply common organizational ownership.</div>
          )}
          {selectedNode.evidences?.length > 0 && (
            <div className="text-slate-300 font-mono break-all">Evidence: {selectedNode.evidences.slice(0, 2).join(" ; ")}</div>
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
