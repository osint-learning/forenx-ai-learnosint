const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
    OSINT_TOOL_REGISTRY,
    getToolByIdOrName,
    validateAiSuggestedCommand,
} = require("../services/osintToolRegistry");
const practiceToolRegistry = require("../services/practiceToolRegistry");
const toolDefinitions = require("../services/toolRunner/toolDefinitions");
const { ALLOWED_TOOLS } = require("../services/dockerToolService");

function runConsistencyAudit() {
    const mismatches = [];

    // 1. Every Docker tool in osintToolRegistry must exist in dockerToolService.ALLOWED_TOOLS (except spiderfoot sf.py which uses its own venv)
    for (const tool of OSINT_TOOL_REGISTRY) {
        if (tool.executionType === "docker" && tool.executable && tool.executable !== "sf.py") {
            const key = tool.executable === "theHarvester" ? "theHarvester" : tool.executable;
            if (!ALLOWED_TOOLS[key]) {
                mismatches.push(`Docker tool '${tool.name}' executable '${key}' missing from dockerToolService.ALLOWED_TOOLS`);
            }
        }

        // 2. Every real CLI executable in osintToolRegistry must be permitted in practiceToolRegistry
        if (tool.executable && tool.executable !== "sf.py") {
            const regEntry = practiceToolRegistry[tool.name] || practiceToolRegistry[tool.executable] || practiceToolRegistry[tool.id];
            if (!regEntry) {
                mismatches.push(`Tool '${tool.name}' (${tool.executable}) missing from practiceToolRegistry`);
            } else if (
                regEntry.command.toLowerCase() !== tool.executable.toLowerCase() &&
                !(tool.isAlias && tool.forenxAlias && regEntry.command.toLowerCase() === tool.forenxAlias.toLowerCase())
            ) {
                mismatches.push(`Registry mismatch for '${tool.name}': osintToolRegistry='${tool.executable}' vs practiceToolRegistry='${regEntry.command}'`);
            }
        }

        // 3. Every verified example command for real CLI tools must pass validateAiSuggestedCommand
        if (tool.executable && tool.executable !== "sf.py" && Array.isArray(tool.examples)) {
            for (const ex of tool.examples) {
                const check = validateAiSuggestedCommand(ex);
                if (!check.valid) {
                    mismatches.push(`Invalid example '${ex}' for '${tool.name}': ${check.reason}`);
                }
            }
        }
    }

    // 4. Check toolDefinitions.js alignment for DuckDuckGo
    if (toolDefinitions.duckduckgo.command !== "ddgr") {
        mismatches.push(`toolDefinitions.duckduckgo.command expected 'ddgr', got '${toolDefinitions.duckduckgo.command}'`);
    }

    // 5. Check seedLabs.js alignment for DuckDuckGo
    const seedLabsSrc = fs.readFileSync(path.join(__dirname, "../seedLabs.js"), "utf8");
    if (seedLabsSrc.includes('requiredCommand: "duckduckgo"')) {
        mismatches.push("seedLabs.js still contains requiredCommand: 'duckduckgo'");
    }

    // 6. Check lessons for known fabricated CLI patterns
    const lessonsDir = path.join(__dirname, "../lessons");
    for (const f of fs.readdirSync(lessonsDir)) {
        const content = fs.readFileSync(path.join(lessonsDir, f), "utf8");
        if (content.includes("wappalyzer -silent")) {
            mismatches.push(`Lesson ${f} still contains fabricated 'wappalyzer -silent'`);
        }
        if (content.includes("dnsdumpster --help") || content.includes("dnsdumpster -d example.com")) {
            mismatches.push(`Lesson ${f} still contains fabricated 'dnsdumpster' CLI flags`);
        }
    }

    // 7. Check DuckDuckGo quiz teaches ddgr
    const ddgQuiz = require("../data/quizzes/duckduckgo");
    const hasDdgrQuestion = ddgQuiz.some((q) => JSON.stringify(q).includes("ddgr example.com"));
    if (!hasDdgrQuestion) {
        mismatches.push("DuckDuckGo quiz does not include 'ddgr example.com'");
    }

    // 8. Check AI service does not recommend exiftool on https:// URLs
    const aiServiceSrc = fs.readFileSync(path.join(__dirname, "../services/ai/investigationAiService.js"), "utf8");
    if (aiServiceSrc.includes("exiftool https://")) {
        mismatches.push("investigationAiService.js still recommends 'exiftool https://...'");
    }

    console.log(`Central OSINT Tool Registry entries: ${OSINT_TOOL_REGISTRY.length}`);
    console.log(`Mismatches found: ${mismatches.length}`);
    if (mismatches.length > 0) {
        mismatches.forEach((m) => console.error("  - " + m));
        process.exit(1);
    }

    // Verify lookup helper
    assert.strictEqual(getToolByIdOrName("duckduckgo").executable, "ddgr");
    assert.strictEqual(getToolByIdOrName("ddgr").name, "DuckDuckGo");
    console.log("OSINT CONSISTENCY AUDIT PASSED WITH 0 MISMATCHES.");
}

runConsistencyAudit();
