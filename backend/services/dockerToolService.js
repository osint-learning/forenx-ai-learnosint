/**
 * ForenX AI LearnOSINT - Docker Tool Execution Service
 * 
 * Secure execution bridge between backend services and the isolated
 * OSINT tools container (forenxai-osint-tools:latest).
 * 
 * Key Principles:
 * - Uses child_process.spawn with shell: false (no shell injection vulnerability)
 * - Strict allowlist of permissible tools
 * - Strict parameter validation and argument array sanitization
 * - Resource limits & automated timeout termination
 * - Zero fake / simulated data output
 */

const { spawn, execFileSync } = require("child_process");

const DOCKER_IMAGE = process.env.OSINT_TOOLS_DOCKER_IMAGE || "forenxai-osint-tools:latest";
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_OUTPUT_BYTES = 1024 * 1024; // 1 MB

/**
 * Strict Allowlist of supported tools and their default execution options
 */
const ALLOWED_TOOLS = {
    dig: {
        binary: "dig",
        defaultTimeoutMs: 15000,
        description: "DNS lookup utility",
    },
    subfinder: {
        binary: "subfinder",
        defaultTimeoutMs: 60000,
        description: "Passive subdomain discovery tool",
    },
    assetfinder: {
        binary: "assetfinder",
        defaultTimeoutMs: 45000,
        description: "Subdomain and asset discovery tool",
    },
    nmap: {
        binary: "nmap",
        defaultTimeoutMs: 45000,
        description: "Network scanner and port exploration tool",
    },
    exiftool: {
        binary: "exiftool",
        defaultTimeoutMs: 15000,
        description: "Media and file metadata reader",
    },
    whois: {
        binary: "whois",
        defaultTimeoutMs: 15000,
        description: "Domain WHOIS record query client",
    },
    curl: {
        binary: "curl",
        defaultTimeoutMs: 20000,
        description: "Command-line tool for transferring data with URLs and HTTP inspection",
    },
    whatweb: {
        binary: "whatweb",
        defaultTimeoutMs: 25000,
        description: "Web application technology fingerprinter",
    },
    ddgr: {
        binary: "ddgr",
        defaultTimeoutMs: 20000,
        description: "DuckDuckGo CLI search utility",
    },
    sherlock: {
        binary: "sherlock",
        defaultTimeoutMs: 60000,
        description: "Social media username hunting tool",
    },
    maigret: {
        binary: "maigret",
        defaultTimeoutMs: 60000,
        description: "Comprehensive OSINT username dossier generator",
    },
    dnsrecon: {
        binary: "dnsrecon",
        defaultTimeoutMs: 30000,
        description: "DNS enumeration and zone transfer script",
    },
    dnsenum: {
        binary: "dnsenum",
        defaultTimeoutMs: 30000,
        description: "DNS information gathering tool",
    },
    fierce: {
        binary: "fierce",
        defaultTimeoutMs: 30000,
        description: "DNS reconnaissance scanner",
    },
    holehe: {
        binary: "holehe",
        defaultTimeoutMs: 30000,
        description: "Email password recovery account checker",
    },
    theharvester: {
        binary: "theHarvester",
        defaultTimeoutMs: 60000,
        description: "E-mail, subdomain, and names harvester",
    },
    theHarvester: {
        binary: "theHarvester",
        defaultTimeoutMs: 60000,
        description: "E-mail, subdomain, and names harvester",
    },
    phoneinfoga: {
        binary: "phoneinfoga",
        defaultTimeoutMs: 25000,
        description: "International phone number OSINT tool",
    },
    amass: {
        binary: "amass",
        defaultTimeoutMs: 45000,
        description: "In-depth DNS enumeration tool",
    },
    host: {
        binary: "host",
        defaultTimeoutMs: 15000,
        description: "DNS host lookup utility",
    },
    nslookup: {
        binary: "nslookup",
        defaultTimeoutMs: 15000,
        description: "DNS query name server lookup utility",
    },
};

/**
 * Check if Docker daemon is responsive
 */
let _cachedHealthCheck = null;
let _cachedImageCheck = null;
let _lastCheckTime = 0;

const checkDockerHealth = () => {
    const now = Date.now();
    if (_cachedHealthCheck && _cachedHealthCheck.available && (now - _lastCheckTime < 60000)) {
        return _cachedHealthCheck;
    }
    try {
        execFileSync("docker", ["version"], {
            stdio: "pipe",
            timeout: 15000,
            windowsHide: true,
        });
        _cachedHealthCheck = { available: true, error: null };
        _lastCheckTime = now;
        return _cachedHealthCheck;
    } catch (err) {
        return {
            available: false,
            error: err.message || "Docker daemon not running or not accessible",
        };
    }
};

/**
 * Check if the designated OSINT tools Docker image exists locally
 */
const checkDockerImage = () => {
    const now = Date.now();
    if (_cachedImageCheck && _cachedImageCheck.loaded && (now - _lastCheckTime < 60000)) {
        return _cachedImageCheck;
    }
    try {
        const out = execFileSync("docker", ["images", "-q", DOCKER_IMAGE], {
            encoding: "utf8",
            timeout: 15000,
            windowsHide: true,
        });
        const hasImage = !!out.trim();
        _cachedImageCheck = {
            loaded: hasImage,
            image: DOCKER_IMAGE,
            error: hasImage ? null : `Docker image '${DOCKER_IMAGE}' not found locally.`,
        };
        return _cachedImageCheck;
    } catch (err) {
        if (_cachedImageCheck && _cachedImageCheck.loaded) {
            return _cachedImageCheck;
        }
        return {
            loaded: false,
            image: DOCKER_IMAGE,
            error: err.message || "Failed to query Docker image.",
        };
    }
};

/**
 * Validates and normalizes args array to prevent command injection
 */
const sanitizeArgs = (args) => {
    if (!args) return [];
    if (typeof args === "string") {
        return args
            .trim()
            .split(/\s+/)
            .filter((a) => a.length > 0 && !a.includes("\0"));
    }
    if (Array.isArray(args)) {
        const flattened = [];
        for (const arg of args) {
            if (typeof arg === "string") {
                const str = arg.trim();
                if (str.length > 0 && !str.includes("\0")) {
                    flattened.push(str);
                }
            } else if (arg !== null && arg !== undefined) {
                const str = String(arg).trim();
                if (str.length > 0 && !str.includes("\0")) {
                    flattened.push(str);
                }
            }
        }
        return flattened;
    }
    return [];
};

/**
 * Execute an allowlisted OSINT tool inside the Docker container
 * 
 * Supports two calling conventions:
 * 1. executeDockerTool(tool, args, target, options)
 * 2. executeDockerTool({ tool, args, target, timeoutMs, dockerImage })
 * 
 * @param {string|object} toolOrOptions 
 * @param {string[]|string} [args] 
 * @param {string} [target] 
 * @param {object} [options] 
 * @returns {Promise<object>} Structured execution result
 */
const executeDockerTool = (toolOrOptions, argsParam = [], targetParam = "", optionsParam = {}) => {
    return new Promise((resolve) => {
        let toolName = "";
        let rawArgs = [];
        let target = "";
        let timeoutMs = null;
        let dockerImage = DOCKER_IMAGE;
        let network = "host";
        let onStdout = null;
        let onStderr = null;
        let signal = null;

        if (typeof toolOrOptions === "object" && toolOrOptions !== null) {
            toolName = toolOrOptions.tool || "";
            rawArgs = toolOrOptions.args || [];
            target = toolOrOptions.target || "";
            timeoutMs = toolOrOptions.timeoutMs || null;
            dockerImage = toolOrOptions.dockerImage || DOCKER_IMAGE;
            network = toolOrOptions.network || "host";
            onStdout = typeof toolOrOptions.onStdout === "function" ? toolOrOptions.onStdout : null;
            onStderr = typeof toolOrOptions.onStderr === "function" ? toolOrOptions.onStderr : null;
            signal = toolOrOptions.signal || null;
        } else {
            toolName = toolOrOptions || "";
            rawArgs = argsParam || [];
            target = targetParam || "";
            timeoutMs = optionsParam.timeoutMs || null;
            dockerImage = optionsParam.dockerImage || DOCKER_IMAGE;
            network = optionsParam.network || "host";
            onStdout = typeof optionsParam.onStdout === "function" ? optionsParam.onStdout : null;
            onStderr = typeof optionsParam.onStderr === "function" ? optionsParam.onStderr : null;
            signal = optionsParam.signal || null;
        }

        const normalizedTool = String(toolName || "").trim().toLowerCase();
        const toolConfig = ALLOWED_TOOLS[normalizedTool] || ALLOWED_TOOLS[toolName];

        // 1. Security Check: Allowlist
        if (!toolConfig) {
            return resolve({
                success: false,
                tool: toolName,
                target: target || "",
                args: rawArgs,
                stdout: "",
                stderr: `Tool '${toolName}' is not in the allowlist of supported Docker tools.`,
                exitCode: 1,
                error: `Tool '${toolName}' is not permitted.`,
            });
        }

        const binary = toolConfig.binary;
        const effectiveTimeout = timeoutMs || toolConfig.defaultTimeoutMs || DEFAULT_TIMEOUT_MS;

        // 2. Build and sanitize args safely
        let cleanArgs = [];
        if (rawArgs && (Array.isArray(rawArgs) ? rawArgs.length > 0 : String(rawArgs).trim().length > 0)) {
            cleanArgs = sanitizeArgs(rawArgs);
        } else if (target) {
            cleanArgs = sanitizeArgs(target);
        }

        // Ensure ddgr always runs non-interactively unless user asked for help/version
        if (
            binary === "ddgr" &&
            !cleanArgs.some((a) => ["--noprompt", "--np", "-x", "--help", "-h", "--version", "-v"].includes(a))
        ) {
            cleanArgs = ["--noprompt", ...cleanArgs];
        }

        // 3. Construct Docker argument array safely
        const dockerArgs = [
            "run",
            "--rm",
            "--network", network,
            "-e", "COLUMNS=100",
            "--memory", "512m",
            "--cpus", "1.5",
            "--pids-limit", "128",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            dockerImage,
            binary,
            ...cleanArgs,
        ];

        const startTime = Date.now();
        let stdout = "";
        let stderr = "";
        let byteCount = 0;
        let isTimedOut = false;
        let isCancelled = false;

        // 4. Spawn Docker process directly with shell: false
        const child = spawn("docker", dockerArgs, {
            shell: false,
            windowsHide: true,
        });

        // 5. Timeout & Cancellation Handling
        const timer = setTimeout(() => {
            isTimedOut = true;
            try {
                child.kill("SIGKILL");
            } catch (e) {}
        }, effectiveTimeout);

        const onAbort = () => {
            isCancelled = true;
            try {
                child.kill("SIGKILL");
            } catch (e) {}
        };

        if (signal) {
            if (signal.aborted) {
                onAbort();
            } else {
                signal.addEventListener("abort", onAbort, { once: true });
            }
        }

        child.stdout.on("data", (chunk) => {
            const text = chunk.toString();
            byteCount += chunk.length;
            if (byteCount <= MAX_OUTPUT_BYTES) {
                stdout += text;
            }
            if (onStdout) {
                onStdout(text);
            }
        });

        child.stderr.on("data", (chunk) => {
            const text = chunk.toString();
            stderr += text;
            if (onStderr) {
                onStderr(text);
            }
        });

        child.on("error", (err) => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", onAbort);
            const durationMs = Date.now() - startTime;

            if (err.code === "ENOENT") {
                return resolve({
                    success: false,
                    tool: normalizedTool,
                    target,
                    args: cleanArgs,
                    stdout: "",
                    stderr: "Docker executable not found on host system.",
                    exitCode: 127,
                    durationMs,
                    error: "Docker is not installed or not in PATH.",
                });
            }

            return resolve({
                success: false,
                tool: normalizedTool,
                target,
                args: cleanArgs,
                stdout,
                stderr: err.message || "Failed to spawn Docker process.",
                exitCode: 1,
                durationMs,
                error: err.message,
            });
        });

        child.on("close", (code) => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", onAbort);
            const durationMs = Date.now() - startTime;

            if (isCancelled) {
                return resolve({
                    success: false,
                    tool: normalizedTool,
                    target,
                    args: cleanArgs,
                    stdout: stdout.trim(),
                    stderr: "Execution cancelled by user (Ctrl+C).",
                    exitCode: 130,
                    cancelled: true,
                    durationMs,
                    error: "Execution cancelled by user.",
                });
            }

            if (isTimedOut) {
                return resolve({
                    success: false,
                    tool: normalizedTool,
                    target,
                    args: cleanArgs,
                    stdout: stdout.trim(),
                    stderr: `Execution timed out after ${effectiveTimeout / 1000}s.`,
                    exitCode: null,
                    timedOut: true,
                    durationMs,
                    error: `Execution timed out after ${effectiveTimeout / 1000}s.`,
                });
            }

            const cleanStdout = stdout.trim();
            const cleanStderr = stderr.trim();

            // Check if tool binary is missing inside the Docker image
            if (
                code === 127 ||
                cleanStderr.includes("executable file not found") ||
                (cleanStderr.includes("No such file or directory") && !cleanStdout)
            ) {
                return resolve({
                    success: false,
                    tool: normalizedTool,
                    target,
                    args: cleanArgs,
                    stdout: cleanStdout,
                    stderr: "Tool not available in Docker image",
                    exitCode: 127,
                    durationMs,
                    error: "Tool not available in Docker image",
                });
            }

            const isSuccess = code === 0;

            return resolve({
                success: isSuccess,
                tool: normalizedTool,
                target,
                args: cleanArgs,
                stdout: cleanStdout,
                stderr: cleanStderr,
                exitCode: code,
                durationMs,
                error: isSuccess ? null : (cleanStderr || `Process exited with code ${code}`),
            });
        });
    });
};

module.exports = {
    executeDockerTool,
    checkDockerHealth,
    checkDockerImage,
    ALLOWED_TOOLS,
    DOCKER_IMAGE,
};
