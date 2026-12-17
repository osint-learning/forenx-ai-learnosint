const { stableId, redactSensitiveText } = require("../investigation/correlation/entityNormalizer");
const { buildInvestigationTimeline } = require("../investigation/investigationTimelineService");
const { buildProvenance, parseIsoOrNull } = require("./provenanceService");
const { buildConfidenceValidationMetadata } = require("./confidenceValidationService");

const SUPPORTED_RECORD_TYPES = [
    "domain_recon",
    "dns_analysis",
    "whois",
    "ssl_tls",
    "security_headers",
    "technology",
    "metadata",
    "finding",
    "risk_assessment",
    "entity",
    "evidence",
    "event",
];

const SUPPORTED_RECORD_TYPE_SET = new Set(SUPPORTED_RECORD_TYPES);

function safeString(val, fallback = null) {
    if (val === null || val === undefined) return fallback;
    const s = redactSensitiveText(String(val)).trim();
    return s || fallback;
}

function safeArray(val) {
    return Array.isArray(val) ? val : [];
}

function safeObject(val) {
    return val && typeof val === "object" && !Array.isArray(val) ? val : null;
}

function createEnvelope({
    recordId,
    recordType,
    investigationId,
    target,
    title,
    summary,
    payload,
    rawReference = null,
    provenance,
    confidenceValidation = null,
    tags = [],
    normalizedAt = new Date().toISOString(),
}) {
    return {
        recordId,
        recordType,
        investigationId: investigationId ? String(investigationId) : null,
        target: safeString(target),
        title: safeString(title, `${recordType} record`),
        summary: safeString(summary),
        payload: payload && typeof payload === "object" ? payload : {},
        rawReference,
        provenance,
        confidenceValidation: confidenceValidation || buildConfidenceValidationMetadata(),
        tags: Array.from(new Set((Array.isArray(tags) ? tags : []).filter(Boolean).map(String))),
        normalizedAt,
    };
}

function normalizeInvestigationIntelligence(investigation = {}, options = {}) {
    const inv = investigation && typeof investigation.toObject === "function"
        ? investigation.toObject()
        : (safeObject(investigation) || {});

    const invId = inv._id ? String(inv._id) : null;
    const userId = inv.user ? String(inv.user) : null;
    const target = safeString(inv.target || inv.domain || inv.reconData?.scanMeta?.target);
    const recon = safeObject(inv.reconData) || {};
    const scanTs = parseIsoOrNull(recon.scanMeta?.scannedAt || recon.scannedAt);
    const normalizedAt = new Date().toISOString();
    const typeFilter = options.recordType && SUPPORTED_RECORD_TYPE_SET.has(String(options.recordType))
        ? String(options.recordType)
        : null;

    const records = [];
    const seenIds = new Set();

    const pushRecord = (rec) => {
        if (!rec || !rec.recordId || seenIds.has(rec.recordId)) return;
        if (typeFilter && rec.recordType !== typeFilter) return;
        seenIds.add(rec.recordId);
        records.push(rec);
    };

    // 1. Domain Reconnaissance
    const domainObj = safeObject(recon.domain);
    const websiteObj = safeObject(recon.website);
    if (domainObj || websiteObj) {
        const domainName = safeString(domainObj?.domain || target);
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_dom", `${invId || "none"}:${domainName || "domain"}`),
                recordType: "domain_recon",
                investigationId: invId,
                target,
                title: `Domain Reconnaissance${domainName ? `: ${domainName}` : ""}`,
                summary: websiteObj?.finalUrl ? `Resolved web target ${websiteObj.finalUrl}` : "Domain and website surface reconnaissance",
                payload: {
                    domain: domainName,
                    ipAddresses: safeArray(domainObj?.ipAddresses),
                    subdomains: safeArray(domainObj?.subdomains),
                    finalUrl: safeString(websiteObj?.finalUrl),
                    statusCode: websiteObj?.statusCode ?? null,
                    server: safeString(websiteObj?.server),
                    title: safeString(websiteObj?.title),
                },
                rawReference: { domain: domainObj, website: websiteObj },
                provenance: buildProvenance({
                    sourceModule: "Recon Engine",
                    sourceTool: "Domain & Website Inspector",
                    originalRecordId: domainName || invId,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_domain_recon", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 90,
                    confidenceSource: "Direct Reconnaissance Observation",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "domain"],
                normalizedAt,
            })
        );
    }

    // 2. DNS Analysis
    if (domainObj && (safeArray(domainObj.a).length || safeArray(domainObj.aaaa).length || safeArray(domainObj.mxRecords).length || safeArray(domainObj.mx).length || safeArray(domainObj.nameServers).length || safeArray(domainObj.ns).length || safeArray(domainObj.txtRecords).length || safeArray(domainObj.txt).length || safeObject(recon.dns))) {
        const dnsObj = safeObject(recon.dns) || {};
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_dns", `${invId || "none"}:${target || "dns"}`),
                recordType: "dns_analysis",
                investigationId: invId,
                target,
                title: `DNS Records${target ? ` for ${target}` : ""}`,
                summary: "Persisted DNS resolution records (A, AAAA, MX, NS, TXT)",
                payload: {
                    a: safeArray(domainObj.a || domainObj.ipAddresses || dnsObj.a),
                    aaaa: safeArray(domainObj.aaaa || dnsObj.aaaa),
                    mx: safeArray(domainObj.mxRecords || domainObj.mx || dnsObj.mx),
                    ns: safeArray(domainObj.nameServers || domainObj.ns || domainObj.nameservers || dnsObj.ns),
                    txt: safeArray(domainObj.txtRecords || domainObj.txt || dnsObj.txt),
                    cname: safeArray(domainObj.cname || dnsObj.cname),
                },
                rawReference: { dns: dnsObj, domainDns: { a: domainObj.a, mx: domainObj.mxRecords || domainObj.mx, ns: domainObj.nameServers || domainObj.ns, txt: domainObj.txtRecords || domainObj.txt } },
                provenance: buildProvenance({
                    sourceModule: "Domain & DNS",
                    sourceTool: "DNS Resolver",
                    originalRecordId: `dns:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_dns_analysis", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 95,
                    confidenceSource: "Direct DNS Resolution",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "dns"],
                normalizedAt,
            })
        );
    }

    // 3. WHOIS Information
    const whoisRaw = safeObject(recon.whois?.whois) || safeObject(recon.whois);
    if (whoisRaw && Object.keys(whoisRaw).length > 0) {
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_whois", `${invId || "none"}:${target || "whois"}`),
                recordType: "whois",
                investigationId: invId,
                target,
                title: `WHOIS Registration${target ? ` for ${target}` : ""}`,
                summary: whoisRaw.registrar ? `Registrar: ${whoisRaw.registrar}` : "WHOIS registration metadata",
                payload: {
                    registrar: safeString(whoisRaw.registrar),
                    registrant: safeString(whoisRaw.registrant || whoisRaw.org),
                    createdDate: safeString(whoisRaw.created || whoisRaw.creationDate),
                    expiryDate: safeString(whoisRaw.expires || whoisRaw.expirationDate),
                    nameServers: safeArray(whoisRaw.nameServers),
                },
                rawReference: recon.whois,
                provenance: buildProvenance({
                    sourceModule: "WHOIS",
                    sourceTool: "WHOIS Lookup",
                    originalRecordId: `whois:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_whois", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 85,
                    confidenceSource: "WHOIS Registry Data",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "whois"],
                normalizedAt,
            })
        );
    }

    // 4. SSL/TLS Analysis
    const sslObj = safeObject(recon.ssl);
    if (sslObj && Object.keys(sslObj).length > 0) {
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_ssl", `${invId || "none"}:${target || "ssl"}`),
                recordType: "ssl_tls",
                investigationId: invId,
                target,
                title: `SSL/TLS Certificate${target ? ` for ${target}` : ""}`,
                summary: sslObj.expired ? "Certificate expired" : "TLS certificate inspection",
                payload: {
                    valid: sslObj.expired === false || Boolean(sslObj.valid),
                    expired: Boolean(sslObj.expired),
                    issuer: sslObj.issuer || null,
                    subject: sslObj.subject || null,
                    validFrom: safeString(sslObj.validFrom),
                    validTo: safeString(sslObj.validTo || sslObj.expiry),
                    daysRemaining: sslObj.daysRemaining ?? null,
                    protocol: safeString(sslObj.protocol),
                },
                rawReference: sslObj,
                provenance: buildProvenance({
                    sourceModule: "SSL/TLS Inspector",
                    sourceTool: "TLS Handshake Inspector",
                    originalRecordId: `ssl:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_ssl_tls", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 95,
                    confidenceSource: "Direct TLS Certificate Inspection",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "ssl"],
                normalizedAt,
            })
        );
    }

    // 5. Security Header Analysis
    const headersObj = safeObject(recon.headers);
    if (headersObj && Object.keys(headersObj).length > 0) {
        const headerFindings = safeArray(headersObj.findings);
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_hdr", `${invId || "none"}:${target || "headers"}`),
                recordType: "security_headers",
                investigationId: invId,
                target,
                title: `HTTP Security Headers${target ? ` for ${target}` : ""}`,
                summary: `${headerFindings.length} security header checks recorded`,
                payload: {
                    grade: safeString(headersObj.risk?.grade || headersObj.score),
                    server: safeString(headersObj.server || websiteObj?.server),
                    findings: headerFindings,
                },
                rawReference: headersObj,
                provenance: buildProvenance({
                    sourceModule: "Security Header Analysis",
                    sourceTool: "HTTP Header Inspector",
                    originalRecordId: `headers:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_security_headers", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 95,
                    confidenceSource: "Direct HTTP Response Inspection",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "headers"],
                normalizedAt,
            })
        );
    }

    // 6. Technology Detection
    if (recon.technology && (Array.isArray(recon.technology) ? recon.technology.length > 0 : Object.keys(safeObject(recon.technology) || {}).length > 0)) {
        const items = Array.isArray(recon.technology)
            ? recon.technology
            : safeArray(recon.technology.categories).flatMap((c) => safeArray(c?.technologies).length ? c.technologies : [c]);
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_tech", `${invId || "none"}:${target || "tech"}`),
                recordType: "technology",
                investigationId: invId,
                target,
                title: `Detected Technologies${target ? ` on ${target}` : ""}`,
                summary: `${items.length} technology fingerprint(s) recorded`,
                payload: {
                    technologies: items,
                    count: items.length,
                },
                rawReference: recon.technology,
                provenance: buildProvenance({
                    sourceModule: "Technology Detection",
                    sourceTool: "Fingerprint Detector",
                    originalRecordId: `tech:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_technology", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 80,
                    confidenceSource: "Fingerprint Matching",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "technology"],
                normalizedAt,
            })
        );
    }

    // 7. Metadata Analysis
    const metaObj = safeObject(recon.metadata?.metadata) || safeObject(recon.metadata);
    if (metaObj && Object.keys(metaObj).length > 0) {
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_meta", `${invId || "none"}:${target || "meta"}`),
                recordType: "metadata",
                investigationId: invId,
                target,
                title: `Page & Document Metadata${target ? ` for ${target}` : ""}`,
                summary: safeString(metaObj.title || metaObj.description || "Extracted page metadata"),
                payload: {
                    title: safeString(metaObj.title),
                    description: safeString(metaObj.description),
                    author: safeString(metaObj.author),
                    publisher: safeString(metaObj.publisher),
                    language: safeString(metaObj.lang || metaObj.language),
                    date: safeString(metaObj.date),
                },
                rawReference: recon.metadata,
                provenance: buildProvenance({
                    sourceModule: "Metadata Analysis",
                    sourceTool: "Metascraper",
                    originalRecordId: `meta:${target || invId}`,
                    investigationId: invId,
                    userId,
                    observedAt: scanTs,
                    collectedAt: scanTs || parseIsoOrNull(inv.createdAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_metadata", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: 85,
                    confidenceSource: "Direct HTML Metadata Extraction",
                    validationStatus: "supported",
                    validationTimestamp: scanTs,
                }),
                tags: ["recon", "metadata"],
                normalizedAt,
            })
        );
    }

    // 8. Correlated & Recon Findings
    const genFindings = safeArray(inv.generatedFindings?.findings);
    for (const f of genFindings) {
        if (!f || typeof f !== "object") continue;
        const fid = safeString(f.findingId || f.id || stableId("f", f.title || "finding"));
        const supportingIds = safeArray(f.linkedEvidence)
            .filter((e) => e?.verificationStatus !== "Conflicting")
            .map((e) => e?.evidenceId || e?.id)
            .filter(Boolean);
        const conflictingIds = safeArray(f.linkedEvidence)
            .filter((e) => e?.verificationStatus === "Conflicting")
            .map((e) => e?.evidenceId || e?.id)
            .filter(Boolean);

        pushRecord(
            createEnvelope({
                recordId: stableId("norm_fnd", `${invId || "none"}:${fid}`),
                recordType: "finding",
                investigationId: invId,
                target,
                title: f.title || "Finding",
                summary: f.description,
                payload: {
                    findingId: fid,
                    category: safeString(f.category, "General"),
                    severity: safeString(f.severity, "Informational"),
                    description: safeString(f.description),
                    relatedEntityIds: safeArray(f.relatedEntityIds),
                    relationshipIds: safeArray(f.relationshipIds),
                    linkedEvidence: safeArray(f.linkedEvidence),
                    explanation: f.explanation || null,
                    linkedRiskScore: f.linkedRiskScore ?? null,
                    linkedRiskCategory: safeString(f.linkedRiskCategory),
                },
                rawReference: f,
                provenance: buildProvenance({
                    sourceModule: safeString(f.sourceModule || f.source, "Finding Intelligence"),
                    sourceTool: "Finding Generator",
                    originalRecordId: fid,
                    investigationId: invId,
                    userId,
                    observedAt: parseIsoOrNull(f.observedAt || f.createdAt),
                    collectedAt: parseIsoOrNull(inv.generatedFindings?.generatedAt || f.createdAt),
                    sourceTarget: target,
                    evidenceIds: supportingIds.concat(conflictingIds),
                    originalConfidence: f.confidence ?? null,
                    sources: safeArray(f.sourceModules),
                    transformations: [{ step: "normalize_correlated_finding", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: f.confidence ?? null,
                    originalConfidenceLabel: f.confidenceLabel || null,
                    confidenceSource: "Finding Confidence Engine",
                    validationStatus: f.validationStatus || "Valid",
                    validationTimestamp: inv.generatedFindings?.generatedAt || null,
                    supportingEvidenceIds: supportingIds,
                    conflictingEvidenceIds: conflictingIds,
                    aiAssisted: Boolean(f.aiExplanation),
                    validationExplanation: f.explanation?.summary || null,
                }),
                tags: ["finding", safeString(f.severity, "info").toLowerCase()],
                normalizedAt,
            })
        );
    }

    // 9. Risk Assessments
    const customRisk = safeObject(inv.customRiskAssessment);
    if (customRisk) {
        const overallScore = customRisk.overallScore ?? customRisk.investigationRisk?.score ?? null;
        const riskCategory = safeString(customRisk.riskCategory || customRisk.investigationRisk?.category);
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_risk", `${invId || "none"}:${customRisk.assessedAt || "risk"}`),
                recordType: "risk_assessment",
                investigationId: invId,
                target,
                title: `Risk Assessment${riskCategory ? ` (${riskCategory})` : ""}`,
                summary: overallScore !== null ? `Overall risk score: ${overallScore}` : "Custom risk assessment record",
                payload: {
                    overallScore,
                    riskCategory,
                    assessments: safeArray(customRisk.assessments),
                    summary: customRisk.summary || customRisk.investigationRisk || null,
                    assessedAt: parseIsoOrNull(customRisk.assessedAt),
                },
                rawReference: customRisk,
                provenance: buildProvenance({
                    sourceModule: "Custom Risk Assessment Engine",
                    sourceTool: "Risk Scorer",
                    originalRecordId: `risk:${invId || "none"}`,
                    investigationId: invId,
                    userId,
                    observedAt: parseIsoOrNull(customRisk.assessedAt),
                    collectedAt: parseIsoOrNull(customRisk.assessedAt),
                    sourceTarget: target,
                    transformations: [{ step: "normalize_risk_assessment", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: null,
                    confidenceSource: "Risk Assessment Engine (Independent of Confidence)",
                    validationStatus: safeArray(customRisk.assessments).length > 0 ? "supported" : "pending",
                    validationTimestamp: parseIsoOrNull(customRisk.assessedAt),
                }),
                tags: ["risk", (riskCategory || "unassessed").toLowerCase()],
                normalizedAt,
            })
        );
    }

    // 10. Entities
    const entities = safeArray(inv.osintCorrelation?.entities);
    for (const ent of entities) {
        if (!ent || typeof ent !== "object") continue;
        const entId = safeString(ent.id || stableId("ent", `${ent.type || "Entity"}:${ent.value || ""}`));
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_ent", `${invId || "none"}:${entId}`),
                recordType: "entity",
                investigationId: invId,
                target,
                title: `${safeString(ent.type, "Entity")}: ${safeString(ent.label || ent.value || entId)}`,
                summary: `Normalized OSINT entity (${safeString(ent.category, "OSINT")})`,
                payload: {
                    entityId: entId,
                    type: safeString(ent.type, "Entity"),
                    category: safeString(ent.category, "OSINT"),
                    value: safeString(ent.value || ent.label),
                    attributes: safeObject(ent.attributes) || {},
                    sources: safeArray(ent.sources),
                },
                rawReference: ent,
                provenance: buildProvenance({
                    sourceModule: "OSINT Correlation",
                    sourceTool: "Entity Extractor",
                    originalRecordId: entId,
                    investigationId: invId,
                    userId,
                    observedAt: parseIsoOrNull(ent.observedAt || scanTs),
                    collectedAt: parseIsoOrNull(inv.osintCorrelation?.generatedAt || scanTs),
                    sourceTarget: target,
                    evidenceIds: safeArray(ent.evidences),
                    sources: safeArray(ent.sources),
                    transformations: [{ step: "normalize_entity", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: ent.confidence ?? null,
                    confidenceSource: ent.confidence !== undefined ? "Entity Extractor" : "Unavailable",
                    validationStatus: safeArray(ent.sources).length > 0 ? "supported" : "unverified",
                }),
                tags: ["entity", safeString(ent.type, "entity").toLowerCase()],
                normalizedAt,
            })
        );
    }

    // 11. Evidence (Catalog + Manual Evidence)
    const catalogEv = safeArray(inv.generatedFindings?.evidenceCatalog);
    const manualEv = safeArray(inv.evidence);
    for (const ev of [...catalogEv, ...manualEv]) {
        if (!ev || typeof ev !== "object") continue;
        const evId = safeString(ev.evidenceId || ev.id || ev._id || stableId("ev", ev.title || ev.description || "ev"));
        const isConflicting = ev.verificationStatus === "Conflicting";
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_ev", `${invId || "none"}:${evId}`),
                recordType: "evidence",
                investigationId: invId,
                target,
                title: safeString(ev.title || ev.sourceModule || "Evidence Record"),
                summary: safeString(ev.description || safeArray(ev.evidenceData).join("; ")),
                payload: {
                    evidenceId: evId,
                    sourceModule: safeString(ev.sourceModule || ev.source),
                    sourceType: safeString(ev.sourceType || ev.category),
                    description: safeString(ev.description),
                    evidenceData: safeArray(ev.evidenceData),
                    relatedFindingIds: safeArray(ev.relatedFindingIds || (ev.findingId ? [ev.findingId] : [])),
                    verificationStatus: safeString(ev.verificationStatus || ev.status, "Collected"),
                },
                rawReference: ev,
                provenance: buildProvenance({
                    sourceModule: safeString(ev.sourceModule || ev.source || "Evidence Management"),
                    sourceTool: safeString(ev.discoveredBy || "Evidence Collector"),
                    originalRecordId: evId,
                    investigationId: invId,
                    userId,
                    observedAt: parseIsoOrNull(ev.observedAt),
                    collectedAt: parseIsoOrNull(ev.collectedAt),
                    sourceTarget: safeString(ev.originalReference || target),
                    evidenceIds: [evId],
                    originalConfidence: ev.confidence ?? null,
                    transformations: [{ step: "normalize_evidence", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: ev.confidence ?? null,
                    confidenceSource: ev.confidence !== undefined ? "Evidence Provenance" : "Unavailable",
                    validationStatus: isConflicting ? "contradicted" : "supported",
                    validationTimestamp: parseIsoOrNull(ev.collectedAt),
                    supportingEvidenceIds: isConflicting ? [] : [evId],
                    conflictingEvidenceIds: isConflicting ? [evId] : [],
                }),
                tags: ["evidence", isConflicting ? "conflicting" : "supporting"],
                normalizedAt,
            })
        );
    }

    // 12. Investigation Events (reusing Phase 4 Timeline Service)
    const timeline = buildInvestigationTimeline(inv, {});
    for (const evt of safeArray(timeline.events)) {
        if (!evt || typeof evt !== "object") continue;
        pushRecord(
            createEnvelope({
                recordId: stableId("norm_evt", `${invId || "none"}:${evt.id}`),
                recordType: "event",
                investigationId: invId,
                target,
                title: evt.title,
                summary: evt.description,
                payload: {
                    eventId: evt.id,
                    category: evt.category,
                    timestamp: evt.timestamp,
                    timestampKind: evt.timestampKind,
                    timestampAvailable: evt.timestampAvailable,
                    relatedEntity: evt.relatedEntity,
                    relatedFindingId: evt.relatedFindingId,
                    evidenceId: evt.evidenceId,
                },
                rawReference: evt,
                provenance: buildProvenance({
                    sourceModule: evt.sourceModule,
                    sourceTool: "Investigation Timeline",
                    originalRecordId: evt.id,
                    investigationId: invId,
                    userId,
                    observedAt: evt.timestampKind === "Event Occurrence" ? evt.timestamp : null,
                    collectedAt: evt.timestampKind !== "Event Occurrence" ? evt.timestamp : null,
                    sourceTarget: evt.relatedEntity || target,
                    evidenceIds: evt.evidenceId ? [evt.evidenceId] : [],
                    transformations: [{ step: "normalize_timeline_event", module: "intelligenceNormalizer", timestamp: normalizedAt }],
                }),
                confidenceValidation: buildConfidenceValidationMetadata({
                    originalConfidenceScore: null,
                    confidenceSource: "Timeline Event Record",
                    validationStatus: evt.timestampAvailable ? "supported" : "inconclusive",
                    validationTimestamp: evt.timestamp,
                }),
                tags: ["event", safeString(evt.category, "general").toLowerCase()],
                normalizedAt,
            })
        );
    }

    const byType = {};
    for (const r of records) {
        byType[r.recordType] = (byType[r.recordType] || 0) + 1;
    }

    return {
        investigationId: invId,
        target,
        totalRecords: records.length,
        supportedRecordTypes: SUPPORTED_RECORD_TYPES,
        countsByType: byType,
        records,
        normalizedAt,
    };
}

module.exports = {
    SUPPORTED_RECORD_TYPES,
    normalizeInvestigationIntelligence,
};
