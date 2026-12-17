const { stableId, normalizeDomain, normalizeIp } = require("../../investigation/correlation/entityNormalizer");
const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");

const ATTRIBUTE_STOPWORDS = new Set(["the", "and", "for", "with", "from", "that", "this", "missing", "detected", "found", "none", "null"]);

function extractIndicatorsFromRecord(record) {
    const indicators = new Set();
    const p = record?.payload || {};
    const add = (prefix, val) => {
        if (!val) return;
        const s = String(val).trim().toLowerCase();
        if (!s || s.length < 2 || ATTRIBUTE_STOPWORDS.has(s)) return;
        indicators.add(`${prefix}:${s}`);
    };

    if (record.recordType === "domain_recon") {
        if (normalizeDomain(p.domain)) add("domain", normalizeDomain(p.domain));
        for (const ip of Array.isArray(p.ipAddresses) ? p.ipAddresses : []) {
            const norm = normalizeIp(ip);
            if (norm) add("ip", norm.ip);
        }
        for (const sub of Array.isArray(p.subdomains) ? p.subdomains : []) {
            if (normalizeDomain(sub)) add("domain", normalizeDomain(sub));
        }
        if (p.server) add("tech", p.server);
    } else if (record.recordType === "dns_analysis") {
        for (const ip of [...(Array.isArray(p.a) ? p.a : []), ...(Array.isArray(p.aaaa) ? p.aaaa : [])]) {
            const norm = normalizeIp(ip);
            if (norm) add("ip", norm.ip);
        }
        for (const ns of Array.isArray(p.ns) ? p.ns : []) add("ns", ns);
        for (const mx of Array.isArray(p.mx) ? p.mx : []) {
            add("mx", typeof mx === "object" ? mx.exchange : mx);
        }
    } else if (record.recordType === "ssl_tls") {
        const subj = typeof p.subject === "object" ? (p.subject?.CN || p.subject?.O) : p.subject;
        const iss = typeof p.issuer === "object" ? (p.issuer?.O || p.issuer?.CN) : p.issuer;
        if (subj && normalizeDomain(subj)) add("domain", normalizeDomain(subj));
        if (iss) add("ssl_issuer", iss);
    } else if (record.recordType === "security_headers") {
        if (p.server) add("tech", p.server);
        for (const hf of Array.isArray(p.findings) ? p.findings : []) {
            if (hf?.header) add("header", hf.header);
        }
    } else if (record.recordType === "technology") {
        for (const t of Array.isArray(p.technologies) ? p.technologies : []) {
            add("tech", typeof t === "object" ? (t.name || t.tech) : t);
        }
    } else if (record.recordType === "finding") {
        for (const eid of Array.isArray(p.relatedEntityIds) ? p.relatedEntityIds : []) add("entity_ref", eid);
        for (const ev of Array.isArray(p.linkedEvidence) ? p.linkedEvidence : []) {
            if (ev?.evidenceId) add("evidence_ref", ev.evidenceId);
            if (ev?.description) {
                const tokens = String(ev.description).toLowerCase().match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
                for (const tok of tokens) add("text_ind", tok);
            }
        }
        if (p.category) add("category", p.category);
    } else if (record.recordType === "entity") {
        add("entity_ref", p.entityId || record.provenance?.originalRecordId);
        if (p.value) add("entity_val", p.value);
    } else if (record.recordType === "evidence") {
        add("evidence_ref", p.evidenceId || record.provenance?.originalRecordId);
        for (const fid of Array.isArray(p.relatedFindingIds) ? p.relatedFindingIds : []) add("finding_ref", fid);
    }

    // Also include explicit evidenceIds from provenance
    for (const evId of Array.isArray(record.provenance?.evidenceIds) ? record.provenance.evidenceIds : []) {
        add("evidence_ref", evId);
    }

    return Array.from(indicators);
}

/**
 * Analyze normalized intelligence records across different OSINT tools
 * to identify shared indicators and contextual cross-tool links.
 */
function analyzeCrossToolRecords(investigation = {}, options = {}) {
    const normalized = options.normalized || normalizeInvestigationIntelligence(investigation);
    const records = (normalized.records || []).filter((r) => r.recordType !== "risk_assessment");

    const enriched = records.map((rec) => ({
        record: rec,
        sourceTool: rec.provenance?.sourceTool || rec.provenance?.sourceModule || rec.recordType,
        sourceModule: rec.provenance?.sourceModule || rec.recordType,
        indicators: extractIndicatorsFromRecord(rec),
    }));

    const candidatePairs = [];
    const seenPairs = new Set();

    for (let i = 0; i < enriched.length; i++) {
        for (let j = i + 1; j < enriched.length; j++) {
            const a = enriched[i];
            const b = enriched[j];

            // Require different source tools or modules for cross-tool correlation
            if (a.sourceTool === b.sourceTool && a.record.recordType === b.record.recordType) {
                continue;
            }

            const setB = new Set(b.indicators);
            const sharedIndicators = a.indicators.filter((ind) => setB.has(ind));

            // Check explicit finding<->evidence or entity<->finding references
            const aRefB =
                (a.record.recordType === "finding" && b.record.recordType === "evidence" &&
                    Array.isArray(a.record.payload?.linkedEvidence) &&
                    a.record.payload.linkedEvidence.some((e) => e?.evidenceId === b.record.payload?.evidenceId)) ||
                (b.record.recordType === "finding" && a.record.recordType === "evidence" &&
                    Array.isArray(b.record.payload?.linkedEvidence) &&
                    b.record.payload.linkedEvidence.some((e) => e?.evidenceId === a.record.payload?.evidenceId));

            if (sharedIndicators.length === 0 && !aRefB) {
                continue;
            }

            const pairIds = [a.record.recordId, b.record.recordId].sort();
            const pairKey = `${pairIds[0]}::${pairIds[1]}`;
            if (seenPairs.has(pairKey)) continue;
            seenPairs.add(pairKey);

            candidatePairs.push({
                pairId: stableId("xtc", pairKey),
                recordA: a.record,
                recordB: b.record,
                sourceTools: Array.from(new Set([a.sourceTool, b.sourceTool])),
                sourceModules: Array.from(new Set([a.sourceModule, b.sourceModule])),
                sharedIndicators,
                explicitReferenceLink: aRefB,
                correlationKind: aRefB ? "Contextual Evidence Link" : "Shared Indicator",
                attributionDisclaimer: "Shared technical indicators or infrastructure do not by themselves establish common ownership, malicious intent, or attribution.",
            });
        }
    }

    return {
        investigationId: normalized.investigationId,
        totalNormalizedRecords: records.length,
        candidatePairs,
    };
}

module.exports = {
    extractIndicatorsFromRecord,
    analyzeCrossToolRecords,
};
