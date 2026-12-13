const mongoose = require("mongoose");

const DEFAULT_MISSION = {
    title: "Reconnaissance Investigation",
    description: "Analyze the reconnaissance results and identify important security-relevant findings.",
};

const DEFAULT_OBJECTIVES = [
    { title: "Analyze domain information", completed: false },
    { title: "Examine DNS records", completed: false },
    { title: "Identify technologies", completed: false },
    { title: "Examine exposed services", completed: false },
    { title: "Correlate important findings", completed: false },
];

const objectiveSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true,
    },
    completed: {
        type: Boolean,
        default: false,
    },
});

const findingSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true,
    },
    category: {
        type: String,
        default: "General",
        trim: true,
    },
    severity: {
        type: String,
        enum: ["Critical", "High", "Medium", "Low", "Info"],
        default: "Medium",
    },
    description: {
        type: String,
        required: true,
    },
    source: {
        type: String,
        default: "Reconnaissance Analysis",
    },
    relatedEvidence: {
        type: [String],
        default: [],
    },
    correlationInfo: {
        type: String,
        default: "",
    },
    status: {
        type: String,
        default: "Correlated",
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

const aiMessageSchema = new mongoose.Schema({
    role: {
        type: String,
        enum: ["user", "assistant"],
        required: true,
    },
    message: {
        type: String,
        required: true,
    },
    timestamp: {
        type: Date,
        default: Date.now,
    },
});

const hintSchema = new mongoose.Schema({
    level: {
        type: Number,
        required: true,
    },
    hint: {
        type: String,
        required: true,
    },
    guidance: {
        type: String,
        default: "",
    },
    nextStep: {
        type: String,
        default: "",
    },
    unlockedAt: {
        type: Date,
        default: Date.now,
    },
});

const studentActionSchema = new mongoose.Schema({
    actionType: {
        type: String,
        required: true,
    },
    description: {
        type: String,
        required: true,
    },
    targetItem: {
        type: String,
        default: "",
    },
    timestamp: {
        type: Date,
        default: Date.now,
    },
});

const evaluationSchema = new mongoose.Schema({
    score: {
        type: Number,
        default: 0,
    },
    grade: {
        type: String,
        default: "Pending Evaluation",
    },
    methodology: {
        type: String,
        default: "Standard OSINT Reconnaissance Framework",
    },
    strengths: {
        type: [String],
        default: [],
    },
    improvements: {
        type: [String],
        default: [],
    },
    feedback: {
        type: String,
        default: "",
    },
    lastEvaluatedAt: {
        type: Date,
        default: Date.now,
    },
});

const conclusionSchema = new mongoose.Schema({
    summary: {
        type: String,
        required: true,
    },
    threatLevel: {
        type: String,
        default: "Medium",
    },
    keyTakeaways: {
        type: [String],
        default: [],
    },
    recommendations: {
        type: [String],
        default: [],
    },
    generatedAt: {
        type: Date,
        default: Date.now,
    },
});

const reportSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
    },
    executiveSummary: {
        type: String,
        required: true,
    },
    target: {
        type: String,
        required: true,
    },
    riskScore: {
        type: Number,
        default: 45,
    },
    threatLevel: {
        type: String,
        default: "Medium",
    },
    findingsCount: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
    },
    keyFindings: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },
    studentEvaluation: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
    },
    recommendations: {
        type: [String],
        default: [],
    },
    generatedAt: {
        type: Date,
        default: Date.now,
    },
});

const evidenceSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
        trim: true,
    },
    findingId: {
        type: String,
        trim: true,
    },
    title: {
        type: String,
        required: true,
        trim: true,
    },
    category: {
        type: String,
        default: "General",
        trim: true,
    },
    severity: {
        type: String,
        enum: ["Critical", "High", "Medium", "Low", "Info"],
        default: "Medium",
    },
    description: {
        type: String,
        required: true,
    },
    source: {
        type: String,
        default: "Reconnaissance Analysis",
    },
    evidenceData: {
        type: [String],
        default: [],
    },
    discoveredBy: {
        type: String,
        default: "Student",
    },
    aiExplanation: {
        type: String,
        default: "",
    },
    status: {
        type: String,
        default: "Collected",
    },
    collectedAt: {
        type: Date,
        default: Date.now,
    },
});

const candidateFindingSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
    },
    title: {
        type: String,
        required: true,
    },
    category: {
        type: String,
        default: "General",
    },
    severity: {
        type: String,
        enum: ["Critical", "High", "Medium", "Low", "Info"],
        default: "Medium",
    },
    description: {
        type: String,
        required: true,
    },
    whyItMatters: {
        type: String,
        default: "",
    },
    source: {
        type: String,
        default: "Recon Engine",
    },
    evidenceData: {
        type: [String],
        default: [],
    },
    question: {
        type: String,
        required: true,
    },
    targetConcept: {
        type: String,
        default: "",
    },
    hints: {
        type: [String],
        default: [],
    },
    explanation: {
        type: String,
        default: "",
    },
    limitations: {
        type: String,
        default: "",
    },
    status: {
        type: String,
        enum: ["pending", "active", "discovered", "skipped"],
        default: "pending",
    },
});

const deepInvestigationSchema = new mongoose.Schema({
    findingId: {
        type: String,
    },
    findingTitle: {
        type: String,
        required: true,
    },
    findingCategory: {
        type: String,
        default: "General",
    },
    reason: {
        type: String,
        default: "",
    },
    recommendedTools: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },
    selectedTool: {
        type: String,
        default: "",
    },
    toolExecution: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
    },
    toolExecutions: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },
    candidateFindings: {
        type: [candidateFindingSchema],
        default: [],
    },
    currentFindingIndex: {
        type: Number,
        default: 0,
    },
    status: {
        type: String,
        enum: ["pending", "in_progress", "completed"],
        default: "pending",
    },
});

const attackScenarioSchema = new mongoose.Schema({
    id: {
        type: String,
        required: true,
    },
    title: {
        type: String,
        required: true,
    },
    description: {
        type: String,
        required: true,
    },
    relevantFindings: {
        type: [String],
        default: [],
    },
    evidenceReferences: {
        type: [String],
        default: [],
    },
    isCorrect: {
        type: Boolean,
        default: false,
    },
    explanation: {
        type: String,
        default: "",
    },
});

const timelineSchema = new mongoose.Schema({
    stage: {
        type: String,
        required: true,
    },
    event: {
        type: String,
        required: true,
    },
    description: {
        type: String,
        default: "",
    },
    timestamp: {
        type: Date,
        default: Date.now,
    },
});

const investigationSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        target: {
            type: String,
            required: true,
            trim: true,
        },
        domain: {
            type: String,
            trim: true,
        },
        reconData: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
        },
        status: {
            type: String,
            default: "In Progress",
            trim: true,
        },
        progress: {
            type: Number,
            default: 10,
        },
        investigationState: {
            type: String,
            enum: [
                "RECON_ANALYSIS",
                "FINDING_DISCOVERY",
                "ANSWER_VALIDATION",
                "HINT_REQUIRED",
                "EVIDENCE_COLLECTION",
                "NEXT_FINDING",
                "DEEP_INVESTIGATION",
                "TOOL_SELECTION",
                "TOOL_EXECUTION",
                "DEEP_OUTPUT_ANALYSIS",
                "DEEP_FINDING_DISCOVERY",
                "ATTACK_ANALYSIS",
                "RISK_ASSESSMENT",
                "FINAL_CONCLUSION",
                "REPORT_READY",
                "COMPLETED"
            ],
            default: "RECON_ANALYSIS",
        },
        currentStage: {
            type: String,
            default: "RECON_ANALYSIS",
        },
        currentFinding: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        currentFindingIndex: {
            type: Number,
            default: 0,
        },
        candidateFindings: {
            type: [candidateFindingSchema],
            default: [],
        },
        currentQuestion: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        studentAnswers: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        answerAttempts: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        hintsUsed: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        identifiedFindings: {
            type: [findingSchema],
            default: [],
        },
        evidence: {
            type: [evidenceSchema],
            default: [],
        },
        deepInvestigations: {
            type: [deepInvestigationSchema],
            default: [],
        },
        currentDeepIndex: {
            type: Number,
            default: 0,
        },
        toolRecommendations: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        toolExecutions: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        toolOutputs: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        deepFindings: {
            type: [findingSchema],
            default: [],
        },
        attackScenarios: {
            type: [attackScenarioSchema],
            default: [],
        },
        selectedAttackScenarios: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        riskAssessment: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        aiAnalyses: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        investigationTimeline: {
            type: [timelineSchema],
            default: [],
        },
        mission: {
            title: {
                type: String,
                default: DEFAULT_MISSION.title,
                trim: true,
            },
            description: {
                type: String,
                default: DEFAULT_MISSION.description,
                trim: true,
            },
        },
        objectives: {
            type: [objectiveSchema],
            default: () => DEFAULT_OBJECTIVES.map(obj => ({ ...obj })),
        },
        findings: {
            type: [findingSchema],
            default: [],
        },
        aiChatHistory: {
            type: [aiMessageSchema],
            default: [],
        },
        unlockedHints: {
            type: [hintSchema],
            default: [],
        },
        studentActions: {
            type: [studentActionSchema],
            default: [],
        },
        evaluation: {
            type: evaluationSchema,
            default: () => ({
                score: 20,
                grade: "In Progress",
                methodology: "Standard OSINT Reconnaissance Framework",
                strengths: ["Initial Reconnaissance ingestion completed"],
                improvements: ["Proceed through objective milestones and examine DNS/tech findings"],
                feedback: "Investigation initiated. Begin by exploring DNS resolution and server headers.",
                lastEvaluatedAt: new Date(),
            }),
        },
        finalConclusion: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        report: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        osintCorrelation: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        customRiskAssessment: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        generatedFindings: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        attackSurfaceMap: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        relationshipReviews: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        experienceLevel: {
            type: String,
            enum: ["beginner", "analyst"],
            default: "beginner",
        },
        guidanceState: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

investigationSchema.index({ user: 1, updatedAt: -1 });

const Investigation = mongoose.model("Investigation", investigationSchema);
Investigation.DEFAULT_MISSION = DEFAULT_MISSION;
Investigation.DEFAULT_OBJECTIVES = DEFAULT_OBJECTIVES;

module.exports = Investigation;
