import React, { useEffect, useState, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { IntelligenceCore } from '../components/intelligence/IntelligenceCore';
import { OrbitSystem } from '../components/intelligence/OrbitSystem';
import { GlassCard } from '../components/ui/GlassCard';
import { Badge } from '../components/ui/Badge';
import { GlowButton } from '../components/ui/GlowButton';
import { OsintService } from '../services/api';
import type { PersonalizedLearningResponse } from '../types';
import {
  Sparkles,
  Bot,
  Loader2,
  TrendingUp,
  ListOrdered,
  FileText,
  Eye,
  Download,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { InvestigationReportModal } from '../components/investigations/InvestigationReportModal';
import { useNavigate } from 'react-router-dom';

export const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const { tools, userProfile } = useApp();
  const navigate = useNavigate();

  const [learningRecs, setLearningRecs] = useState<PersonalizedLearningResponse | null>(null);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsError, setRecsError] = useState<string | null>(null);

  // Investigation Reports state
  const [investigationReports, setInvestigationReports] = useState<any[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [selectedReport, setSelectedReport] = useState<any | null>(null);

  const loadRecommendations = async () => {
    try {
      setLoadingRecs(true);
      setRecsError(null);
      const data = await OsintService.getPersonalizedLearning();
      if (data && data.success) {
        setLearningRecs(data);
      } else {
        setRecsError(data?.message || 'Failed to generate recommendations.');
      }
    } catch (err: any) {
      console.error('Personalized Learning Error:', err);
      setRecsError(err?.response?.data?.message || err?.message || 'Failed to load personalized AI learning recommendations.');
    } finally {
      setLoadingRecs(false);
    }
  };

  const loadInvestigationReports = async () => {
    try {
      setLoadingReports(true);
      const res = await OsintService.getAllCompletedUserReports();
      if (Array.isArray(res)) {
        setInvestigationReports(res);
      }
    } catch (err) {
      console.error('Failed to load investigation reports:', err);
    } finally {
      setLoadingReports(false);
    }
  };

  const loadedUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user || user?.role === 'admin') return;
    const userKey = user.id || (user as any)._id || user.email;
    if (loadedUserRef.current === userKey) return;
    loadedUserRef.current = userKey;
    loadRecommendations();
    loadInvestigationReports();
  }, [user?.id, (user as any)?._id, user?.email, user?.role]);

  if (user?.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }

  const learningFocus =
    learningRecs?.recommendation?.learningFocus ||
    "Personalized OSINT Pathway";

  const nextAction =
    learningRecs?.recommendation?.nextAction || "";

  const learningOrder =
    learningRecs?.recommendation?.learningOrder || [];

  const agentLevel =
    learningRecs?.studentProfile?.level ||
    userProfile.level;

  return (
    <div className="space-y-12">
      {/* Hero Experience Section */}
      <section className="relative text-center py-6">
        {/* Holographic Header Titles */}
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#00ff99]/10 border border-[#00ff99]/40 text-[#00ff99] text-xs font-mono mb-4 animate-pulse">
          <Sparkles size={14} />
          <span>FUTURISTIC AI-POWERED OSINT COMMAND CENTER</span>
        </div>

        <h1 className="text-4xl sm:text-6xl font-black font-mono tracking-tight text-white uppercase">
          CYBER INTELLIGENCE <span className="neon-text-emerald">LEARNOSINT</span>
        </h1>
        <p className="mt-3 text-slate-300 text-sm sm:text-base max-w-2xl mx-auto font-mono">
          Master Open Source Intelligence techniques through interactive 3D spatial tool exploration, real-time command simulations, and practical lab missions.
        </p>

        {/* 3D Intelligence Core Centerpiece */}
        <div className="relative mt-4">
          <IntelligenceCore />
          {/* Orbital System around Intelligence Core */}
          <div className="absolute inset-0 top-12 flex items-center justify-center pointer-events-auto">
            <OrbitSystem tools={tools} />
          </div>
        </div>
      </section>

      {/* ======================================================
          AI RECOMMENDED FOR YOU (PHASE 10 PERSONALIZED LEARNING)
      ======================================================= */}
      <section className="space-y-6 pt-4 border-t border-[#00ff99]/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#00ff99] uppercase tracking-wider mb-1">
              <Bot size={15} />
              <span>AI Learning Intelligence</span>
            </div>
            <h2 className="text-2xl font-mono font-bold text-white uppercase flex items-center gap-2">
              RECOMMENDED <span className="text-[#00ff99]">FOR YOU</span>
            </h2>
            <p className="text-xs font-mono text-slate-400">
              Personalized roadmap dynamically tailored to your completed lessons ({userProfile.completedLessonsCount}), completed labs ({userProfile.completedLabsCount}), and current XP ({userProfile.currentXp}).
            </p>
          </div>

          <GlowButton
            variant="ghost"
            onClick={loadRecommendations}
            disabled={loadingRecs}
            icon={loadingRecs ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          >
            {loadingRecs ? 'Generating...' : 'Refresh Recommendations'}
          </GlowButton>
        </div>

        {loadingRecs && (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-[#00ff99] font-mono text-xs">
            <Loader2 size={24} className="animate-spin" />
            <span>ForenX AI is analyzing your learning progress and generating customized guidance...</span>
          </div>
        )}

        {recsError && !loadingRecs && (
          <GlassCard className="p-4 border-red-500/30 bg-red-950/20 text-red-300 font-mono text-xs flex items-center justify-between">
            <span>{recsError}</span>
            <button
              onClick={loadRecommendations}
              className="px-3 py-1 rounded bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs text-white cursor-pointer"
            >
              Retry
            </button>
          </GlassCard>
        )}

        {!loadingRecs && learningRecs && (
          <div className="space-y-6">
            {/* Learning Path & Executive Summary */}
            <GlassCard glow="emerald" className="p-5 border border-[#00ff99]/40 bg-[#021f14]/70 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#00ff99]/20">
                <div className="flex items-center gap-2">
                  <TrendingUp size={16} className="text-[#7efeff]" />
                  <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                    Recommended Pathway: <span className="text-[#7efeff]">{learningFocus}</span>
                  </span>
                </div>
                <Badge variant="emerald">
                  LEVEL {agentLevel} AGENT
                </Badge>
              </div>

              {nextAction && (
                <p className="text-xs font-mono text-slate-200 leading-relaxed">
                  <span className="text-[#00ff99] font-bold">Immediate Next Step: </span>
                  {nextAction}
                </p>
              )}

              {learningOrder.length > 0 && (
                <div className="pt-2 border-t border-white/5 space-y-1.5">
                  <span className="text-[11px] font-mono text-[#7efeff] uppercase font-bold flex items-center gap-1">
                    <ListOrdered size={13} /> Recommended Order:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    {learningOrder.map((step, idx) => (
                      <div key={idx} className="p-2 rounded bg-black/50 border border-white/10 font-mono text-[11px] text-slate-300">
                        {step}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </GlassCard>
          </div>
        )}
      </section>

      {/* ======================================================
          INVESTIGATION REPORTS (AI VULNERABILITY INVESTIGATIONS)
      ======================================================= */}
      <section className="space-y-6 pt-6 border-t border-[#00ff99]/20 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#00ff99] uppercase tracking-wider mb-1">
              <FileText size={15} />
              <span>Cybersecurity Intel & Assessments</span>
            </div>
            <h2 className="text-2xl font-mono font-bold text-white uppercase flex items-center gap-2">
              INVESTIGATION <span className="text-[#00ff99]">REPORTS</span>
            </h2>
            <p className="text-xs font-mono text-slate-400">
              Complete professional investigation reports generated from real reconnaissance and AI-guided vulnerability investigations.
            </p>
          </div>

          <GlowButton
            variant="ghost"
            onClick={() => navigate('/recon')}
            icon={<ArrowRight size={14} />}
          >
            New Investigation (Recon)
          </GlowButton>
        </div>

        {loadingReports ? (
          <div className="py-8 flex items-center justify-center gap-3 text-slate-400 font-mono text-xs">
            <Loader2 size={18} className="animate-spin text-[#00ff99]" />
            <span>Loading completed investigation reports...</span>
          </div>
        ) : investigationReports.length === 0 ? (
          <GlassCard className="p-8 text-center font-mono space-y-3 border-dashed border-white/20">
            <ShieldAlert size={36} className="mx-auto text-slate-500" />
            <h4 className="text-sm font-bold text-white uppercase">No Investigation Reports Yet</h4>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Run a target in the <span className="text-[#00ff99]">Recon Engine</span> and click <span className="text-white font-bold">"Send to Investigation"</span> to discover security weaknesses with the AI mentor and generate a full 14-section cybersecurity assessment report.
            </p>
            <div className="pt-2">
              <GlowButton variant="primary" onClick={() => navigate('/recon')}>
                Launch Recon Engine
              </GlowButton>
            </div>
          </GlassCard>
        ) : (
          <GlassCard glow="emerald" className="overflow-hidden border border-white/10 p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-black/60 text-slate-400 uppercase text-[11px] border-b border-white/10">
                  <tr>
                    <th className="py-3 px-4">Target</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Risk</th>
                    <th className="py-3 px-4 text-center">Findings</th>
                    <th className="py-3 px-4 text-center">Evidence</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {investigationReports.map((inv) => {
                    const riskLevel = inv.riskAssessment?.overallRisk || inv.report?.riskAssessment?.overallRisk || 'MEDIUM';
                    const riskBadge =
                      riskLevel === 'CRITICAL' ? (
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold border border-rose-500/40 text-[10px]">
                          CRITICAL
                        </span>
                      ) : riskLevel === 'HIGH' ? (
                        <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold border border-purple-500/40 text-[10px]">
                          HIGH
                        </span>
                      ) : riskLevel === 'MEDIUM' ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40 text-[10px]">
                          MEDIUM
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40 text-[10px]">
                          LOW
                        </span>
                      );

                    return (
                      <tr key={inv.investigationId} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-white text-xs">{inv.target}</div>
                          <div className="text-[10px] text-slate-500">{inv.domain || 'Target Host'}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-300 text-[11px]">
                          {new Date(inv.updatedAt || inv.createdAt).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </td>
                        <td className="py-3 px-4">{riskBadge}</td>
                        <td className="py-3 px-4 text-center font-bold text-white">
                          {inv.findingsCount || inv.report?.identifiedFindings?.length || 0}
                        </td>
                        <td className="py-3 px-4 text-center text-[#00ff99] font-bold">
                          {inv.evidenceCount || inv.report?.evidenceCollected?.length || 0}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => {
                                if (inv.report) {
                                  setSelectedReport(inv.report);
                                } else {
                                  navigate(`/investigations/${inv.investigationId}`);
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-[#00ff99]/15 hover:bg-[#00ff99]/30 text-[#00ff99] border border-[#00ff99]/40 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Eye size={12} /> VIEW
                            </button>
                            {inv.report && (
                              <button
                                onClick={() => {
                                  setSelectedReport(inv.report);
                                  setTimeout(() => window.print(), 350);
                                }}
                                className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-slate-200 border border-white/20 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Download size={12} /> PDF
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>
        )}
      </section>

      {/* Investigation Report Modal for viewing / printing full 14-section report */}
      {selectedReport && (
        <InvestigationReportModal
          report={selectedReport}
          onClose={() => setSelectedReport(null)}
        />
      )}
    </div>
  );
};

export default Dashboard;
