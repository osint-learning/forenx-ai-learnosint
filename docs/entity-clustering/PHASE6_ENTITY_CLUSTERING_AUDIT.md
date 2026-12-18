# ForenX AI LearnOSINT – Phase 6: Cyber Entity Relationship & Event Clustering Engine
## Stage 1: Complete Read-Only Architecture Audit

> **Audit Scope:** Strictly read-only inspection of the ForenX AI LearnOSINT repository. No implementation files, schemas, dependencies, or Git history were modified.

---

## 1. Executive Summary

ForenX AI LearnOSINT has a rich, deterministic-first intelligence stack across Phases 1–5:
- **Entity Extraction & Normalization:** `entityNormalizer.js`, `entityExtractor.js`, `intelligenceNormalizer.js`
- **Graph & Relationships:** `relationshipBuilder.js`, `investigationGraphService.js`, `investigationRelationshipsService.js`, `relationshipContractService.js`
- **Timeline:** `investigationTimelineService.js`
- **Cross-Tool Correlation & Contradictions:** `crossToolAnalyzer.js`, `evidenceCorrelator.js`, `contradictionDetector.js`, `multiToolCorrelationService.js`
- **Second-Opinion Validation:** `evidenceReliabilityEvaluator.js`, `independentFindingVerifier.js`, `secondOpinionService.js`
- **MITRE ATT&CK v20.1 & Semantic Search:** `mitreMappingService.js`, `semanticSearchService.js`, `InvestigationSemanticRecord.js`

However, ForenX currently lacks a **Cyber Entity Relationship & Event Clustering Engine** that automatically groups strongly connected entities, findings, evidence, and time-windowed events into coherent, confidence-scored investigation clusters with neutral non-attribution labeling, cluster evolution tracking, and analyst review persistence.

This audit designs a modular, deterministic-first clustering architecture that reuses existing Phase 1–5 services, avoids duplicate graph/timeline engines, keeps semantic similarity and `qwen3:4b` strictly supplementary, and runs comfortably on 4 GB VRAM / 16 GB RAM hardware even when Ollama is offline.

---

## 2. Existing Entity Architecture

### Inspected Files
- `backend/services/investigation/correlation/entityNormalizer.js`
- `backend/services/investigation/correlation/entityExtractor.js`
- `backend/services/intelligence/intelligenceNormalizer.js`
- `backend/services/intelligence/provenanceService.js`

### Findings
1. **Deterministic Normalization (`entityNormalizer.js`):**
   - `stableId(prefix, value)` produces deterministic SHA-256 12-hex IDs (`ent_<hash>`).
   - Provides `normalizeDomain`, `extractRootDomain` (handles multi-part TLDs), `normalizeIp` (IPv4/IPv6), `normalizeUrl`, `normalizeEmail`, `normalizeTextValue`, `normalizeWebServerName`, and `redactSensitiveText`.
2. **Entity Extraction (`entityExtractor.js`):**
   - `extractEntitiesFromInvestigation(investigation, manualEvidence)` caps extraction at `MAX_ENTITIES = 500` and deduplicates by `${type}:${normVal.toLowerCase()}`.
   - Merges `sources[]`, `evidences[]`, `firstObservedAt`, `lastObservedAt`, and `attributes`.
   - **Currently Supported Types:** `Domain`, `Subdomain`, `IPv4`, `IPv6`, `MailServer`, `NameServer`, `Hostname`, `SOA`, `CAA`, `SPF`, `DMARC`, `URL`, `WebServer`, `Certificate`, `Infrastructure`, `Technology`, `Metadata`, `Organization`, `Email`, `ASN`.
3. **Provenance & Intelligence Envelopes (`provenanceService.js`, `intelligenceNormalizer.js`):**
   - `intelligenceNormalizer.js` normalizes 12 record types (`domain_recon`, `dns_analysis`, `whois`, `ssl_tls`, `security_headers`, `technology`, `metadata`, `finding`, `risk_assessment`, `entity`, `evidence`, `event`).
   - `buildProvenance(...)` preserves `observedAt` vs. `collectedAt` (`timestampDistinction`), `deduplicateSources(...)`, `isLegacyPartial`, and `originalConfidence`.

---

## 3. Existing Graph and Relationship Architecture

### Inspected Files
- `backend/services/investigation/correlation/relationshipBuilder.js`
- `backend/services/investigation/investigationGraphService.js`
- `backend/services/intelligence/relationshipContractService.js`

### Findings
- **Node & Edge Generation (`investigationGraphService.js`):** Dynamically builds `nodeMap` (`Entity`, `Finding`, `Evidence`) and `edgeMap` (`Entity->Entity`, `Entity->Finding`, `Finding->Evidence`, `Finding->Finding`) from `osintCorrelation` and `generatedFindings`.
- **Directionality & Deduplication:** `UNDIRECTED_REL_TYPES` explicitly marks symmetric links (`shares_infrastructure`, `co_occurs_with`, `co_hosted_with`, `shared_nameserver`, `shared_mailserver`, `corroborates_finding`, `conflicts_with_finding`, `related_finding`). `relationshipBuilder.js` deduplicates by `${sourceId}:${type}:${targetId}` and scores using distinct `evidenceSources.length` so duplicate same-source records do not inflate confidence.
- **Unified Contracts (`relationshipContractService.js`):** `buildUnifiedRelationshipContracts` validates 7 pair types (`Finding->Evidence`, `Finding->Entity`, `Entity->Entity`, `Entity->Event`, `Finding->Finding`, `Event->Event`, `Entity->Evidence`) with strict self-loop rejection and provenance attachment.
- **Review Persistence:** Analyst reviews are persisted in `Investigation.relationshipReviews` with append-only `auditTrail` arrays.
- **Gap for Clustering:** The graph exposes flat nodes/edges and shortest-path traversal, but has no community/cluster partitioning, no event-window clustering, and no cluster-level confidence or explanation synthesis.

---

## 4. Existing Multi-Tool Correlation Architecture

### Inspected Files
- `backend/services/intelligence/correlation/crossToolAnalyzer.js`
- `backend/services/intelligence/correlation/multiToolCorrelationService.js`

### Findings
- `analyzeCrossToolRecords(investigation, { normalized })` extracts typed indicators (`domain:`, `ip:`, `ns:`, `mx:`, `tech:`, `header:`, `ssl_issuer:`, `entity_ref:`, `evidence_ref:`, `text_ind:`) across different `sourceTool`s.
- `multiToolCorrelationService.js` combines cross-tool pairs, `semanticCorrelator.js`, `evidenceCorrelator.js` (deduplicating same-source evidence), `duplicateDetector.js`, and `contradictionDetector.js` while keeping 4 score dimensions independent and persisting reviews under `mtc:<correlationId>`.
- **Reuse in Clustering:** Cross-tool shared indicators and contradiction records can directly supply cross-record edges and contradiction penalties to entity clusters without duplicating correlation logic.

---

## 5. Existing Second-Opinion Integration Opportunities

### Inspected Files
- `backend/services/intelligence/secondOpinion/evidenceReliabilityEvaluator.js`
- `backend/services/intelligence/secondOpinion/independentFindingVerifier.js`
- `backend/services/intelligence/secondOpinion/secondOpinionService.js`

### Findings
- `evidenceReliabilityEvaluator.js` computes 7-dimension evidence reliability (`sourceQuality`, `sourceIndependence`, `evidenceFreshness`, `evidenceDirectness`, `crossToolCorroboration`, `evidenceConsistency`, `provenanceCompleteness`) and excludes duplicate evidence.
- `independentFindingVerifier.js` surfaces `verdict`, `contradictoryEvidence`, and `unsupportedClaims`.
- `secondOpinionService.js` persists reviews under `secondopinion:<findingId>`.
- **Integration:** Cluster confidence and explanations can reuse `evaluateFindingEvidenceReliability` and `contradictoryEvidence` so disputed/low-reliability evidence weakens cluster confidence and surfaces warnings rather than silently inflating cluster strength.

---

## 6. Existing MITRE and Semantic Search Integration

### Inspected Files
- `backend/services/intelligence/mitre/mitreMappingService.js`
- `backend/services/intelligence/search/semanticSearchService.js`
- `backend/models/InvestigationSemanticRecord.js`

### Findings
- **MITRE ATT&CK (`v20.1`):** `mitreMappingService.js` separates evidence-supported, suggested, inferred, and analyst-accepted mappings (`adversaryActivityConfirmed: false`). Supported/accepted techniques can be attached as contextual cluster metadata or `MitreTechnique` nodes, while rejected/unsupported mappings must be excluded or qualified. Technique similarity alone must never prove same-campaign attribution.
- **Semantic Search (`InvestigationSemanticRecord`):** Vectors (`768`-dim `nomic-embed-text`) are already stored per `investigationId` in `InvestigationSemanticRecord`. `semanticSearchService.js` provides hybrid keyword + vector retrieval with `deterministic_keyword_fallback` when Ollama is offline. Embedding similarity can act as a **supplementary edge weight** only alongside deterministic indicators—never as standalone proof of a real-world relationship.

---

## 7. Identified Gaps

1. **Missing Entity Types in `entityExtractor.js`:** `Port`, `Service`, `FileHash` (MD5/SHA-1/SHA-256), `Vulnerability`/`CVE`, `ThreatIndicator`, and `MitreTechnique` are not extracted as first-class normalized entities, and `generatedFindings.findings` is not scanned directly by `entityExtractor.js`.
2. **No Entity Cluster Partitioning:** No deterministic grouping of strongly connected entities, findings, and evidence into named, confidence-scored clusters.
3. **No Time-Window Event Clustering:** `investigationTimelineService.js` produces a flat chronological list, but does not group co-occurring or infrastructure-linked events into temporal event clusters while isolating missing timestamps.
4. **No Cluster Confidence, Neutral Labeling, or Evolution Tracking:** No transparent cluster confidence formula, no neutral non-attribution cluster naming, and no `cluster:` analyst review / evolution history mechanism.

---

## 8. Proposed Entity Normalization Architecture

Reuse `entityNormalizer.js` and `entityExtractor.js` via a non-destructive wrapper `clusterEntityCollector.js`:
- **Reuse:** `extractEntitiesFromInvestigation` for all 20 existing entity types.
- **Extend (without breaking Phase 2–4):** Add additive extraction from `generatedFindings.findings`, `mitreMappings`, and text patterns for `CVE-\d{4}-\d{4,}`, `Port`/`Service` (`port:443/https`), `FileHash` (`32`/`40`/`64`-hex), and `MitreTechnique` (`T\d{4}(?:\.\d{3})?`).
- **Deterministic IDs:** Continue using `stableId("ent", "${type}:${canonicalValue}")` and `buildProvenance(...)` for every entity.

---

## 9. Proposed Relationship Discovery Architecture

Reuse `investigationGraphService.js` (`buildInvestigationGraph`), `relationshipContractService.js` (`buildUnifiedRelationshipContracts`), and `crossToolAnalyzer.js` (`analyzeCrossToolRecords`) via `clusterRelationshipDiscovery.js`:
- **Directly Observed Edges (Weight `1.0`):** `resolves_to` (Domain/Subdomain -> IP), `subdomain_of`, `has_certificate`, `runs_technology` / `runs_service`, `references_entity` (Finding -> Entity), `supported_by` (Finding -> Evidence).
- **Deterministic Inferred Edges (Weight `0.5–0.75`):** `shares_infrastructure`, `shared_nameserver`, `shared_mailserver`, `cross_tool_shared_indicator`, `temporal_co_occurrence` (events within configurable window, e.g., `<= 15 min`).
- **Supplementary Semantic Edges (Weight `<= 0.35`, never standalone merge trigger):** Cosine similarity `>= 0.78` from existing `InvestigationSemanticRecord` vectors only when at least one deterministic domain/entity/category overlap exists.

---

## 10. Clustering Algorithm Comparison

| Algorithm | Advantages | Limitations | Node.js / MongoDB Fit |
|---|---|---|---|
| **Connected Components / Union-Find** | $O(V + E \alpha(V))$, 100% deterministic, zero randomness, trivial to explain | Chaining risk ("hub" node like primary target domain merges everything into 1 giant cluster) | Excellent base, but needs hub-exclusion / weighted edge threshold |
| **Weighted Union-Find + Hub-Aware Pruning** | Deterministic, prevents primary-target hub collapse, cleanly separates sub-clusters (DNS/Hosting, Cert/Web, Email/MX, Findings/Vulns) | Requires explicit edge-weight threshold & hub rules | **Best fit** for ForenX (`<= 500` entities) |
| **Label Propagation (LPA)** | Fast $O(kE)$, finds dense communities | Non-deterministic tie-breaking unless seeded; unstable across minor graph edits | Moderate; harder to explain to students |
| **Louvain / Modularity** | Good community density detection | Complex modularity tuning; resolution limit on small OSINT graphs (`10–100` nodes) | Overkill for single-investigation OSINT graphs |
| **DBSCAN (Vector Density)** | Good for embedding vectors | Requires metric space; ignores explicit DNS/cert graph topology; fails when Ollama offline | Poor primary; only useful as optional semantic signal |

---

## 11. Recommended Entity Clustering Algorithm

**Recommended Approach:** **Hub-Aware Weighted Connected Components (Union-Find) with Sub-Domain / Infrastructure Refinement**
1. **Hub Guard:** Exclude the single `isPrimaryTarget` domain node (or degree > 60% hub nodes) from transitive bridging so that *everything* targeting `example.com` does not collapse into one cluster; instead, attach the primary target as a contextual anchor to each resulting cluster.
2. **Deterministic Edge Filtering:** Merge entities via Union-Find only across edges with deterministic support (`observed` or `cross-tool` / `shared infrastructure` with weight `>= 0.5`). Weakly connected nodes (`weight < 0.5` or semantic-only) are attached as `weaklyConnectedEntities[]` rather than merged.
3. **Bounded Complexity:** With `MAX_ENTITIES = 500`, Union-Find runs in `< 5ms` in Node.js with zero GPU/VRAM usage.
4. **Neutral Cluster Labeling:** Assign neutral, evidence-grounded labels by dominant cluster pattern (e.g., `"DNS & IP Infrastructure Cluster"`, `"TLS Certificate & Web Surface Cluster"`, `"Email & MX Infrastructure Cluster"`, `"Technology & Exposure Cluster"`). Never label as a threat actor or campaign without verified attribution evidence.

---

## 12. Event Clustering Methodology

Reuse `buildInvestigationTimeline(investigation)` (`investigationTimelineService.js`) in `eventClusteringService.js`:
1. **Timestamp Partitioning:** Separate events with `timestampAvailable === true` from `timestampAvailable === false` (`Unscheduled / Missing Timestamp` bucket—never fabricate timestamps).
2. **Sliding Time-Window + Shared-Anchor Grouping:** Sort timestamped events chronologically and group events within a configurable window (default `15 minutes`) **only if** they share at least one anchor (`relatedEntity`, `relatedFindingId`, `evidenceId`, or `sourceModule` workflow stage).
3. **Outputs:** `eventClusterId` (deterministic SHA-256 of sorted event IDs), `windowStart`, `windowEnd`, `durationMs`, `sharedAnchors[]`, `orderedEvents[]`, and `timestampHonestyNote`.

---

## 13. Cluster Confidence Formula

Transparent, deterministic `0–100` score computed without arbitrary weights (`clusterConfidenceService.js`), reusing `SOURCE_RELIABILITY` and `evaluateFindingEvidenceReliability`:
$$\text{ClusterConfidence} = \text{clamp}\Big(10,\ 98,\ \text{round}\big(0.35 R_{\text{rel}} + 0.30 E_{\text{ev}} + 0.20 I_{\text{src}} + 0.15 T_{\text{cons}}\big) - P_{\text{conflict}} - P_{\text{dup}}\Big)$$
- $R_{\text{rel}}$: Mean deterministic relationship confidence across cluster edges (`0–100`).
- $E_{\text{ev}}$: Mean 7-dimension evidence reliability (`evidenceReliabilityEvaluator.js`) across cluster evidence (`50` neutral if unavailable, flagged transparently).
- $I_{\text{src}}$: Independent source diversity score (`min(100, 35 + uniqueSourceModules * 22)`).
- $T_{\text{cons}}$: Temporal consistency (`100` if timestamps coherent, `60` if mixed/missing, `35` if stale `>30d`).
- $P_{\text{conflict}}$: Contradiction penalty (`min(30, contradictionCount * 12)` from `contradictionDetector.js`).
- $P_{\text{dup}}$: Duplicate-evidence penalty (`min(15, duplicateCount * 5)`).

Every factor, penalty, and missing-data flag is returned in `confidenceBreakdown`.

---

## 14. Cluster Explanation Structure

```json
{
  "clusterId": "clu_a1b2c3d4e5f6",
  "neutralLabel": "DNS & Hosting Infrastructure Cluster (203.0.113.10)",
  "associationClassification": "Observed Infrastructure Relationship",
  "summary": "Grouped 4 entities and 2 findings sharing A-record resolution and cross-tool header observations.",
  "groupingReasons": ["Direct DNS A resolution", "Shared IPv4 203.0.113.10 across 2 findings"],
  "connectingRelationships": [{ "id": "rel_...", "type": "resolves_to", "confidence": 92, "direct": true }],
  "supportingEvidence": [{ "evidenceId": "ev_1", "sourceModule": "Domain & DNS", "reliability": 88 }],
  "contradictoryEvidence": [],
  "weaklyConnectedEntities": [],
  "assumptionsAndLimitations": ["Shared hosting IP does not establish common ownership or malicious intent."],
  "recommendedNextSteps": ["Verify WHOIS/ASN ownership and TLS SAN overlap."],
  "aiSummary": null
}
```
Optional `qwen3:4b` enrichment (`useAi: true`, bounded to top 3 clusters, `numPredict: 240`, `aiFoundationService.js` with `<UNTRUSTED_OSINT_DATA>` fencing) adds `aiSummary` clearly marked `AI_HYPOTHESIS`.

---

## 15. Cluster Evolution and History Design

- **Deterministic Fingerprinting:** Each cluster receives a structural `clusterId` (`stableId("clu", canonicalSortedMemberKeys)`) and `membershipHash`.
- **Analyst Review Preservation:** Analyst decisions (`Accepted`, `Rejected`, `Needs More Evidence`, `Disputed`) are persisted in `Investigation.relationshipReviews` under **`cluster:<clusterId>`** with an append-only `auditTrail` (`action`, `note`, `reviewedBy`, `reviewedAt`, `membershipHash`, `clusterConfidence`).
- **Evolution Detection:** When new findings/evidence change cluster membership, the previous `cluster:<oldId>` review record remains intact in `relationshipReviews` (never silently overwritten or deleted), and `clusterEvolution` diffs current clusters against prior reviewed cluster keys (`addedMembers`, `removedMembers`, `status: "Evolved" | "Stable" | "New"`).

---

## 16. Database and Persistence Design

- **Zero New MongoDB Collections Needed:**
  - Entity and event clusters are derived deterministically on demand (`< 20ms` for `<= 500` entities) from persisted `Investigation` data + optional `InvestigationSemanticRecord` vectors.
  - Analyst cluster reviews and evolution audit trails are stored in `Investigation.relationshipReviews` under the collision-safe **`cluster:`** namespace (leaving `rel_*`, `mtc:*`, `mitre:*`, and `secondopinion:*` untouched).
  - Keeping derived clusters out of the `Investigation` document prevents 16 MB BSON bloat and avoids stale-cache drift.
- **Ownership Isolation:** Every query loads via `loadOwnedInvestigation(req.params.id, req.user?._id)` (`protect` + `400`/`403`/`404`).

---

## 17. Proposed API Endpoints

Mounted in `backend/routes/intelligenceRoutes.js` (`protect` + `loadOwnedInvestigation`):
- `GET /api/intelligence/investigations/:id/clusters` — Retrieve entity clusters, event clusters, summary KPIs, and review statuses (`?clusterType=`, `?minConfidence=`, `?reviewStatus=`, `?useAi=false`).
- `POST /api/intelligence/investigations/:id/clusters/refresh` — Recompute clusters on demand (with optional `useAi: true` and `includeSemanticSignals: true`).
- `GET /api/intelligence/investigations/:id/clusters/:clusterId` — Retrieve detailed cluster breakdown (relationships, events, evidence, contradictions, evolution diff).
- `POST /api/intelligence/investigations/:id/clusters/:clusterId/review` — Record analyst review (`Accepted`, `Rejected`, `Needs More Evidence`, `Disputed`) in `cluster:<clusterId>`.

---

## 18. Proposed Frontend Architecture

- **Integration Location:** Add a **`CLUSTERS`** (`entity-clusters`) tab in `InvestigationWorkspace.tsx` + new component `frontend/src/components/intelligence/EntityClusteringPanel.tsx` and types in `frontend/src/types/entityClustering.ts`.
- **UI Sections:**
  1. **Overview KPIs:** Total Entity Clusters, Event Clusters, High-Confidence Clusters, Contradicted/Challenged, Pending Review, Deterministic/AI badge.
  2. **Cluster List & Filters:** Filter by cluster type, confidence, review status, search.
  3. **Cluster Details:** Neutral label, association classification, connecting relationships, supporting vs. contradictory evidence, weakly connected entities, confidence breakdown bars.
  4. **Visualization Reuse:** Link/focus directly into existing `InvestigationGraph` (`onNavigateTab('investigation-graph')` with node focus) and `InvestigationTimeline` (`onNavigateTab('timeline')`) rather than duplicating SVG graph or timeline renderers.
  5. **Cluster Evolution & Review Controls:** `Accept`, `Needs More Evidence`, `Dispute`, `Reject` + append-only `Review History` + `Evolution Diff`.

---

## 19. Security and Performance Considerations

- **Security:** `loadOwnedInvestigation` prevents cross-investigation/cross-user leakage; `InvestigationSemanticRecord` queries filter strictly by `investigationId`; `<UNTRUSTED_OSINT_DATA>` + `redactSecretsForAi` protect `qwen3:4b`; neutral labels prevent false attribution.
- **Performance (4 GB VRAM / 16 GB RAM):** `MAX_ENTITIES = 500`, `MAX_CLUSTERS = 50`, Union-Find is $O(V + E\alpha(V))$, `useAi` is opt-in and capped at 3 clusters (`numPredict: 240`, `timeoutMs: 12000`, `aiCache` enabled), and semantic vector lookup uses existing `InvestigationSemanticRecord` docs without triggering live Ollama embedding generation during clustering.

---

## 20. Testing Strategy

Create `backend/tests/testPhase6EntityClustering.js` covering:
1. Additive entity extraction (`Port`, `Service`, `FileHash`, `CVE`, `MitreTechnique`) + deduplication.
2. Hub-aware Union-Find preventing primary-target collapse & isolating weakly connected nodes.
3. Event time-window clustering & missing-timestamp honesty (`Unscheduled`).
4. Cluster confidence formula, duplicate-evidence penalty, and contradiction penalty.
5. Neutral labeling (no unverified threat-actor/campaign claims).
6. `cluster:` review persistence, evolution diffing, and preservation of `rel_*`, `mtc:*`, `mitre:*`, `secondopinion:*`.
7. Auth/ownership (`400`/`401`/`403`/`404`) and Ollama offline deterministic fallback.

---

## 21. File-by-File Implementation Plan

```mermaid
flowchart TD
    Inv["Investigation + SemanticRecords"] --> Ent["clusterEntityCollector.js (Reuses entityExtractor + entityNormalizer)"]
    Inv --> Rel["clusterRelationshipDiscovery.js (Reuses graph, contracts, crossToolAnalyzer)"]
    Inv --> Evt["eventClusteringService.js (Reuses investigationTimelineService)"]
    Ent --> Clu["entityClusteringEngine.js (Hub-Aware Union-Find)"]
    Rel --> Clu
    Clu --> Conf["clusterConfidenceService.js (Reuses evidenceReliabilityEvaluator + contradictionDetector)"]
    Evt --> Conf
    Conf --> Exp["clusterExplanationService.js (Deterministic XAI + Optional qwen3:4b)"]
    Exp --> Orch["entityClusteringService.js (Orchestrator + cluster: Review & Evolution)"]
    Orch --> API["intelligenceFoundationController.js + intelligenceRoutes.js"]
    API --> UI["EntityClusteringPanel.tsx in InvestigationWorkspace.tsx"]
```

### Proposed New Files
- `backend/services/intelligence/clustering/clusterEntityCollector.js` — Collects & normalizes entities (reusing `entityExtractor.js` + additive CVE/Port/Hash/MITRE extraction).
- `backend/services/intelligence/clustering/clusterRelationshipDiscovery.js` — Discovers weighted observed, inferred, and supplementary semantic edges.
- `backend/services/intelligence/clustering/entityClusteringEngine.js` — Hub-aware Union-Find clustering + neutral cluster labeling.
- `backend/services/intelligence/clustering/eventClusteringService.js` — Time-window + shared-anchor event clustering over `investigationTimelineService.js`.
- `backend/services/intelligence/clustering/clusterConfidenceService.js` — Transparent multi-factor cluster confidence & breakdown.
- `backend/services/intelligence/clustering/clusterExplanationService.js` — Deterministic cluster explanations + optional bounded `qwen3:4b` summary.
- `backend/services/intelligence/clustering/entityClusteringService.js` — Orchestrator, `cluster:` review persistence, and evolution diffing.
- `backend/tests/testPhase6EntityClustering.js` — Comprehensive Phase 6 clustering test suite.
- `frontend/src/types/entityClustering.ts` — TypeScript interfaces for clusters, events, confidence, and reviews.
- `frontend/src/components/intelligence/EntityClusteringPanel.tsx` — Clustering UI integrated with workspace navigation.

### Existing Files to Modify (Minimal, Additive)
- `backend/controllers/intelligenceFoundationController.js` — Add 4 `/clusters*` endpoint handlers.
- `backend/routes/intelligenceRoutes.js` — Register 4 `/clusters*` routes.
- `frontend/src/services/api.ts` — Add typed cluster API methods.
- `frontend/src/pages/InvestigationWorkspace.tsx` — Add `CLUSTERS` tab and `<EntityClusteringPanel />`.

---

## 22. Implementation Stages

1. **Stage 1 (Complete):** Read-Only Architecture Audit (`PHASE6_ENTITY_CLUSTERING_AUDIT.md`).
2. **Stage 2:** Backend Clustering Engine & APIs (`backend/services/intelligence/clustering/*`, controller, routes, `testPhase6EntityClustering.js`).
3. **Stage 3:** Frontend Integration (`entityClustering.ts`, `api.ts`, `EntityClusteringPanel.tsx`, `InvestigationWorkspace.tsx`, `tsc`/`vite`/`lint`/Chrome CDP).
4. **Stage 4:** Final Integration Verification & Quality Audit (Phase 1–6 regression, Ollama online/offline, responsive verification).

---

## 23. Known Risks and Limitations

- **Hub Collapse Risk:** Mitigated via primary-target hub exclusion during transitive Union-Find merging.
- **Simultaneous Review Writes:** Concurrent `POST /clusters/:clusterId/review` calls on the same `clusterId` share `Investigation.relationshipReviews` read-modify-write semantics unless serialized.
- **Missing Timestamps on Legacy Records:** Events without valid timestamps are isolated into an `Unscheduled` group rather than clustered into arbitrary time windows.
