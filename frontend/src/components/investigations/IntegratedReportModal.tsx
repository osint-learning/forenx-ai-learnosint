import React, { useEffect, useState } from "react";
import { OsintService } from "../../services/api";
import { GlassCard } from "../ui/GlassCard";
import { Badge } from "../ui/Badge";
import {
  X,
  Download,
  FileJson,
  Loader2,
  AlertCircle,
  ShieldAlert,
  Globe,
  Clock,
  CheckCircle2,
} from "lucide-react";

interface IntegratedReportModalProps {
  investigationId: string;
  initialMode?: "beginner" | "analyst";
  onClose: () => void;
  onNavigateTab?: (tab: string) => void;
}

const availVariant = (status: string): "emerald" | "warning" | "purple" | "cyan" => {
  const s = String(status || "").toLowerCase();
  if (s === "available") return "emerald";
  if (s === "empty") return "cyan";
  if (s === "unassessed") return "warning";
  return "purple";
};

export const IntegratedReportModal: React.FC<IntegratedReportModalProps> = ({
  investigationId,
  initialMode = "beginner",
  onClose,
  onNavigateTab,
}) => {
  const [mode, setMode] = useState<"beginner" | "analyst">(initialMode);
  const [report, setReport] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingJson, setDownloadingJson] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setIsLoading(true);
        setError(null);
        setReport(null);
        const data = await OsintService.getIntegratedReport(investigationId, mode);
        if (active) setReport(data);
      } catch (err: any) {
        if (active) {
          setError(err?.response?.data?.message || err?.message || "Failed to load integrated report.");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [investigationId, mode]);

  const handleDownload = async (format: "pdf" | "json") => {
    if (format === "pdf" && downloadingPdf) return;
    if (format === "json" && downloadingJson) return;
    try {
      setDownloadStatus(null);
      if (format === "pdf") setDownloadingPdf(true);
      else setDownloadingJson(true);
      const { filename } = await OsintService.downloadIntegratedReportExport(investigationId, format, mode);
      setDownloadStatus(`Downloaded ${filename}`);
    } catch (err: any) {
      setDownloadStatus(err?.response?.data?.message || err?.message || `Failed to export ${format.toUpperCase()}.`);
    } finally {
      if (format === "pdf") setDownloadingPdf(false);
      else setDownloadingJson(false);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const sectionsNav = [
    { id: "rep-overview", label: "Overview" },
    { id: "rep-exec", label: "Executive" },
    { id: "rep-recon", label: "Recon" },
    { id: "rep-entities", label: "Entities" },
    { id: "rep-rels", label: "Relationships" },
    { id: "rep-findings", label: "Findings" },
    { id: "rep-evidence", label: "Evidence" },
    { id: "rep-risk", label: "Risk" },
    { id: "rep-surface", label: "Surface" },
    { id: "rep-graph", label: "Graph" },
    { id: "rep-timeline", label: "Timeline" },
    { id: "rep-path", label: "Path" },
    { id: "rep-limits", label: "Completeness" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#00ff99]/35 bg-[#040c0c] shadow-[0_0_50px_rgba(0,255,153,0.18)]">
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-20 bg-[#040c0c]/95 backdrop-blur-md border-b border-white/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="emerald" size="sm">Integrated Report</Badge>
                <Badge variant="cyan" size="sm">{mode === "analyst" ? "Analyst Mode" : "Beginner Mode"}</Badge>
              </div>
              <h2 className="text-lg sm:text-xl font-mono font-black text-white mt-1">
                {report?.overview?.title || "Investigation Intelligence Report"}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <div className="flex rounded-lg bg-black/60 border border-white/15 p-0.5">
                <button
                  type="button"
                  onClick={() => setMode("beginner")}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    mode === "beginner" ? "bg-[#00ff99]/20 text-[#00ff99] font-bold" : "text-slate-400 hover:text-white"
                  }`}
                >
                  Beginner Mode
                </button>
                <button
                  type="button"
                  onClick={() => setMode("analyst")}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    mode === "analyst" ? "bg-[#7efeff]/20 text-[#7efeff] font-bold" : "text-slate-400 hover:text-white"
                  }`}
                >
                  Analyst Mode
                </button>
              </div>

              <button
                type="button"
                disabled={downloadingPdf || isLoading}
                onClick={() => handleDownload("pdf")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00ff99]/15 border border-[#00ff99]/50 text-[#00ff99] hover:bg-[#00ff99]/25 disabled:opacity-50 cursor-pointer font-bold"
              >
                {downloadingPdf ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                Download PDF
              </button>

              <button
                type="button"
                disabled={downloadingJson || isLoading}
                onClick={() => handleDownload("json")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7efeff]/15 border border-[#7efeff]/50 text-[#7efeff] hover:bg-[#7efeff]/25 disabled:opacity-50 cursor-pointer font-bold"
              >
                {downloadingJson ? <Loader2 size={13} className="animate-spin" /> : <FileJson size={13} />}
                Download JSON
              </button>

              <button
                type="button"
                aria-label="Close Integrated Report"
                onClick={onClose}
                className="p-1.5 rounded-lg border border-white/15 text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {downloadStatus && (
            <div className="text-[11px] font-mono text-[#00ff99] flex items-center gap-1.5">
              <CheckCircle2 size={12} /> {downloadStatus}
            </div>
          )}

          {/* Section Quick Navigation */}
          <div className="flex flex-wrap gap-1 text-[10px] font-mono">
            {sectionsNav.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollToSection(s.id)}
                className="px-2 py-0.5 rounded border border-white/10 bg-black/40 text-slate-300 hover:border-[#00ff99]/50 hover:text-[#00ff99] cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-5 text-xs font-mono">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 size={24} className="animate-spin text-[#00ff99]" />
              <span>Assembling integrated {mode} report from persisted intelligence...</span>
            </div>
          ) : error ? (
            <GlassCard className="border-red-500/40 bg-red-950/20 text-center py-8 space-y-2" glow="none">
              <AlertCircle size={20} className="mx-auto text-red-400" />
              <div className="text-red-300">{error}</div>
            </GlassCard>
          ) : report ? (
            <>
              {/* 1. Investigation Overview */}
              <GlassCard glow="none" className="space-y-2" >
                <div id="rep-overview" className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#00ff99] uppercase">1. Investigation Overview</h3>
                  <Badge variant="emerald" size="sm">Available</Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-300">
                  <div>Target: <span className="text-white font-bold">{report.overview.target || "N/A"}</span></div>
                  <div>Status: <span className="text-[#7efeff]">{report.overview.status || "In Progress"}</span></div>
                  <div>Progress: <span className="text-[#00ff99]">{report.overview.progress ?? 0}%</span></div>
                  <div>ID: <span className="text-slate-400">{report.overview.investigationId}</span></div>
                  <div>Objectives: <span className="text-white">{report.overview.objectivesCompleted}/{report.overview.objectivesTotal}</span></div>
                  <div>Hash: <span className="text-slate-400">{report.deterministicHash}</span></div>
                </div>
              </GlassCard>

              {/* 2. Executive Summary */}
              <GlassCard glow="none" className="space-y-2">
                <div id="rep-exec" className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white uppercase">2. Executive Summary</h3>
                  <Badge variant="cyan" size="sm">{report.mode} mode</Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded bg-black/50 border border-white/10">
                    <div className="text-[10px] text-slate-400">FINDINGS</div>
                    <div className="text-lg font-bold text-white">{report.securityFindings.totalCount}</div>
                  </div>
                  <div className="p-2.5 rounded bg-black/50 border border-white/10">
                    <div className="text-[10px] text-slate-400">EVIDENCE</div>
                    <div className="text-lg font-bold text-[#00ff99]">{report.evidenceAndValidation.totalCount}</div>
                  </div>
                  <div className="p-2.5 rounded bg-black/50 border border-white/10">
                    <div className="text-[10px] text-slate-400">RISK SCORE</div>
                    <div className="text-lg font-bold text-amber-300">
                      {report.riskAssessment.status === "assessed"
                        ? `${report.riskAssessment.overallRiskScore}/100`
                        : "Unassessed"}
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-black/50 border border-white/10">
                    <div className="text-[10px] text-slate-400">ASSETS</div>
                    <div className="text-lg font-bold text-[#7efeff]">{report.attackSurface.totalAssets}</div>
                  </div>
                </div>
              </GlassCard>

              {/* 3. Reconnaissance Intelligence */}
              <GlassCard glow="none" className="space-y-2">
                <div id="rep-recon" className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#00ff99] uppercase">3. Reconnaissance Intelligence</h3>
                  <Badge variant={availVariant(report.reconnaissanceIntelligence.availability)} size="sm">
                    {report.reconnaissanceIntelligence.availability}
                  </Badge>
                </div>
                <div className="text-slate-300 space-y-1">
                  <div>IPs: {report.reconnaissanceIntelligence.ipAddresses.join(", ") || "None persisted"}</div>
                  <div>Subdomains: {report.reconnaissanceIntelligence.subdomains.slice(0, 10).join(", ") || "None persisted"}</div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {Object.entries(report.reconnaissanceIntelligence.moduleAvailability || {}).map(([k, v]) => (
                      <Badge key={k} variant={availVariant(String(v))} size="sm">{k}: {String(v)}</Badge>
                    ))}
                  </div>
                </div>
              </GlassCard>

              {/* 4. Discovered Entities & 5. Correlated Relationships */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-entities" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#7efeff] uppercase">4. Discovered Entities ({report.discoveredEntities.totalCount})</h3>
                    <Badge variant={availVariant(report.discoveredEntities.availability)} size="sm">
                      {report.discoveredEntities.availability}
                    </Badge>
                  </div>
                  {report.discoveredEntities.entities.length === 0 ? (
                    <div className="text-slate-400">No discovered entities persisted.</div>
                  ) : (
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-white/10 text-slate-400">
                            <th className="py-1 pr-2">Type</th>
                            <th className="py-1 pr-2">Value</th>
                            <th className="py-1">Sources</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {report.discoveredEntities.entities.slice(0, 30).map((e: any) => (
                            <tr key={e.id}>
                              <td className="py-1 pr-2 text-[#7efeff]">{e.type}</td>
                              <td className="py-1 pr-2 text-white">{e.value}</td>
                              <td className="py-1 text-slate-400">{(e.sources || []).join(", ") || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </GlassCard>

                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-rels" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#7efeff] uppercase">5. Correlated Relationships ({report.correlatedRelationships.totalCount})</h3>
                    <Badge variant={availVariant(report.correlatedRelationships.availability)} size="sm">
                      {report.correlatedRelationships.availability}
                    </Badge>
                  </div>
                  {report.correlatedRelationships.relationships.length === 0 ? (
                    <div className="text-slate-400">No correlated relationships persisted.</div>
                  ) : (
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-white/10 text-slate-400">
                            <th className="py-1 pr-2">Link</th>
                            <th className="py-1 pr-2">Conf.</th>
                            <th className="py-1">Review</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {report.correlatedRelationships.relationships.slice(0, 30).map((r: any) => (
                            <tr key={r.id}>
                              <td className="py-1 pr-2 text-white">{r.sourceEntity} [{r.relationshipType}] {r.targetEntity}</td>
                              <td className="py-1 pr-2 text-[#00ff99]">{r.confidence ?? "N/A"}%</td>
                              <td className="py-1 text-slate-300">{r.reviewStatus}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </GlassCard>
              </div>

              {/* 6. Security Findings */}
              <GlassCard glow="none" className="space-y-2">
                <div id="rep-findings" className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-sm font-bold text-amber-300 uppercase flex items-center gap-1.5">
                    <ShieldAlert size={14} /> 6. Security Findings ({report.securityFindings.totalCount})
                  </h3>
                  <div className="flex items-center gap-2">
                    {onNavigateTab && (
                      <button type="button" onClick={() => { onNavigateTab("correlated-findings"); onClose(); }} className="text-[10px] text-[#7efeff] hover:underline cursor-pointer">
                        Open Findings Tab →
                      </button>
                    )}
                    <Badge variant={availVariant(report.securityFindings.availability)} size="sm">
                      {report.securityFindings.availability}
                    </Badge>
                  </div>
                </div>
                {report.securityFindings.findings.length === 0 ? (
                  <div className="text-slate-400">No correlated findings persisted yet.</div>
                ) : (
                  <div className="space-y-2">
                    {report.securityFindings.findings.map((f: any) => (
                      <div key={f.findingId} className="p-3 rounded-lg bg-black/50 border border-white/10 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-white">{f.title}</span>
                          <div className="flex gap-1.5">
                            <Badge variant="warning" size="sm">{f.severity}</Badge>
                            <Badge variant="cyan" size="sm">{f.confidence ?? "N/A"}%</Badge>
                            <Badge variant="emerald" size="sm">{f.validationStatus}</Badge>
                          </div>
                        </div>
                        {f.description && <div className="text-slate-300 text-[11px]">{f.description}</div>}
                        {mode === "beginner" && f.plainLanguageSignificance && (
                          <div className="text-[#00ff99] text-[11px]">Why it matters: {f.plainLanguageSignificance}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>

              {/* 7. Evidence & 8. Risk */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-evidence" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#00ff99] uppercase">7. Evidence &amp; Validation ({report.evidenceAndValidation.totalCount})</h3>
                    <Badge variant={availVariant(report.evidenceAndValidation.availability)} size="sm">
                      {report.evidenceAndValidation.availability}
                    </Badge>
                  </div>
                  {report.evidenceAndValidation.evidence.length === 0 ? (
                    <div className="text-slate-400">No evidence records persisted.</div>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto">
                      {report.evidenceAndValidation.evidence.map((ev: any, idx: number) => (
                        <div key={idx} className="p-2 rounded bg-black/50 border border-white/10 text-[11px]">
                          <div className="text-white font-semibold">{ev.originalReference || ev.evidenceId}</div>
                          <div className="text-slate-400">{ev.source} • {ev.validationStatus}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>

                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-risk" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-rose-300 uppercase">8. Risk Assessment</h3>
                    <Badge variant={availVariant(report.riskAssessment.availability)} size="sm">
                      {report.riskAssessment.availability}
                    </Badge>
                  </div>
                  {report.riskAssessment.status === "assessed" ? (
                    <div className="space-y-1.5">
                      <div className="text-white font-bold">
                        Overall: {report.riskAssessment.overallRiskScore}/100 ({report.riskAssessment.riskCategory})
                      </div>
                      {report.riskAssessment.plainLanguageExplanation && (
                        <div className="text-[#00ff99] text-[11px]">{report.riskAssessment.plainLanguageExplanation}</div>
                      )}
                      {mode === "analyst" && report.riskAssessment.scoringConfig && (
                        <div className="text-[10px] text-slate-400">
                          Scoring Config: {JSON.stringify(report.riskAssessment.scoringConfig)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-slate-300">
                      Not Assessed. {report.riskAssessment.plainLanguageExplanation || "Run Custom Risk Scoring Engine to evaluate risk."}
                    </div>
                  )}
                </GlassCard>
              </div>

              {/* 9. Attack Surface & 10. Graph Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-surface" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#7efeff] uppercase flex items-center gap-1.5">
                      <Globe size={14} /> 9. Attack Surface ({report.attackSurface.totalAssets})
                    </h3>
                    <Badge variant={availVariant(report.attackSurface.availability)} size="sm">
                      {report.attackSurface.availability}
                    </Badge>
                  </div>
                  {report.attackSurface.assets.length === 0 ? (
                    <div className="text-slate-400">No attack surface assets persisted.</div>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto text-[11px]">
                      {report.attackSurface.assets.slice(0, 20).map((a: any) => (
                        <div key={a.id} className="flex justify-between p-1.5 rounded bg-black/45 border border-white/10">
                          <span className="text-white">{a.assetType}: {a.assetValue}</span>
                          <span className="text-[#7efeff]">{a.exposureStatus}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>

                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-graph" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#7efeff] uppercase">10. Investigation Graph Summary</h3>
                    <Badge variant={availVariant(report.investigationGraph.availability)} size="sm">
                      {report.investigationGraph.availability}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                    <div>Entity Nodes: <span className="text-white">{report.investigationGraph.entityNodesCount}</span></div>
                    <div>Finding Nodes: <span className="text-white">{report.investigationGraph.findingNodesCount}</span></div>
                    <div>Evidence Nodes: <span className="text-white">{report.investigationGraph.evidenceNodesCount}</span></div>
                    <div>Relationship Edges: <span className="text-white">{report.investigationGraph.relationshipEdgesCount}</span></div>
                  </div>
                </GlassCard>
              </div>

              {/* 11. Timeline & 12. Investigation Path */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-timeline" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white uppercase flex items-center gap-1.5">
                      <Clock size={14} /> 11. Investigation Timeline ({report.investigationTimeline.totalEvents})
                    </h3>
                    <Badge variant={availVariant(report.investigationTimeline.availability)} size="sm">
                      {report.investigationTimeline.availability}
                    </Badge>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto text-[11px]">
                    {report.investigationTimeline.events.slice(0, 20).map((ev: any) => (
                      <div key={ev.id} className="p-1.5 rounded bg-black/45 border border-white/10">
                        <div className="text-white">{ev.title}</div>
                        <div className="text-slate-400">{ev.timestamp || "Timestamp Unavailable"} ({ev.timestampKind})</div>
                      </div>
                    ))}
                  </div>
                </GlassCard>

                <GlassCard glow="none" className="space-y-2">
                  <div id="rep-path" className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#00ff99] uppercase">12. Investigation Path Progress</h3>
                    <Badge variant={availVariant(report.guidanceAndProgress.availability)} size="sm">
                      {report.guidanceAndProgress.availability}
                    </Badge>
                  </div>
                  {report.guidanceAndProgress.steps.length === 0 ? (
                    <div className="text-slate-400">No investigation path generated yet.</div>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto text-[11px]">
                      {report.guidanceAndProgress.steps.map((s: any) => (
                        <div key={s.stepId} className="flex justify-between p-1.5 rounded bg-black/45 border border-white/10">
                          <span className="text-white">{s.title}</span>
                          <span className="text-[#00ff99] uppercase">{s.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </div>

              {/* 13. Limitations & Data Completeness */}
              <GlassCard glow="none" className="space-y-2 border-amber-500/30 bg-amber-950/15">
                <div id="rep-limits" className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-amber-300 uppercase">13. Limitations &amp; Data Completeness</h3>
                  <Badge variant="warning" size="sm">Audit Metadata</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(report.limitationsAndCompleteness.sectionAvailability || {}).map(([sec, st]) => (
                    <Badge key={sec} variant={availVariant(String(st))} size="sm">
                      {sec}: {String(st)}
                    </Badge>
                  ))}
                </div>
                <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-1">
                  {(report.limitationsAndCompleteness.limitations || []).map((l: string, i: number) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
                {mode === "beginner" && report.limitationsAndCompleteness.beginnerGlossary && (
                  <div className="pt-2 border-t border-white/10">
                    <div className="text-[11px] font-bold text-[#00ff99] mb-1">Beginner Glossary</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] text-slate-300">
                      {Object.entries(report.limitationsAndCompleteness.beginnerGlossary).slice(0, 8).map(([term, info]: [string, any]) => (
                        <div key={term} className="p-1.5 rounded bg-black/40 border border-white/10">
                          <span className="text-white font-bold uppercase">{term}: </span>
                          {info?.definition || String(info)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </GlassCard>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
