const User = require("../models/User");
const asyncHandler = require("express-async-handler");

const LessonProgress = require("../models/LessonProgress");

// =====================================
// Check single lesson completion
// GET /api/lesson-progress/check/:lessonId
// =====================================
const checkLessonCompleted = asyncHandler(async (req, res) => {
  const lessonId = req.params.lessonId;

  // 1. Check LessonProgress collection
  const progress = await LessonProgress.findOne({
    user: req.user._id,
    lesson: lessonId,
    completed: true,
  });

  // 2. Check User.completedLessons array as fallback
  const user = await User.findOne({
    _id: req.user._id,
    completedLessons: lessonId,
  });

  const isCompleted = Boolean(progress || user);

  res.json({
    success: true,
    completed: isCompleted,
    completedAt: progress?.completedAt || null,
  });
});

// =====================================
// Get all completed lesson IDs for user
// GET /api/lesson-progress/user/all
// =====================================
const getUserAllCompletedLessons = asyncHandler(async (req, res) => {
  const progressRecords = await LessonProgress.find({
    user: req.user._id,
    completed: true,
  }).select("lesson tool completedAt");

  const user = await User.findById(req.user._id).select("completedLessons");

  const lessonIdSet = new Set();

  (progressRecords || []).forEach((p) => {
    if (p.lesson) {
      lessonIdSet.add(p.lesson.toString());
    }
  });

  (user?.completedLessons || []).forEach((lId) => {
    if (lId) {
      lessonIdSet.add(lId.toString());
    }
  });

  res.json({
    success: true,
    completedLessonIds: Array.from(lessonIdSet),
  });
});

// =====================================
// GET Progress for a Tool
// GET /api/lesson-progress/:toolId
// =====================================

const getLessonProgress = asyncHandler(async (req, res) => {
  const query = {
    user: req.user._id,
    completed: true,
  };

  if (
    req.params.toolId &&
    req.params.toolId !== "all" &&
    req.params.toolId !== "undefined"
  ) {
    query.tool = req.params.toolId;
  }

  const progress = await LessonProgress.find(query);

  res.json({
    success: true,
    data: progress,
  });
});

// =====================================
// Mark Lesson Complete
// POST /api/lesson-progress/:lessonId
// =====================================

const completeLesson = asyncHandler(async (req, res) => {
  const progress = await LessonProgress.findOneAndUpdate(
    {
      user: req.user._id,
      lesson: req.params.lessonId,
    },
    {
      user: req.user._id,
      tool: req.body.toolId || undefined,
      lesson: req.params.lessonId,
      completed: true,
      completedAt: new Date(),
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  );

  // Synchronize User model completedLessons array
  await User.findByIdAndUpdate(req.user._id, {
    $addToSet: { completedLessons: req.params.lessonId },
  });

  res.json({
    success: true,
    message: "Lesson marked as completed.",
    data: progress,
  });
});

module.exports = {
  checkLessonCompleted,
  getUserAllCompletedLessons,
  getLessonProgress,
  completeLesson,
};