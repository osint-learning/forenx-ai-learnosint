const { normalizeInvestigationIntelligence } = require("../intelligenceNormalizer");
const { getTechniqueById } = require("./mitreKnowledgeBaseService");

/**
 * Curated deterministic mapping rules connecting OSINT findings/observations
 * to defensible Enterprise ATT&CK techniques. Every rule explicitly records
 * exposure vs. adversary-activity boundaries and missing prerequisites.
 */
const BEHAVIOURAL_MAPPING_RULES = [
    {
        ruleId: "mitre_rule_dns_recon",
        techniqueId: "T1590.002",
        tacticId: "TA0043",
        behaviourCategory: "Infrastructure Exposure / Recon Surface",
        relevanceScore: 78,
        match: (rec) => {
            const hay = `${rec.title || ""} ${rec.summary || ""} ${rec.payload?.category || ""}`.toLowerCase();
            return (
                rec.recordType === "dns_analysis" ||
                (rec.recordType === "finding" && /\b(dns|nameserver|spf|dmarc|mx record|zone)\b/.test(hay))
            );
        },
        observedTemplate: (rec) => `DNS records or DNS configuration observations recorded in "${rec.title}".`,
        inferredTemplate: () => "Publicly queryable DNS records enable external reconnaissance of mail and DNS infrastructure (T1590.002).",
        prerequisites: ["Publicly resolvable DNS records", "Evidence of external DNS enumeration activity to confirm adversary use"],
        missingEvidence: ["Authoritative DNS query logs showing automated enumeration or targeting"],
    },
    {
        ruleId: "mitre_rule_ip_recon",
        techniqueId: "T1590.005",
        tacticId: "TA0043",
        behaviourCategory: "Infrastructure Exposure / Recon Surface",
        relevanceScore: 74,
        match: (rec) => {
            const hay = `${rec.title || ""} ${rec.summary || ""}`.toLowerCase();
            return (
                (rec.recordType === "domain_recon" && Array.isArray(rec.payload?.ipAddresses) && rec.payload.ipAddresses.length > 0) ||
                (rec.recordType === "finding" && /\b(ip address|ip exposure|origin ip|hosting)\b/.test(hay))
            );
        },
        observedTemplate: (rec) => `IP address resolution or exposure noted in "${rec.title}".`,
        inferredTemplate: () => "Exposed IP ranges can be collected by adversaries during target network mapping (T1590.005).",
        prerequisites: ["Public IP resolution", "External reconnaissance telemetry"],
        missingEvidence: ["Network flow or firewall logs showing adversary IP scanning/enumeration"],
    },
    {
        ruleId: "mitre_rule_tech_disclosure",
        techniqueId: "T1592.002",
        tacticId: "TA0043",
        behaviourCategory: "Information Disclosure / Recon Surface",
        relevanceScore: 80,
        match: (rec) => {
            const hay = `${rec.title || ""} ${rec.summary || ""} ${rec.payload?.category || ""}`.toLowerCase();
            return (
                rec.recordType === "technology" ||
                (rec.recordType === "finding" && /\b(server banner|version disclosure|technology|x-powered-by|fingerprint|software)\b/.test(hay))
            );
        },
        observedTemplate: (rec) => `Software/technology stack metadata observed in "${rec.title}".`,
        inferredTemplate: () => "Exposed server/framework banners allow adversaries to fingerprint host software (T1592.002) for follow-on targeting.",
        prerequisites: ["HTTP response headers or HTML fingerprints exposing software details"],
        missingEvidence: ["Web access logs showing targeted fingerprinting or exploit probing against disclosed versions"],
    },
    {
        ruleId: "mitre_rule_cert_exposure",
        techniqueId: "T1596.003",
        tacticId: "TA0043",
        behaviourCategory: "Infrastructure Exposure / Recon Surface",
        relevanceScore: 76,
        match: (rec) => {
            const hay = `${rec.title || ""} ${rec.summary || ""}`.toLowerCase();
            return (
                rec.recordType === "ssl_tls" ||
                (rec.recordType === "finding" && /\b(certificate|ssl|tls|san|ct log|certificate transparency)\b/.test(hay))
            );
        },
        observedTemplate: (rec) => `SSL/TLS certificate attributes recorded in "${rec.title}".`,
        inferredTemplate: () => "Public certificate transparency and TLS endpoints expose hostnames/SANs searchable via open technical databases (T1596.003).",
        prerequisites: ["Publicly issued X.509 certificate", "Adversary CT-log query activity"],
        missingEvidence: ["Confirmed adversary reconnaissance correlation against discovered SANs"],
    },
    {
        ruleId: "mitre_rule_public_app_exposure",
        techniqueId: "T1190",
        tacticId: "TA0001",
        behaviourCategory: "Vulnerability / Misconfiguration Exposure",
        relevanceScore: 82,
        match: (rec) => {
            if (rec.recordType !== "finding") return false;
            const hay = `${rec.title || ""} ${rec.summary || ""} ${rec.payload?.category || ""}`.toLowerCase();
            return /\b(csp|content-security-policy|xss|sql|rce|cve|vulnerability|missing.*header|hsts|strict-transport-security|clickjacking|x-frame-options)\b/.test(hay);
        },
        observedTemplate: (rec) => `Public-facing web application control gap or weakness observed: "${rec.title}".`,
        inferredTemplate: () => "Missing transport/browser security controls or public-facing weaknesses increase exposure to T1190 exploitation attempts, though exposure alone does not prove active exploitation.",
        prerequisites: ["Publicly reachable application endpoint", "Exploitable weakness and adversary exploit payload"],
        missingEvidence: ["WAF/application logs or IDS alerts showing exploitation attempts"],
    },
    {
        ruleId: "mitre_rule_external_service",
        techniqueId: "T1133",
        tacticId: "TA0001",
        behaviourCategory: "Exposed Service Surface",
        relevanceScore: 79,
        match: (rec) => {
            if (rec.recordType !== "finding") return false;
            const hay = `${rec.title || ""} ${rec.summary || ""} ${rec.payload?.category || ""}`.toLowerCase();
            return /\b(ssh|rdp|vpn|ftp|telnet|remote|port 22|port 3389|admin panel|login portal)\b/.test(hay);
        },
        observedTemplate: (rec) => `External remote or administrative service exposure noted in "${rec.title}".`,
        inferredTemplate: () => "Exposed remote access services could be targeted under T1133, though service presence alone is not proof of unauthorized access.",
        prerequisites: ["Exposed remote authentication service", "Authentication/session telemetry"],
        missingEvidence: ["Authentication logs showing brute-force, credential stuffing, or unauthorized logins"],
    },
    {
        ruleId: "mitre_rule_service_discovery",
        techniqueId: "T1046",
        tacticId: "TA0007",
        behaviourCategory: "Network Service Exposure",
        relevanceScore: 75,
        match: (rec) => {
            if (rec.recordType !== "finding") return false;
            const hay = `${rec.title || ""} ${rec.summary || ""} ${rec.payload?.category || ""}`.toLowerCase();
            return /\b(open port|port scan|exposed service|listening service|nmap)\b/.test(hay);
        },
        observedTemplate: (rec) => `Exposed network service or open port observation in "${rec.title}".`,
        inferredTemplate: () => "Open network services are enumerable via Network Service Discovery (T1046).",
        prerequisites: ["Reachable listening ports"],
        missingEvidence: ["Inbound scan telemetry from external hosts"],
    },
];

function extractEvidenceIdsFromRecord(rec) {
    const ids = new Set(Array.isArray(rec?.provenance?.evidenceIds) ? rec.provenance.evidenceIds : []);
    for (const ev of Array.isArray(rec?.payload?.linkedEvidence) ? rec.payload.linkedEvidence : []) {
        if (ev?.evidenceId) ids.add(ev.evidenceId);
    }
    if (rec?.recordType === "evidence" && rec?.payload?.evidenceId) {
        ids.add(rec.payload.evidenceId);
    }
    return Array.from(ids);
}

/**
 * Deterministically analyze normalized ForenX records to identify defensible
 * MITRE ATT&CK candidate mappings without inventing adversary activity.
 */
function analyzeFindingsForMitre(investigation = {}, options = {}) {
    const normalized = options.normalized || normalizeInvestigationIntelligence(investigation);
    const records = (normalized.records || []).filter((r) =>
        ["finding", "dns_analysis", "domain_recon", "ssl_tls", "technology", "security_headers"].includes(r.recordType)
    );

    const candidatesByTechnique = new Map();
    const unmappedFindings = [];

    for (const rec of records) {
        let matchedAny = false;
        for (const rule of BEHAVIOURAL_MAPPING_RULES) {
            if (!rule.match(rec)) continue;
            const tech = getTechniqueById(rule.techniqueId);
            if (!tech) continue;

            matchedAny = true;
            if (!candidatesByTechnique.has(tech.techniqueId)) {
                candidatesByTechnique.set(tech.techniqueId, {
                    techniqueId: tech.techniqueId,
                    techniqueName: tech.name,
                    parentTechniqueId: tech.parentTechniqueId || null,
                    tacticId: rule.tacticId,
                    tacticName: tech.tactics[0]?.name || "Reconnaissance",
                    behaviourCategory: rule.behaviourCategory,
                    behaviouralRelevanceScore: rule.relevanceScore,
                    findingRefs: [],
                    evidenceIds: new Set(),
                    observedBehaviours: [],
                    inferredBehaviours: new Set(),
                    prerequisites: new Set(rule.prerequisites),
                    missingEvidence: new Set(rule.missingEvidence),
                    ruleIds: new Set(),
                });
            }

            const entry = candidatesByTechnique.get(tech.techniqueId);
            entry.ruleIds.add(rule.ruleId);
            entry.findingRefs.push({
                recordId: rec.recordId,
                findingId: rec.payload?.findingId || rec.provenance?.originalRecordId || rec.recordId,
                recordType: rec.recordType,
                title: rec.title,
                severity: rec.payload?.severity || null,
                confidence: rec.confidenceValidation?.originalConfidenceScore ?? null,
                sourceModule: rec.provenance?.sourceModule || rec.recordType,
            });
            for (const eid of extractEvidenceIdsFromRecord(rec)) {
                entry.evidenceIds.add(eid);
            }
            entry.observedBehaviours.push(rule.observedTemplate(rec));
            entry.inferredBehaviours.add(rule.inferredTemplate(rec));
        }

        if (!matchedAny && rec.recordType === "finding") {
            unmappedFindings.push({
                recordId: rec.recordId,
                title: rec.title,
                reason: "No defensible behavioural relationship to an Enterprise ATT&CK technique in the current knowledge base.",
            });
        }
    }

    const candidates = Array.from(candidatesByTechnique.values()).map((c) => ({
        techniqueId: c.techniqueId,
        techniqueName: c.techniqueName,
        parentTechniqueId: c.parentTechniqueId,
        tacticId: c.tacticId,
        tacticName: c.tacticName,
        behaviourCategory: c.behaviourCategory,
        behaviouralRelevanceScore: c.behaviouralRelevanceScore,
        supportingFindings: c.findingRefs,
        supportingEvidenceIds: Array.from(c.evidenceIds),
        observedBehaviour: Array.from(new Set(c.observedBehaviours)).join(" "),
        inferredBehaviour: Array.from(c.inferredBehaviours).join(" "),
        prerequisites: Array.from(c.prerequisites),
        missingEvidence: Array.from(c.missingEvidence),
        ruleIds: Array.from(c.ruleIds),
        sourceType: "deterministic",
        adversaryActivityConfirmed: false,
    }));

    return {
        investigationId: normalized.investigationId,
        target: normalized.target,
        candidates,
        unmappedFindings,
    };
}

module.exports = {
    BEHAVIOURAL_MAPPING_RULES,
    analyzeFindingsForMitre,
};
