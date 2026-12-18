# ForenX AI LearnOSINT – Phase 7
## Stage 1: Unified Intelligence Integration Architecture Audit

> **Audit Scope:** Strictly read-only inspection of the ForenX AI LearnOSINT repository. No source code, schemas, dependencies, or Git history were modified.

---

## 1. Executive Summary

ForenX AI LearnOSINT now has **five independently implemented and verified Advanced Intelligence systems**:
1. **AI-Assisted Multi-Tool Finding Correlation** (`multiToolCorrelationService.js`)
2. **AI-Assisted MITRE ATT&CK v20.1 Mapping** (`mitreMappingService.js`)
3. **AI-Powered Semantic Search** (`semanticSearchService.js`, `InvestigationSemanticRecord.js`)
4. **XAI + OSINT Second-Opinion Validation** (`secondOpinionService.js`)
5. **Cyber Entity Relationship & Event Clustering** (`entityClusteringService.js`)

Direct code inspection confirms that while all five systems share Phase 1 foundations (`intelligenceNormalizer.js`, `provenanceService.js`, `aiFoundationService.js`) and collision-safe namespaces inside `Investigation.relationshipReviews`, **they currently run as isolated silos**. Core downstream consumers—`integratedReportService.js`, `intelligenceDashboardService.js`, `investigationPathService.js`, `riskAssessmentEngine.js`, and `intelligenceContextManager.js`—do not yet consume or orchestrate any of the five modules, and `InvestigationWorkspace.tsx` renders 16 separate tabs without a unified intelligence overview.

This audit defines a zero-duplication **Unified Intelligence Orchestrator** (`unifiedIntelligenceService.js`) and incremental integration plan that connects all five systems into the workspace, guidance, reporting, and dashboard while preserving original scores, review namespaces, and 4 GB VRAM hardware safety.

---

## 2. Current Architecture

- **Core Platform (Phases 1–6):** `Investigation.js` stores `reconData`, `osintCorrelation`, `generatedFindings`, `customRiskAssessment`, `attackSurfaceMap`, `guidanceState`, and `relationshipReviews`.
- **Advanced Intelligence Layer (`backend/services/intelligence/`):**
  - `correlation/`: `multiToolCorrelationService.js` (`mtc:` namespace)
  - `mitre/`: `mitreMappingService.js` (`mitre:` namespace, STIX 2.1 `v20.1` KB)
  - `search/`: `semanticSearchService.js` + `InvestigationSemanticRecord` collection (`768`-dim `nomic-embed-text` vectors)
  - `secondOpinion/`: `secondOpinionService.js` (`secondopinion:` namespace)
  - `clustering/`: `entityClusteringService.js` (`cluster:` namespace)
- **API Layer:** `backend/routes/intelligenceRoutes.js` and `backend/controllers/intelligenceFoundationController.js` expose individual endpoints per module, all protected by `protect` + `loadOwnedInvestigation`.

---

## 3. Existing Intelligence Services

| Service | Input Dependencies | Output & Namespace | Frontend Component |
|---|---|---|---|
| `multiToolCorrelationService.js` | `intelligenceNormalizer`, `crossToolAnalyzer`, `semanticCorrelator`, `contradictionDetector` | Cross-tool pairs, 4 score dimensions, `mtc:` reviews | `MultiToolCorrelationPanel.tsx` |
| `mitreMappingService.js` | `intelligenceNormalizer`, `mitreKnowledgeBaseService` (`v20.1`), `findingTechniqueAnalyzer` | Technique mappings, 5 dimensions, `mitre:` reviews | `MitreAttackPanel.tsx` |
| `semanticSearchService.js` | `InvestigationSemanticRecord`, `embeddingService` (`nomic-embed-text`) | Hybrid vector + keyword results scoped to `investigationId` | `SemanticSearchPanel.tsx` |
| `secondOpinionService.js` | `intelligenceNormalizer`, `crossToolAnalyzer`, `contradictionDetector`, `evidenceReliabilityEvaluator`, `findingValidator` | 7-dim reliability, `proposedSecondOpinionConfidence`, XAI, `secondopinion:` reviews | `SecondOpinionPanel.tsx` |
| `entityClusteringService.js` | `entityExtractor`, `investigationGraphService`, `crossToolAnalyzer`, `investigationTimelineService`, `evidenceReliabilityEvaluator` | Entity clusters, 15m event clusters, confidence, `cluster:` reviews | `EntityClusteringPanel.tsx` |

---

## 4. Current Data Flow

```
Investigation Objective -> Target -> Recon Engine (reconData)
  -> Entity Extraction & Correlation (osintCorrelation)
  -> Finding Generator & Confidence (generatedFindings)
  -> Risk Assessment (customRiskAssessment) -> Reports & Unified Dashboard
  -> Guidance Path (guidanceState) -> Graph & Timeline
```

**Disconnected Parallel Branches (Observed in Code):**
- `integratedReportService.js` imports only `entityNormalizer`, `investigationTimelineService`, and `beginnerGuidanceService` — it does **not** include Multi-Tool Correlations, MITRE ATT&CK Mappings, Second-Opinion Verdicts, or Entity/Event Clusters.
- `intelligenceDashboardService.js` queries `Investigation` projections only — no aggregation of `mtc:`, `mitre:`, `secondopinion:`, or `cluster:` intelligence.
- `investigationPathService.js` does not factor in unreviewed contradictions, unreviewed Second-Opinion challenges, or unclustered/disputed clusters.
- `intelligenceContextManager.js` `moduleAvailability` tracks `recon`, `entities`, `relationships`, `findings`, `evidence`, `riskAssessment`, `attackSurface`, `timeline`, `guidance` — missing `multiToolCorrelation`, `mitreMappings`, `semanticIndex`, `secondOpinion`, and `entityClustering`.

---

## 5. Cross-Feature Integration Gaps

1. **No Unified Orchestrator:** Loading all 5 modules requires 5+ separate HTTP requests and redundantly recomputes `normalizeInvestigationIntelligence(inv)` and `detectContradictions(...)` 4–5 times.
2. **Siloed Findings Enrichment:** A finding card in `Correlated Findings` does not show its linked `mtc:` correlations, `mitre:` techniques, `secondopinion:` verdict/reliability, or `cluster:` membership.
3. **Report & Dashboard Exclusion:** `IntegratedReportModal` / PDF / JSON exports and `UnifiedIntelligenceDashboard` omit the 5 Advanced Intelligence outputs.
4. **Guidance Blindness:** `investigationPathService.js` cannot recommend "Review 2 Contradicted Second-Opinion Findings" or "Inspect 3 Unreviewed Entity Clusters".
5. **16-Tab Workspace Crowding:** `InvestigationWorkspace.tsx` has 16 flat tab buttons without a consolidated **Intelligence Summary** landing view or cross-module badges.

---

## 6. Data Contract Compatibility

- **Compatible Foundations:** All 5 systems accept a lean `Investigation` document, use `stableId` prefixes (`rel_`, `mtc:`, `mitre:`, `so_`, `clu_`, `evc_`), and classify statements consistently (`OBSERVED_FACT`, `DETERMINISTIC_INFERENCE`, `SEMANTIC_SUGGESTION`, `AI_HYPOTHESIS`).
- **Contract Differences to Bridge:**
  - Findings use `findingId` in `generatedFindings.findings`, `recordId` in `intelligenceNormalizer`, and `findingEvaluated.findingId` in `secondOpinionService`. A unified finding-index map keyed by `findingId` can link all 5 views cleanly without altering any underlying schema.
  - Review statuses vary slightly (`Accepted`, `Rejected`, `Disputed`, `Further Investigation`, `Needs More Evidence`, `Merged (Analyst Decision)`, `Separated (Analyst Decision)`). The orchestrator should preserve exact module statuses while computing a normalized summary (`reviewed` vs `pending` vs `disputed`).

---

## 7. Unified Orchestration Recommendation

Create a single read-only orchestrator: **`backend/services/intelligence/unifiedIntelligenceService.js`**.
- **Shared Pre-Computation (Run Once):**
  1. Load owned investigation via `loadOwnedInvestigation` (`protect` + `400`/`403`/`404`).
  2. Compute `normalizeInvestigationIntelligence(inv)` and `detectContradictions(normalized.records)` **once** and pass `{ normalized, contradictions }` into downstream services.
- **Deterministic-First Execution (`useAi: false` by default):**
  - Run `multiToolCorrelationService`, `mitreMappingService`, `secondOpinionService`, `entityClusteringService`, and `getSemanticIndexStatus` in `Promise.allSettled(...)` so a single module error degrades gracefully to `partialResults` with `moduleStatus: "error" | "available" | "unavailable"`.
- **Per-Finding Cross-Reference Index:**
  - Build `findingIntelligenceIndex[findingId]` linking: `correlations[]`, `mitreTechniques[]`, `secondOpinionVerdict` + `proposedConfidence`, `clusterIds[]`, and `semanticIndexIndexed: boolean`.
- **Concurrency & Bounds:**
  - Deduplicate in-flight orchestration per `investigationId` (`inFlightMap`), enforce `MAX_FINDINGS = 30` / `MAX_ENTITIES = 500`, and keep `useAi` opt-in.

---

## 8. Risk and Confidence Strategy

- **Never Overwrite Module Scores:** Preserve `customRiskAssessment.overallScore`, `finding.confidence`, `secondOpinion.proposedSecondOpinionConfidence`, `mitre.mappingConfidenceScore`, and `cluster.confidence.score` as distinct, labeled dimensions.
- **Cross-Module Propagation (Read-Only):**
  - Display `Original Finding Confidence` alongside `Second-Opinion Proposed Confidence` and `Contradictions Count` in `Unified Summary` and `Integrated Reports`.
  - Keep `AI_HYPOTHESIS` strictly excluded from deterministic confidence calculations so one AI hypothesis can never corroborate another AI hypothesis.

---

## 9. Frontend Integration Strategy

Reuse existing components inside `InvestigationWorkspace.tsx` without replacing them:
1. **Grouped / Compact Workspace Navigation:** Keep all 16 tabs accessible (zero broken tabs), and add a **`UNIFIED INTELLIGENCE`** overview tab (`UnifiedIntelligencePanel.tsx`) summarizing:
   - Module readiness badges (Correlations, MITRE, Semantic Index, Second Opinion, Clusters)
   - Cross-referenced Findings Matrix (linking each finding to its MITRE IDs, Second-Opinion verdict, and Cluster IDs with 1-click tab jumps)
   - Pending Analyst Reviews Queue across `mtc:`, `mitre:`, `secondopinion:`, and `cluster:`
2. **Integrated Report & Dashboard:** Add optional collapsible **Advanced Intelligence Summary** sections to `IntegratedReportModal.tsx` and `UnifiedIntelligenceDashboard.tsx`.

---

## 10. Local AI Architecture

- **Models:** `qwen3:4b` (chat/reasoning) and `nomic-embed-text` (embeddings, `768`-dim) via `ollamaService.js` and `aiFoundationService.js`.
- **Hardware Guardrails (RTX 3050 4 GB VRAM / 16 GB RAM):**
  - Orchestrator defaults to `useAi: false` (0 VRAM, `< 150ms` deterministic execution).
  - Never run `qwen3:4b` and `nomic-embed-text` simultaneously inside unified orchestration; semantic search uses already-persisted `InvestigationSemanticRecord` vectors.
  - All AI calls go through `executeStructuredAiTask` (`<UNTRUSTED_OSINT_DATA>` fencing, `redactSecretsForAi`, strict JSON schema validation, `aiCache`, deterministic fallback when Ollama is offline).

---

## 11. Security and Data Integrity

- **Ownership & Isolation:** `protect` + `loadOwnedInvestigation` on every endpoint; `InvestigationSemanticRecord` queries strictly filtered by `investigationId`.
- **Namespace Preservation:** `rel_*`, `mtc:*`, `mitre:*`, `secondopinion:*`, and `cluster:*` remain isolated and append-only.
- **No Unintended Writes:** Unified orchestration is strictly read-only (`GET` never mutates `Investigation`).

---

## 12. Performance Considerations

- Eliminating redundant `normalizeInvestigationIntelligence` + `detectContradictions` calls across 5 services saves ~4x CPU work per request.
- `Promise.allSettled` parallelizes independent deterministic evaluations (`< 200ms` total deterministic latency).
- In-flight request coalescing prevents duplicate computation on rapid tab switching.

---

## 13. Recommended Implementation Phases

1. **Phase 7 – Stage 2 (Backend Unified Orchestrator & APIs):**
   - Implement `unifiedIntelligenceService.js`, extend `intelligenceContextManager.js` `moduleAvailability`, add `GET /api/intelligence/investigations/:id/unified` & `POST .../unified/refresh`, add `testPhase7UnifiedIntelligence.js`.
2. **Phase 7 – Stage 3 (Guidance, Reporting & Dashboard Integration):**
   - Feed unified contradiction/review/cluster signals into `investigationPathService.js` (read-only), `integratedReportService.js` (optional `advancedIntelligence` summary block), and `intelligenceDashboardService.js`.
3. **Phase 7 – Stage 4 (Frontend Unified Workspace & Verification):**
   - Create `UnifiedIntelligencePanel.tsx`, wire `UNIFIED INTELLIGENCE` tab in `InvestigationWorkspace.tsx`, run `tsc`/`vite build`/`lint`, Chrome CDP across Desktop/Tablet/Mobile, Ollama online/offline, and full Phase 1–7 regression suites.

---

## 14. File-by-File Impact Assessment

- **New Backend:** `backend/services/intelligence/unifiedIntelligenceService.js`, `backend/tests/testPhase7UnifiedIntelligence.js`
- **Modified Backend (Additive):** `backend/services/intelligence/intelligenceContextManager.js`, `backend/controllers/intelligenceFoundationController.js`, `backend/routes/intelligenceRoutes.js`, `backend/services/investigation/integratedReportService.js`, `backend/services/investigation/guidance/investigationPathService.js`
- **New Frontend:** `frontend/src/types/unifiedIntelligence.ts`, `frontend/src/components/intelligence/UnifiedIntelligencePanel.tsx`
- **Modified Frontend (Additive):** `frontend/src/services/api.ts`, `frontend/src/pages/InvestigationWorkspace.tsx`

---

## 15. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Simultaneous `qwen3:4b` + `nomic-embed-text` VRAM thrashing on 4 GB GPU | Keep `useAi: false` default in unified GET; never trigger bulk embedding inside unified orchestration |
| Slow or failing single module blocking unified view | Execute modules via `Promise.allSettled` with partial-result fallback |
| Overwriting or conflating module confidence scores | Keep all 5 confidence/risk dimensions in separate, explicitly labeled fields |
| Review namespace collisions | Strictly read/write via existing `mtc:`, `mitre:`, `secondopinion:`, `cluster:` prefixes |

---

## 16. Final Architecture Diagram

```mermaid
flowchart TD
    Inv["Investigation + SemanticRecords"] --> Ctx["Shared Context & Normalizer (Run Once)"]
    Ctx --> MTC["Multi-Tool Correlation (mtc:)"]
    Ctx --> MITRE["MITRE ATT&CK v20.1 (mitre:)"]
    Ctx --> SO["Second-Opinion Validation (secondopinion:)"]
    Ctx --> CLU["Entity & Event Clustering (cluster:)"]
    Ctx --> SEM["Semantic Search Index Status"]
    MTC --> Orch["unifiedIntelligenceService.js (Promise.allSettled + Cross-Ref Index)"]
    MITRE --> Orch
    SO --> Orch
    CLU --> Orch
    SEM --> Orch
    Orch --> API["/api/intelligence/investigations/:id/unified"]
    Orch --> Rep["Integrated Reports & Guidance (Additive)"]
    API --> UI["UnifiedIntelligencePanel.tsx in InvestigationWorkspace.tsx"]
```

---

## 17. Implemented / Partial / Missing Feature Matrix

| Capability | Status | Evidence / Notes |
|---|---|---|
| Multi-Tool Finding Correlation | **Implemented** | `multiToolCorrelationService.js` + `MultiToolCorrelationPanel.tsx` |
| MITRE ATT&CK v20.1 Mapping | **Implemented** | `mitreMappingService.js` + `MitreAttackPanel.tsx` |
| AI-Powered Semantic Search | **Implemented** | `semanticSearchService.js` + `InvestigationSemanticRecord.js` + `SemanticSearchPanel.tsx` |
| XAI + OSINT Second-Opinion Validation | **Implemented** | `secondOpinionService.js` + `SecondOpinionPanel.tsx` |
| Cyber Entity & Event Clustering | **Implemented** | `entityClusteringService.js` + `EntityClusteringPanel.tsx` |
| Shared `intelligenceNormalizer` & `aiFoundationService` | **Implemented** | Used across all 5 modules |
| Shared `Investigation.relationshipReviews` Namespaces | **Implemented** | `rel_*`, `mtc:*`, `mitre:*`, `secondopinion:*`, `cluster:*` |
| `intelligenceContextManager` Awareness of 5 Modules | **Partial** | Tracks core Phase 1–6 modules; omits the 5 Advanced Intelligence modules |
| Unified Intelligence Orchestrator (`unifiedIntelligenceService`) | **Missing** | Each module is currently invoked independently |
| Cross-Module Finding Index (Correlations + MITRE + SO + Clusters) | **Missing** | No unified per-finding aggregation yet |
| Integrated Report / Guidance / Dashboard Consumption | **Missing** | Core services do not yet consume the 5 Advanced Intelligence outputs |
| Unified Intelligence Workspace Overview Panel | **Missing** | `InvestigationWorkspace.tsx` renders 16 separate tabs |
