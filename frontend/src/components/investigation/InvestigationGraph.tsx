import React, { useEffect, useMemo, useState } from "react";

export interface InvestigationGraphNode {
  id: string;
  nodeKind: "Entity" | "Finding" | "Evidence";
  type: string;
  category: string;
  label: string;
  value?: string;
  title?: string;
  description?: string;
  severity?: string;
  confidence?: number | null;
  confidenceLabel?: string | null;
  confidenceBreakdown?: {
    supportingEvidenceCount?: number;
    conflictingEvidenceCount?: number;
    directObservation?: boolean;
  } | null;
  validationStatus?: string;
  validation?: {
    validationStatus?: string;
    validationWarnings?: string[];
    validationErrors?: string[];
  } | null;
  deduplication?: {
    status?: string;
    canonicalFindingId?: string;
    mergedCount?: number;
    mergedFindingIds?: string[];
  } | null;
  explanation?: {
    findingSummary?: string;
    technicalExplanation?: string;
    evidenceBasedReasoning?: string;
  } | null;
  supportingEntities?: string[];
  linkedEvidence?: Array<{
    evidenceId: string;
    sourceModule: string;
    description: string;
    verificationStatus: string;
  }>;
  evidenceId?: string;
  sourceModule?: string;
  originalReference?: string;
  collectedAt?: string | null;
  verificationStatus?: string;
  findingIds?: string[];
  attributes?: Record<string, any>;
  sources?: string[];
  evidences?: string[];
  isPrimaryTarget?: boolean;
  isSharedInfrastructure?: boolean;
}

export interface InvestigationGraphEdge {
  id: string;
  source: string;
  target: string;
  relationshipGroup: "entity_entity" | "entity_finding" | "finding_evidence" | "finding_finding";
  type: string;
  confidence: number;
  confidenceLabel: string;
  directObservation: boolean;
  observationKind: "Direct" | "Inferred";
  isDirected?: boolean;
  reviewStatus?: "Unreviewed" | "Reviewed" | "Disputed";
  supportingEvidence?: string[];
  conflictingEvidence?: Array<{ findingId?: string; evidenceId?: string; description?: string; sourceModule?: string }>;
  validationStatus?: string;
  verificationStatus?: string;
  explanation?: string;
  sourceModule?: string;
  limitations?: string;
}

interface InvestigationGraphProps {
  data: {
    target?: string;
    nodes: InvestigationGraphNode[];
    edges: InvestigationGraphEdge[];
    evidenceValidation?: {
      totalEvidenceRecords?: number;
      missingReferenceCount?: number;
      brokenReferenceCount?: number;
      conflictingEvidenceCount?: number;
      isIntegrityValid?: boolean;
    };
    summary?: {
      nodeCount: number;
      edgeCount: number;
      entityCount: number;
      findingCount: number;
      evidenceCount: number;
      directEdges: number;
      inferredEdges: number;
      conflictingEdges?: number;
      reviewSummary?: {
        reviewedCount: number;
        disputedCount: number;
        unreviewedCount: number;
      };
    };
  } | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  onNavigateSource?: (sourceModule: string) => void;
  onNavigateTab?: (tab: "findings" | "correlated-findings" | "evidence" | "relationships" | "attack-surface") => void;
  focusedEdgeId?: string | null;
  focusedNodeId?: string | null;
}

function findShortestPath(
  edges: InvestigationGraphEdge[],
  startId: string,
  endId: string,
  maxDepth = 6
): { found: boolean; nodeIds: string[]; edgeIds: string[]; reason: string } {
  if (!startId || !endId) {
    return { found: false, nodeIds: [], edgeIds: [], reason: "Select both start and target nodes." };
  }
  if (startId === endId) {
    return { found: true, nodeIds: [startId], edgeIds: [], reason: "Start and target are the same node." };
  }
  const adj = new Map<string, Array<{ neighbor: string; edge: InvestigationGraphEdge }>>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push({ neighbor: e.target, edge: e });
    adj.get(e.target)!.push({ neighbor: e.source, edge: e });
  }
  const queue: Array<{ nodeId: string; nodes: string[]; edgeIds: string[] }> = [
    { nodeId: startId, nodes: [startId], edgeIds: [] },
  ];
  const visited = new Set<string>([startId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.edgeIds.length >= maxDepth) continue;
    for (const step of adj.get(cur.nodeId) || []) {
      if (visited.has(step.neighbor)) continue;
      const nextNodes = [...cur.nodes, step.neighbor];
      const nextEdges = [...cur.edgeIds, step.edge.id];
      if (step.neighbor === endId) {
        return {
          found: true,
          nodeIds: nextNodes,
          edgeIds: nextEdges,
          reason: `Path found across ${nextEdges.length} validated relationship(s).`,
        };
      }
      visited.add(step.neighbor);
      queue.push({ nodeId: step.neighbor, nodes: nextNodes, edgeIds: nextEdges });
    }
  }

  return {
    found: false,
    nodeIds: [],
    edgeIds: [],
    reason: "No stored relationship path connects these nodes.",
  };
}

export const InvestigationGraph: React.FC<InvestigationGraphProps> = ({
  data,
  isLoading = false,
  onRefresh,
  onNavigateSource,
  onNavigateTab,
  focusedEdgeId = null,
  focusedNodeId = null,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [nodeTypeFilter, setNodeTypeFilter] = useState("All");
  const [relFilter, setRelFilter] = useState("All");
  const [confFilter, setConfFilter] = useState("All");
  const [reviewFilter, setReviewFilter] = useState("All");
  const [enabledGroups, setEnabledGroups] = useState<Record<string, boolean>>({
    entity_entity: true,
    entity_finding: true,
    finding_evidence: true,
    finding_finding: true,
  });
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panDrag, setPanDrag] = useState<{ active: boolean; startX: number; startY: number }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const [draggedOffsets, setDraggedOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origDx: number;
    origDy: number;
  } | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  useEffect(() => {
    if (focusedEdgeId) {
      setSelectedEdgeId(focusedEdgeId);
      setSelectedNodeId(null);
    } else if (focusedNodeId) {
      setSelectedNodeId(focusedNodeId);
      setSelectedEdgeId(null);
    }
  }, [focusedEdgeId, focusedNodeId]);
  const [collapsedBranchIds, setCollapsedBranchIds] = useState<string[]>([]);
  const [expandedFocusIds, setExpandedFocusIds] = useState<string[]>([]);

  const [pathStartId, setPathStartId] = useState<string>("");
  const [pathEndId, setPathEndId] = useState<string>("");
  const [activePath, setActivePath] = useState<{
    found: boolean;
    nodeIds: string[];
    edgeIds: string[];
    reason: string;
  } | null>(null);

  const allNodes = useMemo(() => data?.nodes || [], [data]);
  const allEdges = useMemo(() => data?.edges || [], [data]);

  const nodeById = useMemo(() => new Map(allNodes.map((n) => [n.id, n])), [allNodes]);
  const relTypes = useMemo(() => Array.from(new Set(allEdges.map((e) => e.type))).sort(), [allEdges]);

  const collapsedSet = useMemo(() => new Set(collapsedBranchIds), [collapsedBranchIds]);
  const hiddenByCollapse = useMemo(() => {
    const hidden = new Set<string>();
    for (const rootId of collapsedSet) {
      for (const e of allEdges) {
        if (e.source === rootId && e.target !== rootId) {
          hidden.add(e.target);
        }
      }
    }
    return hidden;
  }, [collapsedSet, allEdges]);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const expandedSet = new Set(expandedFocusIds);

    const matched = allNodes.filter((n) => {
      if (hiddenByCollapse.has(n.id) && !expandedSet.has(n.id)) return false;
      if (nodeTypeFilter !== "All" && n.nodeKind !== nodeTypeFilter && n.type !== nodeTypeFilter) return false;
      if (confFilter !== "All" && n.confidenceLabel && n.confidenceLabel !== confFilter) return false;
      if (q) {
        const hay = `${n.label} ${n.type} ${n.nodeKind} ${n.sourceModule || ""} ${(n.sources || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Prioritize primary target, findings, and connected nodes within sensible rendering limit (45)
    const sorted = [...matched].sort((a, b) => {
      if (a.isPrimaryTarget !== b.isPrimaryTarget) return a.isPrimaryTarget ? -1 : 1;
      const rank = { Finding: 0, Entity: 1, Evidence: 2 };
      return (rank[a.nodeKind] ?? 3) - (rank[b.nodeKind] ?? 3);
    });

    if (expandedSet.size > 0) {
      const base = sorted.slice(0, 35);
      const baseIds = new Set(base.map((n) => n.id));
      for (const id of expandedSet) {
        if (!baseIds.has(id) && nodeById.has(id)) {
          base.push(nodeById.get(id)!);
          baseIds.add(id);
        }
      }
      return base.slice(0, 60);
    }

    return sorted.slice(0, 45);
  }, [allNodes, hiddenByCollapse, expandedFocusIds, nodeTypeFilter, confFilter, searchQuery, nodeById]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    return allEdges.filter((e) => {
      if (!visibleNodeIds.has(e.source) || !visibleNodeIds.has(e.target)) return false;
      if (enabledGroups[e.relationshipGroup] === false) return false;
      if (relFilter !== "All" && e.type !== relFilter) return false;
      if (confFilter !== "All" && e.confidenceLabel !== confFilter) return false;
      if (reviewFilter !== "All" && (e.reviewStatus || "Unreviewed") !== reviewFilter) return false;
      return true;
    });
  }, [allEdges, visibleNodeIds, enabledGroups, relFilter, confFilter, reviewFilter]);

  // Layered deterministic layout: Entities (left/top), Findings (center), Evidence (right)
  const basePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const entities = visibleNodes.filter((n) => n.nodeKind === "Entity");
    const findings = visibleNodes.filter((n) => n.nodeKind === "Finding");
    const evidences = visibleNodes.filter((n) => n.nodeKind === "Evidence");

    const placeColumn = (list: InvestigationGraphNode[], xBase: number, xJitter: number) => {
      const count = list.length || 1;
      const spacing = Math.min(48, 340 / Math.max(1, count));
      const startY = 200 - ((count - 1) * spacing) / 2;
      list.forEach((n, idx) => {
        const x = n.isPrimaryTarget ? xBase - 20 : xBase + (idx % 2 === 0 ? 0 : xJitter);
        const y = Math.max(26, Math.min(374, startY + idx * spacing));
        map.set(n.id, { x, y });
      });
    };

    placeColumn(entities, 115, 45);
    placeColumn(findings, 325, 0);
    placeColumn(evidences, 525, -35);
    return map;
  }, [visibleNodes]);

  const positionedNodes = useMemo(() => {
    const map = new Map<string, InvestigationGraphNode & { x: number; y: number }>();
    for (const n of visibleNodes) {
      const base = basePositions.get(n.id) || { x: 320, y: 200 };
      const off = draggedOffsets[n.id] || { dx: 0, dy: 0 };
      map.set(n.id, { ...n, x: base.x + off.dx, y: base.y + off.dy });
    }
    return map;
  }, [visibleNodes, basePositions, draggedOffsets]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;
  const selectedEdge = selectedEdgeId ? allEdges.find((e) => e.id === selectedEdgeId) || null : null;
  const pathNodeSet = useMemo(() => new Set(activePath?.nodeIds || []), [activePath]);
  const pathEdgeSet = useMemo(() => new Set(activePath?.edgeIds || []), [activePath]);

  const connectedToSelected = useMemo(() => {
    if (!selectedNode) return { entities: [] as InvestigationGraphNode[], findings: [] as InvestigationGraphNode[], evidences: [] as InvestigationGraphNode[] };
    const neighborIds = new Set<string>();
    for (const e of allEdges) {
      if (e.source === selectedNode.id) neighborIds.add(e.target);
      if (e.target === selectedNode.id) neighborIds.add(e.source);
    }
    const neighbors = Array.from(neighborIds).map((id) => nodeById.get(id)).filter(Boolean) as InvestigationGraphNode[];
    return {
      entities: neighbors.filter((n) => n.nodeKind === "Entity"),
      findings: neighbors.filter((n) => n.nodeKind === "Finding"),
      evidences: neighbors.filter((n) => n.nodeKind === "Evidence"),
    };
  }, [selectedNode, allEdges, nodeById]);

  const handleExpandConnected = (nodeId: string) => {
    const next = new Set(expandedFocusIds);
    next.add(nodeId);
    for (const e of allEdges) {
      if (e.source === nodeId) next.add(e.target);
      if (e.target === nodeId) next.add(e.source);
    }
    setCollapsedBranchIds((prev) => prev.filter((id) => id !== nodeId));
    setExpandedFocusIds(Array.from(next));
  };

  const handleToggleCollapseBranch = (nodeId: string) => {
    setCollapsedBranchIds((prev) =>
      prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]
    );
  };

  const handleFitToScreen = () => {
    const pts = Array.from(positionedNodes.values());
    if (pts.length === 0) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const minX = Math.min(...pts.map((p) => p.x)) - 50;
    const maxX = Math.max(...pts.map((p) => p.x)) + 50;
    const minY = Math.min(...pts.map((p) => p.y)) - 35;
    const maxY = Math.max(...pts.map((p) => p.y)) + 35;
    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(100, maxY - minY);
    const nextZoom = Math.max(0.6, Math.min(1.6, Number(Math.min(620 / spanX, 380 / spanY).toFixed(2))));
    setZoom(nextZoom);
    setPan({ x: 320 - ((minX + maxX) / 2) * nextZoom, y: 200 - ((minY + maxY) / 2) * nextZoom });
  };

  const handleReset = () => {
    setSearchQuery("");
    setNodeTypeFilter("All");
    setRelFilter("All");
    setConfFilter("All");
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDraggedOffsets({});
    setCollapsedBranchIds([]);
    setExpandedFocusIds([]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setActivePath(null);
  };

  const handleExplorePath = () => {
    const res = findShortestPath(allEdges, pathStartId, pathEndId, 6);
    setActivePath(res);
    if (res.found) {
      setExpandedFocusIds((prev) => Array.from(new Set([...prev, ...res.nodeIds])));
    }
  };

  if (isLoading && !data) {
    return (
      <div className="py-10 text-center text-slate-400 font-mono text-[11px]">
        Building Investigation Graph from OSINT entities, correlated findings, and evidence links...
      </div>
    );
  }

  if (!data || allNodes.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 text-[11px] space-y-2">
        <div>No investigation graph nodes available yet. Run OSINT Correlation or Generate Findings first.</div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[10px] px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
          >
            Build Investigation Graph
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-xs">
      {/* Search + Graph Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search entities, findings, evidence..."
          className="flex-1 min-w-[170px] rounded bg-black/50 border border-white/15 px-2 py-1 text-[10px] text-white placeholder-slate-500"
        />
        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          <button type="button" onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))} className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer">+</button>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(1))))} className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer">-</button>
          <button type="button" onClick={handleFitToScreen} className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer">Fit</button>
          <button type="button" onClick={handleReset} className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer">Reset</button>
          {onRefresh && (
            <button type="button" onClick={onRefresh} className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer">
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
        <select value={nodeTypeFilter} onChange={(e) => setNodeTypeFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Nodes ({allNodes.length})</option>
          <option value="Entity">Entities ({data.summary?.entityCount ?? 0})</option>
          <option value="Finding">Findings ({data.summary?.findingCount ?? 0})</option>
          <option value="Evidence">Evidence ({data.summary?.evidenceCount ?? 0})</option>
        </select>
        <select value={relFilter} onChange={(e) => setRelFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Relationships ({allEdges.length})</option>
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
        <select value={reviewFilter} onChange={(e) => setReviewFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
          <option value="All">All Review States</option>
          <option value="Reviewed">Reviewed</option>
          <option value="Unreviewed">Unreviewed</option>
          <option value="Disputed">Disputed</option>
        </select>
      </div>

      {/* Relationship Group Filters */}
      <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-mono">
        <span className="text-slate-400">Groups:</span>
        {[
          { key: "entity_entity", label: "Entity → Entity" },
          { key: "entity_finding", label: "Entity → Finding" },
          { key: "finding_evidence", label: "Finding → Evidence" },
          { key: "finding_finding", label: "Finding → Finding" },
        ].map((g) => {
          const active = enabledGroups[g.key] !== false;
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => setEnabledGroups((prev) => ({ ...prev, [g.key]: !active }))}
              className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                active
                  ? "border-[#7efeff]/50 bg-[#7efeff]/15 text-[#7efeff]"
                  : "border-white/15 bg-black/40 text-slate-500 line-through"
              }`}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      {/* Summary Statistics + Integrity Strip */}
      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-[#7efeff]">Entities: {data.summary?.entityCount ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-sky-300">Findings: {data.summary?.findingCount ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-emerald-300">Evidence: {data.summary?.evidenceCount ?? 0}</div>
        <div className="p-1.5 rounded bg-black/40 border border-white/10 text-white">Edges: {visibleEdges.length}</div>
      </div>

      {data.evidenceValidation && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded bg-black/40 border border-white/10 text-[9px] font-mono">
          <span className={data.evidenceValidation.isIntegrityValid ? "text-[#00ff99]" : "text-amber-300"}>
            Evidence Integrity: {data.evidenceValidation.isIntegrityValid ? "Verified" : "Attention Required"}
          </span>
          <span className="text-slate-400">
            Missing: {data.evidenceValidation.missingReferenceCount ?? 0} • Broken: {data.evidenceValidation.brokenReferenceCount ?? 0} • Conflicting: {data.evidenceValidation.conflictingEvidenceCount ?? 0}
          </span>
        </div>
      )}

      {/* Investigation Path Explorer */}
      <div className="p-2 rounded bg-black/40 border border-white/10 space-y-1.5 text-[10px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[#00ff99] font-mono uppercase text-[9px] font-bold">Path Explorer:</span>
          <select value={pathStartId} onChange={(e) => setPathStartId(e.target.value)} className="flex-1 min-w-[110px] rounded bg-black/60 border border-white/15 px-1.5 py-0.5 text-[9px] text-white">
            <option value="">Start node...</option>
            {allNodes.slice(0, 60).map((n) => (
              <option key={`ps-${n.id}`} value={n.id}>[{n.nodeKind}] {n.label.slice(0, 32)}</option>
            ))}
          </select>
          <select value={pathEndId} onChange={(e) => setPathEndId(e.target.value)} className="flex-1 min-w-[110px] rounded bg-black/60 border border-white/15 px-1.5 py-0.5 text-[9px] text-white">
            <option value="">Target node...</option>
            {allNodes.slice(0, 60).map((n) => (
              <option key={`pe-${n.id}`} value={n.id}>[{n.nodeKind}] {n.label.slice(0, 32)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExplorePath}
            className="px-2 py-0.5 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 text-[9px] cursor-pointer"
          >
            Find Path
          </button>
          {activePath && (
            <button
              type="button"
              onClick={() => setActivePath(null)}
              className="px-1.5 py-0.5 rounded border border-white/15 text-slate-400 hover:text-white text-[9px] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
        {activePath && (
          <div className={`text-[9px] font-mono ${activePath.found ? "text-[#00ff99]" : "text-amber-300"}`}>
            {activePath.reason}
            {activePath.found && (
              <div className="text-slate-300 mt-0.5">
                {activePath.nodeIds.map((id) => nodeById.get(id)?.label || id).join(" → ")}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 text-[9px] font-mono text-slate-400 px-1">
        <span>● Entity</span>
        <span>◆ Finding</span>
        <span>■ Evidence</span>
        <span className="text-sky-300">── Direct</span>
        <span className="text-amber-300">╌╌ Inferred</span>
        <span className="text-[#00ff99]">── Highlighted Path</span>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        className="relative rounded-lg border border-white/15 bg-black/60 overflow-hidden cursor-grab active:cursor-grabbing select-none"
        style={{ height: 340 }}
        onMouseDown={(e) => {
          if (!draggingNode) {
            setPanDrag({ active: true, startX: e.clientX - pan.x, startY: e.clientY - pan.y });
          }
        }}
        onMouseMove={(e) => {
          if (draggingNode) {
            const dx = draggingNode.origDx + (e.clientX - draggingNode.startClientX) / zoom;
            const dy = draggingNode.origDy + (e.clientY - draggingNode.startClientY) / zoom;
            setDraggedOffsets((prev) => ({ ...prev, [draggingNode.id]: { dx, dy } }));
          } else if (panDrag.active) {
            setPan({ x: e.clientX - panDrag.startX, y: e.clientY - panDrag.startY });
          }
        }}
        onMouseUp={() => {
          setDraggingNode(null);
          setPanDrag((p) => ({ ...p, active: false }));
        }}
        onMouseLeave={() => {
          setDraggingNode(null);
          setPanDrag((p) => ({ ...p, active: false }));
        }}
      >
        <svg viewBox="0 0 640 400" className="w-full h-full">
          <defs>
            {[
              { id: "arrow-cyan", color: "#38bdf8" },
              { id: "arrow-amber", color: "#f59e0b" },
              { id: "arrow-orange", color: "#f97316" },
              { id: "arrow-emerald", color: "#00ff99" },
              { id: "arrow-red", color: "#ef4444" },
              { id: "arrow-white", color: "#ffffff" },
            ].map((m) => (
              <marker
                key={m.id}
                id={m.id}
                viewBox="0 0 10 10"
                refX="18"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={m.color} />
              </marker>
            ))}
          </defs>
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Edges */}
            {visibleEdges.map((edge) => {
              const s = positionedNodes.get(edge.source);
              const t = positionedNodes.get(edge.target);
              if (!s || !t) return null;
              const isPath = pathEdgeSet.has(edge.id);
              const isSel = selectedEdgeId === edge.id;
              const isHov = hoveredEdgeId === edge.id;
              const isDisputed = edge.reviewStatus === "Disputed";
              const isReviewed = edge.reviewStatus === "Reviewed";
              const isConflicting = edge.validationStatus === "Conflicting";
              const stroke = isPath
                ? "#00ff99"
                : isSel
                  ? "#ffffff"
                  : isDisputed
                    ? "#ef4444"
                    : isConflicting
                      ? "#f97316"
                      : isReviewed
                        ? "#10b981"
                        : edge.directObservation
                          ? "#38bdf8"
                          : "#f59e0b";
              const markerId = isPath
                ? "arrow-emerald"
                : isSel
                  ? "arrow-white"
                  : isDisputed
                    ? "arrow-red"
                    : isConflicting
                      ? "arrow-orange"
                      : isReviewed
                        ? "arrow-emerald"
                        : edge.directObservation
                          ? "arrow-cyan"
                          : "arrow-amber";
              const showLabel = isSel || isHov || visibleEdges.length <= 16;
              const midX = (s.x + t.x) / 2;
              const midY = (s.y + t.y) / 2;
              return (
                <g
                  key={edge.id}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedEdgeId(edge.id); setSelectedNodeId(null); }}
                  onMouseEnter={() => setHoveredEdgeId(edge.id)}
                  onMouseLeave={() => setHoveredEdgeId((cur) => (cur === edge.id ? null : cur))}
                  className="cursor-pointer"
                >
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={stroke}
                    strokeOpacity={isPath || isSel || isHov ? 0.95 : 0.48}
                    strokeWidth={isPath || isSel || isHov ? 2.4 : 1.25}
                    strokeDasharray={edge.directObservation && !isConflicting && !isDisputed ? undefined : "4 3"}
                    markerEnd={edge.isDirected !== false ? `url(#${markerId})` : undefined}
                  />
                  {showLabel && (
                    <text
                      x={midX}
                      y={midY - 3}
                      textAnchor="middle"
                      fill={isSel ? "#ffffff" : "#94a3b8"}
                      fontSize="6.5"
                      fontFamily="monospace"
                      pointerEvents="none"
                    >
                      {edge.type}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {Array.from(positionedNodes.values()).map((node) => {
              const isSel = selectedNodeId === node.id;
              const isPath = pathNodeSet.has(node.id);
              const shortLabel = node.label.length > 18 ? `${node.label.slice(0, 16)}..` : node.label;

              const onNodeMouseDown = (ev: React.MouseEvent) => {
                ev.stopPropagation();
                const curOff = draggedOffsets[node.id] || { dx: 0, dy: 0 };
                setDraggingNode({
                  id: node.id,
                  startClientX: ev.clientX,
                  startClientY: ev.clientY,
                  origDx: curOff.dx,
                  origDy: curOff.dy,
                });
              };

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onMouseDown={onNodeMouseDown}
                  onClick={(ev) => { ev.stopPropagation(); setSelectedNodeId(node.id); setSelectedEdgeId(null); }}
                  className="cursor-pointer"
                >
                  {node.nodeKind === "Entity" && (
                    <circle
                      r={node.isPrimaryTarget ? 12 : 8}
                      fill={node.isPrimaryTarget ? "#00ff99" : "#7efeff"}
                      fillOpacity={0.22}
                      stroke={isSel ? "#ffffff" : isPath ? "#00ff99" : node.isPrimaryTarget ? "#00ff99" : "#7efeff"}
                      strokeWidth={isSel || isPath ? 2.4 : 1.5}
                    />
                  )}
                  {node.nodeKind === "Finding" && (
                    <polygon
                      points="0,-10 10,0 0,10 -10,0"
                      fill="#38bdf8"
                      fillOpacity={0.25}
                      stroke={isSel ? "#ffffff" : isPath ? "#00ff99" : "#38bdf8"}
                      strokeWidth={isSel || isPath ? 2.4 : 1.5}
                    />
                  )}
                  {node.nodeKind === "Evidence" && (
                    <rect
                      x={-8}
                      y={-7}
                      width={16}
                      height={14}
                      rx={3}
                      fill={node.verificationStatus === "Conflicting" ? "#f59e0b" : "#34d399"}
                      fillOpacity={0.22}
                      stroke={
                        isSel
                          ? "#ffffff"
                          : isPath
                            ? "#00ff99"
                            : node.verificationStatus === "Conflicting"
                              ? "#f59e0b"
                              : "#34d399"
                      }
                      strokeWidth={isSel || isPath ? 2.4 : 1.5}
                    />
                  )}
                  <text y={18} textAnchor="middle" fill="#cbd5e1" fontSize="7.5" fontFamily="monospace">
                    {shortLabel}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        {allNodes.length > 45 && (
          <div className="absolute bottom-1.5 right-2 text-[9px] text-slate-400 bg-black/70 px-1.5 py-0.5 rounded">
            Showing {visibleNodes.length} of {allNodes.length} nodes (use filters or Expand Connected)
          </div>
        )}
      </div>

      {/* Selected Node Details Panel */}
      {selectedNode && (
        <div className="p-3 rounded bg-black/50 border border-[#7efeff]/30 space-y-2 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-white text-[11px]">{selectedNode.label}</span>
              <div className="text-slate-400 font-mono text-[9px]">
                {selectedNode.nodeKind} • {selectedNode.type}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => handleExpandConnected(selectedNode.id)}
                className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 text-[9px] cursor-pointer"
              >
                Expand Connected
              </button>
              <button
                type="button"
                onClick={() => handleToggleCollapseBranch(selectedNode.id)}
                className="px-2 py-0.5 rounded border border-white/15 text-slate-300 hover:text-white text-[9px] cursor-pointer"
              >
                {collapsedSet.has(selectedNode.id) ? "Expand Branch" : "Collapse Branch"}
              </button>
            </div>
          </div>

          {/* Entity Details */}
          {selectedNode.nodeKind === "Entity" && (
            <div className="space-y-1.5">
              <div className="text-slate-400">
                <span className="text-slate-300 font-semibold">Entity Value:</span> {selectedNode.value || selectedNode.label}
                {selectedNode.confidence !== null && selectedNode.confidence !== undefined && (
                  <span className="ml-2 text-[#00ff99]">• Confidence: {selectedNode.confidence}%</span>
                )}
              </div>
              <div className="text-slate-400">
                <span className="text-slate-300 font-semibold">Discovery Sources:</span> {(selectedNode.sources || []).join(", ") || "Unknown"}
              </div>
              {Array.isArray(selectedNode.evidences) && selectedNode.evidences.length > 0 && (
                <div className="text-slate-400 font-mono text-[9px] break-all">
                  <span className="text-slate-300 font-semibold">Evidence References:</span> {selectedNode.evidences.slice(0, 4).join(" ; ")}
                </div>
              )}
              {selectedNode.attributes && Object.keys(selectedNode.attributes).length > 0 && (
                <div className="flex flex-wrap gap-1 font-mono text-[9px]">
                  {Object.entries(selectedNode.attributes).slice(0, 6).map(([k, v]) => (
                    <span key={k} className="px-1.5 py-0.5 rounded bg-black/60 border border-white/10 text-slate-300">
                      {k}: {String(v)}
                    </span>
                  ))}
                </div>
              )}
              {connectedToSelected.entities.length > 0 && (
                <div>
                  <span className="text-slate-300 font-semibold">Connected Entities ({connectedToSelected.entities.length}):</span>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {connectedToSelected.entities.slice(0, 8).map((en) => (
                      <button key={en.id} type="button" onClick={() => setSelectedNodeId(en.id)} className="px-1.5 py-0.5 rounded bg-black/60 border border-white/10 text-[#7efeff] text-[9px] font-mono cursor-pointer">
                        {en.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {connectedToSelected.findings.length > 0 && (
                <div>
                  <span className="text-slate-300 font-semibold">Related Findings ({connectedToSelected.findings.length}):</span>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {connectedToSelected.findings.map((fn) => (
                      <button key={fn.id} type="button" onClick={() => setSelectedNodeId(fn.id)} className="px-1.5 py-0.5 rounded bg-black/60 border border-sky-500/30 text-sky-300 text-[9px] font-mono cursor-pointer">
                        {fn.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Finding Details */}
          {selectedNode.nodeKind === "Finding" && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-2 font-mono text-[9px]">
                <span className="text-white">Severity: {selectedNode.severity}</span>
                <span className="text-[#00ff99]">Confidence: {selectedNode.confidence}% ({selectedNode.confidenceLabel})</span>
                <span className="text-cyan-300">Validation: {selectedNode.validationStatus}</span>
                {selectedNode.deduplication?.status && (
                  <span className="text-slate-300">Deduplication: {selectedNode.deduplication.status}</span>
                )}
              </div>
              {selectedNode.explanation?.findingSummary && (
                <div className="text-slate-300">{selectedNode.explanation.findingSummary}</div>
              )}
              <div className="text-slate-400 font-mono text-[9px]">
                Supporting Evidence: {selectedNode.confidenceBreakdown?.supportingEvidenceCount ?? selectedNode.linkedEvidence?.length ?? 0} • Conflicting: {selectedNode.confidenceBreakdown?.conflictingEvidenceCount ?? 0}
              </div>
              {connectedToSelected.evidences.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {connectedToSelected.evidences.map((ev) => (
                    <button key={ev.id} type="button" onClick={() => setSelectedNodeId(ev.id)} className="px-1.5 py-0.5 rounded bg-black/60 border border-emerald-500/30 text-emerald-300 text-[9px] font-mono cursor-pointer">
                      [{ev.sourceModule}] {ev.label.slice(0, 36)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Evidence Details */}
          {selectedNode.nodeKind === "Evidence" && (
            <div className="space-y-1 font-mono text-[9px]">
              <div className="text-slate-300">Evidence ID: {selectedNode.evidenceId} • Source: {selectedNode.sourceModule}</div>
              <div className="text-slate-400">Original Reference: {selectedNode.originalReference}</div>
              <div className="text-slate-200">{selectedNode.description}</div>
              <div className="text-slate-400">
                Status: {selectedNode.verificationStatus} • Confidence: {selectedNode.confidence}% ({selectedNode.confidenceLabel}) • Collected: {selectedNode.collectedAt ? new Date(selectedNode.collectedAt).toLocaleString() : "N/A"}
              </div>
              {connectedToSelected.findings.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {connectedToSelected.findings.map((fn) => (
                    <button key={fn.id} type="button" onClick={() => setSelectedNodeId(fn.id)} className="px-1.5 py-0.5 rounded bg-black/60 border border-sky-500/30 text-sky-300 cursor-pointer">
                      Finding: {fn.label}
                    </button>
                  ))}
                </div>
              )}
              {onNavigateSource && selectedNode.sourceModule && (
                <button
                  type="button"
                  onClick={() => onNavigateSource(selectedNode.sourceModule!)}
                  className="text-[#00ff99] hover:underline cursor-pointer pt-0.5 mr-3"
                >
                  View Original Evidence →
                </button>
              )}
            </div>
          )}

          {/* Direct Workspace Tab Navigation */}
          {onNavigateTab && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-white/10 text-[9px] font-mono">
              <span className="text-slate-400">Navigate:</span>
              <button type="button" onClick={() => onNavigateTab("correlated-findings")} className="px-2 py-0.5 rounded border border-sky-500/35 text-sky-300 hover:bg-sky-500/10 cursor-pointer">
                Findings
              </button>
              <button type="button" onClick={() => onNavigateTab("evidence")} className="px-2 py-0.5 rounded border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer">
                Evidence
              </button>
              <button type="button" onClick={() => onNavigateTab("relationships")} className="px-2 py-0.5 rounded border border-[#7efeff]/35 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer">
                Relationships
              </button>
              {selectedNode.nodeKind === "Entity" && (
                <button type="button" onClick={() => onNavigateTab("attack-surface")} className="px-2 py-0.5 rounded border border-[#00ff99]/35 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer">
                  Attack Surface
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Selected Relationship Details Panel */}
      {selectedEdge && (
        <div className="p-3 rounded bg-black/50 border border-[#00ff99]/30 space-y-1.5 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-white">
              {nodeById.get(selectedEdge.source)?.label || selectedEdge.source} [{selectedEdge.type}] {nodeById.get(selectedEdge.target)?.label || selectedEdge.target}
            </span>
            <div className="flex items-center gap-1.5 font-mono text-[9px]">
              <span
                className={`px-1.5 py-0.5 rounded border ${
                  selectedEdge.reviewStatus === "Reviewed"
                    ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-300"
                    : selectedEdge.reviewStatus === "Disputed"
                      ? "border-red-500/40 bg-red-950/40 text-red-300"
                      : "border-slate-500/40 bg-black/50 text-slate-300"
                }`}
              >
                {selectedEdge.reviewStatus || "Unreviewed"}
              </span>
              <span className="text-[#00ff99]">
                {selectedEdge.confidence}% ({selectedEdge.confidenceLabel}) • {selectedEdge.observationKind}
              </span>
            </div>
          </div>
          {selectedEdge.explanation && <div className="text-slate-300">{selectedEdge.explanation}</div>}
          <div className="text-slate-400 font-mono text-[9px]">
            Group: {selectedEdge.relationshipGroup} • Direction: {selectedEdge.isDirected !== false ? "Directed" : "Undirected"} • Source: {selectedEdge.sourceModule || "Correlation"} • Validation: {selectedEdge.validationStatus || "Valid"}
          </div>
          {selectedEdge.supportingEvidence && selectedEdge.supportingEvidence.length > 0 && (
            <div className="text-slate-300 font-mono text-[9px] break-all">
              Supporting Evidence: {selectedEdge.supportingEvidence.slice(0, 3).join(" ; ")}
            </div>
          )}
          {selectedEdge.conflictingEvidence && selectedEdge.conflictingEvidence.length > 0 && (
            <div className="text-red-300 font-mono text-[9px] break-all">
              Conflicting Evidence: {selectedEdge.conflictingEvidence.map((c) => c.description || c.evidenceId).filter(Boolean).slice(0, 3).join(" ; ")}
            </div>
          )}
          {selectedEdge.limitations && (
            <div className="text-amber-300/80 text-[9px]">Limitation: {selectedEdge.limitations}</div>
          )}
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab("relationships")}
              className="text-[9px] font-mono text-[#7efeff] hover:underline cursor-pointer pt-0.5"
            >
              Manage Review in Relationships Tab →
            </button>
          )}
        </div>
      )}
    </div>
  );
};
