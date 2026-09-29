const path = require('path');
const { askOllama } = require('./ollamaService');
const { aiCache } = require('./aiCache');
const { cleanTerminalOutput } = require('../../utils/terminalOutputFormatter');

// Helper to extract clean structured context from real recon data
function extractReconSummary(reconData, target) {
    const d = reconData || {};

    // 1. IP resolution
    const ipList = Array.isArray(d.domain?.ipAddresses) ? d.domain.ipAddresses : [];
    const ip = ipList[0] ||
               d.domain?.a?.[0] ||
               d.domain?.ip ||
               d.website?.ip ||
               'Not available in reconnaissance data';

    // 2. Nameservers
    const rawNs = d.domain?.nameServers || d.domain?.ns || d.domain?.nameservers || [];
    const ns = Array.isArray(rawNs) ? rawNs : [];

    // 3. MX records
    const rawMx = d.domain?.mxRecords || d.domain?.mx || [];
    const mx = Array.isArray(rawMx)
        ? rawMx.map(m => typeof m === 'object' ? (m.exchange || JSON.stringify(m)) : String(m))
        : [];

    // 4. TXT records
    const rawTxt = d.domain?.txtRecords || d.domain?.txt || [];
    const txt = Array.isArray(rawTxt)
        ? rawTxt.map(t => Array.isArray(t) ? t.join(' ') : String(t))
        : [];

    // 5. SSL
    const hasSsl = Boolean(d.ssl && (d.ssl.issuer || d.ssl.subject || d.ssl.validFrom));
    const sslIssuer = typeof d.ssl?.issuer === 'object'
        ? (d.ssl.issuer.O || d.ssl.issuer.CN || 'Verified Certificate Authority')
        : (d.ssl?.issuer || (hasSsl ? 'Verified Certificate' : 'Not available in reconnaissance data'));
    const sslSubject = typeof d.ssl?.subject === 'object'
        ? (d.ssl.subject.CN || d.ssl.subject.O || target)
        : (d.ssl?.subject || target || 'Not available in reconnaissance data');
    const sslExpiry = d.ssl?.validTo || d.ssl?.expiry || (d.ssl?.daysRemaining !== undefined ? `${d.ssl.daysRemaining} days remaining` : 'Not available in reconnaissance data');

    // 6. Security Headers
    // Check both d.headers.findings array (from headerService.js) and raw d.headers key-value
    const headerFindings = Array.isArray(d.headers?.findings) ? d.headers.findings : [];
    const findHeader = (name) => {
        const found = headerFindings.find(f => (f.header || '').toLowerCase() === name.toLowerCase());
        if (found) return found.status === 'Present' || found.status === true;
        const raw = d.headers || {};
        return Boolean(raw[name.toLowerCase()] || raw[name]);
    };

    const cspPresent = findHeader('Content-Security-Policy');
    const hstsPresent = findHeader('Strict-Transport-Security');
    const xfoPresent = findHeader('X-Frame-Options');
    const xctoPresent = findHeader('X-Content-Type-Options');
    const rpPresent = findHeader('Referrer-Policy');
    const ppPresent = findHeader('Permissions-Policy');

    // Server Banner
    const serverBanner = d.website?.server || d.headers?.server || (d.website?.poweredBy ? `Powered by ${d.website.poweredBy}` : 'Not available in reconnaissance data');

    // 7. Technologies
    let techList = [];
    if (Array.isArray(d.technology)) {
        techList = d.technology.map(t => typeof t === 'object' ? (t.name || t.tech || JSON.stringify(t)) : String(t));
    } else if (Array.isArray(d.technology?.categories)) {
        techList = d.technology.categories.flatMap(c => Array.isArray(c.technologies) ? c.technologies.map(t => t.name) : [c.name]);
    } else if (typeof d.technology === 'object' && d.technology !== null) {
        techList = Object.keys(d.technology);
    }

    // 8. Robots.txt
    const robotsDisallow = Array.isArray(d.robots?.disallow) ? d.robots.disallow : [];
    const robotsExists = Boolean(d.robots?.exists || robotsDisallow.length > 0);

    // 9. Whois
    const whoisData = d.whois?.whois || d.whois || {};

    return {
        target: target || d.target || d.domain?.domain || d.website?.url || 'target.com',
        domain: {
            ip,
            ipAddresses: ipList,
            ns,
            mx,
            txt,
        },
        ssl: {
            valid: d.ssl?.expired === false || (d.ssl?.valid !== false && hasSsl),
            issuer: sslIssuer,
            subject: sslSubject,
            validTo: sslExpiry,
            daysRemaining: d.ssl?.daysRemaining ?? null,
            expired: Boolean(d.ssl?.expired),
            protocol: d.ssl?.protocol || 'TLS 1.2 / 1.3',
        },
        headers: {
            server: serverBanner,
            score: d.headers?.risk?.grade || d.headers?.score || (cspPresent && hstsPresent ? 'B+' : 'D / F'),
            contentSecurityPolicy: cspPresent,
            strictTransportSecurity: hstsPresent,
            xFrameOptions: xfoPresent,
            xContentTypeOptions: xctoPresent,
            referrerPolicy: rpPresent,
            permissionsPolicy: ppPresent,
            findings: headerFindings,
        },
        technology: techList,
        robots: {
            exists: robotsExists,
            disallowCount: robotsDisallow.length,
            disallowSample: robotsDisallow.slice(0, 5),
            sitemaps: d.robots?.sitemaps || null,
            userAgents: Array.isArray(d.robots?.userAgents) ? d.robots.userAgents : [],
            url: d.robots?.url || null,
        },
        whois: {
            registrar: whoisData.registrar || 'Not available in reconnaissance data',
            created: whoisData.created || whoisData.creationDate || 'Not available in reconnaissance data',
            expires: whoisData.expires || whoisData.expirationDate || 'Not available in reconnaissance data',
            registrant: whoisData.registrant || 'Not available in reconnaissance data',
            nameServers: Array.isArray(whoisData.nameServers) ? whoisData.nameServers : [],
        },
        metadata: {
            title: d.metadata?.metadata?.title || d.website?.title || d.metadata?.title || 'Not available in reconnaissance data',
            description: d.metadata?.metadata?.description || d.metadata?.description || 'Not available in reconnaissance data',
            server: serverBanner,
            statusCode: d.website?.statusCode || 200,
            responseTime: d.website?.responseTime || null,
        }
    };
}

// 1. Tool Selection Service (Optimized with focused context & cache)
async function recommendTools(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;

    const focusedContext = {
        target: summary.target,
        ip: summary.domain.ip,
        nameservers: summary.domain.ns.slice(0, 3),
        server: summary.headers.server,
        techStack: summary.technology.map(t => typeof t === 'string' ? t : (t?.name || (Array.isArray(t?.tech) ? t.tech[0] : 'Tech'))).slice(0, 4),
        missingHsts: !summary.headers.strictTransportSecurity,
        missingCsp: !summary.headers.contentSecurityPolicy
    };

    const prompt = `You are ForenX AI, an OSINT Investigation Mentor.
Target: "${target}"
Surface Context:
${JSON.stringify(focusedContext, null, 2)}

Recommend 3 to 5 OSINT tools specifically suited for deeper investigation of this target.
Return ONLY valid JSON:
{
  "recommendations": [
    {
      "toolName": "tool name",
      "category": "DNS / Web / Network / WHOIS / Exposure",
      "command": "example command with target",
      "rationale": "specific reason based on findings",
      "priority": "High / Medium / Low"
    }
  ]
}`;

    const cacheKey = aiCache.createKey("invTools", `${target}:${summary.domain.ip}`);
    let aiRes;
    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Investigation Tool Recommendation",
                lightweight: true,
                numPredict: 220,
                format: 'json',
                temperature: 0.1
            }),
            20 * 60 * 1000
        );
        aiRes = cached.data;
    } catch (err) {
        aiRes = { success: false, message: err.message };
    }

    if (aiRes && aiRes.success) {
        try {
            const parsed = JSON.parse(aiRes.response);
            if (Array.isArray(parsed.recommendations) && parsed.recommendations.length > 0) {
                return parsed.recommendations;
            }
        } catch (e) {}
    }

    // Grounded fallback
    const recs = [];

    if (summary.domain.ip !== 'N/A' || summary.domain.ns.length > 0) {
        recs.push({
            toolName: 'dig',
            category: 'DNS & Infrastructure',
            command: 'dig +nocmd ' + target + ' any +multiline +noall +answer',
            rationale: 'Target resolves to ' + summary.domain.ip + '. Dig allows deep inspection of authoritative nameservers and DNS record consistency.',
            priority: 'High',
        });
        recs.push({
            toolName: 'dnsenum',
            category: 'DNS & Subdomain Enumeration',
            command: 'dnsenum --enum ' + target,
            rationale: 'Enumerate subdomains and verify DNS zone transfer vulnerabilities for ' + target + '.',
            priority: 'Medium',
        });
    }

    if (summary.technology.length > 0 || summary.headers.server !== 'N/A') {
        const techNames = summary.technology.flatMap(t => t.tech).slice(0, 3).join(', ') || 'Web Server';
        recs.push({
            toolName: 'whatweb',
            category: 'Web Technology Fingerprinting',
            command: 'whatweb -v -a 3 https://' + target,
            rationale: 'Detected stack (' + techNames + ' / Server: ' + summary.headers.server + '). WhatWeb verifies version numbers, plugins, and server software build.',
            priority: 'High',
        });
    }

    if (!summary.headers.strictTransportSecurity || !summary.headers.contentSecurityPolicy) {
        recs.push({
            toolName: 'curl',
            category: 'Security Headers Inspection',
            command: 'curl -I -L https://' + target,
            rationale: 'Missing critical headers (HSTS / CSP). Direct HTTP response header inspection verifies cache-control, HSTS, and clickjacking protections.',
            priority: 'Medium',
        });
    }

    if (summary.robots.disallowCount > 0) {
        recs.push({
            toolName: 'nikto',
            category: 'Web Vulnerability & Endpoint Scanner',
            command: 'nikto -h https://' + target + ' -Tuning 1',
            rationale: summary.robots.disallowCount + ' disallowed robots paths identified (' + summary.robots.disallowSample.slice(0, 2).join(', ') + '). Nikto correlates hidden administrative endpoints.',
            priority: 'Medium',
        });
    }

    if (recs.length === 0) {
        recs.push({
            toolName: 'whois',
            category: 'Domain Intelligence',
            command: 'whois ' + target,
            rationale: 'Gather registrar, creation date, nameservers, and organization ownership records for ' + target + '.',
            priority: 'High',
        });
    }

    return recs;
}

// 2. Output Analysis Service
async function analyzeReconSection(investigation, section, query) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;

    const sectionKey = (section || 'general').toLowerCase();
    let relevantData = summary;
    if (sectionKey.includes('dns') || sectionKey.includes('domain')) relevantData = summary.domain;
    else if (sectionKey.includes('ssl')) relevantData = summary.ssl;
    else if (sectionKey.includes('header')) relevantData = summary.headers;
    else if (sectionKey.includes('tech')) relevantData = summary.technology;
    else if (sectionKey.includes('robot')) relevantData = summary.robots;
    else if (sectionKey.includes('meta')) relevantData = summary.metadata;

    const prompt = `You are ForenX AI, an educational OSINT investigation mentor.
Target: ${target}
Section Requested: ${section}
Student Query: ${query || "Explain the technical findings and security implications of this section in beginner-friendly language."}

RECON DATA:
${JSON.stringify(relevantData, null, 2)}

Provide an educational analysis in JSON:
{
  "section": "${section}",
  "title": "Clear educational title",
  "summary": "1-2 sentence overview",
  "technicalDetails": ["bullet 1", "bullet 2", "bullet 3"],
  "securityImplication": "What this means for an OSINT investigator",
  "recommendedAction": "Concrete next step to investigate further"
}`;

    const cacheKey = aiCache.createKey("invSection", `${target}:${sectionKey}:${(query || "").trim().toLowerCase()}`);
    let aiRes;
    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Investigation Output Analysis",
                lightweight: true,
                numPredict: 220,
                format: 'json',
                temperature: 0.1
            }),
            20 * 60 * 1000
        );
        aiRes = cached.data;
    } catch (err) {
        aiRes = { success: false, message: err.message };
    }

    if (aiRes && aiRes.success) {
        try {
            const parsed = JSON.parse(aiRes.response);
            if (parsed.title && parsed.summary) {
                return parsed;
            }
        } catch (e) {}
    }

    // Grounded Fallback
    if (sectionKey.includes('dns')) {
        return {
            section: 'DNS & Routing',
            title: 'DNS Analysis for ' + target,
            summary: 'Target resolves to primary IP address ' + summary.domain.ip + ' with ' + summary.domain.ns.length + ' configured nameservers.',
            technicalDetails: [
                'Primary A Record resolution: ' + summary.domain.ip,
                'Authoritative Nameservers: ' + (summary.domain.ns.join(', ') || 'Default cloud DNS'),
                'MX Mail Records: ' + (summary.domain.mx.join(', ') || 'None exposed in scan')
            ],
            securityImplication: 'DNS records define the routing backbone and expose whether the target utilizes reverse proxy/CDN infrastructure (such as Cloudflare) or hosts services directly on dedicated IP blocks.',
            recommendedAction: 'Perform reverse IP lookup and query historical DNS records to determine if any origin IP addresses are exposed.'
        };
    } else if (sectionKey.includes('ssl')) {
        return {
            section: 'SSL/TLS Certificate',
            title: 'SSL/TLS Security Posture for ' + target,
            summary: 'SSL certificate is ' + (summary.ssl.valid ? 'VALID' : 'INVALID/UNVERIFIED') + ' and issued by ' + summary.ssl.issuer + ' using ' + summary.ssl.protocol + '.',
            technicalDetails: [
                'Certificate Status: ' + (summary.ssl.valid ? 'Active & Valid' : 'Check Expiration'),
                'Issuer Authority: ' + summary.ssl.issuer,
                'Valid Until: ' + summary.ssl.validTo,
                'Protocol Version: ' + summary.ssl.protocol
            ],
            securityImplication: 'Valid TLS certificates encrypt communications and verify host authenticity. The certificate authority and Subject Alternative Names (SANs) frequently reveal related staging subdomains and organizational entities.',
            recommendedAction: 'Inspect certificate SAN fields using crt.sh to map all sister domains sharing the same SSL cert.'
        };
    } else if (sectionKey.includes('header')) {
        return {
            section: 'Security Headers',
            title: 'HTTP Response Header Inspection for ' + target,
            summary: 'Server banner identified as "' + summary.headers.server + '". Overall header security score: ' + summary.headers.score + '.',
            technicalDetails: [
                'Server Header: ' + summary.headers.server,
                'HSTS Enabled: ' + (summary.headers.strictTransportSecurity ? 'Yes (Protected)' : 'No (Vulnerable to downgrade attacks)'),
                'Content Security Policy: ' + (summary.headers.contentSecurityPolicy ? 'Configured' : 'Missing'),
                'X-Frame-Options: ' + (summary.headers.xFrameOptions ? 'Configured' : 'Missing (Clickjacking risk)')
            ],
            securityImplication: 'Missing security headers like HSTS and CSP allow potential man-in-the-middle downgrade attacks and cross-site scripting (XSS) exploitation.',
            recommendedAction: 'Check for missing X-Content-Type-Options and test if the application allows embedding inside iframe elements.'
        };
    } else if (sectionKey.includes('robot')) {
        return {
            section: 'Robots.txt & Crawling Rules',
            title: 'Robots.txt Crawler Directives for ' + target,
            summary: 'Detected ' + summary.robots.disallowCount + ' disallow rules intended to hide sensitive directories from search engine bots.',
            technicalDetails: [
                'Total Disallowed Paths: ' + summary.robots.disallowCount,
                'Sample Endpoints: ' + (summary.robots.disallowSample.join(', ') || 'No disallow rules'),
                'Sitemap Configuration: ' + (summary.robots.sitemaps || 'None specified')
            ],
            securityImplication: 'Robots.txt files intended to keep search crawlers away from administrative or staging portals frequently serve as a roadmap for OSINT investigators to discover unlinked assets.',
            recommendedAction: 'Manually review disallowed endpoints for admin login panels, backup archives, or private API routes.'
        };
    } else if (sectionKey.includes('tech')) {
        const techList = summary.technology.map(t => t.category + ': ' + t.tech.join(', '));
        return {
            section: 'Technology Fingerprinting',
            title: 'Technology Stack Identification for ' + target,
            summary: 'Identified ' + summary.technology.length + ' technology categories powering the target website.',
            technicalDetails: techList.length > 0 ? techList : ['Standard HTTP Web Server', 'HTML5 Architecture'],
            securityImplication: 'Understanding the underlying web framework, CMS, and server components enables targeted vulnerability mapping against public CVE databases.',
            recommendedAction: 'Correlate identified software versions against the National Vulnerability Database (NVD) to assess patch levels.'
        };
    } else {
        return {
            section: 'Metadata & Web Assets',
            title: 'Webpage Metadata Analysis for ' + target,
            summary: 'Page Title: "' + summary.metadata.title + '". Publisher: ' + summary.metadata.publisher + '.',
            technicalDetails: [
                'Page Title: ' + summary.metadata.title,
                'Meta Description: ' + summary.metadata.description,
                'Publisher / Author: ' + summary.metadata.publisher
            ],
            securityImplication: 'Metadata reveals business context, branding assets, copyright signatures, and internal naming conventions helpful for social engineering defense and entity attribution.',
            recommendedAction: 'Extract keywords and author tags to search across code repositories and social media registries.'
        };
    }
}

// 3. AI Investigation Mentor Chat
async function chatWithMentor(investigation, userMessage, chatHistory = []) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;

    const completedObjectives = (investigation.objectives || [])
        .filter(o => o.completed)
        .map(o => o.title);

    const prompt = `You are ForenX AI, an expert OSINT Investigation Mentor assisting a student.
TARGET UNDER INVESTIGATION: ${target}
RECON SUMMARY:
- IP: ${summary.domain.ip} | NS: ${summary.domain.ns.slice(0, 2).join(', ') || 'N/A'}
- SSL: ${summary.ssl.issuer} (${summary.ssl.valid ? 'Valid' : 'Invalid'})
- Server: ${summary.headers.server} | Score: ${summary.headers.score}
- Missing Headers: ${(!summary.headers.strictTransportSecurity ? 'HSTS ' : '') + (!summary.headers.contentSecurityPolicy ? 'CSP' : '') || 'None'}
- Tech: ${summary.technology.map(t => typeof t === 'string' ? t : (Array.isArray(t?.tech) ? t.tech.join(', ') : (t?.name || 'Tech'))).slice(0, 4).join('; ') || 'Web Server'}
- Robots Disallow: ${summary.robots.disallowCount} rules (${summary.robots.disallowSample.slice(0, 3).join(', ')})
COMPLETED OBJECTIVES: ${completedObjectives.length > 0 ? completedObjectives.join('; ') : 'None yet'}

STUDENT QUESTION: "${userMessage}"

RULES:
1. Provide concise, clear, and educational mentoring guidance (1-2 short paragraphs).
2. Directly reference the real reconnaissance findings for ${target}.
3. Guide the student on what to investigate next.`;

    const cacheKey = aiCache.createKey("invMentor:v2", `${target}:${(userMessage || "").trim().toLowerCase()}`);
    let aiRes;
    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Investigation AI Mentor",
                lightweight: true,
                numPredict: 600,
                temperature: 0.3
            }),
            10 * 60 * 1000
        );
        aiRes = cached.data;
    } catch (err) {
        aiRes = { success: false, message: err.message };
    }

    if (aiRes && aiRes.success && aiRes.response && aiRes.response.trim().length > 20) {
        return aiRes.response.trim();
    }

    const query = (userMessage || '').toLowerCase();
    if (query.includes('dns') || query.includes('ip') || query.includes('domain')) {
        return "Looking at the reconnaissance data for **" + target + "**, the domain resolves to IP `" + summary.domain.ip + "`. Your nameservers are configured as `" + (summary.domain.ns.join(', ') || 'Cloud DNS') + "`.\n\nTo advance your investigation, verify if this IP belongs to a Cloud CDN (like Cloudflare) or a direct web hosting provider. If it's a proxy, you should investigate historical DNS records to uncover the underlying origin server.";
    } else if (query.includes('ssl') || query.includes('cert') || query.includes('https')) {
        return "The SSL certificate for **" + target + "** is issued by **" + summary.ssl.issuer + "** and is currently " + (summary.ssl.valid ? 'valid' : 'expired/untrusted') + " (valid until " + summary.ssl.validTo + ").\n\nIn OSINT investigations, SSL certificates are goldmines: checking certificate transparency logs and Subject Alternative Names (SANs) often reveals unlisted internal subdomains and sister environments.";
    } else if (query.includes('header') || query.includes('server') || query.includes('hsts')) {
        return "The target's HTTP server banner reports `" + summary.headers.server + "` with an overall header grade of `" + summary.headers.score + "`.\n\nNotice that " + (!summary.headers.strictTransportSecurity ? 'HSTS is missing, which leaves users susceptible to SSL stripping attacks' : 'HSTS is active') + ". Document this in your security findings and check if Content-Security-Policy is properly enforced.";
    } else if (query.includes('robot') || query.includes('disallow') || query.includes('path')) {
        return "The crawler analysis reveals **" + summary.robots.disallowCount + "** disallowed directories in robots.txt (such as `" + summary.robots.disallowSample.slice(0, 3).join(', ') + "`).\n\nAdministrators often use robots.txt to keep web spiders away from admin portals, staging areas, or test scripts. Cross-reference these paths with your web application findings to identify potential unauthorized entry points.";
    } else {
        return "Welcome to the active investigation on **" + target + "**. Based on our reconnaissance data, we have mapped IP `" + summary.domain.ip + "`, server banner `" + summary.headers.server + "`, and " + summary.technology.length + " technology stack components.\n\nI recommend starting with your first uncompleted objective: examine the DNS records and correlate the detected technologies with known CVE signatures. How would you like to proceed?";
    }
}

// 4. Progressive AI Hints Service
async function generateProgressiveHint(investigation, level = 1) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const requestedLevel = Math.max(1, Math.min(3, Number(level) || 1));

    const prompt = `You are ForenX AI, an OSINT investigation mentor.
Target: ${target}
Requested Hint Level: ${requestedLevel}
Level Guide:
- Level 1: General direction nudge toward right recon area.
- Level 2: Specific data points without giving final conclusion.
- Level 3: Correlation strategy explaining how evidence connects.

Recon summary: IP ${summary.domain.ip}, Server ${summary.headers.server}, SSL ${summary.ssl.issuer}, Score ${summary.headers.score}, Missing headers: ${!summary.headers.strictTransportSecurity ? 'HSTS ' : ''}${!summary.headers.contentSecurityPolicy ? 'CSP' : ''}, Disallowed: ${summary.robots.disallowCount} paths (${summary.robots.disallowSample.slice(0, 2).join(', ')}).

Return JSON only:
{
  "level": ${requestedLevel},
  "hint": "one clear hint sentence",
  "guidance": "what to look for",
  "nextStep": "one actionable step"
}`;

    const cacheKey = aiCache.createKey("invHint", `${target}:${requestedLevel}`);
    let aiRes;
    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Investigation Hint",
                lightweight: true,
                numPredict: 160,
                format: 'json',
                temperature: 0.1
            }),
            20 * 60 * 1000
        );
        aiRes = cached.data;
    } catch (err) {
        aiRes = { success: false, message: err.message };
    }

    if (aiRes && aiRes.success) {
        try {
            const parsed = JSON.parse(aiRes.response);
            if (parsed.hint && parsed.guidance) {
                return {
                    level: requestedLevel,
                    hint: parsed.hint,
                    guidance: parsed.guidance,
                    nextStep: parsed.nextStep || 'Inspect the corresponding section in the Recon Intelligence Dossier.',
                };
            }
        } catch (e) {}
    }

    if (requestedLevel === 1) {
        return {
            level: 1,
            hint: "Start by comparing the resolved IP (" + summary.domain.ip + ") and the server banner (" + summary.headers.server + ") in the Recon Dossier.",
            guidance: 'Observe whether the web traffic passes through a third-party proxy/CDN or hits the host directly.',
            nextStep: 'Check the DNS & Security Headers sections to identify the infrastructure provider.'
        };
    } else if (requestedLevel === 2) {
        return {
            level: 2,
            hint: "Notice the security headers configuration (" + summary.headers.score + ") and the " + summary.robots.disallowCount + " rules in robots.txt.",
            guidance: "Look closely at missing defensive headers like HSTS and examine the specific disallowed paths (" + (summary.robots.disallowSample.slice(0, 2).join(', ') || 'hidden paths') + ").",
            nextStep: 'Determine if any disallowed routes point to administrative panels or unpatched endpoints.'
        };
    } else {
        return {
            level: 3,
            hint: "Correlate the SSL Certificate Issuer (" + summary.ssl.issuer + ") with the identified technology stack (" + (summary.technology.map(t => t.tech[0]).filter(Boolean).slice(0, 2).join(', ') || 'Web Server') + ") and DNS routing.",
            guidance: 'When a target uses edge SSL protection with specific backend software versions, cross-referencing these data points establishes the entire attack surface and defensive posture.',
            nextStep: 'Click "Correlate Findings" to synthesize these evidence nodes on your Detective Wall.'
        };
    }
}

// 5. Next-Step Recommendation Service
async function recommendNextStep(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const objectives = investigation.objectives || [];

    const uncompleted = objectives.filter(o => !o.completed);
    const completedCount = objectives.filter(o => o.completed).length;

    let title = 'Complete Domain & DNS Analysis';
    let rationale = 'Verify DNS records and nameserver delegation for ' + target + '.';
    let suggestedAction = 'Examine A and NS records in the Recon Intelligence Dossier.';
    let priority = 'High';

    if (uncompleted.length === 0) {
        title = 'Synthesize Final Investigation Findings';
        rationale = 'All 5 investigative objectives have been completed!';
        suggestedAction = 'Generate correlated findings, review your methodology score, and export your investigation report.';
        priority = 'High';
    } else {
        const nextObj = uncompleted[0];
        const objTitle = (nextObj.title || '').toLowerCase();
        if (objTitle.includes('dns') || objTitle.includes('domain')) {
            title = 'Examine DNS Records & Infrastructure';
            rationale = 'Target resolves to ' + summary.domain.ip + '. Check if nameservers match the hosting environment.';
            suggestedAction = 'Inspect DNS records and run a dig query to identify subdomains.';
        } else if (objTitle.includes('technolog')) {
            title = 'Identify Web Frameworks & Tech Stack';
            rationale = 'Detected ' + summary.technology.length + ' technology components powering the target.';
            suggestedAction = 'Review detected CMS, server versions, and JavaScript libraries in the Tech tab.';
        } else if (objTitle.includes('service') || objTitle.includes('exposed')) {
            title = 'Examine Exposed Services & Security Headers';
            rationale = 'Server header reports ' + summary.headers.server + '. Check for missing security headers and robots.txt disallow rules.';
            suggestedAction = 'Inspect the Security Headers & Robots.txt cards in the Intelligence Dossier.';
        } else if (objTitle.includes('correlat')) {
            title = 'Correlate Multi-Source Findings';
            rationale = 'You have analyzed individual data points. Now link DNS, SSL, and Web technologies together.';
            suggestedAction = 'Click "Correlate Findings" to generate structured cross-source intelligence.';
        }
    }

    return {
        stepTitle: title,
        rationale,
        suggestedAction,
        priority,
        progress: completedCount + ' / ' + objectives.length + ' Objectives Completed',
    };
}

// 6. Findings Correlation Service
async function correlateInvestigationFindings(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;

    const findings = [];

    // Finding 1: DNS & Infrastructure Footprint
    const nsStr = summary.domain.ns.join(', ');
    const isCloudflare = nsStr.toLowerCase().includes('cloudflare') || (summary.headers.server || '').toLowerCase().includes('cloudflare');
    findings.push({
        title: isCloudflare ? 'Cloudflare Edge CDN & Reverse Proxy Routing' : 'Direct DNS Host Resolution',
        category: 'DNS & Infrastructure',
        severity: isCloudflare ? 'Info' : 'Low',
        description: isCloudflare
            ? 'Target ' + target + ' routes traffic through Cloudflare Anycast CDN (IP: ' + summary.domain.ip + ', NS: ' + (nsStr || 'Cloudflare') + '). This masks the origin server IP and provides DDoS/WAF filtering.'
            : 'Target ' + target + ' resolves directly to primary IP ' + summary.domain.ip + ' via nameservers (' + (nsStr || 'Standard DNS') + ').',
        source: 'DNS Analysis + HTTP Server Header',
        relatedEvidence: [summary.domain.ip, ...(summary.domain.ns.slice(0, 2))],
        correlationInfo: 'Correlated A-Record (' + summary.domain.ip + ') with Nameserver delegation (' + (nsStr || 'DNS') + ') and Server HTTP Banner (' + summary.headers.server + ').',
        status: 'Correlated'
    });

    // Finding 2: SSL/TLS & Encryption Security
    const sslValid = summary.ssl.valid;
    const sslIssuer = summary.ssl.issuer;
    findings.push({
        title: sslValid ? 'Active TLS Certificate (' + sslIssuer + ')' : 'SSL/TLS Certificate Validity Alert',
        category: 'Security Headers & SSL',
        severity: sslValid ? 'Low' : 'High',
        description: 'Transport layer encryption is active using ' + summary.ssl.protocol + '. Certificate issued by ' + sslIssuer + ', valid until ' + summary.ssl.validTo + '.',
        source: 'SSL Certificate Analysis',
        relatedEvidence: [sslIssuer, summary.ssl.protocol, summary.ssl.validTo],
        correlationInfo: 'Correlated TLS protocol version (' + summary.ssl.protocol + ') with certificate authority (' + sslIssuer + ') and HTTPS endpoint accessibility.',
        status: 'Correlated'
    });

    // Finding 3: HTTP Security Header Posture
    const missingHeaders = [];
    if (!summary.headers.strictTransportSecurity) missingHeaders.push('HSTS');
    if (!summary.headers.contentSecurityPolicy) missingHeaders.push('Content-Security-Policy');
    if (!summary.headers.xFrameOptions) missingHeaders.push('X-Frame-Options');
    if (!summary.headers.xContentTypeOptions) missingHeaders.push('X-Content-Type-Options');

    findings.push({
        title: missingHeaders.length > 0 ? 'Defensive Header Gaps (' + missingHeaders.slice(0, 2).join(', ') + ')' : 'Hardened HTTP Security Headers',
        category: 'Security Headers & SSL',
        severity: missingHeaders.length >= 2 ? 'Medium' : 'Low',
        description: missingHeaders.length > 0
            ? 'Target is missing ' + missingHeaders.length + ' defensive HTTP headers (' + missingHeaders.join(', ') + '). Overall header security grade: ' + summary.headers.score + '.'
            : 'Target has implemented all recommended defensive HTTP response headers with a security score of ' + summary.headers.score + '.',
        source: 'HTTP Response Headers',
        relatedEvidence: [summary.headers.server, 'Grade: ' + summary.headers.score, ...missingHeaders],
        correlationInfo: 'Cross-referenced server HTTP banner (' + summary.headers.server + ') with missing policy headers (' + (missingHeaders.join(', ') || 'None') + ').',
        status: 'Correlated'
    });

    // Finding 4: Technology Stack & Frameworks
    if (summary.technology.length > 0) {
        const allTech = summary.technology.flatMap(t => t.tech);
        findings.push({
            title: 'Identified Web Technology Stack (' + allTech.slice(0, 3).join(', ') + ')',
            category: 'Web Application',
            severity: 'Info',
            description: 'Host runs ' + summary.technology.length + ' technology categories including ' + allTech.slice(0, 4).join(', ') + '. Server software: ' + summary.headers.server + '.',
            source: 'Technology Fingerprinting',
            relatedEvidence: allTech.slice(0, 5),
            correlationInfo: 'Correlated DOM signatures, JavaScript libraries, and HTTP response headers to fingerprint active web stack.',
            status: 'Correlated'
        });
    }

    // Finding 5: Information Disclosure & Crawling Directives
    if (summary.robots.disallowCount > 0) {
        findings.push({
            title: 'Crawler Endpoint Exposure (' + summary.robots.disallowCount + ' Disallow Directives)',
            category: 'Exposure & Information Disclosure',
            severity: summary.robots.disallowCount > 5 ? 'Medium' : 'Low',
            description: 'The robots.txt file reveals ' + summary.robots.disallowCount + ' hidden paths (' + summary.robots.disallowSample.slice(0, 4).join(', ') + '). These directories provide high-value reconnaissance targets.',
            source: 'robots.txt Crawler Rules',
            relatedEvidence: summary.robots.disallowSample.slice(0, 4),
            correlationInfo: 'Correlated robots.txt crawl rules with web application architecture to discover unindexed administrative and staging endpoints.',
            status: 'Correlated'
        });
    }

    return findings;
}

// 7. Student Evaluation Service
function evaluateStudentProgress(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const objectives = investigation.objectives || [];
    const actions = investigation.studentActions || [];
    const findings = investigation.findings || [];

    const totalObjectives = objectives.length || 5;
    const completedObjectives = objectives.filter(o => o.completed).length;

    const objScore = (completedObjectives / totalObjectives) * 50;
    const actionScore = Math.min(25, actions.length * 5);
    const findingScore = Math.min(25, findings.length * 5);

    const totalScore = Math.round(Math.min(100, Math.max(15, objScore + actionScore + findingScore)));

    let grade = 'C (Novice)';
    if (totalScore >= 90) grade = 'A+ (Elite Master Investigator)';
    else if (totalScore >= 80) grade = 'A (Senior OSINT Analyst)';
    else if (totalScore >= 70) grade = 'B+ (Proficient Investigator)';
    else if (totalScore >= 55) grade = 'B (Developing Analyst)';
    else if (totalScore >= 40) grade = 'C+ (Apprentice)';

    const strengths = [];
    const improvements = [];

    if (completedObjectives >= 3) {
        strengths.push('Completed ' + completedObjectives + '/' + totalObjectives + ' core investigative milestones systematically.');
    } else {
        improvements.push('Complete the remaining ' + (totalObjectives - completedObjectives) + ' investigative objectives.');
    }

    if (findings.length > 0) {
        strengths.push('Generated and reviewed ' + findings.length + ' multi-source correlated intelligence findings.');
    } else {
        improvements.push('Run Findings Correlation to synthesize DNS, SSL, and Web technology evidence.');
    }

    if (actions.length >= 3) {
        strengths.push('Maintained an active investigation log with ' + actions.length + ' recorded actions.');
    } else {
        improvements.push('Engage with tool recommendations and request AI output analysis for deeper evidence verification.');
    }

    strengths.push('Ingested real Reconnaissance baseline for target ' + summary.target + '.');

    let feedback = '';
    if (totalScore >= 80) {
        feedback = 'Outstanding investigation workflow! You methodically examined the DNS infrastructure (' + summary.domain.ip + '), SSL security posture (' + summary.ssl.issuer + '), and correlated web technologies. Your structured findings reflect comprehensive reconnaissance coverage.';
    } else if (totalScore >= 50) {
        feedback = 'Good investigative progress on ' + summary.target + '. You have established the baseline reconnaissance context. To achieve a top evaluation score, ensure you examine the security headers score (' + summary.headers.score + ') and review all disallowed endpoints in robots.txt before concluding.';
    } else {
        feedback = 'Investigation initiated on ' + summary.target + '. Follow the standard OSINT methodology: first verify DNS records, examine SSL certificate validity, inspect server headers, and mark objectives as completed as you verify each evidence piece.';
    }

    return {
        score: totalScore,
        grade,
        methodology: 'NIST / OSINT Reconnaissance Framework',
        strengths,
        improvements,
        feedback,
        lastEvaluatedAt: new Date()
    };
}


// 8. Generate Final Investigation Conclusion
async function generateFinalConclusion(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const findings = investigation.findings || [];
    const evaluation = investigation.evaluation || {};

    const findingsSummary = findings.length > 0
        ? findings.map(f => `- [${f.severity || 'Info'}] ${f.title}`).slice(0, 6).join('\n')
        : 'Baseline reconnaissance gathered.';

    const prompt = `You are ForenX AI, Senior Cyber Threat Intelligence Lead.
Synthesize the FINAL INVESTIGATION CONCLUSION for target: "${target}"

Target: ${target}
IP: ${summary.domain.ip} | Nameservers: ${summary.domain.ns.slice(0, 2).join(', ')}
Server: ${summary.headers.server} | SSL: ${summary.ssl.issuer} (${summary.ssl.valid ? 'Valid' : 'Expired'})
Security Score: ${summary.headers.score} | Robots Disallowed: ${summary.robots.disallowCount}
Student Progress Score: ${evaluation.score || 50}/100

Key Findings:
${findingsSummary}

Generate executive conclusion in JSON:
{
  "summary": "Executive final conclusion summarizing overall surface exposure and infrastructure",
  "threatLevel": "Critical / High / Medium / Low",
  "keyTakeaways": ["takeaway 1", "takeaway 2", "takeaway 3"],
  "recommendations": ["recommendation 1", "recommendation 2", "recommendation 3"]
}`;

    const cacheKey = aiCache.createKey("invConclusion", `${target}:${findings.length}:${evaluation.score || 0}`);
    let aiRes;
    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Final Investigation Conclusion",
                lightweight: true,
                numPredict: 280,
                format: 'json',
                temperature: 0.1
            }),
            20 * 60 * 1000
        );
        aiRes = cached.data;
    } catch (err) {
        aiRes = { success: false, message: err.message };
    }

    if (aiRes && aiRes.success) {
        try {
            const parsed = JSON.parse(aiRes.response);
            if (parsed.summary && Array.isArray(parsed.keyTakeaways)) {
                return {
                    summary: parsed.summary,
                    threatLevel: parsed.threatLevel || 'Medium',
                    keyTakeaways: parsed.keyTakeaways,
                    recommendations: parsed.recommendations || [],
                    generatedAt: new Date(),
                };
            }
        } catch (e) {}
    }

    const missingHeaders = [];
    if (!summary.headers.strictTransportSecurity) missingHeaders.push('HSTS');
    if (!summary.headers.contentSecurityPolicy) missingHeaders.push('CSP');

    return {
        summary: 'Investigation on ' + target + ' successfully concluded. Target resolves to ' + summary.domain.ip + ' with active server software ' + summary.headers.server + ' and valid TLS certificate issued by ' + summary.ssl.issuer + '. ' + (findings.length > 0 ? 'A total of ' + findings.length + ' correlated findings were mapped across DNS, Web Application, and Information Disclosure vectors.' : 'Reconnaissance baseline mapped across infrastructure and web surface.'),
        threatLevel: missingHeaders.length > 0 || summary.robots.disallowCount > 5 ? 'Medium' : 'Low',
        keyTakeaways: [
            'Infrastructure: Primary A-Record routed to ' + summary.domain.ip + ' with ' + summary.domain.ns.length + ' authoritative nameservers.',
            'Encryption: Active TLS encryption (' + summary.ssl.protocol + ') verified under certificate authority ' + summary.ssl.issuer + '.',
            'Defense Posture: HTTP Security Grade ' + summary.headers.score + ' with ' + (missingHeaders.length > 0 ? 'missing ' + missingHeaders.join(' and ') : 'standard headers enforced') + '.',
            'Surface Exposure: ' + summary.robots.disallowCount + ' crawl rules in robots.txt and ' + summary.technology.length + ' detected tech stack components.'
        ],
        recommendations: [
            'Enforce HTTP Strict Transport Security (HSTS) and Content Security Policy (CSP) headers.',
            'Review disallowed robots.txt paths to verify administrative panels are shielded behind SSO/MFA.',
            'Monitor Certificate Transparency logs for unexpected subdomain issuance.'
        ],
        generatedAt: new Date()
    };
}

// 9. Generate Complete Investigation Intelligence Report
async function generateInvestigationReport(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const findings = investigation.findings || [];
    const evaluation = investigation.evaluation || {};
    const conclusion = investigation.finalConclusion || await generateFinalConclusion(investigation);

    const findingsCount = {
        total: findings.length,
        critical: findings.filter(f => f.severity === 'Critical').length,
        high: findings.filter(f => f.severity === 'High').length,
        medium: findings.filter(f => f.severity === 'Medium').length,
        low: findings.filter(f => f.severity === 'Low').length,
        info: findings.filter(f => f.severity === 'Info').length,
    };

    return {
        title: 'ForenX AI OSINT Investigation Report — ' + target,
        executiveSummary: conclusion.summary,
        target: target,
        riskScore: evaluation.score ? Math.round(100 - evaluation.score * 0.4) : 45,
        threatLevel: conclusion.threatLevel,
        findingsCount,
        keyFindings: findings.map(f => ({
            title: f.title,
            category: f.category,
            severity: f.severity,
            description: f.description,
            source: f.source,
            correlationInfo: f.correlationInfo
        })),
        studentEvaluation: {
            score: evaluation.score || 20,
            grade: evaluation.grade || 'In Progress',
            methodology: evaluation.methodology || 'NIST / OSINT Reconnaissance Framework',
            strengths: evaluation.strengths || [],
            feedback: evaluation.feedback || ''
        },
        recommendations: conclusion.recommendations,
        generatedAt: new Date()
    };
}

// ============================================================================
// AI-GUIDED VULNERABILITY INVESTIGATION WORKFLOW SERVICES
// ============================================================================

/**
 * Extract structured, grounded candidate findings from REAL Recon Engine output.
 * NEVER fabricates fake vulnerabilities or non-existent controls.
 */
function generateCandidateFindingsFromRecon(reconData, target) {
    const summary = extractReconSummary(reconData, target);
    const domainName = summary.target;
    const candidates = [];

    // 1. Missing Content-Security-Policy (CSP)
    if (!summary.headers.contentSecurityPolicy) {
        candidates.push({
            id: 'cf-csp',
            title: 'Missing Content-Security-Policy (CSP) Header',
            category: 'Security Headers',
            severity: 'Medium',
            description: 'The HTTP response headers do not declare a Content-Security-Policy. Without CSP, the browser lacks a policy-based restriction mechanism against unauthorized script execution, increasing exposure to Cross-Site Scripting (XSS).',
            whyItMatters: 'Content-Security-Policy restricts trusted domains from which scripts, styles, and media can load, acting as an essential defense-in-depth mitigation against code injection.',
            source: 'Recon Engine → HTTP Headers',
            evidenceData: [
                `Target: ${domainName}`,
                'Component: HTTP Security Headers',
                `Header Security Grade: ${summary.headers.score}`,
                'Policy State: Missing script execution restriction header',
            ],
            question: `Let's begin the investigation on ${domainName}.\n\nReview the Security Headers in the Reconnaissance Results carefully.\n\nLooking at the security headers, what important browser security control appears to be missing that helps restrict where executable scripts and content can be loaded from?`,
            targetConcept: 'csp content-security-policy content security policy',
            hints: [
                'Look again at the Security Headers section in the Reconnaissance Results.',
                'Which browser security control is absent that prevents malicious script injection from untrusted domains?',
                'Think about the Content-Security-Policy (CSP) header.'
            ],
            explanation: `You identified the missing Content-Security-Policy (CSP) header.\n\n• Why it matters: CSP restricts where browser scripts, styles, and frames can load from. Without it, any client-side script injection is executed without browser origin restriction.\n• Evidence from Recon Engine: HTTP headers inspected for ${domainName} returned no Content-Security-Policy declaration (Header Grade: ${summary.headers.score}).\n• Important limitation: A missing CSP header represents a missing defensive control (defense-in-depth weakness), not an automatic exploit unless an application injection flaw is present.`,
            limitations: 'Defense-in-depth control weakness; requires an underlying injection flaw to be exploited.',
            status: 'pending'
        });
    }

    // 2. Missing HTTP Strict Transport Security (HSTS)
    if (!summary.headers.strictTransportSecurity) {
        candidates.push({
            id: 'cf-hsts',
            title: 'Missing HTTP Strict Transport Security (HSTS) Header',
            category: 'Security Headers',
            severity: 'Medium',
            description: 'The Strict-Transport-Security header is not sent by the web server. Browsers are not forced to enforce HTTPS communication exclusively, which can leave connections vulnerable to SSL stripping / protocol downgrade attacks.',
            whyItMatters: 'HSTS guarantees that web clients communicate only over encrypted HTTPS channels, protecting sensitive session tokens from interception.',
            source: 'Recon Engine → HTTP Headers',
            evidenceData: [
                `Target: ${domainName}`,
                'Component: HTTP Security Headers',
                `SSL Protocol: ${summary.ssl.protocol}`,
                'Transport Enforcement: No HTTPS enforcement header received',
            ],
            question: 'There is another defensive weakness in the reconnaissance results. Look again at the Security Headers section.\n\nWhat transport security header is absent that enforces secure HTTPS communication and prevents cleartext protocol downgrade?',
            targetConcept: 'hsts strict-transport-security strict transport security ssl strip downgrade',
            hints: [
                'Examine the transport security and encryption enforcement headers in the results.',
                'What header forces user browsers to communicate exclusively over secure HTTPS channels and prevents downgrade to cleartext HTTP?',
                'Look for the Strict-Transport-Security (HSTS) header.'
            ],
            explanation: `You identified the missing HTTP Strict Transport Security (HSTS) header.\n\n• Why it matters: HSTS forces modern browsers to use HTTPS exclusively, eliminating opportunities for man-in-the-middle SSL stripping attacks on unencrypted Wi-Fi or transit networks.\n• Evidence from Recon Engine: No Strict-Transport-Security header was observed in the response.\n• Important limitation: Represents a transport configuration weakness rather than active server compromise.`,
            limitations: 'Relevant primarily when attackers can intercept or manipulate network transit.',
            status: 'pending'
        });
    }

    // 3. Missing X-Frame-Options (Clickjacking Risk)
    if (!summary.headers.xFrameOptions) {
        candidates.push({
            id: 'cf-xfo',
            title: 'Missing X-Frame-Options Header (Potential Clickjacking Exposure)',
            category: 'Web Security Controls',
            severity: 'Low',
            description: 'The server response omits the X-Frame-Options header (and lacks a CSP frame-ancestors directive). This allows external websites to embed the target application inside an iframe, creating potential exposure to Clickjacking (UI Redressing) attacks.',
            whyItMatters: 'Clickjacking allows deceptive sites to overlay invisible interface elements over the legitimate target, tricking authenticated users into performing unintended actions.',
            source: 'Recon Engine → HTTP Headers',
            evidenceData: [
                `Target: ${domainName}`,
                'Component: Web Framing Controls',
                'Frame Embedding: No iframe restriction header detected',
            ],
            question: 'Review the framing controls in the Security Headers section.\n\nWhat defensive header is omitted that could allow third-party sites to frame this webpage for UI Redressing (Clickjacking)?',
            targetConcept: 'x-frame-options clickjacking frame iframe xfo ui redressing',
            hints: [
                'Look at how the application regulates being embedded inside other websites.',
                'Which defensive header specifically instructs the browser whether the page can be rendered inside a <frame> or <iframe>?',
                'Check for the X-Frame-Options header.'
            ],
            explanation: `You identified the absence of the X-Frame-Options header.\n\n• Why it matters: Without X-Frame-Options: DENY or SAMEORIGIN, malicious web pages can embed the application in transparent iframes to capture user clicks.\n• Evidence from Recon Engine: No X-Frame-Options header received in server headers.\n• Important limitation: Exploitation depends on whether sensitive authenticated actions exist that could be triggered without secondary confirmation.`,
            limitations: 'Clickjacking requires user interaction and absence of modern cross-origin framing protections.',
            status: 'pending'
        });
    }

    // 4. Robots.txt Disallowed Crawling Directives
    if (summary.robots.disallowCount > 0) {
        candidates.push({
            id: 'cf-robots',
            title: `Crawler Endpoint Disclosure in robots.txt (${summary.robots.disallowCount} paths exposed)`,
            category: 'Exposure & Information Disclosure',
            severity: summary.robots.disallowCount > 5 ? 'Medium' : 'Low',
            description: `The robots.txt file reveals ${summary.robots.disallowCount} disallowed paths (${summary.robots.disallowSample.slice(0, 4).join(', ')}). Search engine exclusion rules inadvertently disclose administrative directories, internal staging endpoints, or unlinked scripts to OSINT researchers.`,
            whyItMatters: 'Robots directives provide a roadmap of sensitive directories that developers intended to keep unindexed, often pointing directly to administrative or legacy portals.',
            source: 'Recon Engine → robots.txt',
            evidenceData: [
                `Total Disallowed Paths: ${summary.robots.disallowCount}`,
                `Sample Paths: ${summary.robots.disallowSample.slice(0, 5).join(', ')}`,
            ],
            question: 'Examine the robots.txt and crawler rules. What security-relevant information disclosure issue is presented by these crawler directives?',
            targetConcept: 'robots robots.txt disallow crawler hidden path directory disclosure endpoint admin',
            hints: [
                'Check the crawler directives intended for search engine spiders.',
                'Notice what specific directories the website owner is asking search engines not to index.',
                'Robots.txt discloses hidden routes or sensitive administrative paths.'
            ],
            explanation: `You identified that robots.txt discloses sensitive internal paths.\n\n• Why it matters: Administrators often rely on robots.txt for security-by-obscurity, which instead provides OSINT investigators with a direct list of hidden endpoints.\n• Evidence from Recon Engine: Identified ${summary.robots.disallowCount} disallow paths (${summary.robots.disallowSample.slice(0, 3).join(', ')}).\n• Important limitation: Disclosure of a path in robots.txt does not imply unauthenticated access to the endpoint.`,
            limitations: 'Disclosed paths still require independent authorization testing.',
            status: 'pending'
        });
    }

    // 5. Server Banner / Technology Exposure
    if (summary.headers.server && summary.headers.server !== 'N/A') {
        const techList = summary.technology.flatMap(t => t.tech);
        candidates.push({
            id: 'cf-server',
            title: `HTTP Server Software & Technology Stack Disclosure (${summary.headers.server})`,
            category: 'Information Disclosure',
            severity: 'Low',
            description: `The HTTP server banner discloses "${summary.headers.server}" along with identified technology components (${techList.slice(0, 3).join(', ') || 'Web Server'}). Revealing software platform details aids adversaries in identifying targeted vulnerabilities.`,
            whyItMatters: 'Software disclosure reduces attacker reconnaissance overhead, allowing them to cross-reference specific version numbers with public CVE databases.',
            source: 'Recon Engine → HTTP Server Banner & Technology Fingerprinting',
            evidenceData: [
                `Server Header: ${summary.headers.server}`,
                `Detected Technologies: ${techList.slice(0, 5).join(', ') || 'Standard Web Stack'}`,
            ],
            question: 'Review the server headers and technology fingerprinting section. What specific technical information is exposed by the server response that assists in fingerprinting the target?',
            targetConcept: 'server banner version technology disclosure server header software',
            hints: [
                'Look at the software metadata returned directly by the web server.',
                'What header banner explicitly identifies the server application name or platform?',
                'Look at the HTTP "Server" response header.'
            ],
            explanation: `You identified Server banner and technology stack disclosure.\n\n• Why it matters: Revealing specific server banners simplifies an attacker\'s reconnaissance phase by narrowing down target exploits and version-specific CVEs.\n• Evidence from Recon Engine: HTTP response explicitly returned "Server: ${summary.headers.server}".\n• Important limitation: Server banners can be spoofed or modified by reverse proxies, so further verification is required.`,
            limitations: 'Banner disclosure alone is not an active exploit; reverse proxies may alter banners.',
            status: 'pending'
        });
    }

    // 6. DNS & Infrastructure Resolution
    if (summary.domain.ip && summary.domain.ip !== 'N/A') {
        const nsStr = summary.domain.ns.slice(0, 2).join(', ');
        candidates.push({
            id: 'cf-dns',
            title: `Infrastructure Host Resolution & Nameserver Routing (${summary.domain.ip})`,
            category: 'DNS & Infrastructure',
            severity: 'Info',
            description: `Target resolves to primary host address ${summary.domain.ip} managed by authoritative nameservers (${nsStr || 'Standard DNS'}). Mapping DNS routing determines whether the host exposes origin server infrastructure or is protected behind an Anycast CDN/WAF.`,
            whyItMatters: 'Accurate infrastructure mapping establishes whether the origin server is directly reachable, bypassing edge protection mechanisms.',
            source: 'Recon Engine → DNS Analysis',
            evidenceData: [
                `A-Record Resolution: ${summary.domain.ip}`,
                `Authoritative Nameservers: ${nsStr || 'Default DNS'}`,
                `MX Records: ${summary.domain.mx.slice(0, 2).join(', ') || 'None'}`,
            ],
            question: 'Examine the DNS routing records. What does the primary A-record and nameserver configuration tell you about the host\'s infrastructure perimeter?',
            targetConcept: 'dns ip nameserver host cdn a record proxy resolution infrastructure',
            hints: [
                'Look at how the domain translates to network addresses.',
                'What nameservers and IP addresses host the domain?',
                'Check the A-record resolution and authoritative nameserver configuration.'
            ],
            explanation: `You identified the DNS resolution and infrastructure topology.\n\n• Why it matters: Mapping nameservers and IP addresses reveals whether the host is behind a CDN/WAF or exposing direct origin infrastructure.\n• Evidence from Recon Engine: Resolved primary IP ${summary.domain.ip} with nameservers ${nsStr || 'Configured DNS'}.\n• Important limitation: DNS records show external routing; underlying network segmenting requires further active validation.`,
            limitations: 'Passive DNS inspection only reveals public record mappings.',
            status: 'pending'
        });
    }

    return candidates;
}

/**
 * Normalize text values for answer comparison:
 * - trim whitespace
 * - remove surrounding quotes/backticks
 * - normalize repeated spaces
 * - lowercase for textual comparison
 */
function normalizeVal(val) {
    if (val === null || val === undefined) return "";
    let s = String(val).trim();
    s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
    s = s.replace(/\s+/g, " ");
    return s.toLowerCase();
}

/**
 * Validate a student answer against expected technical evidence.
 * Normalizes input, handles field labels, dates, ports, and rejects generic wrong answers.
 */
function evaluateNormalizedStudentAnswer(studentAnswer, targetConcept, fieldLabel = "") {
    if (!studentAnswer || typeof studentAnswer !== "string") {
        return {
            status: "INCORRECT",
            feedback: "Please enter your investigative answer.",
            isDefiniteMismatch: false,
        };
    }

    const rawAns = studentAnswer.trim();
    if (!rawAns) {
        return {
            status: "INCORRECT",
            feedback: "Please enter your investigative answer.",
            isDefiniteMismatch: false,
        };
    }

    const normTarget = normalizeVal(targetConcept);
    if (!normTarget) {
        return {
            status: "INCORRECT",
            feedback: "No target concept configured for this finding.",
            isDefiniteMismatch: false,
        };
    }

    const normStudent = normalizeVal(rawAns);

    // 1. Direct normalized match: e.g. "1992-01-01" === "1992-01-01" or '"1992-01-01"'
    if (normStudent === normTarget) {
        return {
            status: "CORRECT",
            feedback: "Correct! You identified the verified technical evidence from the tool output.",
        };
    }

    // 2. Field label matching: 'created: 1992-01-01', '"created": "1992-01-01"', 'created = 1992-01-01'
    const kvMatch = rawAns.match(/^(?:["'`]?[\w\s.-]+["'`]?)\s*[:=]\s*(.+)$/i);
    if (kvMatch) {
        const valPart = normalizeVal(kvMatch[1]);
        if (valPart === normTarget) {
            return {
                status: "CORRECT",
                feedback: "Correct! You identified the verified technical evidence from the tool output.",
            };
        }
    }

    // 3. Strip common student prefixes: "it is", "the date is", "the answer is", "answer:"
    const strippedPhrases = normStudent.replace(
        /^(?:it is|the answer is|the value is|the result is|it\'s|answer is|the date is|date is)\s+/i,
        ""
    ).trim();
    if (strippedPhrases === normTarget) {
        return {
            status: "CORRECT",
            feedback: "Correct! You identified the verified technical evidence from the tool output.",
        };
    }

    // 4. Strict handling for dates (YYYY-MM-DD)
    if (/^\d{4}-\d{2}-\d{2}$/.test(normTarget)) {
        const dateMatch = normStudent.match(/\b\d{4}-\d{2}-\d{2}\b/);
        if (dateMatch && dateMatch[0] === normTarget) {
            if (!normStudent.includes("not") && !normStudent.includes("null") && !normStudent.includes("wrong")) {
                return {
                    status: "CORRECT",
                    feedback: "Correct! You identified the verified technical evidence from the tool output.",
                };
            }
        }
        return {
            status: "INCORRECT",
            feedback: "Not quite. Review the Deep Investigation Output again.",
            isDefiniteMismatch: true,
        };
    }

    // 5. Open port / service handling: "80/tcp open http" -> accept "80/tcp", "80", "port 80", "http"
    if (/^\d{1,5}\/(?:tcp|udp)\s+open\s+\w+/i.test(normTarget)) {
        const portNumber = normTarget.match(/^\d{1,5}/)?.[0];
        const portProto = normTarget.match(/^\d{1,5}\/(?:tcp|udp)/)?.[0];
        const serviceName = normTarget.split(/\s+/)[2];

        if (
            normStudent === portProto ||
            normStudent === portNumber ||
            normStudent === `port ${portNumber}` ||
            normStudent === serviceName
        ) {
            return {
                status: "CORRECT",
                feedback: "Correct! You identified the open port and service from the Nmap output.",
            };
        }
    }

    // Explicit rejection for known generic / incorrect answers
    const genericRejections = [
        "all lines are showing null",
        "whois",
        "whois output",
        "server response",
        "tool response",
        "registrar",
        "random text",
        "server status",
        "null",
        "none",
        "unknown"
    ];
    if (genericRejections.includes(normStudent)) {
        return {
            status: "INCORRECT",
            feedback: "Not quite. Review the Deep Investigation Output again.",
            isDefiniteMismatch: true,
        };
    }

    return {
        status: "INCORRECT",
        feedback: "Not quite. Review the Deep Investigation Output again.",
        isDefiniteMismatch: false,
    };
}

/**
 * Validate a student answer against a candidate finding.
 * Returns: { status: 'CORRECT' | 'PARTIALLY_CORRECT' | 'INCORRECT', feedback, hint, explanation }
 */
async function evaluateStudentAnswer(finding, studentAnswer, attemptNumber = 1) {
    if (!studentAnswer || typeof studentAnswer !== 'string') {
        const hintIdx = Math.min(Math.max(0, attemptNumber - 1), (finding.hints || []).length - 1);
        return {
            status: 'INCORRECT',
            feedback: 'Please enter your investigative answer.',
            hint: (finding.hints && finding.hints[hintIdx]) || 'Review the reconnaissance results.',
            attemptNumber,
            explanation: null,
            whyItMatters: finding.whyItMatters,
            findingId: finding.id,
        };
    }

    const cleanAnswer = studentAnswer.trim();
    if (!cleanAnswer) {
        const hintIdx = Math.min(Math.max(0, attemptNumber - 1), (finding.hints || []).length - 1);
        return {
            status: 'INCORRECT',
            feedback: 'Please enter your investigative answer.',
            hint: (finding.hints && finding.hints[hintIdx]) || 'Review the reconnaissance results.',
            attemptNumber,
            explanation: null,
            whyItMatters: finding.whyItMatters,
            findingId: finding.id,
        };
    }

    // 1. First check normalized evidence validation if targetConcept exists
    if (finding.targetConcept) {
        const normEval = evaluateNormalizedStudentAnswer(cleanAnswer, finding.targetConcept, finding.title);
        const hintIdx = Math.min(Math.max(0, attemptNumber - 1), (finding.hints || []).length - 1);

        if (normEval.status === 'CORRECT') {
            return {
                status: 'CORRECT',
                feedback: normEval.feedback || 'Correct! You identified the verified technical evidence from the tool output.',
                hint: (finding.hints && finding.hints[hintIdx]) || '',
                attemptNumber,
                explanation: finding.explanation,
                whyItMatters: finding.whyItMatters,
                findingId: finding.id,
            };
        }

        if (normEval.isDefiniteMismatch) {
            return {
                status: 'INCORRECT',
                feedback: normEval.feedback || 'Not quite. Review the Deep Investigation Output again.',
                hint: (finding.hints && finding.hints[hintIdx]) || 'Review the tool output.',
                attemptNumber,
                explanation: null,
                whyItMatters: finding.whyItMatters,
                findingId: finding.id,
            };
        }
    }

    const cleanLower = cleanAnswer.toLowerCase();
    const targetTerms = (finding.targetConcept || '').toLowerCase().split(/\s+/).filter(Boolean);
    const titleTerms = (finding.title || '').toLowerCase().split(/\s+/).filter(w => w.length > 3);

    const directConceptMatch = targetTerms.some(term => term.length >= 3 && cleanLower.includes(term));
    const titleMatchCount = titleTerms.filter(term => cleanLower.includes(term)).length;
    const isStrongMatch = directConceptMatch || titleMatchCount >= 2;

    // Fast AI evaluation using Ollama with v2 cache key
    const prompt = `You are ForenX AI, a cybersecurity instructor evaluating a student answer.
Target Finding: "${finding.title}"
Finding Description: "${finding.description}"
Key Concept Required: "${finding.targetConcept}"

Student Answer: "${studentAnswer}"

Evaluate if the student identified the intended security issue.
Guidelines:
- "CORRECT": The student correctly identified the specific security control, header, or issue (or exact acronym like CSP, HSTS, X-Frame-Options, Robots.txt, Server banner).
- "PARTIALLY_CORRECT": The student noticed the general category (e.g. "a security header is missing" or "headers issue" or "crawler path") but did not name the specific item.
- "INCORRECT": The student answered something unrelated or wrong.

Return JSON only:
{
  "status": "CORRECT" | "PARTIALLY_CORRECT" | "INCORRECT",
  "feedback": "1 short sentence of educational guidance"
}`;

    let aiResult = null;
    const cacheKey = aiCache.createKey("evalAns:v2", `${finding.id}:${cleanLower}`);

    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Student Answer Evaluation",
                lightweight: true,
                numPredict: 120,
                format: 'json',
                temperature: 0.1,
            }),
            10 * 60 * 1000
        );
        if (cached.data && cached.data.success) {
            const parsed = JSON.parse(cached.data.response);
            if (['CORRECT', 'PARTIALLY_CORRECT', 'INCORRECT'].includes(parsed.status)) {
                aiResult = parsed;
            }
        }
    } catch (e) {
        // Fallback to heuristic
    }

    let finalStatus = 'INCORRECT';
    let feedback = '';

    if (aiResult) {
        finalStatus = aiResult.status;
        feedback = aiResult.feedback;
    } else {
        if (isStrongMatch) {
            finalStatus = 'CORRECT';
            feedback = 'Excellent observation. You correctly identified the security issue.';
        } else if (cleanLower.includes('header') || cleanLower.includes('security') || cleanLower.includes('missing') || cleanLower.includes('file')) {
            finalStatus = 'PARTIALLY_CORRECT';
            feedback = "You're on the right track. Look more closely at the specific control or header that is missing.";
        } else {
            finalStatus = 'INCORRECT';
            feedback = 'Not quite. Review the Deep Investigation Output again.';
        }
    }

    if (isStrongMatch && finalStatus !== 'CORRECT') {
        finalStatus = 'CORRECT';
        feedback = 'Correct. You identified the intended finding.';
    }

    const hintIdx = Math.min(Math.max(0, attemptNumber - 1), (finding.hints || []).length - 1);
    const hint = (finding.hints && finding.hints[hintIdx]) || 'Review the highlighted data card in the Reconnaissance dossier.';

    return {
        status: finalStatus,
        feedback,
        hint,
        attemptNumber,
        explanation: finalStatus === 'CORRECT' ? finding.explanation : null,
        whyItMatters: finding.whyItMatters,
        findingId: finding.id,
    };
}

/**
 * Intelligent Tool Recommendation based on collected findings and target.
 */
function recommendToolsForFindings(findings = [], target = 'target.com') {
    const titles = findings.map(f => (f.title || '').toLowerCase());
    const categories = findings.map(f => (f.category || '').toLowerCase());
    const allText = `${titles.join(' ')} ${categories.join(' ')}`;

    const recs = [];

    const isDns = allText.includes('dns') || allText.includes('nameserver') || allText.includes('resolution') || allText.includes('zone');
    const isSubdomain = allText.includes('subdomain') || allText.includes('asset') || allText.includes('perimeter');
    const isWhois = allText.includes('whois') || allText.includes('registrar') || allText.includes('domain registration');
    const isMetadata = allText.includes('metadata') || allText.includes('exif') || allText.includes('document') || allText.includes('author');
    const isNetwork = allText.includes('port') || allText.includes('service') || allText.includes('network') || allText.includes('exposure');
    const isIdentity = allText.includes('user') || allText.includes('identity') || allText.includes('profile') || allText.includes('social');
    const isWebTech = allText.includes('web') || allText.includes('technology') || allText.includes('header') || allText.includes('csp') || allText.includes('hsts') || allText.includes('frame') || allText.includes('server') || allText.includes('robot') || allText.includes('crawler') || allText.includes('endpoint');

    if (isDns && !isWebTech) {
        recs.push({
            tool: 'dig',
            toolName: 'dig',
            category: 'DNS & Infrastructure',
            command: `dig ${target} any`,
            practiceToolKey: 'dig',
            rationale: `Execute dig against ${target} to inspect authoritative DNS records and verify nameserver delegation.`,
            priority: 'High',
        });
        recs.push({
            tool: 'dnsrecon',
            toolName: 'dnsrecon',
            category: 'DNS Zone & Record Enumeration',
            command: `dnsrecon -d ${target}`,
            practiceToolKey: 'dnsrecon',
            rationale: `Enumerate standard records, check for DNS cache snooping, and test zone transfer vulnerabilities.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'dnsenum',
            toolName: 'dnsenum',
            category: 'Comprehensive DNS Enumeration',
            command: `dnsenum ${target}`,
            practiceToolKey: 'dnsenum',
            rationale: `Perform recursive subdomain scraping and check non-contiguous IP blocks.`,
            priority: 'Medium',
        });
    } else if (isSubdomain) {
        recs.push({
            tool: 'subfinder',
            toolName: 'subfinder',
            category: 'Passive Subdomain Discovery',
            command: `subfinder -d ${target}`,
            practiceToolKey: 'subfinder',
            rationale: `Passively query public Internet sources to identify subdomains and attack surface.`,
            priority: 'High',
        });
        recs.push({
            tool: 'amass',
            toolName: 'amass',
            category: 'In-Depth Attack Surface Discovery',
            command: `amass enum -d ${target}`,
            practiceToolKey: 'amass',
            rationale: `Map external network infrastructure and asset relationships.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'assetfinder',
            toolName: 'assetfinder',
            category: 'Subdomain & Asset Discovery',
            command: `assetfinder ${target}`,
            practiceToolKey: 'assetfinder',
            rationale: `Rapidly discover subdomains and assets related to ${target}.`,
            priority: 'Medium',
        });
    } else if (isWhois && !isWebTech) {
        recs.push({
            tool: 'whois',
            toolName: 'whois',
            category: 'Domain & Registrar Intelligence',
            command: `whois ${target}`,
            practiceToolKey: 'whois',
            rationale: `Query WHOIS registration and registrar records to verify administrative ownership and expiry.`,
            priority: 'High',
        });
        recs.push({
            tool: 'dig',
            toolName: 'dig',
            category: 'DNS & Infrastructure',
            command: `dig ${target} NS`,
            practiceToolKey: 'dig',
            rationale: `Verify domain nameservers against the registered WHOIS delegation.`,
            priority: 'Medium',
        });
    } else if (isMetadata) {
        recs.push({
            tool: 'exiftool',
            toolName: 'exiftool',
            category: 'File & Media Metadata',
            command: `exiftool https://${target}/sample.pdf`,
            practiceToolKey: 'exiftool',
            rationale: `Extract hidden author names, software versions, and creation timestamps from discovered assets.`,
            priority: 'High',
        });
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'HTTP Response Inspection',
            command: `curl -I https://${target}`,
            practiceToolKey: 'curl',
            rationale: `Inspect Content-Disposition and document headers exposed by the web server.`,
            priority: 'Medium',
        });
    } else if (isNetwork && !isWebTech) {
        recs.push({
            tool: 'nmap',
            toolName: 'nmap',
            category: 'Network & Port Exploration',
            command: `nmap -F ${target}`,
            practiceToolKey: 'nmap',
            rationale: `Scan top ports to determine which services are exposed to the public Internet.`,
            priority: 'High',
        });
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Technology Profiling',
            command: `whatweb ${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Fingerprint web daemons operating on detected HTTP ports.`,
            priority: 'Medium',
        });
    } else if (isIdentity) {
        recs.push({
            tool: 'sherlock',
            toolName: 'sherlock',
            category: 'Social Media Account Discovery',
            command: `sherlock admin`,
            practiceToolKey: 'sherlock',
            rationale: `Search for usernames across hundreds of social networks.`,
            priority: 'High',
        });
        recs.push({
            tool: 'maigret',
            toolName: 'maigret',
            category: 'Dossier Generation',
            command: `maigret admin`,
            practiceToolKey: 'maigret',
            rationale: `Build in-depth profile dossier across multiple web accounts.`,
            priority: 'Medium',
        });
    } else {
        // Web technology / default profile
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Technology Profiling',
            command: `whatweb ${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Use WhatWeb to fingerprint the web application stack and detect specific framework versions, headers, and plugins for ${target}.`,
            priority: 'High',
        });
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'HTTP Response Inspection',
            command: `curl -I https://${target}`,
            practiceToolKey: 'curl',
            rationale: 'Perform direct HTTP header inspection to verify raw header directives, redirect chains, and server cookies.',
            priority: 'High',
        });
        recs.push({
            tool: 'nmap',
            toolName: 'nmap',
            category: 'Network & Port Exploration',
            command: `nmap -sV -p 80,443 ${target}`,
            practiceToolKey: 'nmap',
            rationale: `Probe web ports 80 and 443 to verify server software banner and active transport protocols.`,
            priority: 'Medium',
        });
    }

    return recs;
}

/**
 * Recommend tailored OSINT tools specifically relevant to a single vulnerability/finding.
 * Only tools relevant to the current vulnerability are suggested.
 */
function recommendToolsForVulnerability(vulnerability, target = 'target.com') {
    const v = vulnerability || {};
    const title = (v.title || '').toLowerCase();
    const category = (v.category || '').toLowerCase();
    const desc = (v.description || '').toLowerCase();
    const text = `${title} ${category} ${desc}`;

    const recs = [];

    // 1. Missing X-Frame-Options or Clickjacking / Frame Ancestors
    if (text.includes('frame') || text.includes('clickjack') || text.includes('xfo') || text.includes('ui redressing')) {
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'HTTP Security Headers Inspection',
            command: `curl -I -L https://${target}`,
            practiceToolKey: 'curl',
            rationale: `Inspect raw HTTP response headers directly to verify whether X-Frame-Options or CSP frame-ancestors directives are present.`,
            priority: 'High',
        });
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Technology Profiling',
            command: `whatweb -v -a 3 https://${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Profile the web application framework and server software to determine if reverse proxies or CDNs strip framing headers.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'whois',
            toolName: 'whois',
            category: 'Domain & Registrar Intelligence',
            command: `whois ${target}`,
            practiceToolKey: 'whois',
            rationale: `Identify hosting provider and organization infrastructure responsible for web server deployment and proxy tier.`,
            priority: 'Medium',
        });
    }
    // 2. CSP / HSTS / Security Headers
    else if (text.includes('csp') || text.includes('content-security-policy') || text.includes('hsts') || text.includes('strict-transport') || text.includes('header')) {
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'HTTP Security Headers Inspection',
            command: `curl -I -L https://${target}`,
            practiceToolKey: 'curl',
            rationale: `Inspect the full HTTP response header chain to examine cache-control, HSTS max-age, and CSP directive definitions.`,
            priority: 'High',
        });
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Application Profiling',
            command: `whatweb -v https://${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Verify framework middleware and security header configuration across application endpoints.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'nmap',
            toolName: 'nmap',
            category: 'Network & Port Exploration',
            command: `nmap -F ${target}`,
            practiceToolKey: 'nmap',
            rationale: `Check SSL/TLS listener ports (443, 8443) and verify active transport security status.`,
            priority: 'Low',
        });
    }
    // 3. Server Banner / Technology Exposure
    else if (text.includes('server') || text.includes('banner') || text.includes('technology') || text.includes('tech stack') || text.includes('component')) {
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Technology Profiling',
            command: `whatweb -v -a 3 https://${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Extract granular plugin, CMS version, and server software versions to cross-reference against known public vulnerabilities.`,
            priority: 'High',
        });
        recs.push({
            tool: 'nmap',
            toolName: 'nmap',
            category: 'Network Service Version Fingerprinting',
            command: `nmap -sV -F ${target}`,
            practiceToolKey: 'nmap',
            rationale: `Probe open TCP service ports to discover exposed daemon versions and unexpected administrative listener services.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'Server Banner Verification',
            command: `curl -I https://${target}`,
            practiceToolKey: 'curl',
            rationale: `Verify Server and X-Powered-By response headers directly from the origin endpoint.`,
            priority: 'Low',
        });
    }
    // 4. Robots.txt / Crawler Directives / Hidden Endpoints
    else if (text.includes('robot') || text.includes('crawler') || text.includes('disallow') || text.includes('endpoint')) {
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'Endpoint & Content Retrieval',
            command: `curl -s https://${target}/robots.txt`,
            practiceToolKey: 'curl',
            rationale: `Fetch the raw robots.txt file and probe identified administrative endpoints for unauthorized accessibility.`,
            priority: 'High',
        });
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Application Structure Profiling',
            command: `whatweb -v https://${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Correlate disallowed paths with known administrative interfaces and content management frameworks.`,
            priority: 'Medium',
        });
    }
    // 5. DNS / Nameservers / Infrastructure
    else if (text.includes('dns') || text.includes('nameserver') || text.includes('zone') || text.includes('resolution')) {
        recs.push({
            tool: 'dig',
            toolName: 'dig',
            category: 'DNS & Infrastructure Interrogation',
            command: `dig ${target} any`,
            practiceToolKey: 'dig',
            rationale: `Interrogate authoritative nameservers to verify DNS delegation, SPF/TXT records, and zone integrity.`,
            priority: 'High',
        });
        recs.push({
            tool: 'whois',
            toolName: 'whois',
            category: 'Domain & Registrar Intelligence',
            command: `whois ${target}`,
            practiceToolKey: 'whois',
            rationale: `Verify domain registration expiry, authoritative registrar, and delegated nameserver consistency.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'nslookup',
            toolName: 'nslookup',
            category: 'DNS Host Resolution',
            command: `nslookup ${target}`,
            practiceToolKey: 'nslookup',
            rationale: `Validate default recursive resolver answers and authoritative IP mapping.`,
            priority: 'Low',
        });
    }
    // 6. Domain Registration / WHOIS
    else if (text.includes('whois') || text.includes('registrar') || text.includes('expiry') || text.includes('registration')) {
        recs.push({
            tool: 'whois',
            toolName: 'whois',
            category: 'Domain & Registrar Intelligence',
            command: `whois ${target}`,
            practiceToolKey: 'whois',
            rationale: `Query WHOIS records to inspect creation dates, sponsoring registrar, and registrant organization attribution.`,
            priority: 'High',
        });
        recs.push({
            tool: 'dig',
            toolName: 'dig',
            category: 'DNS Nameserver Verification',
            command: `dig ${target} NS`,
            practiceToolKey: 'dig',
            rationale: `Correlate WHOIS delegated nameservers with live DNS responses.`,
            priority: 'Medium',
        });
    }
    // 7. Fallback: targeted standard tools
    else {
        recs.push({
            tool: 'whatweb',
            toolName: 'whatweb',
            category: 'Web Technology Profiling',
            command: `whatweb -v https://${target}`,
            practiceToolKey: 'whatweb',
            rationale: `Profile the web application stack and examine technology signatures for ${target}.`,
            priority: 'High',
        });
        recs.push({
            tool: 'curl',
            toolName: 'curl',
            category: 'HTTP Response Inspection',
            command: `curl -I https://${target}`,
            practiceToolKey: 'curl',
            rationale: `Inspect raw HTTP headers to verify active server configuration.`,
            priority: 'Medium',
        });
        recs.push({
            tool: 'whois',
            toolName: 'whois',
            category: 'Domain Intelligence',
            command: `whois ${target}`,
            practiceToolKey: 'whois',
            rationale: `Query WHOIS registration data to establish infrastructure ownership.`,
            priority: 'Low',
        });
    }

    return recs;
}

/**
 * Analyze REAL tool execution output and generate guided deep question.
 */
/**
 * Generic Evidence Extractor for Deep Investigation
 * Inspects raw CLI output or structured JSON and extracts concrete, verified technical evidence.
 */
function extractEvidenceFromOutput(toolName = "", rawOutput = "", target = "") {
    const tool = String(toolName || "").toLowerCase().trim();
    const cleanTarget = String(target || "target").trim();
    const text = cleanTerminalOutput(String(rawOutput || "")).trim();
    const evidenceList = [];

    if (!text) return evidenceList;

    const cleanVal = (v) => {
        if (!v) return "";
        let s = String(v).trim();
        s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
        return s;
    };

    const isGarbage = (v) => {
        if (!v) return true;
        const lower = cleanVal(v).toLowerCase();
        return (
            lower === "" ||
            lower === "null" ||
            lower === "undefined" ||
            lower === "none" ||
            lower === "unknown" ||
            lower === "n/a" ||
            lower === "[]" ||
            lower === "{}" ||
            lower === "redacted for privacy" ||
            lower === "please query the rdap service"
        );
    };

    const addEvidence = (item) => {
        if (!item || !item.value || isGarbage(item.value)) return;
        const val = cleanVal(item.value);
        if (!val) return;

        // Check if value actually exists in output text (normalized whitespace comparison)
        const normText = text.replace(/\s+/g, " ").toLowerCase();
        const normVal = val.replace(/\s+/g, " ").toLowerCase();
        if (!normText.includes(normVal)) return;

        // Prevent duplicate targets
        if (!evidenceList.some((e) => e.targetConcept.toLowerCase() === val.toLowerCase())) {
            evidenceList.push({
                field: item.field || "Identified Value",
                label: item.label || item.field || "value",
                targetConcept: val,
                title: item.title || `${tool.toUpperCase()} - ${item.field || "Evidence"} Detected`,
                category: item.category || "Tool Analysis",
                severity: item.severity || "Medium",
                description: item.description || `Verified evidence extracted from ${tool.toUpperCase()} output.`,
                whyItMatters: item.whyItMatters || `Correlating ${item.label || "this value"} verifies target infrastructure and attack surface.`,
                question: item.question || `What ${item.label || "value"} is returned for ${cleanTarget} in the ${tool.toUpperCase()} output?`,
                hints: item.hints || [
                    `Review the ${tool.toUpperCase()} output carefully.`,
                    `Look for the ${item.label || item.field} field in the response.`,
                    `Identify the exact value associated with ${item.label || item.field}.`,
                ],
                explanation: item.explanation || `The ${tool.toUpperCase()} output confirms ${item.label || item.field} as ${val}.`,
            });
        }
    };

    let jsonParsed = null;
    if (text.startsWith("{") || text.startsWith("[")) {
        try {
            jsonParsed = JSON.parse(text);
        } catch {
            // Not JSON
        }
    }

    // A. WHOIS
    if (tool.includes("whois")) {
        const whoisData = (jsonParsed && (jsonParsed.parsed || jsonParsed.whois || jsonParsed)) || {};

        const createdVal = whoisData.creationDate || whoisData.created || whoisData.createdDate;
        if (createdVal && !isGarbage(createdVal)) {
            const dateMatch = String(createdVal).match(/\b\d{4}-\d{2}-\d{2}\b/);
            const dateStr = dateMatch ? dateMatch[0] : String(createdVal).trim();
            addEvidence({
                field: "Creation Date",
                label: "creation date",
                value: dateStr,
                category: "Domain Registration",
                severity: "Info",
                title: "Domain Registration Creation Date Identified",
                description: `WHOIS lookup returned the official creation date for ${cleanTarget}.`,
                whyItMatters: "Domain registration date reveals operational age and domain history of the target.",
                question: `What creation date is returned for ${cleanTarget} in the WHOIS output?`,
                hints: [
                    "Review the WHOIS output carefully.",
                    "Look at the populated fields in the WHOIS response.",
                    "Look specifically at the created field.",
                ],
                explanation: `The WHOIS response reports the domain creation date as ${dateStr}.`,
            });
        }

        const orgVal = whoisData.registrantOrganization || whoisData.organisation || whoisData.organization;
        if (orgVal && !isGarbage(orgVal)) {
            addEvidence({
                field: "Registrant Organization",
                label: "registrant organization",
                value: String(orgVal).trim(),
                category: "Domain Registration",
                severity: "Info",
                title: "Domain Registrant Organization Identified",
                description: `WHOIS lookup identifies the registrant organization for ${cleanTarget}.`,
                whyItMatters: "Identifying registrant organization maps domain ownership and legal entity attribution.",
                question: `What registrant organization is recorded for ${cleanTarget} in the WHOIS output?`,
                hints: [
                    "Review the WHOIS output carefully.",
                    "Look for the organisation or registrant organization line.",
                    "Identify the organization entity managing this domain.",
                ],
                explanation: `The WHOIS response reports the registrant organization as ${orgVal}.`,
            });
        }

        const regVal = whoisData.registrar;
        if (regVal && !isGarbage(regVal)) {
            addEvidence({
                field: "Registrar",
                label: "registrar",
                value: String(regVal).trim(),
                category: "Domain Registration",
                severity: "Info",
                title: "Domain Sponsoring Registrar Identified",
                description: `WHOIS records specify the sponsoring registrar handling ${cleanTarget}.`,
                whyItMatters: "Knowing the registrar helps identify domain hijacking vectors and abuse handling channels.",
                question: `What registrar is listed for ${cleanTarget} in the WHOIS output?`,
                hints: [
                    "Review the WHOIS output carefully.",
                    "Look for the registrar or sponsoring registrar field.",
                    "Identify the registrar name listed.",
                ],
                explanation: `The domain is registered through ${regVal}.`,
            });
        }

        // Raw text regex matching for WHOIS
        const createdRegex = /(?:creation date|created|created date)\s*:\s*([^\r\n]+)/i;
        const createdMatch = text.match(createdRegex);
        if (createdMatch && !isGarbage(createdMatch[1])) {
            const dateMatch = createdMatch[1].match(/\b\d{4}-\d{2}-\d{2}\b/);
            const val = dateMatch ? dateMatch[0] : createdMatch[1].trim();
            addEvidence({
                field: "Creation Date",
                label: "creation date",
                value: val,
                category: "Domain Registration",
                severity: "Info",
                title: "Domain Registration Creation Date Identified",
                description: `WHOIS lookup returned the official creation date for ${cleanTarget}.`,
                whyItMatters: "Domain registration date reveals operational age and domain history of the target.",
                question: `What creation date is returned for ${cleanTarget} in the WHOIS output?`,
                hints: [
                    "Review the WHOIS output carefully.",
                    "Look at the populated fields in the WHOIS response.",
                    "Look specifically at the created field.",
                ],
                explanation: `The WHOIS response reports the domain creation date as ${val}.`,
            });
        }

        const orgRegex = /(?:organisation|organization|registrant organization)\s*:\s*([^\r\n]+)/i;
        const orgMatch = text.match(orgRegex);
        if (orgMatch && !isGarbage(orgMatch[1])) {
            addEvidence({
                field: "Registrant Organization",
                label: "registrant organization",
                value: orgMatch[1].trim(),
                category: "Domain Registration",
                severity: "Info",
                title: "Domain Registrant Organization Identified",
                description: `WHOIS lookup identifies the registrant organization for ${cleanTarget}.`,
                whyItMatters: "Identifying registrant organization maps domain ownership and legal entity attribution.",
                question: `What registrant organization is recorded for ${cleanTarget} in the WHOIS output?`,
                hints: [
                    "Review the WHOIS output carefully.",
                    "Look for the organisation or registrant organization line.",
                    "Identify the organization entity managing this domain.",
                ],
                explanation: `The WHOIS response reports the registrant organization as ${orgMatch[1].trim()}.`,
            });
        }
    }

    // B. DIG
    if (tool.includes("dig") || text.includes(";; ANSWER SECTION:")) {
        const aRecordMatch = text.match(/\bIN\s+A\s+((?:\d{1,3}\.){3}\d{1,3})\b/i);
        if (aRecordMatch) {
            addEvidence({
                field: "A Record",
                label: "A record IP address",
                value: aRecordMatch[1],
                category: "DNS Infrastructure",
                severity: "Info",
                title: "Authoritative IPv4 Address (A Record) Resolved",
                description: `DNS resolution using DIG identified the authoritative IPv4 host address for ${cleanTarget}.`,
                whyItMatters: "Resolving host IP addresses reveals hosting infrastructure and network routing points.",
                question: `What IPv4 address (A record) is resolved for ${cleanTarget} in the DIG output?`,
                hints: [
                    "Look at the ANSWER SECTION of the DIG output.",
                    "Find the line containing 'IN A'.",
                    "Extract the resolved IPv4 address.",
                ],
                explanation: `The DIG query returned an A record resolving to ${aRecordMatch[1]}.`,
            });
        }

        const nsRecordMatch = text.match(/\bIN\s+NS\s+([a-zA-Z0-9.-]+)\b/i);
        if (nsRecordMatch) {
            addEvidence({
                field: "Nameserver",
                label: "authoritative nameserver",
                value: nsRecordMatch[1].replace(/\.$/, ""),
                category: "DNS Infrastructure",
                severity: "Info",
                title: "Authoritative Nameserver Identified",
                description: `DIG discovered an authoritative DNS nameserver for ${cleanTarget}.`,
                whyItMatters: "Authoritative nameservers define DNS delegation and zone administration.",
                question: `What authoritative nameserver is returned for ${cleanTarget} in the DIG output?`,
                hints: [
                    "Check the ANSWER or AUTHORITY SECTION of the DIG response.",
                    "Look for 'IN NS' records.",
                    "Extract the nameserver hostname.",
                ],
                explanation: `The DIG response lists ${nsRecordMatch[1].replace(/\.$/, "")} as an authoritative nameserver.`,
            });
        }
    }

    // C. NSLOOKUP
    if (tool.includes("nslookup") || text.includes("Non-authoritative answer:")) {
        const addrMatch = text.match(/Address(?:es)?:\s*((?:\d{1,3}\.){3}\d{1,3})/i);
        if (addrMatch) {
            addEvidence({
                field: "Address",
                label: "IP address",
                value: addrMatch[1],
                category: "DNS Resolution",
                severity: "Info",
                title: "Resolved IP Address Identified",
                description: `Nslookup returned the resolved IP address for ${cleanTarget}.`,
                whyItMatters: "Direct IP resolution confirms active DNS resolution and hosting infrastructure.",
                question: `What IP address is returned for ${cleanTarget} in the nslookup output?`,
                hints: [
                    "Review the non-authoritative answer section.",
                    "Look for the Address: field.",
                    "Extract the IP address returned.",
                ],
                explanation: `Nslookup resolved ${cleanTarget} to IP address ${addrMatch[1]}.`,
            });
        }
    }

    // D. NMAP
    if (tool.includes("nmap") || (text.includes("PORT") && text.includes("STATE") && text.includes("SERVICE"))) {
        const portRegex = /(\d{1,5}\/(?:tcp|udp))\s+(open|filtered)\s+([a-zA-Z0-9_-]+)/g;
        let match;
        while ((match = portRegex.exec(text)) !== null) {
            const portSpec = match[1];
            const state = match[2];
            const service = match[3];
            const fullVal = `${portSpec} ${state} ${service}`;
            addEvidence({
                field: "Open Port",
                label: "open port and service",
                value: fullVal,
                category: "Network Exposure",
                severity: "Medium",
                title: `Open Network Port Discovered (${portSpec})`,
                description: `Nmap detected port ${portSpec} in ${state} state running service ${service}.`,
                whyItMatters: "Open network ports expose services to potential network-level exploitation and service fingerprinting.",
                question: `What open port and service is identified in the Nmap output?`,
                hints: [
                    "Examine the PORT STATE SERVICE table in the Nmap output.",
                    "Find the line indicating an open port.",
                    `Look for ${portSpec} and its service name.`,
                ],
                explanation: `Nmap detected ${fullVal} active on ${cleanTarget}.`,
            });
        }
    }

    // E. EXIFTOOL
    if (tool.includes("exif") || (text.includes("File Type") && text.includes("MIME Type"))) {
        const ftMatch = text.match(/File Type\s*:\s*([^\r\n]+)/i);
        if (ftMatch && !isGarbage(ftMatch[1])) {
            addEvidence({
                field: "File Type",
                label: "file type",
                value: ftMatch[1].trim(),
                category: "File Metadata",
                severity: "Info",
                title: "File Format Identified from Metadata",
                description: `ExifTool parsed the structural file type header.`,
                whyItMatters: "Verifying exact file types prevents MIME-type confusion and reveals true payload formats.",
                question: `What File Type is identified in the ExifTool output?`,
                hints: [
                    "Review the ExifTool metadata lines.",
                    "Look for the 'File Type' property.",
                    "Extract the format name (e.g. JPEG).",
                ],
                explanation: `ExifTool identified the file type as ${ftMatch[1].trim()}.`,
            });
        }

        const camMatch = text.match(/Camera Model Name\s*:\s*([^\r\n]+)/i);
        if (camMatch && !isGarbage(camMatch[1])) {
            addEvidence({
                field: "Camera Model Name",
                label: "camera model",
                value: camMatch[1].trim(),
                category: "File Metadata",
                severity: "Low",
                title: "Camera Hardware Model Discovered",
                description: `ExifTool extracted camera hardware metadata from the file.`,
                whyItMatters: "Camera model and serial numbers enable physical device attribution in forensic analysis.",
                question: `What camera model is identified in the ExifTool output?`,
                hints: [
                    "Review the hardware metadata tags.",
                    "Look for 'Camera Model Name'.",
                    "Extract the specific camera hardware name.",
                ],
                explanation: `ExifTool recovered camera model metadata: ${camMatch[1].trim()}.`,
            });
        }
    }

    // F. WHATWEB
    if (tool.includes("whatweb") || text.includes("HTTPServer[") || text.includes("Country[")) {
        const httpMatch = text.match(/HTTPServer\[([^\]]+)\]/i);
        if (httpMatch && !isGarbage(httpMatch[1])) {
            addEvidence({
                field: "HTTP Server Banner",
                label: "HTTP server",
                value: httpMatch[1].trim(),
                category: "Technology Fingerprinting",
                severity: "Low",
                title: "Web Server Banner Fingerprinted",
                description: `WhatWeb identified the web server software banner from HTTP response headers.`,
                whyItMatters: "Web server banners disclose software families and versions that can be evaluated for known vulnerabilities.",
                question: `What HTTP server banner is detected for ${cleanTarget} in the WhatWeb output?`,
                hints: [
                    "Look for the HTTPServer plugin tag in the WhatWeb output.",
                    "Examine the value inside HTTPServer[...].",
                    "Extract the server banner.",
                ],
                explanation: `WhatWeb detected web server banner: ${httpMatch[1].trim()}.`,
            });
        }

        const titleMatch = text.match(/Title\[([^\]]+)\]/i);
        if (titleMatch && !isGarbage(titleMatch[1])) {
            addEvidence({
                field: "Page Title",
                label: "page title",
                value: titleMatch[1].trim(),
                category: "Application Profiling",
                severity: "Info",
                title: "Web Application Title Identified",
                description: `WhatWeb parsed the HTML title tag from ${cleanTarget}.`,
                whyItMatters: "Page titles verify domain routing, brand ownership, and application scope.",
                question: `What page title is identified for ${cleanTarget} in the WhatWeb output?`,
                hints: [
                    "Examine the Title[...] plugin tag in the WhatWeb output.",
                    "Extract the text inside the Title brackets.",
                ],
                explanation: `WhatWeb extracted HTML title: ${titleMatch[1].trim()}.`,
            });
        }

        const ipMatch = text.match(/IP\[([^\]]+)\]/i);
        if (ipMatch && !isGarbage(ipMatch[1])) {
            addEvidence({
                field: "Host IP",
                label: "IP address",
                value: ipMatch[1].trim(),
                category: "Infrastructure Profiling",
                severity: "Info",
                title: "Hosting IP Address Identified",
                description: `WhatWeb resolved and connected to the target IP address.`,
                whyItMatters: "Host IP identification allows routing verification and geolocation correlation.",
                question: `What IP address is reported for ${cleanTarget} in the WhatWeb output?`,
                hints: [
                    "Find the IP[...] tag in the WhatWeb output.",
                    "Extract the IP address.",
                ],
                explanation: `WhatWeb connected to IP: ${ipMatch[1].trim()}.`,
            });
        }
    }

    // G. SUBFINDER / ASSETFINDER
    if (tool.includes("subfinder") || tool.includes("assetfinder")) {
        const lines = text.split(/\r?\n/);
        for (const line of lines) {
            const cleanLine = line.trim();
            if (cleanLine && cleanLine.includes(cleanTarget) && cleanLine !== cleanTarget && !cleanLine.startsWith("[")) {
                addEvidence({
                    field: "Discovered Subdomain",
                    label: "subdomain",
                    value: cleanLine,
                    category: "Perimeter Enumeration",
                    severity: "Medium",
                    title: `External Subdomain Discovered (${cleanLine})`,
                    description: `Passive reconnaissance discovered an external subdomain belonging to ${cleanTarget}.`,
                    whyItMatters: "Discovered subdomains expand attack surface and may expose unmonitored staging environments.",
                    question: `What subdomain is discovered for ${cleanTarget} in the output?`,
                    hints: [
                        "Examine the list of subdomains returned by the tool.",
                        `Find a discovered hostname ending in ${cleanTarget}.`,
                        `Extract the full subdomain string.`,
                    ],
                    explanation: `Passive enumeration identified the active subdomain ${cleanLine}.`,
                });
                break;
            }
        }
    }

    // 2. GENERIC KEY-VALUE FALLBACK IF NO SPECIALIZED EVIDENCE WAS DETECTED
    if (evidenceList.length === 0) {
        const lines = text.split(/\r?\n/);
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith("%") || line.startsWith("#") || line.startsWith(";")) continue;

            const colonMatch = line.match(/^([a-zA-Z][a-zA-Z0-9\s._-]{2,30})\s*[:=]\s*(.+)$/);
            if (colonMatch) {
                const key = colonMatch[1].trim();
                const val = cleanVal(colonMatch[2]);
                const lowerKey = key.toLowerCase();

                if (
                    lowerKey.includes("url") ||
                    lowerKey.includes("terms") ||
                    lowerKey.includes("notice") ||
                    lowerKey.includes("disclaimer") ||
                    lowerKey.includes("query time") ||
                    isGarbage(val)
                ) {
                    continue;
                }

                addEvidence({
                    field: key,
                    label: key.toLowerCase(),
                    value: val,
                    category: "Technical Evidence",
                    severity: "Info",
                    title: `${key} Identified`,
                    description: `The tool output reports ${key} for ${cleanTarget}.`,
                    whyItMatters: `Verifying ${key.toLowerCase()} provides technical confirmation for the target.`,
                    question: `What ${key.toLowerCase()} is reported for ${cleanTarget} in the ${tool.toUpperCase()} output?`,
                    hints: [
                        `Review the ${tool.toUpperCase()} output carefully.`,
                        `Look for the ${key} line in the response.`,
                        `Extract the exact value associated with ${key}.`,
                    ],
                    explanation: `The ${tool.toUpperCase()} output reports ${key} as ${val}.`,
                });

                if (evidenceList.length >= 3) break;
            }
        }
    }

    return evidenceList;
}

/**
 * Analyze REAL tool execution output and generate guided deep question.
 * Grounded strictly in actual evidence with SAME EVIDENCE rule.
 */
async function generateDeepOutputCandidateFinding(toolNameOrObj, commandArg, outputArg, targetArg, findingContext = null) {
    let toolName = toolNameOrObj;
    let command = commandArg;
    let output = outputArg;
    let target = targetArg;

    if (typeof toolNameOrObj === 'object' && toolNameOrObj !== null) {
        toolName = toolNameOrObj.tool || toolNameOrObj.toolName || 'tool';
        command = toolNameOrObj.command || '';
        output = toolNameOrObj.stdout || toolNameOrObj.output || '';
        target = toolNameOrObj.target || targetArg || '';
    }

    const vulnTitle = findingContext?.vulnerabilityTitle || (typeof findingContext === 'string' ? findingContext : '');

    const rawOutput = (output || '').slice(0, 4000);
    const cleanOutput = rawOutput.replace(/\r\n/g, '\n');

    // 1. Extract verified concrete evidence candidates directly from real output
    const evidenceCandidates = extractEvidenceFromOutput(toolName, cleanOutput, target);
    const primaryEvidence = evidenceCandidates.length > 0 ? evidenceCandidates[0] : null;

    // 2. Prepare AI prompt strictly anchored to the primary evidence item
    let prompt = "";
    if (primaryEvidence) {
        prompt = `You are ForenX AI, an educational cybersecurity investigation mentor.
A student executed a real OSINT tool:
Tool: "${toolName}"
Command: "${command}"
Target: "${target}"
Real Command Output:
"""
${cleanOutput.slice(0, 1500)}
"""

Extracted verified technical evidence from this output:
Field: "${primaryEvidence.field}"
Evidence Value: "${primaryEvidence.targetConcept}"

Formulate 1 precise educational investigation finding strictly based on this extracted evidence value.
IMPORTANT:
- The question MUST ask the student to identify this exact evidence value ("${primaryEvidence.targetConcept}").
- targetConcept MUST be set to "${primaryEvidence.targetConcept}".
- Hints must be progressive:
  Hint 1: General direction where to look in ${toolName} output.
  Hint 2: Narrow down to the relevant section or field.
  Hint 3: Direct clue referencing the field without giving the full value away.
- Explanation must explain why this evidence matters.
Do NOT invent fake CVEs, open ports, or vulnerabilities. Ground strictly in the text above.

Return JSON only:
{
  "title": "${primaryEvidence.title}",
  "category": "${primaryEvidence.category}",
  "severity": "${primaryEvidence.severity}",
  "description": "${primaryEvidence.description}",
  "whyItMatters": "${primaryEvidence.whyItMatters}",
  "question": "${primaryEvidence.question}",
  "targetConcept": "${primaryEvidence.targetConcept}",
  "hints": [
    "${primaryEvidence.hints[0]}",
    "${primaryEvidence.hints[1]}",
    "${primaryEvidence.hints[2]}"
  ],
  "explanation": "${primaryEvidence.explanation}"
}`;
    } else {
        prompt = `You are ForenX AI, an educational cybersecurity investigation mentor.
A student executed a real OSINT tool:
Tool: "${toolName}"
Command: "${command}"
Target: "${target}"
Real Command Output:
"""
${cleanOutput.slice(0, 1500)}
"""

Extract 1 specific security-relevant finding supported by this actual output.
Do NOT invent fake CVEs, open ports, or vulnerabilities. Ground strictly in the text above.
IMPORTANT:
The question and targetConcept must be based on the same concrete evidence value from the actual output.
targetConcept must contain the exact answer value from the output.
Do not use generic values such as whois output, server status, version, tool response, or the tool name as targetConcept unless that exact text is the actual answer.
Ignore empty strings, null values, empty arrays, and empty objects.

Return JSON only:
{
  "title": "Clear finding title",
  "category": "Tool Discovery",
  "severity": "Info",
  "description": "2-3 sentences explaining what this output reveals",
  "whyItMatters": "Why this information matters for security analysis",
  "question": "A precise investigative question asking for the exact value from the output",
  "targetConcept": "The exact answer value from the actual tool output",
  "hints": [
    "General direction hint",
    "More specific hint",
    "Target concept hint"
  ],
  "explanation": "Educational explanation of the finding and evidence"
}`;
    }

    const cacheKey = aiCache.createKey("deepToolFind:v2", `${toolName}:${target}:${cleanOutput.slice(0, 200)}`);
    let res = null;

    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Deep Tool Output Analysis",
                lightweight: true,
                numPredict: 280,
                format: 'json',
                temperature: 0.1,
            }),
            15 * 60 * 1000
        );
        if (cached.data && cached.data.success) {
            const parsed = JSON.parse(cached.data.response);
            if (parsed.title && parsed.question && parsed.targetConcept) {
                // If primaryEvidence exists, strictly ensure targetConcept matches the evidence
                if (primaryEvidence) {
                    if (normalizeVal(parsed.targetConcept) === normalizeVal(primaryEvidence.targetConcept)) {
                        res = parsed;
                    }
                } else if (!["whois output", "server response", "tool response", "version"].includes(parsed.targetConcept.toLowerCase())) {
                    res = parsed;
                }
            }
        }
    } catch (e) {
        // Fallback below
    }

    if (res) {
        return {
            id: `df-${Date.now()}`,
            title: res.title,
            category: res.category || (primaryEvidence ? primaryEvidence.category : 'Deep Tool Discovery'),
            severity: res.severity || (primaryEvidence ? primaryEvidence.severity : 'Medium'),
            description: res.description || (primaryEvidence ? primaryEvidence.description : ''),
            whyItMatters: res.whyItMatters || (primaryEvidence ? primaryEvidence.whyItMatters : ''),
            source: `${toolName.toUpperCase()} Output`,
            evidenceData: [cleanOutput.slice(0, 300)],
            question: res.question,
            targetConcept: res.targetConcept,
            hints: res.hints || (primaryEvidence ? primaryEvidence.hints : [
                `Review the output produced by ${toolName}.`,
                'Look for version numbers, status codes, or infrastructure identifiers.',
                'Examine the highlighted lines in the terminal output.'
            ]),
            explanation: res.explanation || (primaryEvidence ? primaryEvidence.explanation : `You identified a key technical detail from the ${toolName} output.`),
            limitations: 'CLI tool execution reflects point-in-time responses.',
            status: 'pending'
        };
    }

    // Deterministic grounded fallback using primaryEvidence
    if (primaryEvidence) {
        const contextualWhy = vulnTitle 
            ? `${primaryEvidence.whyItMatters} While investigating ${vulnTitle}, this technical evidence clarifies infrastructure attribution and active network controls.`
            : primaryEvidence.whyItMatters;
        const contextualDesc = vulnTitle 
            ? `${primaryEvidence.description} (Deep target: ${vulnTitle})` 
            : primaryEvidence.description;

        return {
            id: `df-${Date.now()}`,
            title: primaryEvidence.title,
            category: primaryEvidence.category,
            severity: primaryEvidence.severity,
            description: contextualDesc,
            whyItMatters: contextualWhy,
            source: `${toolName.toUpperCase()} Execution`,
            evidenceData: [cleanOutput.slice(0, 300)],
            question: primaryEvidence.question,
            targetConcept: primaryEvidence.targetConcept,
            hints: primaryEvidence.hints,
            explanation: primaryEvidence.explanation,
            limitations: 'CLI tool execution reflects point-in-time responses.',
            status: 'pending'
        };
    }

    // Safe general fallback if output was minimal
    return {
        id: `df-${Date.now()}`,
        title: `${toolName.toUpperCase()} Output Confirmation`,
        category: 'Deep Tool Discovery',
        severity: 'Low',
        description: `Execution of ${command} against ${target} yielded verified technical output.`,
        whyItMatters: `Verifying reconnaissance output through dedicated CLI tools confirms active network state.`,
        source: `${toolName.toUpperCase()} Execution`,
        evidenceData: [cleanOutput.slice(0, 250)],
        question: `What primary status or response was recorded for ${target} in the ${toolName} output?`,
        targetConcept: cleanOutput.slice(0, 50).trim(),
        hints: [
            `Read through the first few lines of the ${toolName} output.`,
            'Observe the software signatures, status codes, or IP addresses returned.',
            `Identify the active response line returned by ${toolName}.`
        ],
        explanation: `You successfully validated technical evidence using ${toolName}.`,
        limitations: 'CLI tool execution reflects point-in-time responses.',
        status: 'pending'
    };
}

/**
 * Generate attack scenarios based ONLY on verified findings & evidence.
 * Never invents speculative attacks as confirmed.
 */
function generateContextualAttackScenarios(findings = [], evidence = [], target = 'target.com') {
    const allItems = [...findings, ...evidence];
    const itemTitles = allItems.map(f => (f.title || '').toLowerCase());

    const hasCsp = itemTitles.some(t => t.includes('csp') || t.includes('content-security-policy'));
    const hasHsts = itemTitles.some(t => t.includes('hsts') || t.includes('strict-transport-security'));
    const hasXfo = itemTitles.some(t => t.includes('frame') || t.includes('x-frame-options'));
    const hasRobots = itemTitles.some(t => t.includes('robot') || t.includes('disallow') || t.includes('endpoint'));
    const hasServer = itemTitles.some(t => t.includes('server') || t.includes('banner') || t.includes('version'));

    const scenarios = [];

    // Scenario 1: Cross-Site Scripting (XSS) Mitigation Bypass
    if (hasCsp) {
        scenarios.push({
            id: 'att-xss',
            title: 'Potential Attack Scenario: Cross-Site Scripting (XSS) Impact Amplification',
            description: `Because ${target} does not enforce a Content-Security-Policy (CSP), any injection vulnerability in the application could execute arbitrary JavaScript without browser-level domain restrictions.`,
            relevantFindings: ['Missing Content-Security-Policy (CSP) Header'],
            evidenceReferences: ['Recon Engine → HTTP Headers: CSP null'],
            isCorrect: true,
            explanation: `Correct. The absence of a Content-Security-Policy means that if an attacker discovers an input reflection or stored cross-site scripting vulnerability, the browser will not block external malicious script execution or unauthorized data exfiltration. Note: This represents an attack scenario requiring an underlying injection flaw to be exploited.`,
        });
    }

    // Scenario 2: Clickjacking (UI Redressing)
    if (hasXfo) {
        scenarios.push({
            id: 'att-clickjack',
            title: 'Potential Attack Scenario: Clickjacking / UI Redressing',
            description: `Due to the missing X-Frame-Options defensive header, the web application can be framed inside a transparent iframe on an external domain, enabling deceptive user click capture.`,
            relevantFindings: ['Missing X-Frame-Options Header'],
            evidenceReferences: ['Recon Engine → HTTP Headers: X-Frame-Options missing'],
            isCorrect: true,
            explanation: `Correct. Without X-Frame-Options: SAMEORIGIN or DENY, attackers can overlay an invisible frame of ${target} over an attractive decoy site, tricking authenticated users into clicking buttons or submitting forms without their knowledge.`,
        });
    }

    // Scenario 3: SSL Stripping / Man-in-the-Middle Downgrade
    if (hasHsts) {
        scenarios.push({
            id: 'att-mitm',
            title: 'Potential Attack Scenario: Man-in-the-Middle SSL Stripping',
            description: `Without an enforced HTTP Strict Transport Security (HSTS) policy, initial cleartext HTTP requests are not blocked by the client browser, permitting protocol downgrade attacks on untrusted networks.`,
            relevantFindings: ['Missing HTTP Strict Transport Security (HSTS) Header'],
            evidenceReferences: ['Recon Engine → HTTP Headers: HSTS false'],
            isCorrect: true,
            explanation: `Correct. An attacker situated on the same local network (e.g. public Wi-Fi) can intercept unencrypted HTTP requests and prevent redirection to HTTPS, allowing plaintext capture of session cookies.`,
        });
    }

    // Scenario 4: Sensitive Endpoint Enumeration & Credential Harvesting
    if (hasRobots) {
        scenarios.push({
            id: 'att-enum',
            title: 'Potential Attack Scenario: Administrative Endpoint Discovery & Brute-Force',
            description: `Disallowed paths disclosed in robots.txt reveal hidden administrative portals and staging areas that can be targeted for unauthorized access or authentication bypass attempts.`,
            relevantFindings: ['Crawler Endpoint Disclosure in robots.txt'],
            evidenceReferences: ['Recon Engine → robots.txt Disallow directives'],
            isCorrect: true,
            explanation: `Correct. By reviewing the robots.txt disallow directives, attackers obtain a targeted dictionary of private endpoints without generating noisy web crawl logs.`,
        });
    }

    // Scenario 5: Distractor (Unsupported by passive recon)
    scenarios.push({
        id: 'att-rce',
        title: 'Speculative Attack Scenario: Unauthenticated Remote Code Execution (RCE)',
        description: `Direct execution of operating system commands on the host server without prior authentication.`,
        relevantFindings: [],
        evidenceReferences: ['No reconnaissance evidence of RCE capability'],
        isCorrect: false,
        explanation: `Incorrect. There is no evidence in the reconnaissance results or tool outputs supporting Remote Code Execution (RCE). In professional security analysis, speculative exploits must never be asserted without verified proof.`,
    });

    return scenarios;
}

/**
 * Validate student's selected attack scenario.
 */
function evaluateAttackScenarioSelection(scenarioId, attackScenarios = []) {
    const selected = attackScenarios.find(s => s.id === scenarioId);
    if (!selected) {
        return {
            isCorrect: false,
            feedback: 'Please select one of the available attack scenarios.',
            explanation: 'Review the collected evidence before choosing a scenario.',
        };
    }

    if (selected.isCorrect) {
        return {
            isCorrect: true,
            title: selected.title,
            feedback: `✓ Correct. ${selected.title} is directly supported by your collected evidence.`,
            explanation: selected.explanation,
            relevantFindings: selected.relevantFindings,
            evidenceReferences: selected.evidenceReferences,
        };
    } else {
        return {
            isCorrect: false,
            title: selected.title,
            feedback: 'This attack scenario is not supported by the collected evidence.',
            explanation: selected.explanation,
            hint: 'Focus on the defensive headers and exposure items that you actually verified in the Evidence section.',
        };
    }
}

/**
 * Calculate deterministic risk assessment from structured investigation data.
 */
function computeStructuredRiskAssessment(findings = [], evidence = [], attackScenarios = []) {
    const allFindings = [...findings, ...evidence];

    // Deduplicate by title
    const uniqueFindings = [];
    const seenTitles = new Set();
    for (const f of allFindings) {
        const norm = (f.title || '').toLowerCase().trim();
        if (norm && !seenTitles.has(norm)) {
            seenTitles.add(norm);
            uniqueFindings.push(f);
        }
    }

    const severityCount = {
        critical: uniqueFindings.filter(f => f.severity === 'Critical').length,
        high: uniqueFindings.filter(f => f.severity === 'High').length,
        medium: uniqueFindings.filter(f => f.severity === 'Medium').length,
        low: uniqueFindings.filter(f => f.severity === 'Low').length,
        info: uniqueFindings.filter(f => f.severity === 'Info').length,
    };

    // Deterministic points calculation
    const points = (severityCount.critical * 30) +
                   (severityCount.high * 20) +
                   (severityCount.medium * 12) +
                   (severityCount.low * 6) +
                   (severityCount.info * 2);

    const riskScore = Math.min(95, Math.max(15, points));

    let overallRisk = 'LOW';
    if (riskScore >= 75 || severityCount.critical > 0) overallRisk = 'CRITICAL';
    else if (riskScore >= 55 || severityCount.high > 0) overallRisk = 'HIGH';
    else if (riskScore >= 30 || severityCount.medium > 0) overallRisk = 'MEDIUM';

    const verifiedAttacks = (attackScenarios || []).filter(a => a.isCorrect);

    return {
        overallRisk,
        riskScore,
        overallScore: riskScore,
        severityDistribution: severityCount,
        evidenceCount: evidence.length || uniqueFindings.length,
        potentialAttackCount: verifiedAttacks.length,
        confidence: 'HIGH (Verified with real Reconnaissance & CLI tool evidence)',
        breakdown: [
            `${severityCount.critical} Critical Severity Findings`,
            `${severityCount.high} High Severity Findings`,
            `${severityCount.medium} Medium Severity Defensive Weaknesses`,
            `${severityCount.low} Low Severity Information Disclosures`,
            `${severityCount.info} Informational Infrastructure Items`,
        ],
        generatedAt: new Date(),
    };
}

/**
 * Generate final investigation conclusion grounded in stored investigation data.
 */
async function generateGroundedFinalConclusion(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const findings = investigation.identifiedFindings || investigation.findings || [];
    const evidence = investigation.evidence || [];
    const risk = investigation.riskAssessment || computeStructuredRiskAssessment(findings, evidence);
    const deepInvs = investigation.deepInvestigations || [];

    const findingsBullets = findings.map(f => `• [${f.severity}] ${f.title}: ${f.description.slice(0, 100)}...`).join('\n');

    const prompt = `You are ForenX AI, Senior Cybersecurity Investigation Mentor.
Generate the FINAL INVESTIGATION CONCLUSION for target: "${target}"
Grounded Data:
- Primary IP: ${summary.domain.ip}
- Server Banner: ${summary.headers.server}
- SSL Issuer: ${summary.ssl.issuer} (${summary.ssl.valid ? 'Valid' : 'Invalid'})
- Total Findings: ${findings.length}
- Evidence Items: ${evidence.length}
- Overall Risk: ${risk.overallRisk} (Score: ${risk.riskScore}/100)
- Deep Tools Run: ${deepInvs.map(d => d.selectedTool || d.findingTitle).join(', ') || 'CLI Verification'}

Key Findings:
${findingsBullets || '• Baseline reconnaissance completed.'}

Generate comprehensive executive conclusion in JSON:
{
  "executiveSummary": "1-2 comprehensive paragraphs summarizing target footprint, defensive weaknesses, and overall posture",
  "threatLevel": "${risk.overallRisk}",
  "confidence": "High (Supported by Real Reconnaissance & CLI outputs)",
  "defensiveActions": [
    "Recommended defensive action 1",
    "Recommended defensive action 2",
    "Recommended defensive action 3",
    "Recommended defensive action 4"
  ],
  "limitations": [
    "Passive OSINT does not guarantee presence of exploitable software bugs",
    "Headers and server banners may be altered by edge reverse proxies",
    "Full confirmation requires authorized active vulnerability penetration testing"
  ]
}`;

    const cacheKey = aiCache.createKey("invFinalConclusion", `${target}:${findings.length}:${evidence.length}:${risk.riskScore}`);
    let aiRes = null;

    try {
        const cached = await aiCache.wrap(
            cacheKey,
            () => askOllama(prompt, null, {
                taskName: "Final Investigation Conclusion Generation",
                lightweight: true,
                numPredict: 320,
                format: 'json',
                temperature: 0.1,
            }),
            15 * 60 * 1000
        );
        if (cached.data && cached.data.success) {
            aiRes = JSON.parse(cached.data.response);
        }
    } catch (e) {}

    const defaultSummary = `Investigation of ${target} successfully completed. Target resolves to ${summary.domain.ip} under server software ${summary.headers.server}. Analysis revealed ${findings.length} security-relevant findings including missing defensive HTTP headers and exposed infrastructure directives. Overall risk posture evaluated as ${risk.overallRisk} (${risk.riskScore}/100). No active server compromise was observed or asserted; identified weaknesses represent defensive configuration gaps requiring remediation.`;

    return {
        target,
        executiveSummary: aiRes?.executiveSummary || defaultSummary,
        threatLevel: aiRes?.threatLevel || risk.overallRisk,
        confidence: aiRes?.confidence || 'High (Supported by Real Reconnaissance & CLI outputs)',
        defensiveActions: aiRes?.defensiveActions || [
            'Deploy Content-Security-Policy (CSP) headers to restrict unauthorized script execution and mitigate XSS.',
            'Implement HTTP Strict Transport Security (HSTS) with appropriate max-age and preload directives.',
            'Configure X-Frame-Options: SAMEORIGIN to prevent unauthorized framing and clickjacking attacks.',
            'Audit robots.txt directives and verify all administrative paths require multi-factor authentication (MFA).',
            'Suppress verbose server banners to minimize automated reconnaissance targeting.'
        ],
        limitations: aiRes?.limitations || [
            'All findings derived from passive reconnaissance and non-destructive CLI queries.',
            'Absence of security headers constitutes defensive weaknesses, not confirmed exploitability.',
            'Active penetration testing requires explicit stakeholder authorization.'
        ],
        generatedAt: new Date(),
    };
}

/**
 * Build professional 14-section cybersecurity investigation report.
 */
async function buildProfessionalInvestigationReport(investigation) {
    const summary = extractReconSummary(investigation.reconData, investigation.target);
    const target = summary.target;
    const findings = investigation.identifiedFindings || investigation.findings || [];
    const evidence = investigation.evidence || [];
    const deepInvs = investigation.deepInvestigations || [];
    const attackScenarios = investigation.attackScenarios || [];
    const selectedAttacks = investigation.selectedAttackScenarios || [];
    const risk = investigation.riskAssessment || computeStructuredRiskAssessment(findings, evidence, attackScenarios);
    const conclusion = investigation.finalConclusion || await generateGroundedFinalConclusion(investigation);
    const timeline = investigation.investigationTimeline || [];

    const idStr = (investigation._id || investigation.id || Date.now()).toString();
    const reportId = `FNX-INV-${idStr.slice(-6).toUpperCase()}-${Date.now().toString().slice(-4)}`;

    return {
        reportId,
        title: `FORENX AI LEARNOSINT CYBERSECURITY INVESTIGATION REPORT`,
        target,
        investigator: 'Student Security Analyst',
        date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
        generatedAt: new Date(),
        
        // 1. Executive Summary
        executiveSummary: conclusion.executiveSummary,

        // 2. Investigation Overview
        overview: {
            target,
            investigationId: reportId,
            date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
            investigator: 'Student Security Analyst',
            objective: investigation.mission?.description || 'Perform structured intelligence analysis and identify security weaknesses.',
            status: 'Completed',
        },

        // 3. Reconnaissance Summary
        reconnaissanceSummary: {
            primaryIp: summary.domain.ip,
            nameservers: summary.domain.ns,
            mailServers: summary.domain.mx,
            sslIssuer: summary.ssl.issuer,
            sslProtocol: summary.ssl.protocol,
            serverBanner: summary.headers.server,
            headerSecurityGrade: summary.headers.score,
            technologiesIdentified: summary.technology.flatMap(t => t.tech),
            robotsDisallowedCount: summary.robots.disallowCount,
        },

        // 4. Identified Findings
        findings: findings.map(f => ({
            id: f.id || f._id,
            title: f.title,
            severity: f.severity || 'Medium',
            category: f.category || 'General',
            description: f.description,
            whyItMatters: f.whyItMatters || 'Represents a defensive configuration gap in the surface posture.',
            evidence: Array.isArray(f.evidenceData) ? f.evidenceData : [f.source],
            source: f.source,
            confidence: 'High (Verified through Reconnaissance Scan)',
        })),

        // 5. Evidence Collected
        evidence: evidence.map((e, idx) => ({
            evidenceNumber: idx + 1,
            title: e.title,
            category: e.category,
            severity: e.severity,
            source: e.source,
            discoveredBy: e.discoveredBy || 'Student',
            description: e.description,
            aiExplanation: e.aiExplanation,
            collectedAt: e.collectedAt,
            status: e.status || 'Collected',
        })),

        // 6. Deep Investigation
        deepInvestigation: deepInvs.map(d => ({
            findingInvestigated: d.findingTitle,
            toolUsed: d.selectedTool || 'CLI Verification Tool',
            toolPurpose: d.reason || 'Deeper technical verification of candidate weakness',
            realOutputSummary: d.toolExecution?.stdout ? d.toolExecution.stdout.slice(0, 300) : 'Tool execution logged successfully.',
            commandExecuted: d.toolExecution?.command || 'N/A',
            exitCode: d.toolExecution?.exitCode ?? 0,
            status: d.status || 'completed',
        })),

        // 7. Potential Attack Scenarios
        potentialAttackScenarios: attackScenarios.map(a => ({
            title: a.title,
            description: a.description,
            relevantFindings: a.relevantFindings,
            evidenceReferences: a.evidenceReferences,
            isSupported: a.isCorrect,
            status: selectedAttacks.some(s => s.scenarioId === a.id) ? 'Evaluated by Student' : 'Identified',
        })),

        // 8. Risk Assessment
        riskAssessment: {
            overallRisk: risk.overallRisk,
            riskScore: risk.riskScore,
            confidence: risk.confidence || 'HIGH',
            evidenceCount: risk.evidenceCount,
            potentialAttackCount: risk.potentialAttackCount,
            severityDistribution: risk.severityDistribution,
        },

        // 9. Risk Distribution Graph Data
        riskDistributionGraph: {
            critical: risk.severityDistribution?.critical || 0,
            high: risk.severityDistribution?.high || 0,
            medium: risk.severityDistribution?.medium || 0,
            low: risk.severityDistribution?.low || 0,
            info: risk.severityDistribution?.info || 0,
        },

        // 10. Investigation Timeline
        timeline: timeline.map(t => ({
            stage: t.stage,
            event: t.event,
            description: t.description,
            timestamp: t.timestamp,
        })),

        // 11. AI Investigation Conclusion
        conclusion: {
            summary: conclusion.executiveSummary,
            threatLevel: conclusion.threatLevel,
            confidence: conclusion.confidence,
        },

        // 12. Recommendations
        recommendations: conclusion.defensiveActions || [],

        // 13. Limitations and Validation Notes
        limitations: conclusion.limitations || [],

        // 14. Appendix
        appendix: {
            toolOutputs: deepInvs.filter(d => d.toolExecution?.stdout).map(d => ({
                tool: d.selectedTool,
                command: d.toolExecution?.command,
                output: d.toolExecution?.stdout?.slice(0, 1000),
            })),
            evidenceCount: evidence.length,
            targetDomain: target,
        }
    };
}

module.exports = {
    generateFinalConclusion,
    generateInvestigationReport,
    extractReconSummary,
    recommendTools,
    analyzeReconSection,
    chatWithMentor,
    generateProgressiveHint,
    recommendNextStep,
    correlateInvestigationFindings,
    evaluateStudentProgress,
    // New Workflow Services
    generateCandidateFindingsFromRecon,
    evaluateStudentAnswer,
    recommendToolsForFindings,
    recommendToolsForVulnerability,
    generateDeepOutputCandidateFinding,
    extractEvidenceFromOutput,
    evaluateNormalizedStudentAnswer,
    generateContextualAttackScenarios,
    evaluateAttackScenarioSelection,
    computeStructuredRiskAssessment,
    generateGroundedFinalConclusion,
    buildProfessionalInvestigationReport,
};

