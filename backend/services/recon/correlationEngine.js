/**
 * Cross-Module Intelligence Correlation Engine
 * Links concrete, evidence-backed observations across Recon modules
 * without fabricating speculative relationships.
 */

function correlateReconFindings(scanResult) {
    const correlations = [];
    const target = scanResult?.scanMeta?.target || scanResult?.domain?.domain || "";
    const ssl = scanResult?.ssl;
    const website = scanResult?.website;
    const techList = Array.isArray(scanResult?.technology?.technologies) ? scanResult.technology.technologies : [];
    const headersFindings = Array.isArray(scanResult?.headers?.findings) ? scanResult.headers.findings : [];
    const meta = scanResult?.metadata?.metadata || {};

    // 1. DNS hostname <-> SSL Certificate SAN correlation
    if (target && ssl?.success && Array.isArray(ssl.subjectAltNames) && ssl.subjectAltNames.length > 0) {
        const matchedSan = ssl.subjectAltNames.find((san) => {
            if (san === target) return true;
            if (san.startsWith("*.")) {
                const base = san.slice(2);
                return target === base || target.endsWith(`.${base}`);
            }
            return false;
        });
        correlations.push({
            id: "corr-dns-ssl-san",
            modules: ["Domain & DNS", "SSL Certificate"],
            title: matchedSan
                ? `Hostname '${target}' matches SSL SAN (${matchedSan})`
                : `Hostname '${target}' not matched in SSL SAN list`,
            confidence: "Confirmed",
            evidence: `Target=${target}; SANs=${ssl.subjectAltNames.slice(0, 5).join(", ")}`,
            relevance: matchedSan
                ? "Confirms the TLS certificate covers the investigated DNS hostname."
                : "Hostname mismatch causes browser TLS warnings and trust failures.",
            nextStep: matchedSan
                ? "Inspect certificate expiry and chain authorization."
                : "Verify whether the target routes to a shared CDN or misconfigured virtual host.",
        });
    }

    // 2. Website Server header <-> Technology Detection correlation
    if (website?.server && website.server !== "Unknown") {
        const serverLower = website.server.toLowerCase();
        const matchingTech = techList.find((t) => serverLower.includes(t.name.toLowerCase()));
        if (matchingTech) {
            correlations.push({
                id: "corr-http-tech-server",
                modules: ["Website Inspector", "Technology Detection"],
                title: `HTTP Server header corroborates ${matchingTech.name}`,
                confidence: "Confirmed",
                evidence: `Server: ${website.server} <-> ${matchingTech.name} (${matchingTech.confidence}%)`,
                relevance: "Independent HTTP header and technology fingerprint signals agree on the web server/proxy.",
                nextStep: "Check whether version disclosure in the Server header can be minimized.",
            });
        }
    }

    // 3. Multi-signal Technology corroboration
    const multiSignalTechs = techList.filter((t) => Array.isArray(t.signals) && t.signals.length >= 2);
    for (const t of multiSignalTechs.slice(0, 5)) {
        correlations.push({
            id: `corr-tech-multi-${t.name.toLowerCase().replace(/\s+/g, "-")}`,
            modules: ["Technology Detection"],
            title: `${t.name} confirmed by ${t.signals.length} independent signals`,
            confidence: "Confirmed",
            evidence: `Signals: ${t.signals.join(", ")} | Evidences: ${(t.evidences || [t.evidence]).slice(0, 2).join(" ; ")}`,
            relevance: "Multiple independent indicators reduce false-positive risk.",
            nextStep: "Review public documentation and security posture for this stack component.",
        });
    }

    // 4. HTTPS + HSTS + TLS correlation
    if (website?.httpsEnforced && ssl?.success) {
        const hsts = headersFindings.find((f) => f.header === "Strict-Transport-Security");
        if (hsts) {
            correlations.push({
                id: "corr-tls-hsts",
                modules: ["Website Inspector", "SSL Certificate", "Security Headers"],
                title:
                    hsts.status === "Present"
                        ? `HTTPS (${ssl.protocol || "TLS"}) reinforced by HSTS`
                        : `HTTPS active (${ssl.protocol || "TLS"}) with ${hsts.status} HSTS`,
                confidence: "Confirmed",
                evidence: `finalUrl=${website.finalUrl}; TLS=${ssl.protocol || "unknown"}; HSTS=${hsts.status}`,
                relevance: "HSTS prevents downgrade attacks on subsequent visits after initial HTTPS load.",
                nextStep:
                    hsts.status === "Present"
                        ? "Verify HSTS preload eligibility if required."
                        : "Configure Strict-Transport-Security with max-age>=31536000 and includeSubDomains.",
            });
        }
    }

    // 5. Metadata generator <-> Technology Detection correlation
    if (meta.generator) {
        const genLower = meta.generator.toLowerCase();
        const genTech = techList.find((t) => genLower.includes(t.name.toLowerCase()));
        if (genTech) {
            correlations.push({
                id: "corr-meta-tech-generator",
                modules: ["Metadata Analysis", "Technology Detection"],
                title: `HTML generator tag corroborates ${genTech.name}`,
                confidence: "Confirmed",
                evidence: `meta[name=generator]="${meta.generator}" <-> ${genTech.name}`,
                relevance: "Confirms CMS/framework identity from HTML metadata.",
                nextStep: "Verify whether exposing generator version metadata is intended.",
            });
        }
    }

    // 6. CDN / Infrastructure header <-> Technology Detection correlation
    const rawHeaders = website?.headers || scanResult?.headers?.headers || {};
    const cdnHeaderHints = [
        { header: "cf-ray", tech: "Cloudflare" },
        { header: "x-amz-cf-id", tech: "Amazon CloudFront" },
        { header: "x-vercel-id", tech: "Vercel" },
        { header: "x-nf-request-id", tech: "Netlify" },
        { header: "x-fastly-request-id", tech: "Fastly" },
    ];
    for (const hint of cdnHeaderHints) {
        const headerVal = rawHeaders[hint.header];
        const matchedTech = techList.find((t) => t.name === hint.tech);
        if (headerVal && matchedTech) {
            correlations.push({
                id: `corr-cdn-header-${hint.tech.toLowerCase().replace(/\s+/g, "-")}`,
                modules: ["Website Inspector", "Security Headers", "Technology Detection"],
                title: `CDN/Hosting header (${hint.header}) corroborates ${hint.tech}`,
                confidence: "Confirmed",
                evidence: `${hint.header}: ${headerVal} <-> ${hint.tech} (${matchedTech.confidence}%)`,
                relevance: "Edge infrastructure headers independently confirm the detected CDN/hosting provider.",
                nextStep: "Check origin IP exposure via historical DNS or SSL certificate SANs if assessing perimeter posture.",
            });
        }
    }

    // 7. DNS NS/CNAME <-> CDN/Hosting Technology correlation
    const nsList = Array.isArray(scanResult?.domain?.nameServers) ? scanResult.domain.nameServers : [];
    const cnameList = Array.isArray(scanResult?.domain?.cnameRecords) ? scanResult.domain.cnameRecords : [];
    const dnsInfraHints = [
        { pattern: /\.cloudflare\.com$/i, tech: "Cloudflare" },
        { pattern: /\.cloudfront\.net$/i, tech: "Amazon CloudFront" },
        { pattern: /\.vercel-dns\.com$|\.vercel\.app$/i, tech: "Vercel" },
        { pattern: /\.netlify\.com$|\.netlify\.app$/i, tech: "Netlify" },
        { pattern: /\.github\.io$/i, tech: "GitHub Pages" },
    ];
    for (const hint of dnsInfraHints) {
        const matchedDns = [...nsList, ...cnameList].find((r) => hint.pattern.test(String(r)));
        const matchedTech = techList.find((t) => t.name === hint.tech);
        if (matchedDns && matchedTech) {
            correlations.push({
                id: `corr-dns-infra-${hint.tech.toLowerCase().replace(/\s+/g, "-")}`,
                modules: ["Domain & DNS", "Technology Detection"],
                title: `DNS record (${matchedDns}) corroborates ${hint.tech}`,
                confidence: "Confirmed",
                evidence: `DNS=${matchedDns} <-> ${hint.tech} (${matchedTech.confidence}%)`,
                relevance: "DNS delegation/routing aligns with HTTP/HTML infrastructure fingerprints.",
                nextStep: "Verify DNS and CDN edge security policies match organizational expectations.",
            });
        }
    }

    return correlations;
}

module.exports = {
    correlateReconFindings,
};
