const { stableId } = require("../correlation/entityNormalizer");
const { calculateFindingConfidence } = require("./findingConfidenceEngine");
const { mapFindingEvidence } = require("./findingEvidenceMapper");

function createFindingRecord({
    ruleId,
    title,
    category,
    description,
    affectedAssets = [],
    severity = "Informational",
    status = "Observed Configuration",
    mappedEvidence,
    directObservation = true,
    hasConflict = false,
    relationshipConfidences = [],
    limitations = [],
    recommendations = [],
}) {
    const conf = calculateFindingConfidence({
        sourceModules: mappedEvidence.sourceModules,
        directObservation,
        relationshipConfidences,
        hasConflict,
        evidenceCount: mappedEvidence.evidenceReferences.length,
    });

    const findingId = stableId("cf_adv", `${ruleId}:${category}:${title}:${affectedAssets.join(",")}`);
    const linkedEvidence = (mappedEvidence.linkedEvidence || []).map((ev) => ({
        ...ev,
        findingId,
    }));

    return {
        findingId,
        ruleId,
        title,
        category,
        description,
        affectedAssets: Array.from(new Set(affectedAssets.filter(Boolean))),
        severity,
        confidence: conf.score,
        confidenceLabel: conf.label,
        confidenceBreakdown: conf.breakdown,
        evidenceReferences: mappedEvidence.evidenceReferences,
        linkedEvidence,
        reconFindingIds: mappedEvidence.reconFindingIds,
        supportingEntities: mappedEvidence.supportingEntities,
        supportingRelationships: mappedEvidence.supportingRelationships,
        sourceModules: mappedEvidence.sourceModules,
        firstObserved: mappedEvidence.firstObserved,
        lastObserved: mappedEvidence.lastObserved,
        status,
        limitations: limitations.length
            ? limitations
            : ["Derived strictly from passive OSINT observations; does not confirm exploitability."],
        recommendations,
    };
}

const FINDING_RULES = [
    // 1. Domain Infrastructure Exposure
    {
        id: "FIND_01_INFRA_EXPOSURE",
        category: "Domain Infrastructure Exposure",
        evaluate({ target, recon, entities, relationships }) {
            const ipRels = relationships.filter((r) => r.type === "resolves_to");
            const dnsRels = relationships.filter((r) => r.type === "has_ns" || r.type === "has_mx");
            if (ipRels.length === 0 && dnsRels.length === 0) return [];

            const ipEnts = entities.filter((e) => e.type === "IPv4" || e.type === "IPv6");
            const infraEnts = entities.filter((e) => e.type === "Infrastructure");
            const relevantRels = [...ipRels, ...dnsRels];
            const mapped = mapFindingEvidence({
                entities: [...ipEnts, ...infraEnts],
                relationships: relevantRels,
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            const hasSharedInfra = infraEnts.length > 0;
            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Public DNS & Network Endpoint Exposure for ${target}`,
                    category: this.category,
                    description: `${target} resolves to ${ipEnts.length} public IP endpoint(s) with ${dnsRels.length} authoritative DNS/mail routing relationship(s)${hasSharedInfra ? ` behind ${infraEnts.map((i) => i.value).join(", ")}` : ""}.`,
                    affectedAssets: [target, ...ipEnts.map((i) => i.value)],
                    severity: "Informational",
                    status: "Observed Exposure",
                    mappedEvidence: mapped,
                    relationshipConfidences: relevantRels.map((r) => r.confidence),
                    limitations: [
                        "Public DNS resolution is normal for internet-facing services.",
                        "Shared CDN or anycast IPs do not imply common organizational ownership with co-hosted domains.",
                    ],
                    recommendations: [
                        "Verify all resolved IP endpoints and DNS delegations match authorized infrastructure.",
                        "Confirm origin servers are restricted if a CDN/WAF edge is expected to front traffic.",
                    ],
                }),
            ];
        },
    },

    // 2. DNS Configuration Weakness
    {
        id: "FIND_02_DNS_WEAKNESS",
        category: "DNS Configuration Weakness",
        evaluate({ target, recon, entities, relationships }) {
            const reconFindings = Array.isArray(recon.findings) ? recon.findings : [];
            const dnsWeak = reconFindings.filter((f) => {
                const cat = String(f?.category || "").toLowerCase();
                const title = String(f?.title || "").toLowerCase();
                return (
                    (cat.includes("email security") || cat.includes("dns")) &&
                    (title.includes("missing") || title.includes("softfail") || title.includes("weak") || title.includes("no dmarc") || title.includes("no spf"))
                );
            });
            if (dnsWeak.length === 0) return [];

            const dnsEnts = entities.filter((e) => e.type === "SPF" || e.type === "DMARC" || e.type === "MailServer");
            const dnsRels = relationships.filter((r) => r.type === "has_mx" || r.type === "has_ns");
            const mapped = mapFindingEvidence({
                reconFindings: dnsWeak,
                entities: dnsEnts,
                relationships: dnsRels,
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            const hasHighSev = dnsWeak.some((f) => /high|critical/i.test(f.severity || ""));
            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Email & DNS Policy Hardening Opportunity (${dnsWeak.map((d) => d.title).slice(0, 2).join("; ")})`,
                    category: this.category,
                    description: `DNS inspection identified ${dnsWeak.length} email/DNS policy weakness(es) on ${target}: ${dnsWeak.map((d) => d.title).join(", ")}.`,
                    affectedAssets: [target, ...dnsEnts.filter((e) => e.type === "MailServer").map((e) => e.value)],
                    severity: hasHighSev ? "Medium" : "Low",
                    status: "Observed Configuration Weakness",
                    mappedEvidence: mapped,
                    relationshipConfidences: dnsRels.map((r) => r.confidence),
                    limitations: [
                        "DNS policy weaknesses indicate potential spoofing exposure rather than confirmed email abuse.",
                    ],
                    recommendations: [
                        "Review SPF (~all vs -all) and DMARC (p=quarantine/reject) alignment with authorized mail senders.",
                        "Verify CAA records restrict unauthorized certificate issuance if required.",
                    ],
                }),
            ];
        },
    },

    // 3. SSL Certificate and Hostname Relationships
    {
        id: "FIND_03_SSL_HOSTNAME",
        category: "SSL Certificate and Hostname Relationships",
        evaluate({ target, recon, entities, relationships }) {
            const ssl = recon.ssl;
            const sanRels = relationships.filter((r) => r.type === "contains_san");
            const certEnts = entities.filter((e) => e.type === "Certificate");
            if (certEnts.length === 0 && !ssl?.fingerprint256) return [];

            const mapped = mapFindingEvidence({
                reconFindings: (recon.findings || []).filter((f) => /ssl|tls|cert/i.test(f?.category || f?.title || "")),
                entities: certEnts,
                relationships: sanRels,
                extraEvidence: ssl?.fingerprint256 ? [`TLS SHA-256: ${ssl.fingerprint256}; Issuer: ${ssl.issuer || "Unknown"}`] : [],
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            const isInvalidOrExpired = ssl?.expired || ssl?.valid === false || ssl?.hostnameMatch === false;
            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: isInvalidOrExpired
                        ? `TLS Certificate Validation or Hostname Issue on ${target}`
                        : `TLS Certificate Covers ${sanRels.length || 1} SAN Hostname(s)`,
                    category: this.category,
                    description: isInvalidOrExpired
                        ? `TLS inspection flagged certificate validity/hostname issues on ${target} (valid=${ssl?.valid}, hostnameMatch=${ssl?.hostnameMatch}).`
                        : `Observed TLS certificate (${ssl?.issuer || "Unknown Issuer"}) binds ${sanRels.length} Subject Alternative Name hostname(s).`,
                    affectedAssets: [target],
                    severity: isInvalidOrExpired ? "High" : "Informational",
                    status: isInvalidOrExpired ? "Observed Configuration Weakness" : "Observed Relationship",
                    mappedEvidence: mapped,
                    relationshipConfidences: sanRels.map((r) => r.confidence),
                    limitations: [
                        "Multiple hostnames on a single TLS certificate (e.g. CDN/multi-tenant certificates) do NOT prove common organizational ownership.",
                    ],
                    recommendations: isInvalidOrExpired
                        ? ["Renew or reissue the TLS certificate with matching SAN coverage for the target hostname."]
                        : ["Verify certificate expiry and confirm all SAN entries align with expected service boundaries."],
                }),
            ];
        },
    },

    // 4. Technology Stack Exposure
    {
        id: "FIND_04_TECH_EXPOSURE",
        category: "Technology Stack Exposure",
        evaluate({ target, recon, entities, relationships }) {
            const techRels = relationships.filter((r) => r.type === "uses_technology" || r.type === "served_by");
            const techEnts = entities.filter((e) => e.type === "Technology" || e.type === "WebServer");
            if (techEnts.length === 0) return [];

            const mapped = mapFindingEvidence({
                reconFindings: (recon.findings || []).filter((f) => /technology/i.test(f?.category || "")),
                entities: techEnts,
                relationships: techRels,
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            const exposedVersions = techEnts.filter((t) => t.attributes?.version);
            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Public Web & Serving Technology Stack (${techEnts.map((t) => t.label).slice(0, 4).join(", ")})`,
                    category: this.category,
                    description: `Passive HTTP, HTML, and header inspection identified ${techEnts.length} technology component(s)${exposedVersions.length > 0 ? `, including ${exposedVersions.length} with explicit version disclosure` : ""}.`,
                    affectedAssets: [target],
                    severity: exposedVersions.length > 0 ? "Low" : "Informational",
                    status: "Observed Exposure",
                    mappedEvidence: mapped,
                    relationshipConfidences: techRels.map((r) => r.confidence),
                    limitations: [
                        "Technology detection alone does not confirm a software vulnerability or exploitability.",
                    ],
                    recommendations: [
                        "Minimize unnecessary version banners in Server, X-Powered-By, and generator metadata headers.",
                        "Verify identified versions against vendor security advisories.",
                    ],
                }),
            ];
        },
    },

    // 5. Web Security Configuration Weakness
    {
        id: "FIND_05_WEB_SECURITY",
        category: "Web Security Configuration Weakness",
        evaluate({ target, recon, relationships }) {
            const reconFindings = Array.isArray(recon.findings) ? recon.findings : [];
            const webWeak = reconFindings.filter((f) => {
                const cat = String(f?.category || "").toLowerCase();
                return cat.includes("security headers") || cat.includes("cookie security");
            });
            if (webWeak.length === 0) return [];

            const webRels = relationships.filter((r) => r.type === "references" || r.type === "served_by");
            const mapped = mapFindingEvidence({
                reconFindings: webWeak,
                relationships: webRels,
                headerFindings: recon.headers?.findings || [],
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            const hasHigh = webWeak.some((f) => /high|critical/i.test(f.severity || ""));
            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Missing HTTP Defensive Controls & Cookie Hardening (${webWeak.length} observations)`,
                    category: this.category,
                    description: `HTTP response inspection recorded ${webWeak.length} missing or weak browser/cookie security control(s) on ${target}.`,
                    affectedAssets: [target, recon.website?.finalUrl].filter(Boolean),
                    severity: hasHigh ? "Medium" : "Low",
                    status: "Observed Configuration Weakness",
                    mappedEvidence: mapped,
                    relationshipConfidences: webRels.map((r) => r.confidence),
                    limitations: [
                        "Missing defensive headers (e.g. CSP, HSTS) represent defense-in-depth weaknesses, not confirmed XSS or MITM exploitation.",
                    ],
                    recommendations: [
                        "Implement Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, and Referrer-Policy where compatible.",
                        "Set HttpOnly, Secure, and SameSite flags on session and sensitive cookies.",
                    ],
                }),
            ];
        },
    },

    // 6. Infrastructure Relationship Anomalies
    {
        id: "FIND_06_INFRA_ANOMALIES",
        category: "Infrastructure Relationship Anomalies",
        evaluate({ target, recon, relationships }) {
            const conflicts = Array.isArray(recon.technology?.conflictDetails) ? recon.technology.conflictDetails : [];
            const hostnameMismatch = recon.ssl && recon.ssl.success && recon.ssl.hostnameMatch === false;
            if (conflicts.length === 0 && !hostnameMismatch) return [];

            const mapped = mapFindingEvidence({
                relationships: relationships.filter((r) => r.type === "served_by" || r.type === "contains_san"),
                extraEvidence: [
                    ...conflicts.map((c) => `${c.type}: ${c.explanation}`),
                    ...(hostnameMismatch ? [`SSL hostname mismatch on ${target} (SANs: ${(recon.ssl.subjectAltNames || []).slice(0, 4).join(", ")})`] : []),
                ],
                fallbackTarget: target,
                hasConflict: conflicts.length > 0,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Infrastructure or Fingerprint Anomaly Detected on ${target}`,
                    category: this.category,
                    description: `Inspection detected ${conflicts.length} technology/server conflict(s)${hostnameMismatch ? " and an SSL hostname mismatch" : ""}.`,
                    affectedAssets: [target],
                    severity: hostnameMismatch ? "Medium" : "Low",
                    status: "Potential Anomaly",
                    mappedEvidence: mapped,
                    directObservation: true,
                    hasConflict: conflicts.length > 0,
                    limitations: [
                        "Conflicts can arise from reverse proxies, CDN header rewriting, or multi-framework micro-frontends.",
                    ],
                    recommendations: [
                        "Verify whether edge proxies or CDNs rewrite origin Server headers.",
                        "Confirm TLS certificate SAN coverage for all served hostnames.",
                    ],
                }),
            ];
        },
    },

    // 7. Cross-Source Corroborated Observations
    {
        id: "FIND_07_CROSS_SOURCE",
        category: "Cross-Source Corroborated Observations",
        evaluate({ target, relationships }) {
            const multiSource = relationships.filter((r) => Array.isArray(r.evidenceSources) && r.evidenceSources.length >= 2);
            if (multiSource.length === 0) return [];

            const mapped = mapFindingEvidence({
                relationships: multiSource,
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Multi-Module Corroborated Infrastructure & Serving Evidence (${multiSource.length} links)`,
                    category: this.category,
                    description: `${multiSource.length} entity relationship(s) on ${target} are independently corroborated by multiple OSINT modules (${mapped.sourceModules.join(", ")}).`,
                    affectedAssets: [target, ...multiSource.map((r) => r.targetValue)],
                    severity: "Informational",
                    status: "Corroborated Observation",
                    mappedEvidence: mapped,
                    relationshipConfidences: multiSource.map((r) => r.confidence),
                    limitations: [
                        "Cross-source agreement raises confidence in observation accuracy, not security severity.",
                    ],
                    recommendations: [
                        "Use corroborated infrastructure entities as verified pivots for authorized scope review.",
                    ],
                }),
            ];
        },
    },

    // 8. Potential Attack Surface Expansion
    {
        id: "FIND_08_SURFACE_EXPANSION",
        category: "Potential Attack Surface Expansion",
        evaluate({ target, recon, entities, relationships }) {
            const subdomains = entities.filter((e) => e.type === "Subdomain");
            const disallowed = Array.isArray(recon.robots?.disallow) ? recon.robots.disallow : [];
            const robotsFindings = (recon.findings || []).filter((f) => /robots/i.test(f?.sourceModule || f?.title || ""));
            if (subdomains.length === 0 && disallowed.length === 0) return [];

            const mapped = mapFindingEvidence({
                reconFindings: robotsFindings,
                entities: subdomains.slice(0, 20),
                relationships: relationships.filter((r) => r.type === "belongs_to").slice(0, 20),
                extraEvidence: disallowed.length > 0 ? [`robots.txt disallowed paths (${disallowed.length}): ${disallowed.slice(0, 5).join(", ")}`] : [],
                fallbackTarget: target,
            });
            if (mapped.evidenceReferences.length === 0) return [];

            return [
                createFindingRecord({
                    ruleId: this.id,
                    title: `Observable Attack Surface Expansion (${subdomains.length} subdomains, ${disallowed.length} robots.txt paths)`,
                    category: this.category,
                    description: `Passive discovery identified ${subdomains.length} related subdomain(s) and ${disallowed.length} disallowed path directive(s) associated with ${target}.`,
                    affectedAssets: [target, ...subdomains.slice(0, 8).map((s) => s.value)],
                    severity: "Informational",
                    status: "Potential Exposure",
                    mappedEvidence: mapped,
                    directObservation: subdomains.length > 0 || disallowed.length > 0,
                    limitations: [
                        "SAN-derived subdomains and robots.txt paths are passive indicators; endpoint availability was not actively probed.",
                    ],
                    recommendations: [
                        "Review discovered subdomains and robots.txt paths against authorized public asset inventory.",
                        "Ensure sensitive administrative paths rely on authentication rather than robots.txt exclusion.",
                    ],
                }),
            ];
        },
    },
];

module.exports = {
    FINDING_RULES,
    createFindingRecord,
};
