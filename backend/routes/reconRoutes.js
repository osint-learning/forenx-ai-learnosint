const express = require("express");

const router = express.Router();

const {
    domainLookup,
    websiteLookup,
    headerScan,
    sslScan,
    robotsScan,
    fullReconScan,
    getReconHistory,
    terminalCommand,
    getPracticeToolsStatus,
    getToolRegistry,
} = require("../controllers/reconController");
const {
    protect,
} = require("../middleware/authMiddleware");
const { technologyScan } = require("../controllers/technologyController");
const { metadataScan } = require("../controllers/metadataController");
const { whoisScan } = require("../controllers/whoisController");

router.post("/domain", protect, domainLookup);
router.post("/website", protect, websiteLookup);
router.post("/headers", protect, headerScan);
router.post("/ssl", protect, sslScan);
router.post("/robots", protect, robotsScan);
router.post("/technology", protect, technologyScan);
router.post("/metadata", protect, metadataScan);
router.post("/whois", protect, whoisScan);
router.post("/fullscan", protect, fullReconScan);
router.get("/history", protect, getReconHistory);
router.post("/terminal", protect, terminalCommand);
router.get("/tools/status", protect, getPracticeToolsStatus);
router.get("/tools/registry", protect, getToolRegistry);

module.exports = router;
