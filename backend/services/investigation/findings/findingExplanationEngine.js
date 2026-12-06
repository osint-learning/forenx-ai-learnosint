const { askOllama } = require("../../ai/ollamaService");

const CATEGORY_GUIDANCE = {
    "DNS Configuration Weakness": {
        significance: "Authoritative DNS and email authentication policies (SPF, DMARC, CAA) govern mail spoofing resistance and certificate issuance controls.",
        impact: "Weak or missing policies increase the likelihood that unauthorized senders could spoof the domain or that certificate issuance is less constrained. This does not confirm active spoofing.",
        falsePositives: "Domains that intentionally do not send email may omit MX/SPF, or external mail relays may be managed on subdomains.",
    },
    "Domain Infrastructure Exposure": {
        significance: "Public DNS and network endpoint resolution exposes the internet-facing perimeter and hosting/CDN topology of the target.",
        impact: "Publicly reachable IP endpoints form the externally observable attack surface. Normal operation requires public DNS resolution for web services.",
        falsePositives: "Shared CDN, anycast, or cloud load-balancer IPs serve many unrelated customers and do not indicate shared ownership or origin exposure.",
    },
    "SSL Certificate and Hostname Relationships": {
        significance: "TLS certificates establish transport encryption and bind cryptographic identity to Subject Alternative Name (SAN) hostnames.",
        impact: "Expired, invalid, or mismatched certificates cause browser trust errors and weaken transport security. Valid multi-SAN certificates are normal for multi-domain hosting.",
        falsePositives: "CDN and SaaS providers frequently bundle unrelated customer domains on a single SAN certificate; SAN co-occurrence does not prove common ownership.",
    },
    "Technology Stack Exposure": {
        significance: "Public HTTP headers, HTML markers, and asset paths reveal client, server, and framework components used to serve the application.",
        impact: "Exposed software names and exact versions help observers map the technology stack. Detection alone does not confirm a software vulnerability.",
        falsePositives: "Reverse proxies, CDNs, or custom headers can mask or mimic server banners, and passive fingerprints cannot verify patch levels.",
    },
    "Web Security Configuration Weakness": {
        significance: "HTTP security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy) and cookie flags enforce browser-side defense-in-depth.",
        impact: "Missing defensive controls reduce browser protections against XSS, clickjacking, MIME sniffing, or cookie interception if an underlying flaw exists.",
        falsePositives: "Some security controls are enforced at an upstream WAF/proxy, or specific endpoints (APIs, static assets) intentionally omit browser-oriented headers.",
    },
    "Infrastructure Relationship Anomalies": {
        significance: "Discrepancies between HTTP Server headers, technology fingerprints, or SSL hostname coverage can indicate proxy layering or misconfiguration.",
        impact: "Misconfigured virtual hosts or mismatched TLS certificates can disrupt client trust or expose unintended origin behavior.",
        falsePositives: "Legitimate CDN edge rewriting (e.g., Cloudflare or CloudFront modifying origin Server headers) commonly produces apparent header disagreements.",
    },
    "Cross-Source Corroborated Observations": {
        significance: "Independent OSINT modules agreeing on the same entity or relationship increase confidence in the observed infrastructure.",
        impact: "Corroborated observations provide reliable pivot points for authorized investigation without implying a security flaw on their own.",
        falsePositives: "Multiple modules querying the same cached DNS or HTTP endpoint may reflect consistent public configuration rather than an anomaly.",
    },
    "Potential Attack Surface Expansion": {
        significance: "Discovered subdomains and robots.txt disallow directives highlight additional hostnames and paths within the public perimeter.",
        impact: "Unmonitored subdomains or unauthenticated administrative paths can expand the target's exposure if not properly secured.",
        falsePositives: "SAN entries may represent retired or CDN-managed hostnames, and robots.txt entries do not prove the listed paths exist or are accessible.",
    },
};

function buildFindingExplanation(finding = {}) {
    const category = finding.category || "General";
    const meta = CATEGORY_GUIDANCE[category] || {
        significance: "Passive OSINT observations document externally visible configuration and infrastructure characteristics.",
        impact: "Observed characteristics may inform perimeter review; passive observation alone does not confirm exploitability.",
        falsePositives: "Verify passive observations against authoritative configuration before treating them as confirmed defects.",
    };

    const sources = Array.isArray(finding.sourceModules) && finding.sourceModules.length > 0
        ? finding.sourceModules.join(", ")
        : "Investigation Evidence";
    const evidences = Array.isArray(finding.evidenceReferences) ? finding.evidenceReferences : [];
    const linked = Array.isArray(finding.linkedEvidence) ? finding.linkedEvidence : [];
    const conflicts = linked.filter((e) => e.verificationStatus === "Conflicting");

    const findingSummary = finding.description || `${finding.title} observed on ${(finding.affectedAssets || []).join(", ") || "target"}.`;

    const technicalExplanation =
        `Detected via ${sources} using ${evidences.length} verified observation(s)` +
        `${finding.supportingRelationships?.length ? ` and ${finding.supportingRelationships.length} OSINT relationship(s)` : ""}. ` +
        `Primary evidence: ${evidences.slice(0, 2).join(" ; ") || "None recorded"}.`;

    const evidenceBasedReasoning =
        `Supported by ${linked.length || evidences.length} evidence record(s) from ${sources}. ` +
        (conflicts.length > 0
            ? `Conflicting evidence detected (${conflicts.length} record(s)); confidence adjusted accordingly. `
            : "No conflicting evidence was observed across supporting modules. ") +
        (Array.isArray(finding.limitations) && finding.limitations.length > 0
            ? `Limitations: ${finding.limitations.join(" ")}`
            : "");

    const confidenceExplanation =
        `Assigned ${finding.confidence}% (${finding.confidenceLabel || "Moderate"}) confidence based on ` +
        `${finding.sourceModules?.length || 1} independent source module(s)` +
        `${finding.confidenceBreakdown?.directObservation === false ? " (inferred observation)" : " (direct observation)"}. ` +
        `Confidence measures evidence reliability—not security severity (${finding.severity}).`;

    return {
        findingSummary,
        technicalExplanation,
        securitySignificance: meta.significance,
        potentialImpact: meta.impact,
        remediationGuidance: Array.isArray(finding.recommendations) ? finding.recommendations : [],
        evidenceBasedReasoning: evidenceBasedReasoning.trim(),
        confidenceExplanation,
        falsePositiveConsiderations: meta.falsePositives,
        explanationSource: "deterministic",
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Optional grounded AI enrichment via Ollama with strict deterministic fallback.
 * AI must never invent CVEs, vulnerabilities, or new evidence.
 */
async function enrichExplanationWithAi(finding = {}, deterministicExplanation = null, askFn = askOllama) {
    const base = deterministicExplanation || buildFindingExplanation(finding);
    const evidences = (finding.evidenceReferences || []).slice(0, 5);
    if (evidences.length === 0) {
        return { ...base, explanationSource: "deterministic" };
    }

    const prompt = [
        "Return ONLY valid JSON with a single key \"summary\" containing 2-3 concise sentences explaining the technical significance and defensive next steps for this passive OSINT finding.",
        "Use ONLY the provided evidence. Describe missing security headers strictly as security configuration weaknesses or defense-in-depth gaps, never as confirmed exploitable vulnerabilities. Do not invent CVEs, exploits, incidents, or statistics.",
        `Title: ${finding.title}`,
        `Category: ${finding.category}`,
        `Severity: ${finding.severity}`,
        `Confidence: ${finding.confidence}% (${finding.confidenceLabel})`,
        `Evidence: ${evidences.join(" | ")}`,
    ].join("\n");

    try {
        const aiRes = await askFn(prompt, null, {
            taskName: "phase3-finding-explanation",
            timeout: 45000,
            numPredict: 260,
            temperature: 0.1,
            format: "json",
            systemPrompt:
                'You are a concise cybersecurity analyst. Return ONLY a JSON object {"summary": "..."} with 2-3 direct sentences grounded strictly in the provided evidence. Do NOT invent CVEs, incidents, statistics, or unverified claims.',
        });
        if (aiRes && aiRes.success && typeof aiRes.response === "string") {
            let text = aiRes.response.trim();
            try {
                const parsed = JSON.parse(text);
                if (parsed && typeof parsed.summary === "string") {
                    text = parsed.summary.trim();
                }
            } catch {
                // Keep plain text if mock/model returned non-JSON prose
            }
            // Guardrail: reject short/empty output, hallucinated CVE IDs, or leaked reasoning preambles
            const evidenceBlob = evidences.join(" ");
            const cveMatches = text.match(/CVE-\d{4}-\d+/gi) || [];
            const hasInventedCve = cveMatches.some((cve) => !evidenceBlob.toUpperCase().includes(cve.toUpperCase()));
            const hasLeakedReasoning = /^(we are given|analysis of the evidence|let's craft|thinking process)/i.test(text);
            if (text.length >= 20 && !hasInventedCve && !hasLeakedReasoning) {
                return {
                    ...base,
                    aiSummary: text,
                    explanationSource: "ai_enriched",
                    aiModel: aiRes.model || "qwen3:4b",
                };
            }
        }
    } catch {
        // Fallback to deterministic explanation cleanly
    }

    return {
        ...base,
        explanationSource: "deterministic_fallback",
    };
}

module.exports = {
    buildFindingExplanation,
    enrichExplanationWithAi,
};
