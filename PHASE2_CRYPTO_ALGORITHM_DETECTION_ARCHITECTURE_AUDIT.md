# ForenX AI LearnOSINT – Quantum Security Intelligence
## Phase 2 – Stage 1: Cryptographic Algorithm Detection Architecture Audit

**Audit Type:** Strictly Read-Only Architecture Audit  
**Scope:** Designing deterministic, evidence-backed Cryptographic Algorithm Detection on top of the Phase 1 Cryptographic Intelligence Foundation  
**Constraints:** Zero implementation files modified; zero schema/config/dependency/Git changes.

---

## 1. Existing Architecture Findings

Inspection of the current repository confirms that Phase 1 established a clean, deterministic foundation under `backend/services/intelligence/quantumSecurity/` and integrated it into the existing intelligence APIs and `InvestigationWorkspace.tsx`:

- **Cryptographic Registry (`backend/services/intelligence/quantumSecurity/cryptoAlgorithmRegistry.js`):**
  - Defines `CRYPTO_ALGORITHMS` with `14` controlled entries (`11` Classical: `ALG_RSA`, `ALG_ECC`, `ALG_ECDSA`, `ALG_ECDH`, `ALG_EDDSA`, `ALG_AES`, `ALG_CHACHA20`, `ALG_SHA256`, `ALG_SHA384`, `ALG_SHA512`, `ALG_SHA3`; `3` Post-Quantum: `ALG_ML_KEM`, `ALG_ML_DSA`, `ALG_SLH_DSA`).
  - Provides exact-match `lookupAlgorithm(rawIdentifier)` (by ID, exact OID, or exact lowercase alias) and `listRegisteredAlgorithms({ family, classification })`.
  - Intentionally avoids substring matching for PQC so unverified strings are never misclassified as post-quantum.
- **Normalization & Cipher Decomposition (`backend/services/intelligence/quantumSecurity/cryptoNormalizerService.js`):**
  - Exports `TRUST_CLASSIFICATIONS` (`OBSERVED_FACT`, `DETERMINISTIC_INFERENCE`, `AI_HYPOTHESIS`, `UNKNOWN`), `normalizeTlsVersion`, `parseCipherSuiteComponents`, and `normalizeSingleObservation`.
  - `parseCipherSuiteComponents` currently parses `AES_256_GCM`/`AES256-GCM`, `AES_128_GCM`/`AES128-GCM`, `AES256`, `AES128`, `CHACHA20_POLY1305`, `SHA384`, `SHA256`, `ECDHE-`, `-RSA-`, and `-ECDSA-`.
  - Legacy/additional TLS tokens (`DHE-`, `-DSS-`, `3DES`/`DES-CBC3`, `RC4`, `CBC`, `CCM`, `ARIA`, `CAMELLIA`, `SHA`/`SHA1`, `MD5`, `PSK`) are not yet decomposed.
  - `normalizeSingleObservation` falls back to substring checks (`rsa`, `ecdsa`, `ed25519`/`ed448`) for X.509 `signatureAlgorithm` strings (e.g., `sha256WithRSAEncryption`), but does not separately extract the embedded signature hash algorithm (`SHA-256`, `SHA-384`, `SHA-512`, `SHA-1`).
- **Evidence, Confidence & Provenance (`backend/services/intelligence/quantumSecurity/cryptoEvidenceService.js`):**
  - `computeCryptoConfidence` scores each observation deterministically using `SOURCE_RELIABILITY` (`30%`), directness (`30%`), parameter completeness (`20%`), and freshness (`20%`, with `<=7d` = `100%`, `<=30d` = `80%`, `>30d` = `50%`).
  - `buildCryptoEvidenceRecords` attaches `provenanceService.buildProvenance` metadata and deduplicates by `observationId`.
- **Inventory & Remote Blindness (`backend/services/intelligence/quantumSecurity/cryptoInventoryService.js`):**
  - `buildCryptoInventory` reads `investigation.reconData?.ssl`, emits `PARTIAL` (when remote TLS observations exist) or `NOT_AVAILABLE` (when SSL data is absent), and always attaches `REMOTE_BLINDNESS_LIMITATIONS`.
  - Currently inspects only leaf `ssl.publicKeyAlgorithm`, `ssl.signatureAlgorithm`, and `ssl.cipher`—it does not inspect `ssl.chain[]` certificates, ephemeral key exchange group details, or HTTP/DNS metadata.
- **Orchestration, Controllers & Routes:**
  - `backend/services/intelligence/quantumSecurity/quantumSecurityService.js` exposes `getCryptographicInventory` (`QUANTUM_FOUNDATION_VERSION = "1.0.0"`) and `getAlgorithmRegistryCatalog`.
  - `backend/controllers/intelligenceFoundationController.js` and `backend/routes/intelligenceRoutes.js` expose:
    - `GET /api/intelligence/investigations/:id/quantum-security/inventory`
    - `GET /api/intelligence/investigations/:id/quantum-security/algorithms`
  - Both routes enforce `protect` + `loadOwnedInvestigation` (`400` invalid ObjectId, `401` unauthenticated, `403`/`404` non-owner).
- **Recon Engine (`backend/services/recon/sslService.js` & siblings):**
  - `sslService.js` validates targets via `targetValidator.validateTarget(rawDomain, { resolveDns: true })`, opens a TLS socket (`tls.connect(443, domain, ...)` with `10000ms` timeout), parses leaf cert via `crypto.X509Certificate`, captures `protocol`, `cipherInfo.name`, `fingerprint256`, `serialNumber`, and `chain[]` (`role`, `subject`, `issuer`, `validTo`).
  - `sslService.js` does **not** currently call `socket.getEphemeralKeyInfo()` (which reveals TLS 1.2/1.3 ECDHE curve/group such as `X25519` or `P-256` when supported by Node `tls.TLSSocket`), nor does it store `publicKeyAlgorithm`/`signatureAlgorithm`/`keySize` on intermediate/root `chain[]` items.
- **Frontend (`frontend/src/components/intelligence/QuantumSecurityPanel.tsx`, `frontend/src/types/quantumSecurity.ts`, `frontend/src/services/api.ts`):**
  - Renders 6 KPI cards, classification/family/trust filters, search, provenance & evidence inspector, expandable TLS/certificate & remote blindness details, and Algorithm Registry Explorer.

---

## 2. Reusable Phase 1 & Existing Platform Services

Phase 2 **must reuse** the following existing modules rather than duplicating logic:

| Existing File | Reusable Capability | Phase 2 Role |
| --- | --- | --- |
| `backend/services/intelligence/quantumSecurity/cryptoAlgorithmRegistry.js` | `CRYPTO_ALGORITHMS`, `lookupAlgorithm`, `listRegisteredAlgorithms` | Canonical algorithm IDs, OIDs, aliases, Classical/PQC classification (extend with legacy/TLS primitives as needed) |
| `backend/services/intelligence/quantumSecurity/cryptoNormalizerService.js` | `TRUST_CLASSIFICATIONS`, `normalizeTlsVersion`, `parseCipherSuiteComponents`, `normalizeSingleObservation` | Shared normalization contract and cipher decomposition |
| `backend/services/intelligence/quantumSecurity/cryptoEvidenceService.js` | `computeCryptoConfidence`, `buildCryptoEvidenceRecords` | Deterministic confidence scoring, deduplication, and `provenanceService` wrapping |
| `backend/services/intelligence/quantumSecurity/cryptoInventoryService.js` | `REMOTE_BLINDNESS_LIMITATIONS`, `buildCryptoInventory` | Inventory assembly and `PARTIAL`/`NOT_AVAILABLE` status semantics |
| `backend/services/intelligence/quantumSecurity/quantumSecurityService.js` | `getCryptographicInventory`, `getAlgorithmRegistryCatalog` | Public service facade consumed by controllers and Unified Intelligence |
| `backend/services/intelligence/provenanceService.js` | `buildProvenance`, `parseIsoOrNull` | Evidence lineage & timestamp normalization |
| `backend/services/investigation/correlation/entityNormalizer.js` | `stableId`, `redactSensitiveText` | Deterministic observation IDs and secret redaction |
| `backend/services/recon/sslService.js` & `targetValidator.js` | `getSSLInfo`, `validateTarget`, `safeHttpGet` | Safe, SSRF-protected TLS & HTTP collection |
| `backend/controllers/intelligenceFoundationController.js` | `loadOwnedInvestigation` | ObjectId validation + authenticated ownership enforcement |

---

## 3. Available Cryptographic Evidence Sources

Evaluation of all ForenX Recon and Intelligence sources:

### A. TLS Detection (`reconData.ssl`)
- **Directly Observable (`OBSERVED_FACT`):**
  - Negotiated TLS protocol version (`TLSv1.2`, `TLSv1.3`, etc. via `socket.getProtocol()`).
  - Negotiated cipher suite string (e.g., `TLS_AES_256_GCM_SHA384`, `ECDHE-RSA-AES128-GCM-SHA256` via `socket.getCipher()?.name`).
  - Ephemeral key exchange group/size if captured via `socket.getEphemeralKeyInfo()` (currently not persisted by `sslService.js`; **requires small additive enhancement to `sslService.js`**).
- **Deterministically Inferable (`DETERMINISTIC_INFERENCE`):**
  - Symmetric cipher + key size + mode (`AES-256-GCM`, `AES-128-GCM`, `ChaCha20-Poly1305`) from the negotiated cipher suite name.
  - PRF/Hash algorithm (`SHA-256`, `SHA-384`) from the negotiated cipher suite name.
  - TLS 1.2 key exchange (`ECDHE`, `DHE`) and authentication (`RSA`, `ECDSA`) tokens from TLS 1.2 cipher suite names.
- **TLS 1.2 vs. TLS 1.3 Differences:**
  - TLS 1.2 cipher suites encode Key Exchange + Authentication + Symmetric + Hash (e.g., `ECDHE-RSA-AES128-GCM-SHA256`).
  - TLS 1.3 cipher suites (`TLS_AES_256_GCM_SHA384`, `TLS_AES_128_GCM_SHA256`, `TLS_CHACHA20_POLY1305_SHA256`) encode **only** Symmetric AEAD + HKDF Hash; they do **not** encode key exchange group or authentication algorithm. Authentication in TLS 1.3 is determined from the certificate / TLS handshake signature, and key exchange group (e.g., `X25519` vs `X25519MLKEM768`) requires `getEphemeralKeyInfo()` or stays `UNKNOWN`.

### B. Certificate Detection (`reconData.ssl` & `reconData.ssl.chain[]`)
- **Directly Observable (`OBSERVED_FACT`):**
  - Leaf certificate `publicKeyAlgorithm` (`rsa`, `ec`, `ed25519`, `ed448`), `keySize` (RSA `modulusLength` e.g., `2048`/`4096` or EC `namedCurve` e.g., `prime256v1`/`secp384r1`), `signatureAlgorithm` (e.g., `sha256WithRSAEncryption`, `ecdsa-with-SHA256`), `fingerprint256`, `serialNumber`, `validFrom`, `validTo`, `subject`, `issuer`.
- **Deterministically Inferable (`DETERMINISTIC_INFERENCE`):**
  - Signature hash primitive embedded in `signatureAlgorithm` (e.g., `SHA-256` from `sha256WithRSAEncryption`).
  - Key bit-length from named EC curve (e.g., `prime256v1`/`P-256` -> `256` bits, `secp384r1`/`P-384` -> `384` bits).
- **Requires Additional Extraction (`sslService.js` additive enhancement):**
  - Intermediate/Root `chain[]` certificates currently store only `{ role, subject, issuer, validTo }`; extracting `publicKeyAlgorithm`, `signatureAlgorithm`, `keySize`, and `fingerprint256` per chain item is possible directly from the already-fetched `socket.getPeerCertificate(true)` chain with zero extra network calls.

### C. HTTP & Server Configuration (`reconData.headers`, `reconData.technology`)
- **Classification:** **Not observable for cryptographic algorithms** (except transport-policy context).
- `headerService.js` checks `Strict-Transport-Security` (HSTS enforcement), `Content-Security-Policy`, etc. HSTS confirms HTTPS policy enforcement, **not** cryptographic primitives.
- `technologyService.js` identifies web servers/CDNs (e.g., Nginx, Cloudflare), which **must never** be used to guess internal server cryptography.

### D. Other Potential Sources

| Source | Current ForenX Support | Classification | Notes |
| --- | --- | --- | --- |
| **SSH algorithms** | None (`scanManager.js` has no port 22/SSH module) | 4. Not observable with current architecture | Do not implement SSH scanner in Phase 2 |
| **DNSSEC (`DNSKEY`/`DS`/`RRSIG`) & `TLSA`/`SSHFP`** | `dnsResolverService.js` queries `A/AAAA/MX/NS/TXT/CNAME/SOA/CAA/_dmarc` only | 3. Requires additional scanning/integration | Not currently collected; remains `UNKNOWN` |
| **JWT signing algorithms** | None in Recon Engine | 4. Not observable with current architecture | No JWT token inspection in Recon |
| **API authentication algorithms** | None in Recon Engine | 4. Not observable with current architecture | Remains `UNKNOWN` |
| **Application-level encryption** | None | 4. Not observable with current architecture | Server-internal; `REMOTE_BLINDNESS_LIMITATIONS` |
| **Database / at-rest encryption** | None | 4. Not observable with current architecture | Server-internal; `REMOTE_BLINDNESS_LIMITATIONS` |

---

## 4. Detection Limitations

1. **Remote Observation Boundary:** ForenX observes only public TLS/X.509 metadata on port 443. Internal database, disk, KMS, JWT, and inter-service cryptography are strictly `UNKNOWN`.
2. **Negotiated vs. Advertised Capabilities:** A single `tls.connect` handshake observes **one negotiated** protocol, cipher suite, and leaf certificate—it does **not** enumerate all cipher suites or TLS versions advertised by the server. The UI and API must label these as *"Negotiated in observed handshake"*, never *"All supported server algorithms"*.
3. **TLS 1.3 Ephemeral KEX Blindness (Until Captured):** Without `socket.getEphemeralKeyInfo()`, TLS 1.3 key exchange group (`X25519`, `P-256`, `X25519MLKEM768`) cannot be observed from `TLS_AES_256_GCM_SHA384` alone and must be reported as `UNKNOWN`.
4. **No HTTP/Technology Inference:** Using HTTPS or Nginx/Cloudflare never implies RSA, ECC, or AES without TLS/X.509 evidence.
5. **No Certificate-Signature vs. TLS-KEX Conflation:** A `sha256WithRSAEncryption` certificate signature signs the X.509 certificate; it does **not** mean TLS key exchange used RSA (e.g., TLS 1.2 `ECDHE-RSA-...` or TLS 1.3 uses ephemeral ECDHE for key exchange).

---

## 5. Proposed Backend Architecture (Phase 2)

Modular pipeline inside `backend/services/intelligence/quantumSecurity/` reusing all Phase 1 services:

1. **`detectors/tlsAlgorithmDetector.js`** *(new)*
   - Reads `reconData.ssl` (`protocol`, `cipher`, `ephemeralKeyInfo`, `scannedAt`).
   - Calls `cryptoNormalizerService.parseCipherSuiteComponents` + `normalizeTlsVersion`.
   - Emits `OBSERVED_FACT` for negotiated TLS protocol, raw cipher suite, and ephemeral KEX group (when present), and `DETERMINISTIC_INFERENCE` for cipher-suite-derived Symmetric/Hash/TLS-1.2-KEX/TLS-1.2-Auth components.
   - Explicitly separates **TLS Key Exchange**, **TLS Authentication**, **TLS Symmetric Encryption**, and **TLS PRF/Hash**.
2. **`detectors/certificateAlgorithmDetector.js`** *(new)*
   - Reads leaf `reconData.ssl` (`publicKeyAlgorithm`, `signatureAlgorithm`, `keySize`, `fingerprint256`, `chain[]`).
   - Emits `OBSERVED_FACT` for **Certificate Public Key** (with `keySize` / `namedCurve`) and **Certificate Signature** (preserving leaf vs. chain role without conflating with TLS KEX).
   - Emits `DETERMINISTIC_INFERENCE` for signature hash algorithm extracted from compound X.509 names (e.g., `sha256WithRSAEncryption` -> `SHA-256`) and curve bit-length mapping.
3. **`cryptoAlgorithmRegistry.js`** *(minimal additive update)*
   - Keep all 14 existing entries and IDs unchanged.
   - Add controlled classical/legacy entries (`ALG_3DES`, `ALG_RC4`, `ALG_SHA1`, `ALG_MD5`, `ALG_DSA`, `ALG_X25519`, `ALG_X448`) and exact-OID/alias mappings for common X.509 OIDs (`1.2.840.113549.1.1.11`, `1.2.840.10045.4.3.2`, etc.) so legacy/weak TLS observations are accurately detected instead of falling into `ALG_UNKNOWN`.
4. **`cryptoNormalizerService.js`** *(minimal additive update)*
   - Expand `parseCipherSuiteComponents` for legacy/additional suites (`DHE-`, `DES-CBC3`/`3DES`, `RC4`, `CBC`, `CCM`, `SHA`/`SHA1`, `MD5`, `DSS`).
   - Add `extractSignatureHashAlgorithm(rawSig)` helper so compound X.509 signature strings yield both the signature algorithm and its inferred hash without duplicating logic.
   - Include `source` and `evidenceRef` (or chain index) in `obsKey` to distinguish identical algorithms observed across distinct roles/chain certificates while still deduplicating true duplicates.
5. **`cryptoInventoryService.js` & `quantumSecurityService.js`** *(reuse & compose)*
   - `buildCryptoInventory` delegates observation collection to `tlsAlgorithmDetector` and `certificateAlgorithmDetector`, then passes combined observations into `cryptoEvidenceService.buildCryptoEvidenceRecords`.
   - Add `detectionSummary` (counts by source, role, classical vs. PQC vs. unknown, negotiated vs. inferred) while keeping Phase 1 response fields 100% backward-compatible.
6. **`backend/services/recon/sslService.js`** *(small additive enhancement)*
   - Optionally capture `ephemeralKeyInfo` from `socket.getEphemeralKeyInfo?.()` and per-chain `{ signatureAlgorithm, publicKeyAlgorithm, keySize, fingerprint256 }` from already-parsed `cert.raw` in `chain[]` without altering existing `sslPayload` fields or breaking Recon tests.

---

## 6. Proposed Frontend Improvements

Enhance `frontend/src/components/intelligence/QuantumSecurityPanel.tsx` and `frontend/src/types/quantumSecurity.ts` (preserving all existing Phase 1 layout and controls):

- **Role & Source Grouping / Badges:** Clearly display `role` (e.g., `TLS Key Exchange`, `TLS Symmetric`, `TLS Hash`, `Certificate Public Key`, `Certificate Signature`, `Chain Intermediate`) and `source` (`SSL/TLS Handshake` vs. `X.509 Leaf Certificate` vs. `X.509 Certificate Chain`).
- **Evidence Classification & Confidence:** Keep `OBSERVED_FACT`, `DETERMINISTIC_INFERENCE`, `AI_HYPOTHESIS`, `UNKNOWN` badges and deterministic confidence score + reason breakdown.
- **Protocol & Certificate Context:** Show `tlsVersion`, `cipherSuite` (labeled *"Negotiated Cipher Suite"*), `keySize` / `namedCurve`, `observedAt`, and `evidenceRef`.
- **Unknown / Unsupported Algorithms Section:** Dedicated highlight for `isKnownAlgorithm === false` entries preserving `originalObservedValue` verbatim so analysts see unmapped OIDs/ciphers.
- **Expandable Technical Evidence:** Per-observation expandable drawer showing `provenanceId`, `sourceModule`, `sourceTool`, `originalObservedValue`, `evidenceIds`, and confidence factor breakdown.
- **Refresh / Re-evaluate Trigger:** Button calling the deterministic inventory refresh/detection endpoint (with in-flight request sequence guard).

---

## 7. API Design

Preserve existing Phase 1 endpoints and add at most one optional detection/recalculation endpoint if needed, with **zero new MongoDB collections**:

| Method & Route | Purpose | Auth & Ownership | Notes |
| --- | --- | --- | --- |
| `GET /api/intelligence/investigations/:id/quantum-security/inventory` | Existing inventory + Phase 2 detected algorithms & `detectionSummary` | `protect` + `loadOwnedInvestigation` | Backward-compatible Phase 1 contract |
| `POST /api/intelligence/investigations/:id/quantum-security/detect` | Trigger deterministic algorithm detection / recalculation on persisted Recon data (read-only over DB unless explicitly cached) | `protect` + `loadOwnedInvestigation` | Reuses `getCryptographicInventory` |
| `GET /api/intelligence/investigations/:id/quantum-security/algorithms` | Existing algorithm registry catalog | `protect` + `loadOwnedInvestigation` | Unchanged |

- **Unified Intelligence Compatibility:** `quantumSecurityService.getCryptographicInventory` remains synchronous/deterministic and side-effect-free, allowing `unifiedIntelligenceService.js` to consume it safely in a future integration without triggering network scans or AI calls.

---

## 8. Security Considerations

- **SSRF & DNS Rebinding:** Keep `targetValidator.validateTarget` and `safeHttpGet` untouched. If `sslService.js` is enhanced to capture `ephemeralKeyInfo` / chain X.509 details, connect using `validated.resolvedAddresses[0]` with `servername: domain` (TLS SNI) when an IP was resolved, closing the small DNS-rebinding window between `validateTarget` and `tls.connect`.
- **Timeouts & Bounded Concurrency:** Preserve `sslService.js` `10000ms` socket timeout and `scanManager.js` `MODULE_TIMEOUT_MS = 15000` / `CONCURRENCY_LIMIT = 4`. Phase 2 detection operates on already-persisted `reconData.ssl` in memory (`< 1 ms`), preventing duplicate network scans.
- **Input Validation & Ownership:** Enforce `mongoose.Types.ObjectId.isValid(id)` (`400`) and `investigation.user === req.user._id` (`403`/`404`) via `loadOwnedInvestigation`.
- **Sensitive Data Protection:** Apply `redactSensitiveText` to all raw strings; never inspect, store, or serialize private keys.

---

## 9. Performance Considerations

- **On-Demand Deterministic Processing:** Phase 1 benchmarks showed `buildCryptoInventory` executes in `~0.12 ms` and live API responds in `~90–101 ms`. Adding `tlsAlgorithmDetector` and `certificateAlgorithmDetector` with bounded chain iteration (`<= 10` certs) keeps CPU cost sub-millisecond.
- **Duplicate Scan Prevention:** Phase 2 detection reads persisted `investigation.reconData.ssl` and does **not** trigger live TLS handshakes on dashboard/tab loads.
- **Bounded Memory:** Deduplicate observations by `observationId` in `cryptoEvidenceService.js` before returning payloads.

---

## 10. Testing Matrix

| Scenario | Fixture Type | Expected Outcome |
| --- | --- | --- |
| TLS 1.2 (`ECDHE-RSA-AES128-GCM-SHA256`) | Offline unit fixture | `TLSv1.2`, `ECDHE` (KEX), `RSA` (Auth), `AES-128-GCM` (Sym), `SHA-256` (Hash) as `DETERMINISTIC_INFERENCE` |
| TLS 1.3 (`TLS_AES_256_GCM_SHA384`) | Offline unit fixture | `TLSv1.3`, `AES-256-GCM` (Sym), `SHA-384` (Hash); KEX remains `UNKNOWN` unless `ephemeralKeyInfo` present |
| RSA certificate (`rsaEncryption`, `2048`, `sha256WithRSAEncryption`) | Offline unit fixture | Cert Public Key `ALG_RSA` (`2048`), Cert Signature `ALG_RSA`, inferred `ALG_SHA256`; **not** conflated with TLS KEX |
| ECDSA certificate (`EC`, `prime256v1`, `ecdsa-with-SHA256`) | Offline unit fixture | Cert Public Key `ALG_ECDSA`/`ALG_ECC` (`prime256v1`), Cert Signature `ALG_ECDSA` |
| EdDSA certificate (`Ed25519`) | Offline unit fixture | Cert Public Key `ALG_EDDSA`, Cert Signature `ALG_EDDSA` |
| Legacy / Weak cipher suite (`DES-CBC3-SHA`, `RC4-MD5`) | Offline unit fixture | `ALG_3DES`/`ALG_RC4`/`ALG_SHA1`/`ALG_MD5` detected accurately |
| Missing certificate fields | Offline unit fixture | Only present fields emitted; missing fields omitted without fabrication |
| Unknown algorithm / unsupported OID (`1.3.6.1.4.1.99999.1`) | Offline unit fixture | `algorithmId: "ALG_UNKNOWN"`, `isKnownAlgorithm: false`, raw value preserved |
| Duplicate observations | Offline unit fixture | Excluded via `duplicateObservationsExcluded` count |
| Partial SSL results | Offline unit fixture | `inventoryStatus: "PARTIAL"`, `REMOTE_BLINDNESS_LIMITATIONS` included |
| No SSL results (`reconData: {}`) | Offline unit fixture | `inventoryStatus: "NOT_AVAILABLE"`, `observations: []` |
| Unauthorized (`401`) & Cross-user (`403`) & Bad ID (`400`) | Live local Express + disposable MongoDB fixture | Enforced by `protect` + `loadOwnedInvestigation` |
| Live TLS handshake against real external domain | External network test (separate from offline unit suite) | Captures real `protocol`, `cipher`, `chain[]`, `ephemeralKeyInfo` |

---

## 11. Recommended Implementation Stages

1. **Stage 2 – Backend Detection Engine:**
   - Extend `cryptoAlgorithmRegistry.js` & `cryptoNormalizerService.js` for legacy/weak ciphers, X.509 OIDs, and signature-hash extraction.
   - Implement `detectors/tlsAlgorithmDetector.js` and `detectors/certificateAlgorithmDetector.js`.
   - Integrate into `cryptoInventoryService.js` and `quantumSecurityService.js`; add `POST .../quantum-security/detect` route if needed.
   - Optionally enhance `sslService.js` to capture `ephemeralKeyInfo` and chain X.509 metadata.
   - Add comprehensive `backend/tests/testPhase2CryptoDetection.js`.
2. **Stage 3 – Frontend Visualization:**
   - Update `frontend/src/types/quantumSecurity.ts`, `frontend/src/services/api.ts`, and `QuantumSecurityPanel.tsx` with role/source grouping, unknown-algorithm callouts, expandable technical evidence, and refresh action.
3. **Stage 4 – Final Verification & Quality Audit:**
   - Run unit, regression, live API security, TypeScript, Vite build, lint, and Chrome CDP desktop/tablet/mobile checks.

---

## 12. Risks & Unresolved Questions

1. **Node.js `socket.getEphemeralKeyInfo()` Availability:** On some Node/OpenSSL builds or TLS 1.3 configurations, `getEphemeralKeyInfo()` may return `{}` or `undefined`; detector logic must treat missing ephemeral KEX as `UNKNOWN` rather than failing.
2. **Existing Investigations Without Chain X.509 Details:** Investigations scanned before any `sslService.js` update will only have leaf certificate fields in `reconData.ssl`; `certificateAlgorithmDetector.js` must handle both legacy leaf-only payloads and enriched `chain[]` payloads gracefully.
3. **Non-Blocking Phase 1 Observation:** `computeCryptoConfidence` applies `50%` freshness for `>30d` observations, though `reason` formatting uses `"Stale (...)"` which should remain consistent if surfaced in detection diagnostics.
