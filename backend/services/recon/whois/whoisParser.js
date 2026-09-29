const { formatWhois } = require("./whoisFormatter");

/**
 * Parse raw WHOIS text output (from real CLI or port 43 socket lookup)
 * into a key-value dictionary, preserving arrays for duplicate keys (e.g. name servers).
 */
function parseRawWhoisText(rawText) {
    if (!rawText || typeof rawText !== "string") {
        return {};
    }

    const result = {};
    const lines = rawText.split(/\r?\n/);

    for (let rawLine of lines) {
        const line = rawLine.trim();
        // Skip comment lines and empty lines
        if (!line || line.startsWith("%") || line.startsWith("#") || line.startsWith(";")) {
            continue;
        }

        const colonIdx = line.indexOf(":");
        if (colonIdx === -1) {
            continue;
        }

        const key = line.slice(0, colonIdx).trim();
        const value = line.slice(colonIdx + 1).trim();

        if (!key || !value) {
            continue;
        }

        if (result[key] !== undefined) {
            if (Array.isArray(result[key])) {
                if (!result[key].includes(value)) {
                    result[key].push(value);
                }
            } else if (result[key] !== value) {
                result[key] = [result[key], value];
            }
        } else {
            result[key] = value;
        }
    }

    return result;
}

/**
 * Helper to get first populated value from a list of key names in an object
 */
function getFirstPopulated(obj, keyPatterns) {
    if (!obj || typeof obj !== "object") return undefined;

    const entries = Object.entries(obj);
    for (const pattern of keyPatterns) {
        const cleanPattern = pattern.toLowerCase().replace(/[^a-z0-9]/g, "");
        for (const [k, v] of entries) {
            const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (cleanKey === cleanPattern) {
                if (v === null || v === undefined) continue;
                if (typeof v === "string" && v.trim() !== "") return v.trim();
                if (Array.isArray(v) && v.length > 0) {
                    const cleaned = v.map(item => String(item).trim()).filter(Boolean);
                    if (cleaned.length > 0) return cleaned;
                }
            }
        }
    }
    return undefined;
}

/**
 * Helper to get array of values from an object, merging variations
 */
function getArrayPopulated(obj, keyPatterns) {
    if (!obj || typeof obj !== "object") return undefined;

    const entries = Object.entries(obj);
    const accumulated = [];

    for (const pattern of keyPatterns) {
        const cleanPattern = pattern.toLowerCase().replace(/[^a-z0-9]/g, "");
        for (const [k, v] of entries) {
            const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (cleanKey === cleanPattern) {
                if (Array.isArray(v)) {
                    for (const item of v) {
                        const trimmed = String(item).trim();
                        if (trimmed && !accumulated.includes(trimmed)) accumulated.push(trimmed);
                    }
                } else if (v !== null && v !== undefined) {
                    const strVal = String(v).trim();
                    if (strVal && !accumulated.includes(strVal)) accumulated.push(strVal);
                }
            }
        }
    }

    return accumulated.length > 0 ? accumulated : undefined;
}

/**
 * Clean and structure WHOIS data according to Section 4:
 * Extract fields: Domain Name, Registrar, Registrar WHOIS Server, Creation Date, Updated Date,
 * Registry Expiry Date, Registrar Registration Expiration Date, Name Server, Domain Status,
 * DNSSEC, Registrant Organization, Registrant Country, WHOIS Server, Abuse Contact Email.
 *
 * MUST IGNORE: empty strings, null, undefined, empty arrays, empty objects.
 * MUST NOT invent or fabricate any values.
 */
function cleanParsedWhois(data) {
    if (!data || typeof data !== "object") {
        return {};
    }

    const cleaned = {};

    const setIfValid = (field, val) => {
        if (val === undefined || val === null) return;
        if (typeof val === "string" && val.trim() === "") return;
        if (Array.isArray(val) && val.length === 0) return;
        cleaned[field] = val;
    };

    setIfValid("domainName", getFirstPopulated(data, ["Domain Name", "domain", "Domain", "domainname"]));
    setIfValid("registrar", getFirstPopulated(data, ["Registrar", "registrar", "Sponsoring Registrar", "Registrar Name", "registrarname"]));
    setIfValid("registrarWhoisServer", getFirstPopulated(data, ["Registrar WHOIS Server", "Registrar Whois Server", "registrarwhoisserver"]));
    setIfValid("creationDate", getFirstPopulated(data, ["Creation Date", "Created", "Created Date", "Domain Registration Date", "created", "creationdate", "registrationDate"]));
    setIfValid("updatedDate", getFirstPopulated(data, ["Updated Date", "Updated", "Last Updated", "changed", "Modified Date", "updated", "updateddate"]));
    setIfValid("registryExpiryDate", getFirstPopulated(data, ["Registry Expiry Date", "Registrar Registration Expiration Date", "Expiry Date", "Expiration Date", "expires", "expirydate", "expirationdate", "paid-till"]));
    setIfValid("registrarRegistrationExpirationDate", getFirstPopulated(data, ["Registrar Registration Expiration Date", "Registry Expiry Date", "Expiry Date", "Expiration Date", "expires"]));
    setIfValid("nameServers", getArrayPopulated(data, ["Name Server", "Nameserver", "Name Servers", "nameservers", "nserver", "nameserver"]));
    setIfValid("domainStatus", getArrayPopulated(data, ["Domain Status", "Status", "status", "domainstatus"]));
    setIfValid("dnssec", getFirstPopulated(data, ["DNSSEC", "dnssec"]));
    setIfValid("registrantOrganization", getFirstPopulated(data, ["Registrant Organization", "organisation", "organization", "Registrant Organisation", "registrantorganization", "registrant"]));
    setIfValid("registrantCountry", getFirstPopulated(data, ["Registrant Country", "Country", "registrantcountry"]));
    setIfValid("whoisServer", getFirstPopulated(data, ["WHOIS Server", "Whois Server", "whoisserver", "source", "whois"]));
    setIfValid("abuseContactEmail", getFirstPopulated(data, ["Registrar Abuse Contact Email", "Registrar Abuse Contact", "abuseContactEmail", "abuseEmail", "abusecontactemail"]));

    // Retain any other non-empty, non-duplicate primitive properties that were in raw parsed data
    const standardKeys = new Set([
        "domainname", "registrar", "registrarwhoisserver", "creationdate", "updateddate",
        "registryexpirydate", "registrarregistrationexpirationdate", "nameservers", "domainstatus",
        "dnssec", "registrantorganization", "registrantcountry", "whoisserver", "abusecontactemail",
        "whois", "domain"
    ]);

    for (const [k, v] of Object.entries(data)) {
        const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!standardKeys.has(cleanK) && v !== null && v !== undefined && v !== "") {
            if (typeof v === "string" && v.trim() !== "") {
                cleaned[k] = v.trim();
            }
        }
    }

    return cleaned;
}

/**
 * Legacy formatter for backward compatibility with existing Recon and Practice Labs
 */
function parseWhois(data) {
    return formatWhois(data);
}

module.exports = {
    parseWhois,
    parseRawWhoisText,
    cleanParsedWhois,
};