const net = require("net");
const crypto = require("crypto");

const MULTI_PART_TLDS = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk",
    "com.au", "net.au", "org.au",
    "co.in", "org.in", "ac.in", "gov.in",
    "co.jp", "ne.jp", "or.jp",
    "com.br", "com.mx", "co.za",
]);

function stableId(prefix, value) {
    const hash = crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
    return `${prefix}_${hash}`;
}

function redactSensitiveText(text) {
    if (typeof text !== "string") return "";
    return text
        .replace(/([A-Za-z0-9_.-]*(?:session|token|csrf|auth|jwt|key|secret)[A-Za-z0-9_.-]*)=([^;\s]+)/gi, "$1=<redacted>")
        .trim();
}

function normalizeDomain(raw) {
    if (!raw || typeof raw !== "string") return null;
    let cleaned = raw.trim().toLowerCase();
    cleaned = cleaned.replace(/^\*\./, "").replace(/\.$/, "");
    if (!cleaned || cleaned.length > 253 || /[\s\0/]/.test(cleaned)) return null;
    if (net.isIP(cleaned)) return null;
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(cleaned)) {
        return null;
    }
    return cleaned;
}

function extractRootDomain(domain) {
    const norm = normalizeDomain(domain);
    if (!norm) return null;
    const parts = norm.split(".");
    if (parts.length <= 2) return norm;
    const lastTwo = parts.slice(-2).join(".");
    if ((MULTI_PART_TLDS.has(lastTwo) || /^(?:com|co|org|net|gov|edu|ac|mil)\.[a-z]{2}$/.test(lastTwo)) && parts.length >= 3) {
        return parts.slice(-3).join(".");
    }
    return lastTwo;
}

function normalizeWebServerName(raw) {
    if (!raw || typeof raw !== "string") return null;
    const cleaned = raw.trim();
    if (!cleaned) return null;
    const lower = cleaned.toLowerCase();
    if (lower === "gws" || lower.includes("google web server")) return "Google Web Server";
    if (/\bnginx\b/.test(lower)) return "Nginx";
    if (/\bapache\b/.test(lower)) return "Apache";
    if (/microsoft-iis/.test(lower)) return "Microsoft IIS";
    if (/\blitespeed\b/.test(lower)) return "LiteSpeed";
    if (/\bopenresty\b/.test(lower)) return "OpenResty";
    if (/\bcaddy\b/.test(lower)) return "Caddy";
    if (/\bhaproxy\b/.test(lower)) return "HAProxy";
    if (/\btraefik\b/.test(lower)) return "Traefik";
    return cleaned.slice(0, 100);
}

function normalizeIp(raw) {
    if (!raw || typeof raw !== "string") return null;
    const cleaned = raw.trim().toLowerCase().split("%")[0];
    if (net.isIPv4(cleaned)) {
        return { ip: cleaned, version: 4 };
    }
    if (net.isIPv6(cleaned)) {
        return { ip: cleaned, version: 6 };
    }
    return null;
}

function normalizeUrl(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed || /[\s\0]/.test(trimmed)) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        parsed.username = "";
        parsed.password = "";
        parsed.hostname = parsed.hostname.toLowerCase();
        if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
            return `${parsed.protocol}//${parsed.host}`;
        }
        return parsed.toString();
    } catch {
        return null;
    }
}

function normalizeEmail(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim().toLowerCase();
    const m = trimmed.match(/^([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i);
    if (!m) return null;
    return `${m[1]}@${m[2]}`;
}

function normalizeTextValue(raw, maxLen = 240) {
    if (raw === null || raw === undefined) return null;
    const cleaned = redactSensitiveText(String(raw)).replace(/\s+/g, " ").trim();
    if (!cleaned) return null;
    return cleaned.slice(0, maxLen);
}

module.exports = {
    stableId,
    redactSensitiveText,
    normalizeDomain,
    extractRootDomain,
    normalizeIp,
    normalizeUrl,
    normalizeEmail,
    normalizeTextValue,
    normalizeWebServerName,
};
