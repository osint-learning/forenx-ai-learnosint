/**
 * Idempotent Database Migration: Real OSINT Tool & Command Authenticity
 * Updates existing Tool, Lab, Lesson, and Quiz documents in-place without
 * deleting user accounts, lab progress, lesson completions, or quiz history.
 */

const mongoose = require("mongoose");
const dotenv = require("dotenv");
const dns = require("dns");
const path = require("path");

dns.setServers(["8.8.8.8", "1.1.1.1"]);

dotenv.config({ path: path.join(__dirname, "../.env") });

const Tool = require("../models/Tool");
const Lab = require("../models/Lab");
const Lesson = require("../models/Lesson");
const Quiz = require("../models/Quiz");

async function runMigration() {
    if (!process.env.MONGO_URI) {
        console.error("MONGO_URI is not configured in backend/.env");
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connected to MongoDB for idempotent OSINT authenticity migration.");

    // 1. Update DuckDuckGo Tool document in-place
    const ddgToolRes = await Tool.updateOne(
        { name: "DuckDuckGo" },
        {
            $set: {
                syntax: "ddgr [OPTIONS] <query>",
                installation: "pip install ddgr (or sudo apt install -y ddgr on Debian/Ubuntu)",
                commands: [
                    { title: "Basic Search", command: "ddgr example.com", explanation: "Search DuckDuckGo from the Linux terminal using ddgr" },
                    { title: "Limit Results", command: "ddgr -n 5 example.com", explanation: "Limit DuckDuckGo CLI output to 5 search results" },
                    { title: "JSON Output", command: "ddgr --json example.com", explanation: "Return DuckDuckGo search results in structured JSON format" },
                ],
                examples: [
                    { title: "Search Domain", command: "ddgr example.com", output: "Ranked DuckDuckGo search results with titles, URLs, and abstracts" },
                    { title: "JSON Search", command: "ddgr -n 5 --json example.com", output: "JSON array of DuckDuckGo search results" },
                ],
            },
        }
    );
    console.log("Tool 'DuckDuckGo' updated:", ddgToolRes.modifiedCount);

    // 2. Update DuckDuckGo Practice Lab in-place (preserves _id & LabProgress)
    const ddgLab = await Lab.findOne({ $or: [{ requiredCommand: "duckduckgo" }, { requiredCommand: "ddgr" }, { toolName: "DuckDuckGo" }] });
    if (ddgLab) {
        ddgLab.requiredCommand = "ddgr";
        if (Array.isArray(ddgLab.objectives) && ddgLab.objectives[0]?.type === "command") {
            ddgLab.objectives[0].expectedField = "ddgr";
            ddgLab.objectives[0].question = "Execute DuckDuckGo CLI search (ddgr) for the target domain.";
        }
        ddgLab.hints = ["Run 'ddgr example.com' (or 'ddgr -n 5 example.com')", "Check the search results returned by ddgr."];
        await ddgLab.save();
        console.log("Lab 'DuckDuckGo' migrated to requiredCommand='ddgr'.");
    }

    // 3. Update Lessons in-place for DuckDuckGo, DNSDumpster, Wappalyzer
    const lessonUpdates = [
        { toolName: "DuckDuckGo", file: "../lessons/duckduckgo" },
        { toolName: "DNSDumpster", file: "../lessons/dnsdumpster" },
        { toolName: "Wappalyzer", file: "../lessons/wappalyzer" },
    ];

    for (const item of lessonUpdates) {
        const toolDoc = await Tool.findOne({ name: item.toolName });
        if (!toolDoc) continue;
        const lessonData = require(item.file);
        for (const l of lessonData) {
            await Lesson.updateOne(
                { tool: toolDoc._id, order: l.order || l.lessonNumber },
                {
                    $set: {
                        title: l.title,
                        shortDescription: l.shortDescription,
                        content: l.content,
                        example: l.example,
                        objectives: l.objectives,
                        keyPoints: l.keyPoints,
                    },
                }
            );
        }
        console.log(`Lessons updated in-place for ${item.toolName}.`);
    }

    // 4. Update DuckDuckGo Quiz Q2 in-place
    const ddgTool = await Tool.findOne({ name: "DuckDuckGo" });
    if (ddgTool) {
        const ddgQuizData = require("../data/quizzes/duckduckgo");
        const q2 = ddgQuizData.find((q) => q.order === 2);
        if (q2) {
            await Quiz.updateOne(
                { tool: ddgTool._id, order: 2 },
                {
                    $set: {
                        question: q2.question,
                        options: q2.options,
                        correctAnswerIndex: q2.correctAnswerIndex,
                        explanation: q2.explanation,
                    },
                }
            );
            console.log("Quiz 'DuckDuckGo' Q2 updated in-place.");
        }
    }

    await mongoose.disconnect();
    console.log("Idempotent migration completed cleanly.");
}

if (require.main === module) {
    runMigration().catch((err) => {
        console.error("Migration error:", err);
        process.exit(1);
    });
}

module.exports = { runMigration };
