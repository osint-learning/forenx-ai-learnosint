# ForenX AI LearnOSINT – Quantum Security Intelligence
## Phase 5: Quantum Risk Scoring & Migration Intelligence Report

- **Backend Service:** `backend/services/intelligence/quantumSecurity/risk/quantumRiskService.js`
- **API Endpoint:** `GET /api/intelligence/investigations/:id/quantum-security/risk`
- **Frontend UI:** `frontend/src/components/intelligence/quantum/QuantumAssessmentTabs.tsx` (`Quantum Risk & HNDL` sub-tab)
- **Separation of Concerns:** Dedicated Quantum Risk engine completely separate from generic OSINT `riskAssessmentEngine.js`.
- **Dimensions:** Independently tracks `inherentExposure`, `evidenceConfidence`, `migrationReadiness`, and `overallQuantumRisk`, mapped to `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFORMATIONAL`, or `UNKNOWN`.
- **Harvest Now, Decrypt Later (HNDL):** Assigns `HIGH` HNDL exposure only when evidence-supported classical key exchange or non-PQC TLS transport is observed, with explicit assumptions.
- **Migration Roadmap:** Ordered remediation steps with priorities, dependency warnings, and standards-based replacement categories.
- **Verification:** `PASS` (`testPhase3to8QuantumSecurity.js`, live API, Chrome CDP `Quantum Risk & HNDL` tab).
