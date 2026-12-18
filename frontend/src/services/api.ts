import axios from 'axios';
import type {
  OsintTool, PracticeLab, ThreatMarker,
  AdminOverview, AdminAnalytics, AdminStudent, AdminLesson, AdminQuiz, AdminLab,
  InvestigationRecord, InvestigationObjective, InvestigationFinding, InvestigationAiHint,
  InvestigationToolRecommendation, InvestigationOutputAnalysis, InvestigationNextStep,
  InvestigationAction, InvestigationEvaluation, InvestigationAiMessage,
  InvestigationConclusion, InvestigationReportData,
  AiToolRecommendationResponse, AiCommandSuggestionResponse,
  PersonalizedLearningResponse, AiQuizGenerationResponse,
  AiQuizEvaluationResponse, AiLabEvaluationResponse,
  AiLabHintResponse, AiMentorTestResponse
} from '../types';
import { INITIAL_THREAT_MARKERS } from '../constants';
import { mapTool } from "../utils/toolMapper";
const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  'http://localhost:5000/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Platform': 'ForenX-LearnOSINT-FUI'
  },
  timeout: 10000
});

apiClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem("token") || localStorage.getItem("token");
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function requireToken(message: string): string {
  const token = sessionStorage.getItem("token") || localStorage.getItem("token");
  if (!token) {
    throw new Error(message);
  }
  return token;
}

// REST API Service Wrappers with local fallback for immediate interactive UI operation
export const OsintService = {

  // ---------- ADMIN DASHBOARD & MANAGEMENT ----------
  getAdminOverview: async (): Promise<AdminOverview> => {
    const response = await apiClient.get("/admin/overview");
    return response.data.data;
  },

  getAdminAnalytics: async (): Promise<AdminAnalytics> => {
    const response = await apiClient.get("/admin/analytics");
    return response.data.data;
  },

  getStudents: async (): Promise<AdminStudent[]> => {
    const response = await apiClient.get("/admin/students");
    return response.data.data;
  },

  getStudent: async (id: string): Promise<AdminStudent> => {
    const response = await apiClient.get("/admin/students/" + id);
    return response.data.data;
  },

  updateStudent: async (id: string, data: Partial<AdminStudent>): Promise<AdminStudent> => {
    const response = await apiClient.put("/admin/students/" + id, data);
    return response.data.data;
  },

  deleteStudent: async (id: string): Promise<void> => {
    await apiClient.delete("/admin/students/" + id);
  },

  // Tool Admin CRUD
  createTool: async (toolData: any): Promise<any> => {
    const response = await apiClient.post("/tools", toolData);
    return response.data.data;
  },

  updateTool: async (id: string, toolData: any): Promise<any> => {
    const response = await apiClient.put("/tools/" + id, toolData);
    return response.data.data;
  },

  deleteTool: async (id: string): Promise<void> => {
    await apiClient.delete("/tools/" + id);
  },

  // Lesson Admin CRUD
  getAllLessonsAdmin: async (): Promise<AdminLesson[]> => {
    const response = await apiClient.get("/lessons");
    return response.data.data || [];
  },

  getLessonsByTool: async (toolId: string): Promise<AdminLesson[]> => {
    const response = await apiClient.get("/lessons/tool/" + toolId);
    return response.data.data || [];
  },

  createLesson: async (lessonData: any): Promise<AdminLesson> => {
    const response = await apiClient.post("/lessons", lessonData);
    return response.data.data;
  },

  updateLesson: async (id: string, lessonData: any): Promise<AdminLesson> => {
    const response = await apiClient.put("/lessons/" + id, lessonData);
    return response.data.data;
  },

  deleteLesson: async (id: string): Promise<void> => {
    await apiClient.delete("/lessons/" + id);
  },

  // Quiz Admin CRUD
  getAllQuizzesAdmin: async (): Promise<AdminQuiz[]> => {
    const response = await apiClient.get("/quizzes");
    return response.data.data || [];
  },

  getQuizzesByTool: async (toolId: string): Promise<AdminQuiz[]> => {
    const response = await apiClient.get("/quizzes/tool/" + toolId);
    return response.data.data || [];
  },

  createQuiz: async (quizData: any): Promise<AdminQuiz> => {
    const response = await apiClient.post("/quizzes", quizData);
    return response.data.data;
  },

  updateQuiz: async (id: string, quizData: any): Promise<AdminQuiz> => {
    const response = await apiClient.put("/quizzes/" + id, quizData);
    return response.data.data;
  },

  deleteQuiz: async (id: string): Promise<void> => {
    await apiClient.delete("/quizzes/" + id);
  },

  // Lab Admin CRUD
  getAdminLabs: async (): Promise<AdminLab[]> => {
    const response = await apiClient.get("/labs");
    return response.data.data || [];
  },

  createLab: async (labData: any): Promise<AdminLab> => {
    const response = await apiClient.post("/labs", labData);
    return response.data.data;
  },

  updateLab: async (id: string, labData: any): Promise<AdminLab> => {
    const response = await apiClient.put("/labs/" + id, labData);
    return response.data.data;
  },

  deleteLab: async (id: string): Promise<void> => {
    await apiClient.delete("/labs/" + id);
  },

  async getTools(): Promise<OsintTool[]> {
    try {
      const response = await apiClient.get("/tools");

      return response.data.data.map(mapTool);

      } catch (error) {
        console.error("Failed to load tools:", error);
        return [];
      }
  },
  async getToolById(id: string): Promise<OsintTool | undefined> {
    try {

      const response = await apiClient.get(`/tools/${id}`);

      return mapTool(response.data.data);

    } 
    catch (error) {

      console.error("Failed to load tool:", error);

      return undefined;

    }
  },

  async getMyProfile() {
    requireToken("Please login to load your profile.");
    const response = await apiClient.get("/user/profile");
    return response.data;
  },

  async getLessons(toolId: string) {
    const response = await apiClient.get(`/lessons/tool/${toolId}`);
    return response.data.data;
  },

  async getQuiz(toolId: string) {
    const response = await apiClient.get(`/quizzes/tool/${toolId}`);
    return response.data.data;
  },

async getPracticeLabs(): Promise<PracticeLab[]> {
  requireToken("Please login before loading Practice Labs.");

  try {
    const response = await apiClient.get("/labs");
    const labs = response.data.data;
    return labs.map((lab: any) => {

      // Progress saved for this user
      const savedProgress =
        lab.progress || {};

      const savedObjectives =
        savedProgress.objectives || [];


      return {

        id: lab._id,

        title: lab.title,

        category: lab.category,

        difficulty: lab.difficulty,

        xpReward: lab.xpReward,

        targetDomainOrIp: lab.target,

        missionBrief: lab.missionBrief,

        toolId:
          lab.tool?.toLowerCase(),

        toolName:
          lab.tool,

        requiredCommand:
          lab.requiredCommand,


        objectives:
          (lab.objectives || []).map(
            (objective: any, index: number) => {

              const savedObjective =
                savedObjectives.find(
                  (item: any) =>
                    item.objectiveIndex === index
                );


              return {

                id:
                  `${lab._id}-objective-${index + 1}`,

                task:
                  objective.question,

                type:
                  objective.type === "command"
                    ? "command"
                    : "answer",

                // Use MongoDB progress
                completed: savedObjective?.completed === true,

                hint:
                  objective.type === "command"
                    ? `Use the ${lab.tool} command against the target.`
                    : `Identify the ${objective.expectedField} from the real command output.`,

                requiredCommandPattern:
                  objective.type === "command"
                    ? lab.requiredCommand
                    : undefined,
              };
            }
          ),


        evidenceFiles: [],

        hints:
          lab.hints || [],

      };
    });

  } catch (error) {

    console.error(
      "Failed to load Practice Labs:",
      error
    );

    throw error;
  }
},

async completeLabCommandObjective(
  labId: string,
  command: string,
  output?: any
): Promise<any> {
  requireToken("Please login before updating lab progress.");
  const response = await apiClient.post(`/labs/${labId}/complete-command`, {
    command,
    output,
  });
  return response.data;
},

async evaluateLabAnswer(
  labId: string,
  objectiveIndex: number,
  answer: string,
  output: any
): Promise<any> {
  requireToken("Please login before evaluating your answer.");
  const response = await apiClient.post(`/labs/${labId}/evaluate`, {
    objectiveIndex,
    answer,
    output,
  });
  return response.data;
},

async resetLabProgress(
  labId: string
): Promise<any> {
  requireToken("Please login before resetting the Practice Lab.");
  const response = await apiClient.post(`/labs/${labId}/reset`, {});
  return response.data;
},

  async executeReconScan(target: string): Promise<any> {
    requireToken("Please login before running Recon Engine.");

    try {
      const response = await apiClient.post(
        "/recon/fullscan",
        { domain: target },
        { timeout: 45000 }
      );

      return response.data.data;
    } catch (error: any) {
      console.error(
        "Recon scan failed:",
        error?.response?.status,
        error?.response?.data || error?.message
      );

      throw new Error(
        error?.response?.data?.message ||
        "Recon scan failed. Please check the backend and authentication."
      );
    }
  },

  async sendToInvestigation(target: string, reconData: any): Promise<any> {
    requireToken("Please login before sending to Investigation.");

    try {
      const response = await apiClient.post("/investigations", {
        target,
        domain: target,
        reconData,
        status: "Ready for Investigation",
      });

      return response.data;
    } catch (error: any) {
      console.error(
        "Send to investigation failed:",
        error?.response?.status,
        error?.response?.data || error?.message
      );

      throw new Error(
        error?.response?.data?.message ||
        "Failed to send Recon result to Investigation."
      );
    }
  },

  async getInvestigations(): Promise<InvestigationRecord[]> {
    requireToken("Please login before loading investigations.");

    try {
      const response = await apiClient.get("/investigations");
      return response.data.data;
    } catch (error: any) {
      console.error(
        "Failed to load investigations:",
        error?.response?.status,
        error?.response?.data || error?.message
      );
      throw new Error(
        error?.response?.data?.message ||
        "Failed to load investigations."
      );
    }
  },

  async getInvestigationById(id: string): Promise<InvestigationRecord> {
    requireToken("Please login before loading investigation.");

    try {
      const response = await apiClient.get("/investigations/" + id);
      return response.data.data;
    } catch (error: any) {
      console.error(
        "Failed to load investigation:",
        error?.response?.status,
        error?.response?.data || error?.message
      );
      throw new Error(
        error?.response?.data?.message ||
        "Failed to load investigation details."
      );
    }
  },

  async updateInvestigationObjectives(
    id: string,
    objectives: InvestigationObjective[]
  ): Promise<InvestigationRecord> {
    requireToken("Please login before updating investigation objectives.");

    try {
      const response = await apiClient.patch(
        "/investigations/" + id + "/objectives",
        { objectives }
      );

      return response.data.data;
    } catch (error: any) {
      console.error(
        "Failed to update investigation objectives:",
        error?.response?.status,
        error?.response?.data || error?.message
      );
      throw new Error(
        error?.response?.data?.message ||
        "Failed to update investigation objectives."
      );
    }
  },

  async getInvestigationToolRecommendations(id: string): Promise<InvestigationToolRecommendation[]> {
    requireToken("Please login to request tool recommendations.");
    const response = await apiClient.post("/investigations/" + id + "/ai/recommend-tools", {});
    return response.data.recommendations || [];
  },

  async analyzeInvestigationReconSection(id: string, section: string, query?: string): Promise<InvestigationOutputAnalysis> {
    requireToken("Please login to analyze recon output.");
    const response = await apiClient.post("/investigations/" + id + "/ai/analyze-output", { section, query });
    return response.data.analysis;
  },

  async askInvestigationMentor(id: string, message: string): Promise<{ reply: string; chatHistory: InvestigationAiMessage[] }> {
    requireToken("Please login to consult the AI Investigation Mentor.");
    const response = await apiClient.post("/investigations/" + id + "/ai/mentor", { message });
    return response.data;
  },

  async getInvestigationHint(id: string, level: number = 1): Promise<{ hint: InvestigationAiHint; unlockedHints: InvestigationAiHint[] }> {
    requireToken("Please login to unlock hints.");
    const response = await apiClient.post("/investigations/" + id + "/ai/hint", { level });
    return response.data;
  },

  async getInvestigationNextStep(id: string): Promise<InvestigationNextStep> {
    requireToken("Please login to request next-step recommendations.");
    const response = await apiClient.post("/investigations/" + id + "/ai/next-step", {});
    return response.data.nextStep;
  },

  async correlateInvestigationFindings(id: string): Promise<{ findings: InvestigationFinding[]; evaluation: InvestigationEvaluation }> {
    requireToken("Please login to correlate findings.");
    const response = await apiClient.post("/investigations/" + id + "/findings/correlate", {});
    return response.data;
  },

  async getInvestigationFindings(id: string): Promise<InvestigationFinding[]> {
    requireToken("Please login to view findings.");
    const response = await apiClient.get("/investigations/" + id + "/findings");
    return response.data.findings || [];
  },

  async addInvestigationFinding(id: string, findingData: Partial<InvestigationFinding>): Promise<{ finding: InvestigationFinding; findings: InvestigationFinding[]; evaluation?: InvestigationEvaluation }> {
    requireToken("Please login to add a finding.");
    const response = await apiClient.post("/investigations/" + id + "/findings", findingData);
    return response.data;
  },

  async deleteInvestigationFinding(id: string, findingId: string): Promise<{ findings: InvestigationFinding[] }> {
    requireToken("Please login to delete a finding.");
    const response = await apiClient.delete("/investigations/" + id + "/findings/" + findingId);
    return response.data;
  },

  async logInvestigationAction(id: string, actionType: string, description: string, targetItem?: string): Promise<{ studentActions: InvestigationAction[]; evaluation: InvestigationEvaluation }> {
    requireToken("Please login to log actions.");
    const response = await apiClient.post("/investigations/" + id + "/actions/log", { actionType, description, targetItem });
    return response.data;
  },

  async getInvestigationEvaluation(id: string): Promise<InvestigationEvaluation> {
    requireToken("Please login to view evaluation.");
    const response = await apiClient.get("/investigations/" + id + "/evaluation");
    return response.data.evaluation;
  },

  async deleteInvestigation(id: string): Promise<boolean> {
    requireToken("Please login to delete investigation.");
    const response = await apiClient.delete("/investigations/" + id);
    return response.data.success;
  },

  async generateInvestigationConclusion(id: string): Promise<InvestigationConclusion> {
    requireToken("Please login to generate conclusion.");
    const response = await apiClient.post("/investigations/" + id + "/conclusion", {});
    return response.data.finalConclusion;
  },

  async getInvestigationConclusion(id: string): Promise<InvestigationConclusion> {
    requireToken("Please login to get conclusion.");
    const response = await apiClient.get("/investigations/" + id + "/conclusion");
    return response.data.finalConclusion;
  },

  async generateInvestigationReport(id: string): Promise<InvestigationReportData> {
    requireToken("Please login to generate report.");
    const response = await apiClient.post("/investigations/" + id + "/report", {});
    return response.data.report;
  },

  async getInvestigationReport(id: string): Promise<InvestigationReportData> {
    requireToken("Please login to get report.");
    const response = await apiClient.get("/investigations/" + id + "/report");
    return response.data.report;
  },

  async runOsintCorrelation(id: string, manualEvidence?: any[]): Promise<any> {
    requireToken("Please login to run OSINT correlation.");
    const response = await apiClient.post(`/investigations/${id}/correlate`, {
      manualEvidence: manualEvidence || [],
    });
    return response.data?.data;
  },

  async getOsintCorrelations(id: string): Promise<any> {
    requireToken("Please login to fetch OSINT correlations.");
    const response = await apiClient.get(`/investigations/${id}/correlations`);
    return response.data?.data;
  },

  async getOsintCorrelatedFindings(id: string): Promise<any[]> {
    requireToken("Please login to fetch correlated findings.");
    const response = await apiClient.get(`/investigations/${id}/correlated-findings`);
    return response.data?.data || [];
  },

  async getOsintEntities(id: string): Promise<any[]> {
    requireToken("Please login to fetch investigation entities.");
    const response = await apiClient.get(`/investigations/${id}/entities`);
    return response.data?.data || [];
  },

  async assessInvestigationRisk(id: string, options?: { weights?: any; manualFindings?: any[] }): Promise<any> {
    requireToken("Please login to assess investigation risk.");
    const response = await apiClient.post(`/investigations/${id}/assess-risk`, options || {});
    return response.data?.data;
  },

  async getCustomRiskAssessment(id: string): Promise<any> {
    requireToken("Please login to fetch risk assessment.");
    const response = await apiClient.get(`/investigations/${id}/risk-assessment`);
    return response.data?.data;
  },

  async getRiskFindings(id: string): Promise<any[]> {
    requireToken("Please login to fetch risk findings.");
    const response = await apiClient.get(`/investigations/${id}/risk-findings`);
    return response.data?.data || [];
  },

  async getRiskSummary(id: string): Promise<any> {
    requireToken("Please login to fetch risk summary.");
    const response = await apiClient.get(`/investigations/${id}/risk-summary`);
    return response.data?.data;
  },

  async generateCorrelatedFindings(id: string): Promise<any> {
    requireToken("Please login to generate correlated findings.");
    const response = await apiClient.post(`/investigations/${id}/generate-findings`, {});
    return response.data;
  },

  async getAdvancedCorrelatedFindings(id: string, filters?: { category?: string; severity?: string }): Promise<any[]> {
    requireToken("Please login to fetch correlated findings.");
    const params = new URLSearchParams();
    if (filters?.category && filters.category !== "All") params.set("category", filters.category);
    if (filters?.severity && filters.severity !== "All") params.set("severity", filters.severity);
    const qs = params.toString() ? `?${params.toString()}` : "";
    const response = await apiClient.get(`/investigations/${id}/correlated-findings${qs}`);
    return response.data?.data || [];
  },

  async getAttackSurfaceMap(id: string): Promise<any> {
    requireToken("Please login to fetch attack surface map.");
    const response = await apiClient.get(`/investigations/${id}/attack-surface`);
    return response.data?.data;
  },

  async getInvestigationGraph(id: string): Promise<any> {
    requireToken("Please login to fetch investigation graph.");
    const response = await apiClient.get(`/investigations/${id}/investigation-graph`);
    return response.data?.data;
  },

  async getInvestigationRelationships(id: string): Promise<any> {
    requireToken("Please login to fetch investigation relationships.");
    const response = await apiClient.get(`/investigations/${id}/relationships`);
    return response.data?.data;
  },

  async reviewInvestigationRelationship(
    id: string,
    relationshipId: string,
    action: "Reviewed" | "Disputed",
    note: string
  ): Promise<any> {
    requireToken("Please login to review relationship.");
    const response = await apiClient.post(
      `/investigations/${id}/relationships/${encodeURIComponent(relationshipId)}/review`,
      { action, note }
    );
    return response.data;
  },

  async getInvestigationTimeline(id: string): Promise<any> {
    requireToken("Please login to fetch investigation timeline.");
    const response = await apiClient.get(`/investigations/${id}/timeline`);
    return response.data?.data;
  },

  async getDashboardOverview(investigationId?: string | null): Promise<any> {
    requireToken("Please login to load dashboard overview.");
    const params = investigationId ? { investigationId } : undefined;
    const response = await apiClient.get(`/dashboard/overview`, { params });
    return response.data?.data;
  },

  async getDashboardFindings(params: {
    investigationId?: string | null;
    severity?: string;
    category?: string;
    validationStatus?: string;
    confidenceMin?: number;
    confidenceMax?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    page?: number;
    limit?: number;
  } = {}): Promise<any> {
    requireToken("Please login to load correlated findings.");
    const cleanParams: Record<string, string | number> = {};
    if (params.investigationId) cleanParams.investigationId = params.investigationId;
    if (params.severity && params.severity !== "All") cleanParams.severity = params.severity;
    if (params.category && params.category !== "All") cleanParams.category = params.category;
    if (params.validationStatus && params.validationStatus !== "All") cleanParams.validationStatus = params.validationStatus;
    if (typeof params.confidenceMin === "number") cleanParams.confidenceMin = params.confidenceMin;
    if (typeof params.confidenceMax === "number") cleanParams.confidenceMax = params.confidenceMax;
    if (params.search?.trim()) cleanParams.search = params.search.trim();
    if (params.sortBy) cleanParams.sortBy = params.sortBy;
    if (params.sortOrder) cleanParams.sortOrder = params.sortOrder;
    if (params.page) cleanParams.page = params.page;
    if (params.limit) cleanParams.limit = params.limit;
    const response = await apiClient.get(`/dashboard/findings`, { params: cleanParams });
    return response.data?.data;
  },

  async getDashboardRisk(params: {
    investigationId?: string | null;
    riskLevel?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<any> {
    requireToken("Please login to load risk analytics.");
    const cleanParams: Record<string, string | number> = {};
    if (params.investigationId) cleanParams.investigationId = params.investigationId;
    if (params.riskLevel && params.riskLevel !== "All") cleanParams.riskLevel = params.riskLevel;
    if (params.page) cleanParams.page = params.page;
    if (params.limit) cleanParams.limit = params.limit;
    const response = await apiClient.get(`/dashboard/risk`, { params: cleanParams });
    return response.data?.data;
  },

  async getDashboardAttackSurface(params: {
    investigationId?: string | null;
    entityType?: string;
    riskLevel?: string;
    exposureStatus?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {}): Promise<any> {
    requireToken("Please login to load attack surface.");
    const cleanParams: Record<string, string | number> = {};
    if (params.investigationId) cleanParams.investigationId = params.investigationId;
    if (params.entityType && params.entityType !== "All") cleanParams.entityType = params.entityType;
    if (params.riskLevel && params.riskLevel !== "All") cleanParams.riskLevel = params.riskLevel;
    if (params.exposureStatus && params.exposureStatus !== "All") cleanParams.exposureStatus = params.exposureStatus;
    if (params.search?.trim()) cleanParams.search = params.search.trim();
    if (params.page) cleanParams.page = params.page;
    if (params.limit) cleanParams.limit = params.limit;
    const response = await apiClient.get(`/dashboard/attack-surface`, { params: cleanParams });
    return response.data?.data;
  },

  async getIntegratedReport(id: string, mode: "beginner" | "analyst" = "beginner"): Promise<any> {
    requireToken("Please login to load integrated report.");
    const response = await apiClient.get(`/investigations/${encodeURIComponent(id)}/report/integrated`, {
      params: { mode },
    });
    return response.data?.data;
  },

  async downloadIntegratedReportExport(
    id: string,
    format: "pdf" | "json",
    mode: "beginner" | "analyst" = "beginner"
  ): Promise<{ filename: string }> {
    requireToken("Please login to download report.");
    const response = await apiClient.get(`/investigations/${encodeURIComponent(id)}/report/export/${format}`, {
      params: { mode },
      responseType: "blob",
      timeout: 45000,
    });

    const cd = String(response.headers?.["content-disposition"] || "");
    const match = cd.match(/filename="?([^";\r\n]+)"?/i);
    const rawName = match?.[1] || `forenx_investigation_${id.slice(-8)}_${mode}.${format}`;
    const safeFilename = rawName.replace(/[/\\]/g, "_").replace(/\.\.+/g, "_").trim();

    const blob = new Blob([response.data], {
      type: format === "pdf" ? "application/pdf" : "application/json;charset=utf-8",
    });
    const url = window.URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = safeFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      window.URL.revokeObjectURL(url);
    }
    return { filename: safeFilename };
  },

  async getIntelligenceAiStatus(): Promise<any> {
    requireToken("Please login to check AI provider status.");
    const response = await apiClient.get(`/intelligence/ai/status`);
    return response.data?.data;
  },

  async getNormalizedIntelligence(
    id: string,
    params: { recordType?: string; page?: number; limit?: number } = {}
  ): Promise<any> {
    requireToken("Please login to load normalized intelligence.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/normalized`, { params });
    return response.data?.data;
  },

  async getInvestigationIntelligenceContext(
    id: string,
    params: { limit?: number; offset?: number } = {}
  ): Promise<any> {
    requireToken("Please login to load investigation context.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/context`, { params });
    return response.data?.data;
  },

  async getInvestigationProvenance(id: string, recordType?: string): Promise<any> {
    requireToken("Please login to load provenance metadata.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/provenance`, {
      params: recordType ? { recordType } : undefined,
    });
    return response.data?.data;
  },

  async getInvestigationValidation(id: string, recordType?: string): Promise<any> {
    requireToken("Please login to load validation metadata.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/validation`, {
      params: recordType ? { recordType } : undefined,
    });
    return response.data?.data;
  },

  async getUnifiedRelationshipContracts(id: string, params: Record<string, string> = {}): Promise<any> {
    requireToken("Please login to load relationship contracts.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/relationships`, { params });
    return response.data?.data;
  },

  async getMultiToolCorrelations(
    id: string,
    params: { sourceTool?: string; correlationType?: string; limit?: number; offset?: number; useAiExplanations?: boolean } = {}
  ): Promise<import("../types/intelligenceFoundation").MultiToolCorrelationReport> {
    requireToken("Please login to load multi-tool correlations.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/multi-tool-correlations`, { params });
    return response.data?.data;
  },

  async refreshMultiToolCorrelations(
    id: string,
    payload: { sourceTool?: string; correlationType?: string; useAiExplanations?: boolean } = {}
  ): Promise<import("../types/intelligenceFoundation").MultiToolCorrelationReport> {
    requireToken("Please login to refresh multi-tool correlations.");
    const response = await apiClient.post(`/intelligence/investigations/${encodeURIComponent(id)}/multi-tool-correlations/refresh`, payload);
    return response.data?.data;
  },

  async reviewMultiToolCorrelation(
    id: string,
    correlationId: string,
    payload: { action: import("../types/intelligenceFoundation").MultiToolReviewAction; note?: string }
  ): Promise<{ data: import("../types/intelligenceFoundation").MultiToolCorrelationItem; auditRecord: any }> {
    requireToken("Please login to submit correlation review.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/multi-tool-correlations/${encodeURIComponent(correlationId)}/review`,
      payload
    );
    return { data: response.data?.data, auditRecord: response.data?.auditRecord };
  },

  async getMitreKnowledgeBase(params: { tactic?: string; search?: string } = {}): Promise<any> {
    requireToken("Please login to load MITRE ATT&CK knowledge base.");
    const response = await apiClient.get(`/intelligence/mitre/knowledge-base`, { params });
    return response.data?.data;
  },

  async getMitreMappings(
    id: string,
    params: {
      tactic?: string;
      techniqueId?: string;
      validationStatus?: string;
      reviewStatus?: string;
      minConfidence?: number;
      hasEvidence?: boolean;
      useAiExplanations?: boolean;
    } = {}
  ): Promise<import("../types/intelligenceFoundation").MitreMappingReport> {
    requireToken("Please login to load MITRE ATT&CK mappings.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/mitre-mappings`, { params });
    return response.data?.data;
  },

  async refreshMitreMappings(
    id: string,
    payload: {
      tactic?: string;
      techniqueId?: string;
      validationStatus?: string;
      reviewStatus?: string;
      minConfidence?: number;
      hasEvidence?: boolean;
      useAiExplanations?: boolean;
    } = {}
  ): Promise<import("../types/intelligenceFoundation").MitreMappingReport> {
    requireToken("Please login to refresh MITRE ATT&CK mappings.");
    const response = await apiClient.post(`/intelligence/investigations/${encodeURIComponent(id)}/mitre-mappings/refresh`, payload);
    return response.data?.data;
  },

  async reviewMitreMapping(
    id: string,
    mappingId: string,
    payload: { action: import("../types/intelligenceFoundation").MitreReviewAction; note?: string }
  ): Promise<{ data: import("../types/intelligenceFoundation").MitreMappingItem; auditRecord: any }> {
    requireToken("Please login to submit MITRE ATT&CK review.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/mitre-mappings/${encodeURIComponent(mappingId)}/review`,
      payload
    );
    return { data: response.data?.data, auditRecord: response.data?.auditRecord };
  },

  async getSemanticSearchStatus(id: string): Promise<import("../types/intelligenceFoundation").SemanticIndexStatus> {
    requireToken("Please login to check semantic search status.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/semantic-search/status`);
    return response.data?.data;
  },

  async indexInvestigationSemantic(id: string): Promise<any> {
    requireToken("Please login to index investigation records.");
    const response = await apiClient.post(`/intelligence/investigations/${encodeURIComponent(id)}/semantic-search/index`, {}, { timeout: 60000 });
    return response.data?.data;
  },

  async reindexInvestigationSemantic(id: string): Promise<any> {
    requireToken("Please login to re-index investigation records.");
    const response = await apiClient.post(`/intelligence/investigations/${encodeURIComponent(id)}/semantic-search/reindex`, {}, { timeout: 60000 });
    return response.data?.data;
  },

  async runSemanticSearch(
    id: string,
    payload: {
      query: string;
      searchType?: import("../types/intelligenceFoundation").SemanticSearchType;
      recordType?: string;
      minConfidence?: number;
      startDate?: string;
      endDate?: string;
      sortBy?: "relevance" | "newest";
      limit?: number;
    }
  ): Promise<import("../types/intelligenceFoundation").SemanticSearchResponse> {
    requireToken("Please login to run semantic search.");
    const response = await apiClient.post(`/intelligence/investigations/${encodeURIComponent(id)}/semantic-search`, payload, { timeout: 60000 });
    return response.data?.data;
  },

  async getSecondOpinion(
    id: string,
    params: { findingId?: string; verdict?: string; useAi?: boolean; includeSemanticSearch?: boolean } = {}
  ): Promise<import("../types/secondOpinion").SecondOpinionReport> {
    requireToken("Please login to load second-opinion validation.");
    const response = await apiClient.get(`/intelligence/investigations/${encodeURIComponent(id)}/second-opinion`, {
      params,
      timeout: params.useAi ? 60000 : 20000,
    });
    return response.data?.data;
  },

  async evaluateSecondOpinion(
    id: string,
    payload: { findingId?: string; verdict?: string; useAi?: boolean; includeSemanticSearch?: boolean } = {}
  ): Promise<import("../types/secondOpinion").SecondOpinionReport> {
    requireToken("Please login to run second-opinion evaluation.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/second-opinion/evaluate`,
      payload,
      { timeout: payload.useAi ? 60000 : 25000 }
    );
    return response.data?.data;
  },

  async reviewSecondOpinion(
    id: string,
    findingId: string,
    payload: { action: import("../types/secondOpinion").SecondOpinionReviewAction; note?: string }
  ): Promise<{ data: import("../types/secondOpinion").SecondOpinionAssessment; auditRecord: import("../types/secondOpinion").SecondOpinionAuditEntry }> {
    requireToken("Please login to submit second-opinion review.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/second-opinion/${encodeURIComponent(findingId)}/review`,
      payload
    );
    return { data: response.data?.data, auditRecord: response.data?.auditRecord };
  },

  async getEntityClusters(
    id: string,
    params: { reviewStatus?: string; minConfidence?: number | string; timeWindowMinutes?: number; useAi?: boolean } = {}
  ): Promise<import("../types/entityClustering").EntityClusteringReport> {
    requireToken("Please login to load entity clusters.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters`,
      { params, timeout: params.useAi ? 60000 : 20000 }
    );
    return response.data?.data;
  },

  async refreshEntityClusters(
    id: string,
    payload: { reviewStatus?: string; minConfidence?: number | string; timeWindowMinutes?: number; useAi?: boolean } = {}
  ): Promise<import("../types/entityClustering").EntityClusteringReport> {
    requireToken("Please login to refresh entity clusters.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters/refresh`,
      payload,
      { timeout: payload.useAi ? 60000 : 25000 }
    );
    return response.data?.data;
  },

  async getEntityClusterById(
    id: string,
    clusterId: string,
    params: { useAi?: boolean } = {}
  ): Promise<import("../types/entityClustering").EntityCluster> {
    requireToken("Please login to load entity cluster details.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters/${encodeURIComponent(clusterId)}`,
      { params, timeout: params.useAi ? 60000 : 20000 }
    );
    return response.data?.data;
  },

  async getEntityClusterEvents(
    id: string,
    clusterId: string
  ): Promise<{
    clusterId: string;
    relatedEventClusters: import("../types/entityClustering").EventGrouping[];
    unscheduledGroup: import("../types/entityClustering").EventGrouping | null;
  }> {
    requireToken("Please login to load cluster events.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters/${encodeURIComponent(clusterId)}/events`,
      { timeout: 20000 }
    );
    return response.data?.data;
  },

  async reviewEntityCluster(
    id: string,
    clusterId: string,
    payload: {
      action: import("../types/entityClustering").ClusterReviewDecision;
      note?: string;
      targetClusterId?: string;
      splitGroups?: string[][];
      relationshipIds?: string[];
    }
  ): Promise<{ data: import("../types/entityClustering").EntityCluster; auditRecord: import("../types/entityClustering").ClusterReview }> {
    requireToken("Please login to submit cluster review.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters/${encodeURIComponent(clusterId)}/review`,
      payload
    );
    return { data: response.data?.data, auditRecord: response.data?.auditRecord };
  },

  async getEntityClusterHistory(
    id: string,
    clusterId: string
  ): Promise<{ clusterId: string; status: string; auditTrail: import("../types/entityClustering").ClusterReview[] }> {
    requireToken("Please login to load cluster review history.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/entity-clusters/${encodeURIComponent(clusterId)}/history`,
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async getUnifiedIntelligence(
    id: string,
    params: { useAi?: boolean } = {}
  ): Promise<import("../types/unifiedIntelligence").UnifiedIntelligenceReport> {
    requireToken("Please login to load unified intelligence.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/unified`,
      { params, timeout: params.useAi ? 60000 : 25000 }
    );
    return response.data?.data;
  },

  async refreshUnifiedIntelligence(
    id: string,
    payload: { useAi?: boolean } = {}
  ): Promise<import("../types/unifiedIntelligence").UnifiedIntelligenceReport> {
    requireToken("Please login to refresh unified intelligence.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/unified/refresh`,
      payload,
      { timeout: payload.useAi ? 60000 : 30000 }
    );
    return response.data?.data;
  },

  async getUnifiedIntelligenceStatus(
    id: string
  ): Promise<import("../types/unifiedIntelligence").UnifiedIntelligenceStatusResponse> {
    requireToken("Please login to check unified intelligence status.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/unified/status`,
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async getCryptoInventory(
    id: string
  ): Promise<import("../types/quantumSecurity").CryptoInventoryResponse> {
    requireToken("Please login to load cryptographic inventory.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/inventory`,
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async detectCryptoAlgorithms(
    id: string
  ): Promise<import("../types/quantumSecurity").CryptoDetectionResponse> {
    requireToken("Please login to run cryptographic algorithm detection.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/detect`,
      {},
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async getUnifiedQuantumBundle(
    id: string
  ): Promise<import("../types/quantumSecurity").UnifiedQuantumSecurityBundle> {
    requireToken("Please login to load Quantum Security intelligence.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/unified`,
      { timeout: 20000 }
    );
    return response.data?.data;
  },

  async generateMlDsaKey(algorithm = "ML-DSA-65", rotate = false): Promise<import("../types/quantumSecurity").QuantumKeyMetadata> {
    requireToken("Please login to manage ML-DSA keys.");
    const response = await apiClient.post("/intelligence/quantum-security/keys/mldsa", { algorithm, rotate }, { timeout: 15000 });
    return response.data?.data;
  },

  async signQuantumArtifact(
    id: string,
    artifactType = "quantum_security_report"
  ): Promise<import("../types/quantumSecurity").QuantumSignatureRecordItem> {
    requireToken("Please login to sign investigation artifacts.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/signatures/sign`,
      { artifactType },
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async verifyQuantumSignature(
    id: string,
    signatureId: string
  ): Promise<{ signatureId: string; valid: boolean; algorithm: string; objectHashSha256: string; verifiedAt: string; disclaimer: string }> {
    requireToken("Please login to verify signatures.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/signatures/${encodeURIComponent(signatureId)}/verify`,
      {},
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async generateMlKemKey(algorithm = "ML-KEM-768", rotate = false): Promise<import("../types/quantumSecurity").QuantumKeyMetadata> {
    requireToken("Please login to manage ML-KEM keys.");
    const response = await apiClient.post("/intelligence/quantum-security/keys/mlkem", { algorithm, rotate }, { timeout: 15000 });
    return response.data?.data;
  },

  async encryptQuantumEvidence(
    id: string,
    evidenceLabel: string,
    evidencePayload: unknown
  ): Promise<import("../types/quantumSecurity").QuantumProtectedEvidenceItem> {
    requireToken("Please login to protect evidence.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/evidence-protection/encrypt`,
      { evidenceLabel, evidencePayload },
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async decryptQuantumEvidence(
    id: string,
    protectionId: string
  ): Promise<{ protectionId: string; evidenceLabel: string; plaintextPayload: unknown; integrityVerified: boolean; kemAlgorithm: string; aeadAlgorithm: string }> {
    requireToken("Please login to decrypt evidence.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/evidence-protection/${encodeURIComponent(protectionId)}/decrypt`,
      {},
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async rotateProtectedEvidenceKey(
    id: string,
    protectionId: string
  ): Promise<import("../types/quantumSecurity").QuantumProtectedEvidenceItem> {
    requireToken("Please login to rotate evidence encryption key.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/evidence-protection/${encodeURIComponent(protectionId)}/rotate`,
      {},
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async explainQuantumSecurity(
    id: string,
    topic = "overview"
  ): Promise<{ mode: string; classification: string; explanation: string; aiUsed: boolean }> {
    requireToken("Please login to request Quantum AI explanation.");
    const response = await apiClient.post(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/explain`,
      { topic },
      { timeout: 15000 }
    );
    return response.data?.data;
  },

  async downloadQuantumReport(id: string, format: "json" | "pdf"): Promise<Blob> {
    requireToken("Please login to export Quantum Security report.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/report/${format}`,
      { responseType: "blob", timeout: 20000 }
    );
    return response.data;
  },

  async getCryptoAlgorithms(
    id: string,
    params: { family?: string; classification?: string; q?: string } = {}
  ): Promise<import("../types/quantumSecurity").CryptoAlgorithmRegistryResponse> {
    requireToken("Please login to load cryptographic algorithm registry.");
    const response = await apiClient.get(
      `/intelligence/investigations/${encodeURIComponent(id)}/quantum-security/algorithms`,
      { params, timeout: 15000 }
    );
    return response.data?.data;
  },

  async getGuidancePath(id: string, mode?: "beginner" | "analyst"): Promise<any> {
    requireToken("Please login to fetch investigation path.");
    const qs = mode ? `?mode=${encodeURIComponent(mode)}` : "";
    const response = await apiClient.get(`/investigations/${id}/guidance/path${qs}`);
    return response.data?.data;
  },

  async refreshGuidancePath(id: string, useAi = false, mode?: "beginner" | "analyst"): Promise<any> {
    requireToken("Please login to refresh investigation path.");
    const response = await apiClient.post(
      `/investigations/${id}/guidance/path/refresh`,
      { useAi, mode },
      { timeout: useAi ? 60000 : 15000 }
    );
    return response.data?.data;
  },

  async refreshGuidanceRecommendations(
    id: string,
    useAi = true,
    mode?: "beginner" | "analyst"
  ): Promise<any> {
    requireToken("Please login to refresh next-step recommendations.");
    const response = await apiClient.post(
      `/investigations/${id}/guidance/recommendations/refresh`,
      { useAi, mode },
      { timeout: useAi ? 60000 : 15000 }
    );
    return response.data?.data;
  },

  async updateGuidanceStep(
    id: string,
    stepId: string,
    status: "pending" | "completed" | "skipped",
    note = ""
  ): Promise<any> {
    requireToken("Please login to update investigation step.");
    const response = await apiClient.patch(
      `/investigations/${id}/guidance/steps/${encodeURIComponent(stepId)}`,
      { status, note }
    );
    return response.data;
  },

  async updateGuidanceMode(id: string, experienceLevel: "beginner" | "analyst"): Promise<any> {
    requireToken("Please login to update experience mode.");
    const response = await apiClient.patch(`/investigations/${id}/guidance/mode`, { experienceLevel });
    return response.data?.data;
  },

  async explainGuidanceCommand(
    id: string,
    toolName: string,
    command: string,
    useAi = false,
    mode?: "beginner" | "analyst"
  ): Promise<any> {
    requireToken("Please login to explain command.");
    const response = await apiClient.post(
      `/investigations/${id}/guidance/explain-command`,
      { toolName, command, useAi, mode },
      { timeout: useAi ? 45000 : 15000 }
    );
    return response.data?.data;
  },

  async explainCorrelatedFinding(id: string, findingId: string, useAi = false): Promise<any> {
    requireToken("Please login to explain finding.");
    const response = await apiClient.post(
      `/investigations/${id}/correlated-findings/${findingId}/explain`,
      { useAi },
      { timeout: useAi ? 60000 : 15000 }
    );
    return response.data;
  },

  async getEvidenceLinks(id: string): Promise<any> {
    requireToken("Please login to fetch evidence links.");
    const response = await apiClient.get(`/investigations/${id}/evidence-links`);
    return response.data;
  },

  // ============================================================
  // AI-GUIDED VULNERABILITY INVESTIGATION WORKFLOW METHODS
  // ============================================================

  async submitInvestigationAnswer(id: string, studentAnswer: string): Promise<any> {
    requireToken("Please login to submit answer.");
    const response = await apiClient.post(`/investigations/${id}/answer`, { studentAnswer });
    return response.data;
  },

  async requestInvestigationHint(id: string, level?: number): Promise<any> {
    requireToken("Please login to request hint.");
    const response = await apiClient.post(`/investigations/${id}/request-hint`, { level });
    return response.data;
  },

  async markInvestigationEvidence(id: string): Promise<any> {
    requireToken("Please login to mark evidence.");
    const response = await apiClient.post(`/investigations/${id}/mark-evidence`, {});
    return response.data;
  },

  async startDeepInvestigation(id: string): Promise<any> {
    requireToken("Please login to start deep investigation.");
    const response = await apiClient.post(`/investigations/${id}/deep/start`, {});
    return response.data;
  },

  async executeDeepInvestigationTool(
    id: string,
    toolName: string,
    command?: string,
    practiceToolKey?: string
  ): Promise<any> {
    requireToken("Please login to execute investigation tool.");
    const response = await apiClient.post(`/investigations/${id}/deep/execute-tool`, {
      toolName,
      command,
      practiceToolKey,
    });
    return response.data;
  },

  async analyzeDeepInvestigationOutput(
    id: string,
    payload: {
      toolName: string;
      command: string;
      output: string;
      stdout?: string;
      stderr?: string;
      exitCode?: number;
      findingId?: string;
      findingTitle?: string;
    }
  ): Promise<any> {
    requireToken("Please login to analyze output.");
    const response = await apiClient.post(`/investigations/${id}/deep/analyze-output`, payload, {
      timeout: 120000,
    });
    return response.data;
  },

  async submitDeepInvestigationAnswer(id: string, studentAnswer: string, findingId?: string): Promise<any> {
    requireToken("Please login to submit deep answer.");
    const response = await apiClient.post(`/investigations/${id}/deep/answer`, { studentAnswer, findingId });
    return response.data;
  },

  async markDeepInvestigationEvidence(id: string, findingId?: string): Promise<any> {
    requireToken("Please login to mark deep evidence.");
    const response = await apiClient.post(`/investigations/${id}/deep/mark-evidence`, { findingId });
    return response.data;
  },

  async getInvestigationAttackScenarios(id: string): Promise<any> {
    requireToken("Please login to get attack scenarios.");
    const response = await apiClient.get(`/investigations/${id}/attack-scenarios`);
    return response.data;
  },

  async advanceToAttackAnalysis(id: string): Promise<any> {
    requireToken("Please login to advance to attack analysis.");
    const response = await apiClient.post(`/investigations/${id}/attack-scenarios/start`, {});
    return response.data;
  },

  async selectInvestigationAttackScenario(id: string, scenarioId: string): Promise<any> {
    requireToken("Please login to select attack scenario.");
    const response = await apiClient.post(`/investigations/${id}/attack-scenarios/select`, { scenarioId });
    return response.data;
  },

  async generateInvestigationRiskAssessment(id: string): Promise<any> {
    requireToken("Please login to generate risk assessment.");
    const response = await apiClient.post(`/investigations/${id}/risk-assessment`, {});
    return response.data;
  },

  async finalizeInvestigationWorkflow(id: string): Promise<any> {
    requireToken("Please login to finalize investigation.");
    const response = await apiClient.post(`/investigations/${id}/finalize`, {});
    return response.data;
  },

  async finalizeInvestigation(id: string): Promise<any> {
    return this.finalizeInvestigationWorkflow(id);
  },

  async getAllCompletedUserReports(): Promise<any[]> {
    requireToken("Please login to load reports.");
    const response = await apiClient.get(`/investigations/reports/all`);
    return response.data.data || response.data.reports || [];
  },

  async getThreatMarkers(): Promise<ThreatMarker[]> {
    try {
      const response = await apiClient.get<ThreatMarker[]>('/threats');
      return response.data;
    } catch {
      return INITIAL_THREAT_MARKERS;
    }
  },

async executeTerminalCommand(
  command: string,
  practiceTool?: string,
  labId?: string
): Promise<any> {
  requireToken("Please login before using the Practice Lab.");

  const response = await apiClient.post("/recon/terminal", {
    command,
    practiceTool: practiceTool || null,
    labId: labId || null,
  });

  return response.data;
},

  // ============================================================
  // PHASE 10 AI INTEGRATION APIS
  // ============================================================

  async askGlobalMentor(prompt: string): Promise<AiMentorTestResponse> {
    requireToken("Please login to communicate with ForenX AI.");
    const response = await apiClient.post("/ai/test", { prompt }, {
      timeout: 120000,
    });
    return response.data;
  },

  async recommendTools(objective: string): Promise<AiToolRecommendationResponse> {
    requireToken("Please login to request tool recommendations.");
    const response = await apiClient.post("/ai/recommend-tools", { objective }, {
      timeout: 120000,
    });
    return response.data;
  },

  async suggestCommand(tool: string, objective: string): Promise<AiCommandSuggestionResponse> {
    requireToken("Please login to request command suggestions.");
    const response = await apiClient.post("/ai/suggest-command", { tool, objective }, {
      timeout: 120000,
    });
    return response.data;
  },

  async getPersonalizedLearning(focus?: string): Promise<PersonalizedLearningResponse> {
    requireToken("Please login to receive personalized learning recommendations.");
    const response = await apiClient.post("/ai/personalized-learning", { focus: focus || "" }, {
      timeout: 120000,
    });
    return response.data;
  },

  async generateAIQuiz(tool: string, difficulty: string = "Beginner", count: number = 5): Promise<AiQuizGenerationResponse> {
    requireToken("Please login to generate AI quizzes.");
    const response = await apiClient.post("/ai/generate-quiz", {
      tool,
      difficulty,
      numberOfQuestions: count
    }, {
      timeout: 120000,
    });
    return response.data;
  },

  async evaluateAIQuiz(tool: string, questions: any[], answers: any[]): Promise<AiQuizEvaluationResponse> {
    requireToken("Please login to evaluate AI quiz.");
    const response = await apiClient.post("/ai/evaluate-quiz", {
      tool,
      questions,
      answers
    }, {
      timeout: 120000,
    });
    return response.data;
  },

  async evaluateAILab(labId: string, commandHistory?: string[], objectiveResults?: any[]): Promise<AiLabEvaluationResponse> {
    requireToken("Please login to evaluate lab with AI.");
    const response = await apiClient.post("/ai/evaluate-lab", {
      labId,
      commandHistory: commandHistory || [],
      objectiveResults: objectiveResults || []
    }, {
      timeout: 120000,
    });
    return response.data;
  },

  async getAILabHint(labId: string, objectiveIndex: number, attempt: number = 1): Promise<AiLabHintResponse> {
    requireToken("Please login to request AI investigation hint.");
    const response = await apiClient.post("/ai/investigation-hint", {
      labId,
      objectiveIndex,
      attempt
    }, {
      timeout: 120000,
    });
    return response.data;
  },
};
