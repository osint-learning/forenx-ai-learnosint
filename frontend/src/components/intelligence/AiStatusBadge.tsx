import React from "react";
import { Cpu, AlertTriangle } from "lucide-react";
import type { AiAvailabilityStatus, AiExecutionMetadata } from "../../types/intelligenceFoundation";

interface AiStatusBadgeProps {
  status?: AiAvailabilityStatus | null;
  execution?: AiExecutionMetadata | null;
  className?: string;
}

export const AiStatusBadge: React.FC<AiStatusBadgeProps> = ({ status, execution, className = "" }) => {
  if (execution) {
    const isFallback = execution.fallbackUsed;
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
          isFallback
            ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
            : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
        } ${className}`}
        title={`Provider: ${execution.provider} (${execution.model}) • ${execution.durationMs}ms`}
      >
        {isFallback ? <AlertTriangle className="h-3 w-3" /> : <Cpu className="h-3 w-3" />}
        <span>{isFallback ? "Deterministic Fallback" : `AI: ${execution.model}`}</span>
      </span>
    );
  }

  if (!status) return null;

  const ready = status.available && status.modelAvailable;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
        ready
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          : "border-slate-600/50 bg-slate-800/70 text-slate-300"
      } ${className}`}
      title={`Provider: ${status.provider} • Model: ${status.configuredModel}`}
    >
      <Cpu className="h-3 w-3" />
      <span>{ready ? `Ollama Ready (${status.configuredModel})` : "AI Offline (Deterministic Mode)"}</span>
    </span>
  );
};
