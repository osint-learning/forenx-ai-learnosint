import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Atom,
    ShieldCheck,
    AlertTriangle,
    ChevronDown,
    ChevronUp,
    BookOpen,
    Lock,
    Search,
    Info,
    RefreshCw,
    KeyRound,
    FileBadge2,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
    CryptoAlgorithmRegistryResponse,
    CryptoCategorizedDetections,
    CryptoInventoryResponse,
    CryptoInventoryStatus,
    CryptoObservation,
    CryptoTrustClassification,
    UnifiedQuantumSecurityBundle,
} from "../../types/quantumSecurity";
import { QuantumAssessmentTabs } from "./quantum/QuantumAssessmentTabs";
import { QuantumCryptoOperationsTabs } from "./quantum/QuantumCryptoOperationsTabs";

interface Props {
    investigationId: string;
}

const STATUS_BADGE: Record<CryptoInventoryStatus, string> = {
    SUCCESS: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    PARTIAL: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    FAILED: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    NOT_AVAILABLE: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

const TRUST_BADGE: Record<CryptoTrustClassification, string> = {
    OBSERVED_FACT: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    DETERMINISTIC_INFERENCE: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    AI_HYPOTHESIS: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    UNKNOWN: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

const CLASSICAL_GROUPS = ["RSA", "ECC", "ECDSA", "ECDH", "EdDSA", "AES", "ChaCha20", "SHA-256", "SHA-384", "SHA-512", "SHA-3"];
const PQC_GROUPS = [
    { name: "ML-KEM", std: "FIPS 203" },
    { name: "ML-DSA", std: "FIPS 204" },
    { name: "SLH-DSA", std: "FIPS 205" },
];

export const QuantumSecurityPanel: React.FC<Props> = ({ investigationId }) => {
    const [inventory, setInventory] = useState<CryptoInventoryResponse | null>(null);
    const [bundle, setBundle] = useState<UnifiedQuantumSecurityBundle | null>(null);
    const [activeSubTab, setActiveSubTab] = useState<
        "inventory" | "vulnerabilities" | "readiness" | "risk" | "signatures" | "protection" | "reports"
    >("inventory");
    const [categorized, setCategorized] = useState<CryptoCategorizedDetections | null>(null);
    const [registry, setRegistry] = useState<CryptoAlgorithmRegistryResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [detecting, setDetecting] = useState<boolean>(false);
    const [detectNotice, setDetectNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Filters & search
    const [classFilter, setClassFilter] = useState<"All" | "Classical" | "Post-Quantum" | "Unknown">("All");
    const [familyFilter, setFamilyFilter] = useState<string>("All");
    const [sourceFilter, setSourceFilter] = useState<string>("All");
    const [roleFilter, setRoleFilter] = useState<string>("All");
    const [trustFilter, setTrustFilter] = useState<string>("All");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Expandable sections & selection
    const [selectedObs, setSelectedObs] = useState<CryptoObservation | null>(null);
    const [showChainCerts, setShowChainCerts] = useState<boolean>(false);
    const [showTechEvidence, setShowTechEvidence] = useState<boolean>(false);
    const [showTlsDetails, setShowTlsDetails] = useState<boolean>(false);
    const [showRegistry, setShowRegistry] = useState<boolean>(false);
    const [registryClassFilter, setRegistryClassFilter] = useState<"All" | "Classical" | "Post-Quantum">("All");

    const reqSeqRef = useRef<number>(0);

    const applyInventoryPayload = useCallback((invData: CryptoInventoryResponse, maybeCat?: CryptoCategorizedDetections | null) => {
        setInventory(invData);
        if (maybeCat) {
            setCategorized(maybeCat);
        } else {
            const obs = invData.observations || [];
            setCategorized({
                tlsProtocol: invData.tlsVersion,
                keyExchange: obs.filter((o) => o.role === "TLS Key Exchange"),
                authentication: obs.filter((o) => o.role === "TLS Authentication"),
                symmetricEncryption: obs.filter((o) => o.role === "TLS Symmetric"),
                hashAndMac: obs.filter((o) => o.role === "TLS Hash" || o.role === "Certificate Signature Hash"),
                certificatePublicKey: obs.filter((o) => o.role === "Certificate Public Key"),
                certificateSignature: obs.filter((o) => o.role === "Certificate Signature"),
                chainCertificates: obs.filter((o) => String(o.role || "").startsWith("Chain ")),
                unknownAlgorithms: obs.filter((o) => !o.isKnownAlgorithm),
            });
        }
        setSelectedObs((prev) =>
            prev && invData.observations.some((o) => o.observationId === prev.observationId)
                ? prev
                : (invData.observations[0] || null)
        );
    }, []);

    const refreshUnifiedBundle = useCallback(async () => {
        try {
            const unifiedData = await OsintService.getUnifiedQuantumBundle(investigationId);
            setBundle(unifiedData);
            applyInventoryPayload(unifiedData.inventory, unifiedData.categorizedDetections);
        } catch {
            // Non-blocking if unified endpoint is unavailable
        }
    }, [investigationId, applyInventoryPayload]);

    const loadData = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const [invData, regData, unifiedData] = await Promise.all([
                OsintService.getCryptoInventory(investigationId),
                OsintService.getCryptoAlgorithms(investigationId),
                OsintService.getUnifiedQuantumBundle(investigationId).catch(() => null),
            ]);
            if (seq !== reqSeqRef.current) return;
            if (unifiedData) {
                setBundle(unifiedData);
                applyInventoryPayload(unifiedData.inventory, unifiedData.categorizedDetections);
            } else {
                applyInventoryPayload(invData);
            }
            setRegistry(regData);
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to load cryptographic inventory.");
        } finally {
            if (seq === reqSeqRef.current) setLoading(false);
        }
    }, [investigationId, applyInventoryPayload]);

    const handleRunDetection = useCallback(async () => {
        if (detecting) return;
        const seq = ++reqSeqRef.current;
        setDetecting(true);
        setError(null);
        setDetectNotice(null);
        try {
            const detData = await OsintService.detectCryptoAlgorithms(investigationId);
            if (seq !== reqSeqRef.current) return;
            applyInventoryPayload(detData, detData.categorizedDetections);
            setDetectNotice(
                `Detection complete: ${detData.observations.length} observation(s) categorized from persisted TLS/X.509 evidence.`
            );
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to run cryptographic algorithm detection.");
        } finally {
            if (seq === reqSeqRef.current) setDetecting(false);
        }
    }, [investigationId, detecting, applyInventoryPayload]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const availableFamilies = useMemo(() => {
        const set = new Set<string>();
        for (const o of inventory?.observations || []) {
            if (o.algorithmFamily) set.add(o.algorithmFamily);
        }
        return ["All", ...Array.from(set).sort()];
    }, [inventory]);

    const availableSources = useMemo(() => {
        const set = new Set<string>();
        for (const o of inventory?.observations || []) {
            if (o.source) set.add(o.source);
        }
        return ["All", ...Array.from(set).sort()];
    }, [inventory]);

    const availableRoles = useMemo(() => {
        const set = new Set<string>();
        for (const o of inventory?.observations || []) {
            if (o.role) set.add(o.role);
        }
        return ["All", ...Array.from(set).sort()];
    }, [inventory]);

    const filteredObservations = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (inventory?.observations || []).filter((o) => {
            if (classFilter === "Classical" && o.classification !== "Classical") return false;
            if (classFilter === "Post-Quantum" && o.classification !== "Post-Quantum") return false;
            if (classFilter === "Unknown" && o.isKnownAlgorithm) return false;
            if (familyFilter !== "All" && o.algorithmFamily !== familyFilter) return false;
            if (sourceFilter !== "All" && o.source !== sourceFilter) return false;
            if (roleFilter !== "All" && o.role !== roleFilter) return false;
            if (trustFilter !== "All" && o.trustClassification !== trustFilter) return false;
            if (q) {
                const hay = `${o.algorithmName} ${o.algorithmId} ${o.originalObservedValue || ""} ${o.role} ${o.source}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [inventory, classFilter, familyFilter, sourceFilter, roleFilter, trustFilter, searchQuery]);

    const observedNames = useMemo(
        () => new Set((inventory?.observations || []).map((o) => o.algorithmName.toUpperCase())),
        [inventory]
    );

    const filteredRegistry = useMemo(() => {
        return (registry?.algorithms || []).filter((a) => {
            if (registryClassFilter !== "All" && a.classification !== registryClassFilter) return false;
            return true;
        });
    }, [registry, registryClassFilter]);

    if (loading && !inventory) {
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-6 text-center text-xs text-slate-400">
                Loading cryptographic inventory and algorithm registry...
            </div>
        );
    }

    return (
        <div className="space-y-4 text-slate-200">
            {/* Header & Status Banner */}
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <Atom className="w-4 h-4 text-[#7efeff]" />
                            <span className="text-xs font-bold text-[#7efeff]">QUANTUM SECURITY // CRYPTOGRAPHIC INVENTORY</span>
                            {inventory && (
                                <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${STATUS_BADGE[inventory.inventoryStatus]}`}>
                                    {inventory.inventoryStatus === "PARTIAL"
                                        ? "PARTIAL (TLS ONLY)"
                                        : inventory.inventoryStatus}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-400">
                            Remote cryptographic inventory is limited to publicly observable information. It does not represent a complete inventory of the target&apos;s internal cryptographic implementation.
                        </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                        <button
                            type="button"
                            onClick={handleRunDetection}
                            disabled={detecting || loading}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#7efeff]/40 bg-cyan-950/30 px-2.5 py-1.5 text-[10px] font-bold text-[#7efeff] hover:bg-cyan-900/40 disabled:opacity-50 cursor-pointer"
                        >
                            <RefreshCw className={`w-3 h-3 ${detecting ? "animate-spin" : ""}`} />
                            <span>{detecting ? "Detecting..." : "Run Algorithm Detection"}</span>
                        </button>
                        {inventory?.generatedAt && (
                            <span className="text-[9px] text-slate-400">
                                Last Detection: {new Date(inventory.generatedAt).toLocaleString()}
                            </span>
                        )}
                    </div>
                </div>

                {detectNotice && (
                    <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-[11px] text-emerald-300 flex items-center gap-2">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{detectNotice}</span>
                    </div>
                )}

                {error && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-[11px] text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                {inventory && inventory.inventoryStatus === "NOT_AVAILABLE" && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
                        <Info className="w-3.5 h-3.5 shrink-0" />
                        <span>No SSL/TLS observations available yet for this investigation. Missing observations do not confirm the absence of cryptography.</span>
                    </div>
                )}

                {/* Overview KPIs */}
                {inventory && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Total Observations</div>
                            <div className="text-sm font-bold text-white">{inventory.observations.length}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Classical Observed</div>
                            <div className="text-sm font-bold text-amber-300">{inventory.algorithmClassifications.classicalCount}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Post-Quantum</div>
                            <div className="text-sm font-bold text-[#00ff99]">{inventory.algorithmClassifications.postQuantumCount}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Unknown / Unmapped</div>
                            <div className="text-sm font-bold text-slate-300">{inventory.algorithmClassifications.unknownCount}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">TLS Protocol</div>
                            <div className="text-sm font-bold text-[#7efeff] truncate">{inventory.tlsVersion || "Unavailable"}</div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-slate-400 truncate">Cert Observations</div>
                            <div className="text-sm font-bold text-white">
                                {inventory.certificateMetadata ? `${inventory.certificateMetadata.chainLength} hop(s)` : "Unavailable"}
                            </div>
                        </div>
                    </div>
                )}

                {/* Quantum Security Sub-Navigation (Phases 1-8) */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/10">
                    {(
                        [
                            { id: "inventory", label: "Inventory & Detection" },
                            { id: "vulnerabilities", label: "Vulnerabilities" },
                            { id: "readiness", label: "PQC Readiness" },
                            { id: "risk", label: "Quantum Risk & HNDL" },
                            { id: "signatures", label: "ML-DSA Signatures" },
                            { id: "protection", label: "Evidence Protection" },
                            { id: "reports", label: "Reports & AI" },
                        ] as const
                    ).map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setActiveSubTab(t.id)}
                            className={`px-2.5 py-1 rounded text-[10px] font-bold border transition-all cursor-pointer ${
                                activeSubTab === t.id
                                    ? "border-[#7efeff]/60 bg-cyan-950/40 text-[#7efeff]"
                                    : "border-white/10 bg-black/30 text-slate-400 hover:text-white"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>
            </div>

            {activeSubTab !== "inventory" && (activeSubTab === "vulnerabilities" || activeSubTab === "readiness" || activeSubTab === "risk") && (
                <QuantumAssessmentTabs
                    subTab={activeSubTab}
                    vulnerabilities={bundle?.vulnerabilities || null}
                    readiness={bundle?.readiness || null}
                    risk={bundle?.risk || null}
                />
            )}

            {activeSubTab !== "inventory" && (activeSubTab === "signatures" || activeSubTab === "protection" || activeSubTab === "reports") && (
                <QuantumCryptoOperationsTabs
                    investigationId={investigationId}
                    subTab={activeSubTab}
                    mldsaKeys={bundle?.signatures?.activeKeys || []}
                    signatures={bundle?.signatures?.records || []}
                    mlkemKeys={bundle?.evidenceProtection?.activeKeys || []}
                    protectedRecords={bundle?.evidenceProtection?.protectedRecords || []}
                    onRefreshBundle={refreshUnifiedBundle}
                />
            )}

            {activeSubTab === "inventory" && (
                <>
            {/* TLS & Certificate Categorized Detection Cards */}
            {inventory && categorized && inventory.inventoryStatus !== "NOT_AVAILABLE" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {/* B. TLS Algorithm Detection */}
                    <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#7efeff] flex items-center gap-1.5">
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>TLS Algorithm Detection</span>
                            </span>
                            <span className="text-[9px] text-slate-400">Negotiated handshake only</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">TLS Version</div>
                                <div className="font-bold text-white truncate">{categorized.tlsProtocol || "Unavailable"}</div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Negotiated Cipher Suite</div>
                                <div className="font-mono text-white truncate" title={inventory.cipherSuite || undefined}>
                                    {inventory.cipherSuite || "Unavailable"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Key Exchange / Group</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.keyExchange.length > 0
                                        ? categorized.keyExchange.map((k) => `${k.algorithmName}${k.namedCurve ? ` (${k.namedCurve})` : ""}`).join(", ")
                                        : "UNKNOWN (Not exposed)"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">TLS Authentication</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.authentication.length > 0
                                        ? categorized.authentication.map((a) => a.algorithmName).join(", ")
                                        : "UNKNOWN (Implicit in cert)"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Symmetric Encryption</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.symmetricEncryption.length > 0
                                        ? categorized.symmetricEncryption.map((s) => `${s.algorithmName}${s.keySize ? `-${s.keySize}` : ""}`).join(", ")
                                        : "Unavailable"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Hash / MAC</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.hashAndMac.length > 0
                                        ? categorized.hashAndMac.map((h) => h.algorithmName).join(", ")
                                        : "Unavailable"}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* C. Certificate Algorithm Detection */}
                    <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#00ff99] flex items-center gap-1.5">
                                <FileBadge2 className="w-3.5 h-3.5" />
                                <span>Certificate Algorithm Detection</span>
                            </span>
                            <span className="text-[9px] text-slate-400">X.509 identity (distinct from TLS KEX)</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Public-Key Algorithm</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.certificatePublicKey.length > 0
                                        ? categorized.certificatePublicKey.map((c) => c.algorithmName).join(", ")
                                        : "Unavailable"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Signature Algorithm</div>
                                <div className="font-bold text-white truncate">
                                    {categorized.certificateSignature.length > 0
                                        ? categorized.certificateSignature.map((c) => c.originalObservedValue || c.algorithmName).join(", ")
                                        : "Unavailable"}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Key Size / Elliptic Curve</div>
                                <div className="font-bold text-white truncate">
                                    {(() => {
                                        const pk = categorized.certificatePublicKey[0];
                                        if (!pk) return "Unavailable";
                                        if (pk.keySize && pk.namedCurve) return `${pk.keySize} bits (${pk.namedCurve})`;
                                        if (pk.keySize) return `${pk.keySize} bits`;
                                        if (pk.namedCurve) return pk.namedCurve;
                                        return "UNKNOWN";
                                    })()}
                                </div>
                            </div>
                            <div className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                                <div className="text-slate-400">Chain Certificates</div>
                                <div className="font-bold text-white truncate">
                                    {inventory.certificateMetadata ? `${inventory.certificateMetadata.chainLength} hop(s)` : "Unavailable"}
                                    {categorized.chainCertificates.length > 0 ? ` • ${categorized.chainCertificates.length} obs` : ""}
                                </div>
                            </div>
                        </div>
                        {inventory.certificateMetadata?.fingerprint256 && (
                            <div className="rounded border border-white/10 bg-black/30 px-2 py-1 text-[9px] text-slate-300 break-all">
                                <b className="text-slate-400">SHA-256 Fingerprint:</b>{" "}
                                <span className="font-mono">{inventory.certificateMetadata.fingerprint256}</span>
                            </div>
                        )}
                        {categorized.chainCertificates.length > 0 && (
                            <div>
                                <button
                                    type="button"
                                    onClick={() => setShowChainCerts((v) => !v)}
                                    className="text-[10px] text-[#7efeff] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                    <span>{showChainCerts ? "Hide" : "Show"} Certificate Chain Algorithms ({categorized.chainCertificates.length})</span>
                                    {showChainCerts ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                                {showChainCerts && (
                                    <div className="mt-1.5 space-y-1">
                                        {categorized.chainCertificates.map((c) => (
                                            <div key={c.observationId} className="rounded border border-white/10 bg-black/40 p-1.5 text-[9px] flex flex-wrap justify-between gap-1">
                                                <span><b>{c.role}:</b> {c.algorithmName} {c.keySize ? `(${c.keySize} bits)` : ""}</span>
                                                <span className="font-mono text-slate-400 truncate max-w-[200px]">{c.evidenceRef}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Unknown / Unsupported Algorithms Callout */}
            {categorized && categorized.unknownAlgorithms.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3 space-y-1.5 text-[10px]">
                    <div className="font-bold text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Unknown or Unmapped Algorithms Observed ({categorized.unknownAlgorithms.length})</span>
                    </div>
                    <p className="text-slate-300">
                        These observed values did not match a verified registry entry and are preserved verbatim without speculation:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        {categorized.unknownAlgorithms.map((u) => (
                            <span key={u.observationId} className="px-2 py-0.5 rounded border border-amber-500/40 bg-black/40 font-mono text-amber-200">
                                {u.originalObservedValue || u.algorithmName} ({u.role})
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Classical vs Post-Quantum Observation Comparison */}
            {inventory && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2">
                    <div className="text-[11px] font-bold text-white flex items-center justify-between gap-2">
                        <span>Classical vs. Post-Quantum Observed Coverage</span>
                        <span className="text-[9px] text-slate-400 font-normal">Based strictly on target observations</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                        <div className="rounded-lg border border-amber-500/25 bg-amber-950/15 p-2 space-y-1">
                            <div className="font-bold text-amber-300">Classical Algorithms</div>
                            <div className="flex flex-wrap gap-1">
                                {CLASSICAL_GROUPS.map((name) => {
                                    const detected = observedNames.has(name.toUpperCase()) ||
                                        (name === "AES" && Array.from(observedNames).some((n) => n.includes("AES"))) ||
                                        (name === "ChaCha20" && Array.from(observedNames).some((n) => n.includes("CHACHA20")));
                                    return (
                                        <span
                                            key={name}
                                            className={`px-1.5 py-0.5 rounded border text-[9px] ${
                                                detected
                                                    ? "border-amber-400/50 bg-amber-500/20 text-amber-200 font-bold"
                                                    : "border-white/10 bg-black/30 text-slate-500"
                                            }`}
                                        >
                                            {name}
                                        </span>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-2 space-y-1">
                            <div className="font-bold text-[#00ff99]">Post-Quantum Standards (NIST)</div>
                            <div className="flex flex-wrap gap-1">
                                {PQC_GROUPS.map((p) => {
                                    const detected = observedNames.has(p.name.toUpperCase());
                                    return (
                                        <span
                                            key={p.name}
                                            className={`px-1.5 py-0.5 rounded border text-[9px] ${
                                                detected
                                                    ? "border-[#00ff99]/60 bg-emerald-500/25 text-[#00ff99] font-bold"
                                                    : "border-white/10 bg-black/30 text-slate-500"
                                            }`}
                                        >
                                            {p.name} ({p.std})
                                        </span>
                                    );
                                })}
                            </div>
                            <div className="text-[9px] text-slate-400">
                                {inventory.algorithmClassifications.postQuantumCount === 0
                                    ? "No post-quantum algorithms observed in remote TLS metadata."
                                    : `${inventory.algorithmClassifications.postQuantumCount} PQC observation(s) detected.`}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Algorithm Inventory Filters & Search */}
            {inventory && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2.5">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#00ff99]" />
                        <span>Observed & Inferred Cryptographic Inventory ({filteredObservations.length})</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                        <div className="relative">
                            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search algorithm, role, or ID..."
                                aria-label="Search cryptographic observations"
                                className="w-full rounded border border-white/10 bg-black/50 pl-6 pr-2 py-1 text-slate-200 placeholder-slate-500"
                            />
                        </div>
                        <select
                            value={classFilter}
                            onChange={(e) => setClassFilter(e.target.value as "All" | "Classical" | "Post-Quantum" | "Unknown")}
                            aria-label="Filter by Classification"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            <option value="All">Class: All</option>
                            <option value="Classical">Classical</option>
                            <option value="Post-Quantum">Post-Quantum</option>
                            <option value="Unknown">Unknown</option>
                        </select>
                        <select
                            value={familyFilter}
                            onChange={(e) => setFamilyFilter(e.target.value)}
                            aria-label="Filter by Family"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            {availableFamilies.map((f) => (
                                <option key={f} value={f}>{f === "All" ? "Family: All" : f}</option>
                            ))}
                        </select>
                        <select
                            value={sourceFilter}
                            onChange={(e) => setSourceFilter(e.target.value)}
                            aria-label="Filter by Detection Source"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            {availableSources.map((s) => (
                                <option key={s} value={s}>{s === "All" ? "Source: All" : s}</option>
                            ))}
                        </select>
                        <select
                            value={roleFilter}
                            onChange={(e) => setRoleFilter(e.target.value)}
                            aria-label="Filter by Role"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            {availableRoles.map((r) => (
                                <option key={r} value={r}>{r === "All" ? "Category/Role: All" : r}</option>
                            ))}
                        </select>
                        <select
                            value={trustFilter}
                            onChange={(e) => setTrustFilter(e.target.value)}
                            aria-label="Filter by Trust Classification"
                            className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                        >
                            <option value="All">Trust: All</option>
                            <option value="OBSERVED_FACT">OBSERVED_FACT</option>
                            <option value="DETERMINISTIC_INFERENCE">DETERMINISTIC_INFERENCE</option>
                            <option value="UNKNOWN">UNKNOWN</option>
                        </select>
                    </div>

                    {filteredObservations.length === 0 ? (
                        <div className="text-[11px] text-slate-400 py-2">
                            No cryptographic observations match the current filter.
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {filteredObservations.map((obs) => {
                                const isSel = selectedObs?.observationId === obs.observationId;
                                return (
                                    <button
                                        key={obs.observationId}
                                        type="button"
                                        onClick={() => setSelectedObs(obs)}
                                        className={`w-full text-left rounded-lg border p-2 transition-all cursor-pointer space-y-1 ${
                                            isSel
                                                ? "border-[#7efeff]/60 bg-cyan-950/20"
                                                : "border-white/10 bg-black/30 hover:border-white/25"
                                        }`}
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-bold text-white">{obs.algorithmName}</span>
                                                <span className="text-[10px] text-slate-400">{obs.role}</span>
                                            </div>
                                            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${TRUST_BADGE[obs.trustClassification]}`}>
                                                {obs.trustClassification}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-2 text-[10px] text-slate-300">
                                            <span>Family: <b>{obs.algorithmFamily}</b></span>
                                            <span>Class: <b>{obs.classification}</b></span>
                                            {obs.keySize && <span>Key Size: <b>{obs.keySize} bits</b></span>}
                                            {obs.namedCurve && <span>Curve: <b>{obs.namedCurve}</b></span>}
                                            <span>
                                                Confidence:{" "}
                                                <b className="text-[#7efeff]">
                                                    {obs.confidence.score !== null ? `${obs.confidence.score}% (${obs.confidence.label})` : obs.confidence.label}
                                                </b>
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Evidence & Provenance Inspector for Selected Observation */}
                    {selectedObs && (
                        <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/15 p-2.5 text-[10px] space-y-1">
                            <div className="font-bold text-[#7efeff]">
                                Observation Provenance & Evidence ({selectedObs.algorithmName})
                            </div>
                            <div className="text-slate-300">
                                Normalized ID: <span className="font-mono">{selectedObs.algorithmId}</span> • Original Observed Value: <span className="font-mono text-white">{selectedObs.originalObservedValue || "Unavailable"}</span>
                            </div>
                            <div className="text-slate-300">
                                Source: {selectedObs.source} • Observed At: {selectedObs.observedAt ? new Date(selectedObs.observedAt).toLocaleString() : "Unavailable"}
                            </div>
                            <div className="text-slate-400 break-all">
                                Evidence Ref: {selectedObs.evidenceRef || "Unavailable"} • {selectedObs.confidence.reason}
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowTechEvidence((v) => !v)}
                                className="text-[10px] text-[#7efeff] hover:underline inline-flex items-center gap-1 cursor-pointer pt-0.5"
                            >
                                <span>{showTechEvidence ? "Hide" : "Expand"} Technical Context & Provenance</span>
                                {showTechEvidence ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                            {showTechEvidence && (
                                <div className="rounded border border-white/10 bg-black/40 p-2 space-y-0.5 font-mono text-[9px] text-slate-300">
                                    <div>Role: {selectedObs.role} • Trust: {selectedObs.trustClassification}</div>
                                    <div>TLS Context: {selectedObs.tlsVersion || "Unavailable"} • Cipher: {selectedObs.cipherSuite || "Unavailable"}</div>
                                    <div>Provenance ID: {selectedObs.provenance?.provenanceId || "Unavailable"} • Tool: {selectedObs.provenance?.sourceTool || "Unavailable"}</div>
                                </div>
                            )}
                            <div className="text-[9px] text-slate-400 pt-1 border-t border-white/10">
                                <b>Trust Guide:</b> OBSERVED_FACT = direct TLS/X.509 field • DETERMINISTIC_INFERENCE = rule-derived from cipher suite • AI_HYPOTHESIS = unverified AI commentary • UNKNOWN = not observable remotely.
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Expandable TLS & Certificate Details + Unknown Parameters */}
            {inventory && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2">
                    <button
                        type="button"
                        onClick={() => setShowTlsDetails((v) => !v)}
                        className="w-full flex items-center justify-between text-left text-[11px] font-bold text-white cursor-pointer"
                    >
                        <span className="flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-[#7efeff]" />
                            <span>TLS, Certificate & Remote Blindness Details</span>
                        </span>
                        {showTlsDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                    {showTlsDetails && (
                        <div className="space-y-2 text-[10px] pt-1">
                            {inventory.certificateMetadata ? (
                                <div className="rounded-lg border border-white/10 bg-black/30 p-2 space-y-1">
                                    <div><b>TLS Version:</b> {inventory.tlsVersion || "Unavailable"} • <b>Cipher Suite:</b> <span className="font-mono">{inventory.cipherSuite || "Unavailable"}</span></div>
                                    <div><b>Subject:</b> {inventory.certificateMetadata.subject || "Unavailable"} • <b>Issuer:</b> {inventory.certificateMetadata.issuer || "Unavailable"}</div>
                                    <div><b>Valid:</b> {inventory.certificateMetadata.validFrom || "?"} → {inventory.certificateMetadata.validTo || "?"} • <b>Chain Hops:</b> {inventory.certificateMetadata.chainLength}</div>
                                    <div className="break-all"><b>SHA-256 Fingerprint:</b> <span className="font-mono">{inventory.certificateMetadata.fingerprint256 || "Unavailable"}</span></div>
                                </div>
                            ) : (
                                <div className="text-slate-400">No X.509 certificate metadata available.</div>
                            )}

                            <div className="space-y-1">
                                <div className="font-bold text-slate-300">Non-Observable / Unknown Scope ({inventory.unknownParameters.length})</div>
                                {inventory.unknownParameters.map((u, idx) => (
                                    <div key={idx} className="rounded border border-white/5 bg-black/30 p-1.5 text-slate-400">
                                        <span className="px-1 py-0.5 rounded bg-slate-500/20 text-slate-300 text-[8px] font-bold mr-1.5">{u.classification}</span>
                                        <b className="text-slate-200">{u.scope}:</b> {u.reason}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Expandable Algorithm Registry Explorer */}
            {registry && (
                <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-2">
                    <button
                        type="button"
                        onClick={() => setShowRegistry((v) => !v)}
                        className="w-full flex items-center justify-between text-left text-[11px] font-bold text-white cursor-pointer"
                    >
                        <span className="flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[#00ff99]" />
                            <span>Algorithm Registry Explorer ({registry.totalCount} Reference Algorithms)</span>
                        </span>
                        {showRegistry ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                    {showRegistry && (
                        <div className="space-y-2 pt-1 text-[10px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-slate-400">Reference catalogue only—listing here does not mean detected on target.</span>
                                <select
                                    value={registryClassFilter}
                                    onChange={(e) => setRegistryClassFilter(e.target.value as "All" | "Classical" | "Post-Quantum")}
                                    aria-label="Filter Registry Classification"
                                    className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                                >
                                    <option value="All">All Standards</option>
                                    <option value="Classical">Classical</option>
                                    <option value="Post-Quantum">Post-Quantum</option>
                                </select>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
                                {filteredRegistry.map((alg) => (
                                    <div key={alg.id} className="rounded-lg border border-white/10 bg-black/30 p-2 space-y-0.5">
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="font-bold text-white">{alg.name}</span>
                                            <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${alg.classification === "Post-Quantum" ? "bg-emerald-500/20 text-[#00ff99]" : "bg-amber-500/20 text-amber-300"}`}>
                                                {alg.classification}
                                            </span>
                                        </div>
                                        <div className="text-slate-400">{alg.family} • {alg.standard}</div>
                                        <div className="text-slate-300">{alg.purpose}</div>
                                        <div className="text-[9px] text-slate-400">{alg.quantumConsiderations}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
                </>
            )}
        </div>
    );
};
