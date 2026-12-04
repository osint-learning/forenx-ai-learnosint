const asyncHandler = require("express-async-handler");

const Lab = require("../models/Lab");
const LabProgress = require("../models/LabProgress");


// ======================================================
// GET ALL ACTIVE LABS
// ======================================================

const getLabs = asyncHandler(async (req, res) => {

    const labs = await Lab.find({
        isActive: true,
    }).sort({
        createdAt: 1,
    });

    const progressRecords =
        await LabProgress.find({
            user: req.user._id,
            lab: {
                $in: labs.map(lab => lab._id),
            },
        });

    const progressMap = new Map(
        progressRecords.map(progress => [
            progress.lab.toString(),
            progress,
        ])
    );

    const labsWithProgress = labs.map(lab => {

        const progress =
            progressMap.get(
                lab._id.toString()
            );

        const objectives = lab.objectives.map(
            (objective, index) => {

                const savedObjective =
                    progress?.objectives?.find(
                        item =>
                            item.objectiveIndex ===
                            index
                    );

                return {
                    ...objective.toObject(),
                    completed: savedObjective?.completed === true,
                };
            }
        );

        return {
            ...lab.toObject(),

            objectives,

            progress: {
                completed:
                    progress?.completed ||
                    false,

                xpAwarded:
                    progress?.xpAwarded ||
                    false,

                objectives:
                    progress?.objectives || [],
            },
        };
    });

    res.json({
        success: true,
        count: labsWithProgress.length,
        data: labsWithProgress,
    });
});

// ======================================================
// GET SINGLE LAB + USER PROGRESS
// ======================================================

const getLabById = asyncHandler(async (req, res) => {

    const lab = await Lab.findOne({
        _id: req.params.id,
        isActive: true,
    });

    if (!lab) {
        return res.status(404).json({
            success: false,
            message: "Lab not found",
        });
    }

    const progress = await LabProgress.findOne({
        user: req.user._id,
        lab: lab._id,
    });

    res.json({
        success: true,

        data: lab,

        progress: progress || {
            objectives: [],
            completed: false,
            xpAwarded: false,
        },
    });
});


// ======================================================
// ANSWER NORMALIZATION
// ======================================================

const normalizeAnswer = (value) => {

    if (
        value === undefined ||
        value === null
    ) {
        return "";
    }

    return String(value)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
};


// ======================================================
// GET EXPECTED VALUE FROM REAL OUTPUT
// ======================================================

const getExpectedValue = (
    output,
    expectedField
) => {
    if (!output || !expectedField) {
        return null;
    }

    // ==========================================
    // WHOIS OUTPUT
    // ==========================================

    const whois =
        output.whois ||
        output.data?.whois ||
        null;

    switch (expectedField) {
        case "registrar":
            return (
                whois?.registrar ||
                null
            );

        case "creationDate":
            return (
                whois?.created ||
                whois?.creationDate ||
                null
            );

        case "updatedDate":
            return (
                whois?.updated ||
                whois?.updatedDate ||
                null
            );

        case "expirationDate":
            return (
                whois?.expires ||
                whois?.expirationDate ||
                null
            );

        case "nameServer":
            if (
                Array.isArray(
                    whois?.nameServers
                )
            ) {
                return whois.nameServers;
            }

            return (
                whois?.nameServers ||
                null
            );

        case "dnssec":
            return (
                whois?.dnssec ||
                null
            );

        case "status":
            return (
                whois?.status ||
                null
            );

        case "registrant":
            return (
                whois?.registrant ||
                null
            );

        case "whois":
            return whois
                ? "available"
                : null;

        // ==========================================
        // NSLOOKUP OUTPUT
        // ==========================================

        case "server":
            return (
                output.server ||
                null
            );

        case "serverAddress":
            return (
                output.serverAddress ||
                null
            );

        case "address":
        case "addresses":
            return (
                Array.isArray(output.addresses)
                    ? output.addresses
                    : output.addresses
                        ? [output.addresses]
                        : null
            );
        case "responseType":
            return output.responseType || null;
        // ==========================================
        // GENERIC DIRECT OUTPUT FIELD
        // ==========================================

        default:
            if (
                Object.prototype.hasOwnProperty.call(
                    output,
                    expectedField
                )
            ) {
                return output[expectedField];
            }

            return null;
    }
};

// ======================================================
// EVALUATE LAB ANSWER
// ======================================================

const evaluateLabAnswer =
    asyncHandler(async (req, res) => {

        const {
            objectiveIndex,
            answer,
            output,
        } = req.body;


        // ----------------------------------------------
        // VALIDATION
        // ----------------------------------------------

        if (
            objectiveIndex === undefined ||
            objectiveIndex === null
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Objective index is required",
            });
        }


        if (
            answer === undefined ||
            answer === null ||
            typeof answer !== "string" ||
            !answer.trim()
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Answer is required",
            });
        }


        if (!output) {
            return res.status(400).json({
                success: false,
                message:
                    "Command output is required before evaluating the answer",
            });
        }


        // ----------------------------------------------
        // GET LAB
        // ----------------------------------------------

        const lab =
            await Lab.findOne({
                _id: req.params.id,
                isActive: true,
            });


        if (!lab) {
            return res.status(404).json({
                success: false,
                message:
                    "Lab not found",
            });
        }


        // ----------------------------------------------
        // GET OBJECTIVE
        // ----------------------------------------------

        const objective =
            lab.objectives[
                objectiveIndex
            ];


        if (!objective) {
            return res.status(404).json({
                success: false,
                message:
                    "Objective not found",
            });
        }


        // Command objectives are not
        // evaluated through answer submission
        if (
            objective.type === "command"
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "This objective is completed through command execution.",
            });
        }


        // ----------------------------------------------
        // GET EXPECTED ANSWER
        // ----------------------------------------------

        const expectedValue =
            getExpectedValue(
                output,
                objective.expectedField
            );


        if (
            expectedValue === null ||
            expectedValue === undefined ||
            expectedValue === ""
        ) {
            return res.status(400).json({
                success: false,
                correct: false,
                message:
                    "The required information could not be found in the command output.",
            });
        }


        const studentAnswer =
            normalizeAnswer(answer);


        let correct = false;


        // ==================================================
        // ARRAY VALUES
        // ==================================================

        if (
            Array.isArray(
                expectedValue
            )
        ) {

            const studentParts =
                studentAnswer
                    .split(/[,\s]+/)
                    .map(item =>
                        normalizeAnswer(item)
                    )
                    .filter(Boolean);


            correct =
                studentParts.some(
                    studentValue =>
                        expectedValue.some(
                            expectedItem =>
                                normalizeAnswer(
                                    expectedItem
                                ) ===
                                studentValue
                        )
                );
        }


        // ==================================================
        // DATE VALUES
        // ==================================================

        else if (
            objective.expectedField ===
                "creationDate" ||
            objective.expectedField ===
                "updatedDate" ||
            objective.expectedField ===
                "expirationDate"
        ) {

            const studentDate =
                new Date(
                    answer.trim()
                );


            const expectedDate =
                new Date(
                    String(
                        expectedValue
                    ).trim()
                );


            if (
                !Number.isNaN(
                    studentDate.getTime()
                ) &&
                !Number.isNaN(
                    expectedDate.getTime()
                )
            ) {

                correct =
                    studentDate.getUTCFullYear() ===
                        expectedDate.getUTCFullYear() &&

                    studentDate.getUTCMonth() ===
                        expectedDate.getUTCMonth() &&

                    studentDate.getUTCDate() ===
                        expectedDate.getUTCDate();

            } else {

                correct =
                    normalizeAnswer(
                        answer
                    ) ===
                    normalizeAnswer(
                        expectedValue
                    );
            }
        }


        // ==================================================
        // NORMAL TEXT
        // ==================================================

        else {

            correct =
                studentAnswer ===
                normalizeAnswer(
                    expectedValue
                );
        }


        // ==================================================
        // GET / CREATE USER PROGRESS
        // ==================================================

        let progress =
            await LabProgress.findOne({
                user: req.user._id,
                lab: lab._id,
            });


        if (!progress) {

            progress =
                await LabProgress.create({
                    user: req.user._id,
                    lab: lab._id,
                    objectives: [],
                });
        }


        // ==================================================
        // UPDATE OBJECTIVE PROGRESS
        // ==================================================

        let objectiveProgress =
            progress.objectives.find(
                item =>
                    item.objectiveIndex ===
                    Number(objectiveIndex)
            );


        if (!objectiveProgress) {

            progress.objectives.push({
                objectiveIndex:
                    Number(objectiveIndex),

                completed:
                    correct,

                answer:
                    correct
                        ? answer
                        : "",
            });

        } else {

            objectiveProgress.completed =
                correct;

            objectiveProgress.answer =
                correct
                    ? answer
                    : "";
        }


        // ==================================================
        // CHECK ALL OBJECTIVES
        // ==================================================

const allObjectiveIndexes =
    lab.objectives.map(
        (_, index) => index
    );

const allCompleted =
    allObjectiveIndexes.every(index => {

        const objectiveProgress =
            progress.objectives.find(
                item =>
                    item.objectiveIndex === index
            );

        return (
            objectiveProgress?.completed === true
        );
    });

if (allCompleted) {

    progress.completed = true;

    progress.completedAt = new Date();

} else {

    progress.completed = false;

    progress.completedAt = null;
}


        await progress.save();


        // ==================================================
        // RESPONSE
        // ==================================================

        res.json({

            success: true,

            correct,

            expectedField:
                objective.expectedField,

            correctAnswer:
                correct
                    ? undefined
                    : expectedValue,

            progress: {
                completed:
                    progress.completed,

                objectives:
                    progress.objectives,

                completedObjectives:
                    progress.objectives.filter(
                        item =>
                            item.completed
                    ).length,
            },

            message: correct
                ? "Correct answer."
                : "Incorrect answer. Review the command output and try again.",
        });

    });

// ======================================================
// RESET USER LAB PROGRESS
// ======================================================

const resetLabProgress = asyncHandler(async (req, res) => {

    const lab = await Lab.findOne({
        _id: req.params.id,
        isActive: true,
    });

    if (!lab) {
        return res.status(404).json({
            success: false,
            message: "Lab not found",
        });
    }

    await LabProgress.findOneAndDelete({
        user: req.user._id,
        lab: lab._id,
    });

    res.json({
        success: true,
        message: "Lab progress reset successfully.",
    });
});
// ======================================================
// CREATE LAB (ADMIN)
// ======================================================

const createLab = asyncHandler(async (req, res) => {
    const {
        title,
        description,
        tool,
        category,
        difficulty,
        target,
        missionBrief,
        requiredCommand,
        objectives,
        hints,
        xpReward,
        isActive,
    } = req.body;

    if (!title || !tool || !target || !missionBrief || !requiredCommand) {
        return res.status(400).json({
            success: false,
            message: "Please provide required fields: title, tool, target, missionBrief, requiredCommand",
        });
    }

    const lab = await Lab.create({
        title,
        description: description || "",
        tool,
        category: category || "OSINT",
        difficulty: difficulty || "Easy",
        target,
        missionBrief,
        requiredCommand,
        objectives: objectives || [],
        hints: hints || [],
        xpReward: xpReward || 100,
        isActive: isActive !== undefined ? isActive : true,
    });

    res.status(201).json({
        success: true,
        message: "Lab created successfully",
        data: lab,
    });
});

// ======================================================
// UPDATE LAB (ADMIN)
// ======================================================

const updateLab = asyncHandler(async (req, res) => {
    const lab = await Lab.findById(req.params.id);

    if (!lab) {
        return res.status(404).json({
            success: false,
            message: "Lab not found",
        });
    }

    const allowedFields = [
        "title",
        "description",
        "tool",
        "category",
        "difficulty",
        "target",
        "missionBrief",
        "requiredCommand",
        "objectives",
        "hints",
        "xpReward",
        "isActive",
    ];

    allowedFields.forEach((field) => {
        if (req.body[field] !== undefined) {
            lab[field] = req.body[field];
        }
    });

    await lab.save();

    res.json({
        success: true,
        message: "Lab updated successfully",
        data: lab,
    });
});

// ======================================================
// DELETE LAB (ADMIN)
// ======================================================

const deleteLab = asyncHandler(async (req, res) => {
    const lab = await Lab.findById(req.params.id);

    if (!lab) {
        return res.status(404).json({
            success: false,
            message: "Lab not found",
        });
    }

    await lab.deleteOne();
    await LabProgress.deleteMany({ lab: req.params.id });

    res.json({
        success: true,
        message: "Lab deleted successfully",
    });
});

// ======================================================
// EXPORTS
// ======================================================


// ======================================================
// COMPLETE COMMAND OBJECTIVE GENERICALLY
// ======================================================

const completeCommandObjective = asyncHandler(async (req, res) => {
    const { command, output } = req.body;
    const labId = req.params.id;

    if (!command || typeof command !== 'string') {
        return res.status(400).json({
            success: false,
            message: 'Command is required'
        });
    }

    const lab = await Lab.findOne({
        _id: labId,
        isActive: true,
    });

    if (!lab) {
        return res.status(404).json({
            success: false,
            message: 'Lab not found'
        });
    }

    const cleanCmd = command.trim().toLowerCase();
    const isUtilityOrHelp =
        cleanCmd === 'help' ||
        cleanCmd === 'clear' ||
        cleanCmd === 'sysinfo' ||
        /(--help|-h|-help)/i.test(cleanCmd);

    if (isUtilityOrHelp) {
        return res.status(400).json({
            success: false,
            message: 'Utility and help commands do not complete mission objectives.'
        });
    }

    const reqCmd = String(lab.requiredCommand || '').trim().toLowerCase();
    const reqTokens = reqCmd.split(/\s+/);
    const reqTool = reqTokens[0] || '';
    const labTool = String(lab.tool || '').trim().toLowerCase();
    const cmdTokens = cleanCmd.split(/\s+/);
    const cmdTool = cmdTokens[0] || '';

    // Generic match logic for any tool / requiredCommand
    let isMatch = false;
    if (reqCmd && cleanCmd === reqCmd) {
        isMatch = true;
    } else if (reqCmd && cleanCmd.startsWith(reqCmd)) {
        isMatch = true;
    } else if (reqTool && cmdTool === reqTool) {
        isMatch = true;
    } else if (labTool && (cmdTool === labTool || labTool.includes(cmdTool) || cmdTool.includes(labTool))) {
        isMatch = true;
    }

    if (!isMatch) {
        return res.status(400).json({
            success: false,
            message: 'Executed command does not match the required mission tool.'
        });
    }

    // Reject failed executions, upstream rejections (e.g. DuckDuckGo HTTP 202), or empty/placeholder output
    const outObj = output && typeof output === 'object' ? output : {};
    const outText = String(outObj.stdout || outObj.rawOutput || outObj.output || '').trim();
    const errText = String(outObj.stderr || '').trim();
    const hasFailedOutput =
        outObj.success === false ||
        Boolean(outObj.error) ||
        (typeof outObj.exitCode === 'number' && outObj.exitCode !== 0) ||
        /HTTP Error 202/i.test(errText) ||
        !outText ||
        /^no results\.?$/i.test(outText) ||
        outText === '[]';

    if (hasFailedOutput && !(Array.isArray(outObj.results) && outObj.results.length > 0)) {
        return res.status(400).json({
            success: false,
            message: outObj.error || 'Command did not produce valid tool output to complete the objective.'
        });
    }

    // Find or create progress record
    let progress = await LabProgress.findOne({
        user: req.user._id,
        lab: lab._id,
    });

    if (!progress) {
        progress = await LabProgress.create({
            user: req.user._id,
            lab: lab._id,
            objectives: [],
        });
    }

    // Find command objective (usually index 0 or type === 'command')
    let commandObjIndex = lab.objectives.findIndex(obj => obj.type === 'command');
    if (commandObjIndex === -1) {
        commandObjIndex = 0;
    }

    let objProg = progress.objectives.find(item => item.objectiveIndex === commandObjIndex);
    if (!objProg) {
        progress.objectives.push({
            objectiveIndex: commandObjIndex,
            completed: true,
            answer: command.trim()
        });
    } else {
        objProg.completed = true;
        objProg.answer = command.trim();
    }

    // Check if all objectives completed
    const allIndexes = lab.objectives.map((_, idx) => idx);
    const allCompleted = allIndexes.every(idx => {
        const item = progress.objectives.find(p => p.objectiveIndex === idx);
        return item?.completed === true;
    });

    if (allCompleted) {
        progress.completed = true;
        progress.completedAt = new Date();
    }

    await progress.save();

    res.json({
        success: true,
        message: 'Command objective completed successfully.',
        progress: {
            completed: progress.completed,
            objectives: progress.objectives,
            completedObjectives: progress.objectives.filter(i => i.completed).length,
        }
    });
});

module.exports = {
    completeCommandObjective,
    getLabs,
    getLabById,
    evaluateLabAnswer,
    resetLabProgress,
    createLab,
    updateLab,
    deleteLab,
};
