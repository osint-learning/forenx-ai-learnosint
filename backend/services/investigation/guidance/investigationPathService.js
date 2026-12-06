const crypto = require("crypto");
const { askOllama } = require("../../ai/ollamaService");

const PRIORITY_RANK = { Critical: 4, High: 3, Medium: 2, Low: 1 };
const VALID_MANUAL_STATUSES = new Set(["pending", "completed", "skipped"]);

function stableStepId(key) {
    return `step_${crypto.createHash("sha256").update(String(key)).digest("hex").slice(0, 12)}`;
}

function sanitizeUntrustedText(val, maxLen = 140) {
    if (typeof val !== "string") return "";
    return val.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function computeInvestigationSnapshot(investigation = {}) {
    const target = sanitizeUntrustedText(investigation.target || investigation.domain || "", 120) || "target";
    const recon = investigation.reconData && typeof investigation.reconData === "object" ? investigation.reconData : {};
    const hasRecon =
        Boolean(recon.domain && Object.keys(recon.domain).length > 0) ||
        Boolean(recon.website && Object.keys(recon.website).length > 0) ||
        Boolean(recon.ssl && Object.keys(recon.ssl).length > 0) ||
        Boolean(recon.headers && Array.isArray(recon.headers.findings)) ||
        (Array.isArray(recon.findings) && recon.findings.length > 0);

    const corr = investigation.osintCorrelation && Array.isArray(investigation.osintCorrelation.entities)
        ? investigation.osintCorrelation
        : null;
    const entityCount = corr ? corr.entities.length : 0;
    const relCount = corr && Array.isArray(corr.relationships) ? corr.relationships.length : 0;

    const gen = investigation.generatedFindings && Array.isArray(investigation.generatedFindings.findings)
        ? investigation.generatedFindings
        : null;
    const findings = gen ? gen.findings : [];
    const findingCount = findings.length;
    const highSeverityFindingCount = findings.filter((f) => f.severity === "Critical" || f.severity === "High").length;
    const lowConfidenceFindingCount = findings.filter((f) => Number(f.confidence || 0) < 40).length;

    const evVal = gen?.evidenceValidation || {};
    const missingRefs = Number(evVal.missingReferenceCount || 0);
    const brokenRefs = Number(evVal.brokenReferenceCount || 0);
    const conflictingEv = Number(evVal.conflictingEvidenceCount || 0);

    const risk = investigation.customRiskAssessment && Array.isArray(investigation.customRiskAssessment.assessments)
        ? investigation.customRiskAssessment
        : null;

    const reviews = investigation.relationshipReviews && typeof investigation.relationshipReviews === "object"
        ? investigation.relationshipReviews
        : {};
    const unreviewedInferred = corr
        ? (corr.relationships || []).filter((r) => r.directObservation === false && !reviews[r.id]?.status).length
        : 0;

    const missingHeaders = Array.isArray(recon.headers?.findings)
        ? recon.headers.findings.filter((h) => String(h.status).toLowerCase() === "missing")
        : [];

    const dataFingerprint = crypto
        .createHash("sha256")
        .update(
            JSON.stringify({
                target,
                hasRecon,
                entityCount,
                relCount,
                findingCount,
                highSeverityFindingCount,
                missingRefs,
                brokenRefs,
                conflictingEv,
                unreviewedInferred,
                hasRisk: Boolean(risk),
                overallRiskScore: risk?.overallRiskScore ?? null,
                missingHeadersCount: missingHeaders.length,
            })
        )
        .digest("hex")
        .slice(0, 16);

    return {
        target,
        hasRecon,
        corr,
        entityCount,
        relCount,
        gen,
        findingCount,
        highSeverityFindingCount,
        lowConfidenceFindingCount,
        missingRefs,
        brokenRefs,
        conflictingEv,
        risk,
        unreviewedInferred,
        missingHeaders,
        dataFingerprint,
    };
}

function buildCandidateSteps(snap, previousGuidanceState = null) {
    const prevSnapshot = previousGuidanceState?.activePath?.snapshotSummary || null;
    const newEntitiesDiscovered = prevSnapshot ? snap.entityCount > (prevSnapshot.entityCount || 0) : false;
    const newFindingsGenerated = prevSnapshot ? snap.findingCount > (prevSnapshot.findingCount || 0) : false;

    const candidates = [];

    // 1. Reconnaissance
    candidates.push({
        ruleKey: "PATH_RECON_INSPECTION",
        title: snap.hasRecon ? `Verify Reconnaissance Dossier for ${snap.target}` : `Collect Initial Reconnaissance for ${snap.target}`,
        category: "Reconnaissance",
        priority: snap.hasRecon ? "Medium" : "Critical",
        priorityScore: snap.hasRecon ? 60 : 95,
        priorityReason: snap.hasRecon
            ? "Reconnaissance baseline exists; verify passive DNS, SSL, and HTTP headers."
            : "No structured reconnaissance data is stored yet.",
        expectedValue: "Establishes verified DNS, SSL, HTTP header, and technology baseline.",
        rationale: snap.hasRecon
            ? `Reconnaissance data is present for ${snap.target}; verify DNS, SSL, and security header observations before pivoting.`
            : `No structured reconnaissance data is stored yet for ${snap.target}.`,
        targetModule: "Recon Intelligence Dossier",
        recommendedTool: "Recon Engine (Passive DNS/HTTP/SSL)",
        dataSignature: `recon:${snap.hasRecon}:${snap.missingHeaders.length}`,
        systemBlocked: !snap.hasRecon && !snap.target,
        blockedReason: !snap.hasRecon && !snap.target ? "Target domain or host is missing from investigation." : null,
    });

    // 2. OSINT Correlation (re-prioritizes if new entities discovered)
    const corrPriority = !snap.corr || newEntitiesDiscovered ? "High" : "Medium";
    const corrScore = !snap.corr ? 85 : newEntitiesDiscovered ? 89 : 55;
    candidates.push({
        ruleKey: "PATH_OSINT_CORRELATION",
        title: snap.corr
            ? `Review Correlated OSINT Graph (${snap.entityCount} entities, ${snap.relCount} relationships)`
            : "Run OSINT Entity & Relationship Correlation",
        category: "Correlation",
        priority: corrPriority,
        priorityScore: corrScore,
        priorityReason: newEntitiesDiscovered
            ? `New entities discovered (${prevSnapshot.entityCount} -> ${snap.entityCount}); correlation review prioritized.`
            : !snap.corr
                ? "OSINT correlation has not been run yet."
                : "OSINT correlation graph is up to date.",
        expectedValue: "Maps verified links across domains, IPs, certificates, and technologies.",
        rationale: !snap.corr
            ? "OSINT correlation has not been persisted yet; running it extracts normalized entities and evidence-backed relationships."
            : `Correlation identified ${snap.entityCount} entities and ${snap.relCount} relationships for ${snap.target}.`,
        targetModule: "OSINT Correlation",
        recommendedTool: "OSINT Correlation Engine",
        dataSignature: `corr:${Boolean(snap.corr)}:${snap.entityCount}:${snap.relCount}`,
        systemBlocked: !snap.hasRecon,
        blockedReason: !snap.hasRecon ? "Blocked until initial reconnaissance data is available." : null,
    });

    // 3. Correlated Findings (re-prioritizes when new or high-severity findings appear)
    const findPriority = !snap.gen || snap.highSeverityFindingCount > 0 || newFindingsGenerated ? "High" : "Medium";
    const findScore = !snap.gen ? 82 : snap.highSeverityFindingCount > 0 ? 88 : newFindingsGenerated ? 84 : 58;
    candidates.push({
        ruleKey: "PATH_CORRELATED_FINDINGS",
        title: snap.gen
            ? `Inspect Correlated Findings (${snap.findingCount} findings)`
            : "Generate Correlated Findings & Evidence Links",
        category: "Finding Intelligence",
        priority: findPriority,
        priorityScore: findScore,
        priorityReason: snap.highSeverityFindingCount > 0
            ? `${snap.highSeverityFindingCount} High/Critical finding(s) require inspection.`
            : newFindingsGenerated
                ? `New findings generated (${prevSnapshot.findingCount} -> ${snap.findingCount}).`
                : !snap.gen
                    ? "Correlated findings have not been generated yet."
                    : "Correlated findings generated.",
        expectedValue: "Produces validated, deduplicated findings with deterministic confidence scores and linked evidence.",
        rationale: !snap.gen
            ? "Correlated findings have not been generated yet for this investigation."
            : `${snap.findingCount} correlated finding(s) (${snap.highSeverityFindingCount} High/Critical) are available for review.`,
        targetModule: "Correlated Findings",
        recommendedTool: "Finding Intelligence Engine",
        dataSignature: `findings:${Boolean(snap.gen)}:${snap.findingCount}:${snap.highSeverityFindingCount}`,
        systemBlocked: !snap.hasRecon,
        blockedReason: !snap.hasRecon ? "Blocked until reconnaissance observations exist." : null,
    });

    // 4. Evidence Integrity & Conflict Resolution
    if (snap.missingRefs > 0 || snap.brokenRefs > 0 || snap.conflictingEv > 0) {
        candidates.push({
            ruleKey: "PATH_EVIDENCE_INTEGRITY",
            title: "Resolve Evidence Integrity & Conflicting Observations",
            category: "Evidence Management",
            priority: "Critical",
            priorityScore: Math.min(100, 95 + snap.missingRefs + snap.brokenRefs + snap.conflictingEv),
            priorityReason: `Detected ${snap.missingRefs} missing, ${snap.brokenRefs} broken, and ${snap.conflictingEv} conflicting evidence record(s).`,
            expectedValue: "Ensures every finding is backed by consistent, verified evidence without broken references.",
            rationale: `Detected ${snap.missingRefs} missing, ${snap.brokenRefs} broken, and ${snap.conflictingEv} conflicting evidence reference(s).`,
            targetModule: "Evidence",
            recommendedTool: "Evidence Linking Inspector",
            dataSignature: `ev:${snap.missingRefs}:${snap.brokenRefs}:${snap.conflictingEv}`,
            systemBlocked: !snap.gen,
            blockedReason: !snap.gen ? "Blocked until findings and evidence catalog are generated." : null,
        });
    }

    // 5. Relationship Review
    if (snap.relCount > 0 || !snap.corr) {
        candidates.push({
            ruleKey: "PATH_RELATIONSHIP_REVIEW",
            title: snap.unreviewedInferred > 0
                ? `Review ${snap.unreviewedInferred} Inferred OSINT Relationship(s)`
                : "Audit Investigation Relationships & Evidence Support",
            category: "Relationship Analysis",
            priority: snap.unreviewedInferred > 0 ? "High" : "Low",
            priorityScore: snap.unreviewedInferred > 0 ? 80 : 40,
            priorityReason: snap.unreviewedInferred > 0
                ? `${snap.unreviewedInferred} inferred relationship(s) remain unreviewed.`
                : "No unreviewed inferred relationships pending.",
            expectedValue: "Confirms or disputes inferred infrastructure/certificate connections with an analyst audit trail.",
            rationale: snap.unreviewedInferred > 0
                ? `${snap.unreviewedInferred} inferred relationship(s) require manual analyst verification.`
                : "Verify direct vs inferred relationship evidence in the Relationships explorer.",
            targetModule: "Relationships",
            recommendedTool: "Investigation Relationships Explorer",
            dataSignature: `relrev:${snap.unreviewedInferred}:${snap.relCount}`,
            systemBlocked: !snap.corr || snap.relCount === 0,
            blockedReason: !snap.corr || snap.relCount === 0 ? "Blocked until OSINT relationships are extracted." : null,
        });
    }

    // 6. Missing Security Headers
    if (snap.missingHeaders.length > 0) {
        candidates.push({
            ruleKey: "PATH_SECURITY_HEADER_REVIEW",
            title: `Analyze ${snap.missingHeaders.length} Missing Security Header(s) on ${snap.target}`,
            category: "Web Configuration",
            priority: "High",
            priorityScore: 76,
            priorityReason: `${snap.missingHeaders.length} missing browser security header(s) observed.`,
            expectedValue: "Evaluates defense-in-depth browser protections (CSP, HSTS, X-Frame-Options) without assuming exploitability.",
            rationale: `Missing headers observed: ${snap.missingHeaders.map((h) => sanitizeUntrustedText(h.header, 40)).slice(0, 4).join(", ")}.`,
            targetModule: "Correlated Findings",
            recommendedTool: "Security Header Analysis",
            dataSignature: `headers:${snap.missingHeaders.length}`,
            systemBlocked: false,
            blockedReason: null,
        });
    }

    // 7. Custom Risk Assessment
    const riskUnavailable = !snap.risk;
    candidates.push({
        ruleKey: "PATH_RISK_ASSESSMENT",
        title: snap.risk
            ? `Review Custom Risk Assessment (${snap.risk.overallRiskCategory || "Assessed"}: ${snap.risk.overallRiskScore ?? "N/A"})`
            : "Run Custom Risk Scoring Assessment",
        category: "Risk Assessment",
        priority: riskUnavailable ? "High" : "Medium",
        priorityScore: riskUnavailable ? (snap.highSeverityFindingCount > 0 ? 86 : 80) : 50,
        priorityReason: riskUnavailable
            ? "Custom risk assessment has not been calculated yet."
            : `Risk assessment completed (${snap.risk.overallRiskCategory || "Assessed"}).`,
        expectedValue: "Calculates transparent, explainable risk scores using existing findings and OSINT correlation.",
        rationale: !snap.risk
            ? "Risk assessment has not been executed yet for the current findings."
            : `Overall risk score (${snap.risk.overallRiskScore ?? "N/A"}) is available; verify top-risk mitigations.`,
        targetModule: "Risk Assessment",
        recommendedTool: "Custom Risk Scoring Engine",
        dataSignature: `risk:${Boolean(snap.risk)}:${snap.risk?.overallRiskScore ?? "none"}:${snap.highSeverityFindingCount}`,
        systemBlocked: !snap.hasRecon,
        blockedReason: !snap.hasRecon ? "Blocked until reconnaissance and finding data are available." : null,
    });

    // 8. Attack Surface & Investigation Graph Exploration
    candidates.push({
        ruleKey: "PATH_VISUAL_PATH_EXPLORATION",
        title: "Explore Attack Surface & Entity-to-Evidence Paths",
        category: "Visualization",
        priority: "Medium",
        priorityScore: 52,
        priorityReason: "Visualizing asset exposure and entity-to-evidence paths supports pivot validation.",
        expectedValue: "Traces end-to-end paths from target assets to findings and supporting evidence.",
        rationale: "Visualizing asset exposure and entity-finding-evidence paths uncovers overlooked pivots.",
        targetModule: "Investigation Graph",
        recommendedTool: "Investigation Graph Path Explorer",
        dataSignature: `viz:${snap.entityCount}:${snap.findingCount}`,
        systemBlocked: !snap.corr || snap.entityCount === 0,
        blockedReason: !snap.corr || snap.entityCount === 0 ? "Blocked until OSINT entities are available." : null,
    });

    return candidates;
}

function mergeStepStates(candidates = [], previousGuidanceState = null, target = "", snap = {}) {
    const prevSteps = Array.isArray(previousGuidanceState?.activePath?.steps)
        ? previousGuidanceState.activePath.steps
        : [];
    const prevById = new Map(prevSteps.map((s) => [s.stepId, s]));
    const seenIds = new Set();
    const merged = [];
    const priorityChanges = [];
    const nowIso = new Date().toISOString();

    for (const c of candidates) {
        const stepId = stableStepId(`${target}:${c.ruleKey}`);
        if (seenIds.has(stepId)) continue;
        seenIds.add(stepId);

        const prev = prevById.get(stepId);
        let status = "pending";
        let reopenedReason = null;

        if (c.systemBlocked) {
            status = "blocked";
        } else if (prev && (prev.status === "completed" || prev.status === "skipped")) {
            // Re-open completed step ONLY if its underlying data genuinely changed
            if (prev.status === "completed" && prev.dataSignature && prev.dataSignature !== c.dataSignature) {
                status = "pending";
                reopenedReason = `Underlying investigation data changed (${prev.dataSignature} -> ${c.dataSignature}).`;
            } else {
                status = prev.status;
            }
        }

        if (prev && (prev.priority !== c.priority || prev.priorityScore !== c.priorityScore)) {
            priorityChanges.push({
                stepId,
                ruleKey: c.ruleKey,
                title: c.title,
                previousPriority: prev.priority,
                newPriority: c.priority,
                previousScore: prev.priorityScore,
                newScore: c.priorityScore,
                reason: c.priorityReason,
                relatedData: {
                    entityCount: snap.entityCount,
                    findingCount: snap.findingCount,
                    conflictingEv: snap.conflictingEv,
                    missingRefs: snap.missingRefs,
                    unreviewedInferred: snap.unreviewedInferred,
                    hasRisk: Boolean(snap.risk),
                },
                timestamp: nowIso,
            });
        }

        merged.push({
            stepId,
            ruleKey: c.ruleKey,
            title: c.title,
            category: c.category,
            priority: c.priority,
            priorityScore: c.priorityScore,
            priorityReason: c.priorityReason,
            expectedValue: c.expectedValue,
            rationale: c.rationale,
            targetModule: c.targetModule,
            recommendedTool: c.recommendedTool,
            status,
            blockedReason: c.systemBlocked ? c.blockedReason : null,
            reopenedReason,
            dataSignature: c.dataSignature,
            rationaleSource: "deterministic",
            isVerifiedFact: false,
            updatedAt: prev?.updatedAt || null,
            note: prev?.note || "",
        });
    }

    const sorted = merged.sort((a, b) => {
        const aDone = a.status === "completed" || a.status === "skipped" ? 1 : 0;
        const bDone = b.status === "completed" || b.status === "skipped" ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const pDiff = (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0);
        if (pDiff !== 0) return pDiff;
        return b.priorityScore - a.priorityScore;
    });

    return { steps: sorted, priorityChanges };
}

function detectBottlenecks(snap, steps = [], stepHistory = []) {
    const bottlenecks = [];

    if (!snap.hasRecon) {
        bottlenecks.push({
            type: "missing_stage",
            severity: "Critical",
            explanation: "Initial reconnaissance data is missing; downstream correlation, findings, and risk steps are blocked.",
            recommendedResolution: "Run passive Recon Engine scan on the target domain.",
        });
    }
    if (snap.missingRefs > 0 || snap.brokenRefs > 0) {
        bottlenecks.push({
            type: "incomplete_evidence_validation",
            severity: "Critical",
            explanation: `Evidence validation flagged ${snap.missingRefs} missing and ${snap.brokenRefs} broken reference(s).`,
            recommendedResolution: "Inspect Evidence Links and regenerate findings against current OSINT entities.",
        });
    }
    if (snap.conflictingEv > 0) {
        bottlenecks.push({
            type: "unresolved_conflicts",
            severity: "High",
            explanation: `${snap.conflictingEv} conflicting evidence observation(s) reduce confidence.`,
            recommendedResolution: "Compare conflicting module outputs (e.g. edge vs origin headers) in Correlated Findings.",
        });
    }
    if (snap.unreviewedInferred > 0) {
        bottlenecks.push({
            type: "unreviewed_relationships",
            severity: "Medium",
            explanation: `${snap.unreviewedInferred} inferred relationship(s) await analyst review.`,
            recommendedResolution: "Open Investigation Relationships and mark inferred links as Reviewed or Disputed.",
        });
    }

    const blockedSteps = steps.filter((s) => s.status === "blocked");
    for (const bs of blockedSteps) {
        bottlenecks.push({
            type: "blocked_step",
            severity: "High",
            relatedStepId: bs.stepId,
            explanation: `Step "${bs.title}" is blocked: ${bs.blockedReason}`,
            recommendedResolution: "Complete prerequisite reconnaissance or correlation steps first.",
        });
    }

    // Repeatedly skipped steps (>=2 skip transitions in stepHistory)
    const skipCounts = new Map();
    for (const h of Array.isArray(stepHistory) ? stepHistory : []) {
        if (h?.newStatus === "skipped" && h.stepId) {
            skipCounts.set(h.stepId, (skipCounts.get(h.stepId) || 0) + 1);
        }
    }
    for (const [sid, count] of skipCounts.entries()) {
        if (count >= 2) {
            const st = steps.find((s) => s.stepId === sid);
            bottlenecks.push({
                type: "repeatedly_skipped_step",
                severity: "Low",
                relatedStepId: sid,
                explanation: `Step "${st?.title || sid}" was skipped ${count} times.`,
                recommendedResolution: "Consider an alternative path or review whether this module applies to the target.",
            });
        }
    }

    const pendingCount = steps.filter((s) => s.status === "pending").length;
    if (steps.length > 0 && pendingCount === 0 && blockedSteps.length > 0) {
        bottlenecks.push({
            type: "no_actionable_pending_steps",
            severity: "Medium",
            explanation: "All non-blocked steps are finished or skipped, leaving blocked steps unresolved.",
            recommendedResolution: "Resolve blocked prerequisites or review skipped steps.",
        });
    }

    return bottlenecks;
}

function buildAlternativePaths(steps = [], snap = {}) {
    const alternatives = [];
    for (const s of steps) {
        if (s.status !== "blocked" && s.status !== "skipped") continue;
        if (s.ruleKey === "PATH_OSINT_CORRELATION" || s.ruleKey === "PATH_RISK_ASSESSMENT" || s.ruleKey === "PATH_CORRELATED_FINDINGS") {
            if (!snap.hasRecon) {
                alternatives.push({
                    forStepId: s.stepId,
                    forStepTitle: s.title,
                    alternativeAction: "Inspect passive DNS, WHOIS, and SSL certificate metadata via Recon Engine first.",
                    targetModule: "Recon Intelligence Dossier",
                    whyUseful: "Provides the foundational observations required to unlock correlation, findings, and risk scoring safely.",
                });
            }
        } else if (s.ruleKey === "PATH_VISUAL_PATH_EXPLORATION" && s.status === "blocked") {
            alternatives.push({
                forStepId: s.stepId,
                forStepTitle: s.title,
                alternativeAction: "Review Timeline & Recon Dossier entries while OSINT entities are unavailable.",
                targetModule: "Timeline",
                whyUseful: "Allows chronological inspection of recorded investigation activity without inventing graph links.",
            });
        } else if (s.status === "skipped") {
            alternatives.push({
                forStepId: s.stepId,
                forStepTitle: s.title,
                alternativeAction: "Review Investigation Relationships or Attack Surface Map for alternative pivots.",
                targetModule: "Relationships",
                whyUseful: "Surfaces verified infrastructure or certificate connections without repeating the skipped step.",
            });
        }
    }
    return alternatives;
}

function validateAiRationales(rawResponse, validStepIds = new Set(), evidenceBlob = "") {
    if (!rawResponse || typeof rawResponse !== "string") return null;
    let parsed;
    try {
        parsed = JSON.parse(rawResponse.trim());
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const map = parsed.stepRationales;
    if (!map || typeof map !== "object" || Array.isArray(map)) return null;

    const validated = {};
    for (const [sid, text] of Object.entries(map)) {
        if (!validStepIds.has(sid)) continue;
        if (typeof text !== "string") return null;
        const clean = text.trim();
        if (clean.length < 15 || clean.length > 450) return null;
        const cves = clean.match(/CVE-\d{4}-\d+/gi) || [];
        if (cves.some((c) => !evidenceBlob.toUpperCase().includes(c.toUpperCase()))) return null;
        if (/\bstep\s+already\s+completed\b|\bconfirmed\s+compromise\b/i.test(clean)) return null;
        validated[sid] = clean;
    }

    return Object.keys(validated).length > 0 ? validated : null;
}

async function generateInvestigationPath(investigation = {}, options = {}) {
    const useAi = Boolean(options.useAi);
    const askFn = options.askFn || askOllama;
    const snap = computeInvestigationSnapshot(investigation);
    const candidates = buildCandidateSteps(snap, investigation.guidanceState);
    const { steps, priorityChanges } = mergeStepStates(candidates, investigation.guidanceState, snap.target, snap);

    const prevStepHistory = Array.isArray(investigation.guidanceState?.stepHistory)
        ? investigation.guidanceState.stepHistory
        : [];
    const bottlenecks = detectBottlenecks(snap, steps, prevStepHistory);
    const alternativePaths = buildAlternativePaths(steps, snap);

    let guidanceSource = "deterministic";
    let aiModel = null;

    if (useAi && steps.length > 0) {
        const pendingSteps = steps.filter((s) => s.status === "pending").slice(0, 4);
        if (pendingSteps.length > 0) {
            const evidenceBlob = JSON.stringify(
                (investigation.generatedFindings?.findings || []).flatMap((f) => f.evidenceReferences || []).slice(0, 10)
            );
            const prompt = [
                'Return ONLY valid JSON: {"stepRationales": {"<stepId>": "<1-2 concise sentences>"}}.',
                "Explain why each recommended OSINT step is valuable based ONLY on the provided state.",
                "Do NOT invent CVEs, evidence, or claim unexecuted steps are completed.",
                `Target: ${snap.target || "unknown"}`,
                `Steps: ${JSON.stringify(pendingSteps.map((s) => ({ stepId: s.stepId, title: s.title, category: s.category })))}`,
            ].join("\n");

            try {
                const aiRes = await askFn(prompt, null, {
                    taskName: "phase5-investigation-path",
                    timeout: 35000,
                    numPredict: 260,
                    temperature: 0.1,
                    format: "json",
                    systemPrompt:
                        'You are an OSINT workflow advisor. Output ONLY JSON {"stepRationales": {...}} grounded strictly in the provided step metadata.',
                });

                if (aiRes && aiRes.success) {
                    const validIds = new Set(pendingSteps.map((s) => s.stepId));
                    const validated = validateAiRationales(aiRes.response, validIds, evidenceBlob);
                    if (validated) {
                        guidanceSource = "ai_enriched";
                        aiModel = aiRes.model || "qwen3:4b";
                        for (const s of steps) {
                            if (validated[s.stepId]) {
                                s.rationale = validated[s.stepId];
                                s.rationaleSource = "ai_enriched";
                            }
                        }
                    } else {
                        guidanceSource = "deterministic_fallback";
                    }
                } else {
                    guidanceSource = "deterministic_fallback";
                }
            } catch {
                guidanceSource = "deterministic_fallback";
            }
        }
    }

    const nowIso = new Date().toISOString();
    const pathId = `path_${crypto.createHash("sha256").update(`${investigation._id || snap.target}:${steps.map((s) => s.stepId).join(",")}`).digest("hex").slice(0, 12)}`;

    const summary = {
        totalSteps: steps.length,
        pendingCount: steps.filter((s) => s.status === "pending").length,
        completedCount: steps.filter((s) => s.status === "completed").length,
        skippedCount: steps.filter((s) => s.status === "skipped").length,
        blockedCount: steps.filter((s) => s.status === "blocked").length,
    };

    const progressPercent = summary.totalSteps > 0
        ? Math.round((summary.completedCount / summary.totalSteps) * 100)
        : 0;
    const topPending = steps.find((s) => s.status === "pending") || null;

    const adaptiveSummary = {
        progressPercent,
        completedCount: summary.completedCount,
        totalSteps: summary.totalSteps,
        mostImportantPendingAction: topPending
            ? { stepId: topPending.stepId, title: topPending.title, priority: topPending.priority, targetModule: topPending.targetModule }
            : null,
        bottlenecks,
        alternativePaths,
        recentlyDiscoveredLeads: {
            entities: snap.entityCount,
            relationships: snap.relCount,
            findings: snap.findingCount,
            highSeverityFindings: snap.highSeverityFindingCount,
            unreviewedInferredRelationships: snap.unreviewedInferred,
        },
        priorityChanges,
        recommendedNextAction: topPending ? topPending.title : bottlenecks[0]?.recommendedResolution || "Investigation path complete.",
        dataFingerprint: snap.dataFingerprint,
    };

    const snapshotSummary = {
        entityCount: snap.entityCount,
        relCount: snap.relCount,
        findingCount: snap.findingCount,
        conflictingEv: snap.conflictingEv,
        missingRefs: snap.missingRefs,
        unreviewedInferred: snap.unreviewedInferred,
        hasRisk: Boolean(snap.risk),
        dataFingerprint: snap.dataFingerprint,
    };

    const activePath = {
        pathId,
        target: snap.target,
        steps,
        summary,
        bottlenecks,
        alternativePaths,
        priorityChanges,
        adaptiveSummary,
        snapshotSummary,
        guidanceSource,
        aiModel,
        generatedAt: nowIso,
    };

    const prevHistory = Array.isArray(investigation.guidanceState?.pathHistory)
        ? investigation.guidanceState.pathHistory
        : [];
    const prevAdaptiveHistory = Array.isArray(investigation.guidanceState?.adaptiveHistory)
        ? investigation.guidanceState.adaptiveHistory
        : [];

    const nextGuidanceState = {
        activePath,
        pathHistory: [
            ...prevHistory.slice(-19),
            {
                pathId,
                generatedAt: nowIso,
                guidanceSource,
                summary,
                dataFingerprint: snap.dataFingerprint,
            },
        ],
        adaptiveHistory: priorityChanges.length > 0
            ? [...prevAdaptiveHistory.slice(-49), ...priorityChanges]
            : prevAdaptiveHistory,
        stepHistory: prevStepHistory,
    };

    return {
        activePath,
        nextGuidanceState,
    };
}

function updateGuidanceStepStatus({ investigation = {}, stepId, status, note = "", userId }) {
    if (!VALID_MANUAL_STATUSES.has(status)) {
        const err = new Error("Invalid step status. Expected 'pending', 'completed', or 'skipped'.");
        err.statusCode = 400;
        throw err;
    }

    const activePath = investigation.guidanceState?.activePath;
    if (!activePath || !Array.isArray(activePath.steps)) {
        const err = new Error("No generated investigation path exists yet.");
        err.statusCode = 404;
        throw err;
    }

    const idx = activePath.steps.findIndex((s) => s.stepId === stepId);
    if (idx === -1) {
        const err = new Error("Investigation step not found.");
        err.statusCode = 404;
        throw err;
    }

    const targetStep = activePath.steps[idx];
    if (targetStep.status === "blocked" && status === "completed") {
        const err = new Error(`Cannot complete blocked step: ${targetStep.blockedReason || "Prerequisite missing."}`);
        err.statusCode = 400;
        throw err;
    }

    const nowIso = new Date().toISOString();
    const cleanNote = sanitizeUntrustedText(note, 500);
    const updatedStep = {
        ...targetStep,
        status,
        note: cleanNote,
        updatedAt: nowIso,
    };

    const updatedSteps = activePath.steps.map((s, i) => (i === idx ? updatedStep : s));
    const summary = {
        totalSteps: updatedSteps.length,
        pendingCount: updatedSteps.filter((s) => s.status === "pending").length,
        completedCount: updatedSteps.filter((s) => s.status === "completed").length,
        skippedCount: updatedSteps.filter((s) => s.status === "skipped").length,
        blockedCount: updatedSteps.filter((s) => s.status === "blocked").length,
    };

    const historyEntry = {
        stepId,
        title: targetStep.title,
        previousStatus: targetStep.status,
        newStatus: status,
        note: cleanNote,
        updatedBy: String(userId),
        updatedAt: nowIso,
    };

    const prevStepHistory = Array.isArray(investigation.guidanceState?.stepHistory)
        ? investigation.guidanceState.stepHistory
        : [];

    const nextGuidanceState = {
        ...(investigation.guidanceState || {}),
        activePath: {
            ...activePath,
            steps: updatedSteps,
            summary,
        },
        stepHistory: [...prevStepHistory, historyEntry],
    };

    return {
        step: updatedStep,
        historyEntry,
        nextGuidanceState,
    };
}

module.exports = {
    generateInvestigationPath,
    updateGuidanceStepStatus,
    validateAiRationales,
    computeInvestigationSnapshot,
    detectBottlenecks,
    buildAlternativePaths,
};
