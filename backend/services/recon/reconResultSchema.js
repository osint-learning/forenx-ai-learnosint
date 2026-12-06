const crypto = require("crypto");

/**
 * Classify a network/execution error message or code into a clean category.
 */
function classifyErrorType(errOrMsg) {
    const msg = String(errOrMsg?.code || errOrMsg?.message || errOrMsg || "").toLowerCase();
    if (!msg) return null;
    if (msg.includes("enotfound") || msg.includes("eai_again") || msg.includes("nxdomain") || msg.includes("dns")) {
        return "DNS_ERROR";
    }
    if (msg.includes("timeout") || msg.includes("etimedout") || msg.includes("econnaborted")) {
        return "TIMEOUT";
    }
    if (
        msg.includes("econnrefused") ||
        msg.includes("econnreset") ||
        msg.includes("ehostunreach") ||
        msg.includes("enetunreach") ||
        msg.includes("socket")
    ) {
        return "CONNECTION_ERROR";
    }
    if (msg.includes("http") || msg.includes("status")) {
        return "HTTP_ERROR";
    }
    if (msg.includes("blocked") || msg.includes("invalid") || msg.includes("unsupported protocol")) {
        return "VALIDATION_ERROR";
    }
    if (msg.includes("json") || msg.includes("parse") || msg.includes("html")) {
        return "PARSE_ERROR";
    }
    return "EXECUTION_ERROR";
}

/**
 * Create a standardized finding object used across Recon Engine modules.
 */
function createFinding({
    id,
    category,
    title,
    description,
    severity = "Info",
    affectedAsset = "",
    evidence = "",
    detectedMethod = "",
    sourceModule,
    confidence = "Confirmed",
    recommendation = "",
    impact = "",
    nextStep = "",
}) {
    return {
        id:
            id ||
            `${(sourceModule || "recon").toLowerCase().replace(/\s+/g, "-")}-${crypto
                .createHash("sha1")
                .update(`${category}:${title}:${affectedAsset}:${evidence}`)
                .digest("hex")
                .slice(0, 8)}`,
        category: category || "General",
        title: title || "Observation",
        description: description || "",
        severity,
        affectedAsset,
        evidence,
        detectedMethod: detectedMethod || sourceModule || "Automated Check",
        sourceModule: sourceModule || "Recon Engine",
        confidence,
        observedAt: new Date().toISOString(),
        recommendation,
        ...(impact ? { impact } : {}),
        ...(nextStep ? { nextStep } : {}),
    };
}

/**
 * Create a standardized Recon module envelope while allowing backward-compatible
 * top-level properties to be merged alongside it.
 */
function createModuleResult({
    module,
    success = true,
    status = null,
    target = "",
    duration = 0,
    data = {},
    findings = [],
    errors = [],
    summary = null,
}) {
    return {
        module,
        success,
        ...(status ? { status } : {}),
        target,
        scannedAt: new Date().toISOString(),
        duration,
        data,
        findings,
        errors,
        ...(summary ? { summary } : {}),
    };
}

module.exports = {
    classifyErrorType,
    createFinding,
    createModuleResult,
};
