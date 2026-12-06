const EXPOSURE_LEVELS = {
    DIRECT_INTERNET: { label: "Internet-facing (Direct)", score: 90 },
    PUBLIC_LIMITED: { label: "Publicly observable (Limited)", score: 65 },
    CONDITIONAL: { label: "Indirect / Conditional", score: 40 },
    INTERNAL_UNKNOWN: { label: "Internal / Unknown", score: 20 },
};

function evaluateExposure(finding = {}, relatedEntities = []) {
    const text = `${finding.title || ""} ${finding.category || ""} ${finding.description || ""} ${finding.sourceModule || ""}`.toLowerCase();
    const hasPublicIpOrUrl = relatedEntities.some((e) => e.type === "IPv4" || e.type === "IPv6" || e.type === "URL");

    if (
        text.includes("ssl") ||
        text.includes("tls") ||
        text.includes("certificate") ||
        text.includes("hsts") ||
        text.includes("content-security-policy") ||
        text.includes("csp") ||
        text.includes("x-frame-options") ||
        text.includes("http") ||
        text.includes("exposed")
    ) {
        return EXPOSURE_LEVELS.DIRECT_INTERNET;
    }

    if (
        text.includes("dns") ||
        text.includes("spf") ||
        text.includes("dmarc") ||
        text.includes("mx") ||
        text.includes("whois") ||
        text.includes("robots") ||
        text.includes("technology") ||
        text.includes("header") ||
        hasPublicIpOrUrl
    ) {
        return EXPOSURE_LEVELS.PUBLIC_LIMITED;
    }

    if (text.includes("metadata") || text.includes("generator") || text.includes("conditional")) {
        return EXPOSURE_LEVELS.CONDITIONAL;
    }

    return EXPOSURE_LEVELS.INTERNAL_UNKNOWN;
}

module.exports = {
    EXPOSURE_LEVELS,
    evaluateExposure,
};
