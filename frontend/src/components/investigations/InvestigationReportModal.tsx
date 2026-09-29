import React from 'react';
import { GlassCard } from '../ui/GlassCard';
import { GlowButton } from '../ui/GlowButton';
import { Badge } from '../ui/Badge';
import {
  X,
  Printer,
  CheckCircle2,
  Globe,
  Layers,
  Sparkles,
  Shield,
  Activity,
  Terminal,
  Crosshair,
  AlertTriangle,
  Clock,
  Download,
  Info
} from 'lucide-react';

interface InvestigationReportModalProps {
  report: any;
  onClose: () => void;
}

export const InvestigationReportModal: React.FC<InvestigationReportModalProps> = ({
  report,
  onClose,
}) => {
  if (!report) return null;

  const handlePrint = () => {
    window.print();
  };

  const getThreatBadge = (level: string) => {
    const l = (level || '').toLowerCase();
    switch (l) {
      case 'critical':
        return <Badge variant="danger" className="text-xs px-2.5 py-1">CRITICAL RISK</Badge>;
      case 'high':
        return <Badge variant="purple" className="text-xs px-2.5 py-1">HIGH RISK</Badge>;
      case 'medium':
        return <Badge variant="cyan" className="text-xs px-2.5 py-1">MEDIUM RISK</Badge>;
      default:
        return <Badge variant="emerald" className="text-xs px-2.5 py-1">LOW RISK</Badge>;
    }
  };

  const getSeverityBadge = (sev: string) => {
    switch (sev) {
      case 'Critical':
        return <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">CRITICAL</span>;
      case 'High':
        return <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">HIGH</span>;
      case 'Medium':
        return <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold">MEDIUM</span>;
      case 'Low':
        return <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-[#00ff99] text-[10px] font-bold">LOW</span>;
      default:
        return <span className="px-2 py-0.5 rounded bg-slate-500/20 border border-slate-500/40 text-slate-300 text-[10px] font-bold">INFO</span>;
    }
  };

  const findingsList = report.findings || report.keyFindings || [];
  const evidenceList = report.evidence || [];
  const deepList = report.deepInvestigation || [];
  const attackScenarios = report.potentialAttackScenarios || report.attackScenarios || [];
  const riskAssessment = report.riskAssessment || {
    overallRisk: report.threatLevel || 'MEDIUM',
    riskScore: report.riskScore || 50,
  };
  const distribution = report.riskDistributionGraph || report.riskAssessment?.severityDistribution || report.findingsCount || {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0
  };
  const timeline = report.timeline || [];
  const recommendations = report.recommendations || [];
  const limitations = report.limitations || [
    'Findings are derived from passive reconnaissance and non-destructive active queries.',
    'Missing defensive controls represent security weaknesses, not confirmed exploitation.',
    'Active penetration testing requires explicit authorization from system owners.'
  ];
  const appendix = report.appendix || {};

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
      {/* Print-specific style tag */}
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #investigation-report-print-container, #investigation-report-print-container * {
            visibility: visible;
          }
          #investigation-report-print-container {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: #ffffff !important;
            color: #111827 !important;
            padding: 20px;
          }
          .no-print {
            display: none !important;
          }
          .print-card {
            background: #f9fafb !important;
            border: 1px solid #e5e7eb !important;
            color: #111827 !important;
          }
          .print-text-dark {
            color: #111827 !important;
          }
          .print-text-muted {
            color: #4b5563 !important;
          }
        }
      `}</style>

      <div id="investigation-report-print-container" className="relative w-full max-w-5xl my-6">
        <GlassCard
          glow="cyan"
          className="p-6 md:p-10 border border-[#00ff99]/40 space-y-8 font-mono text-white max-h-[90vh] overflow-y-auto"
        >
          {/* Action Bar (Screen Only) */}
          <div className="flex items-center justify-between border-b border-white/10 pb-4 no-print">
            <div className="flex items-center gap-2 text-xs text-[#00ff99] uppercase tracking-widest font-bold">
              <Shield size={16} />
              <span>FORENX AI LEARNOSINT // CYBERSECURITY INVESTIGATION REPORT</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handlePrint}
                className="px-3.5 py-1.5 rounded-lg bg-[#00ff99]/20 hover:bg-[#00ff99]/30 border border-[#00ff99]/50 text-xs font-mono text-[#00ff99] font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_12px_rgba(0,255,153,0.2)]"
              >
                <Printer size={14} />
                <span>DOWNLOAD / PRINT PDF</span>
              </button>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg bg-black/60 hover:bg-rose-950/40 border border-white/20 hover:border-rose-500/50 text-slate-300 hover:text-rose-400 transition-all cursor-pointer"
                title="Close Report"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* REPORT HEADER / BANNER */}
          <div className="border-b-2 border-[#00ff99]/40 pb-6 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] text-[#00ff99] tracking-widest font-bold uppercase block mb-1">
                  OFFICIAL INVESTIGATION DOSSIER • CONFIDENTIAL
                </span>
                <h1 className="text-2xl sm:text-3xl font-black text-white uppercase tracking-tight">
                  CYBERSECURITY INVESTIGATION REPORT
                </h1>
                <p className="text-xs text-slate-400 mt-1">
                  Target Entity: <strong className="text-white text-sm">{report.target}</strong>
                </p>
              </div>

              <div className="flex flex-col md:items-end justify-center">
                <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">EVALUATED THREAT LEVEL</span>
                <div className="mt-1 flex items-center gap-2">
                  {getThreatBadge(riskAssessment.overallRisk)}
                  <span className="text-xl font-black text-[#7efeff]">
                    Score: {riskAssessment.riskScore || 50}/100
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 1: EXECUTIVE SUMMARY */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <Sparkles size={15} /> 1. Executive Summary
            </h2>
            <div className="p-4 rounded-xl bg-black/50 border border-white/10 text-xs text-slate-200 leading-relaxed space-y-2">
              <p>{report.executiveSummary || 'Comprehensive vulnerability and surface reconnaissance investigation completed.'}</p>
            </div>
          </section>

          {/* SECTION 2: INVESTIGATION OVERVIEW */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <Info size={15} /> 2. Investigation Overview
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-black/40 rounded-lg border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">Target Domain</span>
                <span className="font-bold text-white truncate block mt-0.5">{report.overview?.target || report.target}</span>
              </div>
              <div className="p-3 bg-black/40 rounded-lg border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">Investigation ID</span>
                <span className="font-bold text-[#7efeff] block mt-0.5">{report.overview?.investigationId || report.reportId || 'FNX-INV-DEFAULT'}</span>
              </div>
              <div className="p-3 bg-black/40 rounded-lg border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">Date Compiled</span>
                <span className="font-bold text-white block mt-0.5">{report.overview?.date || report.date || new Date().toLocaleDateString()}</span>
              </div>
              <div className="p-3 bg-black/40 rounded-lg border border-white/10">
                <span className="text-[10px] text-slate-400 block uppercase">Investigator</span>
                <span className="font-bold text-white block mt-0.5">{report.overview?.investigator || 'Student Security Analyst'}</span>
              </div>
            </div>
          </section>

          {/* SECTION 3: RECONNAISSANCE SUMMARY */}
          {report.reconnaissanceSummary && (
            <section className="space-y-2">
              <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
                <Globe size={15} /> 3. Reconnaissance Summary
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 bg-black/40 rounded-lg border border-white/10 space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">DNS & Infrastructure</span>
                  <div className="font-bold text-white">IP: {report.reconnaissanceSummary.primaryIp || 'N/A'}</div>
                  <div className="text-[10px] text-slate-400">
                    NS: {Array.isArray(report.reconnaissanceSummary.nameservers) ? report.reconnaissanceSummary.nameservers.slice(0, 2).join(', ') : 'Standard DNS'}
                  </div>
                </div>
                <div className="p-3 bg-black/40 rounded-lg border border-white/10 space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Server & Security Headers</span>
                  <div className="font-bold text-white">Server: {report.reconnaissanceSummary.serverBanner || 'Hidden'}</div>
                  <div className="text-[10px] text-amber-300">Grade: {report.reconnaissanceSummary.headerSecurityGrade || 'N/A'}</div>
                </div>
                <div className="p-3 bg-black/40 rounded-lg border border-white/10 space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">SSL/TLS & Endpoints</span>
                  <div className="font-bold text-white">Issuer: {report.reconnaissanceSummary.sslIssuer || 'Verified TLS'}</div>
                  <div className="text-[10px] text-[#00ff99]">Robots Paths: {report.reconnaissanceSummary.robotsDisallowedCount || 0}</div>
                </div>
              </div>
            </section>
          )}

          {/* SECTION 4: IDENTIFIED FINDINGS */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <Layers size={15} /> 4. Identified Findings ({findingsList.length})
            </h2>
            <div className="space-y-2.5">
              {findingsList.map((f: any, idx: number) => (
                <div key={idx} className="p-3.5 bg-black/40 rounded-xl border border-white/10 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white text-sm flex items-center gap-2">
                      <span className="text-[#00ff99]">#{idx + 1}</span> {f.title}
                    </span>
                    {getSeverityBadge(f.severity)}
                  </div>
                  <p className="text-slate-300 leading-relaxed">{f.description}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] text-slate-400">
                    <div>
                      <strong className="text-slate-300">Why it matters: </strong>
                      {f.whyItMatters || 'Represents a gap in defensive controls.'}
                    </div>
                    <div>
                      <strong className="text-slate-300">Source: </strong>
                      <span className="text-[#00ff99]">{f.source}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* SECTION 5: EVIDENCE COLLECTED */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <CheckCircle2 size={15} /> 5. Evidence Collected ({evidenceList.length} Items)
            </h2>
            {evidenceList.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No evidence items explicitly recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border border-white/10 rounded-lg overflow-hidden">
                  <thead className="bg-white/5 text-[10px] text-slate-400 uppercase font-bold">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Evidence Item</th>
                      <th className="p-2.5">Severity</th>
                      <th className="p-2.5">Source</th>
                      <th className="p-2.5">Discovered By</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono text-[11px]">
                    {evidenceList.map((ev: any, idx: number) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="p-2.5 text-[#00ff99] font-bold">E-{idx + 1}</td>
                        <td className="p-2.5 font-bold text-white">{ev.title}</td>
                        <td className="p-2.5">{getSeverityBadge(ev.severity)}</td>
                        <td className="p-2.5 text-slate-300">{ev.source}</td>
                        <td className="p-2.5 text-slate-300">{ev.discoveredBy || 'Student'}</td>
                        <td className="p-2.5 text-[#00ff99]">Collected</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* SECTION 6: DEEP INVESTIGATION */}
          {deepList.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
                <Terminal size={15} /> 6. Deep Investigation CLI Verifications ({deepList.length})
              </h2>
              <div className="space-y-2 text-xs">
                {deepList.map((d: any, idx: number) => (
                  <div key={idx} className="p-3 bg-black/40 rounded-xl border border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white flex items-center gap-2">
                        <Terminal size={13} className="text-[#00ff99]" />
                        Tool: {d.toolUsed}
                      </span>
                      <span className="text-[10px] text-slate-400">Exit Code: {d.exitCode ?? 0}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">Purpose: {d.toolPurpose}</div>
                    {d.commandExecuted && (
                      <div className="text-[10px] text-[#7efeff] bg-black/60 p-1.5 rounded font-mono">
                        $ {d.commandExecuted}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-300 pt-1">
                      {d.realOutputSummary}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SECTION 7: POTENTIAL ATTACK SCENARIOS */}
          {attackScenarios.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
                <Crosshair size={15} /> 7. Potential Attack Scenarios ({attackScenarios.length})
              </h2>
              <div className="space-y-2 text-xs">
                {attackScenarios.map((att: any, idx: number) => (
                  <div key={idx} className="p-3 bg-black/40 rounded-xl border border-white/10 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{att.title}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        att.isSupported ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'bg-slate-500/20 text-slate-400'
                      }`}>
                        {att.isSupported ? 'Supported by Evidence' : 'Speculative (Unsupported)'}
                      </span>
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">{att.description}</p>
                    {att.relevantFindings?.length > 0 && (
                      <div className="text-[10px] text-slate-400">
                        Mapped Findings: {att.relevantFindings.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SECTION 8 & 9: RISK ASSESSMENT & DISTRIBUTION GRAPH */}
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <Activity size={15} /> 8. Risk Assessment & 9. Severity Distribution
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-black/40 rounded-xl border border-white/10 space-y-2 text-xs">
                <span className="text-[10px] text-slate-400 uppercase font-bold">Overall Risk Rating</span>
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-black text-white">{riskAssessment.overallRisk}</span>
                  <span className="text-xl font-bold text-[#00ff99]">{riskAssessment.riskScore}/100</span>
                </div>
                <p className="text-[11px] text-slate-300">
                  Confidence: {riskAssessment.confidence || 'HIGH (Grounded in real Recon Engine data)'}
                </p>
                <div className="text-[10px] text-slate-400 pt-2 border-t border-white/5 space-y-1">
                  <div>Evidence Count: {evidenceList.length}</div>
                  <div>Attack Scenarios Mapped: {attackScenarios.filter((a: any) => a.isSupported).length}</div>
                </div>
              </div>

              {/* Visual Severity Distribution Bar Graph */}
              <div className="p-4 bg-black/40 rounded-xl border border-white/10 space-y-2.5 text-xs">
                <span className="text-[10px] text-slate-400 uppercase font-bold">Risk Distribution Graph</span>
                <div className="space-y-2 pt-1 font-mono text-[10px]">
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-rose-400 font-bold">Critical</span>
                      <span className="text-white">{distribution.critical || 0}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
                      <div className="bg-rose-500 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (distribution.critical || 0) * 25)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-amber-400 font-bold">High</span>
                      <span className="text-white">{distribution.high || 0}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
                      <div className="bg-amber-400 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (distribution.high || 0) * 33)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-cyan-400 font-bold">Medium</span>
                      <span className="text-white">{distribution.medium || 0}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
                      <div className="bg-cyan-400 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (distribution.medium || 0) * 33)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[#00ff99] font-bold">Low / Info</span>
                      <span className="text-white">{(distribution.low || 0) + (distribution.info || 0)}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2 rounded-full overflow-hidden">
                      <div className="bg-[#00ff99] h-full rounded-full transition-all" style={{ width: `${Math.min(100, ((distribution.low || 0) + (distribution.info || 0)) * 25)}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 10: INVESTIGATION TIMELINE */}
          {timeline.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
                <Clock size={15} /> 10. Investigation Timeline ({timeline.length} Events)
              </h2>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs">
                {timeline.map((t: any, idx: number) => (
                  <div key={idx} className="flex items-start gap-2.5 p-2 rounded bg-black/30 border border-white/5">
                    <span className="text-[#00ff99] font-bold text-[10px] whitespace-nowrap mt-0.5">
                      {t.timestamp ? new Date(t.timestamp).toLocaleTimeString() : `#${idx + 1}`}
                    </span>
                    <div>
                      <strong className="text-white">{t.event}</strong>: <span className="text-slate-300">{t.description}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SECTION 11: AI INVESTIGATION CONCLUSION */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <Shield size={15} /> 11. AI Investigation Conclusion
            </h2>
            <div className="p-4 rounded-xl bg-black/50 border border-white/10 text-xs text-slate-200 leading-relaxed">
              <p>{report.conclusion?.summary || report.executiveSummary}</p>
            </div>
          </section>

          {/* SECTION 12: RECOMMENDATIONS */}
          {recommendations.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
                <CheckCircle2 size={15} /> 12. Recommended Defensive Actions
              </h2>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside">
                {recommendations.map((rec: string, idx: number) => (
                  <li key={idx} className="leading-relaxed">{rec}</li>
                ))}
              </ul>
            </section>
          )}

          {/* SECTION 13: LIMITATIONS AND VALIDATION NOTES */}
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-[#00ff99] uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-1">
              <AlertTriangle size={15} /> 13. Limitations and Validation Notes
            </h2>
            <div className="p-3 bg-amber-950/20 border border-amber-500/30 rounded-xl text-xs text-amber-200/90 space-y-1">
              {limitations.map((note: string, idx: number) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <span>•</span>
                  <span>{note}</span>
                </div>
              ))}
            </div>
          </section>

          {/* SECTION 14: APPENDIX */}
          <section className="space-y-2 pt-2 border-t border-white/10">
            <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
              14. Appendix & Telemetry
            </h2>
            <div className="p-3 bg-black/40 rounded-xl border border-white/5 text-[11px] text-slate-400 space-y-1">
              <div>Target Host: <strong className="text-white">{report.target}</strong></div>
              <div>Report ID: <strong className="text-white">{report.overview?.investigationId || report.reportId}</strong></div>
              <div>Collected Evidence Nodes: <strong className="text-white">{evidenceList.length}</strong></div>
              <div>Correlated Findings: <strong className="text-white">{findingsList.length}</strong></div>
              <div>Tool Executions Logged: <strong className="text-white">{appendix.toolExecutionsCount || 0}</strong></div>
              <div>Verification Engine: ForenX AI LearnOSINT Core Framework</div>
            </div>
          </section>

          {/* FOOTER ACTIONS */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-white/10 no-print">
            <span className="text-[11px] text-slate-500 font-mono">
              ForenX AI LearnOSINT // Official Cyber Security Report
            </span>
            <div className="flex gap-2">
              <GlowButton variant="secondary" onClick={handlePrint} icon={<Download size={14} />}>
                Save as PDF
              </GlowButton>
              <GlowButton variant="primary" onClick={onClose}>
                Close Report
              </GlowButton>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
};

export default InvestigationReportModal;
