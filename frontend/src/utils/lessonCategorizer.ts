export interface CategoryMeta {
  id: string;
  name: string;
  shortName: string;
  description: string;
  iconName: string;
  color: string;
  badgeClass: string;
}

export const CATEGORY_DEFINITIONS: Record<string, CategoryMeta> = {
  "OSINT Fundamentals": {
    id: "fundamentals",
    name: "OSINT FUNDAMENTALS",
    shortName: "Fundamentals",
    description: "General OSINT methodologies, operational security, and foundational research principles.",
    iconName: "Compass",
    color: "#00ff99",
    badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  },
  "Search Engines": {
    id: "search-engines",
    name: "SEARCH ENGINES",
    shortName: "Search Engines",
    description: "Search engine indexing, advanced syntax, and multi-engine public information discovery.",
    iconName: "Search",
    color: "#7efeff",
    badgeClass: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  },
  "Domain & DNS": {
    id: "domain-dns",
    name: "DOMAIN & DNS",
    shortName: "Domain & DNS",
    description: "Domain registration lookups, DNS record mapping, nameserver records, and certificate logs.",
    iconName: "Globe",
    color: "#38bdf8",
    badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/30",
  },
  "Subdomain Enumeration": {
    id: "subdomains",
    name: "SUBDOMAIN ENUMERATION",
    shortName: "Subdomains",
    description: "Passive and active attack-surface mapping and host discovery across target root domains.",
    iconName: "Network",
    color: "#a855f7",
    badgeClass: "bg-purple-500/10 text-purple-400 border-purple-500/30",
  },
  "Username & Social Media": {
    id: "username-social",
    name: "USERNAME & SOCIAL MEDIA",
    shortName: "Username & Social",
    description: "Username footprinting, social media account correlation, and digital identity tracing.",
    iconName: "UserCheck",
    color: "#f43f5e",
    badgeClass: "bg-rose-500/10 text-rose-400 border-rose-500/30",
  },
  "Email Investigation": {
    id: "email",
    name: "EMAIL INVESTIGATION",
    shortName: "Email",
    description: "Email address harvesting, account linkage, breach verification, and delivery telemetry.",
    iconName: "Mail",
    color: "#f59e0b",
    badgeClass: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  },
  "Phone Investigation": {
    id: "phone",
    name: "PHONE INVESTIGATION",
    shortName: "Phone",
    description: "Phone number parsing, international carrier identification, and public footprint analysis.",
    iconName: "Phone",
    color: "#10b981",
    badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  },
  "Web Technology & Reconnaissance": {
    id: "web-recon",
    name: "WEB TECHNOLOGY & RECONNAISSANCE",
    shortName: "Web Recon",
    description: "Web server fingerprinting, technology stack detection, CMS analysis, and header profiling.",
    iconName: "Cpu",
    color: "#6366f1",
    badgeClass: "bg-indigo-500/10 text-indigo-400 border-indigo-500/30",
  },
  "Metadata & File Analysis": {
    id: "metadata",
    name: "METADATA & FILE ANALYSIS",
    shortName: "Metadata",
    description: "Embedded file metadata extraction, EXIF GPS tags, camera attributes, and document forensics.",
    iconName: "FileSearch",
    color: "#ec4899",
    badgeClass: "bg-pink-500/10 text-pink-400 border-pink-500/30",
  },
  "Web & URL Investigation": {
    id: "web-url",
    name: "WEB & URL INVESTIGATION",
    shortName: "Web & URL",
    description: "Web archive intelligence, URL scanning, threat intelligence feeds, and Google Dorking.",
    iconName: "Server",
    color: "#06b6d4",
    badgeClass: "bg-teal-500/10 text-teal-400 border-teal-500/30",
  },
};

/**
 * Categorize a tool or lesson based on its tool name and/or category.
 */
export function getLessonCategory(
  toolName: string = "",
  toolCategory: string = "",
  lessonTitle: string = ""
): string {
  const name = (toolName || "").toLowerCase().trim();
  const cat = (toolCategory || "").toLowerCase().trim();
  const title = (lessonTitle || "").toLowerCase().trim();

  // 1. OSINT Fundamentals
  if (
    name.includes("fundamental") ||
    name.includes("methodology") ||
    name.includes("intro") ||
    cat.includes("fundamental") ||
    title.includes("fundamental concept") ||
    title.includes("osint methodology")
  ) {
    return "OSINT Fundamentals";
  }

  // 2. Web Technology & Reconnaissance (specific tools override generic domain)
  if (
    [
      "whatweb",
      "wappalyzer",
      "security headers",
      "ssl/tls",
      "nikto",
      "wafw00f",
      "builtwith",
      "retire.js",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("web technology")
  ) {
    return "Web Technology & Reconnaissance";
  }

  // 3. Web & URL Investigation (specific tools override generic domain/threat)
  if (
    [
      "urlscan",
      "urlscan.io",
      "wayback",
      "wayback machine",
      "virustotal",
      "google dorking",
      "googledorking",
      "shodan",
      "spiderfoot",
      "nmap",
      "censys",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("threat intelligence") ||
    cat.includes("google dorking") ||
    cat.includes("url")
  ) {
    return "Web & URL Investigation";
  }

  // 4. Subdomain Enumeration (Specific tools take priority before generic Domain)
  if (
    [
      "subfinder",
      "amass",
      "assetfinder",
      "fierce",
      "knockpy",
      "findomain",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("subdomain")
  ) {
    return "Subdomain Enumeration";
  }

  // 5. Phone Investigation
  if (
    ["phoneinfoga", "phone", "truecaller", "numverify"].some(
      (k) => name.includes(k) || title.includes(k)
    ) ||
    cat.includes("phone")
  ) {
    return "Phone Investigation";
  }

  // 6. Metadata & File Analysis
  if (
    [
      "exiftool",
      "google lens",
      "googlelens",
      "metadata",
      "foca",
      "pdf-parser",
      "binwalk",
      "stegsolve",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("metadata") ||
    cat.includes("file analysis")
  ) {
    return "Metadata & File Analysis";
  }

  // 7. Email Investigation
  if (
    [
      "theharvester",
      "holehe",
      "hunter.io",
      "hunter",
      "infoga",
      "ghunt",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    (cat.includes("email") && !name.includes("phone"))
  ) {
    return "Email Investigation";
  }

  // 8. Username & Social Media
  if (
    [
      "sherlock",
      "maigret",
      "whatsmyname",
      "social",
      "usersearch",
      "blackbird",
      "hibp",
      "have i been pwned",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("username") ||
    cat.includes("social")
  ) {
    return "Username & Social Media";
  }

  // 9. Search Engines
  if (
    [
      "google search",
      "bing",
      "duckduckgo",
      "yandex",
      "brave search",
      "bravesearch",
      "mojeek",
      "startpage",
      "qwant",
      "baidu",
    ].some((k) => name.includes(k)) ||
    name === "google" ||
    (cat.includes("search engine") && !name.includes("dork") && !title.includes("dork"))
  ) {
    return "Search Engines";
  }

  // 10. Domain & DNS
  if (
    [
      "whois",
      "dig",
      "nslookup",
      "host",
      "dnsrecon",
      "dnsenum",
      "dnsdumpster",
      "securitytrails",
      "crt.sh",
      "crtsh",
      "dns lookup",
      "dnslookup",
    ].some((k) => name.includes(k) || title.includes(k)) ||
    cat.includes("domain") ||
    cat.includes("dns")
  ) {
    return "Domain & DNS";
  }

  // Fallback if category matches any predefined
  if (CATEGORY_DEFINITIONS[toolCategory]) {
    return toolCategory;
  }

  return toolCategory || "OSINT Fundamentals";
}

/**
 * Get category metadata (label, short name, color, icon)
 */
export function getCategoryMeta(categoryName: string): CategoryMeta {
  if (CATEGORY_DEFINITIONS[categoryName]) {
    return CATEGORY_DEFINITIONS[categoryName];
  }
  return {
    id: categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: categoryName.toUpperCase(),
    shortName: categoryName,
    description: `OSINT techniques and intelligence gathering for ${categoryName}.`,
    iconName: "Shield",
    color: "#00ff99",
    badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  };
}
