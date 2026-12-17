import React, { useMemo, useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw, GitBranch } from "lucide-react";
import type {
    ClusterEntity,
    ClusterRelationship,
    EntityCluster,
    ExcludedHubRelationship,
} from "../../types/entityClustering";

interface Props {
    cluster: EntityCluster;
    onNavigateTab?: (tab: string) => void;
}

type AnyRel = (ClusterRelationship | ExcludedHubRelationship) & { isExcludedHub?: boolean };

export const EntityClusterGraph: React.FC<Props> = ({ cluster, onNavigateTab }) => {
    const [zoom, setZoom] = useState<number>(1);
    const [showExcludedHub, setShowExcludedHub] = useState<boolean>(true);
    const [selectedNode, setSelectedNode] = useState<ClusterEntity | null>(null);
    const [selectedEdge, setSelectedEdge] = useState<AnyRel | null>(null);

    const { nodes, edges } = useMemo(() => {
        const entityMap = new Map<string, ClusterEntity>();
        for (const ent of cluster.entities || []) entityMap.set(ent.id, ent);
        for (const ent of cluster.weaklyConnectedEntities || []) {
            if (!entityMap.has(ent.id)) entityMap.set(ent.id, ent);
        }

        const baseEdges: AnyRel[] = [
            ...(cluster.relationships || []).map((r) => ({ ...r, isExcludedHub: false })),
            ...(showExcludedHub
                ? (cluster.excludedHubRelationships || []).map((r) => ({ ...r, isExcludedHub: true }))
                : []),
        ];

        const nodeList = Array.from(entityMap.values());
        const cx = 240;
        const cy = 145;
        const radius = Math.min(105, Math.max(65, nodeList.length * 14));

        const positioned = nodeList.map((n, idx) => {
            const angle = (2 * Math.PI * idx) / Math.max(1, nodeList.length) - Math.PI / 2;
            return {
                entity: n,
                x: nodeList.length === 1 ? cx : cx + radius * Math.cos(angle),
                y: nodeList.length === 1 ? cy : cy + radius * Math.sin(angle),
            };
        });

        return { nodes: positioned, edges: baseEdges };
    }, [cluster, showExcludedHub]);

    const posById = useMemo(() => new Map(nodes.map((n) => [n.entity.id, n])), [nodes]);

    const edgeStroke = (e: AnyRel) => {
        if (e.isExcludedHub) return { stroke: "#64748b", dash: "4 3" };
        if (e.classification === "SEMANTIC_SUGGESTION") return { stroke: "#c084fc", dash: "2 3" };
        if (e.classification === "DETERMINISTIC_INFERENCE") return { stroke: "#fbbf24", dash: "5 3" };
        return { stroke: e.hasContradiction ? "#fb7185" : "#34d399", dash: undefined };
    };

    return (
        <div className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#7efeff]">
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Cluster Relationship Graph</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <label className="flex items-center gap-1 text-slate-300 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={showExcludedHub}
                            onChange={(e) => setShowExcludedHub(e.target.checked)}
                            className="accent-cyan-400"
                        />
                        Show Hub Edges ({cluster.excludedHubRelationships?.length || 0})
                    </label>
                    <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
                        className="p-1 rounded border border-white/10 bg-white/5 text-slate-300 hover:text-white cursor-pointer"
                        title="Zoom In"
                    >
                        <ZoomIn className="w-3 h-3" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                        className="p-1 rounded border border-white/10 bg-white/5 text-slate-300 hover:text-white cursor-pointer"
                        title="Zoom Out"
                    >
                        <ZoomOut className="w-3 h-3" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setZoom(1)}
                        className="p-1 rounded border border-white/10 bg-white/5 text-slate-300 hover:text-white cursor-pointer"
                        title="Reset Zoom"
                    >
                        <RotateCcw className="w-3 h-3" />
                    </button>
                </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap gap-2 text-[9px] text-slate-300">
                <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-emerald-400 inline-block" /> Observed</span>
                <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 border-t border-dashed border-amber-400 inline-block" /> Inferred</span>
                <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 border-t border-dotted border-purple-400 inline-block" /> Semantic Hint</span>
                <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 border-t border-dashed border-slate-500 inline-block" /> Excluded Hub</span>
            </div>

            {/* SVG Canvas */}
            <div className="w-full overflow-x-auto rounded-lg border border-white/5 bg-[#060912]">
                <svg viewBox="0 0 480 290" className="w-full h-56 select-none">
                    <defs>
                        <marker id="cluster-arrow" markerWidth="7" markerHeight="7" refX="15" refY="3.5" orient="auto">
                            <polygon points="0 0, 7 3.5, 0 7" fill="#94a3b8" />
                        </marker>
                    </defs>
                    <g transform={`translate(${240 * (1 - zoom)}, ${145 * (1 - zoom)}) scale(${zoom})`}>
                        {edges.map((edge) => {
                            const s = posById.get(edge.sourceId);
                            const t = posById.get(edge.targetId);
                            if (!s || !t) return null;
                            const style = edgeStroke(edge);
                            const isSel = selectedEdge?.id === edge.id;
                            return (
                                <g
                                    key={edge.id}
                                    onClick={() => {
                                        setSelectedEdge(edge);
                                        setSelectedNode(null);
                                    }}
                                    className="cursor-pointer"
                                >
                                    <line
                                        x1={s.x}
                                        y1={s.y}
                                        x2={t.x}
                                        y2={t.y}
                                        stroke={isSel ? "#7efeff" : style.stroke}
                                        strokeWidth={isSel ? 2.5 : 1.5}
                                        strokeDasharray={style.dash}
                                        markerEnd={edge.directed ? "url(#cluster-arrow)" : undefined}
                                    />
                                    <text
                                        x={(s.x + t.x) / 2}
                                        y={(s.y + t.y) / 2 - 4}
                                        textAnchor="middle"
                                        fill="#94a3b8"
                                        fontSize="8"
                                    >
                                        {edge.type}
                                    </text>
                                </g>
                            );
                        })}

                        {nodes.map(({ entity, x, y }) => {
                            const isSel = selectedNode?.id === entity.id;
                            const fill = entity.type === "Finding"
                                ? "#1e1b4b"
                                : entity.isPrimaryTarget
                                    ? "#064e3b"
                                    : "#0f172a";
                            const stroke = isSel
                                ? "#00ff99"
                                : entity.type === "Finding"
                                    ? "#818cf8"
                                    : "#38bdf8";
                            return (
                                <g
                                    key={entity.id}
                                    transform={`translate(${x}, ${y})`}
                                    onClick={() => {
                                        setSelectedNode(entity);
                                        setSelectedEdge(null);
                                    }}
                                    className="cursor-pointer"
                                >
                                    <circle r={isSel ? 15 : 13} fill={fill} stroke={stroke} strokeWidth={isSel ? 2.5 : 1.5} />
                                    <text y="3" textAnchor="middle" fill="#e2e8f0" fontSize="7" fontWeight="bold">
                                        {entity.type.slice(0, 4).toUpperCase()}
                                    </text>
                                    <text y="23" textAnchor="middle" fill="#cbd5e1" fontSize="8">
                                        {String(entity.label || entity.value).slice(0, 20)}
                                    </text>
                                </g>
                            );
                        })}
                    </g>
                </svg>
            </div>

            {/* Selected Entity Inspector */}
            {selectedNode && (
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-2.5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{selectedNode.label}</span>
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px]">{selectedNode.type}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                        ID: <span className="font-mono text-slate-300">{selectedNode.id}</span> • Value: {selectedNode.value}
                    </div>
                    <div className="text-[10px] text-slate-300">
                        Sources: {selectedNode.sources.join(", ") || "Unknown"}
                        {selectedNode.firstObservedAt ? ` • First observed: ${new Date(selectedNode.firstObservedAt).toLocaleString()}` : ""}
                    </div>
                    {selectedNode.evidences.length > 0 && (
                        <div className="text-[10px] text-slate-400">
                            Evidence: {selectedNode.evidences.slice(0, 3).join(" | ")}
                        </div>
                    )}
                    {onNavigateTab && (
                        <div className="flex flex-wrap gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => onNavigateTab("investigation-graph")}
                                className="text-[10px] text-[#7efeff] hover:underline cursor-pointer"
                            >
                                Open in Investigation Graph
                            </button>
                            {selectedNode.type === "Finding" && (
                                <button
                                    type="button"
                                    onClick={() => onNavigateTab("correlated-findings")}
                                    className="text-[10px] text-[#00ff99] hover:underline cursor-pointer"
                                >
                                    View in Correlated Findings
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Selected Relationship Inspector */}
            {selectedEdge && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">
                            {selectedEdge.sourceLabel} → {selectedEdge.targetLabel}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200 text-[9px]">
                            {selectedEdge.classification}
                        </span>
                    </div>
                    <div className="text-[10px] text-slate-300">
                        Type: <span className="font-mono">{selectedEdge.type}</span> • Confidence: {selectedEdge.confidence}% • Tools: {selectedEdge.originatingTools?.join(", ") || selectedEdge.originatingTool}
                    </div>
                    <div className="text-[10px] text-slate-400">{selectedEdge.explanation}</div>
                    {"exclusionReason" in selectedEdge && selectedEdge.exclusionReason && (
                        <div className="text-[10px] text-amber-300">{selectedEdge.exclusionReason}</div>
                    )}
                    {selectedEdge.evidenceReferences.length > 0 && (
                        <div className="text-[10px] text-slate-400">
                            Evidence Refs: {selectedEdge.evidenceReferences.slice(0, 3).join(", ")}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
