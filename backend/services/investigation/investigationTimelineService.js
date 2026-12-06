const crypto = require("crypto");

function stableEventId(prefix, key) {
    return `${prefix}_${crypto.createHash("sha256").update(String(key)).digest("hex").slice(0, 12)}`;
}

function parseIsoSafe(val) {
    if (!val) return null;
    const ms = Date.parse(val);
    if (!Number.isFinite(ms)) return null;
    return { iso: new Date(ms).toISOString(), ms };
}

function buildInvestigationTimeline(investigation = {}, options = {}) {
    const eventMap = new Map();

    const addEvent = ({
        dedupKey,
        timestamp,
        timestampKind = "Processing / Recorded",
        category,
        title,
        description,
        sourceModule,
        relatedEntity = null,
        relatedFindingId = null,
        relatedFindingTitle = null,
        findingSeverity = null,
        evidenceRef = null,
        evidenceId = null,
    }) => {
        const parsed = parseIsoSafe(timestamp);
        const id = stableEventId("tl", dedupKey);
        if (eventMap.has(id)) return;

        eventMap.set(id, {
            id,
            timestamp: parsed ? parsed.iso : null,
            timestampMs: parsed ? parsed.ms : null,
            timestampAvailable: Boolean(parsed),
            timestampLabel: parsed ? parsed.iso : "Timestamp unavailable",
            timestampKind, // "Event Occurrence" vs "Processing / Recorded"
            category,
            title,
            description: description || "",
            sourceModule: sourceModule || "Investigation System",
            relatedEntity,
            relatedFindingId,
            relatedFindingTitle,
            findingSeverity,
            evidenceRef,
            evidenceId,
        });
    };

    const target = investigation.target || investigation.domain || "";

    // 1. Investigation Creation
    if (investigation.createdAt) {
        addEvent({
            dedupKey: `inv_created:${investigation._id || target}:${investigation.createdAt}`,
            timestamp: investigation.createdAt,
            timestampKind: "Event Occurrence",
            category: "Investigation",
            title: `Investigation Created${target ? ` for ${target}` : ""}`,
            description: investigation.title || `Initialized OSINT investigation${target ? ` targeting ${target}` : ""}.`,
            sourceModule: "Investigation Manager",
            relatedEntity: target || null,
        });
    }

    // 2. Reconnaissance Scan (only if reconData exists)
    const recon = investigation.reconData && typeof investigation.reconData === "object" ? investigation.reconData : null;
    if (recon && Object.keys(recon).length > 0) {
        const scanTs = recon.scanMeta?.scannedAt || null;
        addEvent({
            dedupKey: `recon_scan:${target}:${scanTs || "no_ts"}`,
            timestamp: scanTs,
            timestampKind: "Event Occurrence",
            category: "Reconnaissance",
            title: `Reconnaissance Scan${target ? ` on ${target}` : ""}`,
            description: `Domain, DNS, SSL, HTTP headers, and technology inspection${scanTs ? "" : " (scan timestamp unavailable)"}.`,
            sourceModule: "Recon Engine",
            relatedEntity: target || null,
        });
    }

    // 3. Recorded Workflow Timeline Events
    for (const ev of Array.isArray(investigation.investigationTimeline) ? investigation.investigationTimeline : []) {
        if (!ev?.event) continue;
        addEvent({
            dedupKey: `wf:${ev.stage || ""}:${ev.event}:${ev.timestamp || ""}:${ev.description || ""}`,
            timestamp: ev.timestamp,
            timestampKind: "Event Occurrence",
            category: "Workflow Activity",
            title: ev.event,
            description: ev.description || `Stage: ${ev.stage || "Workflow"}`,
            sourceModule: "Investigation Workflow",
            relatedEntity: target || null,
        });
    }

    // 4. Student / Investigator Actions
    for (const act of Array.isArray(investigation.studentActions) ? investigation.studentActions : []) {
        if (!act?.actionType) continue;
        addEvent({
            dedupKey: `act:${act.actionType}:${act.timestamp || ""}:${act.description || ""}`,
            timestamp: act.timestamp,
            timestampKind: "Event Occurrence",
            category: "Analyst Action",
            title: `Analyst Action: ${act.actionType}`,
            description: act.description || "",
            sourceModule: "Investigation Workspace",
            relatedEntity: target || null,
        });
    }

    // 5. OSINT Correlation
    const corr = investigation.osintCorrelation;
    if (corr && Array.isArray(corr.entities)) {
        addEvent({
            dedupKey: `corr:${corr.generatedAt || "no_ts"}:${corr.entities.length}:${(corr.relationships || []).length}`,
            timestamp: corr.generatedAt || null,
            timestampKind: "Processing / Recorded",
            category: "Correlation",
            title: "OSINT Entity & Relationship Correlation",
            description: `Extracted ${corr.entities.length} entities and ${(corr.relationships || []).length} relationships.`,
            sourceModule: "OSINT Correlation Engine",
            relatedEntity: target || null,
        });
    }

    // 6. Finding Generation, Validation, Deduplication & Evidence Collection
    const gen = investigation.generatedFindings;
    if (gen && Array.isArray(gen.findings)) {
        addEvent({
            dedupKey: `gen_findings:${gen.generatedAt || "no_ts"}:${gen.findings.length}`,
            timestamp: gen.generatedAt || null,
            timestampKind: "Processing / Recorded",
            category: "Finding Generation",
            title: `Correlated Findings Generated (${gen.findings.length})`,
            description: `Generated ${gen.findings.length} validated correlated findings.`,
            sourceModule: "Finding Generator",
            relatedEntity: target || null,
        });

        if (gen.validationSummary?.validatedAt) {
            addEvent({
                dedupKey: `val_summary:${gen.validationSummary.validatedAt}:${gen.validationSummary.validCount}`,
                timestamp: gen.validationSummary.validatedAt,
                timestampKind: "Processing / Recorded",
                category: "Validation",
                title: `Finding Validation Completed (${gen.validationSummary.validCount} valid)`,
                description: `Evaluated ${gen.validationSummary.totalEvaluated} candidate findings; rejected ${gen.validationSummary.rejectedCount || 0}.`,
                sourceModule: "Finding Validator",
            });
        }

        for (const f of gen.findings) {
            if (!f?.findingId) continue;
            addEvent({
                dedupKey: `finding:${f.findingId}:${f.firstObserved || f.lastObserved || "no_ts"}`,
                timestamp: f.firstObserved || f.lastObserved || null,
                timestampKind: "Processing / Recorded",
                category: "Finding",
                title: f.title,
                description: f.description || "",
                sourceModule: (f.sourceModules || []).join(", ") || "Finding Generator",
                relatedEntity: (f.affectedAssets || [])[0] || target || null,
                relatedFindingId: f.findingId,
                relatedFindingTitle: f.title,
                findingSeverity: f.severity || null,
                evidenceRef: (f.evidenceReferences || [])[0] || null,
            });
        }

        for (const dm of Array.isArray(gen.deduplicationHistory) ? gen.deduplicationHistory : []) {
            addEvent({
                dedupKey: `dedup:${dm.canonicalFindingId}:${dm.mergedAt || "no_ts"}`,
                timestamp: dm.mergedAt || null,
                timestampKind: "Processing / Recorded",
                category: "Deduplication",
                title: `Deduplicated ${dm.mergedFindingIds?.length || 1} Finding(s)`,
                description: `Canonical: ${dm.canonicalFindingId} • Reason: ${dm.deduplicationReason}`,
                sourceModule: "Finding Deduplicator",
                relatedFindingId: dm.canonicalFindingId,
            });
        }

        for (const ev of Array.isArray(gen.evidenceCatalog) ? gen.evidenceCatalog.slice(0, 40) : []) {
            if (!ev?.evidenceId) continue;
            addEvent({
                dedupKey: `ev:${ev.evidenceId}:${ev.collectedAt || "no_ts"}`,
                timestamp: ev.collectedAt || null,
                timestampKind: "Processing / Recorded",
                category: "Evidence",
                title: `Evidence Recorded (${ev.sourceModule})`,
                description: ev.description || ev.originalReference || "",
                sourceModule: ev.sourceModule || "Evidence Linking",
                relatedFindingId: (ev.findingIds || [])[0] || null,
                evidenceRef: ev.originalReference || ev.description || null,
                evidenceId: ev.evidenceId,
            });
        }
    }

    // 7. Custom Risk Assessment
    const risk = investigation.customRiskAssessment;
    if (risk && Array.isArray(risk.assessments)) {
        addEvent({
            dedupKey: `risk:${risk.assessedAt || "no_ts"}:${risk.overallRiskScore ?? ""}`,
            timestamp: risk.assessedAt || null,
            timestampKind: "Processing / Recorded",
            category: "Risk Assessment",
            title: `Risk Assessment Completed (${risk.overallRiskCategory || "Assessed"}: ${risk.overallRiskScore ?? "N/A"})`,
            description: `Evaluated ${risk.assessments.length} risk assessment records.`,
            sourceModule: "Custom Risk Scoring Engine",
            relatedEntity: target || null,
        });
    }

    // 8. Investigation Updated (only if meaningfully distinct from createdAt)
    if (investigation.updatedAt && investigation.createdAt) {
        const uMs = Date.parse(investigation.updatedAt);
        const cMs = Date.parse(investigation.createdAt);
        if (Number.isFinite(uMs) && Number.isFinite(cMs) && Math.abs(uMs - cMs) > 2000) {
            addEvent({
                dedupKey: `inv_updated:${investigation.updatedAt}`,
                timestamp: investigation.updatedAt,
                timestampKind: "Processing / Recorded",
                category: "Investigation Update",
                title: "Investigation Record Updated",
                description: `Last persisted update to investigation state.`,
                sourceModule: "Investigation Manager",
                relatedEntity: target || null,
            });
        }
    }

    // Sort chronologically (timestamped events oldest -> newest; unavailable timestamps at end)
    const allEvents = Array.from(eventMap.values()).sort((a, b) => {
        if (a.timestampMs !== null && b.timestampMs !== null) return a.timestampMs - b.timestampMs;
        if (a.timestampMs !== null) return -1;
        if (b.timestampMs !== null) return 1;
        return a.title.localeCompare(b.title);
    });

    // Apply filters
    const dateFromMs = options.dateFrom ? Date.parse(options.dateFrom) : null;
    const dateToMs = options.dateTo ? Date.parse(options.dateTo) : null;
    const catFilter = options.category && options.category !== "All" ? String(options.category) : null;
    const srcFilter = options.sourceModule && options.sourceModule !== "All" ? String(options.sourceModule) : null;
    const entityFilter = options.entity && options.entity !== "All" ? String(options.entity).toLowerCase() : null;
    const sevFilter = options.severity && options.severity !== "All" ? String(options.severity) : null;

    const filtered = allEvents.filter((ev) => {
        if (catFilter && ev.category !== catFilter) return false;
        if (srcFilter && !ev.sourceModule.includes(srcFilter)) return false;
        if (sevFilter && ev.findingSeverity !== sevFilter) return false;
        if (entityFilter && !(ev.relatedEntity || "").toLowerCase().includes(entityFilter)) return false;
        if (Number.isFinite(dateFromMs) && (ev.timestampMs === null || ev.timestampMs < dateFromMs)) return false;
        if (Number.isFinite(dateToMs) && (ev.timestampMs === null || ev.timestampMs > dateToMs)) return false;
        return true;
    });

    return {
        target,
        events: filtered,
        categories: Array.from(new Set(allEvents.map((e) => e.category))).sort(),
        sourceModules: Array.from(new Set(allEvents.map((e) => e.sourceModule))).sort(),
        entities: Array.from(new Set(allEvents.map((e) => e.relatedEntity).filter(Boolean))).sort(),
        severities: Array.from(new Set(allEvents.map((e) => e.findingSeverity).filter(Boolean))),
        summary: {
            totalEvents: allEvents.length,
            filteredEvents: filtered.length,
            timestampedEvents: allEvents.filter((e) => e.timestampAvailable).length,
            unavailableTimestampEvents: allEvents.filter((e) => !e.timestampAvailable).length,
            occurrenceEvents: allEvents.filter((e) => e.timestampKind === "Event Occurrence").length,
            processingEvents: allEvents.filter((e) => e.timestampKind === "Processing / Recorded").length,
        },
        historicalLimitations:
            "Persisted recon, correlated findings, and risk assessment objects store the latest snapshot; multi-scan historical diffs are only available when recorded in workflow timeline or analyst action logs.",
        generatedAt: new Date().toISOString(),
    };
}

module.exports = {
    buildInvestigationTimeline,
};
