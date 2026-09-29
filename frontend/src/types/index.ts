// ============================================================
// TOOL CATEGORY
// ============================================================

export type ToolCategory =
  | 'Domain Investigation'
  | 'Email Investigation'
  | 'Username Investigation'
  | 'Phone Investigation'
  | 'Google Dorking'
  | 'Metadata Analysis'
  | 'Threat Intelligence'
  | 'Search Engines';


// ============================================================
// COMMAND EXAMPLE
// ============================================================

export interface CommandExample {
  command: string;
  description: string;
  expectedOutput: string;
}


// ============================================================
// QUIZ QUESTION
// ============================================================

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}


// ============================================================
// OSINT TOOL
// ============================================================

export interface OsintTool {
  id: string;
  name: string;
  category: ToolCategory;

  tagline: string;
  description: string;
  purpose: string;
  whenToUse: string;

  difficulty:
    | 'Beginner'
    | 'Intermediate'
    | 'Advanced';

  installation: string;

  supportedPlatforms: string[];

  advantages: string[];
  limitations: string[];
  bestPractices: string[];

  tags: string[];

  commands: CommandExample[];

  examples: string[];

  lessons: string[];

  quiz: QuizQuestion[];

  relatedTools: string[];

  icon: string;

  orbitalRingIndex: number;

  status:
    | 'Active'
    | 'Beta'
    | 'Legacy';

  popularity: number;
}


// ============================================================
// LEARNING CAPSULE
// ============================================================

export interface LearningCapsule {
  id: string;

  title: string;

  category: ToolCategory;

  difficulty:
    | 'Beginner'
    | 'Intermediate'
    | 'Advanced'
    | 'Master';

  durationMinutes: number;

  completionPercentage: number;

  lessonsCount: number;

  xpReward: number;

  tags: string[];

  description: string;
}


// ============================================================
// LAB OBJECTIVE
// ============================================================

export interface LabObjective {
  id: string;

  task: string;

  // Defines how the objective is completed
  type: 'command' | 'answer';

  completed: boolean;

  hint: string;

  // Used for command-specific objectives
  requiredCommandPattern?: string;
}


// ============================================================
// PRACTICE LAB
// ============================================================

export interface PracticeLab {
  id: string;

  // Basic mission information
  title: string;

  category: ToolCategory;

  difficulty:
    | 'Easy'
    | 'Medium'
    | 'Hard'
    | 'Insane';

  xpReward: number;

  // Investigation target
  targetDomainOrIp: string;

  missionBrief: string;

  // Tool-specific practice
  toolId?: string;

  toolName?: string;

  requiredCommand?: string;

  // Mission objectives
  objectives: LabObjective[];

  // Evidence and hints
  evidenceFiles: {
    name: string;
    content: string;
    type: string;
  }[];

  hints: string[];

  // Future output-analysis phase
  analysisQuestions?: LabQuestion[];

  initialFilesystem?: Record<string, string>;
}


// ============================================================
// LAB QUESTION
// ============================================================

export interface LabQuestion {
  id: string;

  question: string;

  answerType:
    | 'text'
    | 'number'
    | 'choice';

  options?: string[];

  correctAnswer?: string;

  explanation?: string;

  points?: number;
}


// ============================================================
// RECON RESULT
// ============================================================

export interface ReconResult {
  target: string;

  timestamp: string;

  riskScore: number;

  ipAddress: string;

  geoCountry: string;

  openPorts: {
    port: number;
    service: string;
    state: string;
  }[];

  securityHeaders: {
    header: string;
    status:
      | 'Pass'
      | 'Fail'
      | 'Warning';
  }[];

  dnsRecords: {
    type: string;
    value: string;
  }[];

  sslStatus: {
    valid: boolean;
    issuer: string;
    expiresDays: number;
  };

  attackSurface: {
    threatType: string;

    severity:
      | 'Low'
      | 'Medium'
      | 'High'
      | 'Critical';

    description: string;
  }[];
}


// ============================================================
// EVIDENCE NODE
// ============================================================

export interface EvidenceNode {
  id: string;

  label: string;

  type:
    | 'IP'
    | 'Domain'
    | 'Email'
    | 'Hash'
    | 'Person'
    | 'Document'
    | 'Location';

  status:
    | 'Unverified'
    | 'Confirmed'
    | 'Malicious';

  notes: string;

  x: number;

  y: number;
}


// ============================================================
// EVIDENCE CONNECTION
// ============================================================

export interface EvidenceConnection {
  fromId: string;

  toId: string;

  label: string;

  confidence: number;
}


// ============================================================
// THREAT MARKER
// ============================================================

export interface ThreatMarker {
  id: string;

  lat: number;

  lng: number;

  country: string;

  city: string;

  threatLevel:
    | 'Low'
    | 'Medium'
    | 'High'
    | 'Critical';

  type: string;

  ip: string;

  targetSector: string;

  timestamp: string;
}


// ============================================================
// INTELLIGENCE REPORT
// ============================================================

export interface IntelligenceReport {
  id: string;

  title: string;

  target: string;

  date: string;

  author: string;

  overallRisk: number;

  summary: string;

  findingsCount: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };

  recommendations: string[];
}


// ============================================================
// REAL USER PROFILE
// ============================================================

export interface UserProfile {
  username: string;
  email: string;
  role: string;
  level: number;
  currentXp: number;
  completedLabsCount: number;
  completedLessonsCount: number;
  badges: string[];
  createdAt: string;
  nextLevelXp: number;
  streakDays: number;
  rankPosition: number;
  codename: string;
  accuracyRate: number;
  profileImage?: string;
  isVerified?: boolean;
  completedLessons?: Array<{ _id?: string; title?: string; category?: string; lessonNumber?: number }>;
  completedLabs?: Array<{ _id?: string; title?: string; tool?: string; category?: string; difficulty?: string; xpReward?: number }>;
}

// ============================================================
// ADMIN CONTROL TYPES
// ============================================================

export interface AdminStudent {
  _id: string;
  fullName: string;
  email: string;
  role: string;
  xp: number;
  level: number;
  isVerified: boolean;
  createdAt: string;
  completedLessons?: Array<{ _id: string; title: string; lessonNumber?: number }>;
  completedLabs?: Array<{ _id: string; title: string; difficulty?: string }>;
  badges?: string[];
}

export interface AdminOverview {
  users: {
    total: number;
    students: number;
    admins: number;
    verifiedStudents: number;
  };
  learning: {
    tools: number;
    lessons: number;
    quizzes: number;
    labs: number;
  };
  recentStudents: AdminStudent[];
}

export interface AdminAnalytics {
  students: {
    total: number;
    verified: number;
    unverified: number;
    totalXp: number;
    avgXp: number;
    levelDistribution: {
      level1: number;
      level2: number;
      level3: number;
      level4: number;
      level5Plus: number;
    };
    topStudents: Array<{
      _id: string;
      fullName: string;
      email: string;
      xp: number;
      level: number;
      isVerified: boolean;
    }>;
  };
  content: {
    totalTools: number;
    totalLessons: number;
    totalQuizzes: number;
    totalLabs: number;
    toolsByCategory: Record<string, number>;
    contentByDifficulty: {
      beginner: number;
      intermediate: number;
      advanced: number;
    };
  };
  engagement: {
    totalLessonsCompleted: number;
    totalLabsCompleted: number;
  };
}

export interface AdminLesson {
  _id: string;
  tool: any;
  lessonNumber: number;
  title: string;
  shortDescription?: string;
  content: string;
  keyPoints?: string[];
  example?: string;
  estimatedTime?: number;
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced';
  isPublished?: boolean;
  createdAt?: string;
}

export interface AdminQuiz {
  _id: string;
  tool: any;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation?: string;
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced';
  order?: number;
  createdAt?: string;
}

export interface AdminLab {
  _id: string;
  title: string;
  description?: string;
  tool: string;
  category?: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  target: string;
  missionBrief: string;
  requiredCommand: string;
  objectives?: Array<{
    question: string;
    type: 'command' | 'answer';
    expectedField: string;
    answer?: string;
    completed?: boolean;
  }>;
  hints?: string[];
  xpReward: number;
  isActive: boolean;
  createdAt?: string;
}

export interface InvestigationObjective {
  _id?: string;
  title: string;
  completed: boolean;
}

export interface InvestigationMission {
  title: string;
  description: string;
}

export interface InvestigationFinding {
  _id?: string;
  title: string;
  category: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
  description: string;
  source: string;
  relatedEvidence: string[];
  correlationInfo: string;
  status: string;
  createdAt?: string;
}

export interface InvestigationAiHint {
  _id?: string;
  level: number;
  hint: string;
  guidance: string;
  nextStep: string;
  unlockedAt?: string;
}

export interface InvestigationToolRecommendation {
  toolName: string;
  category: string;
  command: string;
  rationale: string;
  priority: string;
}

export interface InvestigationOutputAnalysis {
  section: string;
  title: string;
  summary: string;
  technicalDetails: string[];
  securityImplication: string;
  recommendedAction: string;
}

export interface InvestigationNextStep {
  stepTitle: string;
  rationale: string;
  suggestedAction: string;
  priority: string;
  progress: string;
}

export interface InvestigationAction {
  _id?: string;
  actionType: string;
  description: string;
  targetItem?: string;
  timestamp?: string;
}

export interface InvestigationEvaluation {
  score: number;
  grade: string;
  methodology: string;
  strengths: string[];
  improvements: string[];
  feedback: string;
  lastEvaluatedAt?: string;
}

export interface InvestigationAiMessage {
  _id?: string;
  role: 'user' | 'assistant';
  message: string;
  timestamp?: string;
}

export interface InvestigationConclusion {
  _id?: string;
  summary: string;
  threatLevel: string;
  keyTakeaways: string[];
  recommendations: string[];
  generatedAt?: string;
}

export interface InvestigationReportData {
  _id?: string;
  title: string;
  executiveSummary: string;
  target: string;
  riskScore: number;
  threatLevel: string;
  findingsCount: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  keyFindings: Array<{
    title: string;
    category: string;
    severity: string;
    description: string;
    source: string;
    correlationInfo?: string;
  }>;
  studentEvaluation: {
    score: number;
    grade: string;
    methodology: string;
    strengths: string[];
    feedback: string;
  };
  recommendations: string[];
  generatedAt?: string;
}

export interface InvestigationCandidateFinding {
  id: string;
  title: string;
  category: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
  description: string;
  whyItMatters?: string;
  source: string;
  evidenceData?: string[];
  question: string;
  targetConcept?: string;
  hints: string[];
  explanation: string;
  limitations?: string;
  status: 'pending' | 'active' | 'discovered' | 'skipped';
}

export interface InvestigationEvidence {
  id: string;
  findingId?: string;
  title: string;
  category: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
  description: string;
  source: string;
  evidenceData?: string[];
  discoveredBy: string;
  aiExplanation?: string;
  status: string;
  collectedAt?: string;
}

export interface InvestigationAttackScenario {
  id: string;
  title: string;
  description: string;
  relevantFindings: string[];
  evidenceReferences: string[];
  isCorrect: boolean;
  explanation: string;
}

export interface InvestigationRiskAssessment {
  overallRisk: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  riskScore: number;
  severityDistribution: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  evidenceCount: number;
  potentialAttackCount: number;
  confidence: string;
  breakdown?: string[];
  generatedAt?: string;
}

export interface InvestigationDeepItem {
  findingId?: string;
  findingTitle: string;
  findingCategory: string;
  reason?: string;
  recommendedTools: Array<{
    toolName: string;
    category: string;
    command: string;
    rationale: string;
    priority: string;
    practiceToolKey?: string;
  }>;
  selectedTool?: string;
  toolExecution?: {
    tool?: string;
    toolName?: string;
    command: string;
    stdout: string;
    stderr: string;
    exitCode: number;
    timestamp?: string;
  };
  toolExecutions?: Array<{
    tool?: string;
    toolName?: string;
    command: string;
    stdout: string;
    stderr: string;
    exitCode: number;
    timestamp?: string;
  }>;
  candidateFindings?: InvestigationCandidateFinding[];
  currentFindingIndex?: number;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface InvestigationTimelineItem {
  stage: string;
  event: string;
  description?: string;
  timestamp: string;
}

export interface InvestigationRecord {
  _id: string;
  user: string;
  target: string;
  domain?: string;
  reconData: any;
  status: string;
  investigationState?:
    | 'RECON_ANALYSIS'
    | 'FINDING_DISCOVERY'
    | 'ANSWER_VALIDATION'
    | 'HINT_REQUIRED'
    | 'EVIDENCE_COLLECTION'
    | 'NEXT_FINDING'
    | 'DEEP_INVESTIGATION'
    | 'TOOL_SELECTION'
    | 'TOOL_EXECUTION'
    | 'DEEP_OUTPUT_ANALYSIS'
    | 'DEEP_FINDING_DISCOVERY'
    | 'ATTACK_ANALYSIS'
    | 'RISK_ASSESSMENT'
    | 'FINAL_CONCLUSION'
    | 'REPORT_READY'
    | 'COMPLETED';
  currentStage?: string;
  currentFinding?: InvestigationCandidateFinding | null;
  currentFindingIndex?: number;
  candidateFindings?: InvestigationCandidateFinding[];
  currentQuestion?: {
    text: string;
    findingId?: string;
    attemptCount?: number;
    hintsGiven?: string[];
    source?: string;
  } | null;
  studentAnswers?: any[];
  answerAttempts?: Array<{
    stage: string;
    findingId?: string;
    question: string;
    studentAnswer: string;
    status: 'CORRECT' | 'PARTIALLY_CORRECT' | 'INCORRECT';
    attemptNumber: number;
    hintLevel: number;
    aiResponse: string;
    timestamp: string;
  }>;
  hintsUsed?: any[];
  identifiedFindings?: InvestigationFinding[];
  evidence?: InvestigationEvidence[];
  deepInvestigations?: InvestigationDeepItem[];
  currentDeepIndex?: number;
  toolRecommendations?: any[];
  toolExecutions?: any[];
  deepFindings?: InvestigationFinding[];
  attackScenarios?: InvestigationAttackScenario[];
  selectedAttackScenarios?: Array<{
    scenarioId: string;
    title: string;
    isCorrect: boolean;
    studentChoice: string;
    aiFeedback: string;
    timestamp: string;
  }>;
  riskAssessment?: InvestigationRiskAssessment | null;
  investigationTimeline?: InvestigationTimelineItem[];
  mission?: InvestigationMission;
  objectives?: InvestigationObjective[];
  findings?: InvestigationFinding[];
  aiChatHistory?: InvestigationAiMessage[];
  unlockedHints?: InvestigationAiHint[];
  studentActions?: InvestigationAction[];
  evaluation?: InvestigationEvaluation;
  progress?: number;
  finalConclusion?: any;
  report?: any;
  createdAt: string;
  updatedAt: string;
}
// ============================================================
// PHASE 10 AI ENGINE TYPES
// ============================================================

export interface AiToolRecommendationItem {
  name: string;
  category: string;
  reason: string;
  command?: string;
}

export interface AiToolRecommendationResponse {
  success: boolean;
  objective: string;
  recommendations: AiToolRecommendationItem[];
  detectedIntent?: string;
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiCommandSuggestionResponse {
  success: boolean;
  tool: string;
  objective: string;
  suggestion: {
    command: string;
    explanation: string;
    purpose: string;
  };
  allowedCommandsCount?: number;
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface PersonalizedLearningItem {
  tool: string;
  reason: string;
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced' | string;
}

export interface PersonalizedLearningResponse {
  success: boolean;

  studentProfile?: {
    level: number;
    currentXp: number;
    nextLevelXp: number;
    streakDays: number;
    completedLabsCount: number;
    accuracyRate: number;
  };

  recommendation?: {
    learningLevel: string;
    learningFocus: string;
    recommendations: PersonalizedLearningItem[];
    learningOrder: string[];
    nextAction: string;
  };

  availableToolCount?: number;
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiQuizQuestionItem {
  id?: number | string;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}

export interface AiQuizGenerationResponse {
  success: boolean;
  tool: string;
  difficulty: string;
  count: number;
  quiz: {
    questions: AiQuizQuestionItem[];
  };
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiQuizEvaluationResponse {
  success: boolean;
  tool: string;
  score: {
    totalQuestions: number;
    correctAnswers: number;
    percentage: number;
    passed: boolean;
  };
  feedback: {
    overallPerformance: string;
    strengths: string[];
    misconceptions: string[];
    nextStudySteps: string[];
    questionFeedback?: Array<{
      questionIndex: number;
      isCorrect: boolean;
      feedback: string;
    }>;
  };
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiLabEvaluationResponse {
  success: boolean;
  lab: {
    id: string;
    title: string;
    tool: string;
    difficulty: string;
    target: string;
    totalObjectives: number;
    completedObjectives: number;
    percentage: number;
  };
  evaluation: {
    performanceSummary: string;
    strengths: string[];
    areasForImprovement: string[];
    detectedMistakes: string[];
    nextSteps: string[];
    objectiveFeedback?: Array<{
      objectiveIndex: number;
      completed: boolean;
      feedback: string;
    }>;
  };
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiLabHintResponse {
  success: boolean;
  hint: {
    labId: string;
    labTitle: string;
    tool: string;
    objectiveIndex: number;
    attempt: number;
    hint: string;
    guidance: string;
    nextStep: string;
  };
  model?: string;
  createdAt?: string;
  message?: string;
}

export interface AiMentorTestResponse {
  success: boolean;
  model: string;
  response: string;
  createdAt: string;
  message?: string;
}

export interface Lesson {
  _id: string;
  tool?: string | {
    _id?: string;
    name?: string;
    category?: string;
    difficulty?: string;
    icon?: string;
    shortDescription?: string;
    commands?: Array<{ title?: string; command?: string; explanation?: string }>;
    examples?: Array<{ title?: string; command?: string; output?: string }>;
  };
  lessonNumber: number;
  title: string;
  shortDescription?: string;
  objectives?: string[];
  content: string;
  keyPoints?: string[];
  example?: string;
  estimatedTime?: number;
  difficulty?: 'Beginner' | 'Intermediate' | 'Advanced' | string;
  order?: number;
  isPublished?: boolean;
  createdAt?: string;
  updatedAt?: string;
}
