const express = require("express");
const router = express.Router();

const { protect } = require("../middleware/authMiddleware");
const {
    metadataScan,
} = require("../controllers/metadataController");

router.post("/scan", protect, metadataScan);

module.exports = router;