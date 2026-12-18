# ForenX AI LearnOSINT – Quantum Security Intelligence
## Phase 7: Quantum-Resistant Evidence Protection (ML-KEM + AEAD) Report

- **Cryptographic Library:** `@noble/post-quantum` (`ml-kem.js` — NIST FIPS 203 `ML-KEM-512`, `ML-KEM-768`, `ML-KEM-1024`) + Node.js native `crypto` (`AES-256-GCM` + `HKDF-SHA256`).
- **Hybrid Architecture:**
  1. Generate random 32-byte `DEK`.
  2. Encrypt evidence JSON with `AES-256-GCM` + AAD (`investigationId:protectionId:keyId:kemAlgorithm`).
  3. Encapsulate `sharedSecret` via ML-KEM public key.
  4. Derive 32-byte `KEK` via `HKDF-SHA256` and wrap `DEK` with `AES-256-GCM`.
  5. Zero `DEK`, `KEK`, `sharedSecret`, and decrypted `secretKey` buffers in `finally` blocks.
- **Backend Services & Models:**
  - `backend/models/QuantumProtectedEvidence.js`
  - `backend/services/intelligence/quantumSecurity/evidenceProtection/quantumEvidenceProtectionService.js`
- **API Endpoints:** `GET/POST /api/intelligence/quantum-security/keys/mlkem`, `GET .../evidence-protection`, `POST .../evidence-protection/encrypt`, `POST .../evidence-protection/:protectionId/decrypt`, `POST .../evidence-protection/:protectionId/rotate`.
- **Verification:** `PASS` (`testPhase3to8QuantumSecurity.js` + live API encrypt/decrypt/403 cross-user/400 tampered AEAD tag/key rotation).
