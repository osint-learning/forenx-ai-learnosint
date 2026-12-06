const { validateTarget, safeHttpGet } = require("./targetValidator");
const { createFinding, createModuleResult } = require("./reconResultSchema");

const INTERESTING_PATH_PATTERNS = [
    /\/admin/i,
    /\/login/i,
    /\/api/i,
    /\/backup/i,
    /\/config/i,
    /\/internal/i,
    /\/private/i,
    /\/staging/i,
    /\/dev/i,
    /\/debug/i,
    /\.git/i,
    /\.env/i,
    /\/wp-admin/i,
    /\/graphql/i,
];

const getRobotsInfo = async (rawDomain) => {
    const start = Date.now();
    let robotsUrl = "";

    try {
        const validated = await validateTarget(rawDomain, { resolveDns: true });
        robotsUrl = `${validated.origin}/robots.txt`;

        const { response, finalUrl } = await safeHttpGet(robotsUrl, { timeout: 10000 });
        const contentType = String(response.headers?.["content-type"] || "").toLowerCase();

        if (response.status === 404 || response.status === 410) {
            return {
                ...createModuleResult({
                    module: "robots.txt Analysis",
                    success: true,
                    target: validated.domain,
                    duration: Date.now() - start,
                    data: { exists: false, statusCategory: "Missing", status: response.status, url: finalUrl },
                    errors: [],
                }),
                exists: false,
                statusCategory: "Missing",
                status: response.status,
                url: finalUrl,
                message: "robots.txt not found (HTTP " + response.status + ").",
            };
        }

        if (response.status === 401 || response.status === 403) {
            return {
                ...createModuleResult({
                    module: "robots.txt Analysis",
                    success: false,
                    target: validated.domain,
                    duration: Date.now() - start,
                    data: { exists: false, statusCategory: "Inaccessible", status: response.status, url: finalUrl },
                    errors: [`robots.txt inaccessible (HTTP ${response.status})`],
                }),
                exists: false,
                statusCategory: "Inaccessible",
                status: response.status,
                url: finalUrl,
                message: `robots.txt inaccessible (HTTP ${response.status}).`,
            };
        }

        if (response.status !== 200) {
            return {
                ...createModuleResult({
                    module: "robots.txt Analysis",
                    success: false,
                    target: validated.domain,
                    duration: Date.now() - start,
                    data: { exists: false, statusCategory: "Error", status: response.status, url: finalUrl },
                    errors: [`Unexpected HTTP ${response.status}`],
                }),
                exists: false,
                statusCategory: "Error",
                status: response.status,
                url: finalUrl,
                message: `robots.txt returned HTTP ${response.status}.`,
            };
        }

        const bodyText = typeof response.data === "string" ? response.data : String(response.data || "");
        const looksLikeHtml = contentType.includes("text/html") || /^\s*<!doctype\s+html|<html[\s>]/i.test(bodyText);
        if (looksLikeHtml) {
            return {
                ...createModuleResult({
                    module: "robots.txt Analysis",
                    success: true,
                    target: validated.domain,
                    duration: Date.now() - start,
                    data: { exists: false, statusCategory: "Invalid", status: response.status, url: finalUrl },
                    errors: ["Response returned HTML instead of a valid robots.txt file."],
                }),
                exists: false,
                statusCategory: "Invalid",
                status: response.status,
                url: finalUrl,
                message: "Endpoint returned HTML instead of a valid robots.txt file.",
            };
        }

        const lines = bodyText.split(/\r?\n/);
        const disallow = [];
        const allow = [];
        const sitemaps = [];
        const userAgents = [];
        const wildcardRules = [];
        const endAnchorRules = [];
        const duplicates = [];
        const conflicts = [];
        const malformedDirectives = [];
        const sections = [];
        let currentSection = null;
        let crawlDelay = null;
        let host = null;

        const seenRules = new Set();

        for (let rawLine of lines) {
            const line = rawLine.replace(/#.*$/, "").trim();
            if (!line) continue;

            if (/^User-agent:/i.test(line)) {
                const ua = line.replace(/^User-agent:/i, "").trim();
                if (ua) {
                    userAgents.push(ua);
                    currentSection = { userAgent: ua, allow: [], disallow: [], crawlDelay: null };
                    sections.push(currentSection);
                } else {
                    malformedDirectives.push(line);
                }
            } else if (/^Disallow:/i.test(line)) {
                const value = line.replace(/^Disallow:/i, "").trim();
                if (value) {
                    const ruleKey = `${currentSection?.userAgent || "*"}:disallow:${value}`;
                    if (seenRules.has(ruleKey)) duplicates.push(`Disallow: ${value}`);
                    seenRules.add(ruleKey);

                    disallow.push(value);
                    if (currentSection) currentSection.disallow.push(value);
                    if (value.includes("*")) wildcardRules.push(`Disallow: ${value}`);
                    if (value.endsWith("$")) endAnchorRules.push(`Disallow: ${value}`);
                }
            } else if (/^Allow:/i.test(line)) {
                const value = line.replace(/^Allow:/i, "").trim();
                if (value) {
                    const ruleKey = `${currentSection?.userAgent || "*"}:allow:${value}`;
                    if (seenRules.has(ruleKey)) duplicates.push(`Allow: ${value}`);
                    seenRules.add(ruleKey);

                    allow.push(value);
                    if (currentSection) currentSection.allow.push(value);
                    if (value.includes("*")) wildcardRules.push(`Allow: ${value}`);
                    if (value.endsWith("$")) endAnchorRules.push(`Allow: ${value}`);
                }
            } else if (/^Sitemap:/i.test(line)) {
                const sm = line.replace(/^Sitemap:/i, "").trim();
                if (sm && !sitemaps.includes(sm)) sitemaps.push(sm);
            } else if (/^Crawl-delay:/i.test(line)) {
                crawlDelay = line.replace(/^Crawl-delay:/i, "").trim();
                if (currentSection) currentSection.crawlDelay = crawlDelay;
            } else if (/^Host:/i.test(line)) {
                host = line.replace(/^Host:/i, "").trim();
            } else {
                malformedDirectives.push(line);
            }
        }

        // Detect conflicting Allow vs Disallow on identical paths
        const allowSet = new Set(allow);
        for (const d of disallow) {
            if (allowSet.has(d)) conflicts.push(d);
        }

        // Sitemap consistency checks
        const sitemapIssues = [];
        for (const sm of sitemaps) {
            try {
                const smUrl = new URL(sm);
                if (smUrl.protocol !== "http:" && smUrl.protocol !== "https:") {
                    sitemapIssues.push(`Unsupported sitemap protocol: ${sm}`);
                } else if (!smUrl.hostname.endsWith(validated.domain)) {
                    sitemapIssues.push(`External sitemap host: ${smUrl.hostname}`);
                }
            } catch {
                sitemapIssues.push(`Invalid sitemap URL: ${sm}`);
            }
        }

        const interestingPaths = [...new Set(disallow.filter((p) => INTERESTING_PATH_PATTERNS.some((re) => re.test(p))))];

        // Safe, scoped accessibility check on up to 3 concrete interesting paths (no wildcards)
        const leadAccessibility = [];
        const concreteLeads = interestingPaths.filter((p) => p.startsWith("/") && !p.includes("*") && !p.includes("$")).slice(0, 3);
        for (const leadPath of concreteLeads) {
            try {
                const targetLeadUrl = `${validated.origin}${leadPath}`;
                const checkRes = await safeHttpGet(targetLeadUrl, { timeout: 3500, maxRedirects: 0 });
                const st = checkRes.response.status;
                const accessibility =
                    st === 200
                        ? "Publicly accessible"
                        : st === 401 || st === 403
                          ? "Inaccessible"
                          : st === 404 || st === 410
                            ? "Not found"
                            : `HTTP ${st}`;
                leadAccessibility.push({ path: leadPath, status: st, accessibility });
            } catch {
                leadAccessibility.push({ path: leadPath, status: null, accessibility: "Not checked" });
            }
        }
        const findings = [];
        if (interestingPaths.length > 0) {
            findings.push(
                createFinding({
                    category: "OSINT Discovery Lead",
                    title: "Interesting Disallowed Paths in robots.txt",
                    description: "Disallowed paths are crawler directives (not proof of vulnerability or public accessibility) and serve as OSINT leads for further authorized inspection.",
                    severity: "Info",
                    affectedAsset: finalUrl,
                    evidence: interestingPaths.slice(0, 10).join(", "),
                    sourceModule: "robots.txt Analysis",
                    recommendation: "Verify sensitive endpoints require proper authentication rather than relying on robots.txt exclusion.",
                })
            );
        }

        const payload = {
            exists: true,
            statusCategory: "Found",
            url: finalUrl,
            status: response.status,
            userAgents: [...new Set(userAgents)],
            sections,
            disallow,
            allow,
            sitemaps,
            crawlDelay,
            host,
            wildcardRules,
            endAnchorRules,
            duplicates,
            conflicts: [...new Set(conflicts)],
            malformedDirectives: malformedDirectives.slice(0, 10),
            sitemapIssues,
            interestingPaths,
            leadAccessibility,
            totalRules: disallow.length + allow.length,
            totalUserAgents: new Set(userAgents).size,
            explanation:
                "robots.txt guides search engine crawlers. Disallow rules indicate paths the site prefers crawlers not to index; they are OSINT investigation leads, not proof of exposure.",
        };

        return {
            ...createModuleResult({
                module: "robots.txt Analysis",
                success: true,
                target: validated.domain,
                duration: Date.now() - start,
                data: payload,
                findings,
                errors: [],
            }),
            ...payload,
        };
    } catch (error) {
        return {
            ...createModuleResult({
                module: "robots.txt Analysis",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                data: { exists: false, statusCategory: "Error", url: robotsUrl },
                errors: [error.message],
            }),
            exists: false,
            statusCategory: "Error",
            url: robotsUrl,
            error: error.message,
        };
    }
};

module.exports = {
    getRobotsInfo,
};
