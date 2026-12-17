# ForenX AI LearnOSINT – Quantum Security Intelligence
## Phase 1 – Stage 1: Cryptographic Intelligence Foundation Architecture Audit

> **Audit Scope:** Strictly read-only inspection of the ForenX AI LearnOSINT repository (`Node.js v22.22.3`, `Express 5`, `MongoDB / Mongoose 8`, `React + TypeScript + Vite`). No files, schemas, dependencies, environment variables, or Git history were modified.

---

## 1. Executive Summary

ForenX AI LearnOSINT already collects foundational TLS/X.509 metadata in `backend/services/recon/sslService.js` and possesses a mature deterministic intelligence stack (`intelligenceNormalizer.js`, `provenanceService.js`, `findingConfidenceEngine.js`, `evidenceReliabilityEvaluator.js`, `unifiedIntelligenceService.js`, `integratedReportService.js`, `reportExportService.js`).

However, ForenX currently has **no dedicated Cryptographic Intelligence layer**: it does not normalize TLS cipher suites into structured cryptographic primitives, does not maintain a classical/post-quantum algorithm registry, does not evaluate quantum vulnerability (Shor's / Grover's / Harvest-Now-Decrypt-Later), and does not support FIPS 203/204/205 post-quantum signing or quantum-resistant evidence protection.

This audit defines the **Phase 1 Cryptographic Intelligence Foundation** under `backend/services/intelligence/quantumSecurity/` and reviews the full 8-phase roadmap.

---

## 2. Existing ForenX Architecture

- **Recon Engine (`backend/services/recon/sslService.js`)** `[EXISTING]`:
  - Uses Node.js `tls.connect` and `crypto.X509Certificate(cert.raw)` to extract `signatureAlgorithm`, `publicKeyAlgorithm` (`rsa`, `ec`, `ed25519`), `keySize` (`modulusLength` or `namedCurve`), `protocol` (`TLSv1.3`, `TLSv1.2`), `cipher` (`socket.getCipher()?.name`), `fingerprint256`, `serialNumber`, `chain[]`, and `certificateTransparency`.
  - **Missing in `sslService.js`:** `socket.getEphemeralKeyInfo()` (key exchange group such as `X25519` or hybrid `X25519MLKEM768`), per-chain-hop `signatureAlgorithm` / `publicKeyAlgorithm`, and structured cipher-suite decomposition.
- **Investigation Model (`backend/models/Investigation.js`)** `[EXISTING]`:
  - Stores `reconData` (`Mixed`), `evidence` (`[evidenceSchema]`), `generatedFindings` (`Mixed`, including `evidenceCatalog`), `customRiskAssessment` (`Mixed`), and `relationshipReviews` (`Mixed`).
- **Intelligence Foundation & Unified Orchestrator (`backend/services/intelligence/`)** `[EXISTING]`:
  - `provenanceService.js`, `intelligenceNormalizer.js`, `confidenceValidationService.js`, `unifiedIntelligenceService.js`, `evidenceReliabilityEvaluator.js`.
- **Reporting & Exports** `[EXISTING]`:
  - `integratedReportService.js`, `reportExportService.js` (`pdfkit` + JSON export with `deterministicHash`).

---

## 3. Existing Components Suitable for Reuse

| Existing ForenX Asset | Status | Reuse in Quantum Security Intelligence |
|---|---|---|
| `backend/services/recon/sslService.js` | `REUSABLE` | Primary source of persisted `reconData.ssl` X.509 & TLS observations |
| `backend/services/intelligence/provenanceService.js` | `REUSABLE` | `buildProvenance`, `parseIsoOrNull`, `deduplicateSources`, `timestampDistinction` |
| `backend/services/intelligence/intelligenceNormalizer.js` | `REUSABLE` | Envelope pattern (`recordId`, `provenance`, `confidenceValidation`, `rawReference`) |
| `backend/services/investigation/correlation/entityNormalizer.js` | `REUSABLE` | `stableId`, `redactSensitiveText` |
| `backend/services/intelligence/secondOpinion/evidenceReliabilityEvaluator.js` | `REUSABLE` | 7-dimension evidence reliability scoring |
| `backend/services/intelligence/unifiedIntelligenceService.js` | `REUSABLE` | Future Phase 8 integration into `Promise.allSettled` orchestrator |
| `backend/controllers/intelligenceFoundationController.js` | `REUSABLE` | `protect` + `loadOwnedInvestigation` (`400`/`401`/`403`/`404`) |
| `backend/services/investigation/integratedReportService.js` & `reportExportService.js` | `REUSABLE` | Future Phase 8 PQC reporting & PDF/JSON export |

---

## 4. Cryptographic Intelligence Architecture

Proposed backend directory: `backend/services/intelligence/quantumSecurity/`

To avoid duplicating existing Phase 1 `provenanceService.js` and `confidenceValidationService.js`, **5 focused services** (rather than 7) are recommended for Phase 1:

1. **`cryptoAlgorithmRegistry.js`** `[NEW]`: Authoritative static registry of classical asymmetric, symmetric, hash, and FIPS 203/204/205 PQC algorithms, parameters, quantum considerations, and remote detectability limits.
2. **`cryptoNormalizerService.js`** `[NEW]`: Decomposes raw `reconData.ssl`, `reconData.headers` (HSTS/HPKP/CSP hints), and certificate chain observations into normalized cryptographic observation records (reusing `entityNormalizer.js` `stableId`).
3. **`cryptoEvidenceService.js`** `[NEW]`: Links normalized cryptographic observations to ForenX provenance (`provenanceService.js`), deduplicates identical observations, detects stale/contradictory crypto observations, and computes deterministic confidence.
4. **`cryptoInventoryService.js`** `[NEW]`: Builds the per-investigation cryptographic inventory (`observedAlgorithms`, `inferredAlgorithms`, `unknownParameters`, `certificateMetadata`, `historicalSnapshots` diff).
5. **`quantumSecurityService.js`** `[NEW]`: Phase 1 orchestrator exposing inventory, registry lookup, evidence provenance, and read-only `crypto:` review/comparison helpers.

---

## 5. Algorithm Registry Design (`cryptoAlgorithmRegistry.js`)

| Family | Algorithm | Standard | Class | Key / Params | Quantum Consideration | Remote Detection |
|---|---|---|---|---|---|---|
| Asymmetric | RSA | PKCS#1 / RFC 8017 | Classical | `1024`/`2048`/`3072`/`4096` bits | Broken by Shor's algorithm | X.509 `publicKeyAlgorithm` + `modulusLength` |
| Asymmetric | ECDSA / ECDH / ECC | FIPS 186-5 / SEC 2 | Classical | `P-256`, `P-384`, `P-521` | Broken by Shor's algorithm | X.509 `namedCurve` / TLS `cipher` / KEX |
| Asymmetric | EdDSA | RFC 8032 | Classical | `Ed25519`, `Ed448` | Broken by Shor's algorithm | X.509 `publicKeyAlgorithm` / TLS sigalg |
| Symmetric | AES | FIPS 197 | Classical | `128`, `192`, `256` bits (`GCM`) | Grover's halves effective security (`AES-256` remains strong) | TLS `cipher` (data-at-rest AES is `UNKNOWN` remotely) |
| Symmetric | ChaCha20-Poly1305 | RFC 8439 | Classical | `256`-bit key | Grover's halves to ~128-bit (considered quantum-resilient) | TLS 1.3 / 1.2 negotiated `cipher` |
| Hash | SHA-256 / SHA-384 / SHA-512 | FIPS 180-4 | Classical | `256`/`384`/`512` bits | Collision/preimage resistance reduced (`SHA-384`/`512` preferred) | X.509 `signatureAlgorithm` / TLS PRF |
| Hash | SHA-3 | FIPS 202 | Classical | `SHA3-256`/`384`/`512` | Quantum-resilient at `>=256` bits | Rarely visible in TLS; `UNKNOWN` if internal |
| PQC KEM | **ML-KEM** | **FIPS 203** | Post-Quantum | `ML-KEM-512/768/1024` | Quantum-resistant (Module-LWE) | TLS 1.3 hybrid KEX group (e.g. `X25519MLKEM768`) |
| PQC Sig | **ML-DSA** | **FIPS 204** | Post-Quantum | `ML-DSA-44/65/87` | Quantum-resistant (Module-LWE) | X.509 `signatureAlgorithm` OID when adopted |
| PQC Sig | **SLH-DSA** | **FIPS 205** | Post-Quantum | `SLH-DSA-128/192/256` | Quantum-resistant (stateless hash-based) | X.509 `signatureAlgorithm` OID when adopted |

**Remote Visibility Rule:** Server-side database encryption, internal JWT/API signing keys, and offline KMS algorithms **cannot** be determined from a remote TLS scan and must be explicitly recorded as `UNKNOWN`.

---

## 6. Cryptographic Evidence Model & 7. Provenance / Confidence

- **Storage Decision:**
  - **Phase 1–5:** Store derived cryptographic inventory dynamically (computed on demand from `Investigation.reconData.ssl` and `generatedFindings`), with analyst decisions in `Investigation.relationshipReviews` under a collision-safe **`crypto:`** namespace (zero new MongoDB collections, avoiding 16 MB BSON bloat).
  - **Future Phase 6–7 (PQC Signatures & Encrypted Evidence):** Introduce a dedicated collection (e.g. `ProtectedEvidenceRecord`) only when storing PQC-wrapped ciphertexts/signatures so `Investigation` documents stay compact.
- **Confidence (`cryptoConfidenceService` inside `cryptoEvidenceService.js`):** Reuses `SOURCE_RELIABILITY` and `evaluateFindingEvidenceReliability`, penalizes duplicate observations and stale timestamps (`>30d`), and returns `null` (`"Unavailable"`) when metadata is missing.

---

## 8. Security and Trust Model

Every cryptographic observation must carry an explicit classification:
- **`OBSERVED_FACT`:** Directly observed in TLS handshake (`socket.getCipher()`, `socket.getProtocol()`, `X509Certificate` fields).
- **`DETERMINISTIC_INFERENCE`:** Derived from observed cipher suite string (e.g. inferring `SHA-384` PRF from `TLS_AES_256_GCM_SHA384` or `ECDHE` key exchange from `ECDHE-RSA-AES128-GCM-SHA256`).
- **`AI_HYPOTHESIS`:** Optional AI migration/context commentary—**AI must never assert that an algorithm is present**.
- **`UNKNOWN`:** Parameters not observable remotely (data-at-rest cipher, KMS key rotation, internal signing).

---

## 9. PQC Compatibility Design (FIPS 203 / 204 / 205)

- **ML-KEM (FIPS 203):** Establishes shared secret via encapsulation/decapsulation; **must** be paired with HKDF + authenticated encryption (`AES-256-GCM` or `ChaCha20-Poly1305`)—ML-KEM alone does not encrypt evidence.
- **ML-DSA (FIPS 204):** Future Phase 6 signing of `integratedReportService` `deterministicHash` / canonical JSON reports + public key verification metadata.
- **SLH-DSA (FIPS 205):** Stateless hash-based signature alternative for long-lived archival evidence integrity.
- **Recommended Maintained Libraries (Future Evaluation in Phase 6):**
  - OpenSSL 3.5+ / Node.js native `crypto` (when Node links OpenSSL 3.5+ with native FIPS 203/204/205) OR `@noble/post-quantum` (pure TypeScript/JS, audited, zero native C++ build fragility on Windows, MIT license) / `liboqs` (`oqs-node`).

---

## 10. Key Management Architecture (Required Before Phases 6–7)

- **Zero Plaintext Private Keys in MongoDB:** Private keys must never be stored in plaintext in MongoDB.
- **Key Wrapping & Separation:** Separate **signing keys** (ML-DSA / SLH-DSA) from **KEM/encryption keys** (ML-KEM / DEK). Encrypt user/investigation private keys at rest using a server KEK (`process.env` / OS keystore / KMS) + AES-256-GCM (`iv`, `authTag`).
- **Lifecycle:** Versioned `keyId`, rotation (`active` -> `verify_only` -> `retired`), access control (`protect` + ownership), backup/recovery policy, and append-only key-usage audit logs.

---

## 11. Proposed Backend Directory Structure & 12. API Architecture

```
backend/services/intelligence/quantumSecurity/
  ├── cryptoAlgorithmRegistry.js   [NEW]
  ├── cryptoNormalizerService.js   [NEW]
  ├── cryptoEvidenceService.js     [NEW]
  ├── cryptoInventoryService.js    [NEW]
  └── quantumSecurityService.js    [NEW]
```

Proposed Phase 1 Endpoints (`/api/intelligence/...`, `protect` + `loadOwnedInvestigation`):
- `GET /api/intelligence/quantum/registry` — Query classical & PQC algorithm registry.
- `GET /api/intelligence/investigations/:id/crypto-inventory` — Normalized crypto inventory, observations, `UNKNOWN` gaps, and evidence provenance.
- `POST /api/intelligence/investigations/:id/crypto-inventory/refresh` — Recompute inventory from persisted recon/findings.
- `GET /api/intelligence/investigations/:id/crypto-inventory/history` — Compare current vs. prior cryptographic observations.

---

## 13. Proposed Frontend Architecture `[FUTURE IMPLEMENTATION]`

- New workspace tab **`QUANTUM SECURITY`** (`QuantumSecurityPanel.tsx`) in `InvestigationWorkspace.tsx` + `frontend/src/types/quantumSecurity.ts`:
  - Phase 1–2: Cryptographic Inventory, Algorithm Detection, Cryptographic Evidence, Observation History.
  - Phase 3–5: Quantum Vulnerability, PQC Readiness, Quantum Risk & Migration Recommendations.
  - Phase 6–8: PQC Signature Verification badge on `IntegratedReportModal.tsx` & Unified Intelligence integration.

---

## 14. Performance & 15. Security Risks and Mitigations

- **Hardware Fit (Windows, 16 GB RAM, RTX 3050 4 GB VRAM):** 100% deterministic Node.js `crypto` / protocol parsing—zero GPU/VRAM usage, `< 5ms` inventory normalization.
- **Key Risks:**
  - *Remote blindness:* Mitigated by mandatory `UNKNOWN` classification for non-TLS assets.
  - *Algorithm misidentification:* Mitigated by strict `OBSERVED_FACT` vs `DETERMINISTIC_INFERENCE` rules and zero AI algorithm detection.
  - *Key leakage in Phase 6–7:* Mitigated by forbidding plaintext private keys in MongoDB and enforcing KEK/DEK separation.

---

## 16. Eight-Phase Development Roadmap Review

| Phase | Objective | Key Services (Reuse / New) | Prerequisites & Sequencing Notes |
|---|---|---|---|
| **1. Cryptographic Intelligence Foundation** | Registry, normalization, provenance, inventory APIs | Reuse `sslService`, `provenanceService`; New `quantumSecurity/*` | **Ready now**; zero breaking changes |
| **2. Cryptographic Algorithm Detection** | Enhance `sslService.js` (`getEphemeralKeyInfo`, full chain X.509) & cipher parser | Extend `sslService.js`, `cryptoNormalizerService.js` | Depends on Phase 1 registry |
| **3. Quantum Vulnerability Assessment** | Shor/Grover/HNDL deterministic rules & findings | New `quantumVulnerabilityService.js` | Depends on Phase 1–2 |
| **4. PQC Readiness Scanner** | Hybrid KEX (`X25519MLKEM768`) & PQC readiness checks | New `pqcReadinessService.js` | Depends on Phase 2–3 |
| **5. Quantum Risk Scoring & Migration** | Separate Quantum Risk score + migration roadmap | Reuse `riskAssessmentEngine` patterns | Depends on Phase 3–4 |
| **6. PQC Digital Signature Integration** | ML-DSA / SLH-DSA report signing + key management | New `pqcKeyManagementService.js`, `pqcSignatureService.js` | **Prerequisite:** Key-wrapping & separation design (Section 10) |
| **7. Quantum-Resistant Evidence Protection** | ML-KEM + AES-256-GCM hybrid evidence sealing | New `ProtectedEvidenceRecord` model | Depends on Phase 6 KMS |
| **8. PQC Reporting & Unified Integration** | Wire into `unifiedIntelligenceService`, `integratedReportService`, `UnifiedIntelligenceDashboard` | Reuse Phase 7 Unified Orchestrator | Depends on Phase 1–7 |

*Sequencing Adjustment Note:* Key management design (Phase 6 prerequisite) must be finalized and tested *before* any ML-DSA/ML-KEM keys are generated in Phases 6–7.

---

## 17. File-by-File Impact Assessment (Phase 1 Implementation Plan)

- **New:** `backend/services/intelligence/quantumSecurity/{cryptoAlgorithmRegistry,cryptoNormalizerService,cryptoEvidenceService,cryptoInventoryService,quantumSecurityService}.js`, `backend/tests/testQuantumPhase1Foundation.js`.
- **Modified (Additive):** `backend/controllers/intelligenceFoundationController.js`, `backend/routes/intelligenceRoutes.js`.

---

## 18. Final Recommendations

1. Approve Phase 1 implementation using the 5-service `quantumSecurity/` layout reusing `provenanceService.js` and `sslService.js`.
2. Enforce strict `OBSERVED_FACT` / `DETERMINISTIC_INFERENCE` / `AI_HYPOTHESIS` / `UNKNOWN` classification from day one.
3. Keep Phase 1 100% deterministic (zero Ollama VRAM overhead).
