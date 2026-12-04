const assert = require("assert");
const { executeDockerTool, checkDockerHealth, checkDockerImage } = require("../services/dockerToolService");
const { validateTerminalCommand } = require("../services/terminal/commandValidator");
const { executeValidatedCommand } = require("../services/terminal/executionAdapter");
const { validateAiSuggestedCommand } = require("../services/osintToolRegistry");

async function runAllRealToolTests() {
    const health = checkDockerHealth();
    const image = checkDockerImage();
    assert.strictEqual(health.available, true, "Docker must be available");
    assert.strictEqual(image.loaded, true, "forenxai-osint-tools:latest must be loaded");
    console.log("Docker health & image verified.");

    // 1. Verify every Docker CLI tool binary/help or safe execution
    const dockerChecks = [
        { tool: "ddgr", args: ["--noprompt", "-n", "3", "--json", "example.com"], label: "ddgr search" },
        { tool: "dig", args: ["example.com", "+short"], label: "dig DNS lookup" },
        { tool: "nslookup", args: ["example.com"], label: "nslookup" },
        { tool: "host", args: ["example.com"], label: "host lookup" },
        { tool: "whois", args: ["--version"], label: "whois version" },
        { tool: "nmap", args: ["-F", "-p", "80", "example.com"], label: "nmap port 80 scan" },
        { tool: "subfinder", args: ["-d", "example.com", "-silent"], label: "subfinder passive" },
        { tool: "assetfinder", args: ["--subs-only", "example.com"], label: "assetfinder" },
        { tool: "amass", args: ["-version"], label: "amass version" },
        { tool: "whatweb", args: ["--version"], label: "whatweb version" },
        { tool: "exiftool", args: ["-ver"], label: "exiftool version" },
        { tool: "sherlock", args: ["--version"], label: "sherlock version" },
        { tool: "maigret", args: ["--version"], label: "maigret version" },
        { tool: "theHarvester", args: ["-h"], label: "theHarvester help" },
        { tool: "dnsrecon", args: ["-h"], label: "dnsrecon help" },
        { tool: "dnsenum", args: ["--help"], label: "dnsenum help" },
        { tool: "fierce", args: ["--help"], label: "fierce help" },
        { tool: "holehe", args: ["--help"], label: "holehe help" },
        { tool: "phoneinfoga", args: ["version"], label: "phoneinfoga version" },
        { tool: "curl", args: ["-I", "-s", "https://example.com"], label: "curl HEAD" },
    ];

    let passed = 0;
    for (const check of dockerChecks) {
        const res = await executeDockerTool({ tool: check.tool, args: check.args, target: "example.com", timeoutMs: 25000 });
        const out = (res.stdout || res.stderr || "").trim();
        assert.ok(out.length > 0, `${check.label} produced empty output (exitCode=${res.exitCode})`);
        console.log(`  [PASS] ${check.label.padEnd(22)} exit=${res.exitCode} bytes=${out.length}`);
        passed++;
    }

    // 2. Test terminal pipeline with real ddgr & legacy duckduckgo alias
    const ddgrVal = validateTerminalCommand("ddgr -n 3 example.com", "DuckDuckGo");
    assert.strictEqual(ddgrVal.valid, true, "ddgr -n 3 example.com must be valid in DuckDuckGo lab");
    const ddgrExec = await executeValidatedCommand(ddgrVal, { practiceTool: "DuckDuckGo" });
    assert.strictEqual(ddgrExec.ok, true);
    assert.ok(ddgrExec.data.stdout.length > 20, "ddgr execution must return real search output");
    console.log(`  [PASS] Terminal pipeline ddgr -n 3 example.com (${ddgrExec.data.stdout.length} chars)`);

    // 3. Test AI command validator rejects fake commands and accepts real ones
    assert.strictEqual(validateAiSuggestedCommand("ddgr example.com").valid, true);
    assert.strictEqual(validateAiSuggestedCommand("whois example.com").valid, true);
    assert.strictEqual(validateAiSuggestedCommand("fakecli example.com").valid, false);
    assert.strictEqual(validateAiSuggestedCommand("dig example.com; id").valid, false);
    console.log("  [PASS] AI command registry validation");

    console.log(`ALL ${passed} DOCKER TOOL CHECKS + PIPELINE + AI VALIDATION PASSED.`);
}

runAllRealToolTests().catch((err) => {
    console.error("REAL TOOL TEST FAILED:", err);
    process.exit(1);
});
