import React, { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GlassCard } from "../components/ui/GlassCard";
import { GlowButton } from "../components/ui/GlowButton";
import { Badge } from "../components/ui/Badge";
import { DynamicIcon } from "../utils/iconHelper";
import { useAuth } from "../context/AuthContext";
import {
  BookOpen,
  Clock,
  Play,
  Search,
  CheckCircle,
  Loader2,
  X,
  Filter,
} from "lucide-react";

import * as LessonService from "../services/lessonService";
import * as LessonProgressService from "../services/lessonProgressService";
import {
  getLessonCategory,
  getCategoryMeta,
} from "../utils/lessonCategorizer";
import type { Lesson } from "../types";

export const Learn: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { token } = useAuth();

  const toolParam = searchParams.get("tool");
  const toolIdParam = searchParams.get("toolId");
  const requestedTool = toolParam || toolIdParam || null;

  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("All");
  const [activeToolFilter, setActiveToolFilter] = useState<string | null>(
    requestedTool
  );
  const [completedLessonIds, setCompletedLessonIds] = useState<Set<string>>(
    new Set()
  );

  const loadLessons = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await LessonService.getAllLessons();
      const loadedLessons: Lesson[] = res.data || [];
      setLessons(loadedLessons);

      // Load user genuinely completed lessons from database
      if (token) {
        try {
          const completedIds = await LessonProgressService.getUserCompletedLessons(token);
          setCompletedLessonIds(new Set(completedIds));
        } catch (err) {
          console.warn("Could not load user completed lessons:", err);
          setCompletedLessonIds(new Set());
        }
      } else {
        setCompletedLessonIds(new Set());
      }
    } catch (err: any) {
      console.error("Failed to load lessons:", err);
      setLoadError(err?.response?.data?.message || err?.message || "Failed to load lessons from server.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadLessons();
  }, [loadLessons]);

  // Synchronize when URL tool query parameter changes
  useEffect(() => {
    if (requestedTool) {
      setActiveToolFilter(requestedTool);
    }
  }, [requestedTool]);

  // Group lessons by Category and then by Tool
  const { categorizedData, availableCategories, totalLessonCount, totalToolCount } =
    useMemo(() => {
      const catMap: Record<
        string,
        {
          categoryName: string;
          tools: Record<
            string,
            {
              toolName: string;
              toolCategory: string;
              toolId: string;
              toolIcon?: string;
              lessons: Lesson[];
            }
          >;
        }
      > = {};

      const uniqueTools = new Set<string>();

      lessons.forEach((lesson) => {
        const toolObj = typeof lesson.tool === "object" ? lesson.tool : null;
        const toolName = toolObj?.name || "General OSINT";
        const toolCategory = toolObj?.category || "OSINT";
        const toolId =
          toolObj?._id || (typeof lesson.tool === "string" ? lesson.tool : "");
        const toolIcon = toolObj?.icon;

        uniqueTools.add(toolName);

        const category = getLessonCategory(
          toolName,
          toolCategory,
          lesson.title
        );

        if (!catMap[category]) {
          catMap[category] = {
            categoryName: category,
            tools: {},
          };
        }

        if (!catMap[category].tools[toolName]) {
          catMap[category].tools[toolName] = {
            toolName,
            toolCategory,
            toolId,
            toolIcon,
            lessons: [],
          };
        }

        catMap[category].tools[toolName].lessons.push(lesson);
      });

      // Sort lessons within each tool by lessonNumber
      Object.values(catMap).forEach((catGroup) => {
        Object.values(catGroup.tools).forEach((toolGroup) => {
          toolGroup.lessons.sort((a, b) => a.lessonNumber - b.lessonNumber);
        });
      });

      const categoriesList = Object.keys(catMap);

      return {
        categorizedData: catMap,
        availableCategories: categoriesList,
        totalLessonCount: lessons.length,
        totalToolCount: uniqueTools.size,
      };
    }, [lessons]);

  // If a tool parameter is passed (e.g. from Tool Explorer "GO TO LESSONS"), automatically select that tool's category
  useEffect(() => {
    if (activeToolFilter && Object.keys(categorizedData).length > 0) {
      const lowerTool = activeToolFilter.toLowerCase().trim();
      for (const [catName, catGroup] of Object.entries(categorizedData)) {
        for (const [tName, tData] of Object.entries(catGroup.tools)) {
          if (
            tName.toLowerCase() === lowerTool ||
            tData.toolId.toLowerCase() === lowerTool
          ) {
            setActiveCategory(catName);
            return;
          }
        }
      }
    }
  }, [activeToolFilter, categorizedData]);

  // Filter categorized data based on activeCategory, activeToolFilter, and searchQuery
  const filteredCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const toolFilterLower = activeToolFilter?.toLowerCase().trim() || null;

    return Object.entries(categorizedData)
      .filter(([catName]) => {
        if (activeCategory === "All") return true;
        return catName.toLowerCase() === activeCategory.toLowerCase();
      })
      .map(([catName, catData]) => {
        const matchingTools: Record<string, typeof catData.tools[string]> = {};

        Object.entries(catData.tools).forEach(([tName, tData]) => {
          // If tool filter active, only match that tool
          if (
            toolFilterLower &&
            tName.toLowerCase() !== toolFilterLower &&
            tData.toolId.toLowerCase() !== toolFilterLower
          ) {
            return;
          }

          const toolMatches =
            !q ||
            tName.toLowerCase().includes(q) ||
            catName.toLowerCase().includes(q);

          const matchingLessons = tData.lessons.filter((l) => {
            if (!q) return true;
            return (
              toolMatches ||
              l.title.toLowerCase().includes(q) ||
              (l.shortDescription &&
                l.shortDescription.toLowerCase().includes(q)) ||
              (l.difficulty && l.difficulty.toLowerCase().includes(q))
            );
          });

          if (matchingLessons.length > 0) {
            matchingTools[tName] = {
              ...tData,
              lessons: matchingLessons,
            };
          }
        });

        return {
          categoryName: catName,
          tools: matchingTools,
          toolCount: Object.keys(matchingTools).length,
          lessonCount: Object.values(matchingTools).reduce(
            (sum, t) => sum + t.lessons.length,
            0
          ),
        };
      })
      .filter((cat) => cat.toolCount > 0);
  }, [categorizedData, activeCategory, activeToolFilter, searchQuery]);

  const clearToolFilter = () => {
    setActiveToolFilter(null);
    setSearchParams({});
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-4 text-[#00ff99] font-mono">
        <Loader2 className="animate-spin" size={32} />
        <p className="tracking-wider text-sm uppercase">Loading OSINT Lessons Database...</p>
      </div>
    );
  }

  return (
    <div className="space-y-10 pb-16">
      {loadError && (
        <div className="bg-red-950/60 border border-red-500/40 rounded-xl p-4 flex items-center justify-between gap-4 text-xs font-mono text-red-200">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadLessons}
            className="px-3 py-1 rounded bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-100 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
      {/* ============================================================
          PAGE HEADER
      ============================================================ */}
      <div className="border-b border-[#00ff99]/20 pb-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-mono font-bold text-white tracking-wide flex items-center gap-3">
              <BookOpen className="text-[#00ff99]" size={36} />
              LEARN <span className="text-[#00ff99]">OSINT</span>
            </h1>
            <p className="text-slate-400 font-mono text-sm mt-1.5">
              Learn OSINT techniques through structured tool-based lessons.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 font-mono text-xs flex items-center gap-2">
              <span className="text-slate-400">Total Lessons:</span>
              <span className="text-[#00ff99] font-bold">{totalLessonCount}</span>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 font-mono text-xs flex items-center gap-2">
              <span className="text-slate-400">Tools:</span>
              <span className="text-[#7efeff] font-bold">{totalToolCount}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================
          ACTIVE TOOL FILTER BANNER (IF NAVIGATED FROM TOOL EXPLORER)
      ============================================================ */}
      {activeToolFilter && (
        <div className="p-4 rounded-xl bg-[#00ff99]/10 border border-[#00ff99]/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2 text-white">
            <Filter size={16} className="text-[#00ff99]" />
            <span>
              Showing lessons for selected tool:{" "}
              <strong className="text-[#00ff99] text-sm uppercase">
                {activeToolFilter}
              </strong>
            </span>
          </div>

          <button
            onClick={clearToolFilter}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/60 hover:bg-black text-slate-300 hover:text-white border border-white/20 transition-all cursor-pointer"
          >
            <X size={13} /> Show All Tools
          </button>
        </div>
      )}

      {/* ============================================================
          SEARCH & CATEGORY NAVIGATION
      ============================================================ */}
      <div className="space-y-4">
        {/* Search Input */}
        <div className="relative max-w-2xl">
          <Search
            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
            size={18}
          />
          <input
            type="text"
            placeholder="Search lessons, tools, techniques (e.g. WHOIS, DNS, Subfinder, ExifTool)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-black/60 border border-[#00ff99]/30 rounded-xl pl-11 pr-4 py-3 text-sm text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-[#00ff99] focus:ring-1 focus:ring-[#00ff99] transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Category Navigation Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1 scrollbar-thin">
          <button
            onClick={() => {
              setActiveCategory("All");
              setActiveToolFilter(null);
              setSearchParams({});
            }}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold whitespace-nowrap transition-all cursor-pointer border ${
              activeCategory === "All" && !activeToolFilter
                ? "bg-[#00ff99] text-black border-[#00ff99] shadow-[0_0_15px_rgba(0,255,153,0.3)]"
                : "bg-white/5 border-white/10 text-slate-400 hover:text-white hover:border-white/20"
            }`}
          >
            All Categories ({totalLessonCount})
          </button>

          {availableCategories.map((catName) => {
            const meta = getCategoryMeta(catName);
            const count = Object.values(
              categorizedData[catName]?.tools || {}
            ).reduce((sum, t) => sum + t.lessons.length, 0);

            const isSelected = activeCategory.toLowerCase() === catName.toLowerCase();

            return (
              <button
                key={catName}
                onClick={() => {
                  setActiveCategory(catName);
                  setActiveToolFilter(null);
                  setSearchParams({});
                }}
                className={`px-4 py-2 rounded-xl text-xs font-mono font-bold whitespace-nowrap transition-all flex items-center gap-2 cursor-pointer border ${
                  isSelected
                    ? "bg-[#00ff99] text-black border-[#00ff99] shadow-[0_0_15px_rgba(0,255,153,0.3)]"
                    : "bg-white/5 border-white/10 text-slate-400 hover:text-white hover:border-white/20"
                }`}
              >
                <span>{meta.shortName}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                    isSelected
                      ? "bg-black/20 text-black font-extrabold"
                      : "bg-white/10 text-slate-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================================================
          CATEGORY SECTIONS & TOOL LESSON GRIDS
      ============================================================ */}
      {filteredCategories.length === 0 ? (
        <div className="p-12 text-center border border-white/10 rounded-2xl bg-white/[0.02] space-y-3">
          <BookOpen className="text-slate-500 mx-auto" size={36} />
          <h3 className="text-base font-mono font-bold text-white">
            No lessons match your search query.
          </h3>
          <p className="text-xs text-slate-400 font-mono">
            Try adjusting your search terms or selecting a different category filter.
          </p>
          <GlowButton
            variant="ghost"
            onClick={() => {
              setSearchQuery("");
              setActiveCategory("All");
              setActiveToolFilter(null);
              setSearchParams({});
            }}
            className="!py-1.5 !px-3 text-xs mt-2"
          >
            Reset Filters
          </GlowButton>
        </div>
      ) : (
        <div className="space-y-12">
          {filteredCategories.map((cat) => {
            const meta = getCategoryMeta(cat.categoryName);

            return (
              <section key={cat.categoryName} className="space-y-6">
                {/* Category Section Header */}
                <div className="flex items-center justify-between border-b border-[#00ff99]/20 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-2.5 h-7 rounded-full bg-[#00ff99] shadow-[0_0_10px_#00ff99]" />
                    <div>
                      <h2 className="text-xl sm:text-2xl font-mono font-bold text-white tracking-wider uppercase flex items-center gap-2.5">
                        {meta.name}
                      </h2>
                      <p className="text-xs font-mono text-slate-400 mt-0.5">
                        {meta.description}
                      </p>
                    </div>
                  </div>

                  <div className="hidden sm:flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg text-xs font-mono bg-white/5 border border-white/10 text-slate-300">
                      {cat.toolCount} {cat.toolCount === 1 ? "Tool" : "Tools"}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg text-xs font-mono bg-[#00ff99]/10 border border-[#00ff99]/30 text-[#00ff99]">
                      {cat.lessonCount} {cat.lessonCount === 1 ? "Lesson" : "Lessons"}
                    </span>
                  </div>
                </div>

                {/* Tool Groups within Category */}
                <div className="space-y-8 pl-1 sm:pl-2">
                  {Object.values(cat.tools).map((toolGroup) => {
                    const toolName = toolGroup.toolName;

                    return (
                      <div
                        key={toolName}
                        className="space-y-4 rounded-2xl p-5 sm:p-6 bg-white/[0.015] border border-white/5 hover:border-[#00ff99]/20 transition-all"
                      >
                        {/* Tool Subheader */}
                        <div className="flex items-center justify-between pb-3 border-b border-white/5">
                          <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-lg bg-[#00ff99]/10 text-[#00ff99] border border-[#00ff99]/30">
                              <DynamicIcon
                                name={toolGroup.toolIcon || "Shield"}
                                size={18}
                              />
                            </div>
                            <div>
                              <h3 className="text-lg font-mono font-bold text-white flex items-center gap-2">
                                {toolName}
                              </h3>
                              <span className="text-[11px] font-mono text-slate-400">
                                {toolGroup.lessons.length}{" "}
                                {toolGroup.lessons.length === 1
                                  ? "Guided Lesson"
                                  : "Guided Lessons"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Lessons Grid for this Tool */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                          {toolGroup.lessons.map((lesson) => {
                            const isDone = completedLessonIds.has(lesson._id);

                            return (
                              <GlassCard
                                key={lesson._id}
                                glow="emerald"
                                className="p-5 flex flex-col justify-between space-y-4 bg-[#04170f]/80 border border-[#00ff99]/20 hover:border-[#00ff99]/50 hover:shadow-[0_0_25px_rgba(0,255,153,0.15)] transition-all group"
                              >
                                <div className="space-y-3">
                                  {/* Badges & Meta */}
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#7efeff] bg-[#7efeff]/10 px-2 py-0.5 rounded border border-[#7efeff]/20">
                                        Tool: {toolName}
                                      </span>
                                      <Badge variant="emerald">
                                        {lesson.difficulty || "Beginner"}
                                      </Badge>
                                    </div>

                                    <span className="text-[11px] font-mono text-slate-400">
                                      Lesson {lesson.lessonNumber}
                                    </span>
                                  </div>

                                  {/* Lesson Title */}
                                  <h4 className="text-base font-bold font-mono text-white group-hover:text-[#00ff99] transition-colors leading-snug break-words">
                                    {lesson.title}
                                  </h4>

                                  {/* Lesson Short Description */}
                                  <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                                    {lesson.shortDescription ||
                                      "Learn technical architecture, commands, and reconnaissance principles."}
                                  </p>
                                </div>

                                <div className="space-y-3 pt-2 border-t border-white/5">
                                  {/* Duration & Category & Completion */}
                                  <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                                    <div className="flex items-center gap-1.5">
                                      <Clock size={13} className="text-[#00ff99]" />
                                      <span>
                                        {lesson.estimatedTime || 15} mins
                                      </span>
                                    </div>

                                    {isDone ? (
                                      <span className="text-[#00ff99] flex items-center gap-1 text-[11px] font-bold">
                                        <CheckCircle size={13} /> Completed ✓
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 text-[11px]">
                                        Not Completed
                                      </span>
                                    )}
                                  </div>

                                  {/* Start Lesson Button */}
                                  <div className="pt-1">
                                    <GlowButton
                                      variant="primary"
                                      icon={<Play size={13} />}
                                      className="w-full !py-2 text-xs font-bold"
                                      onClick={() =>
                                        navigate(`/learn/${lesson._id}`)
                                      }
                                    >
                                      Start Lesson
                                    </GlowButton>
                                  </div>
                                </div>
                              </GlassCard>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Learn;