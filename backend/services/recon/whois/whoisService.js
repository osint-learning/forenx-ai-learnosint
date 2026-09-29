const whoisRaw = require("whois");
const whoisJson = require("whois-json");
const { parseWhois, parseRawWhoisText, cleanParsedWhois } = require("./whoisParser");
const { formatWhois } = require("./whoisFormatter");

/**
 * Raw WHOIS lookup helper returning a Promise with raw CLI/terminal text
 */
function rawWhoisLookup(domain, options = {}) {
    return new Promise((resolve, reject) => {
        const defaultOptions = {
            follow: 2,
            timeout: 10000,
            ...options,
        };

        whoisRaw.lookup(domain, defaultOptions, (err, data) => {
            if (err) {
                return reject(err);
            }
            resolve(data || "");
        });
    });
}

/**
 * Perform real WHOIS query and return both raw CLI text and structured representations.
 */
async function getWhois(domain) {
    // Remove protocol and trailing paths if present
    const cleanDomain = String(domain || "")
        .replace(/^https?:\/\//i, "")
        .replace(/^www\./i, "")
        .split("/")[0]
        .trim();

    if (!cleanDomain) {
        return {
            success: false,
            tool: "whois",
            command: "whois",
            target: "",
            domain: "",
            stdout: "",
            stderr: "Domain is required for WHOIS lookup",
            exitCode: 1,
            timedOut: false,
            rawOutput: "Domain is required for WHOIS lookup",
            error: "Domain is required for WHOIS lookup",
        };
    }

    let rawText = "";
    let jsonData = {};
    let timedOut = false;

    // 1. Attempt raw CLI port 43 lookup first (closest to real CLI output)
    try {
        rawText = await rawWhoisLookup(cleanDomain, { follow: 2, timeout: 12000 });
    } catch (err) {
        if (err.code === "ETIMEDOUT" || err.message?.toLowerCase().includes("timeout")) {
            timedOut = true;
        }
    }

    // 2. Attempt whois-json to enrich or fallback if raw text was not obtained
    try {
        const jsonRes = await whoisJson(cleanDomain);
        if (jsonRes && typeof jsonRes === "object") {
            jsonData = jsonRes;
        }
    } catch (err) {
        // Fallback to text parsing only
    }

    // If raw text was retrieved, parse it into structured form
    const parsedFromText = rawText ? parseRawWhoisText(rawText) : {};

    // Combine raw and json attributes
    const mergedData = {
        ...jsonData,
        ...parsedFromText,
    };

    // If rawText wasn't available from socket, synthesize readable CLI output from JSON
    if (!rawText && Object.keys(jsonData).length > 0) {
        const lines = [`% WHOIS query results for ${cleanDomain}`];
        for (const [k, v] of Object.entries(jsonData)) {
            if (v && typeof v === "string") {
                lines.push(`${k}: ${v}`);
            } else if (Array.isArray(v)) {
                for (const item of v) lines.push(`${k}: ${item}`);
            }
        }
        rawText = lines.join("\n");
    }

    if (!rawText && Object.keys(jsonData).length === 0) {
        return {
            success: false,
            tool: "whois",
            command: `whois ${cleanDomain}`,
            target: cleanDomain,
            domain: cleanDomain,
            stdout: "",
            stderr: timedOut ? "WHOIS lookup timed out." : "Unable to retrieve WHOIS record.",
            exitCode: 1,
            timedOut,
            rawOutput: timedOut ? "WHOIS lookup timed out." : "Unable to retrieve WHOIS record.",
            error: timedOut ? "WHOIS lookup timed out." : "Unable to retrieve WHOIS record.",
        };
    }

    // Cleaned representation ignoring empty fields (Section 4)
    const cleanParsed = cleanParsedWhois(mergedData);

    // Legacy formatted representation for existing UI / test compatibility
    const legacyFormatted = formatWhois(mergedData);

    return {
        success: true,
        tool: "whois",
        command: `whois ${cleanDomain}`,
        target: cleanDomain,
        domain: cleanDomain,
        stdout: rawText,
        stderr: "",
        exitCode: 0,
        timedOut: false,
        rawOutput: rawText,
        parsed: cleanParsed,
        whois: legacyFormatted,
    };
}

module.exports = {
    getWhois,
    rawWhoisLookup,
};