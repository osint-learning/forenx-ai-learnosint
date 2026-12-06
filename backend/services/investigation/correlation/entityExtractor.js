const {
    stableId,
    normalizeDomain,
    extractRootDomain,
    normalizeIp,
    normalizeUrl,
    normalizeEmail,
    normalizeTextValue,
    redactSensitiveText,
    normalizeWebServerName,
} = require("./entityNormalizer");

const MAX_ENTITIES = 500;

function extractEntitiesFromInvestigation(investigation = {}, manualEvidence = []) {
    const entityMap = new Map();
    const defaultTs = investigation.updatedAt || investigation.createdAt || new Date().toISOString();

    function addEntity({ type, category, value, label = null, sourceModule, evidence = null, timestamp = defaultTs, attributes = {} }) {
        if (!type || !value || entityMap.size >= MAX_ENTITIES) return null;
        const normVal = String(value).trim();
        if (!normVal) return null;

        const key = `${type}:${normVal.toLowerCase()}`;
        const safeEvidence = evidence ? redactSensitiveText(String(evidence)).slice(0, 300) : null;
        const tsIso = new Date(timestamp || defaultTs).toISOString();

        if (!entityMap.has(key)) {
            const entity = {
                id: stableId("ent", key),
                type,
                category: category || type,
                value: normVal,
                label: label || normVal,
                sources: sourceModule ? [sourceModule] : [],
                evidences: safeEvidence ? [safeEvidence] : [],
                firstObservedAt: tsIso,
                lastObservedAt: tsIso,
                attributes: { ...attributes },
            };
            entityMap.set(key, entity);
            return entity;
        }

        const existing = entityMap.get(key);
        if (sourceModule && !existing.sources.includes(sourceModule)) {
            existing.sources.push(sourceModule);
        }
        if (safeEvidence && !existing.evidences.includes(safeEvidence)) {
            existing.evidences.push(safeEvidence);
        }
        if (tsIso < existing.firstObservedAt) existing.firstObservedAt = tsIso;
        if (tsIso > existing.lastObservedAt) existing.lastObservedAt = tsIso;
        if (attributes && typeof attributes === "object") {
            existing.attributes = { ...existing.attributes, ...attributes };
        }
        return existing;
    }

    function addDomainEntity(rawDomain, sourceModule, evidence, timestamp, extraAttrs = {}) {
        const norm = normalizeDomain(rawDomain);
        if (!norm) return null;
        const root = extractRootDomain(norm);
        const isSub = Boolean(root && norm !== root);
        const type = isSub ? "Subdomain" : "Domain";
        const ent = addEntity({
            type,
            category: "Domain",
            value: norm,
            sourceModule,
            evidence: evidence || norm,
            timestamp,
            attributes: { rootDomain: root, isSubdomain: isSub, ...extraAttrs },
        });
        if (isSub && root) {
            addEntity({
                type: "Domain",
                category: "Domain",
                value: root,
                sourceModule,
                evidence: `Derived root domain of ${norm}`,
                timestamp,
                attributes: { rootDomain: root, isSubdomain: false },
            });
        }
        return ent;
    }

    const recon = investigation.reconData && typeof investigation.reconData === "object" ? investigation.reconData : {};
    const reconTs = recon.scanMeta?.scannedAt || defaultTs;

    // Primary target domain
    const primaryDomain = normalizeDomain(investigation.target || investigation.domain || recon.scanMeta?.target);
    if (primaryDomain) {
        addDomainEntity(primaryDomain, "Investigation Target", `Target: ${primaryDomain}`, reconTs, { isPrimaryTarget: true });
    }

    // 1. Domain & DNS
    const dom = recon.domain;
    if (dom && typeof dom === "object") {
        const domTs = dom.scannedAt || reconTs;
        for (const ip of dom.ipv4 || dom.ipAddresses || []) {
            const normIp = normalizeIp(ip);
            if (normIp && normIp.version === 4) {
                addEntity({ type: "IPv4", category: "Network", value: normIp.ip, sourceModule: "Domain & DNS", evidence: `A ${normIp.ip}`, timestamp: domTs });
            }
        }
        for (const ip6 of dom.ipv6 || []) {
            const normIp = normalizeIp(ip6);
            if (normIp && normIp.version === 6) {
                addEntity({ type: "IPv6", category: "Network", value: normIp.ip, sourceModule: "Domain & DNS", evidence: `AAAA ${normIp.ip}`, timestamp: domTs });
            }
        }
        for (const mx of dom.mxRecords || []) {
            const exch = normalizeDomain(mx?.exchange || mx);
            if (exch) {
                addEntity({
                    type: "MailServer",
                    category: "DNS",
                    value: exch,
                    sourceModule: "Domain & DNS",
                    evidence: `MX ${mx?.priority ?? ""} ${exch}`.trim(),
                    timestamp: domTs,
                    attributes: { priority: mx?.priority ?? null },
                });
            }
        }
        for (const ns of dom.nameServers || []) {
            const normNs = normalizeDomain(ns);
            if (normNs) {
                addEntity({ type: "NameServer", category: "DNS", value: normNs, sourceModule: "Domain & DNS", evidence: `NS ${normNs}`, timestamp: domTs });
            }
        }
        for (const cname of dom.cnameRecords || []) {
            const normCname = normalizeDomain(cname);
            if (normCname) {
                addEntity({ type: "Hostname", category: "DNS", value: normCname, sourceModule: "Domain & DNS", evidence: `CNAME ${normCname}`, timestamp: domTs });
            }
        }
        if (dom.soaRecord?.nsname) {
            const soaNs = normalizeDomain(dom.soaRecord.nsname);
            if (soaNs) {
                addEntity({ type: "SOA", category: "DNS", value: soaNs, sourceModule: "Domain & DNS", evidence: `SOA nsname=${soaNs}`, timestamp: domTs });
            }
        }
        for (const caa of dom.caaRecords || []) {
            const caaVal = normalizeTextValue(caa?.issue || caa?.issuewild || caa?.value || JSON.stringify(caa), 120);
            if (caaVal) {
                addEntity({ type: "CAA", category: "DNS", value: caaVal, sourceModule: "Domain & DNS", evidence: `CAA ${caaVal}`, timestamp: domTs });
            }
        }
        if (dom.spf?.raw) {
            addEntity({ type: "SPF", category: "DNS", value: normalizeTextValue(dom.spf.raw, 200), sourceModule: "Domain & DNS", evidence: dom.spf.raw, timestamp: domTs });
        }
        if (dom.dmarc?.raw) {
            addEntity({ type: "DMARC", category: "DNS", value: normalizeTextValue(dom.dmarc.raw, 200), sourceModule: "Domain & DNS", evidence: dom.dmarc.raw, timestamp: domTs });
        }
    }

    // 2. Website Inspector
    const web = recon.website;
    if (web && typeof web === "object") {
        const webTs = web.scannedAt || reconTs;
        const finalUrl = normalizeUrl(web.finalUrl || web.url);
        if (finalUrl) {
            addEntity({ type: "URL", category: "Other", value: finalUrl, sourceModule: "Website Inspector", evidence: `finalUrl=${finalUrl}`, timestamp: webTs });
        }
        if (web.server && web.server !== "Unknown") {
            const srv = normalizeWebServerName(normalizeTextValue(web.server, 100));
            if (srv) {
                addEntity({ type: "WebServer", category: "Technology", value: srv, sourceModule: "Website Inspector", evidence: `Server: ${web.server}`, timestamp: webTs });
            }
        }
    }

    // 3. SSL Certificate
    const ssl = recon.ssl;
    if (ssl && typeof ssl === "object" && (ssl.fingerprint256 || ssl.subject || ssl.issuer)) {
        const sslTs = ssl.scannedAt || reconTs;
        const certIdVal = ssl.fingerprint256 || `${ssl.subject || ""}:${ssl.issuer || ""}`;
        addEntity({
            type: "Certificate",
            category: "Certificate",
            value: certIdVal,
            label: ssl.subject ? `Cert (${ssl.subject})` : `Cert (${certIdVal.slice(0, 16)}...)`,
            sourceModule: "SSL Certificate",
            evidence: `SHA-256=${ssl.fingerprint256 || "N/A"}; Issuer=${ssl.issuer || "Unknown"}`,
            timestamp: sslTs,
            attributes: {
                subject: ssl.subject || null,
                issuer: ssl.issuer || null,
                valid: Boolean(ssl.valid),
                validFrom: ssl.validFrom || null,
                validTo: ssl.validTo || null,
                sans: Array.isArray(ssl.subjectAltNames) ? ssl.subjectAltNames : [],
            },
        });
        for (const san of ssl.subjectAltNames || []) {
            addDomainEntity(san, "SSL Certificate", `SAN: ${san}`, sslTs, { fromSan: true });
        }
    }

    // 4. Technology Detection
    const techList = Array.isArray(recon.technology?.technologies) ? recon.technology.technologies : [];
    const techTs = recon.technology?.scannedAt || reconTs;
    for (const tech of techList) {
        if (!tech?.name) continue;
        const cat = tech.stackCategory || tech.category || "Technology";
        const isInfra = /cdn|hosting/i.test(cat);
        const isWebSrv = /web server/i.test(cat);
        addEntity({
            type: isInfra ? "Infrastructure" : isWebSrv ? "WebServer" : "Technology",
            category: isInfra ? "Network" : "Technology",
            value: tech.name,
            label: tech.version ? `${tech.name} v${tech.version}` : tech.name,
            sourceModule: "Technology Detection",
            evidence: tech.evidence || (Array.isArray(tech.evidences) ? tech.evidences[0] : tech.name),
            timestamp: techTs,
            attributes: {
                techCategory: cat,
                version: tech.version || null,
                confidence: tech.confidence || null,
                signals: tech.signals || [],
            },
        });
    }

    // 5. Metadata
    const meta = recon.metadata?.metadata;
    const metaTs = recon.metadata?.scannedAt || reconTs;
    if (meta && typeof meta === "object") {
        if (meta.generator) {
            addEntity({
                type: "Metadata",
                category: "Other",
                value: `generator:${normalizeTextValue(meta.generator, 100)}`,
                label: `Generator: ${meta.generator}`,
                sourceModule: "Metadata Analysis",
                evidence: `meta[name=generator]="${meta.generator}"`,
                timestamp: metaTs,
                attributes: { key: "generator", rawValue: meta.generator },
            });
        }
        if (meta.author) {
            addEntity({
                type: "Organization",
                category: "Other",
                value: normalizeTextValue(meta.author, 100),
                sourceModule: "Metadata Analysis",
                evidence: `meta[name=author]="${meta.author}"`,
                timestamp: metaTs,
            });
        }
    }

    // 6. WHOIS
    const whois = recon.whois?.whois || recon.whois?.parsed;
    if (whois && typeof whois === "object") {
        const whoisTs = recon.whois?.scannedAt || reconTs;
        if (whois.registrar) {
            addEntity({
                type: "Organization",
                category: "Other",
                value: normalizeTextValue(whois.registrar, 120),
                label: `Registrar: ${whois.registrar}`,
                sourceModule: "WHOIS",
                evidence: `Registrar: ${whois.registrar}`,
                timestamp: whoisTs,
                attributes: { role: "registrar" },
            });
        }
        for (const ns of whois.nameServers || []) {
            const normNs = normalizeDomain(ns);
            if (normNs) {
                addEntity({ type: "NameServer", category: "DNS", value: normNs, sourceModule: "WHOIS", evidence: `WHOIS NS ${normNs}`, timestamp: whoisTs });
            }
        }
    }

    // 7. Findings, Evidence, Deep Findings, and Manual Evidence
    const textSources = [
        ...(Array.isArray(investigation.identifiedFindings) ? investigation.identifiedFindings.map((f) => ({ item: f, src: "Identified Findings" })) : []),
        ...(Array.isArray(investigation.findings) ? investigation.findings.map((f) => ({ item: f, src: f?.source || "Identified Findings" })) : []),
        ...(Array.isArray(investigation.evidence) ? investigation.evidence.map((e) => ({ item: e, src: e?.source || "Student Evidence" })) : []),
        ...(Array.isArray(investigation.deepFindings) ? investigation.deepFindings.map((f) => ({ item: f, src: "Deep Investigation" })) : []),
        ...(Array.isArray(manualEvidence) ? manualEvidence.map((m) => ({ item: m, src: m?.source || "Manual Evidence" })) : []),
    ];

    for (const { item, src } of textSources) {
        if (!item || typeof item !== "object") continue;
        const ts = item.collectedAt || item.createdAt || item.timestamp || defaultTs;
        const blobs = [
            item.title,
            item.description,
            ...(Array.isArray(item.evidenceData) ? item.evidenceData : []),
            ...(Array.isArray(item.relatedEvidence) ? item.relatedEvidence : []),
            item.value,
        ].filter((x) => typeof x === "string");

        const combined = redactSensitiveText(blobs.join(" \n "));
        // Extract explicit IPv4s
        for (const ipMatch of combined.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []) {
            const normIp = normalizeIp(ipMatch);
            if (normIp && normIp.version === 4) {
                addEntity({ type: "IPv4", category: "Network", value: normIp.ip, sourceModule: src, evidence: combined.slice(0, 180), timestamp: ts });
            }
        }
        // Extract explicit URLs
        for (const urlMatch of combined.match(/https?:\/\/[^\s"'<>]+/gi) || []) {
            const normU = normalizeUrl(urlMatch);
            if (normU) {
                addEntity({ type: "URL", category: "Other", value: normU, sourceModule: src, evidence: normU, timestamp: ts });
            }
        }
        // Extract explicit Emails
        for (const emailMatch of combined.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []) {
            const normE = normalizeEmail(emailMatch);
            if (normE) {
                addEntity({ type: "Email", category: "Other", value: normE, sourceModule: src, evidence: normE, timestamp: ts });
            }
        }
        // Explicit ASN mentions (e.g. AS13335)
        for (const asnMatch of combined.match(/\bAS\d{2,7}\b/gi) || []) {
            addEntity({ type: "ASN", category: "Network", value: asnMatch.toUpperCase(), sourceModule: src, evidence: combined.slice(0, 180), timestamp: ts });
        }
    }

    return Array.from(entityMap.values());
}

module.exports = {
    extractEntitiesFromInvestigation,
};
