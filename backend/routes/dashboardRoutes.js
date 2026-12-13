const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const {
    getDashboardOverviewEndpoint,
    getDashboardFindingsEndpoint,
    getDashboardRiskEndpoint,
    getDashboardAttackSurfaceEndpoint,
} = require("../controllers/intelligenceDashboardController");

router.get("/overview", protect, getDashboardOverviewEndpoint);
router.get("/findings", protect, getDashboardFindingsEndpoint);
router.get("/risk", protect, getDashboardRiskEndpoint);
router.get("/attack-surface", protect, getDashboardAttackSurfaceEndpoint);

module.exports = router;
