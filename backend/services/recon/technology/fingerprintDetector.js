const { loadFingerprints } = require("./fingerprintLoader");
const { calculateConfidence, classifyConfidenceStatus } = require("./confidenceEngine");

function parseVersionDetails(rawVersion, versionEvidence = null) {
    if (!rawVersion || typeof rawVersion !== "string") return null;
    const cleaned = rawVersion.trim().replace(/^v/i, "");
    if (!/^\d+(?:\.\d+){0,3}$/.test(cleaned)) return null;
    const parts = cleaned.split(".").map((p) => Number(p));
    return {
        raw: cleaned,
        major: Number.isFinite(parts[0]) ? parts[0] : null,
        minor: Number.isFinite(parts[1]) ? parts[1] : null,
        patch: Number.isFinite(parts[2]) ? parts[2] : null,
        evidence: versionEvidence || cleaned,
    };
}

/**
 * Extract an explicit version string from evidence only when clearly present.
 */
function extractEvidenceVersion(techName, evidenceStr, versionRegexStr = null) {
    if (!evidenceStr || typeof evidenceStr !== "string") return null;

    if (versionRegexStr) {
        try {
            const vr = new RegExp(versionRegexStr, "i");
            const m = evidenceStr.match(vr);
            if (m && m[1]) {
                return m[1];
            }
        } catch {
            // Ignore malformed versionRegex
        }
    }

    const escaped = String(techName || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!escaped) return null;
    const directMatch = evidenceStr.match(
        new RegExp(`${escaped}[\\/\\s:@\\-]*v?(\\d+(?:\\.\\d+){1,3})`, "i")
    );
    if (directMatch && directMatch[1]) {
        return directMatch[1];
    }
    return null;
}

function matchPatternOrRegex(targetStr, fp) {
    if (typeof targetStr !== "string" || !targetStr) return null;
    if (fp.regex) {
        try {
            const re = new RegExp(fp.regex, "i");
            const m = targetStr.match(re);
            if (m) return m[0];
        } catch {
            return null;
        }
    }
    if (typeof fp.pattern === "string") {
        if (fp.pattern === "") {
            // Presence-only header check (e.g. cf-ray, x-vercel-id)
            return targetStr;
        }
        if (targetStr.toLowerCase().includes(fp.pattern.toLowerCase())) {
            return fp.pattern;
        }
    }
    return null;
}

const detectFingerprints = (evidence) => {
    const fingerprints = loadFingerprints();
    const detected = [];

    const {
        html = "",
        headers = {},
        scripts = [],
        stylesheets = [],
        metaTags = {},
        cookies = [],
        url = "",
    } = evidence || {};

    const safeCookies = Array.isArray(cookies) ? cookies.map(String) : [];
    const htmlStr = typeof html === "string" ? html : "";

    for (const fp of fingerprints) {
        let matched = false;
        let detectedBy = "";
        let foundEvidence = "";

        switch (fp.type) {
            case "header": {
                const headerName = (fp.header || "server").toLowerCase();
                const rawVal = headers[headerName];
                const value = Array.isArray(rawVal) ? rawVal.join("; ") : rawVal;
                if (typeof value === "string" && value.trim()) {
                    const hit = matchPatternOrRegex(value, fp);
                    if (hit !== null) {
                        matched = true;
                        detectedBy = "Header";
                        foundEvidence = `${headerName}: ${value}`;
                    }
                }
                break;
            }

            case "script": {
                const script = scripts.find((s) => s && matchPatternOrRegex(s, fp) !== null);
                if (script) {
                    matched = true;
                    detectedBy = "Script";
                    foundEvidence = script;
                }
                break;
            }

            case "stylesheet": {
                const stylesheet = stylesheets.find((style) => style && matchPatternOrRegex(style, fp) !== null);
                if (stylesheet) {
                    matched = true;
                    detectedBy = "Stylesheet";
                    foundEvidence = stylesheet;
                }
                break;
            }

            case "html":
            case "comment":
            case "dom":
            case "jsGlobal": {
                const hit = matchPatternOrRegex(htmlStr, fp);
                if (hit !== null) {
                    matched = true;
                    detectedBy =
                        fp.type === "comment"
                            ? "HTML Comment"
                            : fp.type === "dom"
                                ? "DOM"
                                : fp.type === "jsGlobal"
                                    ? "JS Global"
                                    : "HTML";
                    foundEvidence = hit;
                }
                break;
            }

            case "cookie": {
                const cookie = safeCookies.find((c) => matchPatternOrRegex(c, fp) !== null);
                if (cookie) {
                    matched = true;
                    detectedBy = "Cookie";
                    const cookiePair = cookie.split(";")[0];
                    const eqIdx = cookiePair.indexOf("=");
                    const cookieName = eqIdx >= 0 ? cookiePair.slice(0, eqIdx).trim() : cookiePair.trim();
                    foundEvidence = `${cookieName}=<redacted>`;
                }
                break;
            }

            case "meta": {
                const targetMeta = fp.metaName ? String(fp.metaName).toLowerCase() : null;
                for (const key in metaTags) {
                    if (targetMeta && key.toLowerCase() !== targetMeta) continue;
                    const val = metaTags[key];
                    if (typeof val === "string" && matchPatternOrRegex(val, fp) !== null) {
                        matched = true;
                        detectedBy = "Meta Tag";
                        foundEvidence = `${key}: ${val}`;
                        break;
                    }
                }
                break;
            }

            case "url": {
                const hit = matchPatternOrRegex(String(url || ""), fp);
                if (hit !== null) {
                    matched = true;
                    detectedBy = "URL";
                    foundEvidence = String(url);
                }
                break;
            }
        }

        if (matched) {
            const signalStrength = fp.signalStrength || "medium";
            const ambiguous = Boolean(fp.ambiguous);
            const confidence = calculateConfidence({ detectedBy, signalStrength, ambiguous });
            const rawVersion = extractEvidenceVersion(fp.name, foundEvidence, fp.versionRegex || null);
            const versionDetails = rawVersion ? parseVersionDetails(rawVersion, foundEvidence) : null;

            detected.push({
                name: fp.name,
                category: fp.category,
                version: versionDetails ? versionDetails.raw : null,
                versionDetails,
                detectedBy,
                signalLabel: fp.signalLabel || detectedBy,
                signalStrength,
                ambiguous,
                evidence: foundEvidence,
                confidence,
                status: classifyConfidenceStatus(confidence),
            });
        }
    }

    return detected;
};

module.exports = {
    detectFingerprints,
    extractEvidenceVersion,
    parseVersionDetails,
};
