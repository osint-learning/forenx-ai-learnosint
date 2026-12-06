const SEVERITY_SCORES = {
    Critical: 100,
    High: 80,
    Medium: 60,
    Low: 30,
    Informational: 10,
    Info: 10,
};

function normalizeSeverityLabel(rawSeverity, finding = {}) {
    const title = String(finding.title || "").toLowerCase();
    const category = String(finding.category || "").toLowerCase();

    // Informational observations (e.g., technology fingerprinting or DNS resolution mapping) must not be inflated
    if (
        category.includes("technology fingerprinting") ||
        title.includes("domain infrastructure") ||
        title.includes("dns delegation") ||
        title.includes("multi-hostname ssl certificate") ||
        title.includes("correlated web technology")
    ) {
        return "Informational";
    }

    const s = String(rawSeverity || "").trim().toLowerCase();
    if (s === "critical") return "Critical";
    if (s === "high") return "High";
    if (s === "medium") return "Medium";
    if (s === "low") return "Low";
    if (s === "info" || s === "informational") return "Informational";
    return "Informational";
}

function evaluateSeverity(finding = {}, customScale = SEVERITY_SCORES) {
    const label = normalizeSeverityLabel(finding.severity, finding);
    const score = Number(customScale[label] ?? SEVERITY_SCORES[label] ?? 10);
    return {
        label,
        score,
        isInformational: label === "Informational",
    };
}

module.exports = {
    SEVERITY_SCORES,
    normalizeSeverityLabel,
    evaluateSeverity,
};
