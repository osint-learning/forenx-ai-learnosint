const { WebSocketServer } = require("ws");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const User = require("../../models/User");
const { validateTerminalCommand } = require("./commandValidator");
const { executeValidatedCommand } = require("./executionAdapter");
const terminalSessionService = require("./terminalSessionService");

function sendJson(ws, payload) {
    if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(payload));
    }
}

/**
 * Attach authenticated WebSocket streaming server at `/ws/terminal`
 * onto the existing Express HTTP server.
 */
function attachTerminalWebSocketServer(httpServer) {
    const wss = new WebSocketServer({
        server: httpServer,
        path: "/ws/terminal",
    });

    wss.on("connection", async (ws, req) => {
        let user = null;
        let boundSessionId = null;

        try {
            const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
            const token =
                url.searchParams.get("token") ||
                (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")
                    ? req.headers.authorization.split(" ")[1]
                    : null);
            const sessionId = url.searchParams.get("sessionId");

            if (!token) {
                sendJson(ws, { type: "error", message: "Authentication token required." });
                return ws.close(4001, "Unauthorized");
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            user = await User.findById(decoded.id).select("_id role email fullName");
            if (!user) {
                sendJson(ws, { type: "error", message: "User not found." });
                return ws.close(4001, "Unauthorized");
            }

            if (sessionId) {
                terminalSessionService.getOrCreateSession(sessionId, user._id);
                boundSessionId = sessionId;
            }

            sendJson(ws, {
                type: "ready",
                sessionId: boundSessionId,
                timestamp: new Date().toISOString(),
            });
        } catch (err) {
            sendJson(ws, {
                type: "error",
                message: err.statusCode === 403 ? err.message : "Not authorized",
            });
            return ws.close(err.statusCode === 403 ? 4003 : 4001, "Unauthorized");
        }

        ws.on("message", async (raw) => {
            let msg;
            try {
                msg = JSON.parse(raw.toString());
            } catch {
                return sendJson(ws, { type: "error", message: "Invalid JSON message." });
            }

            const sessionId = msg.sessionId || boundSessionId;

            if (msg.type === "ping") {
                return sendJson(ws, { type: "pong" });
            }

            if (msg.type === "cancel") {
                if (!sessionId) return;
                try {
                    const cancelled = terminalSessionService.cancelExecution(sessionId, user._id);
                    sendJson(ws, {
                        type: "cancelled",
                        sessionId,
                        executionId: msg.executionId || null,
                        cancelled,
                    });
                } catch (err) {
                    sendJson(ws, { type: "error", message: err.message });
                }
                return;
            }

            if (msg.type === "reset") {
                if (!sessionId) return;
                try {
                    terminalSessionService.resetSession(sessionId, user._id);
                    sendJson(ws, { type: "reset", sessionId });
                } catch (err) {
                    sendJson(ws, { type: "error", message: err.message });
                }
                return;
            }

            if (msg.type === "execute") {
                const { command, practiceTool = null, labId = null } = msg;
                const executionId = msg.executionId || crypto.randomUUID();

                const validation = validateTerminalCommand(command, practiceTool);
                if (!validation.valid) {
                    return sendJson(ws, {
                        type: "exit",
                        executionId,
                        success: false,
                        statusCode: validation.statusCode || 400,
                        message: validation.message,
                        ...(validation.extra || {}),
                        exitCode: 1,
                    });
                }

                const abortController = new AbortController();

                if (sessionId) {
                    try {
                        terminalSessionService.startExecution(
                            sessionId,
                            user._id,
                            executionId,
                            abortController
                        );
                        boundSessionId = sessionId;
                    } catch (err) {
                        return sendJson(ws, {
                            type: "exit",
                            executionId,
                            success: false,
                            statusCode: err.statusCode || 409,
                            message: err.message,
                            exitCode: 1,
                        });
                    }
                }

                sendJson(ws, {
                    type: "started",
                    executionId,
                    command: validation.action,
                    target: validation.target,
                });

                try {
                    const result = await executeValidatedCommand(validation, {
                        practiceTool,
                        labId,
                        userId: user._id,
                        signal: abortController.signal,
                        onData: ({ stream, chunk }) => {
                            sendJson(ws, {
                                type: "output",
                                executionId,
                                stream,
                                chunk,
                            });
                        },
                    });

                    if (result.cancelled) {
                        return sendJson(ws, {
                            type: "cancelled",
                            executionId,
                            exitCode: 130,
                            message: result.message,
                        });
                    }

                    if (!result.ok) {
                        return sendJson(ws, {
                            type: "exit",
                            executionId,
                            success: false,
                            statusCode: result.httpStatus,
                            message: result.message,
                            data: result.data || null,
                            exitCode: result.data?.exitCode ?? 1,
                        });
                    }

                    sendJson(ws, {
                        type: "exit",
                        executionId,
                        success: true,
                        command: validation.action,
                        target: validation.target,
                        practiceTool: practiceTool || null,
                        labId: labId || null,
                        data: result.data,
                        exitCode: result.data?.exitCode ?? 0,
                        timestamp: new Date().toISOString(),
                    });
                } catch (err) {
                    if (err.cancelled) {
                        sendJson(ws, {
                            type: "cancelled",
                            executionId,
                            exitCode: 130,
                            message: "Command execution cancelled by user.",
                        });
                    } else {
                        sendJson(ws, {
                            type: "exit",
                            executionId,
                            success: false,
                            statusCode: 500,
                            message: err.message || "Command execution failed.",
                            exitCode: 1,
                        });
                    }
                } finally {
                    if (sessionId) {
                        terminalSessionService.finishExecution(sessionId, user._id, executionId);
                    }
                }
            }
        });

        ws.on("close", () => {
            if (boundSessionId && user) {
                terminalSessionService.cancelExecution(boundSessionId, user._id);
            }
        });
    });

    return wss;
}

module.exports = {
    attachTerminalWebSocketServer,
};
