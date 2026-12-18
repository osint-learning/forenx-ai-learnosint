# ForenX AI LearnOSINT – Phase 5: XAI + OSINT Second-Opinion Validation Engine
## Stage 1: Complete Read-Only Architecture Audit & Implementation Plan

> **Audit Scope:** Strictly read-only inspection of the ForenX AI LearnOSINT repository. No implementation files, schemas, or dependencies were modified.

---

## 1. Executive Summary

ForenX AI LearnOSINT already possesses a mature, deterministic intelligence pipeline across Phases 1–4 of the Advanced Intelligence Series (`intelligenceNormalizer.js`, `provenanceService.js`, `aiFoundationService.js`, `multiToolCorrelationService.js`, `mitreMappingService.js`, `semanticSearchService.js`) and the Phase 2–6 platform (`findingGenerator.js`, `findingConfidenceEngine.js`, `findingValidator.js`, `correlationScorer.js`, `investigationRelationshipsService.js`).

However, the platform currently lacks an **adversarial / independent Second-Opinion Validation Engine** that systematically challenges an existing finding using cross-tool evidence, semantic retrieval, contradiction detection, unsupported-claim checks, and Explainable AI (XAI) reasoning with transparent confidence recalibration proposals and an append-only analyst review workflow.

This audit defines a zero-duplication, deterministic-first architecture that:
- Reuses all Phase 1–4 services directly.
- Evaluates evidence reliability across 7 transparent, grounded dimensions.
- Challenges findings without initiating new network scans or modifying original findings/scores.
- Uses `qwen3:4b` and `nomic-embed-text` (when Ollama is online) strictly for bounded hypothesis generation and XAI explanations, with full deterministic fallback when Ollama is offline.
- Persists analyst review decisions safely in `Investigation.relationshipReviews` under a collision-safe `secondopinion:` namespace (no new MongoDB collection required).

---

## 2. Existing Architecture Analysis

### A. Phase 1 – Intelligence Foundation (`backend/services/intelligence/`)
- **`intelligenceNormalizer.js`**: `normalizeInvestigationIntelligence(investigation)` converts all 12 core record types (`domain_recon`, `dns_analysis`, `whois`, `ssl_tls`, `security_headers`, `technology`, `metadata`, `finding`, `risk_assessment`, `entity`, `evidence`, `event`) into uniform envelopes while preserving `rawReference`.
- **`provenanceService.js`**: `buildProvenance(...)` and `deduplicateSources(...)` track `sourceModule`, `sourceTool`, `originalRecordId`, `observedAt` vs. `collectedAt` (`timestampDistinction`), `evidenceIds`, and non-destructive `transformations`, flagging legacy records via `isLegacyPartial`.
- **`confidenceValidationService.js`**: `buildConfidenceValidationMetadata(...)` maps validation states (`pending`, `supported`, `contradicted`, `inconclusive`, `unverified`), preserves `originalConfidenceScore`, and separates `aiConfidenceScore` from evidence-based confidence.
- **`intelligenceContextManager.js`**: `getInvestigationContext(investigationId, userId, options)` enforces `ObjectId` validation, `protect` + ownership (`403`), and lean `.select(...).lean()` bounded projections.
- **`aiFoundationService.js` & `ollamaService.js`**: `executeStructuredAiTask(...)` provides `<UNTRUSTED_OSINT_DATA>` prompt-injection fencing, `redactSecretsForAi`, strict JSON schema validation, retry/timeout controls, `aiCache` deduplication, `execution` telemetry, and deterministic fallback.

### B. Phase 2 – Multi-Tool Correlation (`backend/services/intelligence/correlation/`)
- **`crossToolAnalyzer.js`**: Identifies cross-tool candidate pairs sharing indicators (`domain`, `ip`, `ns`, `mx`, `tech`, `header`, `ssl_issuer`, `entity_ref`, `evidence_ref`) with non-attribution disclaimers.
- **`evidenceCorrelator.js`**: Deduplicates same-source evidence (`independentSourceCount`), identifies shared/overlapping evidence, and separates `supportingEvidence` from `conflictingEvidence`.
- **`contradictionDetector.js`**: Detects cross-tool conflicts (DNS IP mismatch, server banner vs. technology fingerprint, SSL validity vs. expired-cert findings, explicit conflicting evidence) and distinguishes direct conflicts (`Contradicted`) from temporal gaps (`Pending Review`) and missing timestamps (`Inconclusive`).
- **`multiToolCorrelationService.js`**: Maintains 4 independent score dimensions and persists reviews under `mtc:<correlationId>` in `Investigation.relationshipReviews`.

### C. Phase 3 – MITRE ATT&CK v20.1 (`backend/services/intelligence/mitre/`)
- **`mitreKnowledgeBaseService.js`**: Indexes the pinned Enterprise STIX 2.1 `v20.1` bundle (`26,699` objects, `706` active techniques, `15` tactics).
- **`findingTechniqueAnalyzer.js` & `mitreMappingValidator.js`**: Explicitly distinguish infrastructure exposure from confirmed adversary activity (`adversaryActivityConfirmed: false`) and validate technique IDs and evidence references.
- **`mitreMappingService.js`**: Persists reviews under `mitre:<mappingId>` in `Investigation.relationshipReviews`.

### D. Phase 4 – Semantic Search (`backend/services/intelligence/search/` & `backend/models/InvestigationSemanticRecord.js`)
- **`InvestigationSemanticRecord.js`**: Separate MongoDB collection with unique compound index `{ investigationId: 1, recordId: 1 }`, storing bounded text and `768`-dim `nomic-embed-text` vectors (preventing 16 MB BSON bloat on `Investigation`).
- **`semanticSearchService.js`**: `searchInvestigationSemantics(investigation, options)` executes hybrid vector + keyword + entity retrieval strictly scoped to a single `investigationId` and degrades gracefully to `deterministic_keyword_fallback` when Ollama is offline.

### E. Findings, Evidence, Confidence & Persistence (`backend/models/Investigation.js` & `backend/services/investigation/findings/`)
- **Findings Storage:** Correlated findings are stored in `Investigation.generatedFindings.findings` (with raw recon findings in `reconData.findings`, student findings in `identifiedFindings`/`findings`, and deep findings in `deepFindings`).
- **Evidence Storage:** Cataloged evidence is stored in `Investigation.generatedFindings.evidenceCatalog` (many-to-many via `linkedEvidence` and `relatedFindingIds`), plus manual evidence in `Investigation.evidence`.
- **Confidence Scoring (`findingConfidenceEngine.js`):** Deterministically scores findings (`0–100`) using `SOURCE_RELIABILITY` (`correlationScorer.js`), independent source corroboration bonus, conflict penalty (`-22` to `-36`), detection method (`+2` direct vs. `-18` inferred), and freshness adjustment (`0`, `-3`, `-8`).
- **Validation (`findingValidator.js`):** Checks `VALID_SEVERITIES`, `UNSUPPORTED_CONCLUSION_PATTERNS`, unsubstantiated CVE claims, placeholder evidence, and broken entity/relationship/recon IDs.
- **Analyst Decision Persistence:** `Investigation.relationshipReviews` (`Mixed`, default `{}`) stores append-only `auditTrail` arrays keyed by namespace (`rel_*`, `mtc:*`, `mitre:*`).

---

## 3. Reusable Services and Components

| Existing Asset | Exact Reuse in Second-Opinion Engine |
|---|---|
| `findingConfidenceEngine.js` & `correlationScorer.js` | `SOURCE_RELIABILITY`, `evaluateFreshness`, `detectNewerContradiction`, `classifyFindingConfidence` |
| `findingValidator.js` | `UNSUPPORTED_CONCLUSION_PATTERNS`, CVE-in-evidence validation, placeholder detection |
| `provenanceService.js` | `parseIsoOrNull`, `deduplicateSources`, `timestampDistinction`, `isLegacyPartial` |
| `intelligenceNormalizer.js` | Normalized recon, DNS, SSL, header, technology, entity, evidence, and event records |
| `evidenceCorrelator.js` & `contradictionDetector.js` | Independent source counting, duplicate exclusion, cross-tool contradiction detection |
| `semanticSearchService.js` | Retrieving semantically related supporting or contradicting records within the same investigation |
| `aiFoundationService.js` | `executeStructuredAiTask`, `<UNTRUSTED_OSINT_DATA>` fencing, `redactSecretsForAi`, schema validation |
| `intelligenceFoundationController.js` | `protect` + `loadOwnedInvestigation` (`400`/`403`/`404` ownership checks) |

---

## 4. Identified Gaps

1. **No Adversarial / Second-Opinion Challenge Layer:** Existing `findingValidator.js` checks structural validity at generation time, but does not independently cross-check a finding against *all* other investigation data (correlations, semantic search hits, MITRE mappings, recon raw records, and severity justification).
2. **No Per-Evidence 7-Dimension Reliability Breakdown:** `findingConfidenceEngine.js` computes a single aggregate finding confidence; investigators cannot inspect per-evidence reliability across source quality, independence, freshness, directness, corroboration, consistency, and provenance completeness.
3. **No Overstated-Severity or Assumption Detector:** No deterministic rule currently flags when a `High`/`Critical` severity is assigned to passive informational/header observations lacking exploitability evidence, or when inferred infrastructure sharing is phrased as confirmed attribution.
4. **No Alternative Explanations Contract:** Findings lack structured, explicitly labeled alternative hypotheses (`Observed Facts` vs. `Deterministic Deductions` vs. `AI-Generated Hypotheses`).
5. **No Transparent Second-Opinion Confidence Recalibration Proposal:** There is no side-by-side comparison of `Original Confidence` vs. `Proposed Second-Opinion Confidence` with delta reasoning that preserves the original score untouched.
6. **No `secondopinion:` Analyst Review Workflow or UI:** Investigators cannot Accept, Reject, mark Needs More Evidence, or Dispute a second-opinion assessment with an append-only audit trail.

---

## 5. Proposed Backend Architecture

```mermaid
flowchart TD
    Inv["Investigation Document (Read-Only)"] --> Norm["Phase 1: intelligenceNormalizer & provenanceService"]
    Inv --> MTC["Phase 2: crossToolAnalyzer & contradictionDetector"]
    Inv --> Sem["Phase 4: semanticSearchService (Isolated to investigationId)"]
    Norm --> Rel["evidenceReliabilityEvaluator.js (7-Dimension Scoring)"]
    MTC --> Ver["independentFindingVerifier.js (Deterministic Rules + Unsupported Claims)"]
    Sem --> Ver
    Rel --> Ver
    Ver --> Conf["secondOpinionConfidenceService.js (Transparent Recalibration Proposal)"]
    Ver --> XAI["secondOpinionExplanationService.js (aiFoundationService + Deterministic Fallback)"]
    Conf --> Orch["secondOpinionService.js (Orchestrator + secondopinion: Audit Review)"]
    XAI --> Orch
    Orch --> API["/api/intelligence/investigations/:id/second-opinion*"]
    API --> UI["SecondOpinionPanel.tsx (in InvestigationWorkspace.tsx)"]
```

### Module Responsibilities (`backend/services/intelligence/secondOpinion/`)
1. **`evidenceReliabilityEvaluator.js`**: Computes the 7-dimension reliability score (`0–100`) for each linked/discovered evidence item.
2. **`independentFindingVerifier.js`**: Challenges each finding against deterministic rules (missing evidence, duplicate-source inflation, overstated severity, unsupported attribution/exploit claims, stale evidence, cross-tool contradictions, and semantic counter-evidence).
3. **`secondOpinionConfidenceService.js`**: Computes `proposedConfidence` and `confidenceDelta` transparently while preserving `originalConfidence` verbatim.
4. **`secondOpinionExplanationService.js`**: Produces structured XAI explanations and alternative explanations (`observedFacts`, `deterministicDeductions`, `aiHypotheses`) using `executeStructuredAiTask` (`qwen3:4b`) with deterministic fallback.
5. **`secondOpinionService.js`**: Orchestrates finding-level and investigation-level second-opinion assessments and manages the `secondopinion:` analyst review workflow in `Investigation.relationshipReviews`.

---

## 6. Proposed Evidence Reliability Formula

For each evidence item $e$, seven transparent dimensions (each normalized to `0–100`, or `null` if unavailable) are evaluated:

1. **Source Quality ($Q$):** Derived from `SOURCE_RELIABILITY[sourceModule]` (`correlationScorer.js`), defaulting to `65` for unknown/manual sources.
2. **Source Independence ($I$):** `100` if `sourceModule` is distinct from all other supporting evidence modules on the same finding; `40` if duplicate from the same module.
3. **Evidence Freshness ($F$):** Uses `evaluateFreshness`: `100` if `<= 7d`, `75` if `8–30d`, `45` if `> 30d`, `50` (`"Unavailable"`) if timestamp is missing.
4. **Directness ($D$):** `95` for direct observation (`DNS`, `SSL`, `HTTP Header`, `Website Inspector`), `55` for inferred/correlated links.
5. **Cross-Tool Corroboration ($C$):** `min(100, 40 + independentCorroboratingTools * 30)` based on Phase 2 `crossToolAnalyzer` / `evidenceCorrelator`.
6. **Consistency ($S$):** `100` if zero contradictions affect the evidence/record; `30` if flagged in `contradictionDetector.js` or `verificationStatus === "Conflicting"`.
7. **Provenance Completeness ($P$):** `100` if `sourceModule`, `originalRecordId`, and `observedAt`/`collectedAt` are all present; `60` if `isLegacyPartial`; `25` if missing source/ID.

$$\text{EvidenceReliability}(e) = \text{round}\left(0.22Q + 0.15I + 0.13F + 0.15D + 0.15C + 0.12S + 0.08P\right)$$

Every sub-score and weight is returned in the API response so investigators can inspect the exact math.

---

## 7. Proposed Validation Workflow

For a target finding (or all findings in an investigation, bounded to 30):
1. **Normalize & Gather Context:** Load normalized finding, linked evidence, cross-tool correlations, contradictions, and up to 5 semantically related records via `searchInvestigationSemantics` (deterministic fallback if Ollama is offline).
2. **Evaluate Evidence Reliability:** Score each evidence item and compute `averageEvidenceReliability` and `independentSourceCount`.
3. **Run Deterministic Challenge Rules:**
   - `RULE_NO_EVIDENCE`: Finding has 0 verified evidence items.
   - `RULE_DUPLICATE_INFLATION`: Multiple evidence items originate from the same single module without independent corroboration.
   - `RULE_OVERSTATED_SEVERITY`: `Critical`/`High` severity assigned to passive/missing-header/informational exposure without exploit or exposure evidence.
   - `RULE_UNSUPPORTED_CLAIM`: Matches `UNSUPPORTED_CONCLUSION_PATTERNS`, unverified CVEs, or attribution claims without proof.
   - `RULE_CONTRADICTED`: Contradictory evidence or `contradictionDetector` conflict exists.
   - `RULE_STALE_EVIDENCE`: Newest evidence is `> 30` days old or lacks timestamps.
4. **Assign Second-Opinion Verdict:** `Corroborated`, `Partially Supported`, `Challenged`, `Contradicted`, or `Insufficient Evidence`.
5. **Generate Alternative Explanations & XAI:** Deterministic deductions always produced; optional bounded `qwen3:4b` call adds `aiHypotheses` (clearly labeled `aiGenerated: true`).

---

## 8. Proposed Confidence Analysis

Five separate fields are returned per validated finding—**original scores are never overwritten**:
1. `originalConfidence` (exact persisted score from `generatedFindings`, or `null`).
2. `evidenceReliabilityScore` (weighted 7-dimension mean across supporting evidence).
3. `corroborationStrength` (`Strong` / `Moderate` / `Weak` / `None`, based on independent sources).
4. `contradictionImpact` (negative delta from active contradictions / unsupported claims).
5. `proposedSecondOpinionConfidence` (`clamp(0, 100, originalConfidence + recalibrationDelta)` with explicit `recalibrationReasons[]`).

---

## 9. Proposed XAI Explanation Structure

```json
{
  "evaluatedTarget": { "findingId": "...", "title": "...", "severity": "..." },
  "verdict": "Challenged",
  "whySupportedOrChallenged": "Single-source observation; severity 'High' lacks exploitability evidence.",
  "triggeredRules": ["RULE_SINGLE_SOURCE", "RULE_OVERSTATED_SEVERITY"],
  "influentialEvidence": [{ "evidenceId": "...", "reliabilityScore": 78, "role": "supporting" }],
  "observedFacts": ["HTTP header Content-Security-Policy was absent in Website Inspector scan."],
  "deterministicDeductions": ["Missing CSP weakens XSS defense-in-depth but does not confirm XSS."],
  "alternativeExplanations": {
    "deterministic": ["CSP may be enforced upstream by a reverse proxy/WAF not visible in origin headers."],
    "aiHypotheses": []
  },
  "missingInformation": ["DOM/application-layer XSS verification or WAF header inspection."],
  "limitations": ["Passive OSINT observation cannot confirm runtime exploitability."],
  "confidenceReasoning": "Proposed adjustment -12 due to single-source basis and missing exploit proof."
}
```

---

## 10. Proposed Database and Persistence Design

- **Zero New MongoDB Collections Required:**
  - Second-opinion assessments are deterministic and computed on demand over persisted investigation data (with optional `aiCache` caching for AI hypotheses).
  - Analyst review decisions (`Accepted`, `Rejected`, `Needs More Evidence`, `Disputed`) are stored in the existing `Investigation.relationshipReviews` `Mixed` map under the collision-safe namespace **`secondopinion:<findingId>`**, with an append-only `auditTrail` array (`{ action, status, note, reviewedBy, reviewedAt, preservedOriginalConfidence, proposedConfidence }`).
  - Existing `rel_*`, `mtc:*`, and `mitre:*` entries are untouched.
  - Because only compact review decisions (not vectors or duplicated findings) are stored on `Investigation`, there is zero risk of approaching MongoDB's 16 MB BSON limit.

---

## 11. Proposed API Endpoints

Mounted in `backend/routes/intelligenceRoutes.js`, protected by `protect` + `loadOwnedInvestigation`:
- `GET /api/intelligence/investigations/:id/second-opinion` — Evaluate all correlated findings (bounded, supports `?findingId=`, `?verdict=`, `?useAi=false`).
- `POST /api/intelligence/investigations/:id/second-opinion/evaluate` — Evaluate a specific finding or refresh investigation-wide second-opinion validation (supports `{ findingId, useAi }`).
- `POST /api/intelligence/investigations/:id/second-opinion/:findingId/review` — Submit analyst decision (`Accepted`, `Rejected`, `Needs More Evidence`, `Disputed`) with append-only audit trail.

---

## 12. Proposed Frontend Architecture

- **Location:** Integrate into `InvestigationWorkspace.tsx` as a dedicated **`SECOND OPINION`** (`second-opinion`) tab (plus an optional `Second Opinion` quick-jump button on finding cards in `Correlated Findings`).
- **New Component:** `frontend/src/components/investigation/SecondOpinionPanel.tsx` following ForenX's dark glassmorphism system (`#0b101b`, `#7efeff`, `#00ff99`, amber/rose badges):
  1. Second-Opinion Overview KPIs (`Corroborated`, `Challenged`, `Contradicted`, `Insufficient Evidence`, `Pending Review`) + Ollama status badge.
  2. Finding selector / verdict filter + `Run AI-Assisted Second Opinion` button.
  3. Per-finding cards showing `Original Confidence` vs. `Proposed Second-Opinion Confidence`, `Evidence Reliability Breakdown` (7 bars), `Supporting` vs. `Contradictory` evidence, `Unsupported Claims`, `Alternative Explanations` (`Observed` vs. `Deterministic` vs. `AI Hypothesis`), `XAI Explanation`, `Validation History` (`auditTrail`), and `Accept Validation` / `Needs More Evidence` / `Dispute Assessment` / `Reject Validation` controls.
  4. Navigation links to existing `Findings`, `Evidence`, `OSINT Correlation`, and `MITRE ATT&CK` tabs.

---

## 13. Security and Performance Considerations

- **Security:** `protect` + `loadOwnedInvestigation` (`400`/`403`/`404`) prevents cross-user/cross-investigation access; `<UNTRUSTED_OSINT_DATA>` fencing + `redactSecretsForAi` protects `qwen3:4b` prompts; strict JSON schema validation rejects malformed/ungrounded AI hypotheses; original findings and scores are never mutated.
- **Performance & Hardware (4 GB VRAM / 16 GB RAM):** Evaluations are bounded to max 30 findings; AI hypothesis generation runs only on explicit user request (`useAi: true`) or for top challenged findings (max 3 per batch) using `qwen3:4b` (`num_predict: 260`, `timeout: 15000`, `aiCache` enabled) so `qwen3:4b` and `nomic-embed-text` do not thrash VRAM simultaneously.

---

## 14. Testing Strategy

Create `backend/tests/testPhase5SecondOpinion.js` covering:
1. 7-dimension evidence reliability math & legacy/missing timestamp handling.
2. Deterministic challenge rules (no evidence, duplicate inflation, overstated severity, unsupported CVE/exploit claims, contradictions, stale evidence).
3. Original confidence preservation & transparent recalibration delta.
4. Semantic counter-evidence retrieval isolation (`investigationId` scoped).
5. AI hypothesis schema validation, prompt-injection neutralization, and Ollama offline fallback.
6. Analyst review actions (`Accepted`, `Rejected`, `Needs More Evidence`, `Disputed`) with append-only `secondopinion:` audit trail preserving `rel_*`, `mtc:*`, and `mitre:*`.
7. Cross-user (`403`) & invalid ObjectId (`400`) authorization checks.
8. Full Phase 1–6 regression suites, `tsc --noEmit`, `vite build`, `npm run lint`, and Chrome CDP verification.

---

## 15. File-by-File Implementation Plan

### New Files
- `backend/services/intelligence/secondOpinion/evidenceReliabilityEvaluator.js` — 7-dimension reliability scoring.
- `backend/services/intelligence/secondOpinion/independentFindingVerifier.js` — Deterministic challenge rules & contradiction/claim checks.
- `backend/services/intelligence/secondOpinion/secondOpinionConfidenceService.js` — Transparent confidence recalibration proposal.
- `backend/services/intelligence/secondOpinion/secondOpinionExplanationService.js` — XAI explanation & alternative hypothesis generator.
- `backend/services/intelligence/secondOpinion/secondOpinionService.js` — Orchestrator & `secondopinion:` review workflow.
- `backend/tests/testPhase5SecondOpinion.js` — Dedicated unit, security, and integration tests.
- `frontend/src/components/investigation/SecondOpinionPanel.tsx` — Second-Opinion & XAI UI component.

### Modified Existing Files (Minimal, Backward-Compatible)
- `backend/controllers/intelligenceFoundationController.js` — Add 3 second-opinion endpoint handlers.
- `backend/routes/intelligenceRoutes.js` — Register 3 `/second-opinion` routes.
- `frontend/src/types/intelligenceFoundation.ts` — Add TypeScript interfaces for second-opinion reports and reviews.
- `frontend/src/services/api.ts` — Add `getSecondOpinion`, `evaluateSecondOpinion`, and `reviewSecondOpinion`.
- `frontend/src/pages/InvestigationWorkspace.tsx` — Add `SECOND OPINION` tab and render `SecondOpinionPanel`.

---

## 16. Dependencies and Risks

- **No new npm packages or paid services required.**
- **Risk:** Running `qwen3:4b` and `nomic-embed-text` concurrently on 4 GB VRAM can cause model-swap latency. **Mitigation:** Run deterministic semantic/keyword retrieval first (`useAiQueryInterpretation: false` inside second-opinion pre-checks) and invoke `qwen3:4b` only for bounded XAI hypothesis generation on demand.
- **Risk:** Findings with legacy/partial provenance may lack `observedAt` timestamps. **Mitigation:** Score freshness honestly as `50` (`Unavailable`) and note it in `missingInformation` rather than fabricating timestamps.

---

## 17. Recommended Implementation Stages

1. **Stage 2 – Backend Second-Opinion Engine & APIs:** Implement the 5 backend services, controller/routes, and `testPhase5SecondOpinion.js`; verify with Phase 1–6 regression suites.
2. **Stage 3 – Frontend Second-Opinion UI:** Add TypeScript interfaces, `api.ts` methods, `SecondOpinionPanel.tsx`, and `InvestigationWorkspace.tsx` tab integration.
3. **Stage 4 – Live Verification & Audit:** Run `tsc --noEmit`, `vite build`, `npm run lint`, Chrome CDP verification (desktop, tablet, mobile, review persistence, Ollama-offline fallback), and final `git status` / `git diff --check`.
