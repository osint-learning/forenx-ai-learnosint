const {
    getDomainInfo,
    getWebsiteInfo,
} = require("../reconService");

const { getSecurityHeaders } = require("./headerService");
const { getSSLInfo } = require("./sslService");
const { getRobotsInfo } = require("./robotsService");

const { detectTechnology } = require("./technology/technologyService");
const { getMetadata } = require("./metadata/metadataService");
const { getWhois } = require("./whois/whoisService");

const fullScan = async (domain) => {
    const [
        domainInfo,
        websiteInfo,
        headerInfo,
        sslInfo,
        robotsInfo,
        technologyInfo,
        metadataInfo,
        whoisInfo,
    ] = await Promise.all([
        getDomainInfo(domain),
        getWebsiteInfo(domain),
        getSecurityHeaders(domain),
        getSSLInfo(domain),
        getRobotsInfo(domain),
        detectTechnology(domain),
        getMetadata(domain),
        getWhois(domain),
    ]);

    return {
        domain: domainInfo,
        website: websiteInfo,
        headers: headerInfo,
        ssl: sslInfo,
        robots: robotsInfo,
        technology: technologyInfo,
        metadata: metadataInfo,
        whois: whoisInfo,
    };
};

module.exports = {
    fullScan
};