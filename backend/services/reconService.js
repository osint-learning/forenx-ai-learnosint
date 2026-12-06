const cheerio = require("cheerio");
const { validateTarget, safeHttpGet } = require("./recon/targetValidator");
const { resolveAllDomainRecords } = require("./recon/dnsResolverService");
const { analyzeDnsRecords } = require("./recon/dnsAnalysisService");
const { createFinding, createModuleResult } = require("./recon/reconResultSchema");

/**
 * Parse Set-Cookie headers into attribute metadata ONLY — never expose cookie values/secrets.
 */
function inspectSetCookieHeaders(setCookieHeader) {
    if (!setCookieHeader) return [];
    const rawList = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    return rawList
        .map((raw) => {
            if (!raw || typeof raw !== "string") return null;
            const parts = raw.split(";").map((p) => p.trim()).filter(Boolean);
            if (parts.length === 0) return null;

            const namePart = parts[0];
            const eqIdx = namePart.indexOf("=");
            const name = eqIdx > 0 ? namePart.slice(0, eqIdx).trim() : namePart;
            if (!name) return null;

            const attrs = {
                secure: false,
                httpOnly: false,
                sameSite: null,
                domain: null,
                path: null,
                expires: null,
                maxAge: null,
            };

            for (const attr of parts.slice(1)) {
                const lower = attr.toLowerCase();
                if (lower === "secure") attrs.secure = true;
                else if (lower === "httponly") attrs.httpOnly = true;
                else if (lower.startsWith("samesite=")) attrs.sameSite = attr.split("=")[1]?.trim() || null;
                else if (lower.startsWith("domain=")) attrs.domain = attr.split("=")[1]?.trim() || null;
                else if (lower.startsWith("path=")) attrs.path = attr.split("=")[1]?.trim() || null;
                else if (lower.startsWith("expires=")) attrs.expires = attr.slice(8).trim() || null;
                else if (lower.startsWith("max-age=")) attrs.maxAge = attr.split("=")[1]?.trim() || null;
            }

            const missingAttributes = [];
            if (!attrs.secure) missingAttributes.push("Secure");
            if (!attrs.httpOnly) missingAttributes.push("HttpOnly");
            if (!attrs.sameSite) missingAttributes.push("SameSite");

            return {
                name, // Value intentionally omitted for security
                attributes: attrs,
                missingAttributes,
                impact:
                    missingAttributes.length > 0
                        ? `Missing ${missingAttributes.join(", ")} may increase exposure to interception, XSS access, or CSRF depending on cookie purpose.`
                        : "Core security flags (Secure, HttpOnly, SameSite) are present.",
                recommendation:
                    missingAttributes.length > 0
                        ? `Add ${missingAttributes.join(", ")} if this cookie carries session or sensitive state.`
                        : "No attribute changes needed.",
            };
        })
        .filter(Boolean);
}

const getDomainInfo = async (rawDomain, resolverOptions = {}) => {
    const start = Date.now();
    const validated = await validateTarget(rawDomain, { resolveDns: true });
    const domain = validated.domain;

    const { records: resolvedRecords, resolverMeta } = await resolveAllDomainRecords(domain, resolverOptions);
    const { aRes, aaaaRes, mxRes, nsRes, txtRes, cnameRes, soaRes, caaRes, dmarcRes } = resolvedRecords;

    const aRecords = aRes.value || [];
    const aaaaRecords = aaaaRes.value || [];

    const mxRecords = (mxRes.value || []).slice().sort((a, b) => a.priority - b.priority);
    const nameServers = nsRes.value || [];
    const txtRecords = txtRes.value || [];
    const txtFlat = txtRecords.map((chunks) => (Array.isArray(chunks) ? chunks.join("") : String(chunks)));
    const cnameRecords = cnameRes.value || [];
    const soaRecord = soaRes.value || null;
    const caaRecords = caaRes.value || [];
    const dmarcRecords = (dmarcRes.value || []).map((chunks) =>
        Array.isArray(chunks) ? chunks.join("") : String(chunks)
    );

    const lookupStatus = {
        A: aRes.status,
        AAAA: aaaaRes.status,
        MX: mxRes.status,
        NS: nsRes.status,
        TXT: txtRes.status,
        CNAME: cnameRes.status,
        SOA: soaRes.status,
        CAA: caaRes.status,
        DMARC: dmarcRes.status,
    };

    // Note: Node.js dns.promises does not expose DNSSEC AD-bit / DS/DNSKEY chain validation natively
    const dnssec = {
        present: false,
        validated: false,
        status: "not_validated",
        note: "Node.js standard DNS resolver does not perform cryptographic DNSSEC chain validation (presence of DS/DNSKEY records alone does not prove validation).",
    };

    const duration = Date.now() - start;
    const dnsAnalysis = analyzeDnsRecords(
        domain,
        {
            aRecords,
            aaaaRecords,
            mxRecords,
            nameServers,
            txtFlat,
            cnameRecords,
            soaRecord,
            caaRecords,
            dmarcRecords,
            dnssec,
        },
        lookupStatus,
        duration
    );

    const moduleEnvelope = createModuleResult({
        module: "Domain Information",
        success: aRecords.length > 0 || aaaaRecords.length > 0 || nameServers.length > 0 || mxRecords.length > 0,
        target: domain,
        duration,
        data: {
            domain,
            ipv4: aRecords,
            ipv6: aaaaRecords,
            mxRecords,
            nameServers,
            txtRecords: txtFlat,
            cnameRecords,
            soaRecord,
            caaRecords,
            emailSecurity: dnsAnalysis.data.emailSecurity,
            dnssec,
            relationshipGraph: dnsAnalysis.data.relationshipGraph,
            lookupStatus,
            resolverMeta,
            source: "Node.js dns.promises.Resolver",
        },
        findings: dnsAnalysis.findings,
        errors: dnsAnalysis.errors,
    });

    return {
        ...moduleEnvelope,
        domain,
        ipAddresses: [...aRecords, ...aaaaRecords],
        ipv4: aRecords,
        ipv6: aaaaRecords,
        mxRecords,
        nameServers,
        txtRecords,
        txtFlat,
        cnameRecords,
        soaRecord,
        caaRecords,
        spf: dnsAnalysis.data.emailSecurity.spf,
        dmarc: dnsAnalysis.data.emailSecurity.dmarc,
        dnssec,
        relationshipGraph: dnsAnalysis.data.relationshipGraph,
        lookupStatus,
        resolverMeta,
        source: "Node.js dns.promises.Resolver",
        dnsAnalysis,
    };
};

const getWebsiteInfo = async (rawDomain) => {
    const start = Date.now();
    try {
        const validated = await validateTarget(rawDomain, { resolveDns: true });
        const { response, finalUrl, redirectChain } = await safeHttpGet(validated.url, {
            timeout: 10000,
        });

        const responseTime = Date.now() - start;
        const headers = response.headers || {};
        const html = typeof response.data === "string" ? response.data : "";
        const responseSize =
            headers["content-length"] && !Number.isNaN(Number(headers["content-length"]))
                ? Number(headers["content-length"])
                : Buffer.byteLength(html || "", "utf8");
        const $ = cheerio.load(html);

        const httpVersion = response.request?.res?.httpVersion || null;
        const httpsEnforced = finalUrl.startsWith("https://");

        const usefulHeaders = {
            cacheControl: headers["cache-control"] || null,
            expires: headers["expires"] || null,
            etag: headers["etag"] || null,
            lastModified: headers["last-modified"] || null,
            vary: headers["vary"] || null,
            allow: headers["allow"] || null,
            contentEncoding: headers["content-encoding"] || null,
        };

        const cookies = inspectSetCookieHeaders(headers["set-cookie"]);
        const findings = [];
        for (const c of cookies) {
            if (c.missingAttributes.length > 0) {
                findings.push(
                    createFinding({
                        category: "Cookie Security",
                        title: `Cookie '${c.name}' Missing ${c.missingAttributes.join(", ")}`,
                        description: c.impact,
                        severity: c.missingAttributes.includes("Secure") || c.missingAttributes.includes("HttpOnly") ? "Low" : "Info",
                        affectedAsset: finalUrl,
                        evidence: `Set-Cookie: ${c.name}=<redacted>; missing [${c.missingAttributes.join(", ")}]`,
                        sourceModule: "Website Inspector",
                        confidence: "Confirmed",
                        detectedMethod: "Set-Cookie Header Inspection",
                        recommendation: c.recommendation,
                    })
                );
            }
        }

        const payload = {
            url: validated.url,
            finalUrl,
            redirectChain,
            httpsEnforced,
            statusCode: response.status,
            responseTime,
            responseSize,
            httpVersion,
            title: $("title").text().trim(),
            server: headers.server || "Unknown",
            poweredBy: headers["x-powered-by"] || "Unknown",
            contentType: headers["content-type"] || "Unknown",
            contentLength: headers["content-length"] || String(responseSize),
            contentEncoding: headers["content-encoding"] || "None",
            usefulHeaders,
            cookies,
        };

        return {
            ...createModuleResult({
                module: "Website Inspector",
                success: true,
                target: validated.domain,
                duration: responseTime,
                data: payload,
                findings,
                errors: [],
            }),
            ...payload,
        };
    } catch (error) {
        return {
            ...createModuleResult({
                module: "Website Inspector",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                errors: [error.message],
            }),
            url: String(rawDomain || ""),
            error: error.message,
        };
    }
};

module.exports = {
    getDomainInfo,
    getWebsiteInfo,
    inspectSetCookieHeaders,
};
