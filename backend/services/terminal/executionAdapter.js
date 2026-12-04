const mongoose = require("mongoose");
const practiceToolRegistry = require("../practiceToolRegistry");
const {
    checkDockerHealth,
    checkDockerImage,
    executeDockerTool,
} = require("../dockerToolService");
const {
    normalizeForTerminal,
    formatServiceOutput,
} = require("./terminalOutputService");

/**
 * Build a utility terminal response (sysinfo / help / clear).
 */
function buildUtilityResult(action, practiceTool, labId, target) {
    if (action === "sysinfo") {
        const sysinfoText = `ForenX AI OSINT Practice Terminal\nEnvironment: ${
            practiceTool ? `${practiceTool.toUpperCase()} Practice Lab` : "Independent Reconnaissance"
        }\nTarget: ${target || "example.com"}\nType "help" to view available commands.`;
        return {
            ok: true,
            httpStatus: 200,
            isUtility: true,
            data: {
                stdout: sysinfoText,
                stderr: "",
                rawOutput: sysinfoText,
                exitCode: 0,
                isHelp: true,
            },
        };
    }

    if (action === "help") {
        let helpText = "";
        if (practiceTool) {
            const matchedKey = Object.keys(practiceToolRegistry).find(
                (key) => key.toLowerCase() === practiceTool.trim().toLowerCase()
            );
            const toolConfig = matchedKey ? practiceToolRegistry[matchedKey] : null;
            const regCmd = toolConfig ? toolConfig.command : practiceTool.toLowerCase();
            helpText = `AVAILABLE COMMAND FOR THIS PRACTICE LAB:\n  ${regCmd} <target> [flags]\n\nUTILITY COMMANDS:\n  help      - Show available commands for this lab\n  clear     - Clear terminal output\n  sysinfo   - Show terminal environment information`;
        } else {
            helpText = `AVAILABLE COMMANDS:\nType "help" in the terminal for the full list of OSINT commands.\n\nUTILITY COMMANDS:\n  help      - Show available commands\n  clear     - Clear terminal output\n  sysinfo   - Show terminal environment information`;
        }

        return {
            ok: true,
            httpStatus: 200,
            isUtility: true,
            data: {
                stdout: helpText,
                stderr: "",
                rawOutput: helpText,
                exitCode: 0,
                isHelp: true,
            },
        };
    }

    // clear
    return {
        ok: true,
        httpStatus: 200,
        isUtility: true,
        data: {
            stdout: "",
            stderr: "",
            rawOutput: "",
            exitCode: 0,
            clear: true,
        },
    };
}

/**
 * Persist command objective completion when running inside a Practice Lab.
 */
async function persistLabCommandObjective({ labId, userId, action, toolConfig, data }) {
    if (!labId || !userId || !mongoose.Types.ObjectId.isValid(labId)) {
        return;
    }
    if (!data || data.isHelp || data.clear || data.cancelled) {
        return;
    }

    const rawOutText = String(data.stdout || data.rawOutput || data.output || "").trim();
    const rawErrText = String(data.stderr || "").trim();
    const isEmptyPlaceholder =
        !rawOutText ||
        /^no results\.?$/i.test(rawOutText) ||
        rawOutText === "[]" ||
        /HTTP Error 202/i.test(rawErrText);

    const hasNonEmptyOutput = Boolean(
        (!isEmptyPlaceholder && rawOutText.length > 0) ||
        (Array.isArray(data.results) && data.results.length > 0)
    );
    const isSuccessExit =
        data.success !== false &&
        !data.error &&
        (data.exitCode === undefined || data.exitCode === 0);

    const hasSuccessfulOutput =
        toolConfig.type === "docker"
            ? data.exitCode === 0 && hasNonEmptyOutput && !data.error
            : isSuccessExit && hasNonEmptyOutput;

    if (!hasSuccessfulOutput) {
        return;
    }

    try {
        const Lab = require("../../models/Lab");
        const LabProgress = require("../../models/LabProgress");

        const lab = await Lab.findOne({ _id: labId, isActive: true });
        if (!lab) return;

        const labReqCmd = String(lab.requiredCommand || "").trim().toLowerCase();
        if (labReqCmd && action !== labReqCmd) {
            return;
        }

        const commandObjectiveIndex = lab.objectives.findIndex(
            (objective) => objective.type === "command"
        );
        if (commandObjectiveIndex === -1) return;

        let progress = await LabProgress.findOne({
            user: userId,
            lab: lab._id,
        });

        if (!progress) {
            progress = await LabProgress.create({
                user: userId,
                lab: lab._id,
                objectives: [],
            });
        }

        const existingObjective = progress.objectives.find(
            (item) => item.objectiveIndex === commandObjectiveIndex
        );

        if (existingObjective) {
            existingObjective.completed = true;
            existingObjective.answer = action;
        } else {
            progress.objectives.push({
                objectiveIndex: commandObjectiveIndex,
                completed: true,
                answer: action,
            });
        }

        await progress.save();
    } catch (dbErr) {
        console.error("Lab progress persistence error:", dbErr.message);
    }
}

/**
 * Execute a validated OSINT command via Docker or existing native/service/API adapters.
 * Supports optional live streaming callbacks (`onData`) and `signal` for cancellation.
 */
async function executeValidatedCommand(validation, context = {}) {
    const { practiceTool = null, labId = null, userId = null, onData = null, signal = null } = context;
    const { isUtility, isHelpFlag, action, args, target, toolConfig } = validation;

    if (isUtility) {
        const utilRes = buildUtilityResult(action, practiceTool, labId, target);
        if (onData && utilRes.data.stdout) {
            onData({
                stream: "stdout",
                chunk: normalizeForTerminal(utilRes.data.stdout + "\n"),
                rawChunk: utilRes.data.stdout,
            });
        }
        return utilRes;
    }

    if (isHelpFlag && toolConfig.type !== "docker") {
        const usageText =
            toolConfig.usage ||
            `TOOL HELP: ${action}\nUsage: ${action} <target>\nDescription: Execute ${action} reconnaissance.`;
        if (onData) {
            onData({
                stream: "stdout",
                chunk: normalizeForTerminal(usageText + "\n"),
                rawChunk: usageText,
            });
        }
        return {
            ok: true,
            httpStatus: 200,
            data: {
                stdout: usageText,
                stderr: "",
                rawOutput: usageText,
                exitCode: 0,
                isHelp: true,
            },
        };
    }

    let data;

    if (toolConfig.type === "docker") {
        const health = checkDockerHealth();
        if (!health.available) {
            return {
                ok: false,
                httpStatus: 503,
                message: "Docker is not available.",
            };
        }

        const imageCheck = checkDockerImage();
        if (!imageCheck.loaded) {
            return {
                ok: false,
                httpStatus: 503,
                message: "Docker OSINT tool image is not available.",
            };
        }

        const dockerResult = await executeDockerTool({
            tool: action === "theharvester" ? "theHarvester" : action,
            args: args.length > 0 ? args : [target],
            target,
            signal,
            onStdout: onData
                ? (chunk) =>
                      onData({
                          stream: "stdout",
                          chunk: normalizeForTerminal(chunk),
                          rawChunk: chunk,
                      })
                : null,
            onStderr: onData
                ? (chunk) =>
                      onData({
                          stream: "stderr",
                          chunk: normalizeForTerminal(chunk),
                          rawChunk: chunk,
                      })
                : null,
        });

        if (dockerResult.cancelled) {
            return {
                ok: false,
                httpStatus: 499,
                cancelled: true,
                message: "Command execution cancelled by user.",
                data: dockerResult,
            };
        }

        if (dockerResult.timedOut) {
            return {
                ok: false,
                httpStatus: 408,
                message: dockerResult.error || "Execution timed out.",
                data: dockerResult,
            };
        }

        if (
            dockerResult.error === "Tool not available in Docker image" ||
            dockerResult.stderr === "Tool not available in Docker image"
        ) {
            return {
                ok: false,
                httpStatus: 400,
                message: "Tool not available in Docker image.",
                data: {
                    tool: action,
                    target,
                    stdout: "",
                    stderr: "Tool not available in Docker image",
                    exitCode: 127,
                    rawOutput: "Tool not available in Docker image",
                },
            };
        }

        const dockerStdout = dockerResult.stdout || "";
        const dockerStderr = dockerResult.stderr || "";
        const trimmedStdout = dockerStdout.trim();
        const isDdgrUpstream202 =
            action === "ddgr" &&
            (/HTTP Error 202/i.test(dockerStderr) ||
                ((!trimmedStdout || /^no results\.?$/i.test(trimmedStdout) || trimmedStdout === "[]") &&
                    /\[ERROR\]/i.test(dockerStderr)));

        if (isDdgrUpstream202) {
            const friendlyMsg = "DuckDuckGo temporarily rejected this request. Please retry later.";
            if (onData) {
                onData({
                    stream: "stderr",
                    chunk: normalizeForTerminal(`${friendlyMsg}\n`),
                    rawChunk: friendlyMsg,
                });
            }
            data = {
                success: false,
                tool: action,
                target,
                stdout: "",
                stderr: dockerStderr ? `${dockerStderr}\n${friendlyMsg}` : friendlyMsg,
                exitCode: 1,
                error: friendlyMsg,
                rawOutput: friendlyMsg,
            };
        } else {
            data = {
                tool: action,
                target,
                stdout: dockerStdout,
                stderr: dockerStderr,
                exitCode: dockerResult.exitCode,
                rawOutput:
                    dockerStdout ||
                    dockerStderr ||
                    `${action} finished with no output.`,
            };
        }
    } else {
        // Existing native/service/API tool execution with cancellation race
        const runPromise = toolConfig.execute(target, args);
        if (signal) {
            data = await new Promise((resolve, reject) => {
                if (signal.aborted) {
                    const cancelErr = new Error("Execution cancelled by user.");
                    cancelErr.cancelled = true;
                    return reject(cancelErr);
                }
                const onAbort = () => {
                    const cancelErr = new Error("Execution cancelled by user.");
                    cancelErr.cancelled = true;
                    reject(cancelErr);
                };
                signal.addEventListener("abort", onAbort, { once: true });
                runPromise.then(
                    (res) => {
                        signal.removeEventListener("abort", onAbort);
                        resolve(res);
                    },
                    (err) => {
                        signal.removeEventListener("abort", onAbort);
                        reject(err);
                    }
                );
            });
        } else {
            data = await runPromise;
        }

        const textOut = formatServiceOutput(data);
        const isFailure = Boolean(
            data?.success === false ||
            data?.error ||
            (typeof data?.exitCode === "number" && data.exitCode !== 0)
        );

        if (data && typeof data === "object") {
            if (typeof data.stdout !== "string" && !isFailure && textOut) {
                data.stdout = textOut;
            }
            if (typeof data.stderr !== "string" && isFailure) {
                data.stderr = data.error || textOut || "Command execution failed.";
            }
            if (typeof data.exitCode !== "number") {
                data.exitCode = isFailure ? 1 : 0;
            }
        }

        if (onData) {
            if (isFailure) {
                const errText = (data && (data.stderr || data.error)) || textOut;
                if (errText) {
                    onData({
                        stream: "stderr",
                        chunk: normalizeForTerminal(errText + "\n"),
                        rawChunk: errText,
                    });
                }
            } else if (textOut) {
                onData({
                    stream: "stdout",
                    chunk: normalizeForTerminal(textOut + "\n"),
                    rawChunk: textOut,
                });
            }
        }
    }

    if (!isHelpFlag) {
        await persistLabCommandObjective({
            labId,
            userId,
            action,
            toolConfig,
            data,
        });
    }

    return {
        ok: true,
        httpStatus: 200,
        data,
    };
}

module.exports = {
    buildUtilityResult,
    persistLabCommandObjective,
    executeValidatedCommand,
};
