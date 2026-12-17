import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { GlassCard } from '../components/ui/GlassCard';
import { GlowButton } from '../components/ui/GlowButton';
import { Badge } from '../components/ui/Badge';
import { InvestigationReportModal } from '../components/investigations/InvestigationReportModal';
import { IntegratedReportModal } from '../components/investigations/IntegratedReportModal';
import { ReconnaissanceResultsViewer } from '../components/investigations/ReconnaissanceResultsViewer';
import { AttackSurfaceGraph } from '../components/investigation/AttackSurfaceGraph';
import { InvestigationGraph } from '../components/investigation/InvestigationGraph';
import { InvestigationRelationships } from '../components/investigation/InvestigationRelationships';
import { MultiToolCorrelationPanel } from '../components/investigation/MultiToolCorrelationPanel';
import { MitreAttackPanel } from '../components/investigation/MitreAttackPanel';
import { SemanticSearchPanel } from '../components/investigation/SemanticSearchPanel';
import { SecondOpinionPanel } from '../components/intelligence/SecondOpinionPanel';
import { EntityClusteringPanel } from '../components/intelligence/EntityClusteringPanel';
import { UnifiedIntelligencePanel } from '../components/intelligence/UnifiedIntelligencePanel';
import { QuantumSecurityPanel } from '../components/intelligence/QuantumSecurityPanel';
import { InvestigationTimeline } from '../components/investigation/InvestigationTimeline';
import { InvestigationPathPanel } from '../components/investigation/InvestigationPathPanel';
import { BeginnerModeBanner } from '../components/investigation/BeginnerModeBanner';
import { OsintService } from '../services/api';
import type { InvestigationRecord } from '../types';
import { cleanTerminalOutput } from '../utils/terminalOutputFormatter';
import {
  Shield,
  Bot,
  Sparkles,
  Terminal,
  Crosshair,
  Activity,
  FileText,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  ArrowRight,
  Loader2,
  RefreshCw,
  Send,
  Database,
  Check,
  AlertTriangle
} from 'lucide-react';
import confetti from 'canvas-confetti';

export const InvestigationWorkspace: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // Core state
  const [investigation, setInvestigation] = useState<InvestigationRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  // Active side-panel tab
  const [activeTab, setActiveTab] = useState<'mentor' | 'findings' | 'evidence' | 'tools' | 'timeline' | 'correlation' | 'risk' | 'correlated-findings' | 'attack-surface' | 'investigation-graph' | 'relationships' | 'guided-path' | 'mitre-attack' | 'semantic-search' | 'second-opinion' | 'entity-clusters' | 'unified-intelligence' | 'quantum-security'>('mentor');
  const [experienceLevel, setExperienceLevel] = useState<'beginner' | 'analyst'>('beginner');
  const [isUpdatingMode, setIsUpdatingMode] = useState<boolean>(false);
  const [modeFeedback, setModeFeedback] = useState<string | null>(null);
  const [guidancePathData, setGuidancePathData] = useState<any>(null);
  const [isLoadingGuidancePath, setIsLoadingGuidancePath] = useState<boolean>(false);
  const [isRefreshingRecs, setIsRefreshingRecs] = useState<boolean>(false);
  const [guidancePathError, setGuidancePathError] = useState<string | null>(null);
  const [relationshipsData, setRelationshipsData] = useState<any>(null);
  const [isLoadingRelationships, setIsLoadingRelationships] = useState<boolean>(false);
  const [relationshipsError, setRelationshipsError] = useState<string | null>(null);
  const [graphFocusEdgeId, setGraphFocusEdgeId] = useState<string | null>(null);
  const [graphFocusNodeId, setGraphFocusNodeId] = useState<string | null>(null);
  const [timelineData, setTimelineData] = useState<any>(null);
  const [isLoadingTimeline, setIsLoadingTimeline] = useState<boolean>(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [investigationGraphData, setInvestigationGraphData] = useState<any>(null);
  const [isLoadingInvestigationGraph, setIsLoadingInvestigationGraph] = useState<boolean>(false);
  const [investigationGraphError, setInvestigationGraphError] = useState<string | null>(null);
  const [osintCorrelation, setOsintCorrelation] = useState<any>(null);
  const [isLoadingCorrelation, setIsLoadingCorrelation] = useState<boolean>(false);
  const [correlationError, setCorrelationError] = useState<string | null>(null);
  const [expandedRelIds, setExpandedRelIds] = useState<Record<string, boolean>>({});
  const [customRisk, setCustomRisk] = useState<any>(null);
  const [isLoadingRisk, setIsLoadingRisk] = useState<boolean>(false);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [riskCategoryFilter, setRiskCategoryFilter] = useState<string>('All');
  const [riskSortOrder, setRiskSortOrder] = useState<'desc' | 'asc'>('desc');
  const [expandedRiskIds, setExpandedRiskIds] = useState<Record<string, boolean>>({});
  const [correlatedFindingsList, setCorrelatedFindingsList] = useState<any[] | null>(null);
  const [isLoadingGenFindings, setIsLoadingGenFindings] = useState<boolean>(false);
  const [genFindingsError, setGenFindingsError] = useState<string | null>(null);
  const [cfSeverityFilter, setCfSeverityFilter] = useState<string>('All');
  const [cfCategoryFilter, setCfCategoryFilter] = useState<string>('All');
  const [cfConfidenceFilter, setCfConfidenceFilter] = useState<string>('All');
  const [cfStatusFilter, setCfStatusFilter] = useState<string>('All');
  const [expandedCfIds, setExpandedCfIds] = useState<Record<string, boolean>>({});
  const [attackSurfaceData, setAttackSurfaceData] = useState<any>(null);
  const [isLoadingAttackSurface, setIsLoadingAttackSurface] = useState<boolean>(false);
  const [attackSurfaceError, setAttackSurfaceError] = useState<string | null>(null);
  const [evidenceCatalog, setEvidenceCatalog] = useState<any[]>([]);
  const [evidenceValidation, setEvidenceValidation] = useState<any>(null);
  const [enrichingFindingId, setEnrichingFindingId] = useState<string | null>(null);

  // Student answer inputs & status
  const [studentAnswer, setStudentAnswer] = useState<string>('');
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState<boolean>(false);
  const [lastEvaluation, setLastEvaluation] = useState<any>(null);

  // Progressive hint state
  const [isRequestingHint, setIsRequestingHint] = useState<boolean>(false);
  const [currentHint, setCurrentHint] = useState<string | null>(null);
  const [hintLevel, setHintLevel] = useState<number>(1);
  const [totalHints, setTotalHints] = useState<number>(3);

  // Evidence marking state
  const [isMarkingEvidence, setIsMarkingEvidence] = useState<boolean>(false);
  const [evidenceSuccessBanner, setEvidenceSuccessBanner] = useState<string | null>(null);

  // Deep tool execution state
  const [toolConsoleOutput, setToolConsoleOutput] = useState<{
    tool: string;
    command: string;
    stdout: string;
    stderr: string;
    exitCode: number;
  } | null>(null);

  // Deep answer state
  const [deepStudentAnswer, setDeepStudentAnswer] = useState<string>('');
  const [isSubmittingDeepAnswer, setIsSubmittingDeepAnswer] = useState<boolean>(false);
  const [deepEvaluation, setDeepEvaluation] = useState<any>(null);
  const [isMarkingDeepEvidence, setIsMarkingDeepEvidence] = useState<boolean>(false);
  const [selectedDeepIndex, setSelectedDeepIndex] = useState<number>(0);
  const [isAdvancingToAttack, setIsAdvancingToAttack] = useState<boolean>(false);

  // Attack scenario selection state
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('');
  const [isSubmittingAttack, setIsSubmittingAttack] = useState<boolean>(false);
  const [attackEvaluation, setAttackEvaluation] = useState<any>(null);

  // Report modal state
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [showIntegratedReportModal, setShowIntegratedReportModal] = useState<boolean>(false);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);

  // --------------------------------------------------------------------------
  // LOAD INVESTIGATION (PAGE LOAD & PERSISTENCE RESTORATION)
  // --------------------------------------------------------------------------
  const loadInvestigation = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      setError('');
      const data = await OsintService.getInvestigationById(id);
      setInvestigation(data);
      if ((data as any).osintCorrelation) setOsintCorrelation((data as any).osintCorrelation);
      if ((data as any).customRiskAssessment) setCustomRisk((data as any).customRiskAssessment);
      if ((data as any).generatedFindings?.findings) setCorrelatedFindingsList((data as any).generatedFindings.findings);
      if ((data as any).generatedFindings?.evidenceCatalog) setEvidenceCatalog((data as any).generatedFindings.evidenceCatalog);
      if ((data as any).generatedFindings?.evidenceValidation) setEvidenceValidation((data as any).generatedFindings.evidenceValidation);
      if ((data as any).attackSurfaceMap) setAttackSurfaceData((data as any).attackSurfaceMap);
      const savedLevel: 'beginner' | 'analyst' = (data as any).experienceLevel === 'analyst' ? 'analyst' : 'beginner';
      setExperienceLevel(savedLevel);
      if ((data as any).guidanceState?.activePath) {
        setGuidancePathData((data as any).guidanceState.activePath);
      }
      OsintService.getGuidancePath(id, savedLevel).then((gp) => setGuidancePathData(gp)).catch(() => {});

      // Restore hint state if attempts exist
      if (data.answerAttempts && data.answerAttempts.length > 0) {
        const last = data.answerAttempts[data.answerAttempts.length - 1];
        setLastEvaluation({
          status: last.status,
          feedback: last.aiResponse,
          hint: last.aiResponse,
          attemptNumber: last.attemptNumber,
        });
      }

      // Restore active deep tool output if available and set active deep target
      if (data.deepInvestigations && data.deepInvestigations.length > 0) {
        const inProgressIdx = data.deepInvestigations.findIndex((d: any) => d.status === 'in_progress');
        const activeIdx = inProgressIdx !== -1 ? inProgressIdx : 0;
        setSelectedDeepIndex(activeIdx);

        const activeDeep = data.deepInvestigations[activeIdx] || data.deepInvestigations.find((d: any) => d.toolExecution);
        if (activeDeep && activeDeep.toolExecution) {
          setToolConsoleOutput({
            tool: activeDeep.selectedTool || activeDeep.toolExecution.tool || 'tool',
            command: activeDeep.toolExecution.command || '',
            stdout: cleanTerminalOutput(activeDeep.toolExecution.stdout || ''),
            stderr: cleanTerminalOutput(activeDeep.toolExecution.stderr || ''),
            exitCode: activeDeep.toolExecution.exitCode ?? 0,
          });
        }
      }
    } catch (err: any) {
      console.error('Failed to load investigation:', err);
      setError(err.message || 'Failed to load investigation details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadInvestigation();
  }, [loadInvestigation]);

  // --------------------------------------------------------------------------
  // SUBMIT STUDENT ANSWER (RECON FINDING QUESTION)
  // --------------------------------------------------------------------------
  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!investigation || !studentAnswer.trim() || isSubmittingAnswer) return;

    try {
      setIsSubmittingAnswer(true);
      const res = await OsintService.submitInvestigationAnswer(investigation._id, studentAnswer.trim());
      if (res && res.evaluation) {
        setLastEvaluation(res.evaluation);
        setCurrentHint(res.evaluation.hint || null);
        if (res.investigation) {
          setInvestigation(res.investigation);
        }
        if (res.evaluation.status === 'CORRECT') {
          confetti({ particleCount: 50, spread: 60, origin: { y: 0.8 } });
        }
      }
    } catch (err: any) {
      console.error('Submit answer error:', err);
    } finally {
      setIsSubmittingAnswer(false);
    }
  };

  // --------------------------------------------------------------------------
  // REQUEST NEXT PROGRESSIVE HINT
  // --------------------------------------------------------------------------
  const handleRequestHint = async () => {
    if (!investigation || isRequestingHint) return;
    try {
      setIsRequestingHint(true);
      const res = await OsintService.requestInvestigationHint(investigation._id, hintLevel);
      if (res && res.hint) {
        setCurrentHint(res.hint);
        if (res.level) setHintLevel(res.level < (res.totalHints || 3) ? res.level + 1 : 1);
        if (res.totalHints) setTotalHints(res.totalHints);
      }
    } catch (err: any) {
      console.error('Hint error:', err);
    } finally {
      setIsRequestingHint(false);
    }
  };

  // --------------------------------------------------------------------------
  // SEND TO REPORT (FINALIZE & TRANSITION TO REPORTING & ANALYTICS)
  // --------------------------------------------------------------------------
  const handleSendToReport = async () => {
    if (!investigation) return;
    try {
      setIsFinalizing(true);
      const res = await OsintService.finalizeInvestigation(investigation._id);
      if (res && res.investigation) {
        setInvestigation(res.investigation);
      }
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      setTimeout(() => {
        navigate('/reports');
      }, 700);
    } catch (err: any) {
      console.error('Send to report error:', err);
      alert(err?.response?.data?.message || err?.message || 'Failed to send to report.');
    } finally {
      setIsFinalizing(false);
    }
  };

  // --------------------------------------------------------------------------
  const loadCorrelatedFindings = async (forceRegenerate = false) => {
    if (!investigation?._id) return;
    try {
      setIsLoadingGenFindings(true);
      setGenFindingsError(null);
      if (forceRegenerate) {
        const res = await OsintService.generateCorrelatedFindings(investigation._id);
        setCorrelatedFindingsList(res?.data?.findings || []);
        if (res?.data?.evidenceCatalog) setEvidenceCatalog(res.data.evidenceCatalog);
        if (res?.data?.evidenceValidation) setEvidenceValidation(res.data.evidenceValidation);
        if (res?.attackSurface) setAttackSurfaceData(res.attackSurface);
      } else {
        const list = await OsintService.getAdvancedCorrelatedFindings(investigation._id);
        setCorrelatedFindingsList(list);
        const evRes = await OsintService.getEvidenceLinks(investigation._id);
        if (evRes?.data) setEvidenceCatalog(evRes.data);
        if (evRes?.validation) setEvidenceValidation(evRes.validation);
      }
    } catch (err: any) {
      setGenFindingsError(err?.message || 'Failed to load correlated findings.');
    } finally {
      setIsLoadingGenFindings(false);
    }
  };

  const handleEnrichFindingAi = async (findingId: string) => {
    if (!investigation?._id || enrichingFindingId) return;
    try {
      setEnrichingFindingId(findingId);
      const res = await OsintService.explainCorrelatedFinding(investigation._id, findingId, true);
      if (res?.finding) {
        setCorrelatedFindingsList((prev) =>
          prev ? prev.map((f) => (f.findingId === findingId ? res.finding : f)) : prev
        );
      }
    } catch (err: any) {
      setGenFindingsError(err?.message || 'Failed to enrich finding explanation.');
    } finally {
      setEnrichingFindingId(null);
    }
  };

  const navigateToEvidenceOrigin = (sourceModule: string) => {
    const s = String(sourceModule || '').toLowerCase();
    if (s.includes('correlat')) {
      setActiveTab('correlation');
      if (!osintCorrelation && !isLoadingCorrelation) loadOsintCorrelation(false);
      return;
    }
    if (s.includes('risk')) {
      setActiveTab('risk');
      if (!customRisk && !isLoadingRisk) loadCustomRisk(false);
      return;
    }
    // Recon dossier on the left panel
    const el = document.getElementById('recon-dossier-panel');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const loadAttackSurface = async () => {
    if (!investigation?._id) return;
    try {
      setIsLoadingAttackSurface(true);
      setAttackSurfaceError(null);
      const data = await OsintService.getAttackSurfaceMap(investigation._id);
      setAttackSurfaceData(data);
    } catch (err: any) {
      setAttackSurfaceError(err?.message || 'Failed to load attack surface map.');
    } finally {
      setIsLoadingAttackSurface(false);
    }
  };

  const loadInvestigationGraph = async () => {
    if (!investigation?._id) return;
    try {
      setIsLoadingInvestigationGraph(true);
      setInvestigationGraphError(null);
      const data = await OsintService.getInvestigationGraph(investigation._id);
      setInvestigationGraphData(data);
    } catch (err: any) {
      setInvestigationGraphError(err?.message || 'Failed to load investigation graph.');
    } finally {
      setIsLoadingInvestigationGraph(false);
    }
  };

  const loadRelationships = async () => {
    if (!investigation?._id) return;
    try {
      setIsLoadingRelationships(true);
      setRelationshipsError(null);
      const data = await OsintService.getInvestigationRelationships(investigation._id);
      setRelationshipsData(data);
    } catch (err: any) {
      setRelationshipsError(err?.message || 'Failed to load investigation relationships.');
    } finally {
      setIsLoadingRelationships(false);
    }
  };

  const loadTimeline = async () => {
    if (!investigation?._id) return;
    try {
      setIsLoadingTimeline(true);
      setTimelineError(null);
      const data = await OsintService.getInvestigationTimeline(investigation._id);
      setTimelineData(data);
    } catch (err: any) {
      setTimelineError(err?.message || 'Failed to load investigation timeline.');
    } finally {
      setIsLoadingTimeline(false);
    }
  };

  const loadGuidancePath = async (modeOverride?: 'beginner' | 'analyst') => {
    if (!investigation?._id) return;
    try {
      setIsLoadingGuidancePath(true);
      setGuidancePathError(null);
      const data = await OsintService.getGuidancePath(investigation._id, modeOverride || experienceLevel);
      setGuidancePathData(data);
    } catch (err: any) {
      setGuidancePathError(err?.message || 'Failed to load guided investigation path.');
    } finally {
      setIsLoadingGuidancePath(false);
    }
  };

  const handleRefreshGuidancePath = async (useAi = false) => {
    if (!investigation?._id) return;
    try {
      setIsLoadingGuidancePath(true);
      setGuidancePathError(null);
      const data = await OsintService.refreshGuidancePath(investigation._id, useAi, experienceLevel);
      setGuidancePathData(data);
    } catch (err: any) {
      setGuidancePathError(err?.message || 'Failed to refresh guided path.');
    } finally {
      setIsLoadingGuidancePath(false);
    }
  };

  const handleRefreshRecommendations = async (useAi = true) => {
    if (!investigation?._id) return;
    try {
      setIsRefreshingRecs(true);
      setGuidancePathError(null);
      const rec = await OsintService.refreshGuidanceRecommendations(investigation._id, useAi, experienceLevel);
      setGuidancePathData((prev: any) =>
        prev ? { ...prev, nextStepRecommendations: rec } : prev
      );
    } catch (err: any) {
      setGuidancePathError(err?.message || 'Failed to refresh next-step recommendations.');
    } finally {
      setIsRefreshingRecs(false);
    }
  };

  const handleUpdateGuidanceStep = async (stepId: string, status: 'pending' | 'completed' | 'skipped') => {
    if (!investigation?._id) return;
    await OsintService.updateGuidanceStep(investigation._id, stepId, status);
    await loadGuidancePath();
  };

  const handleToggleExperienceMode = async (nextMode: 'beginner' | 'analyst') => {
    if (!investigation?._id || nextMode === experienceLevel || isUpdatingMode) return;
    try {
      setIsUpdatingMode(true);
      setModeFeedback(null);
      await OsintService.updateGuidanceMode(investigation._id, nextMode);
      setExperienceLevel(nextMode);
      setModeFeedback(`Switched to ${nextMode === 'beginner' ? 'Beginner' : 'Analyst'} Mode`);
      await loadGuidancePath(nextMode);
    } catch (err: any) {
      setModeFeedback(err?.message || 'Failed to switch mode.');
    } finally {
      setIsUpdatingMode(false);
    }
  };

  const navigateToGuidanceModule = (targetModule: string) => {
    const m = String(targetModule || '').toLowerCase();
    if (m.includes('recon')) {
      const el = document.getElementById('recon-dossier-panel');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (m.includes('correlation')) {
      setActiveTab('correlation');
      if (!osintCorrelation && !isLoadingCorrelation) loadOsintCorrelation(false);
      return;
    }
    if (m.includes('correlated findings') || m.includes('finding')) {
      setActiveTab('correlated-findings');
      if (correlatedFindingsList === null && !isLoadingGenFindings) loadCorrelatedFindings(false);
      return;
    }
    if (m.includes('evidence')) {
      setActiveTab('evidence');
      return;
    }
    if (m.includes('relationship')) {
      setActiveTab('relationships');
      if (!relationshipsData && !isLoadingRelationships) loadRelationships();
      return;
    }
    if (m.includes('graph')) {
      setActiveTab('investigation-graph');
      if (!investigationGraphData && !isLoadingInvestigationGraph) loadInvestigationGraph();
      return;
    }
    if (m.includes('attack')) {
      setActiveTab('attack-surface');
      if (!attackSurfaceData && !isLoadingAttackSurface) loadAttackSurface();
      return;
    }
    if (m.includes('risk')) {
      setActiveTab('risk');
      if (!customRisk && !isLoadingRisk) loadCustomRisk(false);
      return;
    }
    if (m.includes('timeline')) {
      setActiveTab('timeline');
      if (!timelineData && !isLoadingTimeline) loadTimeline();
    }
  };

  const handleReviewRelationship = async (relationshipId: string, action: 'Reviewed' | 'Disputed', note: string) => {
    if (!investigation?._id) return;
    const res = await OsintService.reviewInvestigationRelationship(investigation._id, relationshipId, action, note);
    if (res?.data) {
      setRelationshipsData((prev: any) =>
        prev
          ? {
              ...prev,
              relationships: (prev.relationships || []).map((r: any) =>
                r.id === relationshipId ? res.data : r
              ),
            }
          : prev
      );
      loadRelationships();
    }
  };

  const loadCustomRisk = async (forceReassess = false) => {
    if (!investigation?._id) return;
    try {
      setIsLoadingRisk(true);
      setRiskError(null);
      const data = forceReassess
        ? await OsintService.assessInvestigationRisk(investigation._id)
        : await OsintService.getCustomRiskAssessment(investigation._id);
      setCustomRisk(data);
    } catch (err: any) {
      setRiskError(err?.message || 'Failed to load custom risk assessment.');
    } finally {
      setIsLoadingRisk(false);
    }
  };

  const loadOsintCorrelation = async (forceRecompute = false) => {
    if (!investigation?._id) return;
    try {
      setIsLoadingCorrelation(true);
      setCorrelationError(null);
      const data = forceRecompute
        ? await OsintService.runOsintCorrelation(investigation._id)
        : await OsintService.getOsintCorrelations(investigation._id);
      setOsintCorrelation(data);
    } catch (err: any) {
      setCorrelationError(err?.message || 'Failed to load OSINT correlations.');
    } finally {
      setIsLoadingCorrelation(false);
    }
  };

  // MARK FINDING AS EVIDENCE (STUDENT EXPLICIT CONFIRMATION)
  // --------------------------------------------------------------------------
  const handleMarkEvidence = async () => {
    if (!investigation || isMarkingEvidence) return;
    try {
      setIsMarkingEvidence(true);
      const res = await OsintService.markInvestigationEvidence(investigation._id);
      if (res && res.investigation) {
        setInvestigation(res.investigation);
        setStudentAnswer('');
        setLastEvaluation(null);
        setCurrentHint(null);
        setEvidenceSuccessBanner('✓ Finding recorded into Official Evidence Dossier!');
        setTimeout(() => setEvidenceSuccessBanner(null), 4000);
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 } });
      }
    } catch (err: any) {
      console.error('Mark evidence error:', err);
    } finally {
      setIsMarkingEvidence(false);
    }
  };

  // --------------------------------------------------------------------------
  // SUBMIT DEEP INVESTIGATION ANSWER
  // --------------------------------------------------------------------------
  const handleSubmitDeepAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!investigation || !deepStudentAnswer.trim() || isSubmittingDeepAnswer) return;

    try {
      setIsSubmittingDeepAnswer(true);
      const activeDeepTarget = (investigation.deepInvestigations && investigation.deepInvestigations[selectedDeepIndex]) || investigation.deepInvestigations?.[0];
      const res = await OsintService.submitDeepInvestigationAnswer(
        investigation._id,
        deepStudentAnswer.trim(),
        activeDeepTarget?.findingId
      );
      if (res && res.evaluation) {
        setDeepEvaluation(res.evaluation);
        if (res.investigation) {
          setInvestigation(res.investigation);
        }
        if (res.evaluation.status === 'CORRECT') {
          confetti({ particleCount: 60, spread: 70, origin: { y: 0.8 } });
        }
      }
    } catch (err: any) {
      console.error('Submit deep answer error:', err);
    } finally {
      setIsSubmittingDeepAnswer(false);
    }
  };

  // --------------------------------------------------------------------------
  // MARK DEEP FINDING AS EVIDENCE
  // --------------------------------------------------------------------------
  const handleMarkDeepEvidence = async () => {
    if (!investigation || isMarkingDeepEvidence) return;
    try {
      setIsMarkingDeepEvidence(true);
      const activeDeepTarget = (investigation.deepInvestigations && investigation.deepInvestigations[selectedDeepIndex]) || investigation.deepInvestigations?.[0];
      const res = await OsintService.markDeepInvestigationEvidence(
        investigation._id,
        activeDeepTarget?.findingId
      );
      if (res && res.investigation) {
        setInvestigation(res.investigation);
        setDeepStudentAnswer('');
        setDeepEvaluation(null);
        setToolConsoleOutput(null);
        setEvidenceSuccessBanner('✓ Deep Tool Discovery verified and added to Evidence!');
        setTimeout(() => setEvidenceSuccessBanner(null), 4000);
        confetti({ particleCount: 90, spread: 80, origin: { y: 0.7 } });
      }
    } catch (err: any) {
      console.error('Mark deep evidence error:', err);
    } finally {
      setIsMarkingDeepEvidence(false);
    }
  };

  // --------------------------------------------------------------------------
  // ADVANCE TO ATTACK SCENARIO ANALYSIS
  // --------------------------------------------------------------------------
  const handleAdvanceToAttack = async () => {
    if (!investigation || isAdvancingToAttack) return;
    try {
      setIsAdvancingToAttack(true);
      const res = await OsintService.advanceToAttackAnalysis(investigation._id);
      if (res && res.investigation) {
        setInvestigation(res.investigation);
      }
    } catch (err: any) {
      console.error('Advance to attack analysis error:', err);
    } finally {
      setIsAdvancingToAttack(false);
    }
  };

  // --------------------------------------------------------------------------
  // SELECT ATTACK SCENARIO
  // --------------------------------------------------------------------------
  const handleSelectAttackScenario = async (scenarioId: string) => {
    if (!investigation || isSubmittingAttack) return;
    try {
      setIsSubmittingAttack(true);
      setSelectedScenarioId(scenarioId);
      const res = await OsintService.selectInvestigationAttackScenario(investigation._id, scenarioId);
      if (res && res.evaluation) {
        setAttackEvaluation(res.evaluation);
        if (res.investigation) {
          setInvestigation(res.investigation);
        }
        if (res.evaluation.isCorrect) {
          confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 } });
        }
      }
    } catch (err: any) {
      console.error('Attack selection error:', err);
    } finally {
      setIsSubmittingAttack(false);
    }
  };

  // --------------------------------------------------------------------------
  // FINALIZE INVESTIGATION & GENERATE REPORT
  // --------------------------------------------------------------------------
  const handleFinalizeWorkflow = async () => {
    if (!investigation || isFinalizing) return;
    try {
      setIsFinalizing(true);
      const res = await OsintService.finalizeInvestigationWorkflow(investigation._id);
      if (res && res.investigation) {
        setInvestigation(res.investigation);
        setShowReportModal(true);
        confetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
      }
    } catch (err: any) {
      console.error('Finalize workflow error:', err);
    } finally {
      setIsFinalizing(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-[#00ff99] font-mono text-xs">
        <Loader2 size={32} className="animate-spin" />
        <span>Initializing AI-Guided Investigation Workspace & Loading Stored Recon Evidence...</span>
      </div>
    );
  }

  if (error || !investigation) {
    return (
      <div className="p-8 font-mono text-center space-y-4">
        <div className="p-4 rounded-xl bg-red-950/20 border border-red-500/40 text-red-300 text-xs">
          {error || 'Investigation record could not be loaded.'}
        </div>
        <GlowButton variant="secondary" onClick={() => navigate('/recon')}>
          Back to Recon Engine
        </GlowButton>
      </div>
    );
  }

  // Derive workflow metrics
  const state = investigation.investigationState || 'RECON_ANALYSIS';
  const candidateFindings = investigation.candidateFindings || [];
  const currentFinding = candidateFindings[investigation.currentFindingIndex || 0];
  const evidenceList = investigation.evidence || [];
  const identifiedFindings = investigation.identifiedFindings || [];
  const deepInvestigations = investigation.deepInvestigations || [];
  const attackScenarios = investigation.attackScenarios || [];
  const riskAssessment = investigation.riskAssessment || null;
  const recon = investigation.reconData || {};
  const currentQuestionText = investigation.currentQuestion?.text || currentFinding?.question || 'Review the reconnaissance results carefully.';

  // Workflow Stage Calculation
  const isReconPhase = state === 'RECON_ANALYSIS' || state === 'FINDING_DISCOVERY' || state === 'ANSWER_VALIDATION' || state === 'HINT_REQUIRED' || state === 'EVIDENCE_COLLECTION';
  const isDeepPhase = state === 'DEEP_INVESTIGATION' || state === 'TOOL_SELECTION' || state === 'TOOL_EXECUTION' || state === 'DEEP_OUTPUT_ANALYSIS' || state === 'DEEP_FINDING_DISCOVERY';
  const isAttackPhase = state === 'ATTACK_ANALYSIS';
  const isRiskPhase = state === 'RISK_ASSESSMENT';
  const isCompletedPhase = state === 'FINAL_CONCLUSION' || state === 'REPORT_READY' || state === 'COMPLETED';

  // Active step index (0 to 6)
  const activeStep = isCompletedPhase ? 6 : isRiskPhase ? 5 : isAttackPhase ? 4 : isDeepPhase ? 3 : isReconPhase && evidenceList.length > 0 ? 1 : 0;
  const isInvestigationComplete = isCompletedPhase || Boolean(investigation.report) || Boolean(investigation.finalConclusion);

  return (
    <div className="space-y-6 font-mono">
      {/* ==================================================================== */}
      {/* 1. TOP HEADER BANNER                                                */}
      {/* ==================================================================== */}
      <div className="border-b border-[#00ff99]/20 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#00ff99] uppercase tracking-wider mb-1">
            <Shield size={16} />
            <span>AI-Guided Vulnerability Investigation Workflow</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white uppercase flex items-center gap-3">
            TARGET: <span className="text-[#00ff99]">{investigation.target}</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Investigation State: <strong className="text-[#7efeff]">{state.replace(/_/g, ' ')}</strong> • Progress: <strong className="text-[#00ff99]">{investigation.progress || 20}%</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-black/50 border border-white/15 p-0.5 text-[10px] font-mono">
            <button
              type="button"
              disabled={isUpdatingMode}
              onClick={() => handleToggleExperienceMode('beginner')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                experienceLevel === 'beginner'
                  ? 'bg-[#00ff99]/20 text-[#00ff99] font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Beginner Mode
            </button>
            <button
              type="button"
              disabled={isUpdatingMode}
              onClick={() => handleToggleExperienceMode('analyst')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                experienceLevel === 'analyst'
                  ? 'bg-[#7efeff]/20 text-[#7efeff] font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Analyst Mode
            </button>
          </div>
          {modeFeedback && (
            <span className="text-[10px] font-mono text-[#00ff99] px-2 py-0.5 rounded bg-emerald-950/40 border border-emerald-500/30">
              {modeFeedback}
            </span>
          )}
          <GlowButton
            variant="secondary"
            icon={<FileText size={14} />}
            onClick={() => setShowIntegratedReportModal(true)}
            className="!px-3.5 !py-2 text-xs"
          >
            Integrated Report
          </GlowButton>
          {investigation.report && (
            <GlowButton
              variant="secondary"
              icon={<FileText size={14} />}
              onClick={() => setShowReportModal(true)}
              className="!px-3.5 !py-2 text-xs"
            >
              View Report Preview
            </GlowButton>
          )}

          <button
            onClick={handleSendToReport}
            disabled={!isInvestigationComplete || isFinalizing}
            className={`px-3.5 py-2 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 transition-all ${
              isInvestigationComplete
                ? 'bg-[#00ff99]/20 hover:bg-[#00ff99]/30 text-[#00ff99] border-[#00ff99]/50 shadow-[0_0_12px_rgba(0,255,153,0.3)] cursor-pointer'
                : 'bg-black/30 border-white/10 text-slate-500 cursor-not-allowed opacity-60'
            }`}
            title={
              isInvestigationComplete
                ? 'Finalize and Send to Reporting & Analytics'
                : 'Complete all investigation stages to send report to Reporting & Analytics'
            }
          >
            {isFinalizing ? (
              <Loader2 size={14} className="animate-spin text-[#00ff99]" />
            ) : (
              <FileText size={14} className={isInvestigationComplete ? 'text-[#00ff99]' : 'text-slate-500'} />
            )}
            <span>{isFinalizing ? 'Sending...' : 'SEND TO REPORT'}</span>
          </button>

          <button
            onClick={loadInvestigation}
            className="p-2 rounded-lg bg-black/40 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition-all cursor-pointer"
            title="Refresh State"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* 1B. BEGINNER MODE GUIDANCE BANNER                                    */}
      {/* ==================================================================== */}
      {experienceLevel === 'beginner' && (
        <BeginnerModeBanner
          glossary={guidancePathData?.glossary || null}
          recommendedNextAction={guidancePathData?.adaptiveSummary?.recommendedNextAction || null}
          onOpenGuidedPath={() => {
            setActiveTab('guided-path');
            if (!guidancePathData && !isLoadingGuidancePath) loadGuidancePath('beginner');
          }}
          onExplainCommand={(toolName, command) =>
            OsintService.explainGuidanceCommand(investigation._id, toolName, command, false)
          }
        />
      )}

      {/* ==================================================================== */}
      {/* 2. INVESTIGATION PROGRESS STEPPER                                   */}
      {/* ==================================================================== */}
      <GlassCard glow="cyan" className="p-4 sm:p-5 border border-[#00ff99]/30">
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2 text-xs">
            <span className="text-[#00ff99] font-bold uppercase tracking-widest flex items-center gap-2">
              <Activity size={14} /> INVESTIGATION WORKFLOW PROGRESS
            </span>
            <span className="text-[#7efeff] font-bold">
              Stage {activeStep + 1} of 7 • {investigation.progress || 20}% Completed
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 pt-1 text-[11px]">
            {/* Step 1 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 0 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_10px_rgba(0,255,153,0.2)]' : activeStep > 0 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 1</span>
              <span className="font-bold flex items-center gap-1">
                {activeStep > 0 && <Check size={12} />} Recon Analysis
              </span>
            </div>

            {/* Step 2 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 1 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_10px_rgba(0,255,153,0.2)]' : activeStep > 1 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 2</span>
              <span className="font-bold flex items-center gap-1">
                {activeStep > 1 && <Check size={12} />} Findings ({identifiedFindings.length}/{candidateFindings.length || 3})
              </span>
            </div>

            {/* Step 3 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${evidenceList.length > 0 && activeStep < 3 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white' : activeStep >= 3 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 3</span>
              <span className="font-bold flex items-center gap-1">
                {evidenceList.length > 0 && <Check size={12} />} Evidence ({evidenceList.length})
              </span>
            </div>

            {/* Step 4 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 3 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_10px_rgba(0,255,153,0.2)]' : activeStep > 3 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 4</span>
              <span className="font-bold flex items-center gap-1">
                {activeStep > 3 && <Check size={12} />} Deep Investigation
              </span>
            </div>

            {/* Step 5 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 4 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_10px_rgba(0,255,153,0.2)]' : activeStep > 4 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 5</span>
              <span className="font-bold flex items-center gap-1">
                {activeStep > 4 && <Check size={12} />} Attack Analysis
              </span>
            </div>

            {/* Step 6 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 5 ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_10px_rgba(0,255,153,0.2)]' : activeStep > 5 ? 'bg-black/40 border-[#00ff99]/40 text-[#00ff99]' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 6</span>
              <span className="font-bold flex items-center gap-1">
                {activeStep > 5 && <Check size={12} />} Risk Assessment
              </span>
            </div>

            {/* Step 7 */}
            <div className={`p-2.5 rounded-lg border flex flex-col justify-between ${activeStep === 6 ? 'bg-[#00ff99]/20 border-[#00ff99] text-[#00ff99] shadow-[0_0_10px_rgba(0,255,153,0.3)] font-bold' : 'bg-black/20 border-white/10 text-slate-500'}`}>
              <span className="text-[10px] text-slate-400">Step 7</span>
              <span className="font-bold flex items-center gap-1">
                {isCompletedPhase && <Check size={12} />} Final Report
              </span>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Success Notification Banner */}
      {evidenceSuccessBanner && (
        <div className="p-3.5 rounded-xl bg-[#00ff99]/20 border border-[#00ff99]/50 text-xs text-[#00ff99] font-bold flex items-center gap-2 animate-bounce">
          <CheckCircle2 size={16} />
          <span>{evidenceSuccessBanner}</span>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 3. MAIN WORKSPACE GRID                                              */}
      {/* ==================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT COLUMN: ACTIVE WORKFLOW STAGE & AI MENTOR (2 COLS) */}
        <div className="lg:col-span-2 space-y-6">

          {/* ================================================================ */}
          {/* STAGE A: RECONNAISSANCE FINDINGS DISCOVERY                       */}
          {/* ================================================================ */}
          {/* ================================================================ */}
          {/* 1. REAL RECONNAISSANCE RESULTS (AUTHENTIC SCAN DOSSIER)          */}
          {/* ================================================================ */}
          <ReconnaissanceResultsViewer
            reconData={recon}
            target={investigation.target}
            activeFinding={currentFinding}
          />

          {/* ================================================================ */}
          {/* 2. AI INVESTIGATION MENTOR & GUIDED FINDING DISCOVERY            */}
          {/* ================================================================ */}
          {isReconPhase && (
            <GlassCard glow="emerald" className="p-6 border border-[#00ff99]/30 space-y-6">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00ff99]/15 border border-[#00ff99]/40 flex items-center justify-center text-[#00ff99] shadow-[0_0_12px_rgba(0,255,153,0.3)]">
                    <Bot size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white uppercase tracking-wider">
                      AI INVESTIGATION MENTOR
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Guided Finding Discovery • Finding {investigation.currentFindingIndex ? investigation.currentFindingIndex + 1 : 1} of {candidateFindings.length || 3}
                    </p>
                  </div>
                </div>

                <Badge variant="emerald" className="text-[10px]">
                  RECON PHASE
                </Badge>
              </div>

              {/* Mentor Question Box */}
              <div className="p-5 rounded-xl bg-black/60 border border-[#00ff99]/30 space-y-3">
                <div className="flex items-center gap-2 text-xs text-[#00ff99] font-bold uppercase tracking-wider">
                  <HelpCircle size={15} />
                  <span>INVESTIGATION QUESTION:</span>
                </div>
                <p className="text-sm text-slate-100 leading-relaxed font-sans sm:font-mono">
                  {currentQuestionText}
                </p>
              </div>

              {/* INDEPENDENT MENTOR PROGRESSIVE HINT CARD */}
              {currentHint && (
                <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/40 space-y-2 text-xs font-mono">
                  <div className="flex items-center justify-between text-amber-400 font-bold uppercase text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <Lightbulb size={14} className="text-amber-300" />
                      <span>AI Mentor Progressive Hint (Level {Math.max(1, hintLevel - 1)} of {totalHints})</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRequestHint}
                      disabled={isRequestingHint}
                      className="text-[10px] text-amber-200 underline hover:text-white cursor-pointer"
                    >
                      {isRequestingHint ? 'Loading next hint...' : 'Request Next Hint Level'}
                    </button>
                  </div>
                  <p className="text-slate-200 leading-relaxed bg-black/40 p-2.5 rounded-lg border border-amber-500/20">
                    {currentHint}
                  </p>
                </div>
              )}

              {/* Student Answer Input (Shown if not yet marked as evidence) */}
              {lastEvaluation?.status !== 'CORRECT' ? (
                <form onSubmit={handleSubmitAnswer} className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs text-slate-300 font-bold uppercase block">
                      Your Investigative Discovery:
                    </label>
                    <textarea
                      value={studentAnswer}
                      onChange={(e) => setStudentAnswer(e.target.value)}
                      placeholder="Inspect the Reconnaissance Results above and enter your finding (e.g. specific missing header or exposed rule)..."
                      rows={3}
                      className="w-full p-3.5 rounded-xl bg-black/70 border border-white/20 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#00ff99] transition-all resize-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <GlowButton
                      type="submit"
                      variant="primary"
                      disabled={isSubmittingAnswer || !studentAnswer.trim()}
                      icon={isSubmittingAnswer ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    >
                      {isSubmittingAnswer ? 'AI Evaluating...' : 'SUBMIT ANSWER'}
                    </GlowButton>

                    <button
                      type="button"
                      onClick={handleRequestHint}
                      disabled={isRequestingHint}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                    >
                      <Lightbulb size={14} />
                      <span>{isRequestingHint ? 'Loading Hint...' : 'REQUEST HINT'}</span>
                    </button>
                  </div>
                </form>
              ) : null}

              {/* FEEDBACK & HINT SYSTEM (WRONG / PARTIAL) */}
              {lastEvaluation && lastEvaluation.status !== 'CORRECT' && (
                <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/30 space-y-2 text-xs font-mono">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-amber-400 font-bold uppercase">
                      <AlertTriangle size={15} />
                      <span>
                        {lastEvaluation.status === 'PARTIALLY_CORRECT' ? '⚠ You are on the right track!' : '✕ Not quite.'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400">Attempt #{lastEvaluation.attemptNumber || 1}</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {lastEvaluation.feedback}
                  </p>
                  <div className="pt-2 flex items-center justify-between border-t border-amber-500/20 text-[11px]">
                    <span className="text-slate-400">Look at the Reconnaissance Results above carefully.</span>
                    <button
                      type="button"
                      onClick={handleRequestHint}
                      disabled={isRequestingHint}
                      className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                    >
                      <Lightbulb size={11} /> {isRequestingHint ? 'Loading...' : 'REQUEST HINT'}
                    </button>
                  </div>
                </div>
              )}

              {/* CORRECT ANSWER & EXPLANATION + [MARK AS EVIDENCE] */}
              {lastEvaluation?.status === 'CORRECT' && currentFinding && (
                <div className="p-5 rounded-xl bg-[#00ff99]/10 border border-[#00ff99]/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#00ff99] flex items-center gap-2">
                      <CheckCircle2 size={18} />
                      ✓ Correct Discovery
                    </span>
                    <Badge variant="emerald" className="text-[10px]">
                      {currentFinding.severity || 'Medium'} Severity
                    </Badge>
                  </div>

                  <div className="space-y-2 text-xs text-slate-200 leading-relaxed">
                    <h3 className="font-bold text-white text-sm">
                      {currentFinding.title}
                    </h3>
                    <p className="whitespace-pre-line text-slate-300 text-[11px]">
                      {lastEvaluation.explanation || currentFinding.explanation}
                    </p>
                  </div>

                  <div className="p-3 bg-black/40 rounded-lg border border-white/10 text-[11px] text-amber-300/90 space-y-1">
                    <strong className="text-white block uppercase text-[10px]">Important Security Limitation:</strong>
                    <span>{currentFinding.limitations || 'A missing defensive control represents a weakness in defensive depth, not an immediate confirmed exploit.'}</span>
                  </div>

                  {/* PROMINENT EXPLICIT EVIDENCE BUTTON */}
                  <div className="pt-2">
                    <GlowButton
                      variant="primary"
                      onClick={handleMarkEvidence}
                      disabled={isMarkingEvidence}
                      icon={isMarkingEvidence ? <Loader2 size={15} className="animate-spin" /> : <Database size={15} />}
                      className="w-full !py-3 text-xs uppercase tracking-wider font-bold shadow-[0_0_20px_rgba(0,255,153,0.3)]"
                    >
                      {isMarkingEvidence ? 'Recording Evidence...' : '[ MARK AS EVIDENCE ]'}
                    </GlowButton>
                  </div>
                </div>
              )}
            </GlassCard>
          )}

          {/* ================================================================ */}
          {/* STAGE B: DEEP INVESTIGATION (TOOL RECOMMENDATION & EXECUTION)    */}
          {/* ================================================================ */}
          {/* ================================================================ */}
          {/* STAGE B: DEEP INVESTIGATION (TOOL RECOMMENDATION & TERMINAL FLOW) */}
          {/* ================================================================ */}
          {isDeepPhase && (() => {
            // Each marked vulnerability from Stage 1 is an independently trackable target
            const deepTargets = (investigation.deepInvestigations && investigation.deepInvestigations.length > 0)
              ? investigation.deepInvestigations
              : (investigation.evidence || []).map((ev: any, idx: number) => ({
                  findingId: ev.findingId || ev.id || `vuln-${idx}`,
                  findingTitle: ev.title,
                  findingCategory: ev.category || 'General',
                  reason: `Deeper investigation into ${ev.title}`,
                  recommendedTools: [
                    { toolName: 'curl', category: 'HTTP Response Inspection', rationale: 'Inspect raw HTTP response headers directly.' },
                    { toolName: 'whatweb', category: 'Web Technology Profiling', rationale: 'Fingerprint web application stack and plugins.' },
                    { toolName: 'whois', category: 'Domain Intelligence', rationale: 'Query domain registration and infrastructure.' }
                  ],
                  selectedTool: '',
                  toolExecution: null,
                  toolExecutions: [],
                  candidateFindings: [],
                  status: 'pending'
                }));

            const targetIdx = Math.min(Math.max(0, selectedDeepIndex), Math.max(0, deepTargets.length - 1));
            const activeDeepTarget = deepTargets[targetIdx] || deepTargets[0];
            const activeFindingTitle = activeDeepTarget?.findingTitle || 'Investigative Target';
            const activeFindingId = activeDeepTarget?.findingId || '';

            // Tool executions for this target
            const activeExecution = toolConsoleOutput || activeDeepTarget?.toolExecution || null;
            const executionToolName = (activeExecution as any)?.tool || activeDeepTarget?.selectedTool || 'tool';

            const toolsToRecommend = activeDeepTarget?.recommendedTools && activeDeepTarget.recommendedTools.length > 0
              ? activeDeepTarget.recommendedTools
              : [
                  { toolName: 'curl', category: 'HTTP Response Inspection', rationale: 'Inspect raw HTTP response headers directly.' },
                  { toolName: 'whatweb', category: 'Web Technology Profiling', rationale: 'Fingerprint web application stack and plugins.' },
                  { toolName: 'whois', category: 'Domain Intelligence', rationale: 'Query domain registration and infrastructure.' }
                ];

            // Question strictly about the active tool output (preventing old Recon XFO leak)
            const currentDeepQuestionText = activeDeepTarget?.candidateFindings?.[0]?.question ||
              (investigation.investigationState === 'DEEP_FINDING_DISCOVERY' || investigation.investigationState === 'DEEP_OUTPUT_ANALYSIS'
                ? investigation.currentQuestion?.text
                : null);

            const hasCompletedTarget = activeDeepTarget?.status === 'completed' || (investigation.deepFindings || []).some((df: any) => df.findingId === activeFindingId || df.title?.includes(activeFindingTitle));
            const totalDeepEvidenceCount = (investigation.evidence || []).filter((e: any) => e.id?.startsWith('ev-deep')).length;

            return (
              <GlassCard glow="cyan" className="p-6 border border-[#7efeff]/30 space-y-6">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#7efeff]/15 border border-[#7efeff]/40 flex items-center justify-center text-[#7efeff] shadow-[0_0_12px_rgba(126,254,255,0.3)]">
                      <Terminal size={20} />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white uppercase tracking-wider font-mono">
                        STAGE 4: DEEP INVESTIGATION
                      </h2>
                      <p className="text-[11px] text-slate-400 font-mono">
                        Analyze Each Marked Vulnerability • Real CLI Execution • Evidence Verification
                      </p>
                    </div>
                  </div>

                  <Badge variant="cyan" className="text-[10px]">
                    PHASE 4: DEEP CLI
                  </Badge>
                </div>

                {/* VULNERABILITY TARGETS SELECTOR (SECTION 3 & 4 ARCHITECTURE) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                    <span className="uppercase font-bold text-[#7efeff] flex items-center gap-1.5">
                      <Crosshair size={13} /> MARKED VULNERABILITY TARGETS ({deepTargets.length}):
                    </span>
                    <span className="text-[11px]">Select target to investigate</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {deepTargets.map((targetItem: any, idx: number) => {
                      const isSelected = idx === targetIdx;
                      const isDone = targetItem.status === 'completed' || (investigation.deepFindings || []).some((df: any) => df.findingId === targetItem.findingId);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSelectedDeepIndex(idx);
                            setDeepEvaluation(null);
                            setDeepStudentAnswer('');
                            if (targetItem.toolExecution) {
                              setToolConsoleOutput({
                                tool: targetItem.selectedTool || targetItem.toolExecution.tool || 'tool',
                                command: targetItem.toolExecution.command || '',
                                stdout: cleanTerminalOutput(targetItem.toolExecution.stdout || ''),
                                stderr: cleanTerminalOutput(targetItem.toolExecution.stderr || ''),
                                exitCode: targetItem.toolExecution.exitCode ?? 0,
                              });
                            } else {
                              setToolConsoleOutput(null);
                            }
                          }}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer font-mono space-y-1 ${
                            isSelected
                              ? 'bg-[#7efeff]/15 border-[#7efeff] text-white shadow-[0_0_12px_rgba(126,254,255,0.2)]'
                              : isDone
                              ? 'bg-[#00ff99]/5 border-[#00ff99]/30 text-slate-300 hover:border-[#00ff99]/50'
                              : 'bg-black/40 border-white/10 text-slate-400 hover:border-white/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px]">
                            <span className="text-slate-400 uppercase font-bold">Target {idx + 1}</span>
                            {isDone ? (
                              <Badge variant="emerald" className="text-[9px]">VERIFIED</Badge>
                            ) : targetItem.status === 'in_progress' ? (
                              <Badge variant="cyan" className="text-[9px]">IN PROGRESS</Badge>
                            ) : (
                              <Badge variant="warning" className="text-[9px]">PENDING</Badge>
                            )}
                          </div>
                          <div className="text-xs font-bold text-white truncate">
                            {targetItem.findingTitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* ACTIVE VULNERABILITY CONTEXT DOSSIER */}
                <div className="p-4 bg-black/60 rounded-xl border border-white/10 space-y-2 font-mono">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 uppercase text-[10px] block">Active Vulnerability Under Investigation:</span>
                    <Badge variant="purple" className="text-[10px]">{activeDeepTarget?.findingCategory || 'Vulnerability'}</Badge>
                  </div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Shield size={16} className="text-[#00ff99]" />
                    {activeFindingTitle}
                  </h3>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {activeDeepTarget?.reason || 'The AI Mentor identified this weakness from initial reconnaissance. Execute the tailored tools below in the OSINT Terminal to investigate deeper.'}
                  </p>
                </div>

                {/* RECOMMENDED TOOLS FOR THIS VULNERABILITY */}
                <div className="space-y-3 font-mono">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#00ff99] uppercase flex items-center gap-1.5">
                      <Sparkles size={14} /> Tailored OSINT Tools for this Vulnerability:
                    </span>
                    <span className="text-[10px] text-slate-400">Only relevant tools recommended</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {toolsToRecommend.map((tool: any, idx: number) => (
                      <div
                        key={idx}
                        className="p-4 bg-black/60 rounded-xl border border-[#7efeff]/30 space-y-3 flex flex-col justify-between hover:border-[#7efeff]/60 transition-all shadow-[0_0_15px_rgba(126,254,255,0.08)]"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-white text-sm uppercase tracking-wider">{tool.toolName}</span>
                            <Badge variant="cyan" className="text-[10px]">{tool.category}</Badge>
                          </div>
                          <p className="text-slate-400 text-[11px] leading-relaxed">
                            {tool.rationale}
                          </p>
                        </div>

                        <div className="pt-2">
                          <GlowButton
                            variant="cyan"
                            onClick={() =>
                              navigate(
                                `/terminal?investigationId=${investigation._id}&tool=${encodeURIComponent(
                                  tool.toolName
                                )}&target=${encodeURIComponent(investigation.target)}&finding=${encodeURIComponent(
                                  activeFindingTitle
                                )}&findingId=${encodeURIComponent(activeFindingId)}`
                              )
                            }
                            icon={<Terminal size={13} />}
                            className="w-full !py-2.5 text-xs uppercase font-bold tracking-wider"
                          >
                            [ EXECUTE IN TERMINAL ]
                          </GlowButton>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* WHEN TOOL OUTPUT HAS BEEN TRANSFERRED FROM TERMINAL: DISPLAY REAL OUTPUT & AI QUESTION */}
                {activeExecution && (
                  <div className="space-y-5 font-mono pt-2">
                    {/* SECTION 4: DEEP INVESTIGATION OUTPUT */}
                    <div className="p-4 bg-black/90 rounded-xl border border-[#7efeff]/40 space-y-2.5 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span className="text-[#00ff99] font-bold uppercase flex items-center gap-1.5">
                            <Terminal size={14} /> DEEP INVESTIGATION OUTPUT // {executionToolName.toUpperCase()}
                          </span>
                          <Badge variant="cyan" className="text-[10px]">VERIFIED REAL CLI OUTPUT</Badge>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400">Command: <code className="text-[#7efeff]">{activeExecution.command}</code></span>
                          <span className="text-slate-400">Exit: {activeExecution.exitCode ?? 0}</span>
                        </div>
                      </div>

                      <pre className="text-slate-200 text-[11px] max-h-56 overflow-y-auto whitespace-pre-wrap p-3 bg-black/60 rounded-lg border border-white/5 leading-relaxed font-mono">
                        {cleanTerminalOutput(activeExecution.stdout || (activeExecution as any).rawOutput || activeExecution.stderr) || 'Command executed with 0 output.'}
                      </pre>

                      {/* Multiple tool executions history for this vulnerability (Architecture requirement 11) */}
                      {Array.isArray((activeDeepTarget as any)?.toolExecutions) && (activeDeepTarget as any).toolExecutions.length > 1 && (
                        <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-[10px] text-slate-400">
                          <span>Executed tools for this finding:</span>
                          {(activeDeepTarget as any).toolExecutions.map((exec: any, eIdx: number) => (
                            <button
                              key={eIdx}
                              type="button"
                              onClick={() => {
                                setToolConsoleOutput({
                                  tool: exec.tool || 'tool',
                                  command: exec.command || '',
                                  stdout: cleanTerminalOutput(exec.stdout || ''),
                                  stderr: cleanTerminalOutput(exec.stderr || ''),
                                  exitCode: exec.exitCode ?? 0,
                                });
                              }}
                              className="px-2 py-0.5 rounded bg-white/10 hover:bg-[#7efeff]/20 text-[#7efeff] border border-white/10 uppercase"
                            >
                              {exec.tool}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setToolConsoleOutput(null);
                            navigate(
                              `/terminal?investigationId=${investigation._id}&tool=${encodeURIComponent(
                                executionToolName
                              )}&target=${encodeURIComponent(investigation.target)}&finding=${encodeURIComponent(
                                activeFindingTitle
                              )}&findingId=${encodeURIComponent(activeFindingId)}`
                            );
                          }}
                          className="text-[11px] text-[#7efeff] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Terminal size={12} /> Run another tool in Terminal
                        </button>
                      </div>
                    </div>

                    {/* AI INVESTIGATION MENTOR (DEEP OUTPUT QUESTION) */}
                    <div className="p-5 rounded-xl bg-black/60 border border-[#7efeff]/30 space-y-4">
                      <div className="space-y-1">
                        <span className="text-xs text-[#7efeff] font-bold uppercase flex items-center gap-1.5">
                          <Bot size={15} /> AI INVESTIGATION MENTOR:
                        </span>
                        <p className="text-xs text-slate-100 leading-relaxed font-sans sm:font-mono">
                          {currentDeepQuestionText ||
                            `Review the ${executionToolName.toUpperCase()} output above carefully. What specific technical detail, version, date, or server attribute is revealed in the output?`}
                        </p>
                      </div>

                      {/* Progressive Hint Card if requested */}
                      {currentHint && (
                        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1 text-xs">
                          <span className="text-amber-300 font-bold uppercase flex items-center gap-1.5">
                            <Lightbulb size={14} /> AI MENTOR PROGRESSIVE HINT:
                          </span>
                          <p className="text-slate-200 text-[11px]">{currentHint}</p>
                        </div>
                      )}

                      {deepEvaluation?.status !== 'CORRECT' ? (
                        <form onSubmit={handleSubmitDeepAnswer} className="space-y-3">
                          <textarea
                            value={deepStudentAnswer}
                            onChange={(e) => setDeepStudentAnswer(e.target.value)}
                            placeholder="State the exact attribute, version, date, or response value identified from the output above..."
                            rows={3}
                            className="w-full p-3 rounded-xl bg-black/70 border border-white/20 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#7efeff] resize-none"
                          />

                          {deepEvaluation && deepEvaluation.status !== 'CORRECT' && (
                            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center justify-between">
                              <span>✕ Not quite. Look at the Deep Investigation Output above again.</span>
                              <button
                                type="button"
                                onClick={handleRequestHint}
                                disabled={isRequestingHint}
                                className="underline hover:text-white font-bold ml-2 text-xs cursor-pointer"
                              >
                                [ REQUEST HINT ]
                              </button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <GlowButton
                              type="submit"
                              variant="cyan"
                              disabled={isSubmittingDeepAnswer || !deepStudentAnswer.trim()}
                              icon={isSubmittingDeepAnswer ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                            >
                              {isSubmittingDeepAnswer ? 'Analyzing Output Answer...' : '[ SUBMIT ANSWER ]'}
                            </GlowButton>

                            <GlowButton
                              type="button"
                              variant="secondary"
                              onClick={handleRequestHint}
                              disabled={isRequestingHint}
                              icon={isRequestingHint ? <Loader2 size={13} className="animate-spin" /> : <Lightbulb size={13} />}
                            >
                              {isRequestingHint ? 'Requesting...' : '[ REQUEST HINT ]'}
                            </GlowButton>
                          </div>
                        </form>
                      ) : null}

                      {deepEvaluation?.status === 'CORRECT' && (
                        <div className="p-4 rounded-xl bg-[#00ff99]/15 border border-[#00ff99]/40 space-y-3">
                          <span className="text-xs font-bold text-[#00ff99] flex items-center gap-1.5 uppercase">
                            <CheckCircle2 size={16} /> ✓ Correct Deep Verification!
                          </span>
                          <div className="space-y-1 text-xs text-slate-200">
                            <span className="font-bold text-white text-[11px] uppercase block">Why this is a security-relevant finding:</span>
                            <p className="leading-relaxed">
                              {deepEvaluation.explanation || activeDeepTarget?.candidateFindings?.[0]?.explanation || 'You accurately correlated the active CLI output with the target surface.'}
                            </p>
                          </div>
                          <GlowButton
                            variant="primary"
                            onClick={handleMarkDeepEvidence}
                            disabled={isMarkingDeepEvidence}
                            icon={isMarkingDeepEvidence ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                            className="w-full !py-2.5 text-xs uppercase font-bold tracking-wider"
                          >
                            {isMarkingDeepEvidence ? 'Recording Evidence...' : '[ MARK AS EVIDENCE ]'}
                          </GlowButton>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* POST-EVIDENCE COMPLETION CONTROLS (ADVANCE OR RUN MORE TOOLS) */}
                {hasCompletedTarget && (
                  <div className="p-4 bg-[#00ff99]/10 border border-[#00ff99]/30 rounded-xl space-y-3 font-mono">
                    <div className="flex items-center gap-2 text-xs text-[#00ff99] font-bold uppercase">
                      <CheckCircle2 size={16} />
                      <span>Evidence verified and recorded for target: {activeFindingTitle}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {targetIdx < deepTargets.length - 1 && (
                        <GlowButton
                          variant="secondary"
                          onClick={() => {
                            setSelectedDeepIndex(targetIdx + 1);
                            setToolConsoleOutput(null);
                            setDeepEvaluation(null);
                          }}
                          icon={<ArrowRight size={14} />}
                          className="!py-2 text-xs"
                        >
                          Investigate Next Target ({deepTargets[targetIdx + 1]?.findingTitle?.slice(0, 25)}...)
                        </GlowButton>
                      )}

                      {totalDeepEvidenceCount > 0 && (
                        <GlowButton
                          variant="primary"
                          onClick={handleAdvanceToAttack}
                          disabled={isAdvancingToAttack}
                          icon={isAdvancingToAttack ? <Loader2 size={14} className="animate-spin" /> : <Crosshair size={14} />}
                          className="!py-2 text-xs uppercase font-bold shadow-[0_0_15px_rgba(0,255,153,0.3)]"
                        >
                          {isAdvancingToAttack ? 'Advancing...' : '[ PROCEED TO ATTACK SCENARIO ANALYSIS ]'}
                        </GlowButton>
                      )}
                    </div>
                  </div>
                )}
              </GlassCard>
            );
          })()}

          {/* ================================================================ */}
          {/* STAGE C: ATTACK SCENARIO ANALYSIS                                */}
          {/* ================================================================ */}
          {isAttackPhase && (
            <GlassCard glow="cyan" className="p-6 border border-cyan-500/30 space-y-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                    <Crosshair size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white uppercase tracking-wider">
                      ATTACK SCENARIO ANALYSIS
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Hypothesis Mapping Grounded in Collected Evidence
                    </p>
                  </div>
                </div>
                <Badge variant="cyan" className="text-[10px]">PHASE 5</Badge>
              </div>

              <div className="p-4 bg-black/60 rounded-xl border border-white/10 text-xs text-slate-200 leading-relaxed">
                <p>
                  <strong className="text-[#00ff99]">AI Mentor Question: </strong>
                  "Based on the {evidenceList.length} evidence items you collected (including missing defensive controls and information disclosure), which potential attack scenario is directly supported and should be investigated next?"
                </p>
              </div>

              {/* Attack Scenarios Options */}
              <div className="space-y-3">
                {attackScenarios.map((scenario: any, idx: number) => {
                  const isSelected = selectedScenarioId === scenario.id;
                  return (
                    <div
                      key={idx}
                      onClick={() => handleSelectAttackScenario(scenario.id)}
                      className={`p-4 rounded-xl border text-xs cursor-pointer transition-all space-y-1.5 ${
                        isSelected
                          ? 'bg-[#00ff99]/15 border-[#00ff99] text-white shadow-[0_0_15px_rgba(0,255,153,0.2)]'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/30 hover:bg-white/[0.02]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-sm flex items-center gap-2">
                          <span className="text-[#00ff99]">{String.fromCharCode(65 + idx)}.</span>
                          {scenario.title}
                        </span>
                        {isSelected && <Badge variant="emerald">SELECTED</Badge>}
                      </div>
                      <p className="text-slate-300 text-[11px] leading-relaxed">
                        {scenario.description}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Attack Evaluation Feedback */}
              {attackEvaluation && (
                <div className={`p-4 rounded-xl border space-y-2 text-xs ${
                  attackEvaluation.isCorrect
                    ? 'bg-[#00ff99]/10 border-[#00ff99]/40 text-slate-200'
                    : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
                }`}>
                  <div className="flex items-center gap-2 font-bold uppercase">
                    {attackEvaluation.isCorrect ? <CheckCircle2 size={16} className="text-[#00ff99]" /> : <AlertTriangle size={16} className="text-amber-400" />}
                    <span>{attackEvaluation.feedback}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-300">
                    {attackEvaluation.explanation}
                  </p>

                  {attackEvaluation.isCorrect && (
                    <div className="pt-2">
                      <GlowButton
                        variant="primary"
                        onClick={() => {
                          setInvestigation(prev => prev ? { ...prev, investigationState: 'RISK_ASSESSMENT', currentStage: 'RISK_ASSESSMENT' } : null);
                        }}
                        icon={<ArrowRight size={14} />}
                        className="w-full !py-2.5 text-xs font-bold uppercase"
                      >
                        PROCEED TO RISK ASSESSMENT
                      </GlowButton>
                    </div>
                  )}
                </div>
              )}
            </GlassCard>
          )}

          {/* ================================================================ */}
          {/* STAGE D: RISK ASSESSMENT & VISUAL RISK GRAPH                    */}
          {/* ================================================================ */}
          {(isRiskPhase || isCompletedPhase) && (
            <GlassCard glow="emerald" className="p-6 border border-[#00ff99]/30 space-y-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00ff99]/15 border border-[#00ff99]/40 flex items-center justify-center text-[#00ff99]">
                    <Activity size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white uppercase tracking-wider">
                      EVALUATED RISK POSTURE & SEVERITY DISTRIBUTION
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Grounded Quantitative Score Derived from Verified Findings
                    </p>
                  </div>
                </div>

                <Badge variant={riskAssessment?.overallRisk === 'CRITICAL' ? 'danger' : riskAssessment?.overallRisk === 'HIGH' ? 'purple' : 'cyan'}>
                  {riskAssessment?.overallRisk || 'MEDIUM'} RISK
                </Badge>
              </div>

              {/* Risk Summary Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 bg-black/40 rounded-xl border border-white/10 text-center space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Risk Score</span>
                  <div className="text-3xl font-black text-[#00ff99]">
                    {riskAssessment?.riskScore || 50}/100
                  </div>
                </div>

                <div className="p-4 bg-black/40 rounded-xl border border-white/10 text-center space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Evidence Collected</span>
                  <div className="text-3xl font-black text-[#7efeff]">
                    {evidenceList.length}
                  </div>
                </div>

                <div className="p-4 bg-black/40 rounded-xl border border-white/10 text-center space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Investigation Confidence</span>
                  <div className="text-sm font-bold text-white mt-2">
                    HIGH (Real Data)
                  </div>
                </div>
              </div>

              {/* Visual Severity Distribution Bar Graph */}
              <div className="p-4 bg-black/50 rounded-xl border border-white/10 space-y-3">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Finding Severity Distribution Graph:
                </span>

                <div className="space-y-2 font-mono text-[11px]">
                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-rose-400 font-bold">Critical Severity: {riskAssessment?.severityDistribution?.critical || 0}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-rose-500 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (riskAssessment?.severityDistribution?.critical || 0) * 30)}%` }} />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-amber-400 font-bold">High Severity: {riskAssessment?.severityDistribution?.high || 1}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-amber-400 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (riskAssessment?.severityDistribution?.high || 1) * 35)}%` }} />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-cyan-400 font-bold">Medium Severity: {riskAssessment?.severityDistribution?.medium || 2}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-cyan-400 h-full rounded-full transition-all" style={{ width: `${Math.min(100, (riskAssessment?.severityDistribution?.medium || 2) * 35)}%` }} />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-[#00ff99] font-bold">Low Severity & Informational: {(riskAssessment?.severityDistribution?.low || 1) + (riskAssessment?.severityDistribution?.info || 1)}</span>
                    </div>
                    <div className="w-full bg-white/10 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-[#00ff99] h-full rounded-full transition-all" style={{ width: `${Math.min(100, ((riskAssessment?.severityDistribution?.low || 1) + (riskAssessment?.severityDistribution?.info || 1)) * 30)}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Action to Compile Final Report */}
              {!isCompletedPhase && (
                <div className="pt-2">
                  <GlowButton
                    variant="primary"
                    onClick={handleFinalizeWorkflow}
                    disabled={isFinalizing}
                    icon={isFinalizing ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                    className="w-full !py-3 text-xs uppercase font-bold shadow-[0_0_20px_rgba(0,255,153,0.3)]"
                  >
                    {isFinalizing ? 'Compiling Final Report...' : 'COMPILE OFFICIAL CYBER INVESTIGATION REPORT'}
                  </GlowButton>
                </div>
              )}
            </GlassCard>
          )}

          {/* ================================================================ */}
          {/* STAGE E: FINAL AI CONCLUSION & REPORT READINESS                  */}
          {/* ================================================================ */}
          {isCompletedPhase && (
            <GlassCard glow="cyan" className="p-6 border border-[#00ff99]/40 space-y-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#00ff99]/20 border border-[#00ff99]/50 flex items-center justify-center text-[#00ff99]">
                    <CheckCircle2 size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white uppercase tracking-wider">
                      INVESTIGATION CONCLUDED
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      All Objectives Verified • Official Cybersecurity Report Ready
                    </p>
                  </div>
                </div>

                <Badge variant="emerald">COMPLETED</Badge>
              </div>

              {/* Final Conclusion Box */}
              <div className="p-4 bg-black/60 rounded-xl border border-white/10 space-y-2 text-xs text-slate-200 leading-relaxed">
                <span className="text-[10px] text-[#00ff99] uppercase font-bold flex items-center gap-1.5">
                  <Bot size={14} /> AI Investigation Conclusion
                </span>
                <p>
                  {investigation.finalConclusion?.executiveSummary || investigation.finalConclusion?.summary || 'Investigation successfully concluded with verified findings across DNS, SSL, and Web Application surfaces.'}
                </p>
              </div>

              {/* Primary Report Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <GlowButton
                  variant="secondary"
                  onClick={() => setShowReportModal(true)}
                  icon={<FileText size={15} />}
                  className="w-full !py-3 text-xs uppercase font-bold"
                >
                  VIEW REPORT PREVIEW
                </GlowButton>

                <GlowButton
                  variant="primary"
                  onClick={handleSendToReport}
                  disabled={isFinalizing}
                  icon={isFinalizing ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
                  className="w-full !py-3 text-xs uppercase font-bold shadow-[0_0_20px_rgba(0,255,153,0.3)]"
                >
                  {isFinalizing ? 'Sending to Report...' : 'SEND TO REPORT'}
                </GlowButton>
              </div>
            </GlassCard>
          )}

        </div>

        {/* ================================================================== */}
        {/* RIGHT COLUMN: INTERACTIVE TABS (FINDINGS / EVIDENCE / TOOLS / TIMELINE) */}
        {/* ================================================================== */}
        <div className="space-y-4">
          <GlassCard glow="cyan" className="p-4 border border-white/10 space-y-4">
            {/* Tab Selector Buttons */}
            <div className="flex flex-wrap gap-1 border-b border-white/10 pb-3 text-[10px]">
              <button
                onClick={() => setActiveTab('findings')}
                className={`py-1.5 px-1 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'findings'
                    ? 'bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                FINDINGS ({identifiedFindings.length})
              </button>

              <button
                onClick={() => setActiveTab('evidence')}
                className={`py-1.5 px-1 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'evidence'
                    ? 'bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                EVIDENCE ({evidenceList.length})
              </button>

              <button
                onClick={() => setActiveTab('tools')}
                className={`py-1.5 px-1 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'tools'
                    ? 'bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                TOOLS ({investigation.toolExecutions?.length || 0})
              </button>

              <button
                onClick={() => {
                  setActiveTab('timeline');
                  if (!timelineData && !isLoadingTimeline) {
                    loadTimeline();
                  }
                }}
                className={`py-1.5 px-1 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'timeline'
                    ? 'bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                TIMELINE
              </button>

              <button
                onClick={() => {
                  setActiveTab('correlation');
                  if (!osintCorrelation && !isLoadingCorrelation) {
                    loadOsintCorrelation(false);
                  }
                }}
                className={`py-1.5 px-1 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'correlation'
                    ? 'bg-[#7efeff]/20 text-[#7efeff] border border-[#7efeff]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                OSINT CORRELATION
              </button>

              <button
                onClick={() => {
                  setActiveTab('risk');
                  if (!customRisk && !isLoadingRisk) {
                    loadCustomRisk(false);
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'risk'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                RISK ASSESSMENT
              </button>

              <button
                onClick={() => {
                  setActiveTab('correlated-findings');
                  if (correlatedFindingsList === null && !isLoadingGenFindings) {
                    loadCorrelatedFindings(false);
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'correlated-findings'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                CORRELATED FINDINGS
              </button>

              <button
                onClick={() => {
                  setActiveTab('attack-surface');
                  if (!attackSurfaceData && !isLoadingAttackSurface) {
                    loadAttackSurface();
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'attack-surface'
                    ? 'bg-cyan-500/20 text-[#7efeff] border border-[#7efeff]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                ATTACK SURFACE
              </button>

              <button
                onClick={() => {
                  setActiveTab('investigation-graph');
                  if (!investigationGraphData && !isLoadingInvestigationGraph) {
                    loadInvestigationGraph();
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'investigation-graph'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                INVESTIGATION GRAPH
              </button>

              <button
                onClick={() => {
                  setActiveTab('relationships');
                  if (!relationshipsData && !isLoadingRelationships) {
                    loadRelationships();
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'relationships'
                    ? 'bg-cyan-500/20 text-[#7efeff] border border-[#7efeff]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                RELATIONSHIPS
              </button>

              <button
                onClick={() => setActiveTab('mitre-attack')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'mitre-attack'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                MITRE ATT&CK
              </button>

              <button
                onClick={() => setActiveTab('semantic-search')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'semantic-search'
                    ? 'bg-cyan-500/20 text-[#7efeff] border border-[#7efeff]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                SEMANTIC SEARCH
              </button>

              <button
                onClick={() => setActiveTab('second-opinion')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'second-opinion'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                SECOND OPINION
              </button>

              <button
                onClick={() => setActiveTab('entity-clusters')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'entity-clusters'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                ENTITY CLUSTERING
              </button>

              <button
                onClick={() => setActiveTab('unified-intelligence')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'unified-intelligence'
                    ? 'bg-emerald-500/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                UNIFIED INTELLIGENCE
              </button>

              <button
                onClick={() => setActiveTab('quantum-security')}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'quantum-security'
                    ? 'bg-cyan-500/20 text-[#7efeff] border border-[#7efeff]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                QUANTUM SECURITY
              </button>

              <button
                onClick={() => {
                  setActiveTab('guided-path');
                  if (!isLoadingGuidancePath) {
                    loadGuidancePath();
                  }
                }}
                className={`py-1.5 px-2 rounded text-center transition-all cursor-pointer font-bold ${
                  activeTab === 'guided-path'
                    ? 'bg-[#00ff99]/20 text-[#00ff99] border border-[#00ff99]/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                GUIDED PATH
              </button>
            </div>

            {/* TAB CONTENT: FINDINGS */}
            {activeTab === 'findings' && (
              <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1 text-xs">
                {candidateFindings.map((cf, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border space-y-1.5 ${
                      cf.status === 'discovered'
                        ? 'bg-black/50 border-[#00ff99]/40'
                        : cf.status === 'active'
                        ? 'bg-black/60 border-[#7efeff]/50'
                        : 'bg-black/30 border-white/5 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-[11px] truncate">{cf.title}</span>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                        cf.severity === 'Critical' ? 'bg-rose-500/20 text-rose-300' :
                        cf.severity === 'High' ? 'bg-amber-500/20 text-amber-300' :
                        'bg-cyan-500/20 text-cyan-300'
                      }`}>
                        {cf.severity}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 line-clamp-2">{cf.description}</p>
                    <span className="text-[9px] text-[#00ff99] block">
                      Status: {cf.status === 'discovered' ? '✓ Identified & Collected' : cf.status === 'active' ? 'Active Question' : 'Pending Discovery'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* TAB CONTENT: EVIDENCE */}
            {activeTab === 'evidence' && (
              <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1 text-xs">
                {evidenceList.length === 0 ? (
                  <div className="p-4 text-center text-slate-500 text-[11px] italic">
                    No student-marked evidence collected yet. Answer mentor questions and click [ MARK AS EVIDENCE ].
                  </div>
                ) : (
                  evidenceList.map((ev, idx) => (
                    <div key={idx} className="p-3 bg-black/60 rounded-lg border border-[#00ff99]/30 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-[11px]">{ev.title}</span>
                        <span className="text-[9px] text-[#00ff99] font-bold">E-{idx + 1}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">Source: {ev.source}</div>
                      <p className="text-[10px] text-slate-300 leading-relaxed">{ev.description}</p>
                      <div className="text-[9px] text-slate-500 pt-1">
                        Discovered by: {ev.discoveredBy || 'Student'}
                      </div>
                    </div>
                  ))
                )}

                {evidenceCatalog.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-[#7efeff] font-bold uppercase">Linked OSINT Evidence ({evidenceCatalog.length})</span>
                      {evidenceValidation && (
                        <span className={evidenceValidation.isIntegrityValid ? 'text-emerald-400' : 'text-amber-300'}>
                          {evidenceValidation.isIntegrityValid ? 'Integrity Verified' : `${evidenceValidation.brokenReferenceCount + evidenceValidation.missingReferenceCount} Link Issue(s)`}
                        </span>
                      )}
                    </div>
                    {evidenceCatalog.slice(0, 15).map((ev: any) => (
                      <div key={ev.evidenceId} className="p-2.5 bg-black/40 rounded border border-white/10 space-y-1 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7efeff] font-semibold">{ev.sourceModule}</span>
                          <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-emerald-300">
                            {ev.verificationStatus} • {ev.confidence}%
                          </span>
                        </div>
                        <div className="text-slate-200 font-mono text-[9px] break-all">{ev.description}</div>
                        <div className="flex items-center justify-between text-[9px] text-slate-400">
                          <span>Linked Findings: {ev.findingIds?.length || 1} ({ev.relationshipType})</span>
                          <button
                            type="button"
                            onClick={() => navigateToEvidenceOrigin(ev.sourceModule)}
                            className="text-[#00ff99] hover:underline cursor-pointer"
                          >
                            View Original Evidence →
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT: TOOLS */}
            {activeTab === 'tools' && (
              <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1 text-xs">
                {deepInvestigations.length > 0 && (
                  <div className="p-2.5 bg-black/50 rounded-lg border border-[#7efeff]/20 space-y-1 mb-2 font-mono text-[10px]">
                    <div className="text-[#7efeff] font-bold uppercase">Deep Investigations ({deepInvestigations.length})</div>
                    {deepInvestigations.map((di, idx) => (
                      <div key={idx} className="flex items-center justify-between text-slate-300">
                        <span className="truncate">{di.findingTitle}</span>
                        <span className="text-[#00ff99] font-bold">{di.recommendedTools?.join(', ') || 'Tools'}</span>
                      </div>
                    ))}
                  </div>
                )}
                {(!investigation.toolExecutions || investigation.toolExecutions.length === 0) ? (
                  <div className="p-4 text-center text-slate-500 text-[11px] italic">
                    No CLI tools executed yet. Advance to Deep Investigation to run WhatWeb, Dig, and Curl.
                  </div>
                ) : (
                  investigation.toolExecutions.map((t: any, idx: number) => (
                    <div key={idx} className="p-3 bg-black/70 rounded-lg border border-white/10 space-y-1 font-mono text-[11px]">
                      <div className="flex items-center justify-between text-[#00ff99] font-bold">
                        <span>{t.tool?.toUpperCase()}</span>
                        <span className="text-[9px] text-slate-400">Exit: {t.exitCode ?? 0}</span>
                      </div>
                      <div className="text-slate-300 text-[10px] truncate">{t.command}</div>
                      <pre className="text-[9px] text-slate-400 max-h-20 overflow-y-auto p-1 bg-black/40 rounded">
                        {cleanTerminalOutput(t.stdout || t.rawOutput)?.slice(0, 300) || 'Success'}
                      </pre>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB CONTENT: TIMELINE */}
            {activeTab === 'timeline' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1 text-xs">
                {timelineError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {timelineError}
                  </div>
                )}
                <InvestigationTimeline
                  data={timelineData}
                  isLoading={isLoadingTimeline}
                  onRefresh={loadTimeline}
                  onNavigateFinding={() => {
                    setActiveTab('correlated-findings');
                    if (correlatedFindingsList === null && !isLoadingGenFindings) loadCorrelatedFindings(false);
                  }}
                  onNavigateEvidence={() => setActiveTab('evidence')}
                  onNavigateGraph={() => {
                    setActiveTab('investigation-graph');
                    if (!investigationGraphData && !isLoadingInvestigationGraph) loadInvestigationGraph();
                  }}
                />
              </div>
            )}

            {/* TAB CONTENT: OSINT CORRELATION */}
            {activeTab === 'correlation' && (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-[#7efeff] font-bold">
                    OSINT Entity & Relationship Correlation
                  </span>
                  <button
                    type="button"
                    onClick={() => loadOsintCorrelation(true)}
                    disabled={isLoadingCorrelation}
                    className="text-[10px] px-2 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 disabled:opacity-50 cursor-pointer"
                  >
                    {isLoadingCorrelation ? 'Correlating...' : 'Re-run Correlation'}
                  </button>
                </div>

                {correlationError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {correlationError}
                  </div>
                )}

                {isLoadingCorrelation && !osintCorrelation && (
                  <div className="py-8 text-center text-slate-400 font-mono text-[11px]">
                    Extracting entities and building evidence-backed relationships...
                  </div>
                )}

                {!isLoadingCorrelation && osintCorrelation && (
                  <>
                    {/* Summary Metrics */}
                    <div className="grid grid-cols-3 gap-2 text-center font-mono">
                      <div className="p-2 rounded bg-black/40 border border-white/10">
                        <div className="text-sm font-bold text-white">{osintCorrelation.summary?.entityCount ?? 0}</div>
                        <div className="text-[10px] text-slate-400">Entities</div>
                      </div>
                      <div className="p-2 rounded bg-black/40 border border-white/10">
                        <div className="text-sm font-bold text-[#7efeff]">{osintCorrelation.summary?.relationshipCount ?? 0}</div>
                        <div className="text-[10px] text-slate-400">Relationships</div>
                      </div>
                      <div className="p-2 rounded bg-black/40 border border-white/10">
                        <div className="text-sm font-bold text-[#00ff99]">{osintCorrelation.summary?.correlatedFindingCount ?? 0}</div>
                        <div className="text-[10px] text-slate-400">Correlated Findings</div>
                      </div>
                    </div>

                    {/* Entity Categories */}
                    {osintCorrelation.summary?.entityCategories && (
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(osintCorrelation.summary.entityCategories).map(([cat, count]: [string, any]) => (
                          <span key={cat} className="text-[10px] px-2 py-0.5 rounded bg-black/50 border border-white/10 text-slate-300 font-mono">
                            {cat}: {count}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Correlated Findings */}
                    {Array.isArray(osintCorrelation.correlatedFindings) && osintCorrelation.correlatedFindings.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Correlated Findings</div>
                        {osintCorrelation.correlatedFindings.map((cf: any) => (
                          <div key={cf.id} className="p-2.5 rounded bg-black/40 border border-[#00ff99]/30 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-bold text-white text-[11px]">{cf.title}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 shrink-0">
                                {cf.confidence}% ({cf.confidenceLabel})
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300">{cf.description}</p>
                            <div className="text-[10px] text-slate-400">
                              Sources: {(cf.sourceModules || []).join(', ')}
                            </div>
                            {cf.limitations && (
                              <div className="text-[10px] text-amber-300/80">
                                Note: {cf.limitations}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Relationships */}
                    {Array.isArray(osintCorrelation.relationships) && osintCorrelation.relationships.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase text-slate-400">
                          Relationships ({osintCorrelation.relationships.length})
                        </div>
                        {osintCorrelation.relationships.map((rel: any) => {
                          const isExp = Boolean(expandedRelIds[rel.id]);
                          return (
                            <div key={rel.id} className="p-2 rounded bg-black/40 border border-white/10 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-slate-200 break-all">
                                  <span className="text-white font-semibold">{rel.sourceValue}</span>{' '}
                                  <span className="text-[#7efeff]">[{rel.type}]</span>{' '}
                                  <span className="text-[#00ff99] font-semibold">{rel.targetValue}</span>
                                </span>
                                <span className="text-[10px] text-cyan-300 font-mono shrink-0">
                                  {rel.confidence}%
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-slate-400">
                                <span>{(rel.evidenceSources || []).join(', ')}</span>
                                <button
                                  type="button"
                                  onClick={() => setExpandedRelIds((prev) => ({ ...prev, [rel.id]: !prev[rel.id] }))}
                                  className="text-[#7efeff] hover:underline cursor-pointer"
                                >
                                  {isExp ? 'Hide Details ▲' : 'Details ▼'}
                                </button>
                              </div>
                              {isExp && (
                                <div className="pt-1.5 mt-1 border-t border-white/10 space-y-1 text-[10px] text-slate-300">
                                  <div><span className="text-slate-400">Confidence:</span> {rel.confidence}% ({rel.confidenceLabel})</div>
                                  <div><span className="text-slate-400">Explanation:</span> {rel.explanation}</div>
                                  <div><span className="text-slate-400">Evidence:</span> {(rel.evidences || []).join(' ; ')}</div>
                                  {rel.limitations && (
                                    <div className="text-amber-300/80"><span className="text-slate-400">Limitations:</span> {rel.limitations}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-6 text-center text-slate-500 text-[11px]">
                        No OSINT relationships extracted from current investigation data.
                      </div>
                    )}
                  </>
                )}

                {investigation?._id && (
                  <MultiToolCorrelationPanel
                    investigationId={investigation._id}
                    onNavigateToFindings={() => {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    }}
                  />
                )}
              </div>
            )}

            {/* TAB CONTENT: QUANTUM SECURITY */}
            {activeTab === 'quantum-security' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <QuantumSecurityPanel investigationId={investigation._id} />
              </div>
            )}

            {/* TAB CONTENT: UNIFIED INTELLIGENCE */}
            {activeTab === 'unified-intelligence' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <UnifiedIntelligencePanel
                  investigationId={investigation._id}
                  riskScore={customRisk?.overallScore ?? investigation?.customRiskAssessment?.overallScore ?? null}
                  onNavigateTab={(tab) => {
                    if (tab === 'correlated-findings') {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    } else if (tab === 'investigation-graph') {
                      setActiveTab('investigation-graph');
                      if (!investigationGraphData && !isLoadingInvestigationGraph) {
                        loadInvestigationGraph();
                      }
                    } else {
                      setActiveTab(tab as typeof activeTab);
                    }
                  }}
                />
              </div>
            )}

            {/* TAB CONTENT: ENTITY CLUSTERING */}
            {activeTab === 'entity-clusters' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <EntityClusteringPanel
                  investigationId={investigation._id}
                  onNavigateTab={(tab) => {
                    if (tab === 'correlated-findings') {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    } else if (tab === 'investigation-graph') {
                      setActiveTab('investigation-graph');
                      if (!investigationGraphData && !isLoadingInvestigationGraph) {
                        loadInvestigationGraph();
                      }
                    } else {
                      setActiveTab(tab as typeof activeTab);
                    }
                  }}
                />
              </div>
            )}

            {/* TAB CONTENT: SECOND OPINION */}
            {activeTab === 'second-opinion' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <SecondOpinionPanel
                  investigationId={investigation._id}
                  onNavigateTab={(tab) => {
                    if (tab === 'correlated-findings') {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    } else {
                      setActiveTab(tab);
                    }
                  }}
                />
              </div>
            )}

            {/* TAB CONTENT: SEMANTIC SEARCH */}
            {activeTab === 'semantic-search' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <SemanticSearchPanel
                  investigationId={investigation._id}
                  onNavigateTab={(tab) => {
                    if (tab === 'correlated-findings') {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    } else if (tab === 'evidence' || tab === 'timeline' || tab === 'correlation' || tab === 'relationships' || tab === 'mitre-attack') {
                      setActiveTab(tab);
                    } else {
                      setActiveTab('findings');
                    }
                  }}
                />
              </div>
            )}

            {/* TAB CONTENT: MITRE ATT&CK */}
            {activeTab === 'mitre-attack' && investigation?._id && (
              <div className="max-h-[580px] overflow-y-auto pr-1">
                <MitreAttackPanel
                  investigationId={investigation._id}
                  onNavigateToFindings={() => {
                    setActiveTab('correlated-findings');
                    if (correlatedFindingsList === null && !isLoadingGenFindings) {
                      loadCorrelatedFindings(false);
                    }
                  }}
                  onNavigateToEvidence={() => setActiveTab('evidence')}
                />
              </div>
            )}

            {/* TAB CONTENT: CORRELATED FINDINGS */}
            {activeTab === 'correlated-findings' && (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-[#00ff99] font-bold">
                    Advanced Correlated Findings
                  </span>
                  <button
                    type="button"
                    onClick={() => loadCorrelatedFindings(true)}
                    disabled={isLoadingGenFindings}
                    className="text-[10px] px-2 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 disabled:opacity-50 cursor-pointer"
                  >
                    {isLoadingGenFindings ? 'Generating...' : 'Regenerate Findings'}
                  </button>
                </div>

                {genFindingsError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {genFindingsError}
                  </div>
                )}

                {isLoadingGenFindings && correlatedFindingsList === null && (
                  <div className="py-8 text-center text-slate-400 font-mono text-[11px]">
                    Generating evidence-backed findings from Recon, Correlation, and Risk data...
                  </div>
                )}

                {!isLoadingGenFindings && correlatedFindingsList !== null && (() => {
                  const categories = Array.from(new Set(correlatedFindingsList.map((f) => f.category).filter(Boolean)));
                  const statuses = Array.from(new Set(correlatedFindingsList.map((f) => f.status).filter(Boolean)));
                  const filtered = correlatedFindingsList.filter((f) => {
                    if (cfSeverityFilter !== 'All' && f.severity !== cfSeverityFilter) return false;
                    if (cfCategoryFilter !== 'All' && f.category !== cfCategoryFilter) return false;
                    if (cfConfidenceFilter !== 'All' && f.confidenceLabel !== cfConfidenceFilter) return false;
                    if (cfStatusFilter !== 'All' && f.status !== cfStatusFilter) return false;
                    return true;
                  });

                  return (
                    <>
                      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                        <select value={cfCategoryFilter} onChange={(e) => setCfCategoryFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
                          <option value="All">All Categories</option>
                          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <select value={cfSeverityFilter} onChange={(e) => setCfSeverityFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
                          <option value="All">All Severities</option>
                          <option value="High">High</option>
                          <option value="Medium">Medium</option>
                          <option value="Low">Low</option>
                          <option value="Informational">Informational</option>
                        </select>
                        <select value={cfConfidenceFilter} onChange={(e) => setCfConfidenceFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
                          <option value="All">All Confidence</option>
                          <option value="Very High">Very High (90-100)</option>
                          <option value="High">High (70-89)</option>
                          <option value="Moderate">Moderate (40-69)</option>
                          <option value="Low">Low (1-39)</option>
                          <option value="Insufficient Evidence">Insufficient Evidence (0)</option>
                        </select>
                        <select value={cfStatusFilter} onChange={(e) => setCfStatusFilter(e.target.value)} className="rounded bg-black/50 border border-white/15 px-2 py-1 text-white">
                          <option value="All">All Statuses</option>
                          {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>

                      {filtered.length === 0 ? (
                        <div className="py-6 text-center text-slate-500 text-[11px]">
                          {correlatedFindingsList.length > 0 ? 'No correlated findings match active filters.' : 'No correlated findings generated for this investigation.'}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {filtered.map((f: any) => {
                            const isExp = Boolean(expandedCfIds[f.findingId]);
                            return (
                              <div key={f.findingId} className="p-2.5 rounded bg-black/40 border border-white/10 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-bold text-white text-[11px]">{f.title}</span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[#00ff99] shrink-0">
                                    {f.severity} • {f.confidence}% ({f.confidenceLabel || 'Confidence'})
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span>{f.category}</span>
                                  <span>• {f.confidenceBreakdown?.directObservation === false ? 'Inferred' : 'Direct'}</span>
                                  <span>• Support: {f.confidenceBreakdown?.supportingEvidenceCount ?? f.linkedEvidence?.length ?? f.evidenceReferences?.length ?? 0}</span>
                                  <span>• Conflict: {f.confidenceBreakdown?.conflictingEvidenceCount ?? 0}</span>
                                  {f.validation?.validationStatus && (
                                    <span className={f.validation.validationStatus === 'Valid' ? 'text-[#00ff99]' : 'text-amber-300'}>
                                      • {f.validation.validationStatus}
                                    </span>
                                  )}
                                  {f.deduplication?.status && f.deduplication.status !== 'Unique' && (
                                    <span className="text-cyan-300">
                                      • {f.deduplication.status} ({f.deduplication.mergedCount || 0})
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-300">{f.description}</p>
                                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedCfIds((prev) => ({ ...prev, [f.findingId]: !prev[f.findingId] }))}
                                    className="text-[#7efeff] hover:underline cursor-pointer"
                                  >
                                    {isExp ? 'Hide Explanation ▲' : 'Explain Finding ▼'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setActiveTab('attack-surface'); if (!attackSurfaceData) loadAttackSurface(); }}
                                    className="text-cyan-300 hover:underline cursor-pointer"
                                  >
                                    View Attack Surface →
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setActiveTab('risk'); if (!customRisk) loadCustomRisk(false); }}
                                    className="text-amber-300 hover:underline cursor-pointer"
                                  >
                                    View Risk →
                                  </button>
                                </div>
                                {isExp && (
                                  <div className="pt-2 mt-1 border-t border-white/10 space-y-2 text-[10px] text-slate-300">
                                    {f.explanation && (
                                      <div className="p-2 rounded bg-black/50 border border-white/10 space-y-1.5">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[#00ff99] font-bold uppercase text-[9px]">
                                            Structured Finding Explanation ({f.explanation.explanationSource})
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleEnrichFindingAi(f.findingId)}
                                            disabled={enrichingFindingId === f.findingId}
                                            className="text-[9px] px-1.5 py-0.5 rounded border border-cyan-400/40 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50 cursor-pointer"
                                          >
                                            {enrichingFindingId === f.findingId ? 'Enriching...' : 'AI Enrich'}
                                          </button>
                                        </div>
                                        {f.explanation.aiSummary && (
                                          <div className="p-1.5 rounded bg-cyan-950/40 border border-cyan-500/30 text-cyan-100">
                                            <span className="font-semibold">AI Summary:</span> {f.explanation.aiSummary}
                                          </div>
                                        )}
                                        <div><span className="text-slate-400 font-semibold">Technical Details:</span> {f.explanation.technicalExplanation}</div>
                                        <div><span className="text-slate-400 font-semibold">Security Impact:</span> {f.explanation.securitySignificance} {f.explanation.potentialImpact}</div>
                                        <div><span className="text-slate-400 font-semibold">Evidence-Based Reasoning:</span> {f.explanation.evidenceBasedReasoning}</div>
                                        <div><span className="text-slate-400 font-semibold">Confidence Explanation:</span> {f.explanation.confidenceExplanation}</div>
                                        <div className="text-amber-300/80"><span className="font-semibold">False Positive Considerations:</span> {f.explanation.falsePositiveConsiderations}</div>
                                      </div>
                                    )}
                                    <div><span className="text-slate-400 font-semibold">Affected Assets:</span> {(f.affectedAssets || []).slice(0, 6).join(', ')}</div>
                                    <div><span className="text-slate-400 font-semibold">Source Modules:</span> {(f.sourceModules || []).join(', ')}</div>
                                    {Array.isArray(f.linkedEvidence) && f.linkedEvidence.length > 0 && (
                                      <div className="space-y-1">
                                        <span className="text-slate-400 font-semibold">Linked Evidence ({f.linkedEvidence.length}):</span>
                                        {f.linkedEvidence.slice(0, 4).map((ev: any) => (
                                          <div key={ev.evidenceId} className="p-1.5 rounded bg-black/50 border border-white/5 flex items-center justify-between gap-2">
                                            <div className="font-mono text-[9px] text-slate-300 break-all">
                                              <span className="text-[#7efeff]">[{ev.sourceModule}]</span> {ev.description}
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => navigateToEvidenceOrigin(ev.sourceModule)}
                                              className="text-[9px] text-[#00ff99] hover:underline shrink-0 cursor-pointer"
                                            >
                                              View Original Evidence →
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {f.recommendations?.length > 0 && (
                                      <div>
                                        <span className="text-[#00ff99] font-semibold">Remediation:</span>
                                        <ul className="list-disc list-inside mt-0.5">
                                          {f.recommendations.map((rec: string, i: number) => <li key={i}>{rec}</li>)}
                                        </ul>
                                      </div>
                                    )}

                                    <div className="space-y-1.5 pt-1 border-t border-white/10">
                                      <details className="p-1.5 rounded bg-black/40 border border-white/10">
                                        <summary className="cursor-pointer font-semibold text-[#7efeff]">
                                          Why this confidence score? ({f.confidence}% • {f.confidenceLabel || 'Moderate'})
                                        </summary>
                                        <div className="mt-1.5 space-y-1 text-[9px] font-mono text-slate-300">
                                          <div>
                                            Method: {f.confidenceBreakdown?.detectionMethod || 'Direct Observation'} • Freshness: {f.confidenceBreakdown?.freshnessLabel || 'Current'}
                                          </div>
                                          {Array.isArray(f.confidenceBreakdown?.contributions) && f.confidenceBreakdown.contributions.map((c: any, idx: number) => (
                                            <div key={idx} className="flex items-center justify-between gap-2">
                                              <span>{c.factor}: <span className="text-slate-400">{c.detail}</span></span>
                                              <span className={c.delta >= 0 ? 'text-[#00ff99]' : 'text-amber-300'}>
                                                {c.delta >= 0 ? `+${c.delta}` : c.delta}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </details>

                                      <details className="p-1.5 rounded bg-black/40 border border-white/10">
                                        <summary className="cursor-pointer font-semibold text-amber-300">
                                          Conflicting Evidence ({(f.linkedEvidence || []).filter((e: any) => e.verificationStatus === 'Conflicting').length})
                                        </summary>
                                        <div className="mt-1 text-[9px] text-slate-300">
                                          {(f.linkedEvidence || []).filter((e: any) => e.verificationStatus === 'Conflicting').length === 0 ? (
                                            <span className="text-slate-400">No conflicting evidence recorded across supporting modules.</span>
                                          ) : (
                                            (f.linkedEvidence || [])
                                              .filter((e: any) => e.verificationStatus === 'Conflicting')
                                              .map((e: any) => (
                                                <div key={e.evidenceId} className="font-mono text-amber-200">
                                                  [{e.sourceModule}] {e.description}
                                                </div>
                                              ))
                                          )}
                                        </div>
                                      </details>

                                      <details className="p-1.5 rounded bg-black/40 border border-white/10">
                                        <summary className="cursor-pointer font-semibold text-slate-200">
                                          Validation Details ({f.validation?.validationStatus || 'Valid'})
                                        </summary>
                                        <div className="mt-1 text-[9px] font-mono text-slate-300 space-y-0.5">
                                          <div>Status: {f.validation?.validationStatus || 'Valid'} • Validated: {f.validation?.validatedAt ? new Date(f.validation.validatedAt).toLocaleString() : 'Current'}</div>
                                          {Array.isArray(f.validation?.validationWarnings) && f.validation.validationWarnings.length > 0 && (
                                            <div className="text-amber-300">Warnings: {f.validation.validationWarnings.join(' ; ')}</div>
                                          )}
                                        </div>
                                      </details>

                                      <details className="p-1.5 rounded bg-black/40 border border-white/10">
                                        <summary className="cursor-pointer font-semibold text-cyan-300">
                                          Deduplication History ({f.deduplication?.status || 'Unique'})
                                        </summary>
                                        <div className="mt-1 text-[9px] font-mono text-slate-300 space-y-0.5">
                                          <div>Canonical ID: {f.deduplication?.canonicalFindingId || f.findingId}</div>
                                          <div>Sources: {(f.deduplication?.originalSourceModules || f.sourceModules || []).join(', ')}</div>
                                          {f.deduplication?.mergedCount > 0 && (
                                            <div>Merged IDs ({f.deduplication.mergedCount}): {(f.deduplication.mergedFindingIds || []).join(', ')} • Reason: {f.deduplication.deduplicationReason}</div>
                                          )}
                                        </div>
                                      </details>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* TAB CONTENT: ATTACK SURFACE MAP */}
            {activeTab === 'attack-surface' && (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1 text-xs">
                {attackSurfaceError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {attackSurfaceError}
                  </div>
                )}
                <AttackSurfaceGraph
                  data={attackSurfaceData}
                  isLoading={isLoadingAttackSurface}
                  onRefresh={loadAttackSurface}
                />
              </div>
            )}

            {/* TAB CONTENT: INVESTIGATION GRAPH */}
            {activeTab === 'investigation-graph' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1 text-xs">
                {investigationGraphError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {investigationGraphError}
                  </div>
                )}
                <InvestigationGraph
                  data={investigationGraphData}
                  isLoading={isLoadingInvestigationGraph}
                  onRefresh={loadInvestigationGraph}
                  onNavigateSource={navigateToEvidenceOrigin}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  focusedEdgeId={graphFocusEdgeId}
                  focusedNodeId={graphFocusNodeId}
                />
              </div>
            )}

            {/* TAB CONTENT: INVESTIGATION RELATIONSHIPS */}
            {activeTab === 'relationships' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1 text-xs">
                {relationshipsError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {relationshipsError}
                  </div>
                )}
                <InvestigationRelationships
                  data={relationshipsData}
                  isLoading={isLoadingRelationships}
                  onRefresh={loadRelationships}
                  onReview={handleReviewRelationship}
                  onOpenInGraph={(relId, srcId) => {
                    setGraphFocusEdgeId(relId);
                    setGraphFocusNodeId(srcId);
                    setActiveTab('investigation-graph');
                    if (!investigationGraphData && !isLoadingInvestigationGraph) loadInvestigationGraph();
                  }}
                  onOpenFindings={() => {
                    setActiveTab('correlated-findings');
                    if (correlatedFindingsList === null && !isLoadingGenFindings) loadCorrelatedFindings(false);
                  }}
                  onOpenEvidence={() => setActiveTab('evidence')}
                />
              </div>
            )}

            {/* TAB CONTENT: GUIDED INVESTIGATION PATH */}
            {activeTab === 'guided-path' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1 text-xs">
                <InvestigationPathPanel
                  data={guidancePathData}
                  experienceLevel={experienceLevel}
                  isLoading={isLoadingGuidancePath}
                  isRefreshingRecs={isRefreshingRecs}
                  error={guidancePathError}
                  onRefresh={handleRefreshGuidancePath}
                  onRefreshRecommendations={handleRefreshRecommendations}
                  onUpdateStep={handleUpdateGuidanceStep}
                  onNavigateModule={navigateToGuidanceModule}
                />
              </div>
            )}

            {/* TAB CONTENT: RISK ASSESSMENT */}
            {activeTab === 'risk' && (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-amber-300 font-bold">
                    Custom Risk Scoring Engine
                  </span>
                  <button
                    type="button"
                    onClick={() => loadCustomRisk(true)}
                    disabled={isLoadingRisk}
                    className="text-[10px] px-2 py-1 rounded border border-amber-400/40 text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    {isLoadingRisk ? 'Assessing...' : 'Reassess Investigation'}
                  </button>
                </div>

                {riskError && (
                  <div className="p-2.5 rounded bg-red-950/50 border border-red-500/40 text-red-200 text-[11px] font-mono">
                    {riskError}
                  </div>
                )}

                {isLoadingRisk && !customRisk && (
                  <div className="py-8 text-center text-slate-400 font-mono text-[11px]">
                    Evaluating findings, exposure, correlation strength, and evidence quality...
                  </div>
                )}

                {!isLoadingRisk && customRisk && (
                  <>
                    {/* Investigation Risk Overview */}
                    <div className="p-3 rounded bg-black/40 border border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[10px] text-slate-400 uppercase font-mono">Overall Risk Score</div>
                          <div className="text-xl font-bold text-white font-mono">
                            {customRisk.summary?.overallRiskScore ?? 0}
                            <span className="text-xs text-slate-400">/100</span>
                          </div>
                        </div>
                        <div className="text-right space-y-1">
                          <span className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                            customRisk.summary?.overallRiskCategory === 'Critical'
                              ? 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                              : customRisk.summary?.overallRiskCategory === 'High'
                                ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                                : customRisk.summary?.overallRiskCategory === 'Medium'
                                  ? 'bg-cyan-950/60 border-cyan-500/40 text-cyan-300'
                                  : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                          }`}>
                            {customRisk.summary?.overallRiskCategory || 'Informational'}
                          </span>
                          <div className="text-[10px] text-slate-400 font-mono">
                            Coverage: {customRisk.summary?.assessmentCoverage ?? 0}%
                          </div>
                        </div>
                      </div>

                      {/* Risk Distribution */}
                      <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                        <div className="p-1.5 rounded bg-rose-950/30 border border-rose-500/20 text-rose-300">
                          Critical: {customRisk.summary?.counts?.critical ?? 0}
                        </div>
                        <div className="p-1.5 rounded bg-amber-950/30 border border-amber-500/20 text-amber-300">
                          High: {customRisk.summary?.counts?.high ?? 0}
                        </div>
                        <div className="p-1.5 rounded bg-cyan-950/30 border border-cyan-500/20 text-cyan-300">
                          Medium: {customRisk.summary?.counts?.medium ?? 0}
                        </div>
                        <div className="p-1.5 rounded bg-emerald-950/30 border border-emerald-500/20 text-emerald-300">
                          Low: {customRisk.summary?.counts?.low ?? 0}
                        </div>
                        <div className="p-1.5 rounded bg-slate-900/60 border border-white/10 text-slate-300">
                          Info: {customRisk.summary?.counts?.informational ?? 0}
                        </div>
                        <div className="p-1.5 rounded bg-slate-900/60 border border-white/10 text-slate-400">
                          Insufficient: {customRisk.summary?.counts?.insufficientEvidence ?? 0}
                        </div>
                      </div>
                    </div>

                    {/* Filter & Sort Controls */}
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <select
                        value={riskCategoryFilter}
                        onChange={(e) => setRiskCategoryFilter(e.target.value)}
                        className="rounded bg-black/50 border border-white/15 px-2 py-1.5 text-white focus:outline-none"
                      >
                        <option value="All">All Categories</option>
                        <option value="Critical">Critical</option>
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                        <option value="Informational">Informational</option>
                        <option value="Insufficient Evidence">Insufficient Evidence</option>
                      </select>
                      <select
                        value={riskSortOrder}
                        onChange={(e) => setRiskSortOrder(e.target.value as 'desc' | 'asc')}
                        className="rounded bg-black/50 border border-white/15 px-2 py-1.5 text-white focus:outline-none"
                      >
                        <option value="desc">Sort: Highest Score</option>
                        <option value="asc">Sort: Lowest Score</option>
                      </select>
                    </div>

                    {/* Individual Risk Findings */}
                    {(() => {
                      const list: any[] = Array.isArray(customRisk.assessments) ? customRisk.assessments : [];
                      const filtered = list
                        .filter((a) => riskCategoryFilter === 'All' || a.riskCategory === riskCategoryFilter)
                        .sort((a, b) => {
                          const sa = a.riskScore === null ? -1 : a.riskScore;
                          const sb = b.riskScore === null ? -1 : b.riskScore;
                          return riskSortOrder === 'desc' ? sb - sa : sa - sb;
                        });

                      if (filtered.length === 0) {
                        return (
                          <div className="py-6 text-center text-slate-500 text-[11px]">
                            No risk findings match the selected filter.
                          </div>
                        );
                      }

                      return (
                        <div className="space-y-2">
                          {filtered.map((item: any) => {
                            const isExp = Boolean(expandedRiskIds[item.assessmentId]);
                            return (
                              <div key={item.assessmentId} className="p-2.5 rounded bg-black/40 border border-white/10 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-bold text-white text-[11px]">{item.title}</span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[#7efeff] shrink-0">
                                    {item.riskScore !== null ? `${item.riskScore}/100` : 'N/A'} • {item.riskCategory}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono">
                                  Severity: <span className="text-white">{item.severity}</span> • Confidence: <span className="text-white">{item.evidenceConfidence}%</span> • Sources: {(item.sourceModules || []).join(', ')}
                                </div>
                                <p className="text-[11px] text-slate-300">{item.explanation?.summary}</p>

                                <button
                                  type="button"
                                  onClick={() => setExpandedRiskIds((prev) => ({ ...prev, [item.assessmentId]: !prev[item.assessmentId] }))}
                                  className="text-[10px] text-[#7efeff] hover:underline cursor-pointer"
                                >
                                  {isExp ? 'Hide Risk Details ▲' : 'Show Risk Details ▼'}
                                </button>

                                {isExp && (
                                  <div className="pt-1.5 mt-1 border-t border-white/10 space-y-1.5 text-[10px] text-slate-300">
                                    {item.calculationBreakdown && (
                                      <div className="font-mono bg-black/50 p-2 rounded border border-white/5 text-[9px] space-y-0.5">
                                        <div className="text-slate-400">Weighted Breakdown:</div>
                                        <div>
                                          Sev: {item.calculationBreakdown.severityScore} ({item.calculationBreakdown.severityContribution}) | Conf: {item.calculationBreakdown.confidenceScore} ({item.calculationBreakdown.confidenceContribution}) | Exp: {item.calculationBreakdown.exposureScore} ({item.calculationBreakdown.exposureContribution})
                                        </div>
                                        <div>
                                          Corr: {item.calculationBreakdown.correlationScore} ({item.calculationBreakdown.correlationContribution}) | Qual: {item.calculationBreakdown.evidenceQualityScore} ({item.calculationBreakdown.evidenceQualityContribution})
                                        </div>
                                      </div>
                                    )}
                                    {item.explanation?.increasingFactors?.length > 0 && (
                                      <div><span className="text-amber-300 font-semibold">Increasing Factors:</span> {item.explanation.increasingFactors.join('; ')}</div>
                                    )}
                                    {item.explanation?.reducingFactors?.length > 0 && (
                                      <div><span className="text-emerald-300 font-semibold">Reducing Factors:</span> {item.explanation.reducingFactors.join('; ')}</div>
                                    )}
                                    {item.evidenceReferences?.length > 0 && (
                                      <div><span className="text-slate-400 font-semibold">Evidence:</span> {item.evidenceReferences.slice(0, 3).join(' ; ')}</div>
                                    )}
                                    <div>
                                      <span className="text-slate-400 font-semibold">Correlated Links:</span> {item.relatedEntities?.length || 0} entities, {item.relatedRelationships?.length || 0} relationships
                                    </div>
                                    {item.recommendations?.length > 0 && (
                                      <div>
                                        <span className="text-[#00ff99] font-semibold">Recommendations:</span>
                                        <ul className="list-disc list-inside text-slate-300 mt-0.5">
                                          {item.recommendations.map((rec: string, rIdx: number) => (
                                            <li key={rIdx}>{rec}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                    {item.explanation?.limitations?.length > 0 && (
                                      <div className="text-slate-400"><span className="font-semibold">Limitations:</span> {item.explanation.limitations.join(' ')}</div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </>
                )}

                {investigation?._id && (
                  <MultiToolCorrelationPanel
                    investigationId={investigation._id}
                    onNavigateToFindings={() => {
                      setActiveTab('correlated-findings');
                      if (correlatedFindingsList === null && !isLoadingGenFindings) {
                        loadCorrelatedFindings(false);
                      }
                    }}
                  />
                )}
              </div>
            )}
          </GlassCard>

          {/* Quick Target Dossier Card */}
          <GlassCard glow="cyan" className="p-4 border border-white/10 space-y-2 text-xs">
            <span className="text-[10px] text-slate-400 uppercase font-bold block">
              TARGET DOSSIER REFERENCE:
            </span>
            <div className="space-y-1 text-[11px] text-slate-300 font-mono">
              <div>Host: <strong className="text-white">{investigation.target}</strong></div>
              <div>IP: <strong className="text-[#7efeff]">{recon.domain?.a?.[0] || recon.domain?.ip || 'N/A'}</strong></div>
              <div>Server: <strong className="text-white">{recon.headers?.server || 'Hidden'}</strong></div>
              <div>SSL: <strong className="text-white">{recon.ssl?.valid ? 'Valid TLS' : 'N/A'}</strong></div>
              <div>Robots Directives: <strong className="text-amber-300">{Array.isArray(recon.robots?.disallow) ? recon.robots.disallow.length : 0} paths</strong></div>
            </div>
          </GlassCard>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* 4. PROFESSIONAL REPORT MODAL                                        */}
      {/* ==================================================================== */}
      {showReportModal && (
        <InvestigationReportModal
          report={investigation.report}
          onClose={() => setShowReportModal(false)}
        />
      )}

      {showIntegratedReportModal && investigation?._id && (
        <IntegratedReportModal
          investigationId={investigation._id}
          initialMode={experienceLevel}
          onClose={() => setShowIntegratedReportModal(false)}
          onNavigateTab={(tab) => setActiveTab(tab as any)}
        />
      )}
    </div>
  );
};

export default InvestigationWorkspace;
