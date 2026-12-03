import React, { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { GlassCard } from "../components/ui/GlassCard";
import { GlowButton } from "../components/ui/GlowButton";
import { Badge } from "../components/ui/Badge";
import { DynamicIcon } from "../utils/iconHelper";
import { useAuth } from "../context/AuthContext";
import {
  ArrowLeft,
  BookOpen,
  Clock,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Terminal,
  Shield,
  AlertTriangle,
  Lightbulb,
  Check,
  Loader2,
} from "lucide-react";

import * as LessonService from "../services/lessonService";
import * as LessonProgressService from "../services/lessonProgressService";
import { getLessonCategory, getCategoryMeta } from "../utils/lessonCategorizer";
import type { Lesson } from "../types";

export const LessonDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { token } = useAuth();

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [siblingLessons, setSiblingLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Progress State - initially strictly false
  const [isCompleted, setIsCompleted] = useState(false);
  const [markingComplete, setMarkingComplete] = useState(false);

  // Scroll to top on id change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  const loadLessonData = useCallback(async (lessonId: string) => {
    try {
      setLoading(true);
      setError(null);
      setIsCompleted(false);

      // Fetch the specific lesson from MongoDB
      const res = await LessonService.getLessonById(lessonId);
      const currentLesson: Lesson = res.data;

      if (!currentLesson) {
        setError("Lesson not found in the MongoDB database.");
        return;
      }

      setLesson(currentLesson);

      // Extract tool id/name
      const toolObj = typeof currentLesson.tool === "object" ? currentLesson.tool : null;
      const toolId = toolObj?._id || (typeof currentLesson.tool === "string" ? currentLesson.tool : "");

      // Check genuine completion status in MongoDB if user is logged in
      if (token) {
        try {
          const completedStatus = await LessonProgressService.isLessonCompleted(
            toolId,
            currentLesson._id,
            token
          );
          setIsCompleted(Boolean(completedStatus));
        } catch (err) {
          console.warn("Could not load completion status:", err);
          setIsCompleted(false);
        }
      } else {
        setIsCompleted(false);
      }

      // Fetch sibling lessons belonging to the same tool for Next / Previous navigation
      try {
        const allRes = await LessonService.getAllLessons();
        const allLessons: Lesson[] = allRes.data || [];
        
        const toolLessons = allLessons
          .filter((l) => {
            const lToolId = typeof l.tool === "object" ? l.tool?._id : l.tool;
            const lToolName = typeof l.tool === "object" ? l.tool?.name : "";
            return (
              (toolId && lToolId === toolId) ||
              (toolObj?.name && lToolName && lToolName.toLowerCase() === toolObj.name.toLowerCase())
            );
          })
          .sort((a, b) => a.lessonNumber - b.lessonNumber);

        setSiblingLessons(toolLessons.length > 0 ? toolLessons : allLessons);
      } catch (err) {
        console.warn("Could not load sibling lessons:", err);
      }
    } catch (err: any) {
      console.error("Failed to load lesson:", err);
      setError(
        err.response?.data?.message || "Failed to load lesson from database."
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!id) return;
    loadLessonData(id);
  }, [id, loadLessonData]);

  const handleMarkComplete = async () => {
    if (!lesson) return;
    if (!token) {
      alert("Please log in to record your learning progress.");
      return;
    }

    const toolObj = typeof lesson.tool === "object" ? lesson.tool : null;
    const toolId = toolObj?._id || (typeof lesson.tool === "string" ? lesson.tool : "");

    try {
      setMarkingComplete(true);
      await LessonProgressService.completeLesson(lesson._id, toolId, token);
      setIsCompleted(true);
    } catch (err) {
      console.error("Failed to save completion:", err);
      alert("Failed to record completion. Please check your network connection.");
    } finally {
      setMarkingComplete(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 text-[#00ff99] font-mono">
        <Loader2 className="animate-spin" size={32} />
        <p className="tracking-wider text-sm uppercase">Loading Lesson from MongoDB...</p>
      </div>
    );
  }

  if (error || !lesson) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 border border-red-500/40 bg-red-950/20 rounded-2xl text-center space-y-4">
        <AlertTriangle className="text-red-400 mx-auto" size={40} />
        <h2 className="text-xl font-bold font-mono text-white">Lesson Not Found</h2>
        <p className="text-sm text-slate-300">{error || "The requested lesson could not be loaded."}</p>
        <GlowButton
          variant="secondary"
          icon={<ArrowLeft size={16} />}
          onClick={() => navigate("/learn")}
        >
          Return to Learn OSINT
        </GlowButton>
      </div>
    );
  }

  const toolObj = typeof lesson.tool === "object" ? lesson.tool : null;
  const toolName = toolObj?.name || "General OSINT";
  const toolCategory = toolObj?.category || "OSINT";
  const categoryName = getLessonCategory(toolName, toolCategory, lesson.title);
  const categoryMeta = getCategoryMeta(categoryName);
  const toolIcon = toolObj?.icon || "BookOpen";

  // Sibling lesson navigation
  const currentIndex = siblingLessons.findIndex((l) => l._id === lesson._id);
  const prevLesson = currentIndex > 0 ? siblingLessons[currentIndex - 1] : null;
  const nextLesson =
    currentIndex >= 0 && currentIndex < siblingLessons.length - 1
      ? siblingLessons[currentIndex + 1]
      : null;

  const objectives = Array.isArray(lesson.objectives) ? lesson.objectives : [];
  const keyPoints = Array.isArray(lesson.keyPoints) ? lesson.keyPoints : [];

  return (
    <div className="space-y-8 pb-16 max-w-5xl mx-auto">
      {/* ============================================================
          TOP BREADCRUMB & BACK ACTION
      ============================================================ */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#00ff99]/20 pb-4">
        <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
          <Link
            to={`/learn?tool=${encodeURIComponent(toolName)}`}
            className="hover:text-[#00ff99] transition-colors flex items-center gap-1 text-slate-300 font-semibold"
          >
            <ArrowLeft size={14} /> Learn OSINT
          </Link>
          <span>/</span>
          <span className="text-[#7efeff]">{categoryMeta.shortName}</span>
          <span>/</span>
          <span className="text-[#00ff99]">{toolName}</span>
          <span>/</span>
          <span className="text-slate-200 truncate max-w-[220px]">
            Lesson {lesson.lessonNumber}: {lesson.title}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <GlowButton
            variant="ghost"
            icon={<ArrowLeft size={15} />}
            onClick={() => navigate(`/learn?tool=${encodeURIComponent(toolName)}`)}
            className="!py-1.5 !px-3 text-xs"
          >
            Back to {toolName} Lessons
          </GlowButton>
        </div>
      </div>

      {/* ============================================================
          LESSON HEADER BANNER & COMPLETION STATUS
      ============================================================ */}
      <GlassCard glow="emerald" className="p-6 sm:p-8 space-y-6 bg-[#021810]/90 border border-[#00ff99]/40">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="p-3.5 rounded-xl bg-[#00ff99]/15 border border-[#00ff99]/40 text-[#00ff99] flex-shrink-0 hidden sm:flex">
              <DynamicIcon name={toolIcon} size={28} />
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="px-2.5 py-1 rounded-md text-[11px] font-mono uppercase bg-[#00ff99]/15 border border-[#00ff99]/40 text-[#00ff99] font-bold">
                  TOOL: {toolName}
                </span>

                <span className={`px-2.5 py-1 rounded-md text-[11px] font-mono uppercase border ${categoryMeta.badgeClass}`}>
                  {categoryMeta.shortName}
                </span>

                <Badge variant="emerald">{lesson.difficulty || "Beginner"}</Badge>

                <span className="flex items-center gap-1 text-xs font-mono text-slate-400 bg-white/5 px-2 py-1 rounded-md border border-white/10">
                  <Clock size={13} className="text-[#7efeff]" />
                  {lesson.estimatedTime || 15} mins
                </span>

                {siblingLessons.length > 0 && (
                  <span className="text-[11px] font-mono text-slate-400 px-2 py-1 rounded bg-white/5 border border-white/10">
                    Lesson {currentIndex + 1} of {siblingLessons.length}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold font-mono text-white leading-tight">
                {lesson.title}
              </h1>

              {lesson.shortDescription && (
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-3xl">
                  {lesson.shortDescription}
                </p>
              )}
            </div>
          </div>

          {/* Explicit Mark as Complete / Completed status */}
          <div className="flex flex-col items-start sm:items-end gap-2.5 flex-shrink-0">
            {isCompleted ? (
              <span className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-mono text-xs font-bold bg-[#00ff99]/20 border border-[#00ff99]/50 text-[#00ff99] shadow-[0_0_15px_rgba(0,255,153,0.25)]">
                <CheckCircle size={16} />
                COMPLETED ✓
              </span>
            ) : (
              <div className="flex flex-col items-start sm:items-end gap-2">
                <span className="text-[11px] font-mono text-slate-400">
                  Status: <span className="text-amber-400 font-semibold">Not Completed</span>
                </span>
                <button
                  onClick={handleMarkComplete}
                  disabled={markingComplete}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-mono text-xs font-bold transition-all shadow-md bg-[#00ff99] hover:bg-[#00e68a] text-black hover:shadow-[0_0_20px_rgba(0,255,153,0.4)] cursor-pointer"
                >
                  <CheckCircle size={16} />
                  {markingComplete ? "Saving..." : "MARK AS COMPLETE"}
                </button>
              </div>
            )}
          </div>
        </div>
      </GlassCard>

      {/* ============================================================
          LEARNING OBJECTIVES
      ============================================================ */}
      {objectives.length > 0 && (
        <GlassCard className="p-6 space-y-4 border border-[#00ff99]/20">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-6 rounded-full bg-[#00ff99]" />
            <h3 className="text-lg font-mono font-bold text-[#00ff99] flex items-center gap-2">
              <Lightbulb size={18} />
              Learning Objectives
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {objectives.map((obj, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/5 text-xs text-slate-300 leading-relaxed hover:border-[#00ff99]/30 transition-all"
              >
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[#00ff99]/15 border border-[#00ff99]/40 text-[#00ff99] flex items-center justify-center font-mono text-[10px] font-bold mt-0.5">
                  {idx + 1}
                </span>
                <span>{obj}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* ============================================================
          MAIN LESSON CONTENT (HTML RENDERED)
      ============================================================ */}
      <GlassCard className="p-6 sm:p-8 space-y-6 border border-white/10">
        <div className="flex items-center gap-2 pb-4 border-b border-[#00ff99]/20">
          <div className="w-1.5 h-6 rounded-full bg-[#7efeff]" />
          <h3 className="text-lg font-mono font-bold text-white flex items-center gap-2">
            <BookOpen size={18} className="text-[#7efeff]" />
            Lesson Content & Theory
          </h3>
        </div>

        <div
          className="
            lesson-content
            text-slate-300
            text-sm
            sm:text-[15px]
            leading-7

            [&_h1]:text-2xl
            [&_h1]:font-bold
            [&_h1]:text-white
            [&_h1]:mt-8
            [&_h1]:mb-4
            [&_h1]:font-mono

            [&_h2]:text-xl
            [&_h2]:font-bold
            [&_h2]:text-[#00ff99]
            [&_h2]:mt-8
            [&_h2]:mb-4
            [&_h2]:pb-2
            [&_h2]:border-b
            [&_h2]:border-[#00ff99]/20
            [&_h2]:font-mono

            [&_h3]:text-lg
            [&_h3]:font-semibold
            [&_h3]:text-[#7efeff]
            [&_h3]:mt-7
            [&_h3]:mb-3
            [&_h3]:font-mono

            [&_h4]:text-base
            [&_h4]:font-semibold
            [&_h4]:text-white
            [&_h4]:mt-6
            [&_h4]:mb-2

            [&_p]:mb-5
            [&_p]:leading-8

            [&_strong]:text-white
            [&_strong]:font-semibold

            [&_em]:text-[#7efeff]

            [&_ul]:list-disc
            [&_ul]:pl-6
            [&_ul]:mb-5
            [&_ul]:space-y-2

            [&_ol]:list-decimal
            [&_ol]:pl-6
            [&_ol]:mb-5
            [&_ol]:space-y-2

            [&_li]:leading-7

            [&_blockquote]:border-l-2
            [&_blockquote]:border-[#00ff99]
            [&_blockquote]:pl-4
            [&_blockquote]:my-5
            [&_blockquote]:text-slate-400
            [&_blockquote]:italic

            [&_code]:text-[#00ff99]
            [&_code]:bg-black/60
            [&_code]:border
            [&_code]:border-[#00ff99]/20
            [&_code]:rounded
            [&_code]:px-1.5
            [&_code]:py-0.5
            [&_code]:font-mono
            [&_code]:text-xs

            [&_pre]:bg-black/90
            [&_pre]:border
            [&_pre]:border-[#00ff99]/20
            [&_pre]:rounded-xl
            [&_pre]:p-4
            [&_pre]:my-5
            [&_pre]:overflow-x-auto
            [&_pre]:text-[#00ff99]
            [&_pre]:font-mono
            [&_pre]:text-xs
            [&_pre]:leading-6
            [&_pre]:shadow-[inset_0_0_20px_rgba(0,255,153,0.04)]

            [&_pre_code]:bg-transparent
            [&_pre_code]:border-0
            [&_pre_code]:p-0
            [&_pre_code]:text-[#00ff99]

            [&_a]:text-[#7efeff]
            [&_a]:underline
            [&_a]:underline-offset-2
            [&_a]:hover:text-[#00ff99]

            [&_table]:w-full
            [&_table]:border-collapse
            [&_table]:my-6

            [&_th]:border
            [&_th]:border-white/10
            [&_th]:bg-[#00ff99]/10
            [&_th]:text-[#00ff99]
            [&_th]:p-3
            [&_th]:text-left
            [&_th]:font-mono
            [&_th]:text-xs

            [&_td]:border
            [&_td]:border-white/10
            [&_td]:p-3
            [&_td]:text-slate-300
            [&_td]:text-xs

            [&_hr]:border-white/10
            [&_hr]:my-8
          "
          dangerouslySetInnerHTML={{
            __html: lesson.content || "",
          }}
        />
      </GlassCard>

      {/* ============================================================
          KEY POINTS & TAKEAWAYS
      ============================================================ */}
      {keyPoints.length > 0 && (
        <GlassCard className="p-6 space-y-4 border border-[#7efeff]/20">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-6 rounded-full bg-[#7efeff]" />
            <h3 className="text-lg font-mono font-bold text-[#7efeff] flex items-center gap-2">
              <Shield size={18} />
              Important Takeaways & Key Concepts
            </h3>
          </div>

          <div className="space-y-2.5 pt-2">
            {keyPoints.map((point, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/5 text-xs text-slate-300 leading-relaxed font-mono"
              >
                <Check size={16} className="text-[#00ff99] flex-shrink-0 mt-0.5" />
                <span>{point}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* ============================================================
          PRACTICAL COMMAND EXAMPLE
      ============================================================ */}
      {lesson.example && (
        <GlassCard glow="emerald" className="p-6 space-y-3 bg-[#02180e]/80 border border-[#00ff99]/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-6 rounded-full bg-[#00ff99]" />
              <h3 className="text-lg font-mono font-bold text-[#00ff99] flex items-center gap-2">
                <Terminal size={18} />
                Practical Command Example
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-400">Terminal Command</span>
          </div>

          <pre className="bg-black/90 p-4 rounded-xl text-[#00ff99] overflow-x-auto border border-[#00ff99]/30 font-mono text-xs sm:text-sm leading-6 whitespace-pre-wrap">
            {lesson.example}
          </pre>
        </GlassCard>
      )}

      {/* ============================================================
          NEXT / PREVIOUS LESSON NAVIGATION & MARK AS COMPLETE
      ============================================================ */}
      <GlassCard className="p-6 border border-[#00ff99]/20 bg-[#052d1d]/40 flex flex-wrap items-center justify-between gap-4">
        <div>
          {prevLesson ? (
            <GlowButton
              variant="ghost"
              icon={<ChevronLeft size={16} />}
              onClick={() => navigate(`/learn/${prevLesson._id}`)}
            >
              Previous Lesson
            </GlowButton>
          ) : (
            <GlowButton
              variant="ghost"
              icon={<ArrowLeft size={16} />}
              onClick={() => navigate(`/learn?tool=${encodeURIComponent(toolName)}`)}
            >
              All {toolName} Lessons
            </GlowButton>
          )}
        </div>

        <div className="flex items-center gap-3">
          {isCompleted ? (
            <span className="px-4 py-2 rounded-xl font-mono text-xs font-bold bg-[#00ff99]/20 border border-[#00ff99]/50 text-[#00ff99] flex items-center gap-1.5 shadow-[0_0_12px_rgba(0,255,153,0.2)]">
              <CheckCircle size={15} />
              COMPLETED ✓
            </span>
          ) : (
            <button
              onClick={handleMarkComplete}
              disabled={markingComplete}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-mono text-xs font-bold transition-all shadow-md bg-[#00ff99] hover:bg-[#00e68a] text-black hover:shadow-[0_0_20px_rgba(0,255,153,0.4)] cursor-pointer"
            >
              <CheckCircle size={16} />
              {markingComplete ? "Saving..." : "MARK AS COMPLETE"}
            </button>
          )}

          {nextLesson && (
            <GlowButton
              variant="secondary"
              icon={<ChevronRight size={16} />}
              onClick={() => navigate(`/learn/${nextLesson._id}`)}
            >
              Next Lesson
            </GlowButton>
          )}
        </div>
      </GlassCard>
    </div>
  );
};

export default LessonDetail;
