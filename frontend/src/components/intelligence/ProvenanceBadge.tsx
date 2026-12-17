import React from "react";
import { ShieldCheck, Clock } from "lucide-react";
import type { IntelligenceProvenance, ConfidenceValidationMetadata } from "../../types/intelligenceFoundation";

interface ProvenanceBadgeProps {
  provenance?: IntelligenceProvenance | null;
  confidenceValidation?: ConfidenceValidationMetadata | null;
  className?: string;
}

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({
  provenance,
  confidenceValidation,
  className = "",
}) => {
  if (!provenance && !confidenceValidation) return null;

  const sourceLabel = provenance?.sourceModule || "Unknown Source";
  const statusLabel = confidenceValidation?.validationStatus || "pending";

  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 text-[11px] ${className}`}>
      <span className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 text-slate-300">
        <ShieldCheck className="h-3 w-3 text-cyan-400" />
        <span>{sourceLabel}</span>
      </span>
      {provenance?.observedAt && (
        <span className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 text-slate-400">
          <Clock className="h-3 w-3 text-slate-400" />
          <span>Observed: {new Date(provenance.observedAt).toLocaleDateString()}</span>
        </span>
      )}
      {confidenceValidation && (
        <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 capitalize text-indigo-300">
          {statusLabel}
          {confidenceValidation.confidenceAvailable && confidenceValidation.originalConfidenceScore !== null
            ? ` • ${confidenceValidation.originalConfidenceScore}%`
            : ""}
        </span>
      )}
    </div>
  );
};
