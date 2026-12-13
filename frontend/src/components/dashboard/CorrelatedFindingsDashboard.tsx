import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GlassCard } from "../ui/GlassCard";
import { Badge } from "../ui/Badge";
import { OsintService } from "../../services/api";
import { Search, ExternalLink, X, ShieldCheck, AlertCircle } from "lucide-react";

interface FindingItem {
  findingId: string;
  investigationId: string;
  investigationTarget: string;
  title: string;
  description: string;
  category: string;
  severity: string;
  confidence: number;
  confidenceLabel: string;
  validationStatus: string;
  evidenceCount: number;
  evidenceReferences: string[];
  supportingEntities: string[];
  affectedAssets: string[];
  linkedRiskScore: number | null;
  linkedRiskCategory: string | null;
  generatedAt: string;
}

interface CorrelatedFindingsDashboardProps {
  investigationId: string | null;
  initialSeverity?: string;
}

const sevVariant = (sev: string): "danger" | "warning" | "cyan" | "emerald" => {
  const s = String(sev || "").toLowerCase();
  if (s === "critical") return "danger";
  if (s === "high" || s === "medium") return "warning";
  if (s === "low") return "cyan";
  return "emerald";
};

export const CorrelatedFindingsDashboard: React.FC<CorrelatedFindingsDashboardProps> = ({
  investigationId,
  initialSeverity = "All",
}) => {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [severity, setSeverity] = useState(initialSeverity || "All");
  const [category, setCategory] = useState("All");
  const [validationStatus, setValidationStatus] = useState("All");
  const [confidenceRange, setConfidenceRange] = useState<"All" | "High" | "Medium" | "Low">("All");
  const [page, setPage] = useState(1);
  const [limit] = useState(15);

  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<FindingItem | null>(null);

  useEffect(() => {
    setPage(1);
  }, [investigationId]);

  useEffect(() => {
    setSeverity(initialSeverity || "All");
    setPage(1);
  }, [initialSeverity]);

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
        const confBounds =
          confidenceRange === "High"
            ? { confidenceMin: 70 }
            : confidenceRange === "Medium"
              ? { confidenceMin: 40, confidenceMax: 69 }
              : confidenceRange === "Low"
                ? { confidenceMax: 39 }
                : {};
        const res = await OsintService.getDashboardFindings({
          investigationId,
          severity,
          category,
          validationStatus,
          ...confBounds,
          search: debouncedSearch,
          page,
          limit,
        });
        if (active) setData(res);
      } catch (err: any) {
        if (active) setError(err?.response?.data?.message || err?.message || "Failed to load correlated findings.");
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [investigationId, severity, category, validationStatus, confidenceRange, debouncedSearch, page, limit]);

  const findings: FindingItem[] = data?.findings || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const sevDist: Record<string, number> = data?.severityDistribution || {};
  const confDist: Record<string, number> = data?.confidenceDistribution || {};
  const valDist: Record<string, number> = data?.validationDistribution || {};
  const evCov = data?.evidenceCoverage || { totalWithEvidence: 0, totalWithoutEvidence: 0, coveragePercent: 0 };
  const categories = Object.keys(data?.categoryDistribution || {});

  return (
    <div className="space-y-5">
      {/* Analytics Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <GlassCard className="space-y-2" glow="none">
          <div className="text-xs font-mono uppercase text-[#00ff99] font-bold">Severity Breakdown</div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(sevDist).map(([k, v]) => (
              <Badge key={k} variant={sevVariant(k)} size="sm">
                {k}: {v}
              </Badge>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="space-y-2" glow="none">
          <div className="text-xs font-mono uppercase text-[#7efeff] font-bold">Confidence &amp; Validation</div>
          <div className="text-xs font-mono text-slate-300">
            High (≥70%): {confDist.High ?? 0} • Med: {confDist.Medium ?? 0} • Low: {confDist.Low ?? 0}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(valDist).map(([k, v]) => (
              <Badge key={k} variant="cyan" size="sm">
                {k}: {v}
              </Badge>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="space-y-2" glow="none">
          <div className="text-xs font-mono uppercase text-amber-300 font-bold">Evidence Coverage</div>
          <div className="text-2xl font-black font-mono text-white">{evCov.coveragePercent}%</div>
          <div className="text-[11px] font-mono text-slate-400">
            With evidence: {evCov.totalWithEvidence} • Without: {evCov.totalWithoutEvidence}
          </div>
        </GlassCard>
      </div>

      {/* Filters */}
      <GlassCard className="space-y-3" glow="none">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs font-mono">
          <div className="relative lg:col-span-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search finding title, category, target..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-black/50 border border-white/15 text-white placeholder-slate-500 focus:outline-none focus:border-[#00ff99]/60"
            />
          </div>

          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
            <option value="Informational">Informational</option>
          </select>

          <select
            value={confidenceRange}
            onChange={(e) => {
              setConfidenceRange(e.target.value as any);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Confidence</option>
            <option value="High">High (70–100%)</option>
            <option value="Medium">Medium (40–69%)</option>
            <option value="Low">Low (&lt;40%)</option>
          </select>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-lg bg-black/60 border border-white/15 text-white"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <div className="flex items-center gap-2">
            <span>Validation:</span>
            {["All", "validated", "unvalidated"].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setValidationStatus(v);
                  setPage(1);
                }}
                className={`px-2 py-0.5 rounded border cursor-pointer ${
                  validationStatus === v
                    ? "border-[#00ff99]/60 bg-[#00ff99]/15 text-[#00ff99]"
                    : "border-white/15 text-slate-400 hover:text-white"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          <span>Showing {findings.length} of {pagination.total} finding(s)</span>
        </div>
      </GlassCard>

      {/* Findings Table */}
      <GlassCard glow="none" className="space-y-3">
        {isLoading ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">Loading correlated findings...</div>
        ) : error ? (
          <div className="py-6 text-center text-xs font-mono text-red-300 flex items-center justify-center gap-2">
            <AlertCircle size={14} /> {error}
          </div>
        ) : findings.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">No findings match the current filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                  <th className="py-2 pr-3">Finding</th>
                  <th className="py-2 pr-3">Severity</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Confidence</th>
                  <th className="py-2 pr-3">Validation</th>
                  <th className="py-2 pr-3">Evidence</th>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {findings.map((f) => (
                  <tr
                    key={`${f.investigationId}-${f.findingId}`}
                    onClick={() => setSelectedFinding(f)}
                    className="hover:bg-white/5 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 text-white font-semibold">{f.title}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={sevVariant(f.severity)} size="sm">{f.severity}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">{f.category}</td>
                    <td className="py-2.5 pr-3 text-[#7efeff]">{f.confidence}%</td>
                    <td className="py-2.5 pr-3 text-slate-300">{f.validationStatus}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{f.evidenceCount}</td>
                    <td className="py-2.5 pr-3 text-[#00ff99]">{f.investigationTarget}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedFinding(f);
                        }}
                        className="px-2 py-0.5 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 text-[10px] cursor-pointer"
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

        {/* Pagination */}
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

      {/* Correlation Analytics */}
      {(data?.correlationAnalytics?.repeatedPatterns?.length > 0 ||
        data?.correlationAnalytics?.sharedInfrastructure?.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <GlassCard className="space-y-2" glow="none">
            <h4 className="text-xs font-mono uppercase text-[#00ff99] font-bold">Repeated Finding Patterns</h4>
            <div className="space-y-1.5 text-xs font-mono">
              {(data.correlationAnalytics.repeatedPatterns || []).map((p: any, idx: number) => (
                <div key={idx} className="flex justify-between p-2 rounded bg-black/45 border border-white/10">
                  <span className="text-white">{p.title}</span>
                  <span className="text-[#7efeff]">{p.investigationCount} inv(s) • {p.occurrences}x</span>
                </div>
              ))}
            </div>
          </GlassCard>
          <GlassCard className="space-y-2" glow="none">
            <h4 className="text-xs font-mono uppercase text-[#7efeff] font-bold">Shared Infrastructure Findings</h4>
            <div className="space-y-1.5 text-xs font-mono">
              {(data.correlationAnalytics.sharedInfrastructure || []).map((s: any, idx: number) => (
                <div key={idx} className="flex justify-between p-2 rounded bg-black/45 border border-white/10">
                  <span className="text-white">{s.asset}</span>
                  <span className="text-amber-300">{s.findingCount} finding(s)</span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      )}

      {/* Finding Detail Drawer */}
      {selectedFinding && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-lg bg-[#050b0b] border-l border-[#00ff99]/30 p-6 overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge variant={sevVariant(selectedFinding.severity)} size="sm">{selectedFinding.severity}</Badge>
                <h3 className="text-lg font-mono font-bold text-white mt-2">{selectedFinding.title}</h3>
                <div className="text-xs font-mono text-slate-400">
                  {selectedFinding.category} • Target: {selectedFinding.investigationTarget}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFinding(null)}
                className="p-1.5 rounded-lg border border-white/15 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              {selectedFinding.description || "No detailed description recorded."}
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded bg-black/50 border border-white/10">
                <div className="text-slate-400 text-[10px]">CONFIDENCE</div>
                <div className="text-[#7efeff] font-bold">{selectedFinding.confidence}% ({selectedFinding.confidenceLabel})</div>
              </div>
              <div className="p-2.5 rounded bg-black/50 border border-white/10">
                <div className="text-slate-400 text-[10px]">VALIDATION</div>
                <div className="text-[#00ff99] font-bold flex items-center gap-1">
                  <ShieldCheck size={12} /> {selectedFinding.validationStatus}
                </div>
              </div>
            </div>

            {selectedFinding.evidenceReferences.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase text-slate-400">Linked Evidence References</div>
                <ul className="list-disc list-inside text-xs text-slate-300 space-y-1">
                  {selectedFinding.evidenceReferences.map((ev, i) => (
                    <li key={i}>{ev}</li>
                  ))}
                </ul>
              </div>
            )}

            {selectedFinding.affectedAssets.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase text-slate-400">Affected Assets</div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedFinding.affectedAssets.map((a, i) => (
                    <Badge key={i} variant="cyan" size="sm">{a}</Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-slate-500">
                Machine-generated scores are preserved read-only.
              </span>
              <button
                type="button"
                onClick={() => navigate(`/investigations/${selectedFinding.investigationId}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00ff99]/15 border border-[#00ff99]/40 text-[#00ff99] text-xs font-mono hover:bg-[#00ff99]/25 cursor-pointer"
              >
                Open Investigation <ExternalLink size={12} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
