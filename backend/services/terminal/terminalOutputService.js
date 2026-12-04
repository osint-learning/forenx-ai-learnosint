const { cleanTerminalOutput } = require("../../utils/terminalOutputFormatter");

/**
 * Normalize text for xterm.js display:
 * - Preserves ANSI SGR color codes (\x1b[...m)
 * - Strips OSC sequences and unsafe control characters
 * - Normalizes line endings to CRLF (\r\n) for proper terminal cursor positioning
 */
function normalizeForTerminal(text) {
    if (!text || typeof text !== "string") return "";

    return text
        // Strip OSC hyperlinks/title sequences
        .replace(/(?:\x1b|\u001b)\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
        // Strip non-printable control characters except \n, \r, \t, and ESC (\x1b)
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1A\x1C-\x1F\x7F]/g, "")
        // Normalize line endings to \r\n for xterm.js
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/\n/g, "\r\n");
}

/**
 * Format a structured service/API tool result into readable terminal text.
 */
function formatServiceOutput(data) {
    if (typeof data === "string") {
        return data;
    }
    if (data && typeof data.stdout === "string" && data.stdout.trim() !== "") {
        return data.stdout;
    }
    if (data && typeof data.rawOutput === "string" && data.rawOutput.trim() !== "") {
        return data.rawOutput;
    }
    if (data && typeof data.output === "string" && data.output.trim() !== "") {
        return data.output;
    }
    if (data && typeof data.stderr === "string" && data.stderr.trim() !== "") {
        return data.stderr;
    }
    if (data && typeof data.error === "string" && data.error.trim() !== "") {
        return data.error;
    }
    try {
        return JSON.stringify(data, null, 2);
    } catch {
        return String(data ?? "");
    }
}

/**
 * Strip ANSI codes safely for database/AI consumption while preserving meaningful text.
 */
function stripForStorage(text) {
    return cleanTerminalOutput(text);
}

module.exports = {
    normalizeForTerminal,
    formatServiceOutput,
    stripForStorage,
};
