/**
 * Authenticated Terminal Session Manager
 *
 * Manages per-user terminal sessions, active execution tracking,
 * cancellation (Ctrl+C), session reset, and idle cleanup.
 */

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

class TerminalSessionService {
    constructor() {
        this.sessions = new Map();

        const timer = setInterval(() => {
            this.cleanupExpiredSessions();
        }, CLEANUP_INTERVAL_MS);
        if (typeof timer.unref === "function") {
            timer.unref();
        }
    }

    getOrCreateSession(sessionId, userId) {
        if (!sessionId || typeof sessionId !== "string") {
            throw new Error("Invalid terminal session ID.");
        }
        const ownerId = String(userId);
        const existing = this.sessions.get(sessionId);

        if (existing) {
            if (existing.userId !== ownerId) {
                const err = new Error("Unauthorized access to terminal session.");
                err.statusCode = 403;
                throw err;
            }
            existing.lastActivityAt = Date.now();
            return existing;
        }

        const session = {
            sessionId,
            userId: ownerId,
            createdAt: Date.now(),
            lastActivityAt: Date.now(),
            activeExecution: null,
        };
        this.sessions.set(sessionId, session);
        return session;
    }

    startExecution(sessionId, userId, executionId, abortController) {
        const session = this.getOrCreateSession(sessionId, userId);

        if (session.activeExecution) {
            const err = new Error("Another command is already running in this terminal session. Press Ctrl+C to cancel it first.");
            err.statusCode = 409;
            throw err;
        }

        session.activeExecution = {
            executionId,
            abortController,
            startedAt: Date.now(),
        };
        session.lastActivityAt = Date.now();
        return session;
    }

    finishExecution(sessionId, userId, executionId) {
        const session = this.sessions.get(sessionId);
        if (!session || session.userId !== String(userId)) return;

        if (session.activeExecution && session.activeExecution.executionId === executionId) {
            session.activeExecution = null;
        }
        session.lastActivityAt = Date.now();
    }

    cancelExecution(sessionId, userId) {
        const session = this.getOrCreateSession(sessionId, userId);
        if (!session.activeExecution) {
            return false;
        }

        try {
            session.activeExecution.abortController.abort();
        } catch {
            // Ignore abort errors
        }
        session.activeExecution = null;
        session.lastActivityAt = Date.now();
        return true;
    }

    resetSession(sessionId, userId) {
        const session = this.getOrCreateSession(sessionId, userId);
        if (session.activeExecution) {
            try {
                session.activeExecution.abortController.abort();
            } catch {
                // Ignore abort errors
            }
            session.activeExecution = null;
        }
        session.lastActivityAt = Date.now();
        return true;
    }

    cleanupExpiredSessions() {
        const now = Date.now();
        for (const [sessionId, session] of this.sessions.entries()) {
            if (!session.activeExecution && now - session.lastActivityAt > SESSION_TTL_MS) {
                this.sessions.delete(sessionId);
            }
        }
    }
}

module.exports = new TerminalSessionService();
