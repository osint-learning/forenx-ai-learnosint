import React, { useState } from "react";
import { FileSignature, Shield, FileDown, Sparkles, CheckCircle2, Lock } from "lucide-react";
import { OsintService } from "../../../services/api";
import type {
    QuantumKeyMetadata,
    QuantumProtectedEvidenceItem,
    QuantumSignatureRecordItem,
} from "../../../types/quantumSecurity";

interface OpsProps {
    investigationId: string;
    subTab: "signatures" | "protection" | "reports";
    mldsaKeys: QuantumKeyMetadata[];
    signatures: QuantumSignatureRecordItem[];
    mlkemKeys: QuantumKeyMetadata[];
    protectedRecords: QuantumProtectedEvidenceItem[];
    onRefreshBundle: () => Promise<void>;
}

export const QuantumCryptoOperationsTabs: React.FC<OpsProps> = ({
    investigationId,
    subTab,
    mldsaKeys,
    signatures,
    mlkemKeys,
    protectedRecords,
    onRefreshBundle,
}) => {
    const [busy, setBusy] = useState<boolean>(false);
    const [statusMsg, setStatusMsg] = useState<string | null>(null);
    const [errMsg, setErrMsg] = useState<string | null>(null);

    const [dsaAlg, setDsaAlg] = useState<string>("ML-DSA-65");
    const [artifactType, setArtifactType] = useState<string>("quantum_security_report");
    const [kemAlg, setKemAlg] = useState<string>("ML-KEM-768");
    const [evLabel, setEvLabel] = useState<string>("Sensitive TLS Observation");
    const [evText, setEvText] = useState<string>('{"note":"Confidential OSINT artifact"}');
    const [decryptedView, setDecryptedView] = useState<{ label: string; payload: string } | null>(null);
    const [aiExplanation, setAiExplanation] = useState<{ classification: string; explanation: string; mode: string } | null>(null);

    async function runAction(fn: () => Promise<void>) {
        if (busy) return;
        setBusy(true);
        setErrMsg(null);
        setStatusMsg(null);
        try {
            await fn();
        } catch (err: any) {
            setErrMsg(err?.response?.data?.message || err?.message || "Operation failed.");
        } finally {
            setBusy(false);
        }
    }

    if (subTab === "signatures") {
        const hasActiveDsa = mldsaKeys.some((k) => k.status === "ACTIVE");
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#7efeff]">
                        <FileSignature className="w-4 h-4" />
                        <span>Phase 6 // ML-DSA Digital Signatures (FIPS 204)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <select
                            value={dsaAlg}
                            onChange={(e) => setDsaAlg(e.target.value)}
                            aria-label="ML-DSA Parameter Set"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            <option value="ML-DSA-44">ML-DSA-44</option>
                            <option value="ML-DSA-65">ML-DSA-65</option>
                            <option value="ML-DSA-87">ML-DSA-87</option>
                        </select>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                                runAction(async () => {
                                    await OsintService.generateMlDsaKey(dsaAlg, hasActiveDsa);
                                    await onRefreshBundle();
                                    setStatusMsg(`${hasActiveDsa ? "Rotated" : "Generated"} ${dsaAlg} signing key.`);
                                })
                            }
                            className="rounded border border-cyan-500/40 bg-cyan-950/30 px-2.5 py-1 font-bold text-[#7efeff] cursor-pointer disabled:opacity-50"
                        >
                            {hasActiveDsa ? "Rotate Signing Key" : "Generate Signing Key"}
                        </button>
                        <select
                            value={artifactType}
                            onChange={(e) => setArtifactType(e.target.value)}
                            aria-label="Artifact Type to Sign"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            <option value="quantum_security_report">Quantum Security Report</option>
                            <option value="evidence_manifest">Evidence Manifest</option>
                            <option value="investigation_report">Investigation Report</option>
                            <option value="json_export">JSON Export</option>
                            <option value="pdf_report">PDF Report Hash</option>
                        </select>
                        <button
                            type="button"
                            disabled={busy || !hasActiveDsa}
                            onClick={() =>
                                runAction(async () => {
                                    const res = await OsintService.signQuantumArtifact(investigationId, artifactType);
                                    await onRefreshBundle();
                                    setStatusMsg(`Signed ${artifactType} (${res.signatureId}) using ${res.algorithm}.`);
                                })
                            }
                            className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 font-bold text-[#00ff99] cursor-pointer disabled:opacity-50"
                        >
                            Sign Artifact
                        </button>
                    </div>
                </div>

                <div className="rounded border border-white/10 bg-black/30 p-2 text-slate-400">
                    Private signing keys are encrypted at rest with AES-256-GCM + HKDF and never returned by APIs. A valid ML-DSA signature proves integrity and authenticity relative to the signing key—not the factual truth of OSINT evidence.
                </div>

                {statusMsg && <div className="text-emerald-300">{statusMsg}</div>}
                {errMsg && <div className="text-rose-300">{errMsg}</div>}

                {mldsaKeys.length > 0 && (
                    <div className="space-y-1">
                        <div className="font-bold text-white">Active Signing Key</div>
                        {mldsaKeys.map((k) => (
                            <div key={k.keyId} className="rounded border border-white/10 bg-black/30 p-2 flex flex-wrap justify-between gap-2">
                                <span><b>{k.algorithm}</b> ({k.keyId})</span>
                                <span className="font-mono text-slate-400">FP: {k.publicKeyFingerprint}</span>
                            </div>
                        ))}
                    </div>
                )}

                <div className="space-y-1.5">
                    <div className="font-bold text-white">Signed Artifacts ({signatures.length})</div>
                    {signatures.length === 0 ? (
                        <div className="text-slate-400">No ML-DSA signatures created for this investigation yet.</div>
                    ) : (
                        signatures.map((s) => (
                            <div key={s.signatureId} className="rounded border border-white/10 bg-black/30 p-2 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-white">{s.artifactType} • {s.algorithm}</span>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                            runAction(async () => {
                                                const v = await OsintService.verifyQuantumSignature(investigationId, s.signatureId);
                                                await onRefreshBundle();
                                                setStatusMsg(`Signature ${v.signatureId}: ${v.valid ? "VALID" : "INVALID"}`);
                                            })
                                        }
                                        className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2 py-0.5 text-[9px] font-bold text-[#00ff99] cursor-pointer"
                                    >
                                        Verify Signature
                                    </button>
                                </div>
                                <div className="font-mono text-slate-400 break-all">SHA-256: {s.objectHashSha256}</div>
                                <div className="text-slate-300 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-[#00ff99]" />
                                    <span>Status: {s.lastVerificationValid ? "Verified Valid" : "Verification Failed"}</span>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        );
    }

    if (subTab === "protection") {
        const hasActiveKem = mlkemKeys.some((k) => k.status === "ACTIVE");
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#00ff99]">
                        <Shield className="w-4 h-4" />
                        <span>Phase 7 // ML-KEM + AES-256-GCM Evidence Protection (FIPS 203)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <select
                            value={kemAlg}
                            onChange={(e) => setKemAlg(e.target.value)}
                            aria-label="ML-KEM Parameter Set"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            <option value="ML-KEM-512">ML-KEM-512</option>
                            <option value="ML-KEM-768">ML-KEM-768</option>
                            <option value="ML-KEM-1024">ML-KEM-1024</option>
                        </select>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                                runAction(async () => {
                                    await OsintService.generateMlKemKey(kemAlg, hasActiveKem);
                                    await onRefreshBundle();
                                    setStatusMsg(`${hasActiveKem ? "Rotated" : "Generated"} ${kemAlg} keypair.`);
                                })
                            }
                            className="rounded border border-cyan-500/40 bg-cyan-950/30 px-2.5 py-1 font-bold text-[#7efeff] cursor-pointer disabled:opacity-50"
                        >
                            {hasActiveKem ? "Rotate ML-KEM Key" : "Generate ML-KEM Key"}
                        </button>
                    </div>
                </div>

                {statusMsg && <div className="text-emerald-300">{statusMsg}</div>}
                {errMsg && <div className="text-rose-300">{errMsg}</div>}

                <div className="rounded border border-white/10 bg-black/30 p-2 space-y-1.5">
                    <div className="font-bold text-white">Encrypt Sensitive Evidence</div>
                    <input
                        type="text"
                        value={evLabel}
                        onChange={(e) => setEvLabel(e.target.value)}
                        placeholder="Evidence label"
                        className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    />
                    <textarea
                        rows={2}
                        value={evText}
                        onChange={(e) => setEvText(e.target.value)}
                        className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 font-mono text-slate-200"
                    />
                    <button
                        type="button"
                        disabled={busy || !hasActiveKem}
                        onClick={() =>
                            runAction(async () => {
                                let parsed: unknown = evText;
                                try {
                                    parsed = JSON.parse(evText);
                                } catch {}
                                const rec = await OsintService.encryptQuantumEvidence(investigationId, evLabel, parsed);
                                await onRefreshBundle();
                                setStatusMsg(`Encrypted evidence ${rec.protectionId} (${rec.kemAlgorithm} + ${rec.aeadAlgorithm}).`);
                            })
                        }
                        className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 font-bold text-[#00ff99] cursor-pointer disabled:opacity-50"
                    >
                        Encrypt Evidence
                    </button>
                </div>

                <div className="space-y-1.5">
                    <div className="font-bold text-white">Protected Evidence Records ({protectedRecords.length})</div>
                    {protectedRecords.length === 0 ? (
                        <div className="text-slate-400">No ML-KEM protected evidence stored yet. Legacy unencrypted evidence remains accessible.</div>
                    ) : (
                        protectedRecords.map((r) => (
                            <div key={r.protectionId} className="rounded border border-white/10 bg-black/30 p-2 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-white flex items-center gap-1">
                                        <Lock className="w-3 h-3 text-[#00ff99]" />
                                        {r.evidenceLabel}
                                    </span>
                                    <div className="flex flex-wrap gap-1.5">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                                runAction(async () => {
                                                    const dec = await OsintService.decryptQuantumEvidence(investigationId, r.protectionId);
                                                    setDecryptedView({
                                                        label: dec.evidenceLabel,
                                                        payload: JSON.stringify(dec.plaintextPayload, null, 2),
                                                    });
                                                    setStatusMsg(`Decrypted & verified AEAD integrity for ${dec.protectionId}.`);
                                                })
                                            }
                                            className="rounded border border-cyan-500/40 bg-cyan-950/30 px-2 py-0.5 text-[9px] font-bold text-[#7efeff] cursor-pointer"
                                        >
                                            Decrypt & Verify
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy || !hasActiveKem}
                                            onClick={() =>
                                                runAction(async () => {
                                                    const rot = await OsintService.rotateProtectedEvidenceKey(investigationId, r.protectionId);
                                                    await onRefreshBundle();
                                                    setStatusMsg(`Rotated key for ${rot.evidenceLabel} -> ${rot.protectionId} (${rot.kemAlgorithm}).`);
                                                })
                                            }
                                            className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-0.5 text-[9px] font-bold text-amber-200 cursor-pointer disabled:opacity-50"
                                        >
                                            Rotate Key
                                        </button>
                                    </div>
                                </div>
                                <div className="text-slate-400">{r.kemAlgorithm} + {r.aeadAlgorithm} • Key: {r.keyId}</div>
                            </div>
                        ))
                    )}
                </div>

                {decryptedView && (
                    <div className="rounded border border-emerald-500/40 bg-emerald-950/20 p-2 space-y-1">
                        <div className="font-bold text-[#00ff99]">Decrypted Evidence: {decryptedView.label}</div>
                        <pre className="text-[9px] font-mono text-slate-200 whitespace-pre-wrap break-all">{decryptedView.payload}</pre>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#7efeff]">
                    <FileDown className="w-4 h-4" />
                    <span>Phase 8 // Quantum Security Reports & AI Mentor</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                            runAction(async () => {
                                const blob = await OsintService.downloadQuantumReport(investigationId, "json");
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement("a");
                                a.href = url;
                                a.download = `forenx_quantum_report_${investigationId}.json`;
                                a.click();
                                URL.revokeObjectURL(url);
                                setStatusMsg("Exported Quantum Security JSON report.");
                            })
                        }
                        className="rounded border border-cyan-500/40 bg-cyan-950/30 px-2.5 py-1 font-bold text-[#7efeff] cursor-pointer"
                    >
                        Export JSON
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                            runAction(async () => {
                                const blob = await OsintService.downloadQuantumReport(investigationId, "pdf");
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement("a");
                                a.href = url;
                                a.download = `forenx_quantum_report_${investigationId}.pdf`;
                                a.click();
                                URL.revokeObjectURL(url);
                                setStatusMsg("Exported Quantum Security PDF report.");
                            })
                        }
                        className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 font-bold text-[#00ff99] cursor-pointer"
                    >
                        Export PDF
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                            runAction(async () => {
                                const res = await OsintService.explainQuantumSecurity(investigationId, "overview");
                                setAiExplanation(res);
                            })
                        }
                        className="rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 font-bold text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                        <Sparkles className="w-3 h-3" />
                        <span>Explain with AI Mentor</span>
                    </button>
                </div>
            </div>

            {statusMsg && <div className="text-emerald-300">{statusMsg}</div>}
            {errMsg && <div className="text-rose-300">{errMsg}</div>}

            {aiExplanation && (
                <div className="rounded border border-cyan-500/30 bg-cyan-950/15 p-2.5 space-y-1">
                    <div className="font-bold text-[#7efeff]">
                        AI Mentor Explanation ({aiExplanation.classification} • {aiExplanation.mode})
                    </div>
                    <div className="text-slate-200">{aiExplanation.explanation}</div>
                </div>
            )}
        </div>
    );
};
