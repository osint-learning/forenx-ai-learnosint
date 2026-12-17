# ForenX AI LearnOSINT – Cyber Entity Relationship & Event Clustering
## Stage 2: Backend Implementation Report

---

## 1. Implemented Architecture

Implemented a deterministic-first, explainable **Cyber Entity Relationship & Event Clustering Engine** under `backend/services/intelligence/clustering/`. It reuses Phase 1–5 entity normalization, provenance, graph, cross-tool correlation, contradiction detection, evidence reliability, timeline, and AI foundation services without replacing the Investigation Graph or mutating existing findings/reviews.

```mermaid
flowchart TD
    Inv["Investigation + Recon + Findings + Timeline"] --> Col["entityCollectionService.js (Reuses entityExtractor.js)"]
    Inv --> Rel["clusterRelationshipService.js (Reuses Graph, CrossTool, Contradiction)"]
    Inv --> Evt["eventClusteringService.js (Reuses investigationTimelineService.js)"]
    Col --> UF["entityClusterEngine.js (Hub-Aware Union-Find)"]
    Rel --> UF
    UF --> Conf["clusterConfidenceService.js (Reuses evidenceReliabilityEvaluator)"]
    Conf --> Exp["clusterExplanationService.js (Deterministic XAI + Optional qwen3:4b)"]
    UF --> Evo["clusterEvolutionService.js (cluster: Review & Diff)"]
    Exp --> Orch["entityClusteringService.js"]
    Evt --> Orch
    Evo --> Orch
    Orch --> API["/api/intelligence/investigations/:id/entity-clusters*"]
```

---

## 2. New Files & Responsibilities

- `backend/services/intelligence/clustering/entityCollectionService.js` — Collects & normalizes entities (`MAX_CLUSTER_ENTITIES = 500`), preserves SHA-256 `ent_*` IDs, provenance, timestamps, and includes `generatedFindings.findings` & evidence-backed MITRE entities.
- `backend/services/intelligence/clustering/clusterRelationshipService.js` — Discovers weighted `OBSERVED_RELATIONSHIP`, `DETERMINISTIC_INFERENCE`, and `SEMANTIC_SUGGESTION` (`weight <= 0.35`) links while preventing duplicates and flagging contradictions.
- `backend/services/intelligence/clustering/entityClusterEngine.js` — Implements `DeterministicUnionFind` (iterative path compression + rank/lexicographical tie-break), primary-target hub exclusion, and neutral cluster labeling.
- `backend/services/intelligence/clustering/eventClusteringService.js` — Groups scheduled events within a configurable `15 min` window only when sharing entity/finding/evidence anchors, isolating missing/invalid timestamps into `Unscheduled`.
- `backend/services/intelligence/clustering/clusterConfidenceService.js` — Transparent multi-factor cluster confidence (`0–100` or `Insufficient Data`), penalizing duplicates and contradictions.
- `backend/services/intelligence/clustering/clusterExplanationService.js` — Generates classified statements (`OBSERVED_FACT`, `DETERMINISTIC_INFERENCE`, `SEMANTIC_SUGGESTION`, `AI_HYPOTHESIS`) with optional bounded `qwen3:4b` enrichment and offline fallback.
- `backend/services/intelligence/clustering/clusterEvolutionService.js` — Manages `cluster:` review decisions (`Accept Cluster`, `Reject Cluster`, `Dispute Relationship`, `Merge Clusters`, `Separate Clusters`, `Needs More Evidence`), append-only `auditTrail`, and stale/evolved membership diffs.
- `backend/services/intelligence/clustering/entityClusteringService.js` — Orchestrator exposing `buildEntityClusteringReport`, `getClusterById`, `reviewEntityCluster`, and `getClusterHistory`.
- `backend/tests/testPhase6EntityClustering.js` — Comprehensive deterministic test suite (no Ollama required) + performance benchmarks.

---

## 3. Modified Files & Reasons

- `backend/services/investigation/correlation/entityExtractor.js` — Added additive extraction for `Port`, `Service`, `FileHash`, `Vulnerability` (`CVE`), `MitreTechnique`, `ThreatIndicator`, and `generatedFindings.findings` while preserving all existing entity types and IDs.
- `backend/controllers/intelligenceFoundationController.js` — Added 6 `/entity-clusters*` endpoint handlers using `protect` + `loadOwnedInvestigation`.
- `backend/routes/intelligenceRoutes.js` — Registered the 6 `/entity-clusters*` routes (ordering `/entity-clusters/refresh` before `/entity-clusters/:clusterId`).

---

## 4. New Entity Extraction Capabilities

Added deterministic extraction and normalization in `entityExtractor.js` & `entityCollectionService.js` for:
- `Port` (`443/tcp`, `22/tcp` from structured `reconData.ports` and text)
- `Service` (`https`, `ssh`, `smtp`, etc.)
- `FileHash` (`MD5`, `SHA-1`, `SHA-256`)
- `Vulnerability` (`CVE-\d{4}-\d{4,7}`)
- `MitreTechnique` (`T\d{4}(?:\.\d{3})?`)
- `ThreatIndicator` (`ioc:` / `indicator:` tokens)
- `Finding` nodes from `generatedFindings.findings`

---

## 5. Relationship Discovery Logic

```mermaid
flowchart LR
    Graph["Investigation Graph Edges"] --> Disc["discoverClusterRelationships"]
    Recon["Recon DNS / SSL / Ports / Tech"] --> Disc
    Cross["crossToolAnalyzer + contradictionDetector"] --> Disc
    Sem["Semantic Hints (weight <= 0.35)"] --> Disc
    Disc --> Out["Deduplicated Weighted Edges"]
```

- **Classifications:** `OBSERVED_RELATIONSHIP`, `DETERMINISTIC_INFERENCE`, `SEMANTIC_SUGGESTION`.
- **Supported Links:** `resolves_to`, `subdomain_of`, `certificate_associated_with`, `technology_detected_on`, `service_runs_on`, `port_exposed_on`, `finding_references_entity`, `mitre_associated_with_finding`, `shares_verified_indicator`, `semantic_similarity_hint`.

---

## 6. Hub-Aware Union-Find & 7. Relationship Weighting

- **Union-Find:** Iterative path compression + union by rank with lexicographical tie-breaking for 100% deterministic cluster IDs (`clu_<hash>`).
- **Primary-Target Hub Exclusion:** Edges touching `isPrimaryTarget` (`hub`) are excluded from transitive merging (`excludedHubRelationships[]`) when `entities.length > 2` so unrelated infrastructure groups do not collapse into one giant cluster, while preserving all hub edges for graph visualization.
- **Weight Formula:**
  - `OBSERVED_RELATIONSHIP`: `base(0.65) + 0.25*(conf/100) + indepBonus - conflictPenalty`
  - `DETERMINISTIC_INFERENCE`: `base(0.48) + 0.25*(conf/100) + indepBonus - conflictPenalty`
  - `SEMANTIC_SUGGESTION`: `min(0.35, similarity * 0.35)` (strictly below `DEFAULT_MERGE_THRESHOLD = 0.5`).

---

## 8. Event Clustering Methodology

```mermaid
flowchart TD
    TL["buildInvestigationTimeline"] --> Split{"Valid Timestamp?"}
    Split -- "No / Invalid" --> Unsch["Event Cluster (Unscheduled)"]
    Split -- "Yes" --> Sort["Sort Chronologically"]
    Sort --> Win{"Within 15m AND Shared Anchor?"}
    Win -- "Yes" --> Merge["Merge into Event Cluster"]
    Win -- "No" --> NewC["Start New Event Cluster"]
```

- Configurable `timeWindowMinutes` (default `15`).
- Preserves `timestampKind` (`Event Occurrence` vs `Processing / Recorded`) and prevents time-only merging of unrelated events.

---

## 9. Cluster Confidence Formula

$$\text{ClusterConfidence} = \text{clamp}\big(10,\ 98,\ \text{round}(0.35 R_{\text{rel}} + 0.30 E_{\text{ev}} + 0.20 I_{\text{src}} + 0.15 T_{\text{cons}}) - P_{\text{conflict}} - P_{\text{dup}}\big)$$
- Returns `confidenceAvailable: false` (`score: null`, `"Insufficient Data"`) when neither deterministic relationships nor evidence reliability scores exist.
- Excludes duplicate evidence via `evaluateFindingEvidenceReliability` and penalizes contradictions (`-12` per contradiction, max `-30`) and duplicates (`-5` per duplicate, max `-15`).

---

## 10. Explanation Structure & 11. Cluster Evolution / Persistence

- **Neutral Labels:** `Infrastructure Cluster 001`, `Domain Relationship Cluster 002`, `Certificate & TLS Cluster 001`, `Email & DNS Infrastructure Cluster 001`, `Shared Indicator Cluster 001` (never unverified APT/threat-actor labels).
- **Persistence (`clusterEvolutionService.js`):** Stored in `Investigation.relationshipReviews` under `cluster:<clusterId>` with append-only `auditTrail`, preserving `rel_*`, `mtc:*`, `mitre:*`, and `secondopinion:*`. Membership/version drift sets `requiresReassessment: true` and computes `evolutionDiff`.

---

## 12. API Documentation & 13. Security Protections

All 6 endpoints enforce `protect` + `loadOwnedInvestigation` (`400`/`401`/`403`/`404`):
- `GET /api/intelligence/investigations/:id/entity-clusters`
- `POST /api/intelligence/investigations/:id/entity-clusters/refresh`
- `GET /api/intelligence/investigations/:id/entity-clusters/:clusterId`
- `GET /api/intelligence/investigations/:id/entity-clusters/:clusterId/events`
- `POST /api/intelligence/investigations/:id/entity-clusters/:clusterId/review`
- `GET /api/intelligence/investigations/:id/entity-clusters/:clusterId/history`

---

## 14. Test Results & 15. Regression Results

- `node backend\tests\testPhase6EntityClustering.js` — **Exit `0`**: `ALL PHASE 6 ENTITY CLUSTERING TESTS PASSED!`
- **Regression Suites (12/12 Exit `0`):**
  - `testPhase1IntelligenceFoundation.js` — **PASS**
  - `testPhase2MultiToolCorrelation.js` — **PASS**
  - `testPhase3MitreMapping.js` — **PASS**
  - `testPhase3FindingIntelligence.js` — **PASS**
  - `testPhase4InvestigationGraph.js` — **PASS**
  - `testPhase4RelationshipsAndTimeline.js` — **PASS**
  - `testPhase5Guidance.js` — **PASS**
  - `testPhase5SecondOpinion.js` — **PASS**
  - `testPhase4SemanticSearch.js` — **PASS**
  - `testPhase6UnifiedDashboard.js` — **PASS**
  - `testIntegratedReport.js` — **PASS**
  - `testReportExport.js` — **PASS**

---

## 16. Performance Measurements

Measured in `testPhase6EntityClustering.js` (deterministic mode, CPU-only, 0 VRAM):
- **Small fixture:** `2ms`
- **Medium fixture (100 entities):** `13ms`
- **Maximum fixture (500 entities, truncated from 550):** `45ms` (`extract: 11ms`)

---

## 17. Known Limitations & 18. Remaining Frontend Work (Stage 3)

- **Limitations:** `useAi: true` is bounded to top 3 clusters per batch (`qwen3:4b`, `numPredict: 240`); simultaneous `POST /review` calls on the exact same `clusterId` share `relationshipReviews` read-modify-write semantics.
- **Stage 3 Frontend Work:** Create `frontend/src/types/entityClustering.ts`, add API methods in `api.ts`, build `EntityClusteringPanel.tsx`, and integrate the `CLUSTERS` tab into `InvestigationWorkspace.tsx`.
