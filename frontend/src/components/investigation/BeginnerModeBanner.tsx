import React, { useState } from "react";

interface GlossaryEntry {
  term: string;
  definition: string;
  whyItMatters: string;
  practicalExample?: string;
}

interface BeginnerModeBannerProps {
  glossary?: Record<string, GlossaryEntry> | null;
  recommendedNextAction?: string | null;
  onOpenGuidedPath?: () => void;
  onExplainCommand?: (toolName: string, command: string) => Promise<any>;
}

export const BeginnerModeBanner: React.FC<BeginnerModeBannerProps> = ({
  glossary = null,
  recommendedNextAction = null,
  onOpenGuidedPath,
  onExplainCommand,
}) => {
  const [showGlossary, setShowGlossary] = useState(false);
  const [selectedConcept, setSelectedConcept] = useState<string>("");
  const [showCmdExplainer, setShowCmdExplainer] = useState(false);
  const [toolInput, setToolInput] = useState("dig");
  const [cmdInput, setCmdInput] = useState("dig +short MX example.com");
  const [cmdResult, setCmdResult] = useState<any>(null);
  const [cmdError, setCmdError] = useState<string | null>(null);
  const [cmdLoading, setCmdLoading] = useState(false);

  const glossaryEntries = glossary ? Object.entries(glossary) : [];
  const activeGlossary =
    (selectedConcept && glossary?.[selectedConcept]) ||
    (glossaryEntries.length > 0 ? glossaryEntries[0][1] : null);

  const handleExplain = async () => {
    if (!onExplainCommand) return;
    try {
      setCmdLoading(true);
      setCmdError(null);
      const res = await onExplainCommand(toolInput, cmdInput);
      setCmdResult(res);
    } catch (err: any) {
      setCmdError(err?.message || "Failed to explain command.");
    } finally {
      setCmdLoading(false);
    }
  };

  return (
    <div className="p-3 rounded-xl bg-emerald-950/25 border border-[#00ff99]/35 space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-[10px] font-mono uppercase font-bold text-[#00ff99]">
            Beginner Mode Active — Guided OSINT Learning Assistance
          </div>
          <div className="text-[11px] text-slate-300">
            Plain-language explanations, glossary definitions, and command safety checks are enabled without altering any risk or confidence scores.
            {recommendedNextAction ? ` Next suggested step: ${recommendedNextAction}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {onOpenGuidedPath && (
            <button
              type="button"
              onClick={onOpenGuidedPath}
              className="px-2.5 py-1 rounded border border-[#00ff99]/40 text-[#00ff99] hover:bg-[#00ff99]/10 cursor-pointer"
            >
              Open Guided Path →
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGlossary((v) => !v)}
            className="px-2.5 py-1 rounded border border-[#7efeff]/40 text-[#7efeff] hover:bg-[#7efeff]/10 cursor-pointer"
          >
            {showGlossary ? "Hide Glossary" : "OSINT Glossary"}
          </button>
          {onExplainCommand && (
            <button
              type="button"
              onClick={() => setShowCmdExplainer((v) => !v)}
              className="px-2.5 py-1 rounded border border-amber-400/40 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
            >
              {showCmdExplainer ? "Hide Command Explainer" : "Explain Command"}
            </button>
          )}
        </div>
      </div>

      {showGlossary && (
        <div className="p-2.5 rounded bg-black/50 border border-white/10 space-y-2 text-[10px]">
          {glossaryEntries.length === 0 ? (
            <div className="text-slate-400">Open Guided Path to load the contextual OSINT glossary from the backend.</div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
                {glossaryEntries.map(([key, item]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedConcept(key)}
                    className={`px-2 py-0.5 rounded border font-mono text-[9px] cursor-pointer ${
                      (selectedConcept || glossaryEntries[0][0]) === key
                        ? "border-[#7efeff]/60 bg-[#7efeff]/15 text-[#7efeff]"
                        : "border-white/10 text-slate-300 hover:text-white"
                    }`}
                  >
                    {item.term}
                  </button>
                ))}
              </div>
              {activeGlossary && (
                <div className="space-y-1 text-slate-300">
                  <div className="font-bold text-white">{activeGlossary.term}</div>
                  <div><span className="text-[#7efeff] font-semibold">Definition:</span> {activeGlossary.definition}</div>
                  <div><span className="text-[#00ff99] font-semibold">Why it matters:</span> {activeGlossary.whyItMatters}</div>
                  {activeGlossary.practicalExample && (
                    <div className="font-mono text-[9px] text-slate-400">Example: {activeGlossary.practicalExample}</div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {showCmdExplainer && onExplainCommand && (
        <div className="p-2.5 rounded bg-black/50 border border-amber-500/30 space-y-2 text-[10px]">
          <div className="text-[9px] font-mono uppercase text-amber-300 font-bold">
            Command Safety & Flag Explainer (Explanation Only — Never Auto-Executed)
          </div>
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              value={toolInput}
              onChange={(e) => setToolInput(e.target.value)}
              placeholder="Tool (e.g. dig)"
              className="w-28 rounded bg-black/60 border border-white/15 px-2 py-1 text-white font-mono"
            />
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="Command to explain..."
              className="flex-1 min-w-[200px] rounded bg-black/60 border border-white/15 px-2 py-1 text-white font-mono"
            />
            <button
              type="button"
              disabled={cmdLoading}
              onClick={handleExplain}
              className="px-2.5 py-1 rounded border border-amber-400/50 text-amber-200 hover:bg-amber-500/15 disabled:opacity-50 cursor-pointer"
            >
              {cmdLoading ? "Explaining..." : "Explain Command"}
            </button>
          </div>
          {cmdError && <div className="text-red-300 font-mono">{cmdError}</div>}
          {cmdResult && (
            <div className="p-2 rounded bg-black/60 border border-white/10 space-y-1 text-[10px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-white">{cmdResult.summary}</span>
                <span className="px-1.5 py-0.5 rounded border border-amber-500/40 text-amber-300 font-mono text-[9px]">
                  {cmdResult.activityClassification}
                </span>
              </div>
              {Array.isArray(cmdResult.flagBreakdown) && cmdResult.flagBreakdown.length > 0 && (
                <ul className="list-disc list-inside font-mono text-[9px] text-slate-300">
                  {cmdResult.flagBreakdown.map((fb: any, i: number) => (
                    <li key={i}><span className="text-[#7efeff]">{fb.token}</span>: {fb.meaning}</li>
                  ))}
                </ul>
              )}
              <div className="text-slate-300"><span className="text-slate-400 font-semibold">Expected Output:</span> {cmdResult.expectedOutput}</div>
              <div className="text-amber-300"><span className="font-semibold">Authorization:</span> {cmdResult.authorizationRequirements}</div>
              {Array.isArray(cmdResult.safetyConsiderations) && (
                <div className="text-amber-200/90 text-[9px] font-mono">
                  Safety: {cmdResult.safetyConsiderations.join(" • ")}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
