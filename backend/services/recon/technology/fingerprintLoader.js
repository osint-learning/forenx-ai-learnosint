const fs = require("fs");
const path = require("path");

const fingerprintDir = path.join(__dirname, "fingerprints");
let cachedFingerprints = null;

const loadFingerprints = ({ forceReload = false } = {}) => {
    if (cachedFingerprints && !forceReload) {
        return cachedFingerprints;
    }

    const fingerprints = [];
    const files = fs.readdirSync(fingerprintDir).sort();

    for (const file of files) {
        if (!file.endsWith(".json")) {
            continue;
        }

        const filePath = path.join(fingerprintDir, file);
        try {
            const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
            if (Array.isArray(data)) {
                for (const entry of data) {
                    if (entry && typeof entry.name === "string" && typeof entry.type === "string") {
                        fingerprints.push(entry);
                    }
                }
            }
        } catch (err) {
            console.error(`Failed to load ${file}:`, err.message);
        }
    }

    cachedFingerprints = fingerprints;
    return fingerprints;
};

const clearFingerprintCache = () => {
    cachedFingerprints = null;
};

module.exports = {
    loadFingerprints,
    clearFingerprintCache,
};
