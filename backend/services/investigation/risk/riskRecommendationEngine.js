function generateRiskRecommendations(finding = {}, riskCategory = "Informational") {
    const text = `${finding.title || ""} ${finding.category || ""} ${finding.description || ""}`.toLowerCase();

    if (riskCategory === "Insufficient Evidence") {
        return [
            "Collect concrete HTTP, DNS, or TLS evidence before assigning risk.",
            "Verify whether the observation is reproducible across independent sources.",
        ];
    }

    if (text.includes("content-security-policy") || text.includes("csp")) {
        return [
            "Review application script, style, and frame resource-loading requirements.",
            "Develop a restrictive Content-Security-Policy (CSP) header.",
            "Test the policy in Report-Only mode before enforcing.",
        ];
    }

    if (text.includes("strict-transport-security") || text.includes("hsts")) {
        return [
            "Configure Strict-Transport-Security with an appropriate max-age (e.g., >= 31536000) and includeSubDomains where supported.",
            "Verify all subdomains support HTTPS before enabling includeSubDomains.",
        ];
    }

    if (text.includes("ssl") || text.includes("tls") || text.includes("certificate")) {
        if (text.includes("expir")) {
            return [
                "Verify certificate renewal status with the certificate authority or hosting provider.",
                "Plan certificate renewal well before expiration to avoid service disruption.",
            ];
        }
        return [
            "Review supported TLS protocol versions and cipher suites.",
            "Disable deprecated TLS configurations and verify hostname SAN coverage.",
        ];
    }

    if (text.includes("spf") || text.includes("dmarc") || text.includes("dns") || text.includes("caa")) {
        return [
            "Review authoritative DNS records (SPF, DMARC, CAA, NS, MX) for completeness and accuracy.",
            "Verify alignment between SPF/DMARC policies and authorized mail senders.",
        ];
    }

    if (text.includes("technology") || text.includes("detected") || text.includes("version")) {
        return [
            "Verify the detected technology and exposed version against vendor release notes.",
            "Check whether public version disclosure in HTTP headers or meta tags can be minimized.",
            "Avoid assuming a vulnerability exists solely from passive technology detection.",
        ];
    }

    if (text.includes("header") || text.includes("x-frame-options") || text.includes("x-content-type")) {
        return [
            "Review missing or weak HTTP security headers against application requirements.",
            "Deploy defensive headers consistently across edge/CDN and origin servers.",
        ];
    }

    return [
        "Review the supporting evidence and correlated entities for operational context.",
        "Validate exposure through authorized, targeted verification if needed.",
    ];
}

module.exports = {
    generateRiskRecommendations,
};
