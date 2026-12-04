const path = require("path");
const practiceToolRegistry = require("../practiceToolRegistry");

// Shell metacharacters and command-chaining operators that are never permitted
const DANGEROUS_SHELL_PATTERN = /[;&|`$><\n\r\0]/;
const SUBSHELL_PATTERN = /\$\(|\$\{|`/;

// Per-tool dangerous flag blocklists (prevents file writes, arbitrary script execution, SSRF via file://, etc.)
const DISALLOWED_FLAGS = {
    nmap: ["--script", "-sC", "--interactive", "-oN", "-oX", "-oG", "-oA", "-oS", "-iL", "--datadir", "--resume"],
    curl: ["-o", "--output", "-O", "--remote-name", "-T", "--upload-file", "-K", "--config", "-D", "--dump-header", "--netrc-file"],
    whatweb: ["--log-brief", "--log-verbose", "--log-xml", "--log-json", "--log-sql", "--log-sql-create", "--log-magictree", "--log-object", "--input-file", "-i"],
    exiftool: ["-overwrite_original", "-overwrite_original_in_place", "-o", "-w", "-W", "-tagsFromFile", "-@"],
    subfinder: ["-o", "-oJ", "-oD", "-dL", "-config", "-pc"],
    amass: ["-o", "-oA", "-config", "-df"],
    sherlock: ["-o", "--output", "--folderoutput", "--csv", "--xlsx"],
    maigret: ["-O", "--folderoutput", "--pdf", "--html", "--xmind", "--csv", "--json"],
    theharvester: ["-f", "--filename"],
    dnsrecon: ["-j", "--json", "-x", "--xml", "-c", "--csv", "--db"],
    dnsenum: ["-o", "--output", "-f"],
    ddgr: ["--unsafe", "--url-handler"],
};

/**
 * Parse a command string into tokens while preserving quoted substrings.
 */
function parseCommandTokens(cmdStr) {
    const tokens = [];
    let current = "";
    let inSingleQuote = false;
    let inDoubleQuote = false;

    for (let i = 0; i < cmdStr.length; i++) {
        const char = cmdStr[i];

        if (char === "'" && !inDoubleQuote) {
            inSingleQuote = !inSingleQuote;
        } else if (char === '"' && !inSingleQuote) {
            inDoubleQuote = !inDoubleQuote;
        } else if (/\s/.test(char) && !inSingleQuote && !inDoubleQuote) {
            if (current.length > 0) {
                tokens.push(current);
                current = "";
            }
        } else {
            current += char;
        }
    }

    if (current.length > 0) {
        tokens.push(current);
    }

    return tokens;
}

/**
 * Validate raw command string, Practice Lab restriction, flags, and target safety.
 */
function validateTerminalCommand(command, practiceTool = null) {
    if (!command || typeof command !== "string" || !command.trim()) {
        return {
            valid: false,
            statusCode: 400,
            message: "Command is required",
        };
    }

    const trimmed = command.trim();

    if (trimmed.length > 512) {
        return {
            valid: false,
            statusCode: 400,
            message: "Command exceeds maximum allowed length (512 characters).",
        };
    }

    if (DANGEROUS_SHELL_PATTERN.test(trimmed) || SUBSHELL_PATTERN.test(trimmed)) {
        return {
            valid: false,
            statusCode: 400,
            message: "Shell metacharacters, command chaining, and redirection operators are not permitted.",
        };
    }

    const tokens = parseCommandTokens(trimmed);
    if (tokens.length === 0) {
        return {
            valid: false,
            statusCode: 400,
            message: "Command is required",
        };
    }

    const rawAction = tokens[0].toLowerCase();
    // Map legacy ForenX alias 'duckduckgo' to the real Linux CLI executable 'ddgr'
    const usedAlias = rawAction === "duckduckgo" ? "duckduckgo" : null;
    const action = rawAction === "duckduckgo" ? "ddgr" : rawAction;
    const args = tokens.slice(1);
    const target = args.join(" ").trim();

    // Utility commands allowed in every lab/session
    if (action === "sysinfo" || action === "help" || action === "clear") {
        return {
            valid: true,
            isUtility: true,
            action,
            args,
            target,
            toolConfig: null,
        };
    }

    const allowedCommands = [
        ...new Set(Object.values(practiceToolRegistry).map((tool) => tool.command)),
    ];

    if (!allowedCommands.includes(action)) {
        return {
            valid: false,
            statusCode: 400,
            message: `Command not allowed: ${action}`,
            extra: { availableCommands: allowedCommands },
        };
    }

    if (!target && args.length === 0) {
        return {
            valid: false,
            statusCode: 400,
            message: `Target is required. Example: ${action} example.com`,
        };
    }

    // Practice Lab restriction (server-side source of truth)
    let toolConfig = null;
    if (practiceTool) {
        const normalizedPracticeTool =
            typeof practiceTool === "string" ? practiceTool.trim() : "";

        const matchedKey = Object.keys(practiceToolRegistry).find(
            (key) => key.toLowerCase() === normalizedPracticeTool.toLowerCase()
        );

        if (!matchedKey) {
            return {
                valid: false,
                statusCode: 400,
                message: `Unsupported practice tool: ${practiceTool}`,
            };
        }

        toolConfig = practiceToolRegistry[matchedKey];
        const registeredCommand = toolConfig.command;

        if (action !== registeredCommand) {
            return {
                valid: false,
                statusCode: 400,
                message: `Command not allowed. In this session, only '${registeredCommand}' commands are permitted. Example: ${registeredCommand} ${target || "example.com"}`,
                extra: {
                    practiceTool,
                    requiredCommand: registeredCommand,
                },
            };
        }
    }

    if (!toolConfig) {
        const matchingKey = Object.keys(practiceToolRegistry).find(
            (key) => practiceToolRegistry[key].command === action
        );
        if (!matchingKey) {
            return {
                valid: false,
                statusCode: 400,
                message: "Unsupported command",
            };
        }
        toolConfig = practiceToolRegistry[matchingKey];
    }

    // Flag and argument restrictions
    const blockedFlags = DISALLOWED_FLAGS[action] || [];
    for (const arg of args) {
        const lowerArg = arg.toLowerCase();

        if (
            blockedFlags.some(
                (flag) =>
                    lowerArg === flag.toLowerCase() ||
                    lowerArg.startsWith(`${flag.toLowerCase()}=`)
            )
        ) {
            return {
                valid: false,
                statusCode: 400,
                message: `Flag or option '${arg}' is restricted in the OSINT learning terminal.`,
            };
        }

        // Prevent non-HTTP URI schemes (e.g., file://, gopher://)
        if (/^(file|gopher|dict|ldap|ftp|smb):\/\//i.test(arg)) {
            return {
                valid: false,
                statusCode: 400,
                message: `URI scheme in '${arg}' is not permitted.`,
            };
        }

        // Prevent path traversal and sensitive host path references
        if (
            arg.includes("..") ||
            /^\/(etc|proc|sys|dev|root|var|home|usr\/bin|bin|sbin)\b/i.test(arg) ||
            /^[a-zA-Z]:\\/.test(arg)
        ) {
            return {
                valid: false,
                statusCode: 400,
                message: `Path argument '${arg}' is not permitted.`,
            };
        }
    }

    // Extra validation for exiftool local file paths (must stay within uploads/ if non-URL)
    if (action === "exiftool") {
        for (const arg of args) {
            if (!arg.startsWith("-") && !/^https?:\/\//i.test(arg)) {
                const safeBase = path.basename(arg);
                if (!safeBase || safeBase !== arg.replace(/^uploads[\\/]/, "")) {
                    return {
                        valid: false,
                        statusCode: 400,
                        message: "ExifTool only permits filenames within the workspace uploads directory or HTTP(S) URLs.",
                    };
                }
            }
        }
    }

    const isHelpFlag =
        args.some((a) => a === "--help" || a === "-h" || a === "-help" || a === "help") ||
        target === "--help" ||
        target === "-h" ||
        target === "help";

    return {
        valid: true,
        isUtility: false,
        isHelpFlag,
        action,
        args,
        target,
        toolConfig,
    };
}

module.exports = {
    parseCommandTokens,
    validateTerminalCommand,
};
