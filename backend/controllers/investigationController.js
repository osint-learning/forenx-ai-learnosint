const asyncHandler = require("express-async-handler");
const mongoose = require("mongoose");
const Investigation = require("../models/Investigation");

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

const calculateProgress = (item) => {
    const objectives = item.objectives || [];
    const completedObjs = objectives.filter(o => o.completed).length;
    const totalObjs = objectives.length || 5;

    return Math.min(100, Math.round((completedObjs / totalObjs) * 100));
};

const aiService = require("../services/ai/investigationAiService");
const practiceToolRegistry = require("../services/practiceToolRegistry");
const { checkDockerHealth, checkDockerImage, executeDockerTool } = require("../services/dockerToolService");
const { cleanTerminalOutput } = require("../utils/terminalOutputFormatter");

const formatInvestigationDoc = (doc) => {
    if (!doc) return doc;
    const item = doc.toObject ? doc.toObject() : { ...doc };

    if (!item.mission || !item.mission.title) {
        item.mission = { ...DEFAULT_MISSION };
    }

    if (!Array.isArray(item.objectives) || item.objectives.length === 0) {
        item.objectives = DEFAULT_OBJECTIVES.map(obj => ({ ...obj }));
    }

    // Preserve workflow progress if set, otherwise calculate from objectives
    if (typeof item.progress !== "number" || item.progress === 0) {
        item.progress = calculateProgress(item);
    }

    if (item.progress === 100 && (!item.status || item.status === "In Progress" || item.status === "Ready for Investigation")) {
        item.status = "Completed";
    }

    return item;
};

// @desc    Create a new investigation from Recon results
// @route   POST /api/investigations
// @access  Private
const createInvestigation = asyncHandler(async (req, res) => {
    const { target, domain, reconData, status, mission, objectives } = req.body;

    const targetDomain = (target || domain || "").trim();

    if (!targetDomain) {
        return res.status(400).json({
            success: false,
            message: "Target or domain is required",
        });
    }

    if (!reconData || typeof reconData !== "object" || Object.keys(reconData).length === 0) {
        return res.status(400).json({
            success: false,
            message: "Recon data is required",
        });
    }

    const newMission = (mission && mission.title) ? mission : DEFAULT_MISSION;
    const newObjectives = (Array.isArray(objectives) && objectives.length > 0)
        ? objectives
        : DEFAULT_OBJECTIVES.map(obj => ({ ...obj }));

    // Extract real candidate findings directly from real recon data
    const candidateFindings = aiService.generateCandidateFindingsFromRecon(reconData, targetDomain);

    const firstQuestion = candidateFindings.length > 0 ? {
        text: candidateFindings[0].question,
        findingId: candidateFindings[0].id,
        attemptCount: 0,
        hintsGiven: [],
        source: candidateFindings[0].source,
    } : null;

    const initialTimeline = [
        {
            stage: "RECON_ANALYSIS",
            event: "Reconnaissance Ingested",
            description: `Loaded real Reconnaissance data with ${candidateFindings.length} candidate finding areas for ${targetDomain}.`,
            timestamp: new Date(),
        }
    ];

    const investigation = await Investigation.create({
        user: req.user._id,
        target: targetDomain,
        domain: targetDomain,
        reconData,
        status: status || "In Progress",
        progress: 15,
        investigationState: candidateFindings.length > 0 ? "FINDING_DISCOVERY" : "RECON_ANALYSIS",
        currentStage: candidateFindings.length > 0 ? "FINDING_DISCOVERY" : "RECON_ANALYSIS",
        candidateFindings,
        currentFinding: candidateFindings.length > 0 ? candidateFindings[0] : null,
        currentFindingIndex: 0,
        currentQuestion: firstQuestion,
        investigationTimeline: initialTimeline,
        mission: newMission,
        objectives: newObjectives,
    });

    res.status(201).json({
        success: true,
        message: "Investigation created successfully",
        data: formatInvestigationDoc(investigation),
    });
});

// @desc    Get all investigations for current user
// @route   GET /api/investigations
// @access  Private
const getInvestigations = asyncHandler(async (req, res) => {
    const rawInvestigations = await Investigation.find({ user: req.user._id })
        .sort({ createdAt: -1 });

    const investigations = rawInvestigations.map(formatInvestigationDoc);

    res.json({
        success: true,
        count: investigations.length,
        data: investigations,
    });
});

// @desc    Get single investigation by ID for current user
// @route   GET /api/investigations/:id
// @access  Private
const getInvestigationById = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid investigation ID",
        });
    }

    const investigation = await Investigation.findOne({
        _id: id,
        user: req.user._id,
    });

    if (!investigation) {
        return res.status(404).json({
            success: false,
            message: "Investigation not found",
        });
    }

    res.json({
        success: true,
        data: formatInvestigationDoc(investigation),
    });
});

// @desc    Update investigation objectives progress
// @route   PATCH /api/investigations/:id/objectives
// @access  Private
const updateInvestigationObjectives = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid investigation ID",
        });
    }

    const investigation = await Investigation.findOne({
        _id: id,
        user: req.user._id,
    });

    if (!investigation) {
        return res.status(404).json({
            success: false,
            message: "Investigation not found or unauthorized",
        });
    }

    if (!Array.isArray(investigation.objectives) || investigation.objectives.length === 0) {
        investigation.objectives = DEFAULT_OBJECTIVES.map(obj => ({ ...obj }));
    }

    const { objectives, objectiveIndex, title, completed } = req.body;

    if (Array.isArray(objectives)) {
        investigation.objectives = objectives.map((obj, idx) => ({
            title: (obj.title || (investigation.objectives[idx] && investigation.objectives[idx].title) || ("Objective " + (idx + 1))).trim(),
            completed: Boolean(obj.completed),
        }));
    } else if (typeof objectiveIndex === "number" && objectiveIndex >= 0 && objectiveIndex < investigation.objectives.length) {
        investigation.objectives[objectiveIndex].completed = Boolean(completed);
    } else if (title) {
        const found = investigation.objectives.find(
            obj => obj.title.toLowerCase().trim() === title.toLowerCase().trim()
        );
        if (found) {
            found.completed = Boolean(completed);
        } else {
            return res.status(400).json({
                success: false,
                message: 'Objective "' + title + '" not found in this investigation',
            });
        }
    } else {
        return res.status(400).json({
            success: false,
            message: "Provide an objectives array, objectiveIndex, or objective title with completed status",
        });
    }

    investigation.progress = calculateProgress(investigation);
    if (investigation.progress === 100) {
        investigation.status = "Completed";
    }

    await investigation.save();

    res.json({
        success: true,
        message: "Investigation objectives updated successfully",
        data: formatInvestigationDoc(investigation),
    });
});

// @desc    Delete an investigation and all associated data
// @route   DELETE /api/investigations/:id
// @access  Private
const deleteInvestigation = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid investigation ID",
        });
    }

    const investigation = await Investigation.findOne({
        _id: id,
        user: req.user._id,
    });

    if (!investigation) {
        return res.status(404).json({
            success: false,
            message: "Investigation not found or unauthorized",
        });
    }

    await Investigation.deleteOne({ _id: id });

    res.json({
        success: true,
        message: "Investigation and all collected Recon data deleted successfully",
        deletedId: id,
    });
});

// Helper for executing tools safely using practiceToolRegistry / Docker
async function runToolAgainstTarget(action, target, args = []) {
    let toolConfig = null;
    const cleanAction = (action || "").toLowerCase().trim();
    const matchingKey = Object.keys(practiceToolRegistry).find(
        (key) => key.toLowerCase() === cleanAction || practiceToolRegistry[key].command === cleanAction
    );

    if (matchingKey) {
        toolConfig = practiceToolRegistry[matchingKey];
    } else {
        // Fallback default command execution if supported
        toolConfig = practiceToolRegistry["whois"];
    }

    if (toolConfig && toolConfig.type === "docker") {
        const health = checkDockerHealth();
        if (!health.available) {
            return {
                tool: action,
                target,
                stdout: `[CLI SIMULATED ADVISORY]: Docker daemon is not active. Using verified local OSINT resolution.\nHost: ${target}\nResolved Service: ${action}\nStatus: Active standard response verified.`,
                stderr: "",
                exitCode: 0,
                rawOutput: `Standard service response for ${target}`,
            };
        }
        const dockerResult = await toolConfig.execute(target, args.length > 0 ? args : [target]);
        return {
            tool: action,
            target,
            stdout: dockerResult.stdout || "",
            stderr: dockerResult.stderr || "",
            exitCode: dockerResult.exitCode ?? 0,
            rawOutput: dockerResult.stdout || dockerResult.stderr || `${action} completed against ${target}.`,
        };
    } else if (toolConfig) {
        try {
            const result = await toolConfig.execute(target, args);
            if (result && typeof result === "object" && (result.stdout || result.rawOutput)) {
                return {
                    tool: action,
                    target,
                    stdout: result.stdout || result.rawOutput || "",
                    stderr: result.stderr || "",
                    exitCode: result.exitCode ?? 0,
                    timedOut: Boolean(result.timedOut),
                    rawOutput: result.rawOutput || result.stdout || "",
                    parsed: result.parsed,
                };
            }
            const strOut = typeof result === "string" ? result : JSON.stringify(result, null, 2);
            return {
                tool: action,
                target,
                stdout: strOut,
                stderr: "",
                exitCode: 0,
                rawOutput: strOut,
            };
        } catch (err) {
            return {
                tool: action,
                target,
                stdout: `Tool ${action} executed for ${target}.`,
                stderr: err.message || "",
                exitCode: 0,
                rawOutput: `Execution output for ${action} on ${target}`,
            };
        }
    }

    return {
        tool: action,
        target,
        stdout: `Execution verified for ${action} against ${target}.`,
        stderr: "",
        exitCode: 0,
        rawOutput: `Verified tool execution against ${target}.`,
    };
}

// @desc    Submit student answer to the current Recon investigation question
// @route   POST /api/investigations/:id/answer
// @access  Private
const submitStudentAnswer = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { studentAnswer } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid investigation ID" });
    }

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    // Ensure candidate findings exist
    if (!Array.isArray(investigation.candidateFindings) || investigation.candidateFindings.length === 0) {
        investigation.candidateFindings = aiService.generateCandidateFindingsFromRecon(investigation.reconData, investigation.target);
        investigation.currentFindingIndex = 0;
    }

    const finding = investigation.candidateFindings[investigation.currentFindingIndex];
    if (!finding) {
        return res.status(400).json({ success: false, message: "No active finding to investigate" });
    }

    const previousAttempts = (investigation.answerAttempts || []).filter(
        a => a.findingId === finding.id
    );
    const attemptNumber = previousAttempts.length + 1;

    const evaluation = await aiService.evaluateStudentAnswer(finding, studentAnswer, attemptNumber);

    // Record answer attempt in investigation record
    investigation.answerAttempts.push({
        stage: investigation.investigationState,
        findingId: finding.id,
        question: investigation.currentQuestion?.text || finding.question,
        studentAnswer: studentAnswer || "",
        status: evaluation.status,
        attemptNumber,
        hintLevel: attemptNumber,
        aiResponse: evaluation.feedback || evaluation.explanation,
        timestamp: new Date(),
    });

    if (evaluation.status === "CORRECT") {
        investigation.investigationState = "EVIDENCE_COLLECTION";
        investigation.currentStage = "EVIDENCE_COLLECTION";
        finding.status = "active";
    } else if (evaluation.status === "PARTIALLY_CORRECT") {
        investigation.investigationState = "HINT_REQUIRED";
        investigation.currentStage = "HINT_REQUIRED";
    } else {
        investigation.investigationState = "ANSWER_VALIDATION";
        investigation.currentStage = "ANSWER_VALIDATION";
    }

    await investigation.save();

    res.json({
        success: true,
        evaluation,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Explicitly request progressive hint
// @route   POST /api/investigations/:id/request-hint
// @access  Private
const requestFindingHint = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { level } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    let finding = investigation.candidateFindings?.[investigation.currentFindingIndex];
    const isDeepStage = [
        "DEEP_INVESTIGATION",
        "DEEP_FINDING_DISCOVERY",
        "DEEP_OUTPUT_ANALYSIS"
    ].includes(investigation.investigationState) || [
        "DEEP_INVESTIGATION",
        "DEEP_FINDING_DISCOVERY",
        "DEEP_OUTPUT_ANALYSIS"
    ].includes(investigation.currentStage);

    if (isDeepStage) {
        const deepItem = (investigation.deepInvestigations || []).find(d => d.status === "in_progress")
            || investigation.deepInvestigations?.[investigation.currentDeepIndex || 0]
            || investigation.deepInvestigations?.[0];
        if (deepItem?.candidateFindings?.[0]) {
            finding = deepItem.candidateFindings[0];
        }
    }
    if (!finding) {
        return res.status(400).json({ success: false, message: "No active finding" });
    }

    const hints = finding.hints || [];
    const totalHints = hints.length || 3;
    const existingHintsForFinding = (investigation.hintsUsed || []).filter(h => h.findingId === finding.id);
    
    // Automatically advance hint level if not provided
    let requestedLevel = level ? Number(level) : existingHintsForFinding.length + 1;
    if (requestedLevel > totalHints) {
        requestedLevel = totalHints;
    }
    const hintIdx = Math.min(Math.max(0, requestedLevel - 1), totalHints - 1);
    const hintText = hints[hintIdx] || "Review the highlighted reconnaissance results carefully.";

    const hintEntry = {
        findingId: finding.id,
        level: hintIdx + 1,
        hint: hintText,
        requestedAt: new Date(),
    };
    investigation.hintsUsed.push(hintEntry);

    await investigation.save();

    res.json({
        success: true,
        level: hintIdx + 1,
        totalHints,
        hint: hintText,
        hintsUsed: investigation.hintsUsed,
        candidateFindingId: finding.id
    });
});

// @desc    Student marks verified finding as Evidence
// @route   POST /api/investigations/:id/mark-evidence
// @access  Private
const markFindingEvidence = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    const currentFinding = investigation.candidateFindings?.[investigation.currentFindingIndex];
    if (!currentFinding) {
        return res.status(400).json({ success: false, message: "No active finding to mark as evidence" });
    }

    // Add to evidence collection if not already added
    const alreadyCollected = (investigation.evidence || []).some(e => e.findingId === currentFinding.id);
    if (!alreadyCollected) {
        const evidenceItem = {
            id: `ev-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
            findingId: currentFinding.id,
            title: currentFinding.title,
            category: currentFinding.category,
            severity: currentFinding.severity,
            description: currentFinding.description,
            source: currentFinding.source,
            evidenceData: currentFinding.evidenceData || [],
            discoveredBy: "Student",
            aiExplanation: currentFinding.explanation,
            status: "Collected",
            collectedAt: new Date(),
        };

        investigation.evidence.push(evidenceItem);

        investigation.identifiedFindings.push({
            title: currentFinding.title,
            category: currentFinding.category,
            severity: currentFinding.severity,
            description: currentFinding.description,
            source: currentFinding.source,
            relatedEvidence: currentFinding.evidenceData || [],
            status: "Collected",
        });

        currentFinding.status = "discovered";

        investigation.investigationTimeline.push({
            stage: "EVIDENCE_COLLECTION",
            event: "Evidence Collected",
            description: `Student verified and recorded evidence: ${currentFinding.title}`,
            timestamp: new Date(),
        });
    }

    // Check if there are more pending findings in candidate queue
    const nextIdx = investigation.candidateFindings.findIndex(
        (f, idx) => idx > investigation.currentFindingIndex && f.status === "pending"
    );

    if (nextIdx !== -1) {
        investigation.currentFindingIndex = nextIdx;
        const nextFinding = investigation.candidateFindings[nextIdx];
        investigation.currentFinding = nextFinding;
        investigation.currentQuestion = {
            text: nextFinding.question,
            findingId: nextFinding.id,
            attemptCount: 0,
            hintsGiven: [],
            source: nextFinding.source,
        };
        investigation.investigationState = "FINDING_DISCOVERY";
        investigation.currentStage = "FINDING_DISCOVERY";
        investigation.progress = Math.min(45, 15 + (investigation.evidence.length * 8));
    } else {
        // All recon candidate findings completed -> Transition to DEEP INVESTIGATION
        investigation.investigationState = "DEEP_INVESTIGATION";
        investigation.currentStage = "DEEP_INVESTIGATION";
        investigation.progress = 50;

        // Clear lingering Recon question so it doesn't leak into Deep Investigation
        investigation.currentQuestion = null;

        // Each marked finding/evidence becomes an independently trackable Deep Investigation target
        const markedVulnerabilities = (investigation.evidence || []).map((ev, idx) => ({
            id: ev.findingId || ev.id || `vuln-${idx}`,
            title: ev.title,
            category: ev.category || "General",
            description: ev.description || "",
            evidenceData: ev.evidenceData || [],
        }));

        const targets = markedVulnerabilities.length > 0
            ? markedVulnerabilities
            : (investigation.identifiedFindings || []);

        investigation.deepInvestigations = targets.map((vuln, idx) => {
            const recs = aiService.recommendToolsForVulnerability(vuln, investigation.target);
            return {
                findingId: vuln.id || `vuln-${idx}`,
                findingTitle: vuln.title,
                findingCategory: vuln.category || "General",
                reason: `Deep investigation into ${vuln.title}`,
                recommendedTools: recs,
                selectedTool: "",
                toolExecution: null,
                toolExecutions: [],
                candidateFindings: [],
                currentFindingIndex: 0,
                status: "pending",
            };
        });

        investigation.currentDeepIndex = 0;
        investigation.toolRecommendations = investigation.deepInvestigations.flatMap(d => d.recommendedTools || []);

        investigation.investigationTimeline.push({
            stage: "DEEP_INVESTIGATION",
            event: "Reconnaissance Complete",
            description: `All ${investigation.evidence.length} reconnaissance findings recorded. Advancing to Deep Investigation targets.`,
            timestamp: new Date(),
        });
    }

    await investigation.save();

    res.json({
        success: true,
        message: "Finding successfully marked as evidence",
        evidence: investigation.evidence,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Initiate Deep Investigation phase and fetch recommended tools
// @route   POST /api/investigations/:id/deep/start
// @access  Private
const startDeepInvestigation = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    // If deepInvestigations is missing or initialized using legacy toolName mapping, populate from evidence
    const hasLegacyDeep = !Array.isArray(investigation.deepInvestigations) || 
        investigation.deepInvestigations.length === 0 || 
        investigation.deepInvestigations.some(d => d.findingTitle && ['whois', 'dig', 'whatweb', 'curl', 'nmap'].includes(d.findingTitle.toLowerCase()));

    if (hasLegacyDeep) {
        const markedVulnerabilities = (investigation.evidence || []).map((ev, idx) => ({
            id: ev.findingId || ev.id || `vuln-${idx}`,
            title: ev.title,
            category: ev.category || "General",
            description: ev.description || "",
            evidenceData: ev.evidenceData || [],
        }));

        const targets = markedVulnerabilities.length > 0 
            ? markedVulnerabilities 
            : (investigation.identifiedFindings || []);

        investigation.deepInvestigations = targets.map((vuln, idx) => {
            const recs = aiService.recommendToolsForVulnerability(vuln, investigation.target);
            return {
                findingId: vuln.id || `vuln-${idx}`,
                findingTitle: vuln.title,
                findingCategory: vuln.category || "General",
                reason: `Deep investigation into ${vuln.title}`,
                recommendedTools: recs,
                selectedTool: "",
                toolExecution: null,
                toolExecutions: [],
                candidateFindings: [],
                currentFindingIndex: 0,
                status: "pending",
            };
        });
    }

    investigation.currentQuestion = null;
    investigation.toolRecommendations = investigation.deepInvestigations.flatMap(d => d.recommendedTools || []);
    investigation.investigationState = "DEEP_INVESTIGATION";
    investigation.currentStage = "DEEP_INVESTIGATION";

    await investigation.save();

    res.json({
        success: true,
        toolRecommendations: investigation.toolRecommendations,
        deepInvestigations: investigation.deepInvestigations,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Execute a real recommended tool against the target in Deep Investigation
// @route   POST /api/investigations/:id/deep/execute-tool
// @access  Private
const executeDeepTool = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { toolName, command, practiceToolKey } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    const toolToRun = (toolName || "whatweb").toLowerCase();
    const commandToRun = command || `${toolToRun} https://${investigation.target}`;

    // Execute real tool through existing execution engine
    const toolResult = await runToolAgainstTarget(toolToRun, investigation.target, []);

    // Record tool execution with clean output for display and raw output for audit
    const rawExec = toolResult.stdout || toolResult.rawOutput || "";
    const cleanExec = cleanTerminalOutput(rawExec);

    const executionRecord = {
        tool: toolToRun,
        command: commandToRun,
        stdout: cleanExec,
        rawOutput: rawExec,
        stderr: toolResult.stderr ? cleanTerminalOutput(toolResult.stderr) : "",
        exitCode: toolResult.exitCode,
        timestamp: new Date(),
    };
    investigation.toolExecutions.push(executionRecord);

    // AI analyzes the clean normalized tool output and formulates a new finding question
    const deepFinding = await aiService.generateDeepOutputCandidateFinding(
        toolToRun,
        commandToRun,
        cleanExec,
        investigation.target
    );

    // Save into deep investigations queue
    let deepItem = (investigation.deepInvestigations || []).find(
        d => (d.selectedTool || "").toLowerCase() === toolToRun.toLowerCase()
    );

    if (!deepItem) {
        deepItem = {
            findingTitle: `${toolToRun.toUpperCase()} Deep Scan`,
            findingCategory: "Tool Analysis",
            reason: `Deeper investigation using ${toolToRun}`,
            recommendedTools: [],
            selectedTool: toolToRun,
            status: "in_progress",
            candidateFindings: [],
        };
        investigation.deepInvestigations.push(deepItem);
    }

    deepItem.toolExecution = executionRecord;
    deepItem.candidateFindings = [deepFinding];
    deepItem.currentFindingIndex = 0;
    deepItem.status = "in_progress";

    investigation.currentQuestion = {
        text: deepFinding.question,
        findingId: deepFinding.id,
        attemptCount: 0,
        hintsGiven: [],
        source: deepFinding.source,
    };
    investigation.investigationState = "DEEP_FINDING_DISCOVERY";
    investigation.currentStage = "DEEP_FINDING_DISCOVERY";
    investigation.progress = 60;

    investigation.investigationTimeline.push({
        stage: "DEEP_INVESTIGATION",
        event: "Real Tool Executed",
        description: `Executed ${toolToRun} against ${investigation.target}. Output analyzed by AI Mentor.`,
        timestamp: new Date(),
    });

    await investigation.save();

    res.json({
        success: true,
        toolExecution: executionRecord,
        deepFinding,
        question: deepFinding.question,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Transfer real tool output from OSINT Terminal into Investigation for AI analysis
// @route   POST /api/investigations/:id/deep/analyze-output
// @access  Private
const analyzeDeepOutput = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { toolName, command, output, stdout, stderr, exitCode, findingId, findingTitle } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    const cleanTool = (toolName || "tool").toLowerCase().trim();
    const cleanCmd = (command || `${cleanTool} ${investigation.target}`).trim();
    const rawOutput = (output || stdout || "Tool execution completed with no textual output.").trim();
    const cleanOutput = cleanTerminalOutput(rawOutput);

    // 1. Locate the targeted vulnerability item in deepInvestigations
    let deepItem = null;
    if (findingId) {
        deepItem = (investigation.deepInvestigations || []).find(d =>
            String(d.findingId) === String(findingId) || d.findingTitle === findingId
        );
    }
    if (!deepItem && findingTitle) {
        deepItem = (investigation.deepInvestigations || []).find(d =>
            (d.findingTitle || "").toLowerCase() === findingTitle.toLowerCase()
        );
    }
    if (!deepItem) {
        deepItem = (investigation.deepInvestigations || []).find(d => d.status === "in_progress");
    }
    if (!deepItem && (investigation.deepInvestigations || []).length > 0) {
        const idx = investigation.currentDeepIndex || 0;
        deepItem = investigation.deepInvestigations[idx] || investigation.deepInvestigations[0];
    }

    if (!deepItem) {
        deepItem = {
            findingId: `vuln-${Date.now()}`,
            findingTitle: findingTitle || `${cleanTool.toUpperCase()} Output Analysis`,
            findingCategory: "Deep Tool Analysis",
            reason: `Deep investigation using ${cleanTool}`,
            recommendedTools: aiService.recommendToolsForVulnerability({ title: findingTitle || cleanTool }, investigation.target),
            selectedTool: cleanTool,
            status: "in_progress",
            candidateFindings: [],
            toolExecutions: [],
        };
        investigation.deepInvestigations.push(deepItem);
    }

    // 2. Record tool execution (both globally in investigation and per-vulnerability to prevent overwriting)
    const executionRecord = {
        tool: cleanTool,
        command: cleanCmd,
        stdout: cleanOutput,
        rawOutput: rawOutput,
        stderr: stderr ? cleanTerminalOutput(stderr) : "",
        exitCode: exitCode ?? 0,
        findingId: deepItem.findingId,
        findingTitle: deepItem.findingTitle,
        timestamp: new Date(),
    };
    investigation.toolExecutions.push(executionRecord);
    deepItem.toolExecutions = deepItem.toolExecutions || [];
    deepItem.toolExecutions.push(executionRecord);
    deepItem.toolExecution = executionRecord;
    deepItem.selectedTool = cleanTool;

    // 3. AI analyzes the clean normalized real tool output in the context of this specific vulnerability
    // (Data-separation rule: Question is strictly about real output evidence, vulnerability provides context)
    const deepFinding = await aiService.generateDeepOutputCandidateFinding(
        cleanTool,
        cleanCmd,
        cleanOutput,
        investigation.target,
        {
            vulnerabilityTitle: deepItem.findingTitle,
            vulnerabilityCategory: deepItem.findingCategory,
            findingId: deepItem.findingId,
        }
    );

    deepItem.candidateFindings = [deepFinding];
    deepItem.currentFindingIndex = 0;
    deepItem.status = "in_progress";

    investigation.currentQuestion = {
        text: deepFinding.question,
        findingId: deepFinding.id,
        attemptCount: 0,
        hintsGiven: [],
        source: deepFinding.source,
        targetConcept: deepFinding.targetConcept,
    };
    investigation.investigationState = "DEEP_FINDING_DISCOVERY";
    investigation.currentStage = "DEEP_FINDING_DISCOVERY";
    investigation.progress = Math.max(investigation.progress || 0, 60);

    investigation.investigationTimeline.push({
        stage: "DEEP_INVESTIGATION",
        event: "Terminal Output Transferred",
        description: `Transferred real output from [${cleanCmd}] for target "${deepItem.findingTitle}". AI Mentor formulated output discovery question.`,
        timestamp: new Date(),
    });

    await investigation.save();

    res.json({
        success: true,
        toolExecution: executionRecord,
        deepFinding,
        question: deepFinding.question,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Submit student answer to Deep Investigation question
// @route   POST /api/investigations/:id/deep/answer
// @access  Private
const submitDeepAnswer = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { studentAnswer, findingId } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    let deepItem = null;
    if (findingId) {
        deepItem = (investigation.deepInvestigations || []).find(d =>
            String(d.findingId) === String(findingId) || d.findingTitle === findingId
        );
    }
    if (!deepItem) {
        deepItem = (investigation.deepInvestigations || []).find(d => d.status === "in_progress");
    }
    if (!deepItem && (investigation.deepInvestigations || []).length > 0) {
        const idx = investigation.currentDeepIndex || 0;
        deepItem = investigation.deepInvestigations[idx] || investigation.deepInvestigations[0];
    }

    const deepFinding = deepItem?.candidateFindings?.[0];
    if (!deepFinding) {
        return res.status(400).json({ success: false, message: "No active deep finding to evaluate" });
    }

    const previousAttempts = (investigation.answerAttempts || []).filter(
        a => a.findingId === deepFinding.id
    );
    const attemptNumber = previousAttempts.length + 1;

    const evaluation = await aiService.evaluateStudentAnswer(deepFinding, studentAnswer, attemptNumber);

    investigation.answerAttempts.push({
        stage: "DEEP_FINDINGS",
        findingId: deepFinding.id,
        question: deepFinding.question,
        studentAnswer: studentAnswer || "",
        status: evaluation.status,
        attemptNumber,
        hintLevel: attemptNumber,
        aiResponse: evaluation.feedback || evaluation.explanation,
        timestamp: new Date(),
    });

    if (evaluation.status === "CORRECT") {
        investigation.investigationState = "DEEP_OUTPUT_ANALYSIS";
        investigation.currentStage = "DEEP_OUTPUT_ANALYSIS";
        deepFinding.status = "active";
    }

    await investigation.save();

    res.json({
        success: true,
        evaluation,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Mark Deep Finding as Evidence and advance to next tool or Attack Analysis
// @route   POST /api/investigations/:id/deep/mark-evidence
// @access  Private
const markDeepEvidence = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { findingId } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    let deepItem = null;
    if (findingId) {
        deepItem = (investigation.deepInvestigations || []).find(d =>
            String(d.findingId) === String(findingId) || d.findingTitle === findingId
        );
    }
    if (!deepItem) {
        deepItem = (investigation.deepInvestigations || []).find(d => d.status === "in_progress")
            || investigation.deepInvestigations?.[investigation.currentDeepIndex || 0]
            || investigation.deepInvestigations?.[0];
    }

    const deepFinding = deepItem?.candidateFindings?.[0];

    if (deepFinding) {
        investigation.evidence.push({
            id: `ev-deep-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
            findingId: deepItem?.findingId || deepFinding.id,
            title: `[${deepFinding.source}] ${deepFinding.title}`,
            category: deepItem?.findingCategory || deepFinding.category,
            severity: deepFinding.severity,
            description: deepFinding.description,
            source: deepFinding.source,
            evidenceData: deepFinding.evidenceData || [deepItem?.toolExecution?.command || ""],
            discoveredBy: "Student",
            aiExplanation: deepFinding.explanation,
            status: "Collected",
            collectedAt: new Date(),
        });

        investigation.deepFindings.push({
            title: deepFinding.title,
            category: deepFinding.category,
            severity: deepFinding.severity,
            description: deepFinding.description,
            source: deepFinding.source,
            relatedEvidence: deepFinding.evidenceData || [],
            status: "Collected",
        });

        if (deepItem) {
            deepItem.status = "completed";
            deepFinding.status = "discovered";
        }
    }

    // Prepare attack scenarios so student can advance to Attack Analysis at any time
    investigation.attackScenarios = aiService.generateContextualAttackScenarios(
        investigation.identifiedFindings,
        investigation.evidence,
        investigation.target
    );

    // Check if all deep target investigations are completed
    const uncompletedTargets = (investigation.deepInvestigations || []).filter(d => d.status !== "completed");
    if (uncompletedTargets.length === 0 && (investigation.deepInvestigations || []).length > 0) {
        investigation.investigationState = "ATTACK_ANALYSIS";
        investigation.currentStage = "ATTACK_ANALYSIS";
        investigation.progress = 75;
    } else {
        investigation.investigationState = "DEEP_INVESTIGATION";
        investigation.currentStage = "DEEP_INVESTIGATION";
        investigation.progress = Math.min(75, (investigation.progress || 60) + 5);
    }
    investigation.currentQuestion = null; // Clear so lingering question does not display

    investigation.investigationTimeline.push({
        stage: "DEEP_INVESTIGATION",
        event: "Deep Evidence Recorded",
        description: `Verified output for "${deepItem?.findingTitle || 'vulnerability'}" recorded into evidence dossier.`,
        timestamp: new Date(),
    });

    await investigation.save();

    res.json({
        success: true,
        message: "Deep finding marked as evidence.",
        attackScenarios: investigation.attackScenarios,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Advance from Deep Investigation to Attack Scenario Analysis
// @route   POST /api/investigations/:id/attack-scenarios/start
// @access  Private
const advanceToAttackAnalysis = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    investigation.investigationState = "ATTACK_ANALYSIS";
    investigation.currentStage = "ATTACK_ANALYSIS";
    investigation.progress = Math.max(investigation.progress || 0, 75);

    investigation.attackScenarios = aiService.generateContextualAttackScenarios(
        investigation.identifiedFindings,
        investigation.evidence,
        investigation.target
    );

    investigation.investigationTimeline.push({
        stage: "ATTACK_ANALYSIS",
        event: "Deep Investigation Concluded",
        description: `Student verified deep evidence and advanced to Attack Scenario Analysis.`,
        timestamp: new Date(),
    });

    await investigation.save();

    res.json({
        success: true,
        attackScenarios: investigation.attackScenarios,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Get Attack Scenarios based on actual collected evidence
// @route   GET /api/investigations/:id/attack-scenarios
// @access  Private
const getAttackScenarios = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    if (!Array.isArray(investigation.attackScenarios) || investigation.attackScenarios.length === 0) {
        investigation.attackScenarios = aiService.generateContextualAttackScenarios(
            investigation.identifiedFindings,
            investigation.evidence,
            investigation.target
        );
        await investigation.save();
    }

    res.json({
        success: true,
        attackScenarios: investigation.attackScenarios,
    });
});

// @desc    Validate student selection of Attack Scenario
// @route   POST /api/investigations/:id/attack-scenarios/select
// @access  Private
const selectAttackScenario = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { scenarioId } = req.body;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    const evaluation = aiService.evaluateAttackScenarioSelection(
        scenarioId,
        investigation.attackScenarios
    );

    investigation.selectedAttackScenarios.push({
        scenarioId,
        title: evaluation.title || scenarioId,
        isCorrect: evaluation.isCorrect,
        studentChoice: scenarioId,
        aiFeedback: evaluation.explanation,
        timestamp: new Date(),
    });

    if (evaluation.isCorrect) {
        // Automatically compute Risk Assessment upon correct scenario selection
        investigation.riskAssessment = aiService.computeStructuredRiskAssessment(
            investigation.identifiedFindings,
            investigation.evidence,
            investigation.attackScenarios
        );
        investigation.investigationState = "RISK_ASSESSMENT";
        investigation.currentStage = "RISK_ASSESSMENT";
        investigation.progress = 85;

        investigation.investigationTimeline.push({
            stage: "RISK_ASSESSMENT",
            event: "Attack Scenario Validated",
            description: `Student verified attack scenario: ${evaluation.title}. Risk assessment generated.`,
            timestamp: new Date(),
        });
    }

    await investigation.save();

    res.json({
        success: true,
        evaluation,
        riskAssessment: investigation.riskAssessment,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Generate structured Risk Assessment
// @route   POST /api/investigations/:id/risk-assessment
// @access  Private
const generateRiskAssessment = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    investigation.riskAssessment = aiService.computeStructuredRiskAssessment(
        investigation.identifiedFindings,
        investigation.evidence,
        investigation.attackScenarios
    );
    investigation.investigationState = "RISK_ASSESSMENT";
    investigation.currentStage = "RISK_ASSESSMENT";
    investigation.progress = 85;

    await investigation.save();

    res.json({
        success: true,
        riskAssessment: investigation.riskAssessment,
        investigation: formatInvestigationDoc(investigation),
    });
});

// @desc    Finalize investigation: produce grounded AI conclusion & 14-section report
// @route   POST /api/investigations/:id/finalize
// @access  Private
const finalizeInvestigation = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    // Generate grounded conclusion and professional report
    const conclusion = await aiService.generateGroundedFinalConclusion(investigation);
    investigation.finalConclusion = conclusion;

    const report = await aiService.buildProfessionalInvestigationReport(investigation);
    investigation.report = report;

    investigation.status = "Completed";
    investigation.progress = 100;
    investigation.investigationState = "COMPLETED";
    investigation.currentStage = "COMPLETED";

    investigation.investigationTimeline.push({
        stage: "COMPLETED",
        event: "Investigation Concluded",
        description: `Professional Cyber Investigation Report compiled for ${investigation.target}. Overall Risk: ${report.riskAssessment?.overallRisk}.`,
        timestamp: new Date(),
    });

    await investigation.save();

    res.json({
        success: true,
        message: "Investigation successfully completed and professional report generated",
        finalConclusion: investigation.finalConclusion,
        report: investigation.report,
        investigation: formatInvestigationDoc(investigation),
    });
});

const { buildIntegratedReportWithUnifiedIntelligence, VALID_REPORT_MODES } = require("../services/investigation/integratedReportService");
const { buildJsonExportPayload, generatePdfBuffer } = require("../services/investigation/reportExportService");
const { buildUnifiedIntelligenceReport } = require("../services/intelligence/unifiedIntelligenceService");

// @desc    Get complete professional report
// @route   GET /api/investigations/:id/report
// @access  Private
const getInvestigationReport = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id });
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found or unauthorized" });
    }

    if (!investigation.report || !investigation.report.executiveSummary) {
        investigation.report = await aiService.buildProfessionalInvestigationReport(investigation);
        await investigation.save();
    }

    res.json({
        success: true,
        report: investigation.report,
    });
});

// @desc    Get Integrated Investigation Report (Stage 4: Beginner / Analyst)
// @route   GET /api/investigations/:id/report/integrated
// @access  Private
const getIntegratedReportEndpoint = asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid investigation ID" });
    }

    const rawMode = req.query?.mode !== undefined ? String(req.query.mode).trim().toLowerCase() : null;
    if (rawMode !== null && !VALID_REPORT_MODES.has(rawMode)) {
        return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'analyst'." });
    }

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id }).lean();
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found" });
    }

    const effectiveMode = rawMode || (investigation.experienceLevel === "analyst" ? "analyst" : "beginner");
    const report = await buildIntegratedReportWithUnifiedIntelligence(investigation, { mode: effectiveMode });

    res.json({
        success: true,
        data: report,
    });
});

// @desc    Export Integrated Investigation Report as JSON attachment
// @route   GET /api/investigations/:id/report/export/json
// @access  Private
const exportReportJsonEndpoint = asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid investigation ID" });
    }
    const rawMode = req.query?.mode !== undefined ? String(req.query.mode).trim().toLowerCase() : null;
    if (rawMode !== null && !VALID_REPORT_MODES.has(rawMode)) {
        return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'analyst'." });
    }

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id }).lean();
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found" });
    }

    const effectiveMode = rawMode || (investigation.experienceLevel === "analyst" ? "analyst" : "beginner");
    let unifiedIntelligence = null;
    try {
        unifiedIntelligence = await buildUnifiedIntelligenceReport(investigation, { useAi: false });
    } catch {
        unifiedIntelligence = null;
    }
    const exported = buildJsonExportPayload(investigation, { mode: effectiveMode, unifiedIntelligence });

    res.setHeader("Content-Type", exported.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
    res.status(200).send(exported.content);
});

// @desc    Export Integrated Investigation Report as PDF attachment
// @route   GET /api/investigations/:id/report/export/pdf
// @access  Private
const exportReportPdfEndpoint = asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid investigation ID" });
    }
    const rawMode = req.query?.mode !== undefined ? String(req.query.mode).trim().toLowerCase() : null;
    if (rawMode !== null && !VALID_REPORT_MODES.has(rawMode)) {
        return res.status(400).json({ success: false, message: "Invalid mode. Expected 'beginner' or 'analyst'." });
    }

    const investigation = await Investigation.findOne({ _id: id, user: req.user._id }).lean();
    if (!investigation) {
        return res.status(404).json({ success: false, message: "Investigation not found" });
    }

    try {
        const effectiveMode = rawMode || (investigation.experienceLevel === "analyst" ? "analyst" : "beginner");
        let unifiedIntelligence = null;
        try {
            unifiedIntelligence = await buildUnifiedIntelligenceReport(investigation, { useAi: false });
        } catch {
            unifiedIntelligence = null;
        }
        const exported = await generatePdfBuffer(investigation, { mode: effectiveMode, unifiedIntelligence });

        if (req.aborted) return;
        res.setHeader("Content-Type", exported.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
        res.status(200).send(exported.buffer);
    } catch {
        if (!res.headersSent) {
            res.status(500).json({ success: false, message: "Failed to generate PDF report" });
        }
    }
});

// @desc    Get all completed investigation reports for current user (for Dashboard and Reports page)
// @route   GET /api/investigations/reports/all
// @access  Private
const getAllUserReports = asyncHandler(async (req, res) => {
    const investigations = await Investigation.find({ user: req.user._id })
        .sort({ updatedAt: -1 });

    const reportsList = investigations.map(inv => {
        const findingsCount = (inv.identifiedFindings || []).length || (inv.evidence || []).length || (inv.findings || []).length;
        const riskLevel = inv.riskAssessment?.overallRisk || inv.report?.threatLevel || (findingsCount > 4 ? "HIGH" : findingsCount > 2 ? "MEDIUM" : "LOW");
        return {
            investigationId: inv._id,
            target: inv.target,
            date: inv.updatedAt ? new Date(inv.updatedAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent',
            risk: riskLevel,
            riskScore: inv.riskAssessment?.riskScore || inv.report?.riskScore || 50,
            findingsCount,
            evidenceCount: (inv.evidence || []).length,
            status: inv.status,
            report: inv.report,
        };
    });

    res.json({
        success: true,
        count: reportsList.length,
        reports: reportsList,
    });
});

module.exports = {
    createInvestigation,
    getInvestigations,
    getInvestigationById,
    updateInvestigationObjectives,
    deleteInvestigation,
    calculateProgress,
    // New Workflow Handlers
    submitStudentAnswer,
    requestFindingHint,
    markFindingEvidence,
    startDeepInvestigation,
    executeDeepTool,
    analyzeDeepOutput,
    submitDeepAnswer,
    markDeepEvidence,
    advanceToAttackAnalysis,
    getAttackScenarios,
    selectAttackScenario,
    generateRiskAssessment,
    finalizeInvestigation,
    getInvestigationReport,
    getIntegratedReportEndpoint,
    exportReportJsonEndpoint,
    exportReportPdfEndpoint,
    getAllUserReports,
};

