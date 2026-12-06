const { isResolverFailureStatus } = require("./dnsResolverService");
const { createFinding, createModuleResult } = require("./reconResultSchema");

const RECORD_PURPOSES = {
    A: "Maps a domain name to its IPv4 address(es).",
    AAAA: "Maps a domain name to its IPv6 address(es).",
    MX: "Directs email delivery to mail servers ordered by priority (lower number = higher preference).",
    NS: "Identifies the authoritative DNS name servers for the domain.",
    TXT: "Holds text metadata such as domain verification tokens, SPF, and DMARC policies.",
    CNAME: "Aliases one hostname to another canonical hostname.",
    SOA: "Start of Authority record defining primary nameserver, admin contact, and zone refresh timers.",
    CAA: "Certification Authority Authorization specifying which CAs may issue TLS certificates.",
};

/**
 * Parse an SPF record string into mechanisms, lookup estimate, and policy assessment.
 */
function parseSpfRecord(spf) {
    if (!spf) return null;
    const trimmed = spf.trim();
    const tokens = trimmed.split(/\s+/);
    const versionValid = /^v=spf1$/i.test(tokens[0] || "");
    const allMechanism = tokens.find((t) => /^[+?~-]?all$/i.test(t)) || null;
    const includes = tokens.filter((t) => /^include:/i.test(t)).map((t) => t.split(":")[1]);
    const redirects = tokens.filter((t) => /^redirect=/i.test(t)).map((t) => t.split("=")[1]);

    // RFC 7208 lookup-counting mechanisms: include, a, mx, ptr, exists, redirect
    const lookupMechanisms = tokens.filter((t) =>
        /^[+?~-]?(include:|a(?::|\/|$)|mx(?::|\/|$)|ptr(?::|$)|exists:|redirect=)/i.test(t)
    );
    const estimatedLookups = lookupMechanisms.length;

    let policy = "Unspecified";
    let severity = "Low";
    if (!versionValid) {
        policy = "Invalid SPF version prefix";
        severity = "Medium";
    } else if (allMechanism === "-all") {
        policy = "Strict Fail (-all)";
        severity = "Info";
    } else if (allMechanism === "~all") {
        policy = "SoftFail (~all)";
        severity = "Low";
    } else if (allMechanism === "?all") {
        policy = "Neutral (?all)";
        severity = "Medium";
    } else if (allMechanism === "+all") {
        policy = "Allow All (+all) — Permissive";
        severity = "High";
    }

    return {
        raw: trimmed,
        versionValid,
        mechanisms: tokens.slice(1),
        includes,
        redirects,
        estimatedLookups,
        exceedsLookupLimit: estimatedLookups > 10,
        allMechanism,
        policy,
        severity,
    };
}

/**
 * Parse a DMARC TXT record string into structured policy, alignment, and reporting tags.
 */
function parseDmarcRecord(dmarc) {
    if (!dmarc) return null;
    const tags = {};
    const syntaxIssues = [];
    for (const part of dmarc.split(";")) {
        const trimmedPart = part.trim();
        if (!trimmedPart) continue;
        const idx = trimmedPart.indexOf("=");
        if (idx === -1) {
            syntaxIssues.push(`Malformed tag '${trimmedPart}'`);
            continue;
        }
        const k = trimmedPart.slice(0, idx).trim().toLowerCase();
        const v = trimmedPart.slice(idx + 1).trim();
        tags[k] = v;
    }

    if (!tags.v || tags.v.toUpperCase() !== "DMARC1") {
        syntaxIssues.push("Missing or invalid v=DMARC1 tag");
    }
    if (!tags.p || !["none", "quarantine", "reject"].includes(tags.p.toLowerCase())) {
        syntaxIssues.push("Missing or invalid p= policy");
    }

    const policy = (tags.p || "none").toLowerCase();
    let severity = "Info";
    if (policy === "none") severity = "Medium";
    else if (policy === "quarantine") severity = "Low";

    return {
        raw: dmarc,
        policy,
        subdomainPolicy: (tags.sp || policy).toLowerCase(),
        percentage: tags.pct !== undefined ? Number(tags.pct) : 100,
        dkimAlignment: (tags.adkim || "r").toLowerCase() === "s" ? "strict" : "relaxed",
        spfAlignment: (tags.aspf || "r").toLowerCase() === "s" ? "strict" : "relaxed",
        rua: tags.rua || null,
        ruf: tags.ruf || null,
        syntaxIssues,
        note: "DMARC improves domain spoofing visibility and policy enforcement but does not guarantee protection against all spoofing vectors (e.g., lookalike domains or compromised accounts).",
        severity,
    };
}

/**
 * Build lightweight DNS relationship graph nodes and edges.
 */
function buildDnsRelationshipGraph(domain, records, caaRecords) {
    const nodes = [{ id: `domain:${domain}`, type: "Domain", label: domain, relationshipType: "Observed" }];
    const edges = [];

    for (const ip of records.aRecords || []) {
        const id = `ipv4:${ip}`;
        nodes.push({ id, type: "IPv4", label: ip, relationshipType: "Observed" });
        edges.push({ from: `domain:${domain}`, to: id, label: "A", relationshipType: "Observed" });
    }
    for (const ip6 of records.aaaaRecords || []) {
        const id = `ipv6:${ip6}`;
        nodes.push({ id, type: "IPv6", label: ip6, relationshipType: "Observed" });
        edges.push({ from: `domain:${domain}`, to: id, label: "AAAA", relationshipType: "Observed" });
    }
    for (const ns of records.nameServers || []) {
        const id = `ns:${ns}`;
        nodes.push({ id, type: "NameServer", label: ns, relationshipType: "Observed" });
        edges.push({ from: `domain:${domain}`, to: id, label: "NS", relationshipType: "Observed" });
    }
    for (const mx of records.mxRecords || []) {
        const label = `${mx.exchange} (pri ${mx.priority})`;
        const id = `mx:${mx.exchange}`;
        nodes.push({ id, type: "MailServer", label, relationshipType: "Observed" });
        edges.push({ from: `domain:${domain}`, to: id, label: `MX ${mx.priority}`, relationshipType: "Observed" });
    }
    for (const caa of caaRecords || []) {
        const val = caa.issue || caa.issuewild || caa.iodef || JSON.stringify(caa);
        const id = `caa:${val}`;
        nodes.push({ id, type: "CAA", label: val, relationshipType: "Observed" });
        edges.push({ from: `domain:${domain}`, to: id, label: "CAA", relationshipType: "Observed" });
    }

    return { nodes, edges };
}

/**
 * Analyze collected DNS records separately from collection logic.
 */
function analyzeDnsRecords(domain, records, lookupStatus = {}, duration = 0) {
    const findings = [];
    const errors = [];

    const ipv4 = Array.isArray(records.aRecords) ? records.aRecords : [];
    const ipv6 = Array.isArray(records.aaaaRecords) ? records.aaaaRecords : [];
    const mx = Array.isArray(records.mxRecords) ? records.mxRecords : [];
    const ns = Array.isArray(records.nameServers) ? records.nameServers : [];
    const caa = Array.isArray(records.caaRecords) ? records.caaRecords : [];
    const txtFlat = Array.isArray(records.txtFlat) ? records.txtFlat : [];
    const dnssecInfo = records.dnssec || { present: false, validated: false, status: "unchecked", note: "DNSSEC chain validation was not performed." };

    const spfRecords = txtFlat.filter((t) => /^v=spf1\b/i.test(t));
    const spfParsed = spfRecords.length > 0 ? parseSpfRecord(spfRecords[0]) : null;
    const dmarcRecords = Array.isArray(records.dmarcRecords) ? records.dmarcRecords : [];
    const dmarcParsed = dmarcRecords.length > 0 ? parseDmarcRecord(dmarcRecords[0]) : null;

    // Duplicate record checks
    const duplicateNs = ns.filter((v, i) => ns.indexOf(v) !== i);
    if (duplicateNs.length > 0) {
        findings.push(
            createFinding({
                category: "DNS Configuration",
                title: "Duplicate NS Records Observed",
                description: `Duplicate nameserver entries detected: ${[...new Set(duplicateNs)].join(", ")}.`,
                severity: "Low",
                affectedAsset: domain,
                evidence: ns.join(", "),
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS NS Resolution",
                recommendation: "Remove duplicate NS records from the authoritative zone.",
            })
        );
    }

    const canEvaluate = (recType) => {
        const st = lookupStatus[recType];
        return !st || !isResolverFailureStatus(st);
    };

    if (ipv4.length === 0 && ipv6.length === 0 && canEvaluate("A") && canEvaluate("AAAA")) {
        findings.push(
            createFinding({
                category: "DNS Resolution",
                title: "No A or AAAA Address Records Found",
                description: `No IPv4 (A) or IPv6 (AAAA) records resolved for ${domain}.`,
                severity: "Medium",
                affectedAsset: domain,
                evidence: `A=${lookupStatus.A || "NO_RECORDS"}, AAAA=${lookupStatus.AAAA || "NO_RECORDS"}`,
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS A/AAAA Resolution",
                recommendation: "Verify domain delegation and A/AAAA DNS records if the domain hosts services.",
            })
        );
    }

    if (canEvaluate("NS") && ns.length < 2) {
        findings.push(
            createFinding({
                category: "DNS Redundancy",
                title: ns.length === 0 ? "No Authoritative Name Servers Found" : "Single Authoritative Name Server",
                description: `Found ${ns.length} NS record(s) for ${domain}.`,
                severity: ns.length === 0 ? "High" : "Low",
                affectedAsset: domain,
                evidence: ns.join(", ") || "None",
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS NS Resolution",
                recommendation: "Configure at least two geographically distributed authoritative nameservers.",
            })
        );
    }

    if (canEvaluate("CAA") && caa.length === 0) {
        findings.push(
            createFinding({
                category: "Certificate Authority Authorization",
                title: "Missing CAA Record",
                description: `No DNS CAA record is published for ${domain}.`,
                severity: "Low",
                affectedAsset: domain,
                evidence: "No CAA records",
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS CAA Resolution",
                recommendation: "Publish DNS CAA records restricting certificate issuance to authorized CAs.",
            })
        );
    }

    // SPF Analysis (only classify as missing if TXT lookup actually succeeded / returned NO_RECORDS)
    if (canEvaluate("TXT") && spfRecords.length === 0) {
        findings.push(
            createFinding({
                category: "Email Security",
                title: "Missing SPF Record",
                description: `No SPF (v=spf1) TXT record found for ${domain}.`,
                severity: "Medium",
                affectedAsset: domain,
                evidence: "No v=spf1 TXT record",
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS TXT Inspection",
                recommendation: "Publish an SPF TXT record defining authorized mail senders and ending with '-all' or '~all'.",
            })
        );
    } else if (spfRecords.length > 1) {
        findings.push(
            createFinding({
                category: "Email Security",
                title: "Multiple SPF Records Detected",
                description: `RFC 7208 permits only one SPF record per domain; found ${spfRecords.length}.`,
                severity: "High",
                affectedAsset: domain,
                evidence: spfRecords.join(" | "),
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS TXT Inspection",
                recommendation: "Consolidate all SPF mechanisms into a single v=spf1 TXT record.",
            })
        );
    } else if (spfParsed) {
        if (spfParsed.exceedsLookupLimit) {
            findings.push(
                createFinding({
                    category: "Email Security",
                    title: "SPF Exceeds 10 DNS Lookup Limit",
                    description: `SPF record contains ${spfParsed.estimatedLookups} lookup mechanisms (RFC 7208 limit is 10).`,
                    severity: "Medium",
                    affectedAsset: domain,
                    evidence: spfParsed.raw,
                    sourceModule: "DNS Analysis",
                    confidence: "Probable",
                    detectedMethod: "SPF Syntax Analysis",
                    recommendation: "Flatten or reduce SPF include/a/mx mechanisms to stay at or below 10 DNS lookups.",
                })
            );
        }
        if (spfParsed.severity !== "Info") {
            findings.push(
                createFinding({
                    category: "Email Security",
                    title: `SPF Policy: ${spfParsed.policy}`,
                    description: `SPF record uses ${spfParsed.allMechanism || "no explicit all mechanism"}.`,
                    severity: spfParsed.severity,
                    affectedAsset: domain,
                    evidence: spfParsed.raw,
                    sourceModule: "DNS Analysis",
                    confidence: "Confirmed",
                    detectedMethod: "SPF Policy Analysis",
                    recommendation: "Use '-all' (hard fail) once all legitimate sending IPs are included.",
                })
            );
        }
    }

    // DMARC Analysis (only classify as missing if _dmarc lookup did not fail with resolver error)
    if (canEvaluate("DMARC") && !dmarcParsed) {
        findings.push(
            createFinding({
                category: "Email Security",
                title: "Missing DMARC Record",
                description: `No _dmarc.${domain} TXT record found.`,
                severity: "Medium",
                affectedAsset: `_dmarc.${domain}`,
                evidence: `DMARC lookup: ${lookupStatus.DMARC || "NO_RECORDS"}`,
                sourceModule: "DNS Analysis",
                confidence: "Confirmed",
                detectedMethod: "DNS _dmarc TXT Inspection",
                recommendation: `Publish a DMARC record at _dmarc.${domain} starting with p=none; rua=... and progress to p=quarantine or p=reject.`,
            })
        );
    } else if (dmarcParsed) {
        if (dmarcParsed.syntaxIssues.length > 0) {
            findings.push(
                createFinding({
                    category: "Email Security",
                    title: "DMARC Syntax Issues Detected",
                    description: dmarcParsed.syntaxIssues.join("; "),
                    severity: "Medium",
                    affectedAsset: `_dmarc.${domain}`,
                    evidence: dmarcParsed.raw,
                    sourceModule: "DNS Analysis",
                    confidence: "Confirmed",
                    detectedMethod: "DMARC Tag Parser",
                    recommendation: "Fix DMARC record syntax according to RFC 7489.",
                })
            );
        }
        if (dmarcParsed.policy === "none") {
            findings.push(
                createFinding({
                    category: "Email Security",
                    title: "DMARC Policy in Monitoring Mode (p=none)",
                    description: `DMARC is present for ${domain} but set to p=none, which monitors without blocking spoofed email.`,
                    severity: "Medium",
                    affectedAsset: `_dmarc.${domain}`,
                    evidence: dmarcParsed.raw,
                    sourceModule: "DNS Analysis",
                    confidence: "Confirmed",
                    detectedMethod: "DMARC Policy Analysis",
                    recommendation: "Review DMARC aggregate reports (rua) and progress to p=quarantine or p=reject.",
                })
            );
        }
    }

    // Distinguish lookup errors from empty records
    const lookupErrors = {};
    for (const [recType, status] of Object.entries(lookupStatus)) {
        if (isResolverFailureStatus(status)) {
            lookupErrors[recType] = status;
            errors.push(`${recType}: ${status}`);
        }
    }

    const relationshipGraph = buildDnsRelationshipGraph(domain, records, caa);

    return createModuleResult({
        module: "DNS Analysis",
        success: ipv4.length > 0 || ipv6.length > 0 || ns.length > 0 || mx.length > 0,
        target: domain,
        duration,
        data: {
            recordsByType: {
                A: ipv4,
                AAAA: ipv6,
                MX: mx,
                NS: ns,
                TXT: txtFlat,
                CNAME: records.cnameRecords || [],
                SOA: records.soaRecord || null,
                CAA: caa,
            },
            recordPurposes: RECORD_PURPOSES,
            emailSecurity: {
                spf: spfParsed,
                dmarc: dmarcParsed,
                hasMx: mx.length > 0,
            },
            dnssec: dnssecInfo,
            relationshipGraph,
            lookupStatus,
            lookupErrors,
        },
        findings,
        errors,
    });
}

module.exports = {
    parseSpfRecord,
    parseDmarcRecord,
    analyzeDnsRecords,
    buildDnsRelationshipGraph,
    RECORD_PURPOSES,
};
