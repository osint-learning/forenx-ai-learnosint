const { stableId } = require("./entityNormalizer");

function generateCorrelatedFindings({ entities = [], relationships = [] }) {
    const findingsMap = new Map();

    function pushFinding(finding) {
        if (!finding || !finding.id || findingsMap.has(finding.id)) return;
        findingsMap.set(finding.id, finding);
    }

    // 1. Infrastructure Resolution & TLS Coverage Finding
    const ipRels = relationships.filter((r) => r.type === "resolves_to");
    const sanRels = relationships.filter((r) => r.type === "contains_san");
    if (ipRels.length > 0) {
        const relSubset = [...ipRels, ...sanRels.slice(0, 3)];
        const sources = Array.from(new Set(relSubset.flatMap((r) => r.evidenceSources)));
        const avgConf = Math.round(relSubset.reduce((acc, r) => acc + r.confidence, 0) / relSubset.length);
        const firstTs = relSubset.map((r) => r.firstObservedAt).sort()[0];
        const lastTs = relSubset.map((r) => r.lastObservedAt).sort().slice(-1)[0];

        pushFinding({
            id: stableId("cf_osint", `infra:${ipRels.map((r) => r.targetValue).sort().join(",")}`),
            title: "Domain Infrastructure & Endpoint Resolution Mapping",
            description: `Multiple infrastructure observations establish direct DNS resolution to ${ipRels.length} network endpoint(s)${sanRels.length > 0 ? ` and ${sanRels.length} certificate SAN binding(s)` : ""}.`,
            relatedEntities: Array.from(new Set(relSubset.flatMap((r) => [r.sourceId, r.targetId]))),
            relationshipIds: relSubset.map((r) => r.id),
            supportingEvidence: relSubset.flatMap((r) => r.evidences).slice(0, 6),
            sourceModules: sources,
            confidence: avgConf,
            confidenceLabel: avgConf >= 90 ? "Very High" : avgConf >= 70 ? "High" : "Moderate",
            firstObservedAt: firstTs,
            lastObservedAt: lastTs,
            explanation: "DNS A/AAAA records and SSL Subject Alternative Names directly link the target hostname to its observed network endpoints.",
            limitations: "Shared or CDN anycast IP addresses do not establish common organizational ownership with unrelated domains.",
        });
    }

    // 2. Technology Stack & Serving Layer Finding
    const techRels = relationships.filter(
        (r) => r.type === "uses_technology" || r.type === "served_by" || r.type === "hosted_on"
    );
    if (techRels.length >= 2) {
        const sources = Array.from(new Set(techRels.flatMap((r) => r.evidenceSources)));
        const avgConf = Math.round(techRels.reduce((acc, r) => acc + r.confidence, 0) / techRels.length);
        const firstTs = techRels.map((r) => r.firstObservedAt).sort()[0];
        const lastTs = techRels.map((r) => r.lastObservedAt).sort().slice(-1)[0];
        const stackNames = Array.from(new Set(techRels.map((r) => r.targetValue)));

        pushFinding({
            id: stableId("cf_osint", `stack:${stackNames.sort().join(",")}`),
            title: "Correlated Web Technology & Serving Stack",
            description: `Multiple independent signals identify a web stack comprising ${stackNames.slice(0, 6).join(", ")}${stackNames.length > 6 ? ` (+${stackNames.length - 6} more)` : ""}.`,
            relatedEntities: Array.from(new Set(techRels.flatMap((r) => [r.sourceId, r.targetId]))),
            relationshipIds: techRels.map((r) => r.id),
            supportingEvidence: techRels.flatMap((r) => r.evidences).slice(0, 6),
            sourceModules: sources,
            confidence: avgConf,
            confidenceLabel: avgConf >= 90 ? "Very High" : avgConf >= 70 ? "High" : "Moderate",
            firstObservedAt: firstTs,
            lastObservedAt: lastTs,
            explanation: "HTTP headers, HTML fingerprints, and metadata indicators corroborate the observed client, server, and edge technologies.",
            limitations: "Passive fingerprinting reflects publicly exposed headers and assets; internal backend layers may remain hidden.",
        });
    }

    // 3. Certificate SAN Reuse Finding (multiple domains on one cert)
    const certs = entities.filter((e) => e.type === "Certificate");
    for (const cert of certs) {
        const certRels = sanRels.filter((r) => r.sourceId === cert.id);
        if (certRels.length > 1) {
            const domains = Array.from(new Set(certRels.map((r) => r.targetValue)));
            pushFinding({
                id: stableId("cf_osint", `cert-reuse:${cert.id}`),
                title: "Multi-Hostname SSL Certificate Coverage",
                description: `Several hostnames (${domains.slice(0, 5).join(", ")}${domains.length > 5 ? ", ..." : ""}) are covered by the same TLS certificate.`,
                relatedEntities: [cert.id, ...certRels.map((r) => r.targetId)],
                relationshipIds: certRels.map((r) => r.id),
                supportingEvidence: certRels.flatMap((r) => r.evidences).slice(0, 4),
                sourceModules: ["SSL Certificate"],
                confidence: certRels[0].confidence,
                confidenceLabel: certRels[0].confidenceLabel,
                firstObservedAt: certRels[0].firstObservedAt,
                lastObservedAt: certRels[0].lastObservedAt,
                explanation: "The certificate Subject Alternative Name (SAN) extension lists multiple hostnames.",
                limitations: "Certificate SAN reuse is common on CDNs and multi-tenant hosting and does NOT prove common ownership without additional evidence.",
            });
        }
    }

    // 4. Mail & DNS Delegation Infrastructure Finding
    const dnsInfraRels = relationships.filter((r) => r.type === "has_mx" || r.type === "has_ns");
    if (dnsInfraRels.length > 0) {
        const sources = Array.from(new Set(dnsInfraRels.flatMap((r) => r.evidenceSources)));
        const avgConf = Math.round(dnsInfraRels.reduce((acc, r) => acc + r.confidence, 0) / dnsInfraRels.length);
        pushFinding({
            id: stableId("cf_osint", `dns-infra:${dnsInfraRels.map((r) => r.targetValue).sort().join(",")}`),
            title: "DNS Delegation & Mail Routing Infrastructure",
            description: `Authoritative DNS and/or mail routing relationships observed across ${dnsInfraRels.length} infrastructure record(s).`,
            relatedEntities: Array.from(new Set(dnsInfraRels.flatMap((r) => [r.sourceId, r.targetId]))),
            relationshipIds: dnsInfraRels.map((r) => r.id),
            supportingEvidence: dnsInfraRels.flatMap((r) => r.evidences).slice(0, 6),
            sourceModules: sources,
            confidence: avgConf,
            confidenceLabel: avgConf >= 90 ? "Very High" : avgConf >= 70 ? "High" : "Moderate",
            firstObservedAt: dnsInfraRels[0].firstObservedAt,
            lastObservedAt: dnsInfraRels[0].lastObservedAt,
            explanation: "NS and MX records establish where authoritative DNS and inbound email are routed.",
            limitations: "Third-party DNS or email providers (e.g., Cloudflare, Google Workspace) do not imply shared ownership with other tenants.",
        });
    }

    // 5. Cross-Source Corroborated Relationships Finding
    const multiSourceRels = relationships.filter((r) => r.evidenceSources.length >= 2);
    if (multiSourceRels.length > 0) {
        const sources = Array.from(new Set(multiSourceRels.flatMap((r) => r.evidenceSources)));
        const maxConf = Math.max(...multiSourceRels.map((r) => r.confidence));
        pushFinding({
            id: stableId("cf_osint", `cross-source:${multiSourceRels.map((r) => r.id).sort().join(",")}`),
            title: "Cross-Source Corroborated Intelligence",
            description: `${multiSourceRels.length} relationship(s) are independently corroborated by multiple OSINT modules.`,
            relatedEntities: Array.from(new Set(multiSourceRels.flatMap((r) => [r.sourceId, r.targetId]))),
            relationshipIds: multiSourceRels.map((r) => r.id),
            supportingEvidence: multiSourceRels.flatMap((r) => r.evidences).slice(0, 6),
            sourceModules: sources,
            confidence: maxConf,
            confidenceLabel: maxConf >= 90 ? "Very High" : maxConf >= 70 ? "High" : "Moderate",
            firstObservedAt: multiSourceRels[0].firstObservedAt,
            lastObservedAt: multiSourceRels[0].lastObservedAt,
            explanation: "Independent evidence sources agree on the same entities and relationships, reducing single-source false-positive risk.",
            limitations: "Correlation reflects consistency across collected passive evidence, not security severity.",
        });
    }

    return Array.from(findingsMap.values());
}

module.exports = {
    generateCorrelatedFindings,
};
