import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { OsintService } from "../services/api";
import { GlassCard } from "../components/ui/GlassCard";
import { Badge } from "../components/ui/Badge";
import {
  DashboardOverviewSection,
  type DashboardOverviewData,
} from "../components/dashboard/DashboardOverviewSection";
import { CorrelatedFindingsDashboard } from "../components/dashboard/CorrelatedFindingsDashboard";
import { RiskAssessmentDashboard } from "../components/dashboard/RiskAssessmentDashboard";
import { AttackSurfaceDashboard } from "../components/dashboard/AttackSurfaceDashboard";
import {
  LayoutGrid,
  ShieldAlert,
  Activity,
  Globe,
  RefreshCw,
  ExternalLink,
} from "lucide-react";

type DashboardTab = "overview" | "findings" | "risk" | "attack-surface";

export const UnifiedIntelligenceDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialInv = searchParams.get("investigationId") || null;
  const [selectedInvestigationId, setSelectedInvestigationId] = useState<string | null>(initialInv);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");

  const [findingsSeverityFilter, setFindingsSeverityFilter] = useState("All");
  const [attackRiskFilter, setAttackRiskFilter] = useState("All");

  const [overviewData, setOverviewData] = useState<DashboardOverviewData | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const loadOverview = useCallback(async (invId: string | null) => {
    try {
      setIsLoadingOverview(true);
      setOverviewError(null);
      const data = await OsintService.getDashboardOverview(invId);
      setOverviewData(data);
    } catch (err: any) {
      setOverviewError(
        err?.response?.data?.message || err?.message || "Failed to load unified intelligence overview."
      );
    } finally {
      setIsLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    const paramInv = searchParams.get("investigationId") || null;
    setSelectedInvestigationId((prev) => (prev === paramInv ? prev : paramInv));
  }, [searchParams]);

  useEffect(() => {
    loadOverview(selectedInvestigationId);
  }, [selectedInvestigationId, loadOverview]);

  const handleScopeChange = (nextInvId: string | null) => {
    setSelectedInvestigationId(nextInvId);
    if (nextInvId) {
      setSearchParams({ investigationId: nextInvId });
    } else {
      setSearchParams({});
    }
  };

  const handleNavigateSection = (
    section: "findings" | "risk" | "attack-surface",
    filter?: Record<string, string>
  ) => {
    if (section === "findings") {
      setFindingsSeverityFilter(filter?.severity || "All");
    } else if (section === "attack-surface") {
      setAttackRiskFilter(filter?.riskLevel || "All");
    }
    setActiveTab(section);
  };

  const investigationsList = overviewData?.investigations || [];

  return (
    <div className="space-y-6">
      {/* Header & Scope Controls */}
      <GlassCard glow="none" className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="emerald" size="sm">Phase 6 Intelligence</Badge>
              <Badge variant="cyan" size="sm">
                {selectedInvestigationId ? "Investigation Scope" : "Global Scope"}
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black font-mono text-white uppercase mt-2">
              Unified <span className="text-[#00ff99]">Intelligence Dashboard</span>
            </h1>
            <p className="text-xs font-mono text-slate-400 mt-1">
              Centralized analytics across correlated findings, risk assessments, and attack surface assets.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <select
              aria-label="Investigation Scope"
              value={selectedInvestigationId || ""}
              onChange={(e) => handleScopeChange(e.target.value || null)}
              className="px-3 py-2 rounded-lg bg-black/60 border border-[#00ff99]/35 text-white min-w-[220px]"
            >
              <option value="">All User Investigations (Global)</option>
              {investigationsList.map((inv) => (
                <option key={inv._id} value={inv._id}>
                  {inv.target} ({inv.findingCount} findings)
                </option>
              ))}
            </select>

            {selectedInvestigationId && (
              <>
                <button
                  type="button"
                  onClick={() => handleScopeChange(null)}
                  className="px-3 py-2 rounded-lg border border-white/15 text-slate-300 hover:text-white cursor-pointer"
                >
                  Global View
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/investigations/${selectedInvestigationId}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
                >
                  Workspace <ExternalLink size={12} />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => loadOverview(selectedInvestigationId)}
              disabled={isLoadingOverview}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={12} className={isLoadingOverview ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10 text-xs font-mono">
          {[
            { id: "overview", label: "Overview", icon: LayoutGrid },
            { id: "findings", label: "Correlated Findings", icon: ShieldAlert },
            { id: "risk", label: "Risk Assessment", icon: Activity },
            { id: "attack-surface", label: "Attack Surface", icon: Globe },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as DashboardTab)}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border transition-all cursor-pointer font-bold ${
                  isActive
                    ? "bg-[#00ff99]/20 border-[#00ff99]/60 text-[#00ff99]"
                    : "bg-black/40 border-white/10 text-slate-400 hover:text-white"
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Active Section */}
      {activeTab === "overview" && (
        <DashboardOverviewSection
          data={overviewData}
          isLoading={isLoadingOverview}
          error={overviewError}
          onRetry={() => loadOverview(selectedInvestigationId)}
          onNavigateSection={handleNavigateSection}
          onSelectInvestigation={(id) => handleScopeChange(id)}
        />
      )}

      {activeTab === "findings" && (
        <CorrelatedFindingsDashboard
          investigationId={selectedInvestigationId}
          initialSeverity={findingsSeverityFilter}
        />
      )}

      {activeTab === "risk" && (
        <RiskAssessmentDashboard investigationId={selectedInvestigationId} />
      )}

      {activeTab === "attack-surface" && (
        <AttackSurfaceDashboard
          investigationId={selectedInvestigationId}
          initialRiskLevel={attackRiskFilter}
        />
      )}
    </div>
  );
};
