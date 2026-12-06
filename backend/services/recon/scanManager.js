const { getDomainInfo, getWebsiteInfo } = require("../reconService");
const { getSecurityHeaders } = require("./headerService");
const { getSSLInfo } = require("./sslService");
const { getRobotsInfo } = require("./robotsService");
const { detectTechnology } = require("./technology/technologyService");
const { getMetadata } = require("./metadata/metadataService");
const { getWhois } = require("./whois/whoisService");
const { validateTarget } = require("./targetValidator");
const { recordAndCompareScan } = require("./scanHistoryService");
const { correlateReconFindings } = require("./correlationEngine");
const { classifyErrorType } = require("./reconResultSchema");

const MODULE_TIMEOUT_MS = 15000;
const CONCURRENCY_LIMIT = 4;

/**
 * Determine accurate, unambiguous execution status from actual module output.
 */
function resolveModuleExecutionStatus(key, data, timedOutError = null) {
    if (timedOutError) {
        return { status: key === "website" || key === "robots" ? "Unreachable" : key === "ssl" || key === "whois" ? "Unavailable" : "Failed", outcome: "failed" };
    }
    if (!data) {
        return { status: "Not checked", outcome: "failed" };
    }

    switch (key) {
        case "domain": {
            const hasAddress = (data.ipv4?.length || 0) > 0 || (data.ipv6?.length || 0) > 0;
            const hasAny = hasAddress || (data.nameServers?.length || 0) > 0 || (data.mxRecords?.length || 0) > 0;
            const hasLookupErrors = data.errors && data.errors.length > 0;
            if (!hasAny) return { status: "Failed", outcome: "failed" };
            if (!hasAddress || hasLookupErrors) return { status: "Partial", outcome: "partial" };
            return { status: "Resolved", outcome: "success" };
        }
        case "website": {
            if (data.success === false || data.error) {
                const errType = classifyErrorType(data.error || data.errors?.[0]);
                const isUnreachable = errType === "DNS_ERROR" || errType === "CONNECTION_ERROR" || errType === "TIMEOUT";
                return { status: isUnreachable ? "Unreachable" : "Error", outcome: "failed" };
            }
            if (typeof data.statusCode === "number" && data.statusCode > 0) {
                return { status: "Online", outcome: "success" };
            }
            return { status: "Error", outcome: "failed" };
        }
        case "ssl": {
            if (data.success === false || data.error) {
                return { status: "Unavailable", outcome: "failed" };
            }
            if (data.expired) return { status: "Expired", outcome: "failed" };
            if (!data.valid) return { status: "Invalid", outcome: "failed" };
            if (typeof data.daysRemaining === "number" && data.daysRemaining <= 30) {
                return { status: "Expiring Soon", outcome: "success" };
            }
            return { status: "Valid", outcome: "success" };
        }
        case "technology": {
            if (data.success === false || data.error) {
                return { status: "Failed", outcome: "failed" };
            }
            const count = Array.isArray(data.technologies) ? data.technologies.length : 0;
            return count > 0
                ? { status: "Detected", outcome: "success" }
                : { status: "None Detected", outcome: "success" };
        }
        case "headers": {
            if (data.success === false || data.error) {
                return { status: "Failed", outcome: "failed" };
            }
            return { status: "Analyzed", outcome: "success" };
        }
        case "robots": {
            if (data.statusCategory === "Found" || data.exists === true) {
                return { status: "Found", outcome: "success" };
            }
            if (data.statusCategory === "Missing") {
                return { status: "Not Found", outcome: "success" };
            }
            if (data.statusCategory === "Inaccessible" || data.statusCategory === "Invalid") {
                return { status: "Error", outcome: "failed" };
            }
            const errType = classifyErrorType(data.error || data.errors?.[0]);
            const isUnreachable = errType === "DNS_ERROR" || errType === "CONNECTION_ERROR" || errType === "TIMEOUT" || data.statusCategory === "Error";
            return { status: isUnreachable ? "Unreachable" : "Error", outcome: "failed" };
        }
        case "metadata": {
            if (data.success === false || data.error) {
                return { status: "Failed", outcome: "failed" };
            }
            const malformed = data.metadata?.malformedJsonLdCount || 0;
            return malformed > 0
                ? { status: "Partial", outcome: "partial" }
                : { status: "Analyzed", outcome: "success" };
        }
        case "whois": {
            if (data.success === false || data.error) {
                return { status: "Unavailable", outcome: "failed" };
            }
            const w = data.whois || data.parsed || {};
            const regText = String(w.registrant || w.registrantOrganization || "").toLowerCase();
            const isPrivacy =
                /redacted|privacy|whoisguard|domains by proxy|withheld|data protected|gdpr/i.test(regText);
            const hasCore = Boolean(w.registrar || w.created || w.creationDate || (w.nameServers && w.nameServers.length));
            if (!hasCore) return { status: "Unavailable", outcome: "failed" };
            if (isPrivacy) return { status: "Privacy Protected", outcome: "partial" };
            if (!w.registrar || !(w.created || w.creationDate) || !(w.expires || w.expirationDate)) {
                return { status: "Partially Available", outcome: "partial" };
            }
            return { status: "Available", outcome: "success" };
        }
        default:
            return data.success === false ? { status: "Failed", outcome: "failed" } : { status: "Analyzed", outcome: "success" };
    }
}

async function runModuleWithTimeout(key, name, fn, timeoutMs = MODULE_TIMEOUT_MS) {
    const start = Date.now();
    let timer = null;
    try {
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(new Error(`${name} timed out after ${Math.round(timeoutMs / 1000)}s.`));
            }, timeoutMs);
        });

        const data = await Promise.race([fn(), timeoutPromise]);
        const duration = Date.now() - start;
        const resolved = resolveModuleExecutionStatus(key, data);
        const failed = resolved.outcome === "failed";

        if (data && typeof data === "object" && !Array.isArray(data)) {
            if (!data.module) data.module = name;
            if (typeof data.duration !== "number") data.duration = duration;
            if (!Array.isArray(data.findings)) data.findings = [];
            if (!Array.isArray(data.errors)) data.errors = data.error ? [data.error] : [];
            data.status = resolved.status;
            data.outcome = resolved.outcome;
            if (data.error && !data.errorType) {
                data.errorType = classifyErrorType(data.error);
            }
        }

        return {
            key,
            name,
            success: !failed,
            status: resolved.status,
            outcome: resolved.outcome,
            duration,
            error: failed ? data?.error || (Array.isArray(data?.errors) ? data.errors[0] : null) : null,
            errorType: failed ? data?.errorType || classifyErrorType(data?.error || data?.errors?.[0]) : null,
            data,
        };
    } catch (err) {
        const errMsg = err.message || `${name} failed.`;
        const errType = classifyErrorType(err);
        const resolved = resolveModuleExecutionStatus(key, null, errMsg);
        return {
            key,
            name,
            success: false,
            status: resolved.status,
            outcome: "failed",
            duration: Date.now() - start,
            error: errMsg,
            errorType: errType,
            data: {
                module: name,
                success: false,
                status: resolved.status,
                outcome: "failed",
                error: errMsg,
                errorType: errType,
                errors: [errMsg],
            },
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function runWithConcurrency(tasks, limit = CONCURRENCY_LIMIT) {
    const results = new Array(tasks.length);
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < tasks.length) {
            const idx = nextIndex++;
            results[idx] = await tasks[idx]();
        }
    }

    const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
    await Promise.all(workers);
    return results;
}

const fullScan = async (rawDomain, userId = null, options = {}) => {
    const scanStart = Date.now();
    const validated = await validateTarget(rawDomain, { resolveDns: true });
    const domain = validated.domain;
    const overrides = options?.moduleOverrides || {};
    const moduleTimeoutMs = Number(options?.timeoutMs || MODULE_TIMEOUT_MS);

    const moduleDefs = [
        { key: "domain", name: "Domain & DNS", fn: overrides.domain || (() => getDomainInfo(domain)) },
        { key: "website", name: "Website Inspector", fn: overrides.website || (() => getWebsiteInfo(domain)) },
        { key: "headers", name: "Security Headers", fn: overrides.headers || (() => getSecurityHeaders(domain)) },
        { key: "ssl", name: "SSL Certificate", fn: overrides.ssl || (() => getSSLInfo(domain)) },
        { key: "robots", name: "robots.txt", fn: overrides.robots || (() => getRobotsInfo(domain)) },
        { key: "technology", name: "Technology Detection", fn: overrides.technology || (() => detectTechnology(domain)) },
        { key: "metadata", name: "Metadata Analysis", fn: overrides.metadata || (() => getMetadata(domain)) },
        { key: "whois", name: "WHOIS", fn: overrides.whois || (() => getWhois(domain)) },
    ];

    const executed = await runWithConcurrency(
        moduleDefs.map((m) => () => runModuleWithTimeout(m.key, m.name, m.fn, moduleTimeoutMs)),
        CONCURRENCY_LIMIT
    );

    const moduleMap = {};
    const moduleStatus = [];
    const aggregatedFindings = [];

    executed.forEach((res, idx) => {
        const def = moduleDefs[idx];
        moduleMap[def.key] = res.data;
        moduleStatus.push({
            key: def.key,
            name: def.name,
            success: res.success,
            status: res.status,
            outcome: res.outcome,
            duration: res.duration,
            error: res.error,
            errorType: res.errorType,
        });

        if (Array.isArray(res.data?.findings) && def.key !== "headers") {
            aggregatedFindings.push(...res.data.findings);
        }
        if (def.key === "headers" && Array.isArray(res.data?.findings)) {
            for (const f of res.data.findings) {
                if (f.status === "Missing" || f.status === "Weak") {
                    aggregatedFindings.push({
                        id: `header-${f.header.toLowerCase()}`,
                        category: "Security Headers",
                        title: `${f.status} ${f.header}`,
                        description: f.description,
                        severity: f.severity,
                        affectedAsset: domain,
                        evidence: f.value,
                        sourceModule: "Security Header Analysis",
                        observedAt: new Date().toISOString(),
                        recommendation: f.recommendation,
                    });
                }
            }
        }
    });

    const severityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    for (const f of aggregatedFindings) {
        const sev = String(f.severity || "Info").toLowerCase();
        if (sev === "critical") severityCounts.critical++;
        else if (sev === "high") severityCounts.high++;
        else if (sev === "medium") severityCounts.medium++;
        else if (sev === "low") severityCounts.low++;
        else severityCounts.info++;
    }

    const successfulModules = moduleStatus.filter((m) => m.outcome === "success").length;
    const partialModules = moduleStatus.filter((m) => m.outcome === "partial").length;
    const failedModules = moduleStatus.filter((m) => m.outcome === "failed").length;
    const overallStatus =
        failedModules === moduleStatus.length
            ? "Failed"
            : failedModules > 0 || partialModules > 0
              ? "Partial"
              : "Completed";

    const summary = {
        overallStatus,
        totalModules: moduleStatus.length,
        successfulModules,
        partialModules,
        failedModules,
        totalFindings: aggregatedFindings.length,
        severityCounts,
    };

    const scanResult = {
        domain: moduleMap.domain,
        website: moduleMap.website,
        headers: moduleMap.headers,
        ssl: moduleMap.ssl,
        robots: moduleMap.robots,
        technology: moduleMap.technology,
        metadata: moduleMap.metadata,
        whois: moduleMap.whois,
        findings: aggregatedFindings,
        scanMeta: {
            target: domain,
            scannedAt: new Date().toISOString(),
            totalDuration: Date.now() - scanStart,
            moduleStatus,
            summary,
        },
    };

    scanResult.correlations = correlateReconFindings(scanResult);

    const { comparison } = recordAndCompareScan(userId, domain, scanResult);
    if (comparison) {
        scanResult.comparison = comparison;
    }

    return scanResult;
};

module.exports = {
    fullScan,
    runModuleWithTimeout,
    runWithConcurrency,
    resolveModuleExecutionStatus,
};
