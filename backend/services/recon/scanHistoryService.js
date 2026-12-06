const crypto = require("crypto");

const MAX_HISTORY_PER_USER = 25;
const historyStore = new Map();

function summarizeScan(target, scanResult) {
    const dnsIpv4 = scanResult?.domain?.ipv4 || scanResult?.domain?.ipAddresses || [];
    const dnsIpv6 = scanResult?.domain?.ipv6 || [];
    const mx = (scanResult?.domain?.mxRecords || []).map((m) => `${m.priority}:${m.exchange}`);
    const ns = scanResult?.domain?.nameServers || [];
    const techs = (scanResult?.technology?.technologies || []).map((t) => t.name);
    const headers = {};
    for (const f of scanResult?.headers?.findings || []) {
        headers[f.header] = f.status;
    }
    const ssl = scanResult?.ssl
        ? {
              valid: Boolean(scanResult.ssl.valid),
              fingerprint256: scanResult.ssl.fingerprint256 || null,
              validTo: scanResult.ssl.validTo || null,
              issuer: scanResult.ssl.issuer || null,
              sanCount: Array.isArray(scanResult.ssl.subjectAltNames) ? scanResult.ssl.subjectAltNames.length : 0,
          }
        : null;
    const robots = scanResult?.robots
        ? {
              exists: Boolean(scanResult.robots.exists),
              totalRules: scanResult.robots.totalRules || 0,
              disallow: Array.isArray(scanResult.robots.disallow) ? scanResult.robots.disallow : [],
          }
        : null;
    const metadata = scanResult?.metadata?.metadata
        ? {
              title: scanResult.metadata.metadata.title || null,
              charset: scanResult.metadata.metadata.charset || null,
              ogCount: scanResult.metadata.metadata.openGraph ? Object.keys(scanResult.metadata.metadata.openGraph).length : 0,
          }
        : null;
    const findings = (scanResult?.findings || []).map((f) => ({
        id: f.id,
        title: f.title,
        severity: f.severity,
        sourceModule: f.sourceModule,
    }));

    return {
        id: crypto.randomUUID(),
        target,
        scannedAt: new Date().toISOString(),
        dns: { ipv4: dnsIpv4, ipv6: dnsIpv6, mx, ns },
        technologies: techs,
        headers,
        ssl,
        robots,
        metadata,
        findings,
    };
}

function diffArrays(prevArr = [], currArr = []) {
    const prevSet = new Set(prevArr);
    const currSet = new Set(currArr);
    return {
        added: currArr.filter((x) => !prevSet.has(x)),
        removed: prevArr.filter((x) => !currSet.has(x)),
        unchanged: currArr.filter((x) => prevSet.has(x)),
    };
}

function compareScans(prevSummary, currSummary) {
    if (!prevSummary || !currSummary) return null;

    const prevDns = prevSummary.dns || {};
    const currDns = currSummary.dns || {};
    const dnsDiff = {
        ipv4: diffArrays(Array.isArray(prevDns.ipv4) ? prevDns.ipv4 : [], Array.isArray(currDns.ipv4) ? currDns.ipv4 : []),
        ipv6: diffArrays(Array.isArray(prevDns.ipv6) ? prevDns.ipv6 : [], Array.isArray(currDns.ipv6) ? currDns.ipv6 : []),
        mx: diffArrays(Array.isArray(prevDns.mx) ? prevDns.mx : [], Array.isArray(currDns.mx) ? currDns.mx : []),
        ns: diffArrays(Array.isArray(prevDns.ns) ? prevDns.ns : [], Array.isArray(currDns.ns) ? currDns.ns : []),
    };

    const techDiff = diffArrays(
        Array.isArray(prevSummary.technologies) ? prevSummary.technologies : [],
        Array.isArray(currSummary.technologies) ? currSummary.technologies : []
    );

    const headerChanges = [];
    const prevHeaders = prevSummary.headers && typeof prevSummary.headers === "object" ? prevSummary.headers : {};
    const currHeaders = currSummary.headers && typeof currSummary.headers === "object" ? currSummary.headers : {};
    const allHeaderKeys = new Set([
        ...Object.keys(prevHeaders),
        ...Object.keys(currHeaders),
    ]);
    for (const h of allHeaderKeys) {
        const before = prevHeaders[h] || "Unknown";
        const after = currHeaders[h] || "Unknown";
        if (before !== after) {
            headerChanges.push({ header: h, before, after });
        }
    }

    const prevSsl = prevSummary.ssl || null;
    const currSsl = currSummary.ssl || null;
    const sslChanged =
        Boolean(prevSsl || currSsl) &&
        ((prevSsl?.fingerprint256 || null) !== (currSsl?.fingerprint256 || null) ||
            Boolean(prevSsl?.valid) !== Boolean(currSsl?.valid) ||
            (prevSsl?.issuer || null) !== (currSsl?.issuer || null));

    const robotsDiff = diffArrays(
        Array.isArray(prevSummary.robots?.disallow) ? prevSummary.robots.disallow : [],
        Array.isArray(currSummary.robots?.disallow) ? currSummary.robots.disallow : []
    );
    const robotsChanged =
        Boolean(prevSummary.robots?.exists) !== Boolean(currSummary.robots?.exists) ||
        robotsDiff.added.length > 0 ||
        robotsDiff.removed.length > 0;

    const metadataChanged =
        (prevSummary.metadata?.title || null) !== (currSummary.metadata?.title || null) ||
        (prevSummary.metadata?.charset || null) !== (currSummary.metadata?.charset || null) ||
        (prevSummary.metadata?.ogCount || 0) !== (currSummary.metadata?.ogCount || 0);

    const prevFindingTitles = (Array.isArray(prevSummary.findings) ? prevSummary.findings : [])
        .map((f) => f?.title)
        .filter(Boolean);
    const currFindingTitles = (Array.isArray(currSummary.findings) ? currSummary.findings : [])
        .map((f) => f?.title)
        .filter(Boolean);
    const findingDiff = diffArrays(prevFindingTitles, currFindingTitles);

    const normalWebsiteChanges = [];
    if (dnsDiff.ipv4.added.length > 0 || dnsDiff.ipv4.removed.length > 0) {
        normalWebsiteChanges.push("IPv4 address set changed (may reflect normal CDN/load-balancer rotation).");
    }
    if (metadataChanged) {
        normalWebsiteChanges.push("Page metadata (title/charset/OG count) updated.");
    }
    if (robotsChanged) {
        normalWebsiteChanges.push("robots.txt rules changed.");
    }

    const hasChanges =
        dnsDiff.ipv4.added.length > 0 ||
        dnsDiff.ipv4.removed.length > 0 ||
        dnsDiff.ipv6.added.length > 0 ||
        dnsDiff.ipv6.removed.length > 0 ||
        dnsDiff.mx.added.length > 0 ||
        dnsDiff.mx.removed.length > 0 ||
        dnsDiff.ns.added.length > 0 ||
        dnsDiff.ns.removed.length > 0 ||
        techDiff.added.length > 0 ||
        techDiff.removed.length > 0 ||
        headerChanges.length > 0 ||
        sslChanged ||
        robotsChanged ||
        metadataChanged ||
        findingDiff.added.length > 0 ||
        findingDiff.removed.length > 0;

    return {
        previousScannedAt: prevSummary.scannedAt,
        currentScannedAt: currSummary.scannedAt,
        hasChanges,
        dns: dnsDiff,
        technologies: techDiff,
        headers: headerChanges,
        ssl: {
            changed: sslChanged,
            previousFingerprint: prevSummary.ssl?.fingerprint256 || null,
            currentFingerprint: currSummary.ssl?.fingerprint256 || null,
            previousIssuer: prevSummary.ssl?.issuer || null,
            currentIssuer: currSummary.ssl?.issuer || null,
        },
        robots: {
            changed: robotsChanged,
            addedDisallow: robotsDiff.added,
            removedDisallow: robotsDiff.removed,
        },
        metadata: {
            changed: metadataChanged,
        },
        normalWebsiteChanges,
        findings: {
            newFindings: findingDiff.added,
            resolvedFindings: findingDiff.removed,
            persistentFindings: findingDiff.unchanged,
        },
    };
}

function recordAndCompareScan(userId, target, scanResult) {
    const key = String(userId || "anonymous");
    const list = historyStore.get(key) || [];
    const prevSameTarget = list.find((item) => item.target === target) || null;
    const summary = summarizeScan(target, scanResult);
    const comparison = prevSameTarget ? compareScans(prevSameTarget, summary) : null;

    const updated = [summary, ...list].slice(0, MAX_HISTORY_PER_USER);
    historyStore.set(key, updated);

    return { summary, comparison };
}

function getUserScanHistory(userId, target = null) {
    const key = String(userId || "anonymous");
    const list = historyStore.get(key) || [];
    if (target) {
        const norm = target.trim().toLowerCase();
        return list.filter((item) => item.target.toLowerCase() === norm);
    }
    return list;
}

module.exports = {
    recordAndCompareScan,
    getUserScanHistory,
    compareScans,
    summarizeScan,
};
