# ForenX AI LearnOSINT – Quantum Security Intelligence
## Phase 6: PQC Digital Signature Integration (ML-DSA) Report

- **Cryptographic Library:** `@noble/post-quantum` (`ml-dsa.js` — NIST FIPS 204 `ML-DSA-44`, `ML-DSA-65`, `ML-DSA-87`).
- **Backend Services & Models:**
  - `backend/models/QuantumKeyRecord.js` (`encryptedPrivateKey` stored with `select: false`)
  - `backend/models/QuantumSignatureRecord.js`
  - `backend/services/intelligence/quantumSecurity/keyVaultHelper.js` (AES-256-GCM + HKDF-SHA256 private-key protection, buffer zeroing)
  - `backend/services/intelligence/quantumSecurity/signatures/pqcSignatureService.js` (canonical JSON serialization, SHA-256 digest, ML-DSA sign & verify, explicit key rotation returning `409` on silent overwrite attempts)
- **API Endpoints:** `GET/POST /api/intelligence/quantum-security/keys/mldsa`, `GET .../signatures`, `POST .../signatures/sign`, `POST .../signatures/:signatureId/verify`.
- **Frontend UI:** `QuantumCryptoOperationsTabs.tsx` (`ML-DSA Signatures` sub-tab).
- **Security Guarantee:** Private keys are never stored in plaintext, never returned by APIs, and never logged. Signatures prove integrity and authenticity relative to the signing key—not the factual truth of underlying OSINT evidence.
- **Verification:** `PASS` (`testPhase3to8QuantumSecurity.js` + live API sign/verify/tamper-reject/rotation).
