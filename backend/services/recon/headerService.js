const { calculateRisk } = require("./riskEngine");
const { validateTarget, safeHttpGet } = require("./targetValidator");
const { createFinding, createModuleResult } = require("./reconResultSchema");

function analyzeCspValue(value) {
    const lower = value.toLowerCase();
    const issues = [];
    const directiveMap = {};
    const duplicateDirectives = [];

    const rawDirectives = value.split(";").map((d) => d.trim()).filter(Boolean);
    for (const dir of rawDirectives) {
        const parts = dir.split(/\s+/);
        const name = (parts[0] || "").toLowerCase();
        const sources = parts.slice(1);
        if (directiveMap[name]) {
            duplicateDirectives.push(name);
        } else {
            directiveMap[name] = sources;
        }
    }

    if (lower.includes("'unsafe-inline'")) issues.push("uses 'unsafe-inline'");
    if (lower.includes("'unsafe-eval'")) issues.push("uses 'unsafe-eval'");
    if (/\s\*(?:\s|;|$)/.test(lower)) issues.push("contains wildcard '*' source");
    if (!directiveMap["default-src"] && !directiveMap["script-src"]) {
        issues.push("missing default-src or script-src directive");
    }
    if (!directiveMap["frame-ancestors"]) {
        issues.push("missing frame-ancestors directive");
    }
    if (!directiveMap["object-src"] && (!directiveMap["default-src"] || !directiveMap["default-src"].includes("'none'"))) {
        issues.push("missing restrictive object-src directive");
    }
    if (duplicateDirectives.length > 0) {
        issues.push(`duplicate directives: ${[...new Set(duplicateDirectives)].join(", ")}`);
    }

    return {
        directives: rawDirectives,
        directiveMap,
        duplicateDirectives: [...new Set(duplicateDirectives)],
        weak: issues.length > 0,
        issues,
    };
}

function analyzeHstsValue(value) {
    const lower = value.toLowerCase();
    const maxAgeMatch = lower.match(/max-age=(\d+)/);
    const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : 0;
    const includeSubDomains = lower.includes("includesubdomains");
    const preload = lower.includes("preload");
    const issues = [];

    if (maxAge === 0) issues.push("max-age is 0 (HSTS disabled)");
    else if (maxAge < 31536000) issues.push(`max-age (${maxAge}s) is below 1 year (31536000s)`);
    if (!includeSubDomains) issues.push("missing includeSubDomains directive");

    return {
        maxAge,
        includeSubDomains,
        preload,
        weak: issues.length > 0,
        issues,
    };
}

const HEADER_SPECS = [
    {
        key: "content-security-policy",
        name: "Content-Security-Policy",
        missingSeverity: "High",
        description: "Controls allowed script, style, and resource origins to mitigate XSS and data injection.",
        recommendation: "Implement a strict Content-Security-Policy without 'unsafe-inline', 'unsafe-eval', or wildcard sources.",
        evaluate: (val) => {
            const analysis = analyzeCspValue(val);
            if (analysis.weak) {
                return {
                    status: "Weak",
                    severity: "Medium",
                    recommendation: `Strengthen CSP: ${analysis.issues.join(", ")}.`,
                    analysis,
                };
            }
            return { status: "Present", severity: "Info", recommendation: "Policy configured without obvious unsafe directives.", analysis };
        },
    },
    {
        key: "strict-transport-security",
        name: "Strict-Transport-Security",
        missingSeverity: "High",
        description: "Enforces HTTPS connections and protects against protocol downgrade attacks.",
        recommendation: "Set Strict-Transport-Security: max-age=31536000; includeSubDomains; preload.",
        evaluate: (val) => {
            const analysis = analyzeHstsValue(val);
            if (analysis.weak) {
                return {
                    status: "Weak",
                    severity: analysis.maxAge === 0 ? "High" : "Low",
                    recommendation: `Improve HSTS: ${analysis.issues.join(", ")}.`,
                    analysis,
                };
            }
            return { status: "Present", severity: "Info", recommendation: "Strong HSTS policy configured.", analysis };
        },
    },
    {
        key: "x-frame-options",
        name: "X-Frame-Options",
        missingSeverity: "Medium",
        description: "Protects against clickjacking by restricting iframe embedding.",
        recommendation: "Set X-Frame-Options to DENY or SAMEORIGIN.",
        evaluate: (val) => {
            const upper = val.trim().toUpperCase();
            if (upper !== "DENY" && upper !== "SAMEORIGIN") {
                return { status: "Weak", severity: "Medium", recommendation: `Replace '${val}' with DENY or SAMEORIGIN.` };
            }
            return { status: "Present", severity: "Info", recommendation: "No action needed." };
        },
    },
    {
        key: "x-content-type-options",
        name: "X-Content-Type-Options",
        missingSeverity: "Medium",
        description: "Prevents browsers from MIME-sniffing responses away from declared Content-Type.",
        recommendation: "Set X-Content-Type-Options to nosniff.",
        evaluate: (val) => {
            if (val.trim().toLowerCase() !== "nosniff") {
                return { status: "Weak", severity: "Low", recommendation: `Set value to 'nosniff' (currently '${val}').` };
            }
            return { status: "Present", severity: "Info", recommendation: "No action needed." };
        },
    },
    {
        key: "referrer-policy",
        name: "Referrer-Policy",
        missingSeverity: "Low",
        description: "Controls how much referrer information is included with outgoing requests.",
        recommendation: "Configure Referrer-Policy to strict-origin-when-cross-origin or no-referrer.",
        evaluate: (val) => {
            const lower = val.trim().toLowerCase();
            if (lower === "unsafe-url" || lower === "no-referrer-when-downgrade") {
                return { status: "Weak", severity: "Low", recommendation: `Consider tightening '${val}' to strict-origin-when-cross-origin.` };
            }
            return { status: "Present", severity: "Info", recommendation: "No action needed." };
        },
    },
    {
        key: "permissions-policy",
        name: "Permissions-Policy",
        missingSeverity: "Low",
        description: "Restricts browser APIs and features (camera, microphone, geolocation).",
        recommendation: "Define a Permissions-Policy disabling unused browser features.",
    },
    {
        key: "cross-origin-opener-policy",
        name: "Cross-Origin-Opener-Policy",
        missingSeverity: "Low",
        description: "Isolates browsing context from cross-origin windows to mitigate Spectre/XS-Leaks.",
        recommendation: "Set Cross-Origin-Opener-Policy: same-origin where compatible.",
    },
    {
        key: "cross-origin-resource-policy",
        name: "Cross-Origin-Resource-Policy",
        missingSeverity: "Low",
        description: "Controls whether cross-origin documents may embed or load this resource.",
        recommendation: "Set Cross-Origin-Resource-Policy: same-origin or same-site.",
    },
    {
        key: "cross-origin-embedder-policy",
        name: "Cross-Origin-Embedder-Policy",
        missingSeverity: "Low",
        description: "Requires cross-origin resources to explicitly opt-in via CORP or CORS.",
        recommendation: "Set Cross-Origin-Embedder-Policy: require-corp when cross-origin isolation is needed.",
    },
];

const getSecurityHeaders = async (rawDomain) => {
    const start = Date.now();
    try {
        const validated = await validateTarget(rawDomain, { resolveDns: true });
        const { response, finalUrl } = await safeHttpGet(validated.url, { timeout: 10000 });
        const headers = response.headers || {};

        const findings = [];
        const standardizedFindings = [];
        let cspAnalysis = null;
        let hstsAnalysis = null;

        for (const item of HEADER_SPECS) {
            const rawValue = headers[item.key];
            const valueStr = Array.isArray(rawValue) ? rawValue.join("; ") : rawValue;
            const exists = typeof valueStr === "string" && valueStr.trim().length > 0;

            let status = exists ? "Present" : "Missing";
            let severity = exists ? "Info" : item.missingSeverity;
            let recommendation = exists ? "No action needed." : item.recommendation;

            if (exists && typeof item.evaluate === "function") {
                const evalRes = item.evaluate(valueStr);
                status = evalRes.status;
                severity = evalRes.severity;
                recommendation = evalRes.recommendation;
                if (item.key === "content-security-policy") cspAnalysis = evalRes.analysis;
                if (item.key === "strict-transport-security") hstsAnalysis = evalRes.analysis;
            }

            findings.push({
                header: item.name,
                status,
                severity,
                description: item.description,
                recommendation,
                value: exists ? valueStr : "-",
            });

            if (status !== "Present") {
                standardizedFindings.push(
                    createFinding({
                        category: "Security Headers",
                        title: `${status} Security Header: ${item.name}`,
                        description: item.description,
                        severity,
                        affectedAsset: finalUrl,
                        evidence: exists ? `${item.name}: ${valueStr}` : `${item.name} not present in HTTP response`,
                        sourceModule: "Security Header Analysis",
                        recommendation,
                    })
                );
            }
        }

        const risk = calculateRisk(findings);

        // Header Interaction Analysis
        const headerByKey = {};
        for (const f of findings) {
            headerByKey[f.header.toLowerCase()] = f;
        }
        const interactions = [];
        const hasFrameAncestors = Boolean(cspAnalysis?.directiveMap?.["frame-ancestors"]);
        const xfoStatus = headerByKey["x-frame-options"]?.status;
        if (hasFrameAncestors && xfoStatus === "Missing") {
            interactions.push("Clickjacking protection is handled by CSP frame-ancestors even though X-Frame-Options is absent.");
        } else if (!hasFrameAncestors && xfoStatus === "Missing") {
            interactions.push("Neither X-Frame-Options nor CSP frame-ancestors is configured for clickjacking protection.");
        }
        const coopOk = headerByKey["cross-origin-opener-policy"]?.status === "Present";
        const coepOk = headerByKey["cross-origin-embedder-policy"]?.status === "Present";
        const corpOk = headerByKey["cross-origin-resource-policy"]?.status === "Present";
        interactions.push(
            coopOk && coepOk
                ? "Cross-origin isolation (COOP + COEP) is enabled."
                : `Cross-origin isolation is not fully enabled (COOP: ${coopOk ? "Present" : "Missing"}, COEP: ${coepOk ? "Present" : "Missing"}, CORP: ${corpOk ? "Present" : "Missing"} — optional unless SharedArrayBuffer/isolation is required).`
        );
        if (finalUrl.startsWith("https://") && headerByKey["strict-transport-security"]?.status === "Missing") {
            interactions.push("Site serves HTTPS, but HSTS is absent so initial HTTP requests are not browser-pinned to HTTPS.");
        }

        const summary = {
            totalChecked: findings.length,
            present: findings.filter((f) => f.status === "Present").length,
            weak: findings.filter((f) => f.status === "Weak").length,
            missing: findings.filter((f) => f.status === "Missing").length,
            cspAnalysis,
            hstsAnalysis,
            interactions,
        };

        const duration = Date.now() - start;
        const envelope = createModuleResult({
            module: "Security Header Analysis",
            success: true,
            target: validated.domain,
            duration,
            data: {
                url: finalUrl,
                findings,
                risk,
                summary,
            },
            findings: standardizedFindings,
            errors: [],
        });

        return {
            ...envelope,
            url: finalUrl,
            findings,
            risk,
            summary,
        };
    } catch (error) {
        return {
            ...createModuleResult({
                module: "Security Header Analysis",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                data: { findings: [] },
                errors: [error.message],
            }),
            findings: [],
            risk: { score: 0, level: "Unknown" },
            error: error.message,
        };
    }
};

module.exports = {
    getSecurityHeaders,
    analyzeCspValue,
    analyzeHstsValue,
};
