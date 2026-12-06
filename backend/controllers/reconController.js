const asyncHandler = require("express-async-handler");
const { getSecurityHeaders } = require("../services/recon/headerService");
const { getSSLInfo } = require("../services/recon/sslService");
const { getRobotsInfo } = require("../services/recon/robotsService");
const { fullScan } = require("../services/recon/scanManager");
const { getUserScanHistory } = require("../services/recon/scanHistoryService");
const {
    getDomainInfo,
    getWebsiteInfo,
} = require("../services/reconService");
const { getAllToolsStatus } = require("../services/toolRunner/toolRunner");
const { validateTerminalCommand } = require("../services/terminal/commandValidator");
const { executeValidatedCommand } = require("../services/terminal/executionAdapter");
const { getAllRegisteredTools } = require("../services/osintToolRegistry");

const domainLookup = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required",
        });
    }

    try {
        const data = await getDomainInfo(domain);
        res.json({ success: true, data });
    } catch (err) {
        res.status(400).json({ success: false, message: err.message });
    }
});

const websiteLookup = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required",
        });
    }

    const data = await getWebsiteInfo(domain);

    res.json({
        success: true,
        data,
    });
});

const headerScan = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required",
        });
    }

    const data = await getSecurityHeaders(domain);

    res.json({
        success: true,
        data,
    });
});

const sslScan = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required",
        });
    }

    const data = await getSSLInfo(domain);

    res.json({
        success: true,
        data,
    });
});

const robotsScan = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required",
        });
    }

    const data = await getRobotsInfo(domain);

    res.json({
        success: true,
        data,
    });
});

const fullReconScan = asyncHandler(async (req, res) => {
    const { domain } = req.body;

    if (!domain) {
        return res.status(400).json({
            success: false,
            message: "Domain is required"
        });
    }

    try {
        const data = await fullScan(domain, req.user?._id);
        res.json({
            success: true,
            data
        });
    } catch (err) {
        res.status(400).json({
            success: false,
            message: err.message || "Invalid target or scan failed"
        });
    }
});

const getReconHistory = asyncHandler(async (req, res) => {
    const target = req.query.target ? String(req.query.target) : null;
    const history = getUserScanHistory(req.user?._id, target);
    res.json({
        success: true,
        count: history.length,
        data: history,
    });
});

const terminalCommand = asyncHandler(async (req, res) => {
    const { command, practiceTool, labId } = req.body;

    const validation = validateTerminalCommand(command, practiceTool);
    if (!validation.valid) {
        return res.status(validation.statusCode || 400).json({
            success: false,
            message: validation.message,
            ...(validation.extra || {}),
        });
    }

    const result = await executeValidatedCommand(validation, {
        practiceTool,
        labId,
        userId: req.user?._id,
    });

    if (!result.ok) {
        return res.status(result.httpStatus || 500).json({
            success: false,
            message: result.message,
            ...(result.data ? { data: result.data } : {}),
        });
    }

    res.json({
        success: true,
        command: validation.action,
        target: result.isUtility || validation.isHelpFlag ? "" : validation.target,
        practiceTool: practiceTool || null,
        labId: labId || null,
        data: result.data,
        timestamp: new Date().toISOString(),
    });
});

const getPracticeToolsStatus = asyncHandler(async (req, res) => {
    const statusData = getAllToolsStatus();
    res.json({
        success: true,
        data: statusData,
    });
});

const getToolRegistry = asyncHandler(async (req, res) => {
    const tools = getAllRegisteredTools();
    res.json({
        success: true,
        count: tools.length,
        data: tools,
    });
});

module.exports = {
    getPracticeToolsStatus,
    getToolRegistry,
    domainLookup,
    websiteLookup,
    headerScan,
    sslScan,
    robotsScan,
    fullReconScan,
    getReconHistory,
    terminalCommand
};
