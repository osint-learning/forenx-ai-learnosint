const PDFDocument = require("pdfkit");
const { buildIntegratedReport, VALID_REPORT_MODES } = require("./integratedReportService");

const CONTENT_WIDTH = 495; // A4 (595.28) - 2 * 50pt margins
const PAGE_BOTTOM_LIMIT = 765; // Leave room for footer

function buildSafeExportFilename(target, mode, ext) {
    const cleanMode = mode === "analyst" ? "analyst" : "beginner";
    const cleanExt = ext === "pdf" ? "pdf" : "json";
    const rawTarget = String(target || "target")
        .replace(/[/\\]/g, "_")
        .replace(/\.\.+/g, "_")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/^[_.-]+|[_.-]+$/g, "")
        .slice(0, 48);
    const safeTarget = rawTarget || "target";
    const dateStr = new Date().toISOString().slice(0, 10);
    return `forenx_investigation_${safeTarget}_${dateStr}_${cleanMode}.${cleanExt}`;
}

function buildJsonExportPayload(investigation = {}, options = {}) {
    const requestedMode = typeof options.mode === "string" ? options.mode.trim().toLowerCase() : "beginner";
    if (!VALID_REPORT_MODES.has(requestedMode)) {
        const err = new Error("Invalid mode. Expected 'beginner' or 'analyst'.");
        err.statusCode = 400;
        throw err;
    }

    const report = buildIntegratedReport(investigation, {
        mode: requestedMode,
        unifiedIntelligence: options.unifiedIntelligence || null,
    });
    const filename = buildSafeExportFilename(report.overview?.target, requestedMode, "json");

    return {
        filename,
        contentType: "application/json; charset=utf-8",
        content: JSON.stringify(report, null, 2),
        report,
    };
}

function ensureSpace(doc, neededHeight = 60) {
    if (doc.y + neededHeight > PAGE_BOTTOM_LIMIT) {
        doc.addPage();
    }
}

function drawSectionHeading(doc, label, title) {
    ensureSpace(doc, 72);
    doc.moveDown(0.6);
    const y = doc.y;
    doc.rect(50, y, 4, 16).fill("#059669");
    doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(13).text(`${label}. ${title}`, 62, y + 1, {
        width: CONTENT_WIDTH - 12,
    });
    doc.moveTo(50, doc.y + 4).lineTo(545, doc.y + 4).strokeColor("#cbd5e1").lineWidth(0.75).stroke();
    doc.moveDown(0.5);
}

function drawKeyValue(doc, key, val) {
    const textVal = val === null || val === undefined || val === "" ? "Unavailable" : String(val);
    const lineHeight = doc.heightOfString(`${key}: ${textVal}`, { width: CONTENT_WIDTH });
    ensureSpace(doc, lineHeight + 6);
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#334155").text(`${key}: `, 50, doc.y, { continued: true });
    doc.font("Helvetica").fontSize(9.5).fillColor("#0f172a").text(textVal, { width: CONTENT_WIDTH });
    doc.moveDown(0.2);
}

function drawTableRow(doc, cells, widths, isHeader = false) {
    doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
    const heights = cells.map((cell, i) =>
        doc.heightOfString(String(cell ?? "—"), { width: widths[i] - 8 })
    );
    const rowHeight = Math.max(...heights, 12) + 8;
    ensureSpace(doc, rowHeight + 4);

    const startY = doc.y;
    if (isHeader) {
        doc.rect(50, startY, CONTENT_WIDTH, rowHeight).fill("#0f172a");
    } else {
        doc.rect(50, startY, CONTENT_WIDTH, rowHeight).fill("#f8fafc");
        doc.rect(50, startY, CONTENT_WIDTH, rowHeight).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
    }

    let curX = 50;
    cells.forEach((cell, i) => {
        doc.fillColor(isHeader ? "#ffffff" : "#1e293b")
            .font(isHeader ? "Helvetica-Bold" : "Helvetica")
            .fontSize(8.5)
            .text(String(cell ?? "—"), curX + 4, startY + 4, {
                width: widths[i] - 8,
            });
        curX += widths[i];
    });

    doc.y = startY + rowHeight + 2;
}

function generatePdfBuffer(investigation = {}, options = {}) {
    const requestedMode = typeof options.mode === "string" ? options.mode.trim().toLowerCase() : "beginner";
    if (!VALID_REPORT_MODES.has(requestedMode)) {
        const err = new Error("Invalid mode. Expected 'beginner' or 'analyst'.");
        err.statusCode = 400;
        throw err;
    }

    const report = buildIntegratedReport(investigation, {
        mode: requestedMode,
        unifiedIntelligence: options.unifiedIntelligence || null,
    });
    const filename = buildSafeExportFilename(report.overview?.target, requestedMode, "pdf");
    const isAnalyst = requestedMode === "analyst";

    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: "A4",
                margin: 50,
                bufferPages: true,
                info: {
                    Title: String(report.overview?.title || "ForenX Investigation Report"),
                    Author: "ForenX AI LearnOSINT",
                    Subject: `OSINT Investigation Report (${requestedMode} mode)`,
                },
            });

            const chunks = [];
            doc.on("data", (c) => chunks.push(c));
            doc.on("end", () => resolve({ filename, contentType: "application/pdf", buffer: Buffer.concat(chunks), report }));
            doc.on("error", (err) => reject(err));

            // --- A. COVER PAGE ---
            doc.rect(0, 0, doc.page.width, 190).fill("#061313");
            doc.fillColor("#00ff99").font("Helvetica-Bold").fontSize(11).text("FORENX AI LEARNOSINT // CYBER INTELLIGENCE PLATFORM", 50, 52);
            doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(22).text(report.overview.title || "OSINT Investigation Report", 50, 82, {
                width: CONTENT_WIDTH,
            });
            doc.fillColor("#94a3b8").font("Helvetica").fontSize(11).text(
                `Target: ${report.overview.target || "N/A"}   |   Mode: ${isAnalyst ? "Analyst (Technical)" : "Beginner (Guided)"}`,
                50,
                148
            );

            doc.y = 230;
            doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(12).text("Investigation Metadata", 50, doc.y);
            doc.moveDown(0.5);
            drawKeyValue(doc, "Investigation ID", report.overview.investigationId || "N/A");
            drawKeyValue(doc, "Target Scope", report.overview.target || "N/A");
            drawKeyValue(doc, "Status", report.overview.status || "In Progress");
            drawKeyValue(doc, "Report Mode", isAnalyst ? "Analyst Mode" : "Beginner Mode");
            drawKeyValue(doc, "Report Generated At", report.generatedAt || new Date().toISOString());
            drawKeyValue(doc, "Deterministic Hash", report.deterministicHash || "N/A");

            doc.moveDown(1.5);
            const confBoxY = doc.y;
            doc.rect(50, confBoxY, CONTENT_WIDTH, 76).fill("#f1f5f9");
            doc.rect(50, confBoxY, 4, 76).fill("#0284c7");
            doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(10).text("CONFIDENTIALITY & INTEGRITY NOTICE", 64, confBoxY + 12);
            doc.fillColor("#334155").font("Helvetica").fontSize(8.8).text(
                "This report consolidates persisted OSINT observations, correlated findings, evidence provenance, and risk assessments. Observed facts are strictly separated from machine-inferred relationships and AI explanations. Credentials, tokens, and secrets are automatically redacted.",
                64,
                confBoxY + 28,
                { width: CONTENT_WIDTH - 24 }
            );

            // --- CONTENT PAGES ---
            doc.addPage();

            // B. Executive Summary
            drawSectionHeading(doc, "B", "Executive Summary");
            drawKeyValue(doc, "Investigation Status", `${report.overview.status || "Unknown"} (${report.overview.progress ?? 0}% progress)`);
            drawKeyValue(doc, "Objectives Completed", `${report.overview.objectivesCompleted} of ${report.overview.objectivesTotal}`);
            drawKeyValue(doc, "Security Findings", `${report.securityFindings.totalCount} (${report.securityFindings.availability})`);
            drawKeyValue(
                doc,
                "Risk Assessment",
                report.riskAssessment.status === "assessed"
                    ? `${report.riskAssessment.riskCategory} (${report.riskAssessment.overallRiskScore}/100)`
                    : "Not Assessed"
            );
            drawKeyValue(doc, "Attack Surface Assets", `${report.attackSurface.totalAssets} (${report.attackSurface.availability})`);
            if (report.overview.objectives.length > 0) {
                doc.moveDown(0.2);
                for (const obj of report.overview.objectives.slice(0, 15)) {
                    drawKeyValue(doc, obj.completed ? "[Done]" : "[Open]", obj.title);
                }
            }

            // C. Reconnaissance Intelligence
            drawSectionHeading(doc, "C", "Reconnaissance Intelligence");
            drawKeyValue(doc, "Recon Availability", report.reconnaissanceIntelligence.availability);
            drawKeyValue(doc, "Scanned At", report.reconnaissanceIntelligence.scannedAt || "Unavailable");
            drawKeyValue(doc, "IP Addresses", report.reconnaissanceIntelligence.ipAddresses.join(", ") || "None persisted");
            drawKeyValue(doc, "Subdomains", report.reconnaissanceIntelligence.subdomains.slice(0, 20).join(", ") || "None persisted");
            drawKeyValue(
                doc,
                "Technologies",
                Array.isArray(report.reconnaissanceIntelligence.technologies) && report.reconnaissanceIntelligence.technologies.length > 0
                    ? report.reconnaissanceIntelligence.technologies.slice(0, 15).map((t) => (typeof t === "string" ? t : t?.name || JSON.stringify(t))).join(", ")
                    : "None persisted"
            );
            drawKeyValue(
                doc,
                "Module Status",
                Object.entries(report.reconnaissanceIntelligence.moduleAvailability)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(" | ")
            );

            // D. Entities and Relationships
            drawSectionHeading(doc, "D", "Entities and Relationships");
            drawKeyValue(doc, "Discovered Entities", `${report.discoveredEntities.totalCount} (${report.discoveredEntities.availability})`);
            if (report.discoveredEntities.entities.length > 0) {
                drawTableRow(doc, ["Type", "Value", "Sources", "Linked Findings"], [85, 195, 130, 85], true);
                for (const ent of report.discoveredEntities.entities.slice(0, 40)) {
                    drawTableRow(
                        doc,
                        [ent.type, ent.value, (ent.sources || []).join(", ") || "—", String((ent.relatedFindings || []).length)],
                        [85, 195, 130, 85]
                    );
                }
            }
            doc.moveDown(0.4);
            drawKeyValue(doc, "Correlated Relationships", `${report.correlatedRelationships.totalCount} (${report.correlatedRelationships.availability})`);
            if (report.correlatedRelationships.relationships.length > 0) {
                drawTableRow(doc, ["Source -> Target", "Type", "Conf.", "Review", "Evidence"], [165, 95, 45, 70, 120], true);
                for (const rel of report.correlatedRelationships.relationships.slice(0, 40)) {
                    drawTableRow(
                        doc,
                        [
                            `${rel.sourceEntity} -> ${rel.targetEntity}`,
                            rel.relationshipType,
                            rel.confidence !== null ? `${rel.confidence}%` : "N/A",
                            rel.reviewStatus,
                            (rel.supportingEvidence || []).slice(0, 2).join("; ") || "—",
                        ],
                        [165, 95, 45, 70, 120]
                    );
                }
            }

            // E. Security Findings
            drawSectionHeading(doc, "E", "Security Findings");
            drawKeyValue(doc, "Findings Status", `${report.securityFindings.totalCount} (${report.securityFindings.availability})`);
            if (report.securityFindings.findings.length > 0) {
                drawTableRow(doc, ["Title", "Severity", "Category", "Conf.", "Validation"], [190, 65, 95, 50, 95], true);
                for (const f of report.securityFindings.findings.slice(0, 50)) {
                    drawTableRow(
                        doc,
                        [
                            f.title,
                            f.severity,
                            f.category,
                            f.confidence !== null ? `${f.confidence}%` : "N/A",
                            f.validationStatus,
                        ],
                        [190, 65, 95, 50, 95]
                    );
                    if (f.description) {
                        drawKeyValue(doc, "  Description", f.description);
                    }
                    if (!isAnalyst && f.plainLanguageSignificance) {
                        drawKeyValue(doc, "  Why It Matters", f.plainLanguageSignificance);
                    }
                    if (Array.isArray(f.recommendations) && f.recommendations.length > 0) {
                        drawKeyValue(doc, "  Recommendations", f.recommendations.join("; "));
                    }
                }
            } else {
                drawKeyValue(doc, "Findings", "No findings persisted for this investigation.");
            }

            // F. Evidence and Validation
            drawSectionHeading(doc, "F", "Evidence and Validation");
            drawKeyValue(doc, "Evidence Records", `${report.evidenceAndValidation.totalCount} (${report.evidenceAndValidation.availability})`);
            if (report.evidenceAndValidation.evidence.length > 0) {
                drawTableRow(doc, ["ID", "Source", "Status", "Provenance / Reference"], [80, 100, 80, 235], true);
                for (const ev of report.evidenceAndValidation.evidence.slice(0, 50)) {
                    drawTableRow(
                        doc,
                        [ev.evidenceId || "—", ev.source, ev.validationStatus, ev.originalReference || ev.provenance || "—"],
                        [80, 100, 80, 235]
                    );
                }
            }
            if (report.evidenceAndValidation.integrityValidation) {
                drawKeyValue(doc, "Integrity Check", JSON.stringify(report.evidenceAndValidation.integrityValidation));
            }

            // G. Risk Assessment
            drawSectionHeading(doc, "G", "Risk Assessment");
            if (report.riskAssessment.status === "assessed") {
                drawKeyValue(doc, "Overall Risk Score", `${report.riskAssessment.overallRiskScore}/100 (${report.riskAssessment.riskCategory})`);
                drawKeyValue(doc, "Assessed At", report.riskAssessment.assessedAt || "Unavailable");
                if (report.riskAssessment.plainLanguageExplanation) {
                    drawKeyValue(doc, "Plain-Language Guide", report.riskAssessment.plainLanguageExplanation);
                }
                if (report.riskAssessment.assessments.length > 0) {
                    drawTableRow(doc, ["Assessment", "Score", "Category", "Severity", "Exposure"], [185, 50, 85, 65, 110], true);
                    for (const a of report.riskAssessment.assessments.slice(0, 40)) {
                        drawTableRow(
                            doc,
                            [
                                a.title,
                                a.riskScore !== null ? `${a.riskScore}` : "N/A",
                                a.riskCategory || "—",
                                a.severity || "—",
                                a.exposure || "—",
                            ],
                            [185, 50, 85, 65, 110]
                        );
                        if (isAnalyst && a.scoringFactors) {
                            drawKeyValue(doc, "  Scoring Factors", JSON.stringify(a.scoringFactors));
                        }
                    }
                }
            } else {
                drawKeyValue(doc, "Risk Status", "Not Assessed");
                if (report.riskAssessment.plainLanguageExplanation) {
                    drawKeyValue(doc, "Explanation", report.riskAssessment.plainLanguageExplanation);
                }
            }

            // H. Attack Surface
            drawSectionHeading(doc, "H", "Attack Surface");
            drawKeyValue(doc, "Total Persisted Assets", `${report.attackSurface.totalAssets} (${report.attackSurface.availability})`);
            if (report.attackSurface.assets.length > 0) {
                drawTableRow(doc, ["Type", "Asset Value", "Exposure", "Risk", "Provenance"], [75, 165, 95, 70, 90], true);
                for (const as of report.attackSurface.assets.slice(0, 40)) {
                    drawTableRow(
                        doc,
                        [
                            as.assetType,
                            as.assetValue,
                            as.exposureStatus,
                            as.riskCategory ? `${as.riskCategory}${as.riskScore !== null ? ` (${as.riskScore})` : ""}` : "Unassessed",
                            (as.provenance || []).join(", ") || "—",
                        ],
                        [75, 165, 95, 70, 90]
                    );
                }
            }

            // I. Investigation Timeline
            drawSectionHeading(doc, "I", "Investigation Timeline");
            drawKeyValue(doc, "Timeline Events", `${report.investigationTimeline.totalEvents} (${report.investigationTimeline.availability})`);
            for (const ev of report.investigationTimeline.events.slice(0, 40)) {
                drawKeyValue(
                    doc,
                    `${ev.timestamp || "Timestamp Unavailable"} [${ev.timestampKind}]`,
                    `${ev.title} — ${ev.description} (${ev.sourceModule})`
                );
            }

            // J. Investigation Path
            drawSectionHeading(doc, "J", "Recommended Investigation Path");
            drawKeyValue(doc, "Guidance Availability", report.guidanceAndProgress.availability);
            if (report.guidanceAndProgress.recommendedNextAction) {
                drawKeyValue(doc, "Recommended Next Action", report.guidanceAndProgress.recommendedNextAction.recommendedNextAction);
            }
            for (const st of report.guidanceAndProgress.steps.slice(0, 20)) {
                drawKeyValue(doc, `[${String(st.status).toUpperCase()}] ${st.title}`, `${st.priority} priority • ${st.explanation || ""}`);
            }

            // K. Limitations and Completeness
            drawSectionHeading(doc, "K", "Limitations and Data Completeness");
            drawKeyValue(
                doc,
                "Section Availability",
                Object.entries(report.limitationsAndCompleteness.sectionAvailability)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(" | ")
            );
            for (const reason of report.limitationsAndCompleteness.missingDataReasons || []) {
                drawKeyValue(doc, "Missing Data", reason);
            }
            for (const lim of report.limitationsAndCompleteness.limitations || []) {
                drawKeyValue(doc, "Limitation", lim);
            }
            if (!isAnalyst && report.limitationsAndCompleteness.beginnerGlossary) {
                doc.moveDown(0.3);
                drawKeyValue(doc, "Beginner Glossary", "Key OSINT terms explained in plain language:");
                for (const [term, def] of Object.entries(report.limitationsAndCompleteness.beginnerGlossary).slice(0, 12)) {
                    drawKeyValue(doc, `  ${term.toUpperCase()}`, def?.definition || String(def));
                }
            }

            // L. Unified Advanced Intelligence
            if (report.unifiedIntelligence && report.unifiedIntelligence.overallStatus !== "NOT_AVAILABLE") {
                const ui = report.unifiedIntelligence;
                drawSectionHeading(doc, "L", "Unified Advanced Intelligence");
                drawKeyValue(doc, "Orchestration Status", `${ui.overallStatus} (${ui.availability})`);
                if (ui.multiToolCorrelation?.summary) {
                    drawKeyValue(doc, "Multi-Tool Correlations", `${ui.multiToolCorrelation.summary.totalCorrelations ?? 0} correlation(s)`);
                }
                if (ui.mitreAttack?.summary) {
                    drawKeyValue(doc, "MITRE ATT&CK Mappings", `${ui.mitreAttack.summary.totalMappings ?? 0} technique mapping(s)`);
                }
                if (ui.secondOpinionValidation?.summary) {
                    drawKeyValue(doc, "Second-Opinion Validation", `${ui.secondOpinionValidation.summary.totalEvaluated ?? 0} evaluated, ${ui.secondOpinionValidation.summary.contradictedCount ?? 0} contradicted`);
                }
                if (ui.entityAndEventClustering?.summary) {
                    drawKeyValue(doc, "Entity & Event Clusters", `${ui.entityAndEventClustering.summary.totalClusters ?? 0} entity cluster(s), ${ui.entityAndEventClustering.eventClustersCount ?? 0} event group(s)`);
                }
            }

            // Second pass: Headers & Footers with page numbers on content pages (skip cover page 0)
            const range = doc.bufferedPageRange();
            const totalContentPages = Math.max(1, range.count - 1);
            for (let i = 1; i < range.count; i++) {
                doc.switchToPage(i);
                doc.font("Helvetica").fontSize(8).fillColor("#64748b");
                doc.text(
                    `ForenX AI LearnOSINT  |  Target: ${report.overview.target || "N/A"}  |  ${isAnalyst ? "Analyst" : "Beginner"} Mode`,
                    50,
                    24,
                    { width: CONTENT_WIDTH, align: "right" }
                );
                doc.text(
                    `Confidential Investigation Report  •  Page ${i} of ${totalContentPages}`,
                    50,
                    doc.page.height - 35,
                    { width: CONTENT_WIDTH, align: "center" }
                );
            }

            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

module.exports = {
    buildSafeExportFilename,
    buildJsonExportPayload,
    generatePdfBuffer,
};
