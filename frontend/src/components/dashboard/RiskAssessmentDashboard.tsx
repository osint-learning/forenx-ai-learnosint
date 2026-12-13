import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GlassCard } from "../ui/GlassCard";
import { Badge } from "../ui/Badge";
import { OsintService } from "../../services/api";
import { ExternalLink, Info, X, AlertTriangle } from "lucide-react";

interface RiskAssessmentDashboardProps {
  investigationId: string | null;
}

const riskBadge = (cat: string): "danger" | "warning" | "cyan" | "emerald" | "purple" => {
  const c = String(cat || "").toLowerCase();
  if (c === "critical") return "danger";
  if (c === "high" || c === "medium") return "warning";
  if (c === "low" || c === "informational") return "emerald";
  return "purple";
};

export const RiskAssessmentDashboard: React.FC<RiskAssessmentDashboardProps> = ({ investigationId }) => {
  const navigate = useNavigate();
  const [riskLevel, setRiskLevel] = useState("All");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ severity: string; exposureLabel: string } | null>(null);
  const [selectedAssessment, setSelectedAssessment] = useState<any | null>(null);

  useEffect(() => {
    setPage(1);
    setSelectedCell(null);
  }, [investigationId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const res = await OsintService.getDashboardRisk({
          investigationId,
          riskLevel,
          page,
          limit: 15,
        });
        if (active) setData(res);
      } catch (err: any) {
        if (active) setError(err?.response?.data?.message || err?.message || "Failed to load risk analytics.");
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [investigationId, riskLevel, page]);

  const cells: Array<{ severity: string; exposureLabel: string; count: number; maxRiskScore: number | null }> = useMemo(
    () => data?.riskMatrix?.cells || [],
    [data]
  );

  const matrixRows = useMemo(() => {
    const order = ["Critical", "High", "Medium", "Low", "Informational"];
    const present = new Set(cells.map((c) => c.severity));
    return order.filter((s) => present.has(s));
  }, [cells]);

  const matrixCols = useMemo(() => {
    return Array.from(new Set(cells.map((c) => c.exposureLabel)));
  }, [cells]);

  const assessments: any[] = data?.assessments || [];
  const filteredByCell = selectedCell
    ? assessments.filter(
        (a) => a.severity === selectedCell.severity && a.exposureLabel === selectedCell.exposureLabel
      )
    : assessments;

  if (isLoading && !data) {
    return <div className="py-10 text-center text-xs font-mono text-slate-400">Loading risk intelligence...</div>;
  }

  if (error) {
    return (
      <GlassCard className="border-red-500/40 bg-red-950/20 text-center py-8 text-xs font-mono text-red-300">
        {error}
      </GlassCard>
    );
  }

  if (!data) return null;

  const overview = data.overallOverview || {};
  const pagination = data.pagination || { page: 1, totalPages: 1, total: 0 };

  return (
    <div className="space-y-6">
      {/* Risk Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard glow="none" className="space-y-1">
          <div className="text-xs font-mono text-slate-400">AGGREGATE RISK SCORE</div>
          <div className="text-3xl font-black font-mono text-white">
            {overview.averageRiskScore !== null && overview.averageRiskScore !== undefined
              ? `${overview.averageRiskScore}/100`
              : "N/A"}
          </div>
          <div className="text-[11px] font-mono text-slate-400">Mean across assessed investigations only</div>
        </GlassCard>

        <GlassCard glow="none" className="space-y-1">
          <div className="text-xs font-mono text-slate-400">ASSESSED INVESTIGATIONS</div>
          <div className="text-3xl font-black font-mono text-[#00ff99]">{overview.assessedInvestigations ?? 0}</div>
          <div className="text-[11px] font-mono text-slate-400">
            Unassessed: <span className="text-amber-300">{overview.unassessedInvestigations ?? 0}</span> (not zero-risk)
          </div>
        </GlassCard>

        <GlassCard glow="none" className="space-y-1">
          <div className="text-xs font-mono text-slate-400">RISK ASSESSMENTS</div>
          <div className="text-3xl font-black font-mono text-[#7efeff]">{overview.totalRiskAssessments ?? 0}</div>
          <div className="text-[11px] font-mono text-slate-400">Persisted item evaluations</div>
        </GlassCard>

        <GlassCard glow="none" className="space-y-2">
          <div className="text-xs font-mono text-slate-400">RISK CLASSIFICATION</div>
          <div className="flex flex-wrap gap-1">
            {Object.entries(data.riskDistribution || {}).map(([cat, count]) => (
              <Badge key={cat} variant={riskBadge(cat)} size="sm">
                {cat}: {String(count)}
              </Badge>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Interactive Risk Matrix (Severity x Exposure Label) */}
      <GlassCard glow="none" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-mono font-bold uppercase text-[#00ff99]">
              Risk Matrix (Severity × Exposure Label)
            </h3>
            <p className="text-[11px] font-mono text-slate-400">
              Click any populated cell to filter assessments below.
            </p>
          </div>
          {selectedCell && (
            <button
              type="button"
              onClick={() => setSelectedCell(null)}
              className="px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] text-[11px] font-mono cursor-pointer"
            >
              Clear Cell Filter ({selectedCell.severity} × {selectedCell.exposureLabel})
            </button>
          )}
        </div>

        {cells.length === 0 ? (
          <div className="py-6 text-center text-xs font-mono text-slate-400">
            No risk assessments persisted yet. Run Custom Risk Scoring Engine inside an investigation workspace.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px]">
                  <th className="py-2 pr-3 text-left">Severity \ Exposure</th>
                  {matrixCols.map((col) => (
                    <th key={col} className="py-2 px-3 text-center">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {matrixRows.map((sev) => (
                  <tr key={sev}>
                    <td className="py-2 pr-3 font-bold text-white">{sev}</td>
                    {matrixCols.map((col) => {
                      const match = cells.find((c) => c.severity === sev && c.exposureLabel === col);
                      const isSel = selectedCell?.severity === sev && selectedCell?.exposureLabel === col;
                      return (
                        <td key={col} className="py-1.5 px-2 text-center">
                          {match ? (
                            <button
                              type="button"
                              onClick={() => setSelectedCell(isSel ? null : { severity: sev, exposureLabel: col })}
                              className={`w-full py-1.5 px-2 rounded border text-[11px] cursor-pointer transition-all ${
                                isSel
                                  ? "border-[#00ff99] bg-[#00ff99]/20 text-[#00ff99]"
                                  : (match.maxRiskScore ?? 0) >= 70
                                    ? "border-red-500/40 bg-red-950/35 text-red-200 hover:border-red-400"
                                    : "border-[#7efeff]/30 bg-black/50 text-[#7efeff] hover:border-[#7efeff]"
                              }`}
                            >
                              {match.count} item{match.count > 1 ? "s" : ""}
                              {match.maxRiskScore !== null ? ` (max ${match.maxRiskScore})` : ""}
                            </button>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Assessment Breakdown & Filter */}
      <GlassCard glow="none" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-mono font-bold uppercase text-white">Risk Assessments</h3>
          <select
            value={riskLevel}
            onChange={(e) => {
              setRiskLevel(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded-lg bg-black/60 border border-white/15 text-xs font-mono text-white"
          >
            <option value="All">All Risk Levels</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
            <option value="Informational">Informational</option>
            <option value="Insufficient Evidence">Insufficient Evidence</option>
          </select>
        </div>

        {filteredByCell.length === 0 ? (
          <div className="py-6 text-center text-xs font-mono text-slate-400">No risk assessments match the active filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                  <th className="py-2 pr-3">Assessment</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Risk Level</th>
                  <th className="py-2 pr-3">Severity</th>
                  <th className="py-2 pr-3">Exposure</th>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredByCell.map((a) => (
                  <tr
                    key={`${a.investigationId}-${a.assessmentId}`}
                    onClick={() => setSelectedAssessment(a)}
                    className="hover:bg-white/5 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 text-white font-semibold">{a.title}</td>
                    <td className="py-2.5 pr-3 text-[#7efeff]">{a.riskScore !== null ? `${a.riskScore}/100` : "N/A"}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={riskBadge(a.riskCategory)} size="sm">{a.riskCategory}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">{a.severity}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{a.exposureLabel}</td>
                    <td className="py-2.5 pr-3 text-[#00ff99]">{a.investigationTarget}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAssessment(a);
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

      {/* Historical Trends & Limitations Notice */}
      <GlassCard glow="none" className="border-amber-500/30 bg-amber-950/15 space-y-2">
        <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-300 uppercase">
          <Info size={14} /> Risk Scoring Limitations &amp; Snapshot Notice
        </div>
        <ul className="list-disc list-inside text-xs font-mono text-slate-300 space-y-1">
          {(data.limitations || []).map((lim: string, idx: number) => (
            <li key={idx}>{lim}</li>
          ))}
        </ul>
      </GlassCard>

      {/* Assessment Detail Drawer */}
      {selectedAssessment && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-lg bg-[#050b0b] border-l border-[#00ff99]/30 p-6 overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge variant={riskBadge(selectedAssessment.riskCategory)} size="sm">
                  {selectedAssessment.riskCategory}
                </Badge>
                <h3 className="text-lg font-mono font-bold text-white mt-2">{selectedAssessment.title}</h3>
                <div className="text-xs font-mono text-slate-400">
                  Target: {selectedAssessment.investigationTarget} • Assessed:{" "}
                  {selectedAssessment.assessedAt ? new Date(selectedAssessment.assessedAt).toLocaleString() : "Current snapshot"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssessment(null)}
                className="p-1.5 rounded-lg border border-white/15 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded bg-black/50 border border-white/10">
                <div className="text-slate-400 text-[10px]">RISK SCORE</div>
                <div className="text-[#7efeff] font-bold">
                  {selectedAssessment.riskScore !== null ? `${selectedAssessment.riskScore}/100` : "Insufficient Evidence"}
                </div>
              </div>
              <div className="p-2.5 rounded bg-black/50 border border-white/10">
                <div className="text-slate-400 text-[10px]">EXPOSURE</div>
                <div className="text-white font-bold">{selectedAssessment.exposureLabel}</div>
              </div>
            </div>

            {selectedAssessment.calculationBreakdown && (
              <div className="p-3 rounded-lg bg-black/50 border border-white/10 space-y-1 text-xs font-mono">
                <div className="text-[#00ff99] font-bold uppercase text-[11px]">Calculation Breakdown</div>
                <pre className="text-[11px] text-slate-300 whitespace-pre-wrap">
                  {JSON.stringify(selectedAssessment.calculationBreakdown, null, 2)}
                </pre>
              </div>
            )}

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                <AlertTriangle size={12} className="text-amber-300" /> Original engine score preserved
              </span>
              <button
                type="button"
                onClick={() => navigate(`/investigations/${selectedAssessment.investigationId}`)}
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
