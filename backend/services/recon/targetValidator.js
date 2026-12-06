const dns = require("dns").promises;
const net = require("net");
const axios = require("axios");

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const MAX_REDIRECTS = 5;

/**
 * Check if an IPv4 address is private, loopback, link-local, or reserved.
 */
function isPrivateIPv4(ip) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
        return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a >= 224) return true; // Multicast & reserved
    return false;
}

/**
 * Check if an IPv4 or IPv6 address is private/internal/unsafe.
 */
function isUnsafeIp(ip) {
    if (!ip || typeof ip !== "string") return true;
    const cleaned = ip.trim().toLowerCase().split("%")[0];

    if (net.isIPv4(cleaned)) {
        return isPrivateIPv4(cleaned);
    }

    if (net.isIPv6(cleaned)) {
        if (cleaned === "::" || cleaned === "::1") return true;
        if (cleaned.startsWith("::ffff:")) {
            const mapped = cleaned.slice(7);
            if (net.isIPv4(mapped)) return isPrivateIPv4(mapped);
        }
        // Unique local (fc00::/7) and link-local (fe80::/10) and multicast (ff00::/8)
        if (cleaned.startsWith("fc") || cleaned.startsWith("fd")) return true;
        if (cleaned.startsWith("fe8") || cleaned.startsWith("fe9") || cleaned.startsWith("fea") || cleaned.startsWith("feb")) return true;
        if (cleaned.startsWith("ff")) return true;
        return false;
    }

    return true;
}

/**
 * Validate and normalize a user-supplied domain or URL.
 * Rejects unsupported protocols, credentials, localhost, private/reserved IPs, and DNS-rebinding targets.
 */
async function validateTarget(rawInput, options = {}) {
    const { resolveDns = true } = options;

    if (!rawInput || typeof rawInput !== "string") {
        throw new Error("Target domain or URL is required.");
    }

    const trimmed = rawInput.trim();
    if (!trimmed || trimmed.length > 253) {
        throw new Error("Invalid target length.");
    }

    if (/[\s\0]/.test(trimmed)) {
        throw new Error("Target must not contain whitespace or control characters.");
    }

    let urlStr = trimmed;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(urlStr)) {
        urlStr = `https://${urlStr}`;
    }

    let parsed;
    try {
        parsed = new URL(urlStr);
    } catch {
        throw new Error("Invalid domain or URL format.");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`Unsupported protocol '${parsed.protocol}'. Only HTTP and HTTPS are allowed.`);
    }

    if (parsed.username || parsed.password) {
        throw new Error("Credentials in target URL are not permitted.");
    }

    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (!hostname) {
        throw new Error("Target hostname is missing.");
    }

    if (
        hostname === "localhost" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local") ||
        hostname.endsWith(".internal")
    ) {
        throw new Error("Local and internal hostnames are blocked for security.");
    }

    if (net.isIP(hostname)) {
        if (isUnsafeIp(hostname)) {
            throw new Error(`Access to private or reserved IP address (${hostname}) is blocked.`);
        }
    } else {
        // Validate standard domain syntax
        if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(hostname)) {
            throw new Error(`Invalid domain name: ${hostname}`);
        }
    }

    let resolvedAddresses = [];
    if (resolveDns && !net.isIP(hostname)) {
        try {
            const records = await dns.lookup(hostname, { all: true });
            resolvedAddresses = records.map((r) => r.address);
            for (const addr of resolvedAddresses) {
                if (isUnsafeIp(addr)) {
                    throw new Error(`Target resolves to private or internal IP (${addr}), which is blocked.`);
                }
            }
        } catch (err) {
            if (err.message.includes("blocked")) {
                throw err;
            }
            // Allow DNS lookup miss to be handled gracefully by individual modules (e.g. nonexistent domain)
        }
    } else if (net.isIP(hostname)) {
        resolvedAddresses = [hostname];
    }

    return {
        domain: hostname,
        url: parsed.toString(),
        origin: parsed.origin,
        resolvedAddresses,
    };
}

/**
 * Perform an SSRF-safe HTTP GET request that validates the initial target
 * and every redirect destination before following it.
 */
async function safeHttpGet(rawUrl, options = {}) {
    const {
        timeout = 10000,
        headers = {},
        maxRedirects = MAX_REDIRECTS,
        maxContentLength = MAX_RESPONSE_BYTES,
    } = options;

    let currentUrl = rawUrl;
    const redirectChain = [];

    for (let hop = 0; hop <= maxRedirects; hop++) {
        const validated = await validateTarget(currentUrl, { resolveDns: true });

        const response = await axios.get(validated.url, {
            timeout,
            maxRedirects: 0,
            maxContentLength,
            maxBodyLength: maxContentLength,
            validateStatus: () => true,
            headers: {
                "User-Agent": "ForenX-OSINT-Recon/2.0",
                ...headers,
            },
        });

        const isRedirect =
            response.status >= 300 &&
            response.status < 400 &&
            typeof response.headers?.location === "string";

        if (!isRedirect) {
            return {
                response,
                finalUrl: validated.url,
                redirectChain,
                validated,
            };
        }

        if (hop === maxRedirects) {
            throw new Error(`Exceeded maximum redirect limit (${maxRedirects}).`);
        }

        const nextUrl = new URL(response.headers.location, validated.url).toString();
        redirectChain.push({ from: validated.url, to: nextUrl, status: response.status });
        currentUrl = nextUrl;
    }
}

module.exports = {
    isUnsafeIp,
    validateTarget,
    safeHttpGet,
    MAX_RESPONSE_BYTES,
};
