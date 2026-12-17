# ForenX AI LearnOSINT – XAI + OSINT Second-Opinion Validation
## Stage 2: Backend Implementation Report

---

## 1. Implemented Architecture

The Stage 2 backend implements a deterministic-first, adversarial **XAI + OSINT Second-Opinion Validation Engine** under `backend/services/intelligence/secondOpinion/`. It independently challenges existing ForenX findings using Phase 1–4 intelligence services without mutating original findings, evidence, confidence scores, or prior analyst decisions.

---

## 2. New Files & Responsibilities

- `backend/services/intelligence/secondOpinion/evidenceReliabilityEvaluator.js` — Evaluates each evidence record across 7 documented dimensions (`sourceQuality`, `sourceIndependence`, `evidenceFreshness`, `evidenceDirectness`, `crossToolCorroboration`, `evidenceConsistency`, `provenanceCompleteness`) while deduplicating same-source duplicates.
- `backend/services/intelligence/secondOpinion/independentFindingVerifier.js` — Deterministically challenges findings against missing evidence, duplicate inflation, contradictions, unsupported exploit/CVE claims (`findingValidator.js`), unsupported attribution, overstated severity, stale evidence, and single-source reliance.
- `backend/services/intelligence/secondOpinion/secondOpinionConfidenceService.js` — Produces a transparent confidence breakdown keeping `originalConfidence`, `evidenceReliability`, `corroborationStrength`, `contradictionImpact`, and `proposedSecondOpinionConfidence` separate.
- `backend/services/intelligence/secondOpinion/secondOpinionExplanationService.js` — Generates structured XAI explanations and alternative explanations classifying every statement as `OBSERVED_FACT`, `DETERMINISTIC_INFERENCE`, or `AI_HYPOTHESIS`, with optional `qwen3:4b` reasoning via `aiFoundationService.js` and deterministic fallback.
- `backend/services/intelligence/secondOpinion/secondOpinionService.js` — Orchestrates bounded investigation evaluations (max 30 findings) and persists analyst review decisions in `Investigation.relationshipReviews` under `secondopinion:<findingId>`.
- `backend/tests/testPhase5SecondOpinion.js` — Comprehensive 20-scenario deterministic test suite (runs without requiring Ollama).

---

## 3. Modified Files & Reasons

- `backend/controllers/intelligenceFoundationController.js` — Added `getSecondOpinionEndpoint`, `evaluateSecondOpinionEndpoint`, and `reviewSecondOpinionEndpoint` using `protect` + `loadOwnedInvestigation`.
- `backend/routes/intelligenceRoutes.js` — Registered the three `/second-opinion` routes under `/api/intelligence`.

---

## 4. Evidence Reliability Scoring Methodology

Each unique evidence record is scored deterministically (`0–100`):
$$\text{Score} = \text{round}(0.22Q + 0.15I + 0.13F + 0.15D + 0.15C + 0.12S + 0.08P)$$
- **$Q$ (Source Quality):** `SOURCE_RELIABILITY[sourceModule]` (`65` baseline for unregistered, `40` if missing).
- **$I$ (Source Independence):** `100` if unique module on finding, `45` if shared with another item on the finding, `25` if duplicate.
- **$F$ (Evidence Freshness):** `100` (`<=7d`), `75` (`8–30d`), `45` (`>30d`), `50` (`Unavailable` when timestamp is missing).
- **$D$ (Evidence Directness):** `95` direct observation, `55` inferred/correlated.
- **$C$ (Cross-Tool Corroboration):** `min(100, 40 + corroboratingTools * 30)`.
- **$S$ (Evidence Consistency):** `100` consistent, `30` conflicting.
- **$P$ (Provenance Completeness):** `40` (`sourceModule`) + `30` (`identifier`) + `30` (`timestamp`), min `20`.

---

## 5. Independent Verification Logic

Verdicts assigned deterministically (`Supported`, `Partially Supported`, `Contradicted`, `Insufficient Evidence`, `Unable to Assess`) via rules:
- `RULE_MISSING_EVIDENCE`
- `RULE_DUPLICATE_EVIDENCE_INFLATION`
- `RULE_CONTRADICTORY_EVIDENCE`
- `RULE_UNSUPPORTED_EXPLOIT_CLAIM`
- `RULE_UNSUPPORTED_ATTRIBUTION`
- `RULE_OVERSTATED_SEVERITY`
- `RULE_MISSING_PROVENANCE_TIMESTAMP`
- `RULE_STALE_EVIDENCE`
- `RULE_SINGLE_SOURCE_CORROBORATION`

---

## 6. Confidence Calculation Methodology

$$\text{Proposed} = \text{clamp}\big(5, 98, \text{round}(0.55 \times \text{Original} + 0.45 \times \text{Reliability}) + \text{CorroborationBonus} + \text{ContradictionImpact} + \text{UnsupportedPenalty} + \text{StalePenalty}\big)$$
- Returns `recalibrationAvailable: false` and `proposedSecondOpinionConfidence: null` when `originalConfidence` or `evidenceReliability` is missing.
- Never mutates `finding.confidence`.

---

## 7. XAI Explanation Structure

Every assessment returns `findingEvaluated`, `validationOutcome`, `supportingEvidence`, `contradictoryEvidence`, `evidenceReliabilityBreakdown`, `rulesTriggered`, `confidenceAnalysis`, `missingEvidence`, `unsupportedClaims`, `observedFacts` (`OBSERVED_FACT`), `deterministicInferences` (`DETERMINISTIC_INFERENCE`), `alternativeExplanations` (`DETERMINISTIC_INFERENCE`), `aiHypotheses` (`AI_HYPOTHESIS`), `investigationLimitations`, and `recommendedNextSteps`.

---

## 8. AI Integration & Fallback Behavior

- Uses `executeStructuredAiTask` (`qwen3:4b`, `timeout: 12000`, `numPredict: 260`, `aiCache` enabled) only when `useAi: true` (bounded to max 3 findings per batch).
- Sanitizes untrusted OSINT text (`<UNTRUSTED_OSINT_DATA>` fencing + `redactSecretsForAi`) and validates JSON against a strict schema.
- Falls back cleanly to deterministic XAI and alternative explanations when Ollama is offline or returns malformed JSON.

---

## 9. Persistence & Review Implementation

- Stored in `Investigation.relationshipReviews` under `secondopinion:<findingId>` with an append-only `auditTrail` recording `action`, `status`, `note`, `reviewedBy`, `reviewedAt`, `validationId`, `assessmentVersion`, `preservedOriginalConfidence`, and `proposedConfidence`.
- Valid actions: `Accepted`, `Rejected`, `Needs More Evidence`, `Disputed` (notes required for `Rejected`/`Disputed`).
- Preserves all `rel_*`, `mtc:*`, and `mitre:*` review namespaces untouched.

---

## 10. API Endpoint Documentation

- `GET /api/intelligence/investigations/:id/second-opinion` — Retrieve second-opinion assessments and review history (`?findingId=`, `?verdict=`, `?useAi=`, `?includeSemanticSearch=`).
- `POST /api/intelligence/investigations/:id/second-opinion/evaluate` — Run second-opinion validation (`{ findingId, verdict, useAi, includeSemanticSearch }`).
- `POST /api/intelligence/investigations/:id/second-opinion/:findingId/review` — Append analyst review decision (`{ action, note }`).

---

## 11. Security Protections

- `protect` authentication + `loadOwnedInvestigation` (`400`/`403`/`404`) ownership isolation.
- Prompt-injection neutralization, secret redaction, strict JSON schema validation, bounded finding/evidence processing, and zero external/active network scans.

---

## 12. Test Results

- `node backend\tests\testPhase5SecondOpinion.js` — **Exit `0`**: `ALL PHASE 5 SECOND-OPINION VALIDATION TESTS PASSED!` (20 scenarios verified without Ollama).

---

## 13. Regression Results

- `testPhase1IntelligenceFoundation.js` — **Exit `0`**
- `testPhase2MultiToolCorrelation.js` — **Exit `0`**
- `testPhase3MitreMapping.js` — **Exit `0`**
- `testPhase3FindingIntelligence.js` — **Exit `0`**
- `testPhase4InvestigationGraph.js` — **Exit `0`**
- `testPhase4RelationshipsAndTimeline.js` — **Exit `0`**
- `testPhase5Guidance.js` — **Exit `0`**
- `testPhase4SemanticSearch.js` — **PASS**
- `testPhase6UnifiedDashboard.js` — **PASS**
- `testIntegratedReport.js` — **PASS**
- `testReportExport.js` — **PASS**

---

## 14. Known Limitations

- `useAi` is bounded to the first 3 findings in a batch to prevent VRAM/latency spikes on 4 GB VRAM hardware; individual findings can be evaluated with `{ findingId, useAi: true }`.
- Frontend UI (`SecondOpinionPanel.tsx`) is not yet implemented (deferred to Stage 3 per plan).

---

## 15. Remaining Frontend Work (Stage 3)

- Add TypeScript interfaces (`frontend/src/types/intelligenceFoundation.ts`) and API methods (`frontend/src/services/api.ts`).
- Build `SecondOpinionPanel.tsx` and integrate the `SECOND OPINION` tab into `InvestigationWorkspace.tsx`.
- Run `tsc --noEmit`, `vite build`, `npm run lint`, and live Chrome CDP verification.
