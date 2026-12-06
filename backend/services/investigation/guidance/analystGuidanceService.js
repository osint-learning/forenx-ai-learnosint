const { sanitizeUntrustedText } = require("./investigationPathService");

const ANALYST_RULE_TEMPLATES = {
    collect_recon: {
        technicalReasoning:
            "Baseline passive OSINT collection (WHOIS/RDAP, DNS zone records A/AAAA/MX/TXT/NS, TLS X.509 metadata, HTTP response headers) establishes primary infrastructure provenance before graph correlation.",
        recommendedTool: "whois / dig / crt.sh / curl -I",
        parameters: "dig +short <target> A AAAA MX TXT NS; curl -sIL --max-time 10 https://<target>",
        expectedOutput:
            "Authoritative nameservers, mail exchangers, SPF/DMARC TXT policies, SAN certificate hostnames, and HTTP security header posture.",
        technicalInterpretation:
            "Cross-verify DNS CNAME/A chains against TLS SAN entries and server headers to distinguish origin infrastructure from CDN/WAF edges.",
        falsePositivesAndLimitations:
            "Shared hosting, CDN reverse proxies, and cached WHOIS/RDAP records can mask origin IPs or reflect stale ownership.",
        activityClassification: "passive_or_low_footprint",
    },
    run_osint_correlation: {
        technicalReasoning:
            "Deterministic entity extraction and relationship graph construction normalizes domains, subdomains, IPs, emails, ASN/registrar attributes, and technology fingerprints into typed graph edges.",
        recommendedTool: "OSINT Correlation Engine",
        parameters: "POST /api/investigations/:id/correlate (deterministic entity + relationship extraction)",
        expectedOutput:
            "Normalized entity inventory with provenance sources, direct vs. inferred relationship edges, and initial correlation scores.",
        technicalInterpretation:
            "Inspect degree centrality and shared infrastructure clusters (shared MX/NS/IP/TLS SAN) to isolate high-value pivots.",
        falsePositivesAndLimitations:
            "Inferred edges (e.g., co-hosted IP or pattern-matched subdomain) do not prove shared administrative control without independent corroboration.",
        activityClassification: "passive",
    },
    review_inferred_relationships: {
        technicalReasoning:
            "Unreviewed inferred relationships introduce unverified assumptions into attack-surface chaining and downstream risk hypotheses.",
        recommendedTool: "Investigation Relationships",
        parameters: "Filter: directObservation=false & reviewStatus=unreviewed",
        expectedOutput:
            "Analyst disposition (verified / rejected / needs_more_evidence) with supporting or conflicting evidence notes per inferred edge.",
        technicalInterpretation:
            "Corroborate inferred links using independent DNS, certificate transparency, or WHOIS provenance before treating them as confirmed pivot paths.",
        falsePositivesAndLimitations:
            "Multi-tenant cloud IPs and SaaS mail relays frequently generate coincidental co-location edges.",
        activityClassification: "passive",
    },
    generate_findings: {
        technicalReasoning:
            "Transforms correlated OSINT entities and recon anomalies into deduplicated, confidence-scored findings with explicit evidence references.",
        recommendedTool: "Correlated Findings Engine",
        parameters: "POST /api/investigations/:id/generate-findings",
        expectedOutput:
            "Deduplicated findings with severity, deterministic confidence breakdown, validation status, and linked evidence IDs.",
        technicalInterpretation:
            "Evaluate confidenceBreakdown (evidence count, source diversity, direct observation ratio) rather than treating severity labels in isolation.",
        falsePositivesAndLimitations:
            "Automated correlation rules surface candidate exposures; passive header or banner observations do not confirm exploitability.",
        activityClassification: "passive",
    },
    resolve_evidence_gaps: {
        technicalReasoning:
            "Missing or broken evidence references degrade finding auditability and invalidate downstream risk defensibility.",
        recommendedTool: "Linked Evidence & Validation",
        parameters: "Inspect evidenceValidation.missingReferenceCount & brokenReferenceCount",
        expectedOutput:
            "Re-linked valid evidence records or downgraded/flagged findings where source artifacts are unavailable.",
        technicalInterpretation:
            "Verify every high/critical finding traces cleanly to immutable recon or correlation artifacts.",
        falsePositivesAndLimitations:
            "Findings with broken references should be treated as unverified hypotheses until re-anchored to raw evidence.",
        activityClassification: "passive",
    },
    resolve_conflicting_evidence: {
        technicalReasoning:
            "Conflicting evidence indicates contradictory observations across OSINT sources (e.g., mismatched DNS/TLS/header signals or stale vs. live records).",
        recommendedTool: "Linked Evidence & Relationships",
        parameters: "Inspect evidenceValidation.conflictingEvidenceCount & conflictingEvidence arrays",
        expectedOutput:
            "Root-cause reconciliation of contradictory signals (propagation delay, split-horizon DNS, CDN edge variance, or stale cache).",
        technicalInterpretation:
            "Weight timestamped, direct authoritative observations above cached or third-party aggregator records.",
        falsePositivesAndLimitations:
            "Anycast/CDN routing and DNS TTL propagation naturally produce transient discrepancies across vantage points.",
        activityClassification: "passive",
    },
    verify_low_confidence_findings: {
        technicalReasoning:
            "Findings below 40% confidence rely on single-source or inferred signals and require corroboration before escalation.",
        recommendedTool: "Correlated Findings",
        parameters: "Filter findings where confidence < 40%",
        expectedOutput:
            "Corroborating secondary evidence or documented analyst caveat explaining why confidence remains bounded.",
        technicalInterpretation:
            "Check whether low confidence stems from single-source observation, indirect inference, or missing validation checks.",
        falsePositivesAndLimitations:
            "Banner-only version hints and heuristic subdomain matches have elevated false-positive rates.",
        activityClassification: "passive",
    },
    inspect_attack_surface: {
        technicalReasoning:
            "Maps exposed entry points, service/technology clusters, and trust boundaries across the Attack Surface Map and Investigation Graph.",
        recommendedTool: "Attack Surface Map & Investigation Graph",
        parameters: "Inspect high/critical exposure nodes, edge connectivity, and timeline progression",
        expectedOutput:
            "Prioritized exposure surface inventory distinguishing externally reachable services from informational metadata.",
        technicalInterpretation:
            "Focus on externally exposed administrative interfaces, unencrypted endpoints, and misconfigured edge headers.",
        falsePositivesAndLimitations:
            "Passive surface mapping reflects observable metadata; port/service reachability behind firewalls cannot be confirmed passively.",
        activityClassification: "passive",
    },
    run_risk_assessment: {
        technicalReasoning:
            "Computes deterministic composite risk scores from validated findings, confidence weights, and exposure context.",
        recommendedTool: "Custom Risk Scoring Engine",
        parameters: "POST /api/investigations/:id/assess-risk",
        expectedOutput:
            "Overall risk score, severity distribution, and factorized risk breakdown anchored to persisted findings.",
        technicalInterpretation:
            "Audit whether risk drivers are backed by high-confidence direct observations or unverified/conflicting findings.",
        falsePositivesAndLimitations:
            "Risk scoring reflects externally observed OSINT posture and does not incorporate internal compensating controls.",
        activityClassification: "passive",
    },
};

function buildAnalystStepGuidance(step = {}, snapshotSummary = {}) {
    const template = ANALYST_RULE_TEMPLATES[step.ruleKey] || {};
    const entities = Number(snapshotSummary.entityCount || 0);
    const rels = Number(snapshotSummary.relCount || 0);
    const unreviewed = Number(snapshotSummary.unreviewedInferred || 0);
    const findings = Number(snapshotSummary.findingCount || 0);
    const missingRefs = Number(snapshotSummary.missingRefs || 0);
    const conflictingEv = Number(snapshotSummary.conflictingEv || 0);
    const hasRisk = Boolean(snapshotSummary.hasRisk);

    return {
        technicalReasoning:
            template.technicalReasoning ||
            step.rationale ||
            "Deterministic workflow step derived from persisted investigation state.",
        entityRelationshipContext: `${entities} correlated entities, ${rels} relationships (${unreviewed} unreviewed inferred).`,
        evidenceProvenance: `Missing/broken refs: ${missingRefs}; conflicting evidence flags: ${conflictingEv}.`,
        confidenceAndRiskContext: `Persisted findings: ${findings}; risk assessment computed: ${hasRisk ? "yes" : "no"}.`,
        limitationsAndValidation:
            template.falsePositivesAndLimitations ||
            "Guidance prioritizes investigation actions and does not mutate findings, confidence scores, or risk ratings.",
        advancedToolGuidance: {
            recommendedTool: template.recommendedTool || step.targetTool || step.targetModule || "Investigation Workspace",
            parameters: template.parameters || "Review persisted artifacts in the target module",
            expectedOutput: template.expectedOutput || step.expectedValue || "Corroborated OSINT evidence",
            technicalInterpretation:
                template.technicalInterpretation ||
                "Cross-check primary observations against independent OSINT provenance before concluding.",
            falsePositivesAndLimitations:
                template.falsePositivesAndLimitations ||
                "Verify source freshness, CDN/proxy masking, and multi-tenant infrastructure ambiguity.",
            activityClassification: template.activityClassification || "passive",
            authorizationRequirement:
                template.activityClassification && template.activityClassification !== "passive"
                    ? "Confirm target authorization and scope rules before any direct HTTP/network probing."
                    : "Passive OSINT / local state analysis; still verify scope compliance.",
            autoExecuted: false,
        },
    };
}

function interpretFindingForAnalyst(finding = {}) {
    const exp = finding.explanation || {};
    const breakdown = finding.confidenceBreakdown || {};
    const refs = Array.isArray(finding.evidenceReferences) ? finding.evidenceReferences : [];

    return {
        findingId: finding.findingId || null,
        title: finding.title || "Correlated Finding",
        severity: finding.severity || "Unknown",
        confidence: typeof finding.confidence === "number" ? finding.confidence : null,
        directObservation: breakdown.directObservation !== false,
        evidenceReferenceCount: refs.length,
        technicalSummary: exp.findingSummary || finding.description || "No technical summary recorded.",
        securitySignificance: exp.securitySignificance || "Evaluates externally observable exposure or configuration.",
        falsePositiveConsiderations:
            exp.falsePositiveConsiderations ||
            "Confirm authoritative provenance and rule out CDN/shared-hosting artifacts.",
        validationStatus: finding.validationStatus || "unvalidated",
    };
}

function explainCommandForAnalyst({ toolName = "", command = "" }) {
    const cleanTool = sanitizeUntrustedText(toolName, 80);
    const cleanCommand = sanitizeUntrustedText(command, 280);
    const lower = `${cleanTool} ${cleanCommand}`.toLowerCase();
    const isActive =
        /\bnmap\b|\bnikto\b|\bgobuster\b|\bffuf\b|\bsqlmap\b|-sv\b|-ss\b|\b-a\b/.test(lower);

    return {
        toolName: cleanTool || (cleanCommand.split(/\s+/)[0] || "osint-cli"),
        command: cleanCommand,
        activityClassification: isActive ? "active" : "passive",
        technicalSummary: isActive
            ? "Active network/service probing command; generates direct traffic to target infrastructure."
            : "Passive or low-footprint query inspecting public DNS/TLS/HTTP metadata.",
        parameterSemantics: cleanCommand
            ? `Inspect flags and target scope in '${cleanCommand}' prior to manual execution.`
            : "No command string supplied.",
        falsePositivesAndLimitations:
            "Output reflects point-in-time vantage point and may be affected by WAFs, rate limits, CDN edges, or split-horizon DNS.",
        authorizationRequirements: isActive
            ? "Explicit written authorization required before executing active scans."
            : "Verify investigation scope and passive collection policy.",
        autoExecuted: false,
    };
}

module.exports = {
    buildAnalystStepGuidance,
    interpretFindingForAnalyst,
    explainCommandForAnalyst,
};
