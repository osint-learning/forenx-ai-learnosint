import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GlassCard } from "../ui/GlassCard";
import { Badge } from "../ui/Badge";
import { OsintService } from "../../services/api";
import { AttackSurfaceGraph } from "../investigation/AttackSurfaceGraph";
import { Search, ExternalLink, X, Globe } from "lucide-react";

interface AttackSurfaceDashboardProps {
  investigationId: string | null;
  initialRiskLevel?: string;
}

const riskBadge = (cat: string): "danger" | "warning" | "cyan" | "emerald" | "purple" => {
  const c = String(cat || "").toLowerCase();
  if (c === "critical") return "danger";
  if (c === "high" || c === "medium") return "warning";
  if (c === "low" || c === "informational") return "emerald";
  return "purple";
};

export const AttackSurfaceDashboard: React.FC<AttackSurfaceDashboardProps> = ({
  investigationId,
  initialRiskLevel = "All",
}) => {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [entityType, setEntityType] = useState("All");
  const [riskLevel, setRiskLevel] = useState(initialRiskLevel || "All");
  const [exposureStatus, setExposureStatus] = useState("All");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<any | null>(null);

  useEffect(() => {
    setPage(1);
  }, [investigationId]);

  useEffect(() => {
    setRiskLevel(initialRiskLevel || "All");
    setPage(1);
  }, [initialRiskLevel]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const res = await OsintService.getDashboardAttackSurface({
          investigationId,
          entityType,
          riskLevel,
          exposureStatus,
          search: debouncedSearch,
          page,
          limit: 20,
        });
        if (active) setData(res);
      } catch (err: any) {
        if (active) setError(err?.response?.data?.message || err?.message || "Failed to load attack surface.");
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [investigationId, entityType, riskLevel, exposureStatus, debouncedSearch, page]);

  const summary = data?.summary || {};
  const assets: any[] = data?.assets || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const entityTypes = Object.keys(summary.entityTypeDistribution || {});
  const exposures = Object.keys(summary.exposureDistribution || {});

  return (
    <div className="space-y-6">
      {/* Asset Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <GlassCard glow="none" className="space-y-1">
          <div className="text-xs font-mono text-slate-400">UNIQUE ASSETS</div>
          <div className="text-3xl font-black font-mono text-[#7efeff]">{summary.totalUniqueAssets ?? 0}</div>
          <div className="text-[11px] font-mono text-slate-400">
            Total Relationships: {summary.totalRelationships ?? 0}
          </div>
        </GlassCard>

        <GlassCard glow="none" className="space-y-2">
          <div className="text-xs font-mono text-slate-400">ENTITY TYPES</div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(summary.entityTypeDistribution || {}).map(([t, c]) => (
              <Badge key={t} variant="cyan" size="sm">
                {t}: {String(c)}
              </Badge>
            ))}
          </div>
        </GlassCard>

        <GlassCard glow="none" className="space-y-2">
          <div className="text-xs font-mono text-slate-400">RISK &amp; EXPOSURE</div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(summary.riskDistribution || {}).map(([r, c]) => (
              <Badge key={r} variant={riskBadge(r)} size="sm">
                {r}: {String(c)}
              </Badge>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Investigation-Specific Phase 4 Attack Surface Map Reuse */}
      {investigationId && (
        <GlassCard glow="none" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-mono font-bold uppercase text-[#00ff99] flex items-center gap-2">
              <Globe size={15} /> Investigation Attack Surface Map (Phase 4 Engine)
            </h3>
            <button
              type="button"
              onClick={() => navigate(`/investigations/${investigationId}`)}
              className="inline-flex items-center gap-1 text-xs font-mono text-[#7efeff] hover:underline cursor-pointer"
            >
              Open Full Workspace <ExternalLink size={12} />
            </button>
          </div>
          {data?.selectedAttackSurfaceMap ? (
            <AttackSurfaceGraph data={data.selectedAttackSurfaceMap} />
          ) : (
            <div className="py-6 text-center text-xs font-mono text-slate-400">
              No persisted Attack Surface Map for this investigation yet. Open the workspace and generate findings/surface first.
            </div>
          )}
        </GlassCard>
      )}

      {/* Filters */}
      <GlassCard glow="none" className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search asset, domain, IP..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-black/50 border border-white/15 text-white placeholder-slate-500"
            />
          </div>

          <select
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Entity Types</option>
            {entityTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <select
            value={riskLevel}
            onChange={(e) => {
              setRiskLevel(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Risk Levels</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
            <option value="Unassessed">Unassessed</option>
          </select>

          <select
            value={exposureStatus}
            onChange={(e) => {
              setExposureStatus(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Exposures</option>
            {exposures.map((ex) => (
              <option key={ex} value={ex}>{ex}</option>
            ))}
          </select>
        </div>
      </GlassCard>

      {/* Global Asset Inventory Table */}
      <GlassCard glow="none" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-mono font-bold uppercase text-white">Deduplicated Asset Inventory</h3>
          <span className="text-[11px] font-mono text-slate-400">
            Showing {assets.length} of {pagination.total} unique asset(s)
          </span>
        </div>

        {isLoading ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">Loading attack surface inventory...</div>
        ) : error ? (
          <div className="py-6 text-center text-xs font-mono text-red-300">{error}</div>
        ) : assets.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">No discovered assets match the active filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                  <th className="py-2 pr-3">Asset</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Risk</th>
                  <th className="py-2 pr-3">Exposure</th>
                  <th className="py-2 pr-3">Findings</th>
                  <th className="py-2 pr-3">Investigations</th>
                  <th className="py-2 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {assets.map((a) => (
                  <tr
                    key={a.assetId}
                    onClick={() => setSelectedAsset(a)}
                    className="hover:bg-white/5 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 text-[#00ff99] font-semibold">{a.value}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{a.type}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={riskBadge(a.riskCategory)} size="sm">
                        {a.riskCategory}
                        {a.maxRiskScore !== null ? ` (${a.maxRiskScore})` : ""}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-[#7efeff]">{a.exposureStatus}</td>
                    <td className="py-2.5 pr-3 text-white">{a.findingCount}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{a.investigationCount}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAsset(a);
                        }}
                        className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] text-[10px] cursor-pointer"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs font-mono">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-white/15 text-slate-300 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span className="text-slate-400">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border border-white/15 text-slate-300 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </GlassCard>

      {/* Asset Detail Drawer */}
      {selectedAsset && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-lg bg-[#050b0b] border-l border-[#00ff99]/30 p-6 overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge variant="cyan" size="sm">{selectedAsset.type}</Badge>
                <h3 className="text-lg font-mono font-bold text-white mt-2">{selectedAsset.value}</h3>
                <div className="text-xs font-mono text-slate-400">
                  Exposure: {selectedAsset.exposureStatus} • Relationships: {selectedAsset.relationshipCount}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAsset(null)}
                className="p-1.5 rounded-lg border border-white/15 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {Array.isArray(selectedAsset.sources) && selectedAsset.sources.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase text-slate-400">Discovery Sources</div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedAsset.sources.map((s: string, i: number) => (
                    <Badge key={i} variant="emerald" size="sm">{s}</Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase text-slate-400">
                Appears in {selectedAsset.investigations?.length || 0} Investigation(s)
              </div>
              <div className="space-y-2">
                {(selectedAsset.investigations || []).map((inv: any) => (
                  <div key={inv.investigationId} className="p-2.5 rounded bg-black/50 border border-white/10 flex items-center justify-between gap-2 text-xs font-mono">
                    <div>
                      <div className="text-white font-semibold">{inv.target}</div>
                      <div className="text-[10px] text-slate-400">
                        Risk: {inv.riskCategory} • Findings: {inv.findingCount}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/investigations/${inv.investigationId}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] text-[10px] cursor-pointer"
                    >
                      Open <ExternalLink size={10} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
