import React from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Terminal, Shield, Info, ArrowLeft, Crosshair, Sparkles } from "lucide-react";
import { InteractiveTerminal } from "../components/terminal/InteractiveTerminal";

export const IndependentTerminal: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const investigationId = searchParams.get("investigationId");
  const selectedTool = searchParams.get("tool");
  const target = searchParams.get("target") || "example.com";
  const findingTitle = searchParams.get("finding");
  const findingId = searchParams.get("findingId");

  const isDeepInvestigationMode = Boolean(investigationId);

  const handleReturnToWorkspace = () => {
    if (investigationId) {
      navigate(`/investigations/${investigationId}`);
    } else {
      navigate("/investigations");
    }
  };

  return (
    <div className="min-h-screen bg-black text-white px-6 py-8">
      {/* PAGE HEADER */}
      <div className="max-w-7xl mx-auto">
        <div className="mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#00ff99]/30 bg-[#00ff99]/5 text-[#00ff99] text-xs font-mono font-bold">
              <Terminal size={14} />
              {isDeepInvestigationMode ? "DEEP INVESTIGATION CLI TERMINAL" : "INDEPENDENT OSINT TERMINAL"}
            </div>

            {isDeepInvestigationMode && investigationId && (
              <button
                type="button"
                onClick={handleReturnToWorkspace}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/20 bg-white/5 hover:bg-white/10 text-xs font-mono text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft size={13} /> RETURN TO INVESTIGATION WORKSPACE
              </button>
            )}
          </div>

          <h1 className="text-3xl md:text-4xl font-mono font-bold">
            {isDeepInvestigationMode ? (
              <>
                DEEP INVESTIGATION <span className="text-[#00ff99]">CLI EXECUTION</span>
              </>
            ) : (
              <>
                OSINT <span className="text-[#00ff99]">COMMAND TERMINAL</span>
              </>
            )}
          </h1>

          <p className="text-slate-400 font-mono text-sm mt-3 max-w-3xl">
            {isDeepInvestigationMode
              ? "Execute the selected OSINT tool directly against the target. Verify real output and click [ ANALYZE OUTPUT ] to transfer the intelligence back into your investigation."
              : "Explore and practice OSINT reconnaissance commands independently using the ForenX command environment."}
          </p>
        </div>

        {/* DEEP INVESTIGATION CONTEXT BANNER (REQUIREMENT 7) */}
        {isDeepInvestigationMode ? (
          <div className="rounded-xl border border-[#7efeff]/30 bg-[#051c24]/70 p-5 mb-6 font-mono space-y-3 shadow-[0_0_20px_rgba(126,254,255,0.15)]">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-xs text-[#7efeff] font-bold uppercase tracking-wider flex items-center gap-2">
                <Crosshair size={15} /> ACTIVE DEEP INVESTIGATION CONTEXT
              </span>
              <span className="text-[10px] text-slate-400">
                Authorized Target Scope
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-black/50 border border-white/5 space-y-1">
                <span className="text-slate-400 text-[10px] uppercase block">Selected Tool:</span>
                <span className="text-[#00ff99] font-bold text-sm uppercase">{selectedTool}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-black/50 border border-white/5 space-y-1">
                <span className="text-slate-400 text-[10px] uppercase block">Investigation Target:</span>
                <span className="text-[#7efeff] font-bold text-sm">{target}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-black/50 border border-white/5 space-y-1 sm:col-span-2 md:col-span-1">
                <span className="text-slate-400 text-[10px] uppercase block">Current Finding Area:</span>
                <span className="text-white font-medium truncate block">{findingTitle || "Identified Surface Weakness"}</span>
              </div>
            </div>

            <div className="p-3 bg-black/60 rounded-lg border border-white/5 text-xs text-slate-200 flex items-start gap-2">
              <Sparkles size={16} className="text-[#00ff99] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#7efeff]">Your task: </strong>
                Use <strong className="text-[#00ff99] uppercase">{selectedTool}</strong> to investigate the current finding. Enter the appropriate command below. Once the verified output appears, click <strong className="text-[#00ff99]">[ ANALYZE OUTPUT ]</strong> to send it back to the AI Mentor.
              </div>
            </div>
          </div>
        ) : (
          /* STANDARD INFORMATION CARDS */
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="rounded-xl border border-[#00ff99]/20 bg-[#03150e]/70 p-4">
              <div className="flex items-center gap-2 text-[#00ff99] mb-2">
                <Terminal size={17} />
                <span className="font-mono text-xs font-bold">FREE PRACTICE</span>
              </div>
              <p className="text-slate-400 text-xs font-mono leading-relaxed">
                Run supported OSINT commands without a predefined mission or lab objective.
              </p>
            </div>

            <div className="rounded-xl border border-[#00ff99]/20 bg-[#03150e]/70 p-4">
              <div className="flex items-center gap-2 text-[#00ff99] mb-2">
                <Shield size={17} />
                <span className="font-mono text-xs font-bold">CONTROLLED ENVIRONMENT</span>
              </div>
              <p className="text-slate-400 text-xs font-mono leading-relaxed">
                Commands are validated by the ForenX backend before reconnaissance is executed.
              </p>
            </div>

            <div className="rounded-xl border border-[#00ff99]/20 bg-[#03150e]/70 p-4">
              <div className="flex items-center gap-2 text-[#00ff99] mb-2">
                <Info size={17} />
                <span className="font-mono text-xs font-bold">SUPPORTED COMMANDS</span>
              </div>
              <p className="text-slate-400 text-xs font-mono leading-relaxed">
                Use help inside the terminal to view the currently available OSINT commands.
              </p>
            </div>
          </div>
        )}

        {/* TERMINAL */}
        <div className="h-[650px]">
          <InteractiveTerminal
            initialTarget={target}
            practiceTool={selectedTool || undefined}
            investigationId={investigationId || undefined}
            findingTitle={findingTitle || undefined}
            findingId={findingId || undefined}
          />
        </div>
      </div>
    </div>
  );
};

export default IndependentTerminal;