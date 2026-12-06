const cheerio = require("cheerio");
const { detectTechnologies } = require("./technologyDetector");
const { detectFingerprints, extractEvidenceVersion, parseVersionDetails } = require("./fingerprintDetector");
const { calculateConfidence, classifyConfidenceStatus, MIN_REPORTABLE_CONFIDENCE } = require("./confidenceEngine");
const { validateTarget, safeHttpGet } = require("../targetValidator");
const { createFinding, createModuleResult } = require("../reconResultSchema");

const MAX_HTML_BYTES = 1_500_000;
const MAX_SCRIPTS = 300;
const MAX_STYLESHEETS = 200;

const STACK_CATEGORIES = [
    "CMS",
    "Frontend",
    "Backend",
    "Web Server",
    "CDN",
    "Hosting",
    "JavaScript Libraries",
    "Analytics",
    "Other",
];

function normalizeStackCategory(category = "") {
    const c = String(category).toLowerCase();
    if (c.includes("cms")) return "CMS";
    if (c.includes("frontend")) return "Frontend";
    if (c.includes("backend")) return "Backend";
    if (c.includes("web server") || c.includes("proxy")) return "Web Server";
    if (c.includes("cdn")) return "CDN";
    if (c.includes("hosting")) return "Hosting";
    if (c.includes("javascript") || c.includes("css") || c.includes("library")) return "JavaScript Libraries";
    if (c.includes("analytics") || c.includes("marketing")) return "Analytics";
    return "Other";
}

function buildTechExplanation(tech) {
    const signalDesc =
        tech.signals.length > 1
            ? `corroborated by ${tech.signals.length} independent signal types (${tech.signals.join(", ")})`
            : `identified via a ${tech.signals[0] || tech.detectedBy} signal`;
    const versionNote = tech.version
        ? `Version ${tech.version} was explicitly extracted from response evidence.`
        : "No explicit version string was exposed in public response evidence.";
    const reliabilityNote =
        tech.status === "Confirmed"
            ? "High reliability due to strong or corroborated indicators."
            : tech.status === "Probable"
              ? "Moderate-to-high reliability; additional corroborating signals would confirm further."
              : "Tentative detection from limited/weak evidence; verify manually before relying on it.";

    return `${tech.name} (${tech.category}) was ${signalDesc}. ${reliabilityNote} ${versionNote}`;
}

function buildTechLimitations(tech) {
    const limitations = [];
    if (!tech.version) {
        limitations.push("Exact software version is not exposed in inspected headers, metadata, or asset paths.");
    }
    if (tech.signals.length === 1) {
        limitations.push("Detected from a single signal source; passive observation cannot inspect server-side internals.");
    }
    if (tech.conflictingSignals && tech.conflictingSignals.length > 0) {
        limitations.push("Conflicting indicators were observed alongside this candidate.");
    }
    if (limitations.length === 0) {
        limitations.push("Passive HTTP/HTML inspection only; runtime behavior and hidden backend layers are not executed.");
    }
    return limitations;
}

function detectConflicts(technologies, headers = {}) {
    const conflictDetails = [];

    // 1. Multiple CMS platforms
    const cmsList = technologies.filter((t) => normalizeStackCategory(t.category) === "CMS");
    if (cmsList.length > 1) {
        conflictDetails.push({
            type: "Multiple CMS",
            candidates: cmsList.map((c) => ({ name: c.name, confidence: c.confidence, evidence: c.evidence })),
            explanation: `Multiple CMS signatures detected (${cmsList.map((c) => c.name).join(", ")}). A site typically uses one primary CMS unless reverse-proxying subpaths.`,
        });
    }

    // 2. Conflicting primary frontend SPA frameworks (excluding meta-framework + base library pairs like Next.js + React or Nuxt + Vue.js)
    const frontendList = technologies.filter((t) => normalizeStackCategory(t.category) === "Frontend");
    const hasNext = frontendList.some((t) => t.name === "Next.js");
    const hasRemix = frontendList.some((t) => t.name === "Remix");
    const hasGatsby = frontendList.some((t) => t.name === "Gatsby");
    const hasNuxt = frontendList.some((t) => t.name === "Nuxt");
    const hasSvelteKit = frontendList.some((t) => t.name === "SvelteKit");

    const independentFrontends = frontendList.filter((t) => {
        if (t.name === "React" && (hasNext || hasRemix || hasGatsby)) return false;
        if (t.name === "Vue.js" && hasNuxt) return false;
        if (t.name === "Svelte" && hasSvelteKit) return false;
        return true;
    });

    if (independentFrontends.length > 1) {
        conflictDetails.push({
            type: "Conflicting Frontend Frameworks",
            candidates: independentFrontends.map((f) => ({ name: f.name, confidence: f.confidence, evidence: f.evidence })),
            explanation: `Conflicting primary frontend frameworks detected (${independentFrontends.map((f) => f.name).join(", ")}). Weak SPA markers may be false positives or micro-frontends.`,
        });
    }

    // 3. Server header vs detected web server disagreement
    const rawServer = String(headers.server || "").trim();
    const webServers = technologies.filter((t) => normalizeStackCategory(t.category) === "Web Server");
    if (webServers.length > 1) {
        conflictDetails.push({
            type: "Multiple Web Servers",
            candidates: webServers.map((w) => ({ name: w.name, confidence: w.confidence, evidence: w.evidence })),
            explanation: `Multiple web server signatures observed (${webServers.map((w) => w.name).join(", ")}).`,
        });
    } else if (rawServer && webServers.length === 1) {
        const ws = webServers[0];
        if (!rawServer.toLowerCase().includes(ws.name.toLowerCase()) && ws.name !== "Google Web Server") {
            conflictDetails.push({
                type: "Server Header Disagreement",
                candidates: [
                    { name: rawServer, confidence: 90, evidence: `server: ${rawServer}` },
                    { name: ws.name, confidence: ws.confidence, evidence: ws.evidence },
                ],
                explanation: `HTTP Server header ('${rawServer}') differs from detected web server fingerprint ('${ws.name}').`,
            });
        }
    }

    // Penalize weak-only candidates involved in conflicts
    const conflictedNames = new Set();
    for (const c of conflictDetails) {
        for (const cand of c.candidates) {
            conflictedNames.add(cand.name);
        }
    }

    for (const tech of technologies) {
        if (conflictedNames.has(tech.name)) {
            const relevant = conflictDetails.filter((c) => c.candidates.some((cand) => cand.name === tech.name));
            tech.conflictingSignals = relevant.map((r) => r.explanation);
            const hasOnlyWeak = tech.signalDetails.every((s) => s.strength === "weak");
            if (hasOnlyWeak) {
                tech.confidence = Math.max(MIN_REPORTABLE_CONFIDENCE, tech.confidence - 15);
                tech.status = classifyConfidenceStatus(tech.confidence);
                tech.explanation = buildTechExplanation(tech);
                tech.limitations = buildTechLimitations(tech);
            }
        }
    }

    return {
        conflictDetails,
        conflicts: conflictDetails.map((c) => c.explanation),
    };
}

function buildTechnologyStackGraph(targetUrl, technologies) {
    const nodes = [
        {
            id: `target:${targetUrl}`,
            type: "Target",
            stackCategory: "Target",
            label: targetUrl,
            certainty: "Confirmed",
            confidence: 100,
        },
    ];
    const edges = [];
    const byName = new Map();

    for (const tech of technologies) {
        const nodeId = `tech:${tech.name}`;
        byName.set(tech.name, nodeId);
        nodes.push({
            id: nodeId,
            type: tech.category || "Technology",
            stackCategory: tech.stackCategory || normalizeStackCategory(tech.category),
            label: tech.version ? `${tech.name} v${tech.version}` : tech.name,
            name: tech.name,
            version: tech.version || null,
            certainty: tech.status,
            confidence: tech.confidence,
            evidences: tech.evidences || [],
        });
    }

    // Evidence-backed framework parent relationships (only if BOTH exist in detected technologies)
    const frameworkPairs = [
        ["Next.js", "React", "Built on (detected together)"],
        ["Remix", "React", "Built on (detected together)"],
        ["Gatsby", "React", "Built on (detected together)"],
        ["Nuxt", "Vue.js", "Built on (detected together)"],
        ["SvelteKit", "Svelte", "Built on (detected together)"],
    ];

    const linkedToParent = new Set();
    for (const [child, parent, relLabel] of frameworkPairs) {
        if (byName.has(child) && byName.has(parent)) {
            edges.push({
                from: byName.get(parent),
                to: byName.get(child),
                label: relLabel,
                certainty: "Confirmed",
            });
            linkedToParent.add(child);
        }
    }

    for (const tech of technologies) {
        if (!linkedToParent.has(tech.name)) {
            edges.push({
                from: `target:${targetUrl}`,
                to: `tech:${tech.name}`,
                label: tech.signals.join(" + "),
                certainty: tech.status,
            });
        }
    }

    const groupedByCategory = {};
    for (const cat of STACK_CATEGORIES) {
        groupedByCategory[cat] = [];
    }
    for (const tech of technologies) {
        const sc = tech.stackCategory || normalizeStackCategory(tech.category);
        if (!groupedByCategory[sc]) groupedByCategory[sc] = [];
        groupedByCategory[sc].push(tech);
    }

    return { nodes, edges, categories: groupedByCategory };
}

function analyzeTechnologyEvidence({ html = "", headers = {}, finalUrl = "" }) {
    const boundedHtml = typeof html === "string" ? html.slice(0, MAX_HTML_BYTES) : "";
    const normalizedHeaders = {};
    for (const [k, v] of Object.entries(headers || {})) {
        normalizedHeaders[String(k).toLowerCase()] = v;
    }

    const $ = cheerio.load(boundedHtml);

    const scripts = [];
    $("script[src]").each((_, el) => {
        if (scripts.length >= MAX_SCRIPTS) return false;
        const src = $(el).attr("src");
        if (src) scripts.push(src);
    });

    const stylesheets = [];
    $('link[rel="stylesheet"]').each((_, el) => {
        if (stylesheets.length >= MAX_STYLESHEETS) return false;
        const href = $(el).attr("href");
        if (href) stylesheets.push(href);
    });

    const metaTags = {};
    $("meta").each((_, el) => {
        const name = $(el).attr("name") || $(el).attr("property") || $(el).attr("http-equiv");
        const content = $(el).attr("content");
        if (name && content) {
            metaTags[name.toLowerCase()] = content;
        }
    });

    const rawCookies = normalizedHeaders["set-cookie"] || [];
    const cookies = Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [];

    const evidencePayload = {
        html: boundedHtml,
        headers: normalizedHeaders,
        scripts,
        stylesheets,
        metaTags,
        cookies,
        url: finalUrl,
    };

    const rawDetected = [
        ...detectTechnologies(evidencePayload),
        ...detectFingerprints(evidencePayload),
    ];

    const mergedMap = new Map();
    for (const tech of rawDetected) {
        const key = `${tech.name.toLowerCase()}:${normalizeStackCategory(tech.category).toLowerCase()}`;
        const rawVer = tech.version || extractEvidenceVersion(tech.name, tech.evidence);
        const verDetails = tech.versionDetails || (rawVer ? parseVersionDetails(rawVer, tech.evidence) : null);
        const signalStrength = tech.signalStrength || "medium";
        const signalDetail = {
            type: tech.detectedBy,
            label: tech.signalLabel || tech.detectedBy,
            strength: signalStrength,
            evidence: tech.evidence,
        };

        if (!mergedMap.has(key)) {
            const baseConfidence = Number(tech.confidence || calculateConfidence({ detectedBy: tech.detectedBy, signalStrength }));
            mergedMap.set(key, {
                name: tech.name,
                category: tech.category,
                stackCategory: normalizeStackCategory(tech.category),
                version: verDetails ? verDetails.raw : null,
                versionDetails: verDetails,
                detectedBy: tech.detectedBy,
                evidence: tech.evidence,
                evidences: tech.evidence ? [tech.evidence] : [],
                signals: [tech.detectedBy],
                signalDetails: [signalDetail],
                strongestStrength: signalStrength,
                confidence: baseConfidence,
                status: classifyConfidenceStatus(baseConfidence),
                conflictingSignals: [],
            });
        } else {
            const existing = mergedMap.get(key);
            if (tech.evidence && !existing.evidences.includes(tech.evidence)) {
                existing.evidences.push(tech.evidence);
                existing.signalDetails.push(signalDetail);
            }
            if (tech.detectedBy && !existing.signals.includes(tech.detectedBy)) {
                existing.signals.push(tech.detectedBy);
            }
            if (!existing.version && verDetails) {
                existing.version = verDetails.raw;
                existing.versionDetails = verDetails;
            }
            const strengthRank = { weak: 1, medium: 2, strong: 3 };
            if ((strengthRank[signalStrength] || 2) > (strengthRank[existing.strongestStrength] || 2)) {
                existing.strongestStrength = signalStrength;
                existing.detectedBy = tech.detectedBy;
                existing.evidence = tech.evidence;
            }
            existing.confidence = Math.max(
                existing.confidence,
                calculateConfidence({
                    detectedBy: existing.detectedBy,
                    signalStrength: existing.strongestStrength,
                    signalCount: existing.signals.length,
                    evidenceCount: existing.signalDetails.length,
                })
            );
            existing.status = classifyConfidenceStatus(existing.confidence);
        }
    }

    // Filter out detections below MIN_REPORTABLE_CONFIDENCE (40)
    const filteredTechnologies = Array.from(mergedMap.values())
        .filter((t) => t.confidence >= MIN_REPORTABLE_CONFIDENCE)
        .map((t) => {
            t.status = classifyConfidenceStatus(t.confidence);
            t.explanation = buildTechExplanation(t);
            t.limitations = buildTechLimitations(t);
            return t;
        })
        .sort((a, b) => b.confidence - a.confidence);

    const { conflicts, conflictDetails } = detectConflicts(filteredTechnologies, normalizedHeaders);

    return {
        technologies: filteredTechnologies,
        conflicts,
        conflictDetails,
        evidenceStats: {
            scripts: scripts.length,
            stylesheets: stylesheets.length,
            metaTags: Object.keys(metaTags).length,
            cookies: cookies.length,
            htmlTruncated: typeof html === "string" && html.length > MAX_HTML_BYTES,
        },
    };
}

const detectTechnology = async (rawDomain, preloadedResponse = null) => {
    const start = Date.now();

    try {
        let finalUrl = String(rawDomain || "");
        let targetDomain = finalUrl;
        let html = "";
        let headers = {};

        if (preloadedResponse && typeof preloadedResponse === "object") {
            html = typeof preloadedResponse.html === "string" ? preloadedResponse.html : "";
            headers = preloadedResponse.headers || {};
            finalUrl = preloadedResponse.finalUrl || finalUrl;
            targetDomain = preloadedResponse.domain || targetDomain;
        } else {
            const validated = await validateTarget(rawDomain, { resolveDns: true });
            const fetched = await safeHttpGet(validated.url, { timeout: 10000 });
            finalUrl = fetched.finalUrl;
            targetDomain = validated.domain;
            html = typeof fetched.response.data === "string" ? fetched.response.data : "";
            headers = fetched.response.headers || {};
        }

        const {
            technologies,
            conflicts,
            conflictDetails,
            evidenceStats,
        } = analyzeTechnologyEvidence({ html, headers, finalUrl });

        const confirmedCount = technologies.filter((t) => t.status === "Confirmed").length;
        const probableCount = technologies.filter((t) => t.status === "Probable").length;
        const possibleCount = technologies.filter((t) => t.status === "Possible").length;
        const categoriesRepresented = Array.from(new Set(technologies.map((t) => t.stackCategory)));

        const stackGraph = buildTechnologyStackGraph(finalUrl, technologies);

        const findings = technologies
            .filter((t) => t.version)
            .map((t) =>
                createFinding({
                    category: "Technology Fingerprinting",
                    title: `${t.name} ${t.version} Detected`,
                    description: `Explicit version ${t.version} for ${t.name} (${t.category}) was observed in response evidence.`,
                    severity: "Info",
                    affectedAsset: finalUrl,
                    evidence: t.versionDetails?.evidence || t.evidence,
                    detectedMethod: t.detectedBy,
                    sourceModule: "Technology Detection",
                    confidence: t.status,
                    recommendation: "Verify whether exposing exact software versions in public headers or meta tags is necessary.",
                })
            );

        const duration = Date.now() - start;
        const envelope = createModuleResult({
            module: "Technology Detection",
            success: true,
            target: targetDomain,
            duration,
            data: {
                url: finalUrl,
                technologies,
                confirmedCount,
                probableCount,
                possibleCount,
                categoriesRepresented,
                conflicts,
                conflictDetails,
                stackGraph,
            },
            findings,
            errors: [],
        });

        return {
            ...envelope,
            url: finalUrl,
            technologies,
            evidence: evidenceStats,
            totalDetected: technologies.length,
            confirmedCount,
            probableCount,
            possibleCount,
            categoriesRepresented,
            conflicts,
            conflictDetails,
            stackGraph,
        };
    } catch (error) {
        return {
            ...createModuleResult({
                module: "Technology Detection",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                data: { technologies: [] },
                errors: [error.message],
            }),
            url: String(rawDomain || ""),
            technologies: [],
            totalDetected: 0,
            confirmedCount: 0,
            probableCount: 0,
            possibleCount: 0,
            categoriesRepresented: [],
            conflicts: [],
            conflictDetails: [],
            error: error.message,
        };
    }
};

module.exports = {
    detectTechnology,
    analyzeTechnologyEvidence,
    classifyConfidenceStatus,
    buildTechnologyStackGraph,
    normalizeStackCategory,
};
