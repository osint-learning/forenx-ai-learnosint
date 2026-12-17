require("dotenv").config();

const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const dns = require("dns");
const { attachTerminalWebSocketServer } = require("./services/terminal/terminalWsServer");
const adminRoutes = require("./routes/adminRoutes");
const toolRoutes = require("./routes/toolRoutes");
const lessonRoutes = require("./routes/lessonRoutes");
const userRoutes = require("./routes/userRoutes");
const connectDB = require("./config/db");
const quizRoutes = require("./routes/quizRoutes");
const lessonProgressRoutes = require("./routes/lessonProgressRoutes");
const investigationRoutes = require("./routes/investigationRoutes");

const metadataRoutes = require("./routes/metadataRoutes");
const labRoutes = require("./routes/labRoutes");
// Fix MongoDB Atlas DNS resolution
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const app = express();

// Connect Database
connectDB();

// Security Middleware
app.use(helmet());

const allowedOrigins = [
    process.env.CLIENT_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:5175",
    "http://127.0.0.1:5175",
].filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            if (allowedOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
                return callback(null, true);
            }
            return callback(new Error("Not allowed by CORS"));
        },
        credentials: true,
    })
);

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(morgan("dev"));

// Routes
app.use("/api", require("./routes"));
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/recon", require("./routes/reconRoutes"));
app.use("/api/investigations", investigationRoutes);
app.use("/api/intelligence", require("./routes/intelligenceRoutes"));
app.use("/api/dashboard", require("./routes/dashboardRoutes"));
app.use("/api/ai", require("./routes/aiRoutes"));
app.use("/api/admin", adminRoutes);
app.use("/api/tools", toolRoutes);
app.use("/api/lessons", lessonRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/lesson-progress", lessonProgressRoutes);
app.use("/api/metadata", metadataRoutes);
app.use("/api/labs", labRoutes);
app.use("/api/user", userRoutes);
// Root Route
app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Welcome to ForenX AI LearnOSINT API",
    });
});

// 404 Handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API Route Not Found",
    });
});

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);
attachTerminalWebSocketServer(server);

server.listen(PORT, () => {
    console.log("=================================");
    console.log(`🚀 Server Running on Port ${PORT}`);
    console.log(`🌐 http://localhost:${PORT}`);
    console.log("=================================");
});
