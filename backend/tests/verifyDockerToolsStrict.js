const { executeDockerTool, checkDockerHealth, checkDockerImage } = require("../services/dockerToolService");

const TOOL_SPECS = [
    { tool: "ddgr", versionArgs: ["--version"], testArgs: ["--noprompt", "-n", "3", "--json", "example.com"], timeoutMs: 25000 },
    { tool: "dig", versionArgs: ["-v"], testArgs: ["example.com", "+short"], timeoutMs: 15000 },
    { tool: "nslookup", versionArgs: ["-version"], testArgs: ["example.com"], timeoutMs: 15000 },
    { tool: "host", versionArgs: ["-V"], testArgs: ["example.com"], timeoutMs: 15000 },
    { tool: "whois", versionArgs: ["--version"], testArgs: ["example.com"], timeoutMs: 20000 },
    { tool: "nmap", versionArgs: ["--version"], testArgs: ["-Pn", "-p", "80", "example.com"], timeoutMs: 30000 },
    { tool: "subfinder", versionArgs: ["-version"], testArgs: ["-d", "example.com", "-silent"], timeoutMs: 60000 },
    { tool: "assetfinder", versionArgs: ["--help"], testArgs: ["--subs-only", "example.com"], timeoutMs: 30000 },
    { tool: "amass", versionArgs: ["-version"], testArgs: ["enum", "-passive", "-d", "example.com", "-timeout", "1"], timeoutMs: 65000 },
    { tool: "whatweb", versionArgs: ["--version"], testArgs: ["https://example.com"], timeoutMs: 25000 },
    { tool: "exiftool", versionArgs: ["-ver"], testArgs: ["/etc/os-release"], timeoutMs: 15000 },
    { tool: "sherlock", versionArgs: ["--version"], testArgs: ["--site", "GitHub", "--timeout", "10", "octocat"], timeoutMs: 30000 },
    { tool: "maigret", versionArgs: ["--version"], testArgs: ["--site", "GitHub", "--timeout", "10", "--no-progressbar", "octocat"], timeoutMs: 35000 },
    { tool: "theHarvester", versionArgs: ["-h"], testArgs: ["-d", "example.com", "-b", "duckduckgo", "-l", "5"], timeoutMs: 35000 },
    { tool: "dnsrecon", versionArgs: ["-v"], testArgs: ["-d", "example.com", "-t", "std"], timeoutMs: 25000 },
    { tool: "dnsenum", versionArgs: ["--help"], testArgs: ["--noreverse", "--nocolor", "example.com"], timeoutMs: 30000 },
    { tool: "fierce", versionArgs: ["--help"], testArgs: ["--domain", "example.com", "--delay", "0"], timeoutMs: 30000 },
    { tool: "holehe", versionArgs: ["--help"], testArgs: ["--only-used", "--no-color", "test@example.com"], timeoutMs: 45000 },
    { tool: "phoneinfoga", versionArgs: ["version"], testArgs: ["scan", "-n", "+14155552671"], timeoutMs: 25000 },
    { tool: "curl", versionArgs: ["--version"], testArgs: ["-sI", "https://example.com"], timeoutMs: 15000 },
];

async function main() {
    const health = checkDockerHealth();
    const image = checkDockerImage();
    if (!health.available || !image.loaded) {
        console.error("Docker or forenxai-osint-tools:latest unavailable");
        process.exit(1);
    }

    const results = [];
    for (const spec of TOOL_SPECS) {
        const ver = await executeDockerTool({ tool: spec.tool, args: spec.versionArgs, timeoutMs: 15000 });
        const run = await executeDockerTool({ tool: spec.tool, args: spec.testArgs, timeoutMs: spec.timeoutMs });

        const verOk = (ver.stdout || ver.stderr || "").trim().length > 0;
        const stdoutLen = (run.stdout || "").trim().length;
        const stderrLen = (run.stderr || "").trim().length;

        let status = "FAILED";
        if (run.timedOut) {
            status = stdoutLen > 0 ? "PARTIALLY VERIFIED" : "FAILED";
        } else if (run.exitCode === 0 && stdoutLen > 0) {
            status = "VERIFIED";
        } else if (verOk && (stdoutLen > 0 || stderrLen > 0)) {
            status = "PARTIALLY VERIFIED";
        }

        const entry = {
            tool: spec.tool,
            verExit: ver.exitCode,
            testCmd: `${spec.tool} ${spec.testArgs.join(" ")}`,
            exitCode: run.exitCode,
            timedOut: Boolean(run.timedOut),
            stdoutLen,
            stderrLen,
            stderrSample: (run.stderr || "").trim().slice(0, 120),
            status,
        };
        results.push(entry);
        console.log(JSON.stringify(entry));
    }

    console.log("\n=== SUMMARY ===");
    const counts = results.reduce((acc, r) => {
        acc[r.status] = (acc[r.status] || 0) + 1;
        return acc;
    }, {});
    console.log(JSON.stringify(counts));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
