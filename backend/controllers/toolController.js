const Tool = require("../models/Tool");

// ==============================
// Get All Tools
// GET /api/tools
// ==============================
const getAllTools = async (req, res) => {
  try {
    const tools = await Tool.find().sort({ name: 1 });

    res.status(200).json({
      success: true,
      count: tools.length,
      data: tools,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Get Tool By ID
// GET /api/tools/:id
// ==============================
const getToolById = async (req, res) => {
  try {
    const tool = await Tool.findById(req.params.id);

    if (!tool) {
      return res.status(404).json({
        success: false,
        message: "Tool not found",
      });
    }

    res.status(200).json({
      success: true,
      data: tool,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Get Tools By Category
// GET /api/tools/category/:category
// ==============================
const getToolsByCategory = async (req, res) => {
  try {
    const tools = await Tool.find({
      category: req.params.category,
    }).sort({ name: 1 });

    res.status(200).json({
      success: true,
      count: tools.length,
      data: tools,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Search Tools
// GET /api/tools/search?q=
// ==============================
const searchTools = async (req, res) => {
  try {
    const rawKeyword = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!rawKeyword) {
      const tools = await Tool.find().sort({ name: 1 });
      return res.status(200).json({
        success: true,
        count: tools.length,
        data: tools,
      });
    }

    const keyword = rawKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const tools = await Tool.find({
      $or: [
        { name: { $regex: keyword, $options: "i" } },
        { category: { $regex: keyword, $options: "i" } },
        { shortDescription: { $regex: keyword, $options: "i" } },
        { tags: { $regex: keyword, $options: "i" } },
      ],
    });

    res.status(200).json({
      success: true,
      count: tools.length,
      data: tools,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Create Tool
// POST /api/tools
// ==============================
const createTool = async (req, res) => {
  try {
    const tool = await Tool.create(req.body);

    res.status(201).json({
      success: true,
      message: "Tool created successfully",
      data: tool,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Update Tool
// PUT /api/tools/:id
// ==============================
const updateTool = async (req, res) => {
  try {
    const tool = await Tool.findByIdAndUpdate(
      req.params.id,
      req.body,
      {
        new: true,
        runValidators: true,
      }
    );

    if (!tool) {
      return res.status(404).json({
        success: false,
        message: "Tool not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Tool updated successfully",
      data: tool,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ==============================
// Delete Tool
// DELETE /api/tools/:id
// ==============================
const deleteTool = async (req, res) => {
  try {
    const tool = await Tool.findByIdAndDelete(req.params.id);

    if (!tool) {
      return res.status(404).json({
        success: false,
        message: "Tool not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Tool deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
const Lesson = require("../models/Lesson");
const LessonProgress = require("../models/LessonProgress");

const getToolProgress = async (req, res) => {
  try {
    const [tools, lessonCounts, completedCounts] = await Promise.all([
      Tool.find().select("name").lean(),
      Lesson.aggregate([
        { $group: { _id: "$tool", count: { $sum: 1 } } },
      ]),
      LessonProgress.aggregate([
        { $match: { user: req.user._id, completed: true } },
        { $group: { _id: "$tool", count: { $sum: 1 } } },
      ]),
    ]);

    const totalMap = new Map(
      lessonCounts.filter((x) => x._id).map((x) => [x._id.toString(), x.count])
    );
    const completedMap = new Map(
      completedCounts.filter((x) => x._id).map((x) => [x._id.toString(), x.count])
    );

    const result = tools.map((tool) => {
      const id = tool._id.toString();
      const totalLessons = totalMap.get(id) || 0;
      const completedLessons = completedMap.get(id) || 0;
      return {
        toolId: tool._id,
        toolName: tool.name,
        totalLessons,
        completedLessons,
        progress:
          totalLessons === 0
            ? 0
            : Math.round((completedLessons / totalLessons) * 100),
      };
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  getAllTools,
  getToolById,
  getToolsByCategory,
  searchTools,
  createTool,
  updateTool,
  deleteTool,
  getToolProgress,
};