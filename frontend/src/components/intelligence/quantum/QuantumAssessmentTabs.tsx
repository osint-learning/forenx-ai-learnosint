import React, { useMemo, useState } from "react";
import { ShieldAlert, Gauge, Activity } from "lucide-react";
import type {
    PqcReadinessReport,
    QuantumRiskReport,
    QuantumVulnerabilityReport,
    QuantumVulnerabilityStatus,
} from "../../../types/quantumSecurity";

interface AssessmentProps {
    subTab: "vulnerabilities" | "readiness" | "risk";
    vulnerabilities: QuantumVulnerabilityReport | null;
    readiness: PqcReadinessReport | null;
    risk: QuantumRiskReport | null;
}

const VULN_BADGE: Record<QuantumVulnerabilityStatus, string> = {
    QUANTUM_VULNERABLE: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    QUANTUM_RESISTANT_STANDARDIZED: "bg-emerald-500/20 text-[#00ff99] border-emerald-500/40",
    QUANTUM_IMPACT_REDUCED: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    LEGACY_WEAK: "bg-red-500/25 text-red-200 border-red-500/50",
    CONDITIONAL: "bg-yellow-500/20 text-yellow-200 border-yellow-500/40",
    UNKNOWN: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

export const QuantumAssessmentTabs: React.FC<AssessmentProps> = ({
    subTab,
    vulnerabilities,
    readiness,
    risk,
}) => {
    const [vulnFilter, setVulnFilter] = useState<string>("All");

    const filteredAssessments = useMemo(() => {
        if (!vulnerabilities) return [];
        return vulnerabilities.assessments.filter(
            (a) => vulnFilter === "All" || a.quantumStatus === vulnFilter
        );
    }, [vulnerabilities, vulnFilter]);

    if (subTab === "vulnerabilities") {
        if (!vulnerabilities) return null;
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Phase 3 // Quantum Vulnerability Assessment ({vulnerabilities.totalAssessed})</span>
                    </div>
                    <select
                        value={vulnFilter}
                        onChange={(e) => setVulnFilter(e.target.value)}
                        aria-label="Filter by Vulnerability Status"
                        className="rounded border border-white/10 bg-black/50 px-2 py-1 text-slate-200"
                    >
                        <option value="All">Status: All</option>
                        <option value="QUANTUM_VULNERABLE">QUANTUM_VULNERABLE</option>
                        <option value="QUANTUM_RESISTANT_STANDARDIZED">QUANTUM_RESISTANT_STANDARDIZED</option>
                        <option value="QUANTUM_IMPACT_REDUCED">QUANTUM_IMPACT_REDUCED</option>
                        <option value="LEGACY_WEAK">LEGACY_WEAK</option>
                        <option value="CONDITIONAL">CONDITIONAL</option>
                        <option value="UNKNOWN">UNKNOWN</option>
                    </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(vulnerabilities.countsByStatus).map(([k, count]) => (
                        <div key={k} className="rounded border border-white/10 bg-black/30 p-2 min-w-0">
                            <div className="text-[9px] text-slate-400 truncate">{k}</div>
                            <div className="text-sm font-bold text-white">{count}</div>
                        </div>
                    ))}
                </div>

                {filteredAssessments.length === 0 ? (
                    <div className="text-slate-400">No vulnerability assessments match the selected filter.</div>
                ) : (
                    <div className="space-y-2">
                        {filteredAssessments.map((a) => (
                            <div key={a.assessmentId} className="rounded-lg border border-white/10 bg-black/30 p-2.5 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-white text-xs">
                                        {a.algorithmName} <span className="text-[10px] font-normal text-slate-400">({a.role} • {a.algorithmCategory})</span>
                                    </span>
                                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${VULN_BADGE[a.quantumStatus]}`}>
                                        {a.quantumStatus}
                                    </span>
                                </div>
                                <div className="text-slate-300"><b>Threat Model:</b> {a.threatModel} • <b>Evidence:</b> {a.evidenceClassification}</div>
                                <div className="text-slate-300">{a.threatExplanation}</div>
                                <div className="text-[#7efeff]"><b>Recommended Action:</b> {a.recommendedAction}</div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    if (subTab === "readiness") {
        if (!readiness) return null;
        return (
            <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#7efeff]">
                        <Gauge className="w-4 h-4" />
                        <span>Phase 4 // PQC Readiness Scanner</span>
                    </div>
                    <span className="px-2 py-0.5 rounded border border-cyan-500/40 bg-cyan-950/30 font-bold text-[#7efeff]">
                        {readiness.readinessStatus}
                        {readiness.readinessScore !== null ? ` (${readiness.readinessScore}/100)` : ""}
                    </span>
                </div>
                <p className="text-slate-300">{readiness.criteriaSummary}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="rounded border border-white/10 bg-black/30 p-2">
                        <div className="text-slate-400">Classical</div>
                        <div className="text-sm font-bold text-amber-300">{readiness.coverage.classicalCount}</div>
                    </div>
                    <div className="rounded border border-white/10 bg-black/30 p-2">
                        <div className="text-slate-400">Post-Quantum</div>
                        <div className="text-sm font-bold text-[#00ff99]">{readiness.coverage.postQuantumCount}</div>
                    </div>
                    <div className="rounded border border-white/10 bg-black/30 p-2">
                        <div className="text-slate-400">Unknown</div>
                        <div className="text-sm font-bold text-slate-300">{readiness.coverage.unknownCount}</div>
                    </div>
                    <div className="rounded border border-white/10 bg-black/30 p-2">
                        <div className="text-slate-400">PQC Coverage</div>
                        <div className="text-sm font-bold text-white">
                            {readiness.coverage.pqcPercentage !== null ? `${readiness.coverage.pqcPercentage}%` : "Unavailable"}
                        </div>
                    </div>
                </div>

                {readiness.missingDataWarnings.length > 0 && (
                    <div className="rounded border border-amber-500/30 bg-amber-950/20 p-2 space-y-1">
                        <div className="font-bold text-amber-300">Missing-Data & Remote Blindness Warnings</div>
                        {readiness.missingDataWarnings.map((w, i) => (
                            <div key={i} className="text-slate-300">• {w}</div>
                        ))}
                    </div>
                )}

                <div className="space-y-1.5">
                    <div className="font-bold text-white">Migration Inventory ({readiness.migrationInventory.length})</div>
                    {readiness.migrationInventory.map((m, idx) => (
                        <div key={idx} className="rounded border border-white/10 bg-black/30 p-2 space-y-0.5">
                            <div className="flex flex-wrap justify-between gap-2">
                                <span className="font-bold text-white">{m.affectedAlgorithm} ({m.currentRole})</span>
                                <span className="text-amber-300 font-bold">Priority: {m.migrationPriority}</span>
                            </div>
                            <div className="text-slate-300"><b>Suggested Replacement:</b> {m.suggestedReplacementCategory}</div>
                            <div className="text-slate-400">{m.migrationNotes}</div>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    if (!risk) return null;
    return (
        <div className="rounded-xl border border-white/10 bg-[#0b101b] p-3 space-y-3 text-[10px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                    <Activity className="w-4 h-4" />
                    <span>Phase 5 // Quantum Risk Scoring & HNDL Exposure</span>
                </div>
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-950/30 font-bold text-amber-200">
                    Risk: {risk.riskLevel}
                    {risk.dimensions.overallQuantumRisk !== null ? ` (${risk.dimensions.overallQuantumRisk}/100)` : ""}
                </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded border border-white/10 bg-black/30 p-2">
                    <div className="text-slate-400">Inherent Exposure</div>
                    <div className="text-sm font-bold text-rose-300">{risk.dimensions.inherentExposure ?? "Unavailable"}</div>
                </div>
                <div className="rounded border border-white/10 bg-black/30 p-2">
                    <div className="text-slate-400">Evidence Confidence</div>
                    <div className="text-sm font-bold text-[#7efeff]">{risk.dimensions.evidenceConfidence ?? "Unavailable"}</div>
                </div>
                <div className="rounded border border-white/10 bg-black/30 p-2">
                    <div className="text-slate-400">PQC Readiness</div>
                    <div className="text-sm font-bold text-[#00ff99]">{risk.dimensions.migrationReadiness ?? "Unavailable"}</div>
                </div>
                <div className="rounded border border-white/10 bg-black/30 p-2">
                    <div className="text-slate-400">HNDL Exposure</div>
                    <div className="text-sm font-bold text-amber-300">{risk.hndlExposure.level}</div>
                </div>
            </div>

            <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-2.5 space-y-1">
                <div className="font-bold text-amber-300">Harvest Now, Decrypt Later (HNDL) Assessment: {risk.hndlExposure.level}</div>
                <div className="text-slate-300">{risk.hndlExposure.explanation}</div>
                {risk.hndlExposure.evidenceSupportedConditions.map((c, i) => (
                    <div key={i} className="text-slate-400">• Evidence: {c}</div>
                ))}
            </div>

            <div className="space-y-1.5">
                <div className="font-bold text-white">Ordered Migration Roadmap ({risk.migrationRoadmap.length})</div>
                {risk.migrationRoadmap.map((step) => (
                    <div key={step.step} className="rounded border border-white/10 bg-black/30 p-2 space-y-0.5">
                        <div className="font-bold text-white">
                            Step {step.step} [{step.priority}]: {step.affectedAlgorithm} → {step.recommendedCategory}
                        </div>
                        <div className="text-slate-300">{step.remediationExplanation}</div>
                    </div>
                ))}
            </div>
        </div>
    );
};
