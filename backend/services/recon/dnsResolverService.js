const dns = require("dns");

const DEFAULT_TIMEOUT_MS = Number(process.env.RECON_DNS_TIMEOUT_MS || 4000);
const DEFAULT_PUBLIC_FALLBACK_SERVERS = ["1.1.1.1", "8.8.8.8"];

/**
 * Classify a Node.js DNS error into a standardized Recon DNS status code.
 */
function classifyDnsError(err) {
    const code = String(err?.code || err?.message || "").toUpperCase();
    if (code.includes("ENODATA") || code.includes("NODATA")) return "NO_RECORDS";
    if (code.includes("ENOTFOUND") || code.includes("NXDOMAIN")) return "NXDOMAIN";
    if (code.includes("ETIMEOUT") || code.includes("TIMEOUT")) return "TIMEOUT";
    if (code.includes("ECONNREFUSED") || code.includes("CONNREFUSED")) return "CONNECTION_REFUSED";
    return "RESOLVER_ERROR";
}

function isResolverFailureStatus(status) {
    return status === "TIMEOUT" || status === "CONNECTION_REFUSED" || status === "RESOLVER_ERROR";
}

function parseConfiguredServers() {
    const raw = process.env.RECON_DNS_SERVERS;
    if (!raw || !raw.trim()) return null;
    const list = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    return list.length > 0 ? list : null;
}

/**
 * Create an isolated DNS resolver without mutating global Node.js dns.setServers().
 */
function createReconResolver(servers = null, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const resolver = new dns.promises.Resolver({ timeout: timeoutMs, tries: 1 });
    if (Array.isArray(servers) && servers.length > 0) {
        resolver.setServers(servers);
    }
    return resolver;
}

async function runSingleQuery(fn) {
    try {
        const value = await fn();
        return { ok: true, status: "OK", value, error: null };
    } catch (err) {
        const status = classifyDnsError(err);
        return {
            ok: false,
            status,
            value: null,
            error: err?.message || status,
        };
    }
}

/**
 * Resolve all Recon DNS record types for a domain using an isolated resolver.
 * If the system default c-ares resolver (e.g. 127.0.0.1 on Windows) returns
 * CONNECTION_REFUSED or TIMEOUT and RECON_DNS_ALLOW_PUBLIC_FALLBACK !== 'false',
 * retries once against configured public resolvers and documents the fallback.
 */
async function resolveAllDomainRecords(domain, options = {}) {
    const {
        timeoutMs = DEFAULT_TIMEOUT_MS,
        allowPublicFallback = process.env.RECON_DNS_ALLOW_PUBLIC_FALLBACK !== "false",
        resolverFactory = createReconResolver,
        osLookup = dns.promises.lookup,
    } = options;

    const configuredServers = parseConfiguredServers();
    const initialServers = configuredServers || dns.getServers();
    let activeResolver = resolverFactory(configuredServers, timeoutMs);
    let usedPublicFallback = false;
    let serversUsed = initialServers;

    const querySet = (resv) =>
        Promise.all([
            runSingleQuery(() => resv.resolve4(domain)),
            runSingleQuery(() => resv.resolve6(domain)),
            runSingleQuery(() => resv.resolveMx(domain)),
            runSingleQuery(() => resv.resolveNs(domain)),
            runSingleQuery(() => resv.resolveTxt(domain)),
            runSingleQuery(() => resv.resolveCname(domain)),
            runSingleQuery(() => resv.resolveSoa(domain)),
            runSingleQuery(() => resv.resolveCaa(domain)),
            runSingleQuery(() => resv.resolveTxt(`_dmarc.${domain}`)),
        ]);

    let results = await querySet(activeResolver);

    // If no explicit RECON_DNS_SERVERS were set and every query hit CONNECTION_REFUSED / TIMEOUT
    // (common on Windows when c-ares defaults to 127.0.0.1), optionally retry via public resolvers
    const allTransportFailed = results.every((r) => isResolverFailureStatus(r.status));
    if (!configuredServers && allowPublicFallback && allTransportFailed) {
        const fallbackResolver = resolverFactory(DEFAULT_PUBLIC_FALLBACK_SERVERS, timeoutMs);
        const retryResults = await querySet(fallbackResolver);
        const anyRecovered = retryResults.some((r) => !isResolverFailureStatus(r.status));
        if (anyRecovered) {
            results = retryResults;
            usedPublicFallback = true;
            serversUsed = DEFAULT_PUBLIC_FALLBACK_SERVERS;
        }
    }

    const [aRes, aaaaRes, mxRes, nsRes, txtRes, cnameRes, soaRes, caaRes, dmarcRes] = results;

    // Fallback to OS resolver (dns.lookup) for A/AAAA only if c-ares A and AAAA both failed with resolver errors
    if (isResolverFailureStatus(aRes.status) && isResolverFailureStatus(aaaaRes.status)) {
        try {
            const lookedUp = await osLookup(domain, { all: true });
            const v4 = lookedUp.filter((r) => r.family === 4).map((r) => r.address);
            const v6 = lookedUp.filter((r) => r.family === 6).map((r) => r.address);
            if (v4.length > 0) {
                aRes.ok = true;
                aRes.status = "OK";
                aRes.value = v4;
                aRes.error = null;
            }
            if (v6.length > 0) {
                aaaaRes.ok = true;
                aaaaRes.status = "OK";
                aaaaRes.value = v6;
                aaaaRes.error = null;
            }
        } catch (osErr) {
            const osStatus = classifyDnsError(osErr);
            if (osStatus === "NXDOMAIN") {
                aRes.status = "NXDOMAIN";
                aaaaRes.status = "NXDOMAIN";
            }
        }
    }

    return {
        records: {
            aRes,
            aaaaRes,
            mxRes,
            nsRes,
            txtRes,
            cnameRes,
            soaRes,
            caaRes,
            dmarcRes,
        },
        resolverMeta: {
            configuredServers: configuredServers || "system-default",
            serversUsed,
            usedPublicFallback,
            timeoutMs,
            privacyNote: usedPublicFallback
                ? "System c-ares DNS resolver was unavailable; Recon Engine used fallback public resolvers (1.1.1.1, 8.8.8.8). Set RECON_DNS_SERVERS or RECON_DNS_ALLOW_PUBLIC_FALLBACK=false to customize."
                : "Used configured/system DNS resolver.",
        },
    };
}

module.exports = {
    classifyDnsError,
    isResolverFailureStatus,
    createReconResolver,
    resolveAllDomainRecords,
    DEFAULT_PUBLIC_FALLBACK_SERVERS,
};
