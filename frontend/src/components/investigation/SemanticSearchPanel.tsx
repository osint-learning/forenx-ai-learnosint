import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Clock,
  Cpu,
  Database,
  ExternalLink,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { OsintService } from "../../services/api";
import type {
  SemanticIndexStatus,
  SemanticSearchResponse,
  SemanticSearchType,
} from "../../types/intelligenceFoundation";

interface SemanticSearchPanelProps {
  investigationId: string;
  onNavigateTab?: (tab: string) => void;
}

export const SemanticSearchPanel: React.FC<SemanticSearchPanelProps> = ({
  investigationId,
  onNavigateTab,
}) => {
  const [query, setQuery] = useState<string>("");
  const [searchType, setSearchType] = useState<SemanticSearchType>("all");
  const [recordType, setRecordType] = useState<string>("All");
  const [minConfidence, setMinConfidence] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [sortBy, setSortBy] = useState<"relevance" | "newest">("relevance");

  const [indexStatus, setIndexStatus] = useState<SemanticIndexStatus | null>(null);
  const [searchResponse, setSearchResponse] = useState<SemanticSearchResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [indexing, setIndexing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const reqCounterRef = useRef<number>(0);

  const loadStatus = useCallback(async () => {
    if (!investigationId) return;
    try {
      const status = await OsintService.getSemanticSearchStatus(investigationId);
      setIndexStatus(status);
    } catch {
      // ignore non-fatal status check failure
    }
  }, [investigationId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleIndex = async (reindex = false) => {
    if (!investigationId || indexing) return;
    setIndexing(true);
    setError(null);
    try {
      if (reindex) {
        await OsintService.reindexInvestigationSemantic(investigationId);
      } else {
        await OsintService.indexInvestigationSemantic(investigationId);
      }
      await loadStatus();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to index investigation records.");
    } finally {
      setIndexing(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = query.trim();
    if (!clean) {
      setError("Enter a natural-language query or exact identifier (IP, domain, CVE, T-ID).");
      return;
    }

    const reqId = ++reqCounterRef.current;
    setLoading(true);
    setError(null);

    try {
      const res = await OsintService.runSemanticSearch(investigationId, {
        query: clean,
        searchType,
        recordType: recordType !== "All" ? recordType : undefined,
        minConfidence: minConfidence !== "" ? Number(minConfidence) : undefined,
        startDate: startDate || undefined,
        sortBy,
        limit: 25,
      });
      if (reqId !== reqCounterRef.current) return;
      setSearchResponse(res);
      loadStatus();
    } catch (err: any) {
      if (reqId !== reqCounterRef.current) return;
      setError(err?.response?.data?.message || err?.message || "Semantic search failed.");
    } finally {
      if (reqId === reqCounterRef.current) {
        setLoading(false);
      }
    }
  };

  const handleClear = () => {
    setQuery("");
    setSearchResponse(null);
    setError(null);
  };

  const ollamaOnline = Boolean(indexStatus?.ollamaEmbeddingStatus?.available);

  return (
    <div className="space-y-3 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#7efeff]" />
          <div>
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-[#7efeff]">
              AI-Powered Semantic Search
            </h4>
            <p className="text-[11px] text-slate-400">
              Hybrid vector + exact identifier search across findings, evidence, entities, correlations, and ATT&CK mappings
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              ollamaOnline
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
          >
            <Cpu className="h-3 w-3" />
            <span>
              {ollamaOnline
                ? `Embeddings Ready (${indexStatus?.configuredEmbeddingModel})`
                : "Deterministic Keyword Fallback (Ollama Offline)"}
            </span>
          </span>
        </div>
      </div>

      {/* Indexing Status Bar */}
      {indexStatus && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2 text-slate-300">
            <Database className="h-3.5 w-3.5 text-[#00ff99]" />
            <span>
              Indexed: <strong className="text-white">{indexStatus.totalIndexedRecords}</strong> records (
              {indexStatus.embeddedRecords} embedded • model:{" "}
              <span className="font-mono text-cyan-300">{indexStatus.configuredEmbeddingModel}</span>)
            </span>
            {indexStatus.reindexRequired && (
              <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                Model changed — Reindex recommended
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={indexing}
              onClick={() => handleIndex(false)}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${indexing ? "animate-spin" : ""}`} />
              <span>{indexing ? "Indexing..." : "Sync Index"}</span>
            </button>
            <button
              type="button"
              disabled={indexing}
              onClick={() => handleIndex(true)}
              className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-slate-300 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
            >
              Reindex All
            </button>
          </div>
        </div>
      )}

      {/* Search Form */}
      <form onSubmit={handleSearch} className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              aria-label="Semantic search query"
              placeholder="Ask in natural language or search exact IP, domain, CVE, or MITRE ID (e.g. 'exposed nginx software' or 'T1590.002')..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={300}
              className="w-full rounded-lg border border-white/15 bg-black/50 pl-8 pr-8 py-2 text-xs text-white placeholder-slate-500 focus:border-[#7efeff]/50 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear search"
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#7efeff]/50 bg-[#7efeff]/15 px-4 py-2 text-xs font-mono font-bold text-[#7efeff] hover:bg-[#7efeff]/25 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{loading ? "Searching..." : "Search"}</span>
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
          <select
            aria-label="Search type"
            value={searchType}
            onChange={(e) => setSearchType(e.target.value as SemanticSearchType)}
            className="rounded border border-white/15 bg-black/50 px-2 py-1.5 text-xs text-white"
          >
            <option value="all">Hybrid (All Modes)</option>
            <option value="exact">Exact Identifier</option>
            <option value="semantic">Semantic Similarity</option>
            <option value="contextual">Contextual</option>
            <option value="entity">Entities & Recon</option>
            <option value="evidence">Evidence & Findings</option>
            <option value="relationship">Relationships & ATT&CK</option>
          </select>

          <select
            aria-label="Filter by record type"
            value={recordType}
            onChange={(e) => setRecordType(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2 py-1.5 text-xs text-white"
          >
            <option value="All">All Record Types</option>
            <option value="finding">Findings</option>
            <option value="evidence">Evidence</option>
            <option value="entity">Entities</option>
            <option value="mitre_mapping">MITRE ATT&CK</option>
            <option value="multi_tool_correlation">Multi-Tool Correlations</option>
            <option value="relationship">Relationships</option>
            <option value="event">Timeline Events</option>
            <option value="technology">Technologies</option>
            <option value="dns_analysis">DNS Records</option>
          </select>

          <select
            aria-label="Minimum evidence confidence"
            value={minConfidence}
            onChange={(e) => setMinConfidence(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2 py-1.5 text-xs text-white"
          >
            <option value="">Any Confidence</option>
            <option value="40">Confidence ≥ 40%</option>
            <option value="70">Confidence ≥ 70%</option>
            <option value="90">Confidence ≥ 90%</option>
          </select>

          <input
            type="date"
            aria-label="From date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded border border-white/15 bg-black/50 px-2 py-1.5 text-xs text-white"
          />

          <select
            aria-label="Sort results"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "relevance" | "newest")}
            className="rounded border border-white/15 bg-black/50 px-2 py-1.5 text-xs text-white"
          >
            <option value="relevance">Sort: Best Relevance</option>
            <option value="newest">Sort: Newest First</option>
          </select>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && (
        <div className="py-6 text-center text-xs font-mono text-slate-400">
          Running hybrid semantic & exact retrieval across investigation records...
        </div>
      )}

      {!loading && searchResponse && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Found <strong className="text-white">{searchResponse.totalMatches}</strong> matching record(s) out of{" "}
              {searchResponse.totalCandidatesEvaluated} indexed candidates
            </span>
            <span className="font-mono text-[10px] text-cyan-300">
              Mode: {searchResponse.retrievalMode === "hybrid_vector_and_keyword" ? "Hybrid Vector + Keyword" : "Deterministic Keyword Fallback"}
            </span>
          </div>

          {searchResponse.results.length === 0 ? (
            <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center text-xs text-slate-400">
              No investigation records matched "{searchResponse.query}". Try broader terms or switch to Hybrid mode.
            </div>
          ) : (
            <div className="space-y-2">
              {searchResponse.results.map((item) => (
                <div
                  key={item.recordId}
                  className="rounded-lg border border-white/10 bg-black/40 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-[#7efeff]/30 bg-[#7efeff]/10 px-1.5 py-0.5 text-[10px] font-mono text-[#7efeff]">
                          {item.recordType}
                        </span>
                        <span className="rounded border border-[#00ff99]/30 bg-[#00ff99]/10 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#00ff99]">
                          Match: {item.scores.finalScore}%
                        </span>
                        {item.scores.evidenceConfidence !== null && (
                          <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] text-indigo-300">
                            Evidence Confidence: {item.scores.evidenceConfidence}%
                          </span>
                        )}
                        {item.sourceUpdatedAt && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            <Clock className="h-3 w-3" />
                            <span>{new Date(item.sourceUpdatedAt).toLocaleDateString()}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-white break-words">{item.title}</div>
                      <p className="text-[11px] text-slate-300 break-words">{item.excerpt}</p>
                    </div>

                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab(item.targetTab)}
                        className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-[#00ff99] hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <span>Open Record</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Transparent Retrieval Breakdown */}
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 pt-1 border-t border-white/10">
                    <span className="text-slate-300">{item.matchExplanation}</span>
                    <span className="ml-auto font-mono">
                      KW:{item.scores.keywordRelevance}% • ENT:{item.scores.entityRelevance}% • SEM:
                      {item.scores.semanticSimilarity !== null ? `${item.scores.semanticSimilarity}%` : "N/A"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
