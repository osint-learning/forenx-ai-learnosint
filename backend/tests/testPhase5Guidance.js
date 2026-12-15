const assert = require("assert");
const Investigation = require("../models/Investigation");
const {
  generateInvestigationPath,
  generateNextStepRecommendations,
  updateGuidanceStepStatus,
  validateAndResolveDependencies,
  validateAiRationales,
  validateAiNextStepRecommendation,
} = require("../services/investigation/guidance/investigationPathService");
const {
  getBeginnerConceptExplanation,
  getAllBeginnerGlossary,
  buildBeginnerStepGuidance,
  getBeginnerToolGuidance,
  interpretFindingForBeginner,
  explainCommandForBeginner,
  validateAiCommandExplanation,
} = require("../services/investigation/guidance/beginnerGuidanceService");
const {
  buildAnalystStepGuidance,
  interpretFindingForAnalyst,
  explainCommandForAnalyst,
} = require("../services/investigation/guidance/analystGuidanceService");

function buildSampleInvestigation() {
  return {
    _id: "inv-p5-001",
    target: "example.com",
    domain: "example.com",
    reconData: {
      scanMeta: { target: "example.com", scannedAt: "2026-12-06T00:00:00.000Z" },
      domain: { ipv4: ["93.184.216.34"], spf: { raw: "v=spf1 ~all" } },
      headers: {
        findings: [{ header: "Content-Security-Policy", status: "Missing", severity: "High", value: "-" }],
      },
      findings: [
        {
          id: "header-content-security-policy",
          category: "Security Headers",
          title: "Missing Content-Security-Policy",
          severity: "High",
          evidence: "-",
          sourceModule: "Security Header Analysis",
        },
      ],
    },
  };
}

async function runTests() {
  console.log("=== Phase 5 Stage 2: Investigation Path Generator Tests ===");

  const inv = buildSampleInvestigation();
  const invSnapshot = JSON.stringify(inv);

  // 1. Path generation, priority ordering, and immutability of existing intelligence
  const gen1 = await generateInvestigationPath(inv, { useAi: false });
  assert.strictEqual(JSON.stringify(inv), invSnapshot, "Path generation must not mutate investigation");
  assert.ok(gen1.activePath.steps.length >= 5, "Should generate multi-step investigation path");
  assert.ok(gen1.activePath.steps.every((s) => s.isVerifiedFact === false), "Recommendations must be flagged as non-verified facts");

  const pendingSteps = gen1.activePath.steps.filter((s) => s.status === "pending");
  assert.ok(pendingSteps.length >= 2);
  // First pending step should have highest priorityScore among pending
  for (let i = 1; i < pendingSteps.length; i++) {
    assert.ok(pendingSteps[i - 1].priorityScore >= pendingSteps[i].priorityScore || pendingSteps[i - 1].priority !== pendingSteps[i].priority);
  }

  // 2. Stable step IDs and duplicate suppression across repeated runs
  const gen2 = await generateInvestigationPath(inv, { useAi: false });
  assert.deepStrictEqual(
    gen1.activePath.steps.map((s) => s.stepId),
    gen2.activePath.steps.map((s) => s.stepId),
    "Step IDs must be deterministic across runs"
  );
  assert.strictEqual(
    new Set(gen1.activePath.steps.map((s) => s.stepId)).size,
    gen1.activePath.steps.length,
    "Duplicate steps must be suppressed"
  );

  // 3. Step status updates (completed & skipped) and preservation across refresh
  const invWithState = { ...inv, guidanceState: gen1.nextGuidanceState };
  const firstPending = gen1.activePath.steps.find((s) => s.status === "pending");
  const secondPending = gen1.activePath.steps.filter((s) => s.status === "pending")[1];

  const upd1 = updateGuidanceStepStatus({
    investigation: invWithState,
    stepId: firstPending.stepId,
    status: "completed",
    note: "Verified correlation results.",
    userId: "user-1",
  });
  assert.strictEqual(upd1.step.status, "completed");
  assert.strictEqual(upd1.nextGuidanceState.stepHistory.length, 1);

  const upd2 = updateGuidanceStepStatus({
    investigation: { ...invWithState, guidanceState: upd1.nextGuidanceState },
    stepId: secondPending.stepId,
    status: "skipped",
    note: "Deferred to later.",
    userId: "user-1",
  });
  assert.strictEqual(upd2.step.status, "skipped");
  assert.strictEqual(upd2.nextGuidanceState.stepHistory.length, 2);

  // Refreshing path must preserve completed & skipped statuses
  const refreshed = await generateInvestigationPath(
    { ...invWithState, guidanceState: upd2.nextGuidanceState },
    { useAi: false }
  );
  const refreshedFirst = refreshed.activePath.steps.find((s) => s.stepId === firstPending.stepId);
  const refreshedSecond = refreshed.activePath.steps.find((s) => s.stepId === secondPending.stepId);
  assert.strictEqual(refreshedFirst.status, "completed", "Completed status must persist across path refresh");
  assert.strictEqual(refreshedSecond.status, "skipped", "Skipped status must persist across path refresh");
  assert.ok(refreshed.nextGuidanceState.pathHistory.length >= 2, "Path history must be recorded");

  // 4. Blocked steps & preventing manual completion of blocked steps
  const blockedStep = gen1.activePath.steps.find((s) => s.status === "blocked");
  assert.ok(blockedStep && blockedStep.blockedReason, "Prerequisite-missing step must be blocked with reason");
  assert.throws(() => {
    updateGuidanceStepStatus({
      investigation: invWithState,
      stepId: blockedStep.stepId,
      status: "completed",
      userId: "user-1",
    });
  }, /Cannot complete blocked step/i);

  // 5. Empty and incomplete investigation handling
  const emptyPath = await generateInvestigationPath({}, { useAi: false });
  assert.ok(emptyPath.activePath.steps.length >= 1, "Empty investigation should still produce safe blocked/initial guidance");
  assert.ok(emptyPath.activePath.steps.some((s) => s.status === "blocked"), "Incomplete investigation must mark prerequisite steps blocked");

  // 6. AI enrichment with valid JSON response
  const targetStepId = firstPending.stepId;
  const aiOk = await generateInvestigationPath(inv, {
    useAi: true,
    askFn: async () => ({
      success: true,
      model: "mock-qwen3",
      response: JSON.stringify({
        stepRationales: {
          [targetStepId]: "Running OSINT correlation links DNS, SSL, and web observations into structured evidence.",
        },
      }),
    }),
  });
  assert.strictEqual(aiOk.activePath.guidanceSource, "ai_enriched");
  assert.strictEqual(aiOk.activePath.aiModel, "mock-qwen3");
  assert.strictEqual(
    aiOk.activePath.steps.find((s) => s.stepId === targetStepId).rationaleSource,
    "ai_enriched"
  );

  // 7. Malformed AI response rejection (invalid JSON, invented CVE, unexecuted completion claim)
  const validSet = new Set([targetStepId]);
  assert.strictEqual(validateAiRationales("not json", validSet, ""), null);
  assert.strictEqual(
    validateAiRationales(
      JSON.stringify({ stepRationales: { [targetStepId]: "Exploits CVE-2026-99999 actively on this server." } }),
      validSet,
      ""
    ),
    null
  );
  assert.strictEqual(
    validateAiRationales(
      JSON.stringify({ stepRationales: { [targetStepId]: "This step already completed automatically." } }),
      validSet,
      ""
    ),
    null
  );

  const aiMalformed = await generateInvestigationPath(inv, {
    useAi: true,
    askFn: async () => ({ success: true, response: "{broken-json" }),
  });
  assert.strictEqual(aiMalformed.activePath.guidanceSource, "deterministic_fallback");

  // 8. Ollama offline fallback
  const aiOffline = await generateInvestigationPath(inv, {
    useAi: true,
    askFn: async () => {
      throw new Error("ECONNREFUSED 127.0.0.1:11434");
    },
  });
  assert.strictEqual(aiOffline.activePath.guidanceSource, "deterministic_fallback");
  assert.ok(aiOffline.activePath.steps.length >= 5);

  // === Stage 3: Adaptive Investigation Mode Tests ===
  console.log("=== Phase 5 Stage 3: Adaptive Investigation Mode Tests ===");

  // 9. No unnecessary priority changes when investigation data is unchanged
  const unchangedRun = await generateInvestigationPath(
    { ...invWithState, guidanceState: gen1.nextGuidanceState },
    { useAi: false }
  );
  assert.strictEqual(unchangedRun.activePath.priorityChanges.length, 0, "Unchanged data must produce 0 priority changes");

  // 10. Priority adjustment after new entities discovered
  const withNewEntities = {
    ...invWithState,
    guidanceState: gen1.nextGuidanceState,
    osintCorrelation: {
      entities: [
        { id: "e1", type: "Domain", value: "example.com" },
        { id: "e2", type: "IPv4", value: "93.184.216.34" },
      ],
      relationships: [
        { id: "r1", sourceId: "e1", targetId: "e2", type: "resolves_to", directObservation: false },
      ],
    },
  };
  const afterEntities = await generateInvestigationPath(withNewEntities, { useAi: false });
  assert.ok(afterEntities.activePath.priorityChanges.length > 0, "New entities/relationships must trigger priority changes");
  assert.ok(afterEntities.nextGuidanceState.adaptiveHistory.length > 0, "Priority change audit history must be recorded");
  assert.ok(
    afterEntities.activePath.bottlenecks.some((b) => b.type === "unreviewed_relationships"),
    "Unreviewed inferred relationships must be detected as a bottleneck"
  );

  // 11. Priority adjustment after new High/Critical findings & conflict/missing evidence detection
  const withConflictsAndMissing = {
    ...withNewEntities,
    guidanceState: afterEntities.nextGuidanceState,
    generatedFindings: {
      findings: [
        { findingId: "f1", title: "Critical Exposure", severity: "Critical", confidence: 90 },
      ],
      evidenceValidation: {
        missingReferenceCount: 1,
        brokenReferenceCount: 1,
        conflictingEvidenceCount: 2,
      },
    },
  };
  const afterFindings = await generateInvestigationPath(withConflictsAndMissing, { useAi: false });
  const evStep = afterFindings.activePath.steps.find((s) => s.ruleKey === "PATH_EVIDENCE_INTEGRITY");
  assert.ok(evStep && evStep.priority === "Critical", "Missing/conflicting evidence must trigger Critical step");
  assert.ok(afterFindings.activePath.bottlenecks.some((b) => b.type === "incomplete_evidence_validation"));
  assert.ok(afterFindings.activePath.bottlenecks.some((b) => b.type === "unresolved_conflicts"));

  // 12. Risk-based prioritization
  const riskStepBefore = afterFindings.activePath.steps.find((s) => s.ruleKey === "PATH_RISK_ASSESSMENT");
  assert.strictEqual(riskStepBefore.priority, "High");
  const withRisk = {
    ...withConflictsAndMissing,
    guidanceState: afterFindings.nextGuidanceState,
    customRiskAssessment: {
      overallRiskScore: 84,
      overallRiskCategory: "High",
      assessments: [{ assessmentId: "r1", riskScore: 84 }],
    },
  };
  const afterRisk = await generateInvestigationPath(withRisk, { useAi: false });
  const riskStepAfter = afterRisk.activePath.steps.find((s) => s.ruleKey === "PATH_RISK_ASSESSMENT");
  assert.strictEqual(riskStepAfter.priority, "Medium", "Completed risk assessment should lower risk step priority");

  // 13. Alternative paths for blocked steps in incomplete investigation
  assert.ok(emptyPath.activePath.alternativePaths.length > 0, "Blocked steps must produce alternative recommendations");
  assert.ok(emptyPath.activePath.adaptiveSummary && typeof emptyPath.activePath.adaptiveSummary.progressPercent === "number");

  // === Stage 4: Beginner Mode Tests ===
  console.log("=== Phase 5 Stage 4: Beginner Mode Tests ===");

  // 14. Plain-language glossary explanations
  const glossary = getAllBeginnerGlossary();
  assert.ok(Object.keys(glossary).length >= 12, "Glossary should cover core OSINT concepts");
  const dnsConcept = getBeginnerConceptExplanation("dns");
  assert.ok(dnsConcept && dnsConcept.definition && dnsConcept.whyItMatters && dnsConcept.practicalExample);

  // 15. Step guidance & finding interpretation
  const stepGuide = buildBeginnerStepGuidance(gen1.activePath.steps[0]);
  assert.ok(stepGuide.whatItMeans && stepGuide.whyNecessary && stepGuide.whatUserWillDo && stepGuide.whatToLookFor && stepGuide.expectedOutput && stepGuide.whatToDoNext);

  const findingInterp = interpretFindingForBeginner({
    findingId: "f-csp",
    title: "Missing Content-Security-Policy",
    evidenceReferences: ["CSP header missing"],
    recommendations: ["Implement CSP"],
  });
  assert.ok(findingInterp.whatItIndicates && findingInterp.whatItDoesNotProve);
  assert.strictEqual(findingInterp.observedFacts.length, 1);

  // 16. Tool guidance (without duplicating catalog)
  const toolGuide = await getBeginnerToolGuidance("dig");
  assert.ok(toolGuide.whatItDoes && toolGuide.limitations);

  // 17. Command explanation, flag breakdown, passive/active/uncertain classification & safety warnings
  const passiveCmd = await explainCommandForBeginner({ toolName: "dig", command: "dig +short MX example.com", useAi: false });
  assert.match(passiveCmd.activityClassification, /^Passive/);
  assert.ok(passiveCmd.flagBreakdown.some((f) => f.token === "+short"));
  assert.strictEqual(passiveCmd.autoExecuted, false);

  const activeCmd = await explainCommandForBeginner({ toolName: "nmap", command: "nmap -sV -p 80,443 example.com", useAi: false });
  assert.match(activeCmd.activityClassification, /^Active/);
  assert.ok(activeCmd.safetyConsiderations.some((s) => /authorization/i.test(s)));

  const uncertainCmd = await explainCommandForBeginner({ toolName: "customtool", command: "customtool --probe example.com", useAi: false });
  assert.strictEqual(uncertainCmd.activityClassification, "Uncertain");

  // 18. Invalid command input rejected
  await assert.rejects(
    () => explainCommandForBeginner({ toolName: "dig", command: "   " }),
    /required/i
  );

  // 19. AI command explanation valid vs malformed vs offline fallback
  const aiCmdOk = await explainCommandForBeginner({
    toolName: "whois",
    command: "whois example.com",
    useAi: true,
    askFn: async () => ({
      success: true,
      response: JSON.stringify({
        summary: "WHOIS queries public domain registration records to show registrar and nameserver details.",
        expectedOutput: "Displays domain registrar, creation date, and authoritative nameservers.",
      }),
    }),
  });
  assert.strictEqual(aiCmdOk.guidanceSource, "ai");

  assert.strictEqual(validateAiCommandExplanation("bad json", "fallback"), null);
  assert.strictEqual(
    validateAiCommandExplanation(JSON.stringify({ summary: "This command is completely safe and exploits CVE-2026-1234.", expectedOutput: "Output" }), "fallback"),
    null
  );

  const aiCmdOffline = await explainCommandForBeginner({
    toolName: "nslookup",
    command: "nslookup -type=MX example.com",
    useAi: true,
    askFn: async () => {
      throw new Error("Ollama offline");
    },
  });
  assert.strictEqual(aiCmdOffline.guidanceSource, "deterministic_fallback");

  // 20. Investigation schema enum & default (Standard Mode removed; Beginner default)
  const expPath = Investigation.schema.path("experienceLevel");
  assert.deepStrictEqual(expPath.enumValues, ["beginner", "analyst"]);
  assert.strictEqual(expPath.defaultValue, "beginner");
  assert.ok(!expPath.enumValues.includes("standard"), "standard mode must be removed from schema");

  // 21. Analyst Mode step guidance, finding interpretation & command explanation
  const analystStepGuide = buildAnalystStepGuidance(gen1.activePath.steps[0], gen1.activePath.snapshotSummary);
  assert.ok(analystStepGuide.technicalReasoning);
  assert.ok(analystStepGuide.entityRelationshipContext);
  assert.ok(analystStepGuide.evidenceProvenance);
  assert.ok(analystStepGuide.confidenceAndRiskContext);
  assert.ok(analystStepGuide.limitationsAndValidation);
  assert.ok(analystStepGuide.advancedToolGuidance && analystStepGuide.advancedToolGuidance.autoExecuted === false);

  const analystFindingInterp = interpretFindingForAnalyst({
    findingId: "f-csp",
    title: "Missing Content-Security-Policy",
    severity: "High",
    confidence: 82,
    evidenceReferences: ["CSP header missing"],
  });
  assert.strictEqual(analystFindingInterp.confidence, 82);
  assert.ok(analystFindingInterp.falsePositiveConsiderations);

  const analystCmd = explainCommandForAnalyst({ toolName: "nmap", command: "nmap -sV -p 80,443 example.com" });
  assert.strictEqual(analystCmd.activityClassification, "active");
  assert.strictEqual(analystCmd.autoExecuted, false);

  // 22. AI-Based Next-Step Recommendations (deterministic + mode-aware + state-driven)
  const recBeginner = await generateNextStepRecommendations(inv, { mode: "beginner", useAi: false });
  const recAnalyst = await generateNextStepRecommendations(inv, { mode: "analyst", useAi: false });
  assert.strictEqual(recBeginner.mode, "beginner");
  assert.strictEqual(recAnalyst.mode, "analyst");
  assert.ok(recBeginner.recommendedNextAction && recBeginner.reason && recBeginner.expectedOutcome);
  assert.ok(Array.isArray(recBeginner.supportingContext) && recBeginner.supportingContext.length > 0);
  assert.ok(["High", "Medium", "Low"].includes(recBeginner.priority));
  assert.strictEqual(typeof recBeginner.confidence, "number");
  assert.ok(Array.isArray(recBeginner.alternativeActions));
  assert.ok(recBeginner.limitations);
  assert.notStrictEqual(recBeginner.reason, recAnalyst.reason, "Beginner and Analyst reasons should adapt presentation");

  // 23. Recommendation updates when investigation state changes
  const invAfterRisk = {
    ...inv,
    customRiskAssessment: { overallRiskScore: 74, assessments: [{ findingId: "f-1" }] },
  };
  const recAfterRisk = await generateNextStepRecommendations(invAfterRisk, { mode: "analyst", useAi: false });
  assert.notStrictEqual(recAnalyst.dataFingerprint, recAfterRisk.dataFingerprint);

  // 24. Recommendation AI enrichment vs malformed vs offline fallback + immutability
  const beforeFindingsJson = JSON.stringify(inv.generatedFindings);
  const recAiOk = await generateNextStepRecommendations(inv, {
    mode: "analyst",
    useAi: true,
    askFn: async () => ({
      success: true,
      model: "qwen3:4b",
      response: JSON.stringify({
        recommendedNextAction: "Review unreviewed inferred relationships in Investigation Relationships",
        reason: "One inferred relationship lacks analyst verification against primary DNS/TLS provenance.",
        expectedOutcome: "Establishes verified pivot edges prior to risk scoring.",
        limitations: "Guidance does not modify finding confidence or risk scores; no tools auto-executed.",
      }),
    }),
  });
  assert.strictEqual(recAiOk.guidanceSource, "ai_enriched");
  assert.strictEqual(JSON.stringify(inv.generatedFindings), beforeFindingsJson, "Findings must remain immutable");

  assert.strictEqual(validateAiNextStepRecommendation("not json", ""), null);
  assert.strictEqual(
    validateAiNextStepRecommendation(
      JSON.stringify({
        recommendedNextAction: "Exploit CVE-2026-9999 immediately",
        reason: "Confirmed compromise on host.",
        expectedOutcome: "Shell access",
        limitations: "None at all for this step.",
      }),
      ""
    ),
    null
  );

  const recAiOffline = await generateNextStepRecommendations(inv, {
    mode: "beginner",
    useAi: true,
    askFn: async () => {
      throw new Error("Ollama offline");
    },
  });
  assert.strictEqual(recAiOffline.guidanceSource, "deterministic_fallback");

  // 25. Blocked investigation state still yields alternativeActions
  const blockedInv = { target: "blocked.example", domain: "blocked.example" };
  const recBlocked = await generateNextStepRecommendations(blockedInv, { mode: "analyst", useAi: false });
  assert.ok(recBlocked.alternativeActions.length > 0, "Alternative actions should be provided when steps are blocked");

  // 26. Stage 3 Step dependencies, invalid/circular prevention, re-evaluation & related counts
  const corrStep = gen1.activePath.steps.find((s) => s.ruleKey === "PATH_OSINT_CORRELATION");
  const reconStep = gen1.activePath.steps.find((s) => s.ruleKey === "PATH_RECON_INSPECTION");
  assert.ok(corrStep && reconStep);
  assert.ok(corrStep.dependsOn.includes(reconStep.stepId), "Correlation step should depend on Recon step");
  assert.strictEqual(corrStep.relatedFindingsCount, null, "Unavailable generatedFindings should yield null (not fabricated 0)");

  const withGenPath = await generateInvestigationPath({
    ...inv,
    generatedFindings: {
      findings: [{ findingId: "f-1", title: "Missing CSP", severity: "High", confidence: 85 }],
      evidenceCatalog: [{ evidenceId: "ev-1", title: "CSP Header", sourceModule: "Headers" }],
    },
  });
  const withGenCorr = withGenPath.activePath.steps.find((s) => s.ruleKey === "PATH_OSINT_CORRELATION");
  assert.strictEqual(withGenCorr.relatedFindingsCount, 1);
  assert.strictEqual(withGenCorr.relatedEvidenceCount, 1);

  // Invalid & circular dependency prevention
  const cycleInput = [
    { stepId: "step_a", ruleKey: "A", title: "Step A", status: "pending", dependsOn: ["step_b", "step_nonexistent", "step_a"] },
    { stepId: "step_b", ruleKey: "B", title: "Step B", status: "pending", dependsOn: ["step_a"] },
  ];
  const resolvedCycle = validateAndResolveDependencies(cycleInput);
  const resA = resolvedCycle.find((s) => s.stepId === "step_a");
  const resB = resolvedCycle.find((s) => s.stepId === "step_b");
  assert.ok(!resA.dependsOn.includes("step_nonexistent"), "Invalid dependency must be ignored");
  assert.ok(!resA.dependsOn.includes("step_a"), "Self dependency must be rejected");
  assert.ok(!(resA.dependsOn.includes("step_b") && resB.dependsOn.includes("step_a")), "Circular dependency must be prevented");

  // Dependency re-evaluation on step completion (never auto-completes dependent step)
  const afterReconDone = updateGuidanceStepStatus({
    investigation: { ...inv, guidanceState: gen1.nextGuidanceState },
    stepId: reconStep.stepId,
    status: "completed",
    userId: "user-1",
  });
  const updatedCorr = afterReconDone.nextGuidanceState.activePath.steps.find((s) => s.stepId === corrStep.stepId);
  assert.strictEqual(updatedCorr.prerequisitesMet, true, "Dependent step should reflect completed prerequisite");
  assert.strictEqual(updatedCorr.status, "pending", "Dependent step must NOT be auto-completed");

  console.log("ALL PHASE 5 STAGE 2, 3, 4 & ENHANCEMENT TESTS PASSED!");
}

runTests().catch((err) => {
  console.error("Phase 5 Stage 2 test failed:", err);
  process.exit(1);
});
