const express = require("express");

const {
  checkLessonCompleted,
  getUserAllCompletedLessons,
  getLessonProgress,
  completeLesson,
} = require("../controllers/lessonProgressController");

const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

// Specific routes first before parameterized :toolId
router.get("/check/:lessonId", protect, checkLessonCompleted);
router.get("/user/all", protect, getUserAllCompletedLessons);

// Get all completed lessons for a tool
router.get("/:toolId", protect, getLessonProgress);

// Mark a lesson as complete
router.post("/:lessonId", protect, completeLesson);

module.exports = router;