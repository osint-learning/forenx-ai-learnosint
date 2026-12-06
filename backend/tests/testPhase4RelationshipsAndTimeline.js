const assert = require("assert");
const {
  buildInvestigationRelationships,
  reviewInvestigationRelationship,
} = require("../services/investigation/investigationRelationshipsService");
const { buildInvestigationTimeline } = require("../services/investigation/investigationTimelineService");

function runRelationshipTests() {
  console.log("=== Phase 4 Extension: Investigation Relationships Tests ===");

  const inv = {
    _id: "inv-rel-001",
    target: "example.com",
    domain: "example.com",
    reconData: {
      scanMeta: { target: "example.com", scannedAt: "2026-12-06T00:00:00.000Z" },
      domain: { ipv4: ["93.184.216.34"], spf: { raw: "v=spf1 ~all" } },
      headers: { findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "-" }] },
      technology: {
        technologies: [{ name: "Nginx", category: "Web Server", version: "1.24.0", evidence: "server: nginx/1.24.0" }],
        conflictDetails: [{ type: "Server Header Disagreement", explanation: "Edge vs origin mismatch" }],
      },
      findings: [{ id: "header-content-security-policy", category: "Security Headers", title: "Missing Content-Security-Policy", severity: "High", evidence: "-", sourceModule: "Security Header Analysis" }],
    },
  };

  // 1. Aggregation & deduplication across all 4 relationship groups
  const relReport = buildInvestigationRelationships(inv);
  assert.ok(relReport.relationships.length >= 4, "Should aggregate relationships");
  const ids = relReport.relationships.map((r) => r.id);
  assert.strictEqual(new Set(ids).size, ids.length, "Relationships must be deduplicated");
  assert.ok(relReport.summary.directCount >= 1);
  assert.ok(relReport.relationships.some((r) => r.relationshipGroup === "entity_entity"));
  assert.ok(relReport.relationships.some((r) => r.relationshipGroup === "finding_evidence"));
  assert.ok(relReport.summary.conflictingCount >= 1, "Conflicting evidence should be flagged");

  // 2. Review & Dispute actions + append-only audit trail + machine confidence preservation
  const targetRel = relReport.relationships[0];
  const origConfidence = targetRel.confidence;
  const origLabel = targetRel.confidenceLabel;
  const origKind = targetRel.observationKind;

  // Dispute without note must fail
  assert.throws(() => {
    reviewInvestigationRelationship({
      investigation: inv,
      relationshipId: targetRel.id,
      action: "Disputed",
      note: "   ",
      userId: "user-1",
    });
  }, /note is required/i);

  // Mark Reviewed
  const step1 = reviewInvestigationRelationship({
    investigation: inv,
    relationshipId: targetRel.id,
    action: "Reviewed",
    note: "Verified against DNS A record.",
    userId: "user-1",
  });
  assert.strictEqual(step1.relationship.reviewStatus, "Reviewed");
  assert.strictEqual(step1.relationship.reviewAuditTrail.length, 1);
  assert.strictEqual(step1.relationship.confidence, origConfidence, "Machine confidence must stay unchanged");
  assert.strictEqual(step1.relationship.confidenceLabel, origLabel);
  assert.strictEqual(step1.relationship.observationKind, origKind);

  // Subsequent Dispute appends to audit trail without mutating entry 0
  const invAfterReview = { ...inv, relationshipReviews: step1.updatedReviews };
  const step2 = reviewInvestigationRelationship({
    investigation: invAfterReview,
    relationshipId: targetRel.id,
    action: "Disputed",
    note: "CDN edge IP rotates.",
    userId: "user-2",
  });
  assert.strictEqual(step2.relationship.reviewStatus, "Disputed");
  assert.strictEqual(step2.relationship.reviewAuditTrail.length, 2, "Audit trail must be append-only");
  assert.strictEqual(step2.relationship.reviewAuditTrail[0].action, "Reviewed");
  assert.strictEqual(step2.relationship.reviewAuditTrail[1].action, "Disputed");
  assert.strictEqual(step2.relationship.confidence, origConfidence, "Machine confidence must remain preserved");

  console.log("[PASS] Investigation Relationships aggregation, conflict detection, review/dispute & append-only audit trail verified");
}

function runTimelineTests() {
  console.log("=== Phase 4 Extension: Investigation Timeline Tests ===");

  const fullInv = {
    _id: "inv-tl-001",
    title: "Timeline Test",
    target: "example.com",
    createdAt: "2026-12-06T01:00:00.000Z",
    updatedAt: "2026-12-06T03:00:00.000Z",
    reconData: {
      scanMeta: { target: "example.com", scannedAt: "2026-12-06T01:05:00.000Z" },
    },
    investigationTimeline: [
      { stage: "recon", event: "Recon Completed", description: "Initial passive scan finished", timestamp: "2026-12-06T01:06:00.000Z" },
      { stage: "recon", event: "Recon Completed", description: "Initial passive scan finished", timestamp: "2026-12-06T01:06:00.000Z" }, // duplicate!
    ],
    studentActions: [
      { actionType: "mark_evidence", description: "Marked DNS record", timestamp: "2026-12-06T01:10:00.000Z" },
    ],
    osintCorrelation: {
      entities: [{ id: "e1", type: "Domain", value: "example.com" }],
      relationships: [],
      generatedAt: "2026-12-06T01:15:00.000Z",
    },
    generatedFindings: {
      generatedAt: "2026-12-06T01:20:00.000Z",
      validationSummary: { validatedAt: "2026-12-06T01:20:05.000Z", validCount: 1, totalEvaluated: 1, rejectedCount: 0 },
      findings: [
        {
          findingId: "f1",
          title: "Missing CSP",
          description: "CSP header missing",
          severity: "Medium",
          affectedAssets: ["example.com"],
          sourceModules: ["Security Header Analysis"],
          evidenceReferences: ["Missing CSP"],
          firstObserved: "2026-12-06T01:20:00.000Z",
        },
      ],
      deduplicationHistory: [
        { canonicalFindingId: "f1", mergedFindingIds: ["f2"], deduplicationReason: "semantic_duplicate", mergedAt: "2026-12-06T01:20:02.000Z" },
      ],
      evidenceCatalog: [
        { evidenceId: "ev1", sourceModule: "Security Header Analysis", description: "Missing CSP", collectedAt: "2026-12-06T01:19:00.000Z", findingIds: ["f1"] },
      ],
    },
    customRiskAssessment: {
      overallRiskScore: 72,
      overallRiskCategory: "High",
      assessments: [{ assessmentId: "r1" }],
      assessedAt: "2026-12-06T02:00:00.000Z",
    },
  };

  const tl = buildInvestigationTimeline(fullInv);
  assert.ok(tl.events.length >= 10, `Expected >=10 timeline events, got ${tl.events.length}`);

  // Duplicate prevention
  const wfDuplicates = tl.events.filter((e) => e.title === "Recon Completed");
  assert.strictEqual(wfDuplicates.length, 1, "Duplicate timeline events must be prevented");

  // Chronological ordering
  const tsEvents = tl.events.filter((e) => e.timestampMs !== null);
  for (let i = 1; i < tsEvents.length; i++) {
    assert.ok(tsEvents[i].timestampMs >= tsEvents[i - 1].timestampMs, "Events must be sorted chronologically");
  }

  // Timestamp classification
  assert.ok(tl.summary.occurrenceEvents >= 3, "Should classify Event Occurrence timestamps");
  assert.ok(tl.summary.processingEvents >= 5, "Should classify Processing / Recorded timestamps");
  assert.ok(/latest snapshot/i.test(tl.historicalLimitations), "Must document historical snapshot limitations");

  // Filtering
  const filteredFindings = buildInvestigationTimeline(fullInv, { category: "Finding", severity: "Medium" });
  assert.strictEqual(filteredFindings.events.length, 1);
  assert.strictEqual(filteredFindings.events[0].relatedFindingId, "f1");

  // Missing timestamps handled honestly (never fabricated)
  const missingTsInv = {
    _id: "inv-missing-ts",
    target: "notimestamp.example.com",
    reconData: { domain: { ipv4: ["93.184.216.34"] } }, // no scanMeta.scannedAt
  };
  const missingTl = buildInvestigationTimeline(missingTsInv);
  const reconEv = missingTl.events.find((e) => e.category === "Reconnaissance");
  assert.ok(reconEv && reconEv.timestampAvailable === false && reconEv.timestampLabel === "Timestamp unavailable");

  // Empty investigation
  const emptyTl = buildInvestigationTimeline({});
  assert.deepStrictEqual(emptyTl.events, []);
  console.log("[PASS] Investigation Timeline extraction, ordering, dedup, timestamp honesty & filtering verified");
}

runRelationshipTests();
runTimelineTests();
console.log("\nALL PHASE 4 EXTENSION TESTS PASSED!");
