const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { parseIsoOrNull } = require("../provenanceService");

function compareObservationTimestamps(tsA, tsB) {
    const isoA = parseIsoOrNull(tsA);
    const isoB = parseIsoOrNull(tsB);
    if (!isoA || !isoB) {
        return {
            bothAvailable: false,
            temporalDifferenceDetected: false,
            timeDeltaMs: null,
            timestampA: isoA,
            timestampB: isoB,
        };
    }
    const delta = Math.abs(Date.parse(isoA) - Date.parse(isoB));
    return {
        bothAvailable: true,
        temporalDifferenceDetected: delta > 60 * 1000,
        timeDeltaMs: delta,
        timestampA: isoA,
        timestampB: isoB,
    };
}

/**
 * Detect attribute contradictions across multi-tool normalized records,
 * distinguishing genuine contradictions from temporal observation differences.
 */
function detectContradictions(normalizedRecords = []) {
    const records = Array.isArray(normalizedRecords) ? normalizedRecords : [];
    const contradictions = [];

    const addContradiction = ({
        attribute,
        recordA,
        recordB,
        observationA,
        observationB,
        explanation,
        resolutionEvidenceNeeded,
    }) => {
        const tsInfo = compareObservationTimestamps(
            recordA?.provenance?.observedAt || recordA?.provenance?.collectedAt,
            recordB?.provenance?.observedAt || recordB?.provenance?.collectedAt
        );

        let validationStatus = "Contradicted";
        let temporalNote = "Observations occurred within the same window or represent a direct conflict.";
        if (!tsInfo.bothAvailable) {
            validationStatus = "Inconclusive";
            temporalNote = "One or both observation timestamps are unavailable; cannot rule out temporal change.";
        } else if (tsInfo.temporalDifferenceDetected) {
            validationStatus = "Pending Review";
            temporalNote = `Observations occurred at different times (${tsInfo.timestampA} vs ${tsInfo.timestampB}); difference may reflect target state change over time.`;
        }

        const key = `${attribute}:${recordA?.recordId || "a"}:${recordB?.recordId || "b"}`;
        contradictions.push({
            contradictionId: stableId("cnt", key),
            attribute,
            validationStatus,
            recordAId: recordA?.recordId || null,
            recordBId: recordB?.recordId || null,
            sourceA: recordA?.provenance?.sourceModule || recordA?.recordType || "Unknown",
            sourceB: recordB?.provenance?.sourceModule || recordB?.recordType || "Unknown",
            observationA,
            observationB,
            timestamps: tsInfo,
            temporalNote,
            explanation,
            resolutionEvidenceNeeded,
            requiresAnalystReview: true,
        });
    };

    // 1. Domain Recon IPs vs DNS Analysis IPs
    const domainRec = records.find((r) => r.recordType === "domain_recon");
    const dnsRec = records.find((r) => r.recordType === "dns_analysis");
    if (domainRec && dnsRec) {
        const domIps = new Set((domainRec.payload?.ipAddresses || []).map((x) => String(x).trim()).filter(Boolean));
        const dnsIps = new Set([...(dnsRec.payload?.a || []), ...(dnsRec.payload?.aaaa || [])].map((x) => String(x).trim()).filter(Boolean));
        if (domIps.size > 0 && dnsIps.size > 0) {
            const overlap = Array.from(domIps).filter((ip) => dnsIps.has(ip));
            if (overlap.length === 0) {
                addContradiction({
                    attribute: "DNS IP Resolution",
                    recordA: domainRec,
                    recordB: dnsRec,
                    observationA: Array.from(domIps),
                    observationB: Array.from(dnsIps),
                    explanation: "Domain reconnaissance and DNS analysis recorded disjoint IP addresses.",
                    resolutionEvidenceNeeded: "Fresh DNS A/AAAA resolution and TTL/CDN check to confirm whether round-robin DNS or temporal rotation occurred.",
                });
            }
        }
    }

    // 2. Domain/Headers Server Banner vs Technology Detection
    const hdrRec = records.find((r) => r.recordType === "security_headers");
    const techRec = records.find((r) => r.recordType === "technology");
    if (hdrRec?.payload?.server && techRec && Array.isArray(techRec.payload?.technologies) && techRec.payload.technologies.length > 0) {
        const banner = String(hdrRec.payload.server).toLowerCase();
        const techNames = techRec.payload.technologies.map((t) => String(typeof t === "object" ? (t.name || t.tech) : t).toLowerCase());
        const conflicts = [
            ["nginx", "apache"],
            ["apache", "microsoft-iis"],
            ["nginx", "microsoft-iis"],
        ];
        for (const [a, b] of conflicts) {
            if ((banner.includes(a) && techNames.some((t) => t.includes(b))) || (banner.includes(b) && techNames.some((t) => t.includes(a)))) {
                addContradiction({
                    attribute: "Web Server Technology Fingerprint",
                    recordA: hdrRec,
                    recordB: techRec,
                    observationA: hdrRec.payload.server,
                    observationB: techNames,
                    explanation: "HTTP Server header banner and technology fingerprint detector report differing web server software.",
                    resolutionEvidenceNeeded: "Inspect raw HTTP response headers, reverse-proxy/CDN layers, and TLS/favicon fingerprints.",
                });
            }
        }
    }

    // 3. SSL/TLS validity vs Findings claiming expired/invalid SSL
    const sslRec = records.find((r) => r.recordType === "ssl_tls");
    const findingRecs = records.filter((r) => r.recordType === "finding");
    if (sslRec && sslRec.payload?.valid === true && sslRec.payload?.expired === false) {
        for (const f of findingRecs) {
            const title = String(f.title || "").toLowerCase();
            if (title.includes("expired ssl") || title.includes("expired certificate") || title.includes("invalid ssl")) {
                addContradiction({
                    attribute: "SSL/TLS Certificate Validity",
                    recordA: sslRec,
                    recordB: f,
                    observationA: { valid: sslRec.payload.valid, expired: sslRec.payload.expired, validTo: sslRec.payload.validTo },
                    observationB: f.title,
                    explanation: "SSL/TLS record indicates a valid non-expired certificate while a finding reports an expired or invalid certificate.",
                    resolutionEvidenceNeeded: "Compare certificate serial numbers, port/SNI endpoints, and certificate renewal timestamps.",
                });
            }
        }
    }

    // 4. Explicit conflicting evidence attached to findings or evidence records
    const conflictingEv = records.filter(
        (r) => r.recordType === "evidence" && r.confidenceValidation?.validationStatus === "contradicted"
    );
    for (const ev of conflictingEv) {
        addContradiction({
            attribute: "Evidence Verification Conflict",
            recordA: ev,
            recordB: ev,
            observationA: ev.title,
            observationB: ev.summary || "Marked Conflicting in evidence validation",
            explanation: `Evidence record "${ev.title}" is flagged as conflicting with existing findings.`,
            resolutionEvidenceNeeded: "Additional independent verification from a primary OSINT source.",
        });
    }

    return contradictions;
}

module.exports = {
    compareObservationTimestamps,
    detectContradictions,
};
