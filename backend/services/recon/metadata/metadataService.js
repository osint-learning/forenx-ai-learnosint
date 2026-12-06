const cheerio = require("cheerio");
const metascraper = require("metascraper")([
    require("metascraper-author")(),
    require("metascraper-date")(),
    require("metascraper-description")(),
    require("metascraper-image")(),
    require("metascraper-lang")(),
    require("metascraper-logo")(),
    require("metascraper-logo-favicon")(),
    require("metascraper-publisher")(),
    require("metascraper-title")(),
    require("metascraper-url")(),
]);
const { validateTarget, safeHttpGet } = require("../targetValidator");
const { createFinding, createModuleResult } = require("../reconResultSchema");

function normalizeResourceUrl(rawUrl, baseUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("data:image/")) return trimmed;
    try {
        const resolved = new URL(trimmed, baseUrl);
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
            return resolved.toString();
        }
        return null;
    } catch {
        return null;
    }
}

function extractCharset(responseHeaders, $) {
    const htmlMetaCharset = ($("meta[charset]").attr("charset") || "").trim();
    if (htmlMetaCharset) {
        return { value: htmlMetaCharset, source: "HTML <meta charset>" };
    }

    const httpEquivContent = ($('meta[http-equiv="Content-Type"]').attr("content") || "").trim();
    const htmlContentTypeMatch = httpEquivContent.match(/charset=([^\s;"']+)/i);
    if (htmlContentTypeMatch && htmlContentTypeMatch[1]) {
        return { value: htmlContentTypeMatch[1].trim(), source: "HTML <meta http-equiv=Content-Type>" };
    }

    const headerCt = String(responseHeaders?.["content-type"] || "");
    const headerMatch = headerCt.match(/charset=([^\s;"']+)/i);
    if (headerMatch && headerMatch[1]) {
        return { value: headerMatch[1].trim(), source: "HTTP Content-Type header" };
    }

    return { value: null, source: null };
}

function firstJsonLdField(jsonLdList, fieldNames) {
    for (const item of jsonLdList) {
        if (!item || typeof item !== "object") continue;
        const nodes = Array.isArray(item["@graph"]) ? item["@graph"] : [item];
        for (const node of nodes) {
            if (!node || typeof node !== "object") continue;
            for (const f of fieldNames) {
                const val = node[f];
                if (typeof val === "string" && val.trim()) return val.trim();
                if (val && typeof val === "object" && typeof val.name === "string" && val.name.trim()) {
                    return val.name.trim();
                }
            }
        }
    }
    return null;
}

async function getMetadata(rawDomain) {
    const start = Date.now();
    try {
        const validated = await validateTarget(rawDomain, { resolveDns: true });
        const { response, finalUrl } = await safeHttpGet(validated.url, {
            timeout: 10000,
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36",
            },
        });

        const html = typeof response.data === "string" ? response.data : "";
        let baseMeta = {};
        try {
            baseMeta = await metascraper({ html, url: finalUrl });
        } catch {
            baseMeta = {};
        }

        const $ = cheerio.load(html);
        const openGraph = {};
        const twitterCard = {};
        const seenMetaKeys = new Map();
        const duplicateMetaTags = [];

        $("meta").each((_, el) => {
            const key = ($(el).attr("name") || $(el).attr("property") || $(el).attr("http-equiv") || "").trim().toLowerCase();
            const content = ($(el).attr("content") || "").trim();
            if (!key) return;

            seenMetaKeys.set(key, (seenMetaKeys.get(key) || 0) + 1);
            if (seenMetaKeys.get(key) === 2) {
                duplicateMetaTags.push(key);
            }
            if (key.startsWith("og:") && content && !openGraph[key]) {
                openGraph[key] = content;
            }
            if (key.startsWith("twitter:") && content && !twitterCard[key]) {
                twitterCard[key] = content;
            }
        });

        const jsonLd = [];
        let malformedJsonLdCount = 0;
        $('script[type="application/ld+json"]').each((_, el) => {
            const raw = $(el).html();
            if (raw && raw.trim()) {
                try {
                    jsonLd.push(JSON.parse(raw));
                } catch {
                    malformedJsonLdCount += 1;
                }
            }
        });
        const jsonLdTypes = [
            ...new Set(
                jsonLd
                    .flatMap((item) => (Array.isArray(item?.["@graph"]) ? item["@graph"] : [item]))
                    .map((n) => n?.["@type"])
                    .flat()
                    .filter(Boolean)
            ),
        ];

        const htmlTitle = $("title").first().text().trim() || null;
        const metaDescription = ($('meta[name="description"]').attr("content") || "").trim() || null;
        const metaAuthor = ($('meta[name="author"]').attr("content") || "").trim() || null;
        const metaPublisher = ($('meta[name="publisher"]').attr("content") || "").trim() || null;
        const metaDate = ($('meta[name="date"]').attr("content") || $('meta[property="article:published_time"]').attr("content") || "").trim() || null;
        const modifiedDate =
            ($('meta[property="article:modified_time"]').attr("content") ||
                $('meta[property="og:updated_time"]').attr("content") ||
                firstJsonLdField(jsonLd, ["dateModified"]) ||
                "").trim() || null;
        const htmlLang = ($("html").attr("lang") || "").trim() || null;

        const keywordsRaw = ($('meta[name="keywords"]').attr("content") || "").trim();
        const keywords = keywordsRaw
            ? [...new Set(keywordsRaw.split(",").map((k) => k.trim()).filter(Boolean))]
            : [];

        const rawCanonical = ($('link[rel="canonical"]').attr("href") || "").trim() || null;
        const canonicalUrl = normalizeResourceUrl(rawCanonical, finalUrl);
        const generator = ($('meta[name="generator"]').attr("content") || "").trim() || null;
        const viewport = ($('meta[name="viewport"]').attr("content") || "").trim() || null;
        const charsetInfo = extractCharset(response.headers, $);

        const rawFavicon =
            ($('link[rel="icon"]').attr("href") ||
                $('link[rel="shortcut icon"]').attr("href") ||
                $('link[rel="apple-touch-icon"]').attr("href") ||
                "").trim() || null;
        const favicon = normalizeResourceUrl(rawFavicon, finalUrl) || normalizeResourceUrl(baseMeta.logo, finalUrl);

        const rawLogo =
            openGraph["og:logo"] ||
            firstJsonLdField(jsonLd, ["logo"]) ||
            ($('link[rel="apple-touch-icon"]').attr("href") || "").trim() ||
            baseMeta.logo ||
            null;
        const logo = normalizeResourceUrl(rawLogo, finalUrl);

        const rawImage = openGraph["og:image"] || twitterCard["twitter:image"] || baseMeta.image || null;
        const image = normalizeResourceUrl(rawImage, finalUrl);

        const title = htmlTitle || openGraph["og:title"] || twitterCard["twitter:title"] || baseMeta.title || null;
        const description =
            metaDescription ||
            openGraph["og:description"] ||
            twitterCard["twitter:description"] ||
            firstJsonLdField(jsonLd, ["description"]) ||
            baseMeta.description ||
            null;
        const author =
            metaAuthor ||
            ($('meta[property="article:author"]').attr("content") || "").trim() ||
            firstJsonLdField(jsonLd, ["author"]) ||
            baseMeta.author ||
            null;
        const publisher =
            openGraph["og:site_name"] ||
            metaPublisher ||
            firstJsonLdField(jsonLd, ["publisher"]) ||
            baseMeta.publisher ||
            null;
        const publishedDate = metaDate || firstJsonLdField(jsonLd, ["datePublished"]) || baseMeta.date || null;
        const lang = htmlLang || openGraph["og:locale"] || baseMeta.lang || null;

        const sources = {
            title: htmlTitle
                ? "HTML <title>"
                : openGraph["og:title"]
                  ? "Open Graph (og:title)"
                  : twitterCard["twitter:title"]
                    ? "Twitter Card (twitter:title)"
                    : baseMeta.title
                      ? "metascraper"
                      : null,
            description: metaDescription
                ? "HTML <meta name=description>"
                : openGraph["og:description"]
                  ? "Open Graph (og:description)"
                  : twitterCard["twitter:description"]
                    ? "Twitter Card (twitter:description)"
                    : baseMeta.description
                      ? "metascraper"
                      : null,
            author: metaAuthor
                ? "HTML <meta name=author>"
                : firstJsonLdField(jsonLd, ["author"])
                  ? "JSON-LD"
                  : baseMeta.author
                    ? "metascraper"
                    : null,
            publisher: openGraph["og:site_name"]
                ? "Open Graph (og:site_name)"
                : metaPublisher
                  ? "HTML <meta name=publisher>"
                  : firstJsonLdField(jsonLd, ["publisher"])
                    ? "JSON-LD"
                    : baseMeta.publisher
                      ? "metascraper"
                      : null,
            date: metaDate
                ? "HTML meta / article:published_time"
                : firstJsonLdField(jsonLd, ["datePublished"])
                  ? "JSON-LD (datePublished)"
                  : baseMeta.date
                    ? "metascraper"
                    : null,
            modifiedDate: $('meta[property="article:modified_time"]').attr("content")
                ? "Open Graph (article:modified_time)"
                : $('meta[property="og:updated_time"]').attr("content")
                  ? "Open Graph (og:updated_time)"
                  : firstJsonLdField(jsonLd, ["dateModified"])
                    ? "JSON-LD (dateModified)"
                    : null,
            lang: htmlLang ? "HTML <html lang>" : openGraph["og:locale"] ? "Open Graph (og:locale)" : baseMeta.lang ? "metascraper" : null,
            charset: charsetInfo.source,
            canonicalUrl: canonicalUrl ? "Link element (<link rel=canonical>)" : null,
            favicon: rawFavicon ? "Link element (<link rel=icon>)" : baseMeta.logo ? "metascraper" : null,
            logo: openGraph["og:logo"]
                ? "Open Graph (og:logo)"
                : firstJsonLdField(jsonLd, ["logo"])
                  ? "JSON-LD"
                  : baseMeta.logo
                    ? "metascraper"
                    : null,
            image: openGraph["og:image"]
                ? "Open Graph (og:image)"
                : twitterCard["twitter:image"]
                  ? "Twitter Card (twitter:image)"
                  : baseMeta.image
                    ? "metascraper"
                    : null,
            keywords: keywords.length > 0 ? "HTML <meta name=keywords>" : null,
            viewport: viewport ? "HTML <meta name=viewport>" : null,
            generator: generator ? "HTML <meta name=generator>" : null,
        };

        const consistencyChecks = [];
        if (htmlTitle && openGraph["og:title"] && htmlTitle !== openGraph["og:title"]) {
            consistencyChecks.push({
                check: "Title vs Open Graph Title",
                consistent: false,
                note: `HTML <title> ('${htmlTitle.slice(0, 50)}') differs from og:title ('${openGraph["og:title"].slice(0, 50)}')`,
            });
        }
        if (metaDescription && openGraph["og:description"] && metaDescription !== openGraph["og:description"]) {
            consistencyChecks.push({
                check: "Description vs Open Graph Description",
                consistent: false,
                note: "HTML meta description differs from og:description.",
            });
        }
        if (canonicalUrl) {
            try {
                const canHost = new URL(canonicalUrl).hostname;
                const finalHost = new URL(finalUrl).hostname;
                if (canHost !== finalHost) {
                    consistencyChecks.push({
                        check: "Canonical URL Host",
                        consistent: false,
                        note: `Canonical host (${canHost}) differs from scanned host (${finalHost}).`,
                    });
                }
            } catch {
                // ignore
            }
        }
        if (openGraph["og:image"] && twitterCard["twitter:image"] && openGraph["og:image"] !== twitterCard["twitter:image"]) {
            consistencyChecks.push({
                check: "Open Graph vs Twitter Image",
                consistent: false,
                note: "og:image and twitter:image point to different URLs.",
            });
        }

        const applicableFields = [title, description, publisher, publishedDate, lang, charsetInfo.value, viewport, canonicalUrl, favicon];
        const availableCount = applicableFields.filter(Boolean).length;
        const completenessScore = Math.round((availableCount / applicableFields.length) * 100);
        const completeness = {
            score: completenessScore,
            availableCount,
            totalApplicable: applicableFields.length,
            level: completenessScore >= 75 ? "Rich" : completenessScore >= 45 ? "Moderate" : "Minimal",
        };

        const enrichedMetadata = {
            ...baseMeta,
            url: finalUrl,
            title,
            description,
            author,
            publisher,
            siteName: publisher,
            date: publishedDate,
            publishedDate,
            modifiedDate,
            lang,
            keywords,
            canonicalUrl,
            favicon,
            logo,
            image,
            generator,
            viewport,
            charset: charsetInfo.value,
            openGraph,
            twitterCard,
            jsonLd,
            jsonLdTypes,
            malformedJsonLdCount,
            consistencyChecks,
            completeness,
            sources,
        };

        const missingFields = [];
        if (!title) missingFields.push("title");
        if (!description) missingFields.push("description");
        if (!canonicalUrl) missingFields.push("canonicalUrl");
        if (Object.keys(openGraph).length === 0) missingFields.push("openGraph");

        const findings = [];
        if (generator) {
            findings.push(
                createFinding({
                    category: "Metadata Leakage",
                    title: "Generator Meta Tag Exposed",
                    description: `HTML meta[name=generator] reveals '${generator}'.`,
                    severity: "Info",
                    affectedAsset: finalUrl,
                    evidence: `<meta name="generator" content="${generator}">`,
                    sourceModule: "Metadata Analysis",
                    recommendation: "Remove the generator meta tag if software version disclosure is undesired.",
                })
            );
        }
        if (duplicateMetaTags.length > 0) {
            findings.push(
                createFinding({
                    category: "Metadata Quality",
                    title: "Duplicate Meta Tags Detected",
                    description: `Duplicate meta tags found: ${duplicateMetaTags.join(", ")}.`,
                    severity: "Low",
                    affectedAsset: finalUrl,
                    evidence: duplicateMetaTags.join(", "),
                    sourceModule: "Metadata Analysis",
                    recommendation: "Consolidate duplicate meta tags to ensure predictable SEO and social previews.",
                })
            );
        }

        const duration = Date.now() - start;
        const envelope = createModuleResult({
            module: "Metadata Analysis",
            success: true,
            target: validated.domain,
            duration,
            data: {
                url: finalUrl,
                metadata: enrichedMetadata,
                missingFields,
                duplicateMetaTags,
            },
            findings,
            errors: [],
        });

        return {
            ...envelope,
            success: true,
            url: finalUrl,
            metadata: enrichedMetadata,
            missingFields,
            duplicateMetaTags,
        };
    } catch (error) {
        return {
            ...createModuleResult({
                module: "Metadata Analysis",
                success: false,
                target: String(rawDomain || ""),
                duration: Date.now() - start,
                data: { metadata: {} },
                errors: [error.message],
            }),
            success: false,
            error: error.message,
        };
    }
}

module.exports = {
    getMetadata,
    extractCharset,
    normalizeResourceUrl,
};
