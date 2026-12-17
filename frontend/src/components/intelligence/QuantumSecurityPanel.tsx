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
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
    CryptoAlgorithmRegistryResponse,
    CryptoInventoryResponse,
    CryptoInventoryStatus,
    CryptoObservation,
    CryptoTrustClassification,
} from "../../types/quantumSecurity";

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
    const [registry, setRegistry] = useState<CryptoAlgorithmRegistryResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    // Filters & search
    const [classFilter, setClassFilter] = useState<"All" | "Classical" | "Post-Quantum" | "Unknown">("All");
    const [familyFilter, setFamilyFilter] = useState<string>("All");
    const [trustFilter, setTrustFilter] = useState<string>("All");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Expandable sections & selection
    const [selectedObs, setSelectedObs] = useState<CryptoObservation | null>(null);
    const [showTlsDetails, setShowTlsDetails] = useState<boolean>(false);
    const [showRegistry, setShowRegistry] = useState<boolean>(false);
    const [registryClassFilter, setRegistryClassFilter] = useState<"All" | "Classical" | "Post-Quantum">("All");

    const reqSeqRef = useRef<number>(0);

    const loadData = useCallback(async () => {
        const seq = ++reqSeqRef.current;
        setLoading(true);
        setError(null);
        try {
            const [invData, regData] = await Promise.all([
                OsintService.getCryptoInventory(investigationId),
                OsintService.getCryptoAlgorithms(investigationId),
            ]);
            if (seq !== reqSeqRef.current) return;
            setInventory(invData);
            setRegistry(regData);
            setSelectedObs((prev) =>
                prev && invData.observations.some((o) => o.observationId === prev.observationId)
                    ? prev
                    : (invData.observations[0] || null)
            );
        } catch (err: any) {
            if (seq !== reqSeqRef.current) return;
            setError(err?.response?.data?.message || err?.message || "Failed to load cryptographic inventory.");
        } finally {
            if (seq === reqSeqRef.current) setLoading(false);
        }
    }, [investigationId]);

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

    const filteredObservations = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (inventory?.observations || []).filter((o) => {
            if (classFilter === "Classical" && o.classification !== "Classical") return false;
            if (classFilter === "Post-Quantum" && o.classification !== "Post-Quantum") return false;
            if (classFilter === "Unknown" && o.isKnownAlgorithm) return false;
            if (familyFilter !== "All" && o.algorithmFamily !== familyFilter) return false;
            if (trustFilter !== "All" && o.trustClassification !== trustFilter) return false;
            if (q) {
                const hay = `${o.algorithmName} ${o.algorithmId} ${o.originalObservedValue || ""} ${o.role}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [inventory, classFilter, familyFilter, trustFilter, searchQuery]);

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
                </div>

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
            </div>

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

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[10px]">
                        <div className="relative">
                            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search algorithm or ID..."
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
        </div>
    );
};
