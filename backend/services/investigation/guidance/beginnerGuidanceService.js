const mongoose = require("mongoose");
const Tool = require("../../../models/Tool");
const { askOllama } = require("../../ai/ollamaService");
const { aiCache } = require("../../ai/aiCache");

const BEGINNER_GLOSSARY = {
    dns: {
        term: "DNS (Domain Name System)",
        definition: "The internet's address book that translates human-readable domain names into numerical IP addresses and mail routing records.",
        whyItMatters: "DNS records show where a website is hosted, which mail servers handle its email, and whether anti-spoofing policies like SPF and DMARC exist.",
        practicalExample: "An A record maps example.com to 93.184.216.34, while an MX record points to mail.example.com.",
    },
    ip_address: {
        term: "IP Address",
        definition: "A numerical network identifier (IPv4 or IPv6) assigned to a server or network interface on the internet.",
        whyItMatters: "IP addresses reveal hosting providers or Content Delivery Networks (CDNs), though shared IPs do not prove two domains share the same owner.",
        practicalExample: "93.184.216.34 is an IPv4 address; 2606:2800:220:1:: is an IPv6 prefix.",
    },
    subdomains: {
        term: "Subdomains",
        definition: "Sub-sections of a primary domain (such as api.example.com or mail.example.com) used to organize different services.",
        whyItMatters: "Subdomains can host separate applications, staging environments, or APIs that expand the public attack surface.",
        practicalExample: "portal.example.com may run on a different server than www.example.com.",
    },
    whois: {
        term: "WHOIS Registration",
        definition: "Public domain registration metadata listing registrar, registration/expiration dates, and authoritative nameservers.",
        whyItMatters: "Helps verify domain age, registrar controls, and whether DNS delegation matches expected infrastructure.",
        practicalExample: "WHOIS shows nameservers ns1.example.net and registrar details.",
    },
    ssl_tls: {
        term: "SSL/TLS Certificates",
        definition: "Digital certificates that encrypt HTTPS traffic and cryptographically bind a public key to one or more hostnames.",
        whyItMatters: "Expired or mismatched certificates weaken transport trust, while Subject Alternative Names (SANs) list covered hostnames.",
        practicalExample: "A certificate issued to example.com may also list www.example.com in its SAN field.",
    },
    http_security_headers: {
        term: "HTTP Security Headers",
        definition: "Response headers sent by a web server (like CSP, HSTS, X-Frame-Options) that instruct browsers to enforce safety rules.",
        whyItMatters: "Missing headers are defense-in-depth configuration weaknesses—they reduce browser protections if another flaw exists, but do not prove active exploitation.",
        practicalExample: "Content-Security-Policy (CSP) restricts which scripts a browser is allowed to run.",
    },
    metadata: {
        term: "Metadata",
        definition: "Descriptive information embedded in HTML pages, headers, or files (such as generator tags, server banners, or author fields).",
        whyItMatters: "Metadata can reveal software frameworks or organizational hints during passive reconnaissance.",
        practicalExample: "A Server: nginx/1.24.0 header indicates the web server software.",
    },
    osint_correlation: {
        term: "OSINT Correlation",
        definition: "Connecting individual public observations (DNS, SSL, HTTP headers, WHOIS) into verified relationships.",
        whyItMatters: "Helps investigators see how assets relate rather than reading isolated raw outputs.",
        practicalExample: "Linking example.com -> resolves_to -> 93.184.216.34 and example.com -> uses_technology -> Nginx.",
    },
    evidence_integrity: {
        term: "Evidence Integrity",
        definition: "Verification that every finding points to real, non-placeholder, non-conflicting stored observations.",
        whyItMatters: "Prevents unsupported conclusions or broken links from misleading an investigation.",
        practicalExample: "Flagging a conflict when an edge proxy and origin header disagree on the server software.",
    },
    confidence_scores: {
        term: "Confidence Score (0-100%)",
        definition: "A measure of how reliable and well-corroborated the evidence is—NOT how severe or dangerous a finding is.",
        whyItMatters: "A harmless informational DNS record can have 95% (Very High) confidence because it was directly observed, without being a security risk.",
        practicalExample: "90-100 is Very High confidence; 1-39 is Low confidence requiring manual review.",
    },
    attack_surface: {
        term: "Attack Surface",
        definition: "The sum of all publicly visible digital assets (domains, IPs, certificates, technologies) reachable from outside.",
        whyItMatters: "Understanding the exposed perimeter helps defenders verify what is intentionally public.",
        practicalExample: "A public domain, its resolved IPv4 endpoint, and its HTTPS web server form part of the attack surface.",
    },
    investigation_relationships: {
        term: "Investigation Relationships",
        definition: "Documented connections between entities, findings, and evidence, labeled as either Direct or Inferred.",
        whyItMatters: "Distinguishing direct observations from inferred links avoids false assumptions such as shared CDN ownership.",
        practicalExample: "A direct DNS A record is Direct, whereas two findings sharing evidence are Inferred.",
    },
};

const STEP_RULE_GUIDANCE = {
    PATH_RECON_INSPECTION: {
        whatItMeans: "Review the passive reconnaissance baseline collected for the target domain.",
        whyNecessary: "Every accurate OSINT investigation starts with verified DNS, SSL, and HTTP observations.",
        whatUserWillDo: "Open the Recon Intelligence Dossier on the left and expand DNS, SSL, and Security Headers.",
        whatToLookFor: "Resolved IP addresses, nameservers, certificate validity, and any missing security headers.",
        expectedOutput: "A clear baseline of the target's public infrastructure and configuration.",
        whatToDoNext: "Proceed to OSINT Correlation to connect these observations into entities and relationships.",
    },
    PATH_OSINT_CORRELATION: {
        whatItMeans: "Group raw reconnaissance facts into normalized entities and evidence-backed relationships.",
        whyNecessary: "Correlation reveals how domains, IPs, certificates, and technologies connect.",
        whatUserWillDo: "Open the OSINT Correlation tab and review extracted entities and relationships.",
        whatToLookFor: "Direct DNS/SSL links versus inferred relationships that require extra caution.",
        expectedOutput: "A structured graph of entities, relationships, and preliminary correlated observations.",
        whatToDoNext: "Generate Correlated Findings to evaluate security significance and confidence.",
    },
    PATH_CORRELATED_FINDINGS: {
        whatItMeans: "Review structured findings synthesized from multiple OSINT modules.",
        whyNecessary: "Combines scattered observations into explainable findings with confidence scores.",
        whatUserWillDo: "Open Correlated Findings and click 'Explain Finding' on any item.",
        whatToLookFor: "Severity, confidence category, linked evidence, and false-positive considerations.",
        expectedOutput: "Evidence-backed findings with 8-part explanations and remediation guidance.",
        whatToDoNext: "Check Evidence Integrity or run Custom Risk Assessment.",
    },
    PATH_EVIDENCE_INTEGRITY: {
        whatItMeans: "Inspect evidence links flagged as missing, broken, or conflicting across modules.",
        whyNecessary: "Conflicting or broken evidence lowers reliability and must be verified before drawing conclusions.",
        whatUserWillDo: "Open the Evidence tab and inspect the Linked OSINT Evidence catalog.",
        whatToLookFor: "Records marked 'Conflicting' or warnings about missing/broken references.",
        expectedOutput: "Clear understanding of which observations agree and which need manual verification.",
        whatToDoNext: "Review the conflicting module outputs in the Recon Dossier.",
    },
    PATH_RELATIONSHIP_REVIEW: {
        whatItMeans: "Verify inferred relationships between assets or findings as an analyst.",
        whyNecessary: "Automated correlation can spot patterns, but humans must confirm or dispute uncertain links.",
        whatUserWillDo: "Open the Relationships tab, filter for Inferred links, and mark them Reviewed or Disputed.",
        whatToLookFor: "Shared CDN/SAN limitations and supporting evidence for each relationship.",
        expectedOutput: "An auditable analyst review trail without altering machine confidence.",
        whatToDoNext: "Proceed to Risk Assessment or Investigation Graph.",
    },
    PATH_SECURITY_HEADER_REVIEW: {
        whatItMeans: "Review missing browser security headers (such as CSP or HSTS) detected in HTTP responses.",
        whyNecessary: "Missing headers represent defense-in-depth configuration weaknesses that should be hardened.",
        whatUserWillDo: "Inspect the Security Headers section and linked Correlated Findings.",
        whatToLookFor: "Which headers are marked Missing and whether upstream proxies/WAFs might enforce them.",
        expectedOutput: "A prioritized list of browser hardening recommendations.",
        whatToDoNext: "Run Risk Assessment to see how these weaknesses affect overall exposure.",
    },
    PATH_RISK_ASSESSMENT: {
        whatItMeans: "Evaluate the overall security exposure using the Custom Risk Scoring Engine.",
        whyNecessary: "Separates informational observations from higher-priority security weaknesses.",
        whatUserWillDo: "Open the Risk Assessment tab and review the score breakdown for each finding.",
        whatToLookFor: "Severity, exposure, correlation strength, evidence quality, and remediation steps.",
        expectedOutput: "Transparent risk scores (0-100) and prioritized remediation actions.",
        whatToDoNext: "Explore the Attack Surface Map and Investigation Graph for visual context.",
    },
    PATH_VISUAL_PATH_EXPLORATION: {
        whatItMeans: "Visually trace how entities, findings, and evidence connect.",
        whyNecessary: "Visual paths help verify how a finding traces back to concrete evidence.",
        whatUserWillDo: "Open Investigation Graph and use Path Explorer between an Entity and Evidence node.",
        whatToLookFor: "Solid (Direct) vs dashed (Inferred) lines and verified evidence links.",
        expectedOutput: "Interactive visual confirmation of investigative paths.",
        whatToDoNext: "Review the Investigation Timeline and prepare your final report.",
    },
};

const KNOWN_TOOLS = {
    dig: { passive: true, purpose: "Queries public DNS servers for domain records (A, AAAA, MX, NS, TXT).", risk: "Low network footprint against DNS resolvers; does not scan ports on the target host." },
    nslookup: { passive: true, purpose: "Queries DNS resolvers to inspect domain-to-IP and mail server records.", risk: "Queries configured DNS resolvers; minimal direct target interaction." },
    whois: { passive: true, purpose: "Queries public WHOIS registries for domain registration and nameserver metadata.", risk: "Queries public registry servers; no direct traffic sent to the target web server." },
    host: { passive: true, purpose: "Performs DNS lookups to resolve hostnames to IP addresses and vice versa.", risk: "Queries DNS resolvers; passive with respect to target application endpoints." },
    curl: { passive: false, purpose: "Sends HTTP/HTTPS requests to a target URL to inspect headers or responses.", risk: "Directly contacts the target web server and appears in target access logs." },
    openssl: { passive: false, purpose: "Connects to a TLS port to inspect SSL/TLS certificate details and cipher suites.", risk: "Establishes a direct TCP/TLS handshake with the target server." },
    nmap: { passive: false, purpose: "Probes target IP addresses/ports to discover open ports and network services.", risk: "Active network scanning that generates direct probe traffic and may trigger IDS/IPS alerts; requires explicit authorization." },
    nikto: { passive: false, purpose: "Performs active web server vulnerability and misconfiguration scanning.", risk: "Intrusive active scanning generating high-volume HTTP requests; strictly requires written authorization." },
    gobuster: { passive: false, purpose: "Brute-forces hidden directories, files, or subdomains via repeated requests.", risk: "Intrusive active enumeration that creates heavy log noise; strictly requires authorization." },
};

const KNOWN_FLAGS = {
    "+short": "Outputs concise DNS answers without verbose headers.",
    "-t": "Specifies the DNS record type to query (e.g. A, MX, TXT, NS).",
    "-i": "Performs an HTTP HEAD request to inspect response headers only (curl -I).",
    "-I": "Performs an HTTP HEAD request to inspect response headers only.",
    "-L": "Follows HTTP redirects automatically.",
    "-sV": "Probes open ports to detect service/version information (active probing).",
    "-sS": "Performs a TCP SYN stealth port scan (active network probing).",
    "-p": "Specifies target port(s) or port range to probe.",
    "-Pn": "Skips host discovery ping and treats target as online.",
    "-A": "Enables aggressive OS detection, version detection, script scanning, and traceroute.",
    "-connect": "Specifies host:port for TLS handshake inspection (openssl s_client).",
    "-servername": "Sets the TLS SNI hostname during handshake inspection.",
};

function sanitizeText(val, maxLen = 400) {
    if (typeof val !== "string") return "";
    return val.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function getBeginnerConceptExplanation(conceptKey = "") {
    const key = String(conceptKey || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (BEGINNER_GLOSSARY[key]) return BEGINNER_GLOSSARY[key];
    return null;
}

function getAllBeginnerGlossary() {
    return BEGINNER_GLOSSARY;
}

function buildBeginnerStepGuidance(step = {}) {
    const template = STEP_RULE_GUIDANCE[step.ruleKey];
    if (template) {
        return {
            ...template,
            beginnerTip:
                step.status === "blocked"
                    ? `This step is currently blocked: ${step.blockedReason || "complete earlier steps first."}`
                    : `Recommended module: ${step.targetModule || "Workspace"} (${step.priority} priority).`,
        };
    }

    return {
        whatItMeans: step.title || "Review this investigation step.",
        whyNecessary: step.rationale || "Helps build evidence-backed understanding of the target.",
        whatUserWillDo: `Open ${step.targetModule || "the relevant investigation tab"} and inspect stored observations.`,
        whatToLookFor: "Verified evidence, confidence levels, and any flagged limitations.",
        expectedOutput: step.expectedValue || "Structured evidence supporting your investigation.",
        whatToDoNext: "Mark the step completed once you have reviewed the evidence.",
        beginnerTip: "Recommendations guide your workflow and are never treated as confirmed findings on their own.",
    };
}

async function getBeginnerToolGuidance(toolName = "") {
    const cleanName = sanitizeText(toolName, 80);
    if (!cleanName) {
        return {
            toolName: "Unknown Tool",
            whatItDoes: "No tool name was provided.",
            whyRecommended: "Select a supported OSINT tool to inspect its purpose.",
            whenToUse: "Use passive tools before any active inspection.",
            outputMeaning: "Tool output must be verified against stored evidence.",
            limitations: "Never assume tool output is infallible.",
        };
    }

    let dbTool = null;
    if (mongoose.connection.readyState === 1) {
        try {
            dbTool = await Tool.findOne({ name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i") }).lean();
        } catch {
            dbTool = null;
        }
    }

    const baseKey = cleanName.toLowerCase().split(/\s+/)[0];
    const known = KNOWN_TOOLS[baseKey];

    return {
        toolName: dbTool?.name || cleanName,
        category: dbTool?.category || (known?.passive ? "Passive OSINT" : "OSINT / Security Utility"),
        whatItDoes: dbTool?.shortDescription || dbTool?.description || known?.purpose || `OSINT utility '${cleanName}'.`,
        whyRecommended: dbTool?.purpose || known?.purpose || "Supports targeted evidence collection for the current investigation step.",
        whenToUse: dbTool?.whenToUse || "Use when passive reconnaissance data needs deeper verification.",
        outputMeaning: "Inspect returned records carefully and cross-check against existing Recon Dossier and Correlation data.",
        limitations: known?.risk || "Verify output reliability and ensure you have authorization before interacting with any target.",
    };
}

function interpretFindingForBeginner(finding = {}) {
    const exp = finding.explanation || {};
    const observedFacts = Array.isArray(finding.evidenceReferences) ? finding.evidenceReferences.slice(0, 5) : [];
    const isInferred = finding.confidenceBreakdown?.directObservation === false;

    return {
        findingId: finding.findingId || null,
        title: finding.title || "Investigation Finding",
        whatItIndicates: exp.findingSummary || finding.description || "Observed OSINT configuration or exposure pattern.",
        whyItMatters: exp.securitySignificance || "Provides visibility into externally observable target configuration.",
        whatItDoesNotProve:
            exp.falsePositiveConsiderations ||
            "Passive OSINT observations do not by themselves prove active exploitation or confirmed organizational compromise.",
        observedFacts,
        inferredRelationships: isInferred ? ["Contains inferred correlation relationships requiring analyst confirmation."] : [],
        recommendedActions: Array.isArray(finding.recommendations) ? finding.recommendations : [],
    };
}

function validateAiCommandExplanation(raw, fallbackSummary) {
    if (!raw || typeof raw !== "string") return null;
    let parsed;
    try {
        parsed = JSON.parse(raw.trim());
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
    const expectedOutput = typeof parsed.expectedOutput === "string" ? parsed.expectedOutput.trim() : "";
    if (summary.length < 15 || summary.length > 450 || expectedOutput.length < 10 || expectedOutput.length > 400) {
        return null;
    }
    if (/CVE-\d{4}-\d+/i.test(summary) || /\bcompletely\s+safe\b|\bno\s+risk\s+at\s+all\b/i.test(summary)) {
        return null;
    }
    return { summary: summary || fallbackSummary, expectedOutput };
}

async function explainCommandForBeginner({ toolName = "", command = "", useAi = false, askFn = askOllama } = {}) {
    const cleanTool = sanitizeText(toolName, 80);
    const cleanCommand = sanitizeText(command, 500);

    if (!cleanCommand) {
        const err = new Error("Command string is required and cannot be empty.");
        err.statusCode = 400;
        throw err;
    }

    const tokens = cleanCommand.split(/\s+/).filter(Boolean);
    const binary = (tokens[0] || cleanTool || "").toLowerCase();
    const known = KNOWN_TOOLS[binary] || KNOWN_TOOLS[cleanTool.toLowerCase()] || null;

    let activityClassification = "Uncertain";
    if (known) {
        activityClassification = known.passive ? "Passive (Resolver / Registry Query)" : "Active (Direct Target Interaction)";
    }

    const flagBreakdown = [];
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (i === 0) {
            flagBreakdown.push({ token: tok, meaning: known ? `Command binary: ${known.purpose}` : `Executable/binary '${tok}' (behavior not in known passive catalog).` });
            continue;
        }
        if (KNOWN_FLAGS[tok]) {
            flagBreakdown.push({ token: tok, meaning: KNOWN_FLAGS[tok] });
        } else if (tok.startsWith("-") || tok.startsWith("+")) {
            flagBreakdown.push({ token: tok, meaning: `Command option/flag '${tok}' (verify exact behavior in tool documentation).` });
        } else {
            flagBreakdown.push({ token: tok, meaning: `Target or argument '${tok}'.` });
        }
    }

    const deterministicSummary = known
        ? `${binary} command: ${known.purpose}`
        : `Command '${binary}' is not in the verified passive catalog; its exact network behavior cannot be guaranteed passively.`;

    const deterministicExpectedOutput = known?.passive
        ? "Returns public DNS or registration records without directly probing target application ports."
        : known
            ? "Returns direct responses from the target host (headers, TLS handshake, or port/service banners)."
            : "Output depends on the specified binary and arguments; inspect carefully before running.";

    const safetyConsiderations = [
        known?.risk || "Behavior cannot be reliably verified as passive; treat as potentially target-interacting.",
        "ForenX does not auto-execute recommended commands; any execution must respect sandbox and scope controls.",
        "Do not assume a command is harmless merely because it is commonly used in OSINT.",
    ];

    const authorizationRequirements =
        known?.passive
            ? "Passive lookups query public infrastructure, but you should still stay within authorized investigation scope."
            : "Explicit written authorization and verified target scope are required before sending active traffic to any target.";

    let guidanceSource = "deterministic_fallback";
    let summary = deterministicSummary;
    let expectedOutput = deterministicExpectedOutput;

    if (useAi) {
        const prompt = [
            'Return ONLY valid JSON: {"summary": "<1-2 plain beginner sentences>", "expectedOutput": "<1 sentence>"}.',
            "Explain this command simply without inventing CVEs or claiming it is completely safe.",
            `Tool: ${cleanTool || binary}`,
            `Command: ${cleanCommand}`,
            `Classification: ${activityClassification}`,
        ].join("\n");

        const runAsk = () =>
            askFn(prompt, null, {
                taskName: "phase5-beginner-command",
                timeout: 30000,
                numPredict: 200,
                temperature: 0.1,
                format: "json",
                systemPrompt: 'Output ONLY JSON {"summary": "...", "expectedOutput": "..."} in beginner-friendly language.',
            });

        try {
            let aiRes;
            if (askFn === askOllama) {
                const cacheKey = aiCache.createKey("p5CmdExplain", `${cleanTool}:${cleanCommand}`);
                const cached = await aiCache.wrap(cacheKey, runAsk, 15 * 60 * 1000);
                aiRes = cached?.data;
            } else {
                aiRes = await runAsk();
            }
            if (aiRes && aiRes.success) {
                const validated = validateAiCommandExplanation(aiRes.response, deterministicSummary);
                if (validated) {
                    summary = validated.summary;
                    expectedOutput = validated.expectedOutput;
                    guidanceSource = "ai";
                }
            }
        } catch {
            guidanceSource = "deterministic_fallback";
        }
    }

    return {
        toolName: cleanTool || binary,
        command: cleanCommand,
        activityClassification,
        summary,
        flagBreakdown,
        expectedOutput,
        safetyConsiderations,
        authorizationRequirements,
        autoExecuted: false,
        guidanceSource,
    };
}

module.exports = {
    BEGINNER_GLOSSARY,
    getBeginnerConceptExplanation,
    getAllBeginnerGlossary,
    buildBeginnerStepGuidance,
    getBeginnerToolGuidance,
    interpretFindingForBeginner,
    explainCommandForBeginner,
    validateAiCommandExplanation,
};
