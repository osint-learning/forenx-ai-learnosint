const { normalizeDomain, normalizeIp, normalizeUrl, normalizeWebServerName } = require("./entityNormalizer");

function findPrimaryDomainEntity(entities, investigation) {
    return (
        entities.find((e) => (e.type === "Domain" || e.type === "Subdomain") && e.attributes?.isPrimaryTarget) ||
        entities.find((e) => e.type === "Domain" || e.type === "Subdomain") ||
        null
    );
}

const CORRELATION_RULES = [
    {
        id: "RULE_01_DOMAIN_IP",
        name: "Domain–IP Correlation",
        description: "Connect domains and subdomains to IPv4/IPv6 addresses using DNS A/AAAA evidence.",
        importance: "High",
        run({ entities, investigation, builder }) {
            const primary = findPrimaryDomainEntity(entities, investigation);
            if (!primary) return;
            const dom = investigation.reconData?.domain;
            const ts = dom?.scannedAt || primary.firstObservedAt;

            for (const ipStr of dom?.ipv4 || dom?.ipAddresses || []) {
                const norm = normalizeIp(ipStr);
                if (!norm) continue;
                const ipEnt = entities.find((e) => e.type === "IPv4" && e.value === norm.ip);
                if (ipEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: ipEnt.id,
                        type: "resolves_to",
                        evidence: `DNS A record: ${primary.value} -> ${ipEnt.value}`,
                        evidenceSource: "Domain & DNS",
                        directObservation: true,
                        timestamp: ts,
                        explanation: `${primary.value} directly resolves to IPv4 ${ipEnt.value} via DNS A record.`,
                        limitations: "A shared or CDN anycast IP does not by itself prove common ownership with other domains.",
                    });
                }
            }
            for (const ip6Str of dom?.ipv6 || []) {
                const norm = normalizeIp(ip6Str);
                if (!norm) continue;
                const ipEnt = entities.find((e) => e.type === "IPv6" && e.value === norm.ip);
                if (ipEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: ipEnt.id,
                        type: "resolves_to",
                        evidence: `DNS AAAA record: ${primary.value} -> ${ipEnt.value}`,
                        evidenceSource: "Domain & DNS",
                        directObservation: true,
                        timestamp: ts,
                        explanation: `${primary.value} directly resolves to IPv6 ${ipEnt.value} via DNS AAAA record.`,
                    });
                }
            }
        },
    },
    {
        id: "RULE_02_SUBDOMAIN_ROOT",
        name: "Subdomain–Root Domain Correlation",
        description: "Group verified subdomains under their root domain.",
        importance: "Medium",
        run({ entities, builder }) {
            const domainsByVal = new Map(
                entities.filter((e) => e.type === "Domain").map((e) => [e.value, e])
            );
            for (const sub of entities.filter((e) => e.type === "Subdomain")) {
                const rootVal = sub.attributes?.rootDomain;
                const rootEnt = rootVal ? domainsByVal.get(rootVal) : null;
                if (rootEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: sub.id,
                        targetId: rootEnt.id,
                        type: "belongs_to",
                        evidence: `${sub.value} is a subdomain of ${rootEnt.value}`,
                        evidenceSource: sub.sources[0] || "Domain & DNS",
                        directObservation: true,
                        timestamp: sub.firstObservedAt,
                        explanation: `Hostname ${sub.value} belongs to root DNS zone ${rootEnt.value}.`,
                    });
                }
            }
        },
    },
    {
        id: "RULE_03_DNS_CERTIFICATE",
        name: "DNS–Certificate Correlation",
        description: "Compare DNS hostnames with SSL certificate SAN entries.",
        importance: "High",
        run({ entities, investigation, builder }) {
            const certs = entities.filter((e) => e.type === "Certificate");
            const domainEnts = entities.filter((e) => e.type === "Domain" || e.type === "Subdomain");
            const sslTs = investigation.reconData?.ssl?.scannedAt || new Date().toISOString();

            for (const cert of certs) {
                const sans = Array.isArray(cert.attributes?.sans) ? cert.attributes.sans : [];
                for (const sanRaw of sans) {
                    const sanNorm = normalizeDomain(sanRaw);
                    if (!sanNorm) continue;
                    const targetDom = domainEnts.find((d) => d.value === sanNorm);
                    if (targetDom) {
                        builder.addRelationship({
                            ruleId: this.id,
                            ruleName: this.name,
                            sourceId: cert.id,
                            targetId: targetDom.id,
                            type: "contains_san",
                            evidence: `Certificate SAN: ${sanRaw}`,
                            evidenceSource: "SSL Certificate",
                            directObservation: true,
                            timestamp: sslTs,
                            explanation: `TLS certificate ${cert.label} explicitly lists ${targetDom.value} in its Subject Alternative Names.`,
                        });
                    }
                }
            }
        },
    },
    {
        id: "RULE_04_TECH_INFRASTRUCTURE",
        name: "Technology–Infrastructure Correlation",
        description: "Connect domain to detected technologies, web servers, URLs, and CDN/hosting infrastructure.",
        importance: "Medium",
        run({ entities, investigation, builder }) {
            const primary = findPrimaryDomainEntity(entities, investigation);
            if (!primary) return;

            for (const tech of entities.filter((e) => e.type === "Technology")) {
                for (const src of tech.sources.length ? tech.sources : ["Technology Detection"]) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: tech.id,
                        type: "uses_technology",
                        evidence: tech.evidences[0] || tech.value,
                        evidenceSource: src,
                        directObservation: true,
                        timestamp: tech.firstObservedAt,
                        explanation: `${primary.value} exhibits fingerprints for ${tech.label}.`,
                    });
                }
            }
            for (const ws of entities.filter((e) => e.type === "WebServer")) {
                for (const src of ws.sources.length ? ws.sources : ["Website Inspector"]) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: ws.id,
                        type: "served_by",
                        evidence: ws.evidences[0] || ws.value,
                        evidenceSource: src,
                        directObservation: true,
                        timestamp: ws.firstObservedAt,
                        explanation: `${primary.value} HTTP response indicates web server/proxy ${ws.value}.`,
                    });
                }
            }
            for (const infra of entities.filter((e) => e.type === "Infrastructure")) {
                for (const src of infra.sources.length ? infra.sources : ["Technology Detection"]) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: infra.id,
                        type: "hosted_on",
                        evidence: infra.evidences[0] || infra.value,
                        evidenceSource: src,
                        directObservation: true,
                        timestamp: infra.firstObservedAt,
                        explanation: `${primary.value} shows edge/hosting infrastructure indicators for ${infra.value}.`,
                        limitations: "Use of a shared CDN or cloud provider does not imply organizational affiliation with other customers.",
                    });
                }
            }
            const finalUrl = normalizeUrl(investigation.reconData?.website?.finalUrl || investigation.reconData?.website?.url);
            if (finalUrl) {
                const urlEnt = entities.find((e) => e.type === "URL" && e.value === finalUrl);
                if (urlEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: urlEnt.id,
                        type: "references",
                        evidence: `HTTP finalUrl: ${finalUrl}`,
                        evidenceSource: "Website Inspector",
                        directObservation: true,
                        timestamp: urlEnt.firstObservedAt,
                        explanation: `HTTP inspection of ${primary.value} resolved to endpoint ${finalUrl}.`,
                    });
                }
            }
        },
    },
    {
        id: "RULE_05_DOMAIN_MAIL",
        name: "Domain–Mail Infrastructure Correlation",
        description: "Connect domains with MX, NS, and CNAME DNS infrastructure.",
        importance: "Medium",
        run({ entities, investigation, builder }) {
            const primary = findPrimaryDomainEntity(entities, investigation);
            if (!primary) return;
            const dom = investigation.reconData?.domain;
            const ts = dom?.scannedAt || primary.firstObservedAt;

            for (const mx of dom?.mxRecords || []) {
                const exch = normalizeDomain(mx?.exchange || mx);
                const mxEnt = exch ? entities.find((e) => e.type === "MailServer" && e.value === exch) : null;
                if (mxEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: mxEnt.id,
                        type: "has_mx",
                        evidence: `MX ${mx?.priority ?? ""} ${exch}`.trim(),
                        evidenceSource: "Domain & DNS",
                        directObservation: true,
                        timestamp: ts,
                        explanation: `${primary.value} routes inbound email through MX host ${mxEnt.value}.`,
                    });
                }
            }
            for (const ns of dom?.nameServers || []) {
                const normNs = normalizeDomain(ns);
                const nsEnt = normNs ? entities.find((e) => e.type === "NameServer" && e.value === normNs) : null;
                if (nsEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: nsEnt.id,
                        type: "has_ns",
                        evidence: `NS ${normNs}`,
                        evidenceSource: "Domain & DNS",
                        directObservation: true,
                        timestamp: ts,
                        explanation: `${primary.value} delegates authoritative DNS to ${nsEnt.value}.`,
                    });
                }
            }
            for (const cname of dom?.cnameRecords || []) {
                const normC = normalizeDomain(cname);
                const cEnt = normC ? entities.find((e) => e.type === "Hostname" && e.value === normC) : null;
                if (cEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: cEnt.id,
                        type: "has_cname",
                        evidence: `CNAME ${normC}`,
                        evidenceSource: "Domain & DNS",
                        directObservation: true,
                        timestamp: ts,
                        explanation: `${primary.value} aliases via CNAME to ${cEnt.value}.`,
                    });
                }
            }
        },
    },
    {
        id: "RULE_06_CERTIFICATE_REUSE",
        name: "Certificate Reuse Correlation",
        description: "Identify multiple domains appearing in the same SSL certificate SAN list without assuming common ownership.",
        importance: "Medium",
        run({ entities, investigation, builder }) {
            const certs = entities.filter((e) => e.type === "Certificate");
            const sslTs = investigation.reconData?.ssl?.scannedAt || new Date().toISOString();

            for (const cert of certs) {
                const sans = Array.isArray(cert.attributes?.sans) ? cert.attributes.sans : [];
                const uniqueNormSans = Array.from(new Set(sans.map(normalizeDomain).filter(Boolean)));
                if (uniqueNormSans.length > 1) {
                    for (const domVal of uniqueNormSans) {
                        const domEnt = entities.find((e) => (e.type === "Domain" || e.type === "Subdomain") && e.value === domVal);
                        if (domEnt) {
                            builder.addRelationship({
                                ruleId: this.id,
                                ruleName: this.name,
                                sourceId: cert.id,
                                targetId: domEnt.id,
                                type: "contains_san",
                                evidence: `Shared certificate SAN list (${uniqueNormSans.length} hostnames)`,
                                evidenceSource: "SSL Certificate",
                                directObservation: true,
                                timestamp: sslTs,
                                explanation: `Certificate ${cert.label} covers ${uniqueNormSans.length} SAN hostnames including ${domEnt.value}.`,
                                limitations: "Shared SAN coverage on CDN/SaaS certificates does not prove common ownership between domains.",
                            });
                        }
                    }
                }
            }
        },
    },
    {
        id: "RULE_07_METADATA_TECH",
        name: "Metadata–Technology Correlation",
        description: "Compare generator metadata with detected CMS/framework technologies.",
        importance: "Medium",
        run({ entities, investigation, builder }) {
            const primary = findPrimaryDomainEntity(entities, investigation);
            if (!primary) return;

            const metaGenEnts = entities.filter((e) => e.type === "Metadata" && e.attributes?.key === "generator");
            const techEnts = entities.filter((e) => e.type === "Technology");

            for (const m of metaGenEnts) {
                builder.addRelationship({
                    ruleId: this.id,
                    ruleName: this.name,
                    sourceId: primary.id,
                    targetId: m.id,
                    type: "contains_metadata",
                    evidence: m.evidences[0] || m.label,
                    evidenceSource: "Metadata Analysis",
                    directObservation: true,
                    timestamp: m.firstObservedAt,
                    explanation: `${primary.value} exposes HTML generator metadata (${m.attributes?.rawValue}).`,
                });

                const rawGen = String(m.attributes?.rawValue || "").toLowerCase();
                for (const t of techEnts) {
                    if (rawGen.includes(t.value.toLowerCase())) {
                        builder.addRelationship({
                            ruleId: this.id,
                            ruleName: this.name,
                            sourceId: primary.id,
                            targetId: t.id,
                            type: "uses_technology",
                            evidence: `Metadata generator "${m.attributes.rawValue}" matches ${t.value}`,
                            evidenceSource: "Metadata Analysis",
                            directObservation: true,
                            timestamp: m.firstObservedAt,
                            explanation: `Generator metadata independently corroborates ${t.value}.`,
                        });
                    }
                }
            }
        },
    },
    {
        id: "RULE_08_CROSS_SOURCE",
        name: "Cross-Source Evidence Correlation",
        description: "Corroborate web servers and DNS name servers when confirmed independently by multiple modules.",
        importance: "High",
        run({ entities, investigation, builder }) {
            const primary = findPrimaryDomainEntity(entities, investigation);
            if (!primary) return;

            // Corroborate WebServer from Technology Detection when Website Inspector also observed it
            const webSrv = investigation.reconData?.website?.server;
            const normWebSrv = normalizeWebServerName(webSrv);
            if (normWebSrv && webSrv !== "Unknown") {
                const wsEnt = entities.find((e) => e.type === "WebServer" && e.value === normWebSrv);
                if (wsEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: wsEnt.id,
                        type: "served_by",
                        evidence: `Website Inspector Server="${webSrv}" corroborates ${wsEnt.value}`,
                        evidenceSource: "Website Inspector",
                        directObservation: true,
                        timestamp: wsEnt.firstObservedAt,
                        explanation: `Multiple modules independently confirm ${wsEnt.value} as the serving layer.`,
                    });
                }
            }

            // Corroborate NameServer from WHOIS when Domain & DNS also observed it
            const whoisNs = investigation.reconData?.whois?.whois?.nameServers || investigation.reconData?.whois?.parsed?.nameServers || [];
            for (const nsRaw of whoisNs) {
                const normNs = normalizeDomain(nsRaw);
                const nsEnt = normNs ? entities.find((e) => e.type === "NameServer" && e.value === normNs) : null;
                if (nsEnt) {
                    builder.addRelationship({
                        ruleId: this.id,
                        ruleName: this.name,
                        sourceId: primary.id,
                        targetId: nsEnt.id,
                        type: "has_ns",
                        evidence: `WHOIS NS ${normNs}`,
                        evidenceSource: "WHOIS",
                        directObservation: true,
                        timestamp: nsEnt.firstObservedAt,
                        explanation: `Authoritative name server ${normNs} is corroborated by both DNS and WHOIS records.`,
                    });
                }
            }
        },
    },
];

module.exports = {
    CORRELATION_RULES,
};
