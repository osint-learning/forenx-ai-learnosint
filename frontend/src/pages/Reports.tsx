import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { GlassCard } from '../components/ui/GlassCard';
import { GlowButton } from '../components/ui/GlowButton';
import { Badge } from '../components/ui/Badge';
import {
  FileText,
  Download,
  Eye,
  Shield,
  Loader2,
  Calendar,
  ArrowRight,
  Sparkles
} from 'lucide-react';
import { OsintService } from '../services/api';
import { InvestigationReportModal } from '../components/investigations/InvestigationReportModal';
import { IntegratedReportModal } from '../components/investigations/IntegratedReportModal';

export const Reports: React.FC = () => {
  const navigate = useNavigate();
  const [reports, setReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReport, setSelectedReport] = useState<any | null>(null);
  const [integratedReportInvId, setIntegratedReportInvId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const loadReports = async () => {
    try {
      setLoading(true);
      const res = await OsintService.getAllCompletedUserReports();
      if (Array.isArray(res)) {
        setReports(res);
      }
    } catch (err) {
      console.error('Failed to load intelligence reports:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const getThreatBadge = (level: string) => {
    const l = (level || '').toUpperCase();
    switch (l) {
      case 'CRITICAL':
        return <Badge variant="danger">CRITICAL RISK</Badge>;
      case 'HIGH':
        return <Badge variant="purple">HIGH RISK</Badge>;
      case 'MEDIUM':
        return <Badge variant="cyan">MEDIUM RISK</Badge>;
      default:
        return <Badge variant="emerald">LOW RISK</Badge>;
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="border-b border-[#00ff99]/20 pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-mono font-bold text-white uppercase flex items-center gap-3">
            <FileText className="text-[#00ff99]" size={32} />
            INTELLIGENCE REPORTS <span className="neon-text-emerald">// ASSESSMENTS</span>
          </h1>
          <p className="text-slate-400 font-mono text-xs sm:text-sm mt-1">
            Complete 14-section cybersecurity assessment reports generated from real reconnaissance and AI-guided vulnerability investigations.
          </p>
        </div>

        <div className="flex gap-3">
          <GlowButton
            variant="primary"
            icon={<ArrowRight size={14} />}
            onClick={() => navigate('/recon')}
          >
            New Target Recon
          </GlowButton>
        </div>
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400 font-mono text-xs">
          <Loader2 size={24} className="animate-spin text-[#00ff99]" />
          <span>Loading cybersecurity investigation reports...</span>
        </div>
      ) : reports.length === 0 ? (
        <GlassCard className="p-12 text-center font-mono space-y-4 border-dashed border-white/20">
          <Shield size={44} className="mx-auto text-slate-500" />
          <h3 className="text-base font-bold text-white uppercase">No Investigation Reports Generated Yet</h3>
          <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
            Investigation reports are created by executing real target scans in the <span className="text-[#00ff99] font-bold">Recon Engine</span> and choosing <span className="text-white font-bold">"Send to Investigation"</span>. The AI Mentor will guide you through discovered weaknesses, progressive hints, deep tool execution, and risk assessment before compiling a comprehensive 14-section assessment report.
          </p>
          <div className="pt-2">
            <GlowButton variant="primary" onClick={() => navigate('/recon')}>
              Start Reconnaissance Scan
            </GlowButton>
          </div>
        </GlassCard>
      ) : (
        <div className="space-y-6">
          {reports.map((item) => {
            const rep = item.report || {};
            const risk = rep.riskAssessment || item.riskAssessment || {
              overallRisk: 'MEDIUM',
              overallScore: 50,
              severityDistribution: { critical: 0, high: 0, medium: 0, low: 0 }
            };
            const findingsCount = item.findingsCount || rep.identifiedFindings?.length || 0;
            const evidenceCount = item.evidenceCount || rep.evidenceCollected?.length || 0;
            const targetName = item.target || rep.overview?.target || 'Target System';
            const reportDate = new Date(item.updatedAt || item.createdAt).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'long',
              year: 'numeric'
            });

            return (
              <GlassCard key={item.investigationId} glow="emerald" className="p-6 space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {getThreatBadge(risk.overallRisk)}
                      <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                        <Calendar size={12} /> {reportDate}
                      </span>
                    </div>
                    <h2 className="text-xl font-mono font-bold text-white">
                      Target Assessment: {targetName}
                    </h2>
                    <p className="text-xs font-mono text-slate-400">
                      Domain: <span className="text-[#00ff99]">{item.domain || targetName}</span> | Status: <span className="text-slate-300 font-bold">{item.investigationState}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right font-mono">
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Risk Score</span>
                      <div className="text-2xl font-black text-rose-400">
                        {risk.overallScore || 0} <span className="text-xs text-slate-500 font-normal">/ 100</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <GlowButton
                        variant="secondary"
                        icon={<Eye size={14} />}
                        onClick={() => setIntegratedReportInvId(item.investigationId)}
                      >
                        Integrated Report
                      </GlowButton>
                      <GlowButton
                        variant="primary"
                        disabled={exportingId === `${item.investigationId}:pdf`}
                        icon={<Download size={14} />}
                        onClick={async () => {
                          try {
                            setExportingId(`${item.investigationId}:pdf`);
                            await OsintService.downloadIntegratedReportExport(item.investigationId, 'pdf', 'beginner');
                          } finally {
                            setExportingId(null);
                          }
                        }}
                      >
                        PDF
                      </GlowButton>
                      <GlowButton
                        variant="secondary"
                        disabled={exportingId === `${item.investigationId}:json`}
                        icon={<Download size={14} />}
                        onClick={async () => {
                          try {
                            setExportingId(`${item.investigationId}:json`);
                            await OsintService.downloadIntegratedReportExport(item.investigationId, 'json', 'beginner');
                          } finally {
                            setExportingId(null);
                          }
                        }}
                      >
                        JSON
                      </GlowButton>
                      {rep.executiveSummary ? (
                        <GlowButton
                          variant="secondary"
                          icon={<FileText size={14} />}
                          onClick={() => setSelectedReport(rep)}
                        >
                          Legacy Report
                        </GlowButton>
                      ) : (
                        <GlowButton
                          variant="secondary"
                          onClick={() => navigate(`/investigations/${item.investigationId}`)}
                        >
                          Workspace
                        </GlowButton>
                      )}
                    </div>
                  </div>
                </div>

                {/* Executive Summary Snippet */}
                {rep.executiveSummary && (
                  <div className="space-y-2 font-mono text-xs">
                    <div className="text-[#00ff99] font-bold uppercase text-[11px] flex items-center gap-1.5">
                      <Sparkles size={13} /> Executive Summary
                    </div>
                    <p className="text-slate-300 bg-white/5 p-4 rounded-xl border border-white/5 leading-relaxed">
                      {rep.executiveSummary}
                    </p>
                  </div>
                )}

                {/* Severity Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300">
                    <div className="text-base font-bold">
                      {risk.severityDistribution?.critical || 0} Critical
                    </div>
                    <span className="text-[10px] text-slate-400">Immediate Action</span>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
                    <div className="text-base font-bold">
                      {risk.severityDistribution?.high || 0} High
                    </div>
                    <span className="text-[10px] text-slate-400">Significant Weakness</span>
                  </div>
                  <div className="p-3 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-300">
                    <div className="text-base font-bold">
                      {risk.severityDistribution?.medium || 0} Medium
                    </div>
                    <span className="text-[10px] text-slate-400">Defensive Gaps</span>
                  </div>
                  <div className="p-3 rounded-lg bg-[#00ff99]/10 border border-[#00ff99]/30 text-[#00ff99]">
                    <div className="text-base font-bold">
                      {findingsCount} Findings / {evidenceCount} Evidences
                    </div>
                    <span className="text-[10px] text-slate-400">Verified Findings</span>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Full 14-Section Professional Report Modal & PDF exporter */}
      {selectedReport && (
        <InvestigationReportModal
          report={selectedReport}
          onClose={() => setSelectedReport(null)}
        />
      )}

      {integratedReportInvId && (
        <IntegratedReportModal
          investigationId={integratedReportInvId}
          onClose={() => setIntegratedReportInvId(null)}
        />
      )}
    </div>
  );
};

export default Reports;
