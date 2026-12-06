const technologyRules = [
    {
        name: "React",
        category: "Frontend Framework",
        match: ({ html = "", scripts = [] }) => {
            if (/__REACT_DEVTOOLS_GLOBAL_HOOK__|data-reactroot|data-reactid/.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "React runtime/DOM marker",
                    evidence: html.match(/__REACT_DEVTOOLS_GLOBAL_HOOK__|data-reactroot|data-reactid/)[0],
                };
            }
            const reactScript = scripts.find((s) =>
                /(?:^|\/)react(?:-dom)?(?:\.production\.min|\.development|[@\-\.][\d.]+)?\.js/i.test(s)
            );
            if (reactScript) {
                return {
                    detectedBy: "Script",
                    signalStrength: "strong",
                    signalLabel: "React script bundle",
                    evidence: reactScript,
                };
            }
            if (/\bid=["']root["']/.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "weak",
                    signalLabel: "Generic SPA root container",
                    evidence: 'id="root"',
                };
            }
            return null;
        },
    },
    {
        name: "Next.js",
        category: "Frontend Framework",
        match: ({ html = "", scripts = [] }) => {
            const nextScript = scripts.find((s) => s && s.toLowerCase().includes("/_next/static/"));
            if (nextScript) {
                return {
                    detectedBy: "Script",
                    signalStrength: "strong",
                    signalLabel: "Next.js static bundle path",
                    evidence: nextScript,
                };
            }
            if (/<script[^>]+id=["']__NEXT_DATA__["']/.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "__NEXT_DATA__ hydration script",
                    evidence: "__NEXT_DATA__",
                };
            }
            return null;
        },
    },
    {
        name: "Google Analytics",
        category: "Analytics",
        match: ({ html = "", scripts = [] }) => {
            const analytics = scripts.find(
                (s) => s && /(?:googletagmanager\.com\/gtag\/js|google-analytics\.com\/(?:analytics|ga)\.js)/i.test(s)
            );
            if (analytics) {
                return {
                    detectedBy: "Script",
                    signalStrength: "strong",
                    signalLabel: "Google Analytics loader script",
                    evidence: analytics,
                };
            }
            const gtagCall = html.match(/\bgtag\(['"]config['"],\s*['"](?:G|UA)-[A-Z0-9-]+['"]\)/i);
            if (gtagCall) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "gtag config call",
                    evidence: gtagCall[0],
                };
            }
            return null;
        },
    },
    {
        name: "Google Tag Manager",
        category: "Analytics",
        match: ({ html = "" }) => {
            const m = html.match(/GTM-[A-Z0-9]{5,10}/);
            if (m) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "GTM container ID",
                    evidence: m[0],
                };
            }
            return null;
        },
    },
    {
        name: "Angular",
        category: "Frontend Framework",
        match: ({ html = "" }) => {
            const m = html.match(/ng-version=["'](\d+(?:\.\d+){1,3})["']/i);
            if (m) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "Angular ng-version attribute",
                    evidence: m[0],
                };
            }
            if (/<app-root[\s>]|_nghost-|_ngcontent-/i.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "Angular component attribute",
                    evidence: html.match(/<app-root[\s>]|_nghost-|_ngcontent-/i)[0],
                };
            }
            return null;
        },
    },
    {
        name: "Vue.js",
        category: "Frontend Framework",
        match: ({ html = "" }) => {
            if (/__VUE__|__VUE_HOT_MAP__/.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "Vue runtime marker",
                    evidence: html.match(/__VUE__|__VUE_HOT_MAP__/)[0],
                };
            }
            const scoped = html.match(/\bdata-v-[a-f0-9]{6,}\b/i);
            if (scoped) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "Vue scoped style attribute",
                    evidence: scoped[0],
                };
            }
            return null;
        },
    },
    {
        name: "Bootstrap",
        category: "JavaScript Libraries",
        match: ({ stylesheets = [], scripts = [] }) => {
            const css = stylesheets.find((s) => /(?:^|\/)bootstrap(?:[.\-@][^/]+)?\.css/i.test(s));
            if (css) {
                return {
                    detectedBy: "Stylesheet",
                    signalStrength: "strong",
                    signalLabel: "Bootstrap stylesheet",
                    evidence: css,
                };
            }
            const js = scripts.find((s) => /(?:^|\/)bootstrap(?:[.\-@][^/]+)?\.js/i.test(s));
            if (js) {
                return {
                    detectedBy: "Script",
                    signalStrength: "strong",
                    signalLabel: "Bootstrap script",
                    evidence: js,
                };
            }
            return null;
        },
    },
    {
        name: "Tailwind CSS",
        category: "JavaScript Libraries",
        match: ({ html = "", stylesheets = [], scripts = [] }) => {
            const css = stylesheets.find((s) => /(?:^|\/)tailwind(?:css)?(?:[.\-@][^/]+)?\.css/i.test(s));
            if (css) {
                return {
                    detectedBy: "Stylesheet",
                    signalStrength: "strong",
                    signalLabel: "Tailwind CSS stylesheet",
                    evidence: css,
                };
            }
            const cdn = scripts.find((s) => /cdn\.tailwindcss\.com/i.test(s));
            if (cdn) {
                return {
                    detectedBy: "Script",
                    signalStrength: "strong",
                    signalLabel: "Tailwind CDN script",
                    evidence: cdn,
                };
            }
            if (/--tw-ring-inset:|--tw-bg-opacity:|--tw-text-opacity:/.test(html)) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "Tailwind CSS custom properties",
                    evidence: "--tw-* CSS custom properties",
                };
            }
            return null;
        },
    },
    {
        name: "WordPress",
        category: "CMS",
        match: ({ html = "" }) => {
            const wpPath = html.match(/\/wp-(?:content|includes)\/[^\s"'<>]+/i);
            if (wpPath) {
                return {
                    detectedBy: "HTML",
                    signalStrength: "strong",
                    signalLabel: "WordPress asset path",
                    evidence: wpPath[0],
                };
            }
            return null;
        },
    },
    {
        name: "Cloudflare",
        category: "CDN",
        match: ({ headers = {} }) => {
            if (String(headers.server || "").toLowerCase() === "cloudflare") {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "Server: cloudflare header",
                    evidence: `server: ${headers.server}`,
                };
            }
            if (headers["cf-ray"]) {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "CF-Ray header",
                    evidence: `cf-ray: ${headers["cf-ray"]}`,
                };
            }
            return null;
        },
    },
    {
        name: "Google Web Server",
        category: "Web Server",
        match: ({ headers = {} }) => {
            if (String(headers.server || "").toLowerCase() === "gws") {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "Server: gws header",
                    evidence: "server: gws",
                };
            }
            return null;
        },
    },
    {
        name: "Nginx",
        category: "Web Server",
        match: ({ headers = {} }) => {
            if (/\bnginx\b/i.test(String(headers.server || ""))) {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "Server header",
                    evidence: `server: ${headers.server}`,
                };
            }
            return null;
        },
    },
    {
        name: "Apache",
        category: "Web Server",
        match: ({ headers = {} }) => {
            if (/\bApache\b/i.test(String(headers.server || ""))) {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "Server header",
                    evidence: `server: ${headers.server}`,
                };
            }
            return null;
        },
    },
    {
        name: "Express.js",
        category: "Backend Framework",
        match: ({ headers = {} }) => {
            if (/\bexpress\b/i.test(String(headers["x-powered-by"] || ""))) {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "X-Powered-By header",
                    evidence: `x-powered-by: ${headers["x-powered-by"]}`,
                };
            }
            return null;
        },
    },
    {
        name: "PHP",
        category: "Backend Language",
        match: ({ headers = {} }) => {
            if (/\bphp\b/i.test(String(headers["x-powered-by"] || ""))) {
                return {
                    detectedBy: "Header",
                    signalStrength: "strong",
                    signalLabel: "X-Powered-By header",
                    evidence: `x-powered-by: ${headers["x-powered-by"]}`,
                };
            }
            return null;
        },
    },
];

module.exports = technologyRules;
