/**
 * Utility to sanitize and normalize terminal outputs (e.g. from WhatWeb, cURL, Nmap, etc.)
 * by stripping ANSI escape sequences, control sequences, and orphaned SGR codes,
 * while strictly preserving:
 * - URLs
 * - HTTP status codes ([200 OK])
 * - Headers
 * - Technology names and plugin tags (Country[US], HTTPServer[cloudflare])
 * - IP addresses
 * - Meaningful whitespace and line breaks
 */

function cleanTerminalOutput(text) {
    if (!text || typeof text !== "string") return text || "";

    return text
        // 1. Standard ANSI escape sequences with ESC character (\x1b, \u001b, \u009b, \\x1b, \\u001b)
        .replace(/(?:\x1b|\u001b|\u009b|\\x1b|\\u001b)\[[0-9;?]*[a-zA-Z]/g, "")
        // 2. OSC hyperlinks & title sequences \x1b]...\x07
        .replace(/(?:\x1b|\u001b|\\x1b|\\u001b)\][^\x07\x1b]*(?:\x07|\x1b\\|\\x1b\\\\)/g, "")
        // 3. Orphaned / stripped-ESC SGR color codes (e.g. [1m, [34m, [0m, [36m, [22m, [31m, [33m)
        .replace(/\[\d+(?:;\d+)*m/g, "")
        // 4. Non-printable control characters except \n, \r, and \t
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
        // 5. Normalize line endings to standard \n
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n");
}

module.exports = {
    cleanTerminalOutput,
    stripAnsiCodes: cleanTerminalOutput,
};
