import React from "react";
import { useNavigate } from "react-router-dom";
import { GlassCard } from "../ui/GlassCard";
import { Badge } from "../ui/Badge";
import {
  FolderSearch,
  ShieldAlert,
  AlertTriangle,
  Globe,
  Activity,
  ExternalLink,
  Database,
} from "lucide-react";

export interface DashboardOverviewData {
  scope: "global" | "investigation";
  investigationId: string | null;
  investigationStats: {
    totalInvestigations: number;
    activeInvestigations: number;
    completedInvestigations: number;
    withFindings: number;
    withRiskAssessments: number;
    withDiscoveredAssets: number;
  };
  findingStats: {
    totalFindings: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    informational: number;
    validated: number;
    unresolved: number;
  };
  riskStats: {
    assessedInvestigations: number;
    unassessedInvestigations: number;
    riskDistribution: Record<string, number>;
    averageRiskScore: number | null;
    averageRiskLabel: string;
    highestRiskInvestigations: Array<{
      investigationId: string;
      target: string;
      overallRiskScore: number | null;
      overallRiskCategory: string;
      assessedAt: string | null;
    }>;
    highRiskAssets: Array<{
      assetKey: string;
      type: string;
      value: string;
      riskCategory: string;
      maxRiskScore: number | null;
      investigationId: string;
      target: string;
    }>;
  };
  assetStats: {
    uniqueDomains: number;
    uniqueSubdomains: number;
    uniqueIps: number;
    otherEntityTypes: Record<string, number>;
    totalUniqueAssets: number;
  };
  dataCompleteness: {
    withoutCorrelation: number;
    withoutFindings: number;
    withoutRiskAssessment: number;
    withoutAttackSurface: number;
  };
  investigations: Array<{
    _id: string;
    target: string;
    domain: string;
    status: string;
    progress: number;
    updatedAt: string;
    findingCount: number;
    overallRiskScore: number | null;
    overallRiskCategory: string;
    assetCount: number;
  }>;
}

interface DashboardOverviewSectionProps {
  data: DashboardOverviewData | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigateSection: (section: "findings" | "risk" | "attack-surface", filter?: Record<string, string>) => void;
  onSelectInvestigation: (investigationId: string) => void;
}

const riskBadgeVariant = (cat: string): "danger" | "warning" | "cyan" | "emerald" | "purple" => {
  const c = String(cat || "").toLowerCase();
  if (c === "critical") return "danger";
  if (c === "high" || c === "medium") return "warning";
  if (c === "low" || c === "informational") return "emerald";
  return "purple";
};

export const DashboardOverviewSection: React.FC<DashboardOverviewSectionProps> = ({
  data,
  isLoading,
  error,
  onRetry,
  onNavigateSection,
  onSelectInvestigation,
}) => {
  const navigate = useNavigate();

  if (isLoading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-28 rounded-xl bg-black/40 border border-white/10 animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <GlassCard className="border-red-500/40 bg-red-950/20 text-center py-8 space-y-3">
        <div className="text-red-300 font-mono text-sm">{error}</div>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-1.5 rounded-lg border border-red-400/40 text-red-200 text-xs font-mono hover:bg-red-500/10 cursor-pointer"
        >
          Retry
        </button>
      </GlassCard>
    );
  }

  if (!data) return null;

  const { investigationStats, findingStats, riskStats, assetStats, dataCompleteness, investigations } = data;
  const sevTotal = findingStats.critical + findingStats.high + findingStats.medium + findingStats.low;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard className="space-y-1">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>INVESTIGATIONS</span>
            <FolderSearch size={16} className="text-[#00ff99]" />
          </div>
          <div className="text-3xl font-black font-mono text-white">{investigationStats.totalInvestigations}</div>
          <div className="text-[11px] font-mono text-slate-400">
            Active: <span className="text-[#7efeff]">{investigationStats.activeInvestigations}</span> • Completed:{" "}
            <span className="text-[#00ff99]">{investigationStats.completedInvestigations}</span>
          </div>
        </GlassCard>

        <GlassCard onClick={() => onNavigateSection("findings")} className="space-y-1">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>TOTAL FINDINGS</span>
            <ShieldAlert size={16} className="text-amber-300" />
          </div>
          <div className="text-3xl font-black font-mono text-white">{findingStats.totalFindings}</div>
          <div className="flex flex-wrap gap-2 text-[11px] font-mono">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigateSection("findings", { severity: "Critical" });
              }}
              className="text-red-400 hover:underline cursor-pointer"
            >
              Critical: {findingStats.critical}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigateSection("findings", { severity: "High" });
              }}
              className="text-orange-300 hover:underline cursor-pointer"
            >
              High: {findingStats.high}
            </button>
          </div>
        </GlassCard>

        <GlassCard onClick={() => onNavigateSection("attack-surface")} glow="cyan" className="space-y-1">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>UNIQUE ASSETS</span>
            <Globe size={16} className="text-[#7efeff]" />
          </div>
          <div className="text-3xl font-black font-mono text-[#7efeff]">{assetStats.totalUniqueAssets}</div>
          <div className="text-[11px] font-mono text-slate-400">
            Domains: {assetStats.uniqueDomains} • Subdomains: {assetStats.uniqueSubdomains} • IPs: {assetStats.uniqueIps}
          </div>
        </GlassCard>

        <GlassCard onClick={() => onNavigateSection("risk")} className="space-y-1">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>ASSESSED RISK</span>
            <Activity size={16} className="text-[#00ff99]" />
          </div>
          <div className="text-3xl font-black font-mono text-white">
            {riskStats.averageRiskScore !== null ? `${riskStats.averageRiskScore}/100` : "N/A"}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {riskStats.assessedInvestigations} assessed • {riskStats.unassessedInvestigations} unassessed
          </div>
        </GlassCard>
      </div>

      {/* Distribution & Risk Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard className="space-y-3" glow="none">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-mono font-bold uppercase text-[#00ff99]">Finding Severity Distribution</h3>
            <span className="text-[11px] font-mono text-slate-400">
              Validated: {findingStats.validated} • Unresolved: {findingStats.unresolved}
            </span>
          </div>
          {sevTotal === 0 ? (
            <div className="text-xs font-mono text-slate-500 py-4">No correlated findings recorded yet.</div>
          ) : (
            <div className="space-y-2">
              {[
                { label: "Critical", count: findingStats.critical, bar: "bg-red-500" },
                { label: "High", count: findingStats.high, bar: "bg-orange-400" },
                { label: "Medium", count: findingStats.medium, bar: "bg-amber-400" },
                { label: "Low", count: findingStats.low, bar: "bg-sky-400" },
              ].map((row) => {
                const pct = sevTotal > 0 ? Math.round((row.count / sevTotal) * 100) : 0;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-300">{row.label}</span>
                      <span className="text-slate-400">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/60 border border-white/10 overflow-hidden">
                      <div className={`h-full ${row.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>

        <GlassCard className="space-y-3" glow="none">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-mono font-bold uppercase text-[#7efeff]">Risk &amp; Completeness Overview</h3>
            <Badge variant="cyan" size="sm">
              {data.scope === "global" ? "Aggregate Scope" : "Investigation Scope"}
            </Badge>
          </div>
          <div className="text-xs text-slate-300 font-mono">{riskStats.averageRiskLabel}</div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(riskStats.riskDistribution).map(([cat, count]) => (
              <Badge key={cat} variant={riskBadgeVariant(cat)} size="sm">
                {cat}: {count}
              </Badge>
            ))}
          </div>
          <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-400">
            <div className="flex items-center gap-1.5">
              <Database size={12} className="text-amber-300" />
              Missing Correlation: <span className="text-white">{dataCompleteness.withoutCorrelation}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <AlertTriangle size={12} className="text-amber-300" />
              Missing Findings: <span className="text-white">{dataCompleteness.withoutFindings}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Activity size={12} className="text-amber-300" />
              Missing Risk: <span className="text-white">{dataCompleteness.withoutRiskAssessment}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Globe size={12} className="text-amber-300" />
              Missing Surface: <span className="text-white">{dataCompleteness.withoutAttackSurface}</span>
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Investigations Summary Table */}
      <GlassCard className="space-y-3" glow="none">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-mono font-bold uppercase text-white">Investigations Summary</h3>
          <span className="text-[11px] font-mono text-slate-400">{investigations.length} persisted investigation(s)</span>
        </div>
        {investigations.length === 0 ? (
          <div className="text-xs font-mono text-slate-400 py-6 text-center">
            No investigations found. Run a reconnaissance scan in Recon Engine to begin.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Findings</th>
                  <th className="py-2 pr-3">Assets</th>
                  <th className="py-2 pr-3">Risk</th>
                  <th className="py-2 pr-3">Updated</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {investigations.map((inv) => (
                  <tr key={inv._id} className="hover:bg-white/5">
                    <td className="py-2.5 pr-3 font-bold text-[#00ff99]">{inv.target}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{inv.status}</td>
                    <td className="py-2.5 pr-3 text-white">{inv.findingCount}</td>
                    <td className="py-2.5 pr-3 text-[#7efeff]">{inv.assetCount}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={riskBadgeVariant(inv.overallRiskCategory)} size="sm">
                        {inv.overallRiskCategory}
                        {inv.overallRiskScore !== null ? ` (${inv.overallRiskScore})` : ""}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">
                      {inv.updatedAt ? new Date(inv.updatedAt).toLocaleDateString() : "—"}
                    </td>
                    <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectInvestigation(inv._id)}
                        className="px-2 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 text-[10px] cursor-pointer"
                      >
                        Scope
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/investigations/${inv._id}`)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 text-[10px] cursor-pointer"
                      >
                        Workspace <ExternalLink size={10} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* High-Risk Assets Quick List */}
      {riskStats.highRiskAssets.length > 0 && (
        <GlassCard className="space-y-3" glow="none">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-mono font-bold uppercase text-red-300">High-Risk Assets</h3>
            <button
              type="button"
              onClick={() => onNavigateSection("attack-surface", { riskLevel: "High" })}
              className="text-xs font-mono text-[#7efeff] hover:underline cursor-pointer"
            >
              Open in Attack Surface →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {riskStats.highRiskAssets.slice(0, 6).map((a) => (
              <div key={a.assetKey} className="p-2.5 rounded-lg bg-black/50 border border-white/10 flex items-center justify-between gap-2 text-xs font-mono">
                <div className="min-w-0">
                  <div className="text-white font-semibold truncate">{a.value}</div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {a.type} • {a.target}
                  </div>
                </div>
                <Badge variant={riskBadgeVariant(a.riskCategory)} size="sm">
                  {a.riskCategory}
                  {a.maxRiskScore !== null ? ` ${a.maxRiskScore}` : ""}
                </Badge>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
};
