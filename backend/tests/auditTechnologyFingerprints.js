const assert = require("assert");
const { loadFingerprints } = require("../services/recon/technology/fingerprintLoader");
const technologyRules = require("../services/recon/technology/technologyRules");
const { analyzeTechnologyEvidence, detectTechnology } = require("../services/recon/technology/technologyService");

// Positive fixture for every single technology in the database (79 total)
const POSITIVE_FIXTURES = [
  // CMS (10)
  { name: "WordPress", category: "CMS", headers: { link: '<https://x.test/wp-json/>; rel="https://api.w.org/"' }, html: '<meta name="generator" content="WordPress 6.4.2"><link rel="stylesheet" href="/wp-content/themes/a/style.css?ver=6.4.2">' },
  { name: "Drupal", category: "CMS", headers: { "x-generator": "Drupal 10", "x-drupal-cache": "HIT" }, html: '<meta name="generator" content="Drupal 10"><script src="/core/misc/drupal.js"></script>' },
  { name: "Joomla", category: "CMS", html: '<meta name="generator" content="Joomla! 4.4"><script src="/media/system/js/core.js"></script>' },
  { name: "Magento", category: "CMS", headers: { "x-magento-vary": "1" }, html: '<script type="text/x-magento-init">{}</script>' },
  { name: "Shopify", category: "CMS", headers: { "x-shopify-stage": "production" }, html: '<script src="https://cdn.shopify.com/s/files/1/app.js"></script>' },
  { name: "Ghost", category: "CMS", headers: { "x-ghost-cache-status": "HIT" }, html: '<meta name="generator" content="Ghost 5.82">' },
  { name: "Wix", category: "CMS", headers: { "x-wix-request-id": "123" }, html: '<meta name="generator" content="Wix.com Website Builder"><script src="https://static.parastorage.com/app.js"></script>' },
  { name: "Squarespace", category: "CMS", html: '<script>Static.SQUARESPACE_CONTEXT = {};</script>' },
  { name: "Webflow", category: "CMS", html: '<meta name="generator" content="Webflow"><html data-wf-page="123"></html>' },
  { name: "TYPO3", category: "CMS", html: '<meta name="generator" content="TYPO3 CMS 12"><link rel="stylesheet" href="/typo3temp/assets/a.css">' },

  // Frontend Frameworks (10)
  { name: "React", category: "Frontend Framework", html: '<div data-reactroot=""></div><script src="/assets/react-dom.production.min.js"></script>' },
  { name: "Angular", category: "Frontend Framework", html: '<app-root ng-version="17.2.0"></app-root>' },
  { name: "Vue.js", category: "Frontend Framework", html: '<div data-v-7ba5bd90=""></div><script>window.__VUE__ = true;</script>' },
  { name: "Next.js", category: "Frontend Framework", headers: { "x-powered-by": "Next.js 14.1.0" }, html: '<script id="__NEXT_DATA__" type="application/json">{}</script><script src="/_next/static/chunks/main.js"></script>' },
  { name: "Nuxt", category: "Frontend Framework", html: '<div id="__nuxt"></div><script src="/_nuxt/entry.js"></script>' },
  { name: "Svelte", category: "Frontend Framework", html: '<div class="card svelte-1a2b3c"></div>' },
  { name: "SvelteKit", category: "Frontend Framework", html: '<script src="/_app/immutable/entry/start.js"></script><script>__sveltekit_1 = {};</script>' },
  { name: "Gatsby", category: "Frontend Framework", html: '<meta name="generator" content="Gatsby 5.13.0"><div id="___gatsby"></div>' },
  { name: "Astro", category: "Frontend Framework", html: '<meta name="generator" content="Astro v4.5.0"><astro-island></astro-island>' },
  { name: "Remix", category: "Frontend Framework", html: '<script>window.__remixContext = {};</script><script src="/build/entry.client-ABC.js"></script>' },

  // Backend Frameworks + Language (12)
  { name: "Express.js", category: "Backend Framework", headers: { "x-powered-by": "Express" }, html: "<html></html>" },
  { name: "NestJS", category: "Backend Framework", headers: { "x-powered-by": "NestJS" }, html: "<html></html>" },
  { name: "Django", category: "Backend Framework", headers: { "set-cookie": ["csrftoken=SECRET123; Path=/"] }, html: '<input type="hidden" name="csrfmiddlewaretoken" value="abc">' },
  { name: "Flask", category: "Backend Framework", headers: { server: "Werkzeug/3.0.1 Python/3.11" }, html: "<html></html>" },
  { name: "FastAPI", category: "Backend Framework", headers: { server: "uvicorn" }, html: '<script>SwaggerUIBundle({})</script>' },
  { name: "Laravel", category: "Backend Framework", headers: { "set-cookie": ["laravel_session=SECRET_JWT; Path=/; HttpOnly"] }, html: "<html></html>" },
  { name: "Symfony", category: "Backend Framework", headers: { "x-debug-token": "abcdef", "set-cookie": ["sf_redirect=1; Path=/"] }, html: "<html></html>" },
  { name: "Ruby on Rails", category: "Backend Framework", headers: { "x-runtime": "0.012345" }, html: '<meta name="csrf-param" content="authenticity_token">' },
  { name: "Spring Boot", category: "Backend Framework", headers: { "x-application-context": "app:prod", "set-cookie": ["JSESSIONID=SECRET; Path=/"] }, html: "<html></html>" },
  { name: "ASP.NET Core", category: "Backend Framework", headers: { "x-powered-by": "ASP.NET", "x-aspnet-version": "8.0.1", "set-cookie": [".AspNetCore.Cookies=SECRET; Path=/"] }, html: "<html></html>" },
  { name: "CodeIgniter", category: "Backend Framework", headers: { "set-cookie": ["ci_session=SECRET; Path=/"] }, html: "<html></html>" },
  { name: "PHP", category: "Backend Language", headers: { "x-powered-by": "PHP/8.2.12" }, html: "<html></html>" },

  // Web Servers (9)
  { name: "Google Web Server", category: "Web Server", headers: { server: "gws" }, html: "<html></html>" },
  { name: "Apache", category: "Web Server", headers: { server: "Apache/2.4.58 (Ubuntu)" }, html: "<html></html>" },
  { name: "Nginx", category: "Web Server", headers: { server: "nginx/1.24.0" }, html: "<html></html>" },
  { name: "Microsoft IIS", category: "Web Server", headers: { server: "Microsoft-IIS/10.0" }, html: "<html></html>" },
  { name: "Caddy", category: "Web Server", headers: { server: "Caddy" }, html: "<html></html>" },
  { name: "LiteSpeed", category: "Web Server", headers: { server: "LiteSpeed" }, html: "<html></html>" },
  { name: "OpenResty", category: "Web Server", headers: { server: "openresty/1.21.4.1" }, html: "<html></html>" },
  { name: "HAProxy", category: "Web Server", headers: { server: "HAProxy" }, html: "<html></html>" },
  { name: "Traefik", category: "Web Server", headers: { server: "Traefik" }, html: "<html></html>" },

  // JavaScript Libraries & CSS (9)
  { name: "Bootstrap", category: "JavaScript Libraries", html: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css">' },
  { name: "Tailwind CSS", category: "JavaScript Libraries", html: '<script src="https://cdn.tailwindcss.com"></script>' },
  { name: "jQuery", category: "JavaScript Libraries", html: '<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>' },
  { name: "Lodash", category: "JavaScript Libraries", html: '<script src="https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js"></script>' },
  { name: "Axios", category: "JavaScript Libraries", html: '<script src="https://cdn.jsdelivr.net/npm/axios@1.6.7/dist/axios.min.js"></script>' },
  { name: "Alpine.js", category: "JavaScript Libraries", html: '<script src="https://unpkg.com/alpinejs@3.13.5/dist/cdn.min.js"></script><div x-data="{ open: false }"></div>' },
  { name: "Three.js", category: "JavaScript Libraries", html: '<script src="https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.min.js"></script>' },
  { name: "GSAP", category: "JavaScript Libraries", html: '<script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>' },
  { name: "Chart.js", category: "JavaScript Libraries", html: '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>' },

  // CDN & Hosting (13)
  { name: "Cloudflare", category: "CDN", headers: { server: "cloudflare", "cf-ray": "8a1b-SIN" }, html: "<html></html>" },
  { name: "Amazon CloudFront", category: "CDN", headers: { "x-amz-cf-id": "abc123", via: "1.1 CloudFront" }, html: "<html></html>" },
  { name: "Fastly", category: "CDN", headers: { "x-fastly-request-id": "fastly-123", "x-served-by": "cache-sin1" }, html: "<html></html>" },
  { name: "Akamai", category: "CDN", headers: { "x-akamai-transformed": "9 - 0", server: "AkamaiGHost" }, html: "<html></html>" },
  { name: "Vercel", category: "Hosting", headers: { "x-vercel-id": "sin1::123", server: "Vercel" }, html: "<html></html>" },
  { name: "Netlify", category: "Hosting", headers: { "x-nf-request-id": "nf-123", server: "Netlify" }, html: "<html></html>" },
  { name: "Google Cloud", category: "CDN", headers: { via: "1.1 google", server: "Google Frontend" }, html: "<html></html>" },
  { name: "AWS", category: "CDN", headers: { "x-amz-request-id": "req-1", server: "AmazonS3" }, html: "<html></html>" },
  { name: "Azure", category: "CDN", headers: { "x-azure-ref": "0abc", "x-ms-request-id": "ms-1" }, html: "<html></html>" },
  { name: "GitHub Pages", category: "Hosting", headers: { server: "GitHub.com", "x-github-request-id": "gh-1" }, html: "<html></html>" },
  { name: "Heroku", category: "Hosting", headers: { via: "1.1 vegur" }, html: "<html></html>" },
  { name: "Render", category: "Hosting", headers: { "x-render-origin-server": "Render" }, html: "<html></html>" },
  { name: "Fly.io", category: "Hosting", headers: { "fly-request-id": "fly-1" }, html: "<html></html>" },

  // Analytics (6)
  { name: "Google Analytics", category: "Analytics", html: '<script src="https://www.googletagmanager.com/gtag/js?id=G-12345"></script>' },
  { name: "Google Tag Manager", category: "Analytics", html: '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-XYZ123"></script>' },
  { name: "Matomo", category: "Analytics", html: '<script src="/matomo/matomo.js"></script><script>var _paq = window._paq || [];</script>' },
  { name: "Hotjar", category: "Analytics", html: '<script src="https://static.hotjar.com/c/hotjar-12345.js"></script>' },
  { name: "Meta Pixel", category: "Analytics", html: '<script src="https://connect.facebook.net/en_US/fbevents.js"></script>' },
  { name: "Microsoft Clarity", category: "Analytics", html: '<script src="https://www.clarity.ms/tag/abc123"></script>' },

  // Other (10)
  { name: "Stripe", category: "Other", html: '<script src="https://js.stripe.com/v3/"></script>' },
  { name: "PayPal", category: "Other", html: '<script src="https://www.paypal.com/sdk/js?client-id=test"></script>' },
  { name: "Auth0", category: "Other", html: '<script src="https://cdn.auth0.com/js/auth0-spa-js/2.0/auth0-spa-js.production.js"></script>' },
  { name: "Clerk", category: "Other", html: '<script src="https://test.clerk.accounts.dev/npm/@clerk/clerk-js@4/dist/clerk.browser.js"></script>' },
  { name: "Socket.IO", category: "Other", html: '<script src="https://cdn.socket.io/4.7.4/socket.io.min.js"></script>' },
  { name: "GraphQL", category: "Other", html: '<script>window.__APOLLO_STATE__ = {};</script>' },
  { name: "Algolia", category: "Other", html: '<script src="https://cdn.jsdelivr.net/npm/algoliasearch@4/dist/algoliasearch-lite.umd.js"></script>' },
  { name: "reCAPTCHA", category: "Other", html: '<script src="https://www.google.com/recaptcha/api.js"></script>' },
  { name: "hCaptcha", category: "Other", html: '<script src="https://js.hcaptcha.com/1/api.js"></script>' },
  { name: "Cloudflare Turnstile", category: "Other", html: '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>' },
];

const NEGATIVE_FIXTURES = [
  { label: "Generic HTML page", headers: {}, html: "<html><head><title>Company</title></head><body><main id=\"main\" class=\"container header footer\"><p>Welcome to our portal.</p></main></body></html>" },
  { label: "Prose mentioning tech names", headers: {}, html: "<html><body><article>We migrated from WordPress, Drupal, Joomla, Magento, Shopify, React, Angular, Vue, Next.js, Laravel, Django, Nginx, Apache, Cloudflare, Tailwind, Bootstrap, and jQuery.</article></body></html>" },
  { label: "Unrelated script filenames", headers: {}, html: '<html><body><script src="/js/analytics-helper.js"></script><script src="/js/my-bootstrap-init.js"></script><script src="/js/react-like-demo.js"></script></body></html>' },
  { label: "Ambiguous PHPSESSID alone (no Magento)", headers: { "set-cookie": ["PHPSESSID=secret123; Path=/"] }, html: "<html><body>Hello</body></html>" },
  { label: "Ambiguous JSESSIONID alone (no Spring Boot)", headers: { "set-cookie": ["JSESSIONID=secret123; Path=/"] }, html: "<html><body>Hello</body></html>" },
  { label: "Ambiguous SwaggerUIBundle alone (no FastAPI)", headers: {}, html: "<html><body><script>SwaggerUIBundle({})</script></body></html>" },
  { label: "Ambiguous generic csrf-token alone (no Laravel)", headers: {}, html: '<html><head><meta name="csrf-token" content="ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"></head></html>' },
  { label: "Empty HTML & missing headers", headers: undefined, html: "" },
  { label: "Malformed HTML", headers: {}, html: "<html><head><title>Broken<<<<div class='test'>text" },
];

function computeMetrics(tp, fp, fn) {
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

async function runAudit() {
  console.log("=== 1. Inventory Coverage Check ===");
  const allJson = loadFingerprints();
  const dbTechNames = new Set([
    ...allJson.map((f) => f.name),
    ...technologyRules.map((r) => r.name),
  ]);
  const fixtureTechNames = new Set(POSITIVE_FIXTURES.map((f) => f.name));
  const missingFromFixtures = [...dbTechNames].filter((n) => !fixtureTechNames.has(n));
  assert.strictEqual(missingFromFixtures.length, 0, `Missing fixtures for: ${missingFromFixtures.join(", ")}`);
  console.log(`Inventory verified: ${dbTechNames.size} unique technologies, ${allJson.length} JSON rules, ${technologyRules.length} JS rules.`);

  console.log("\n=== 2. Positive Fixture Evaluation (All 79 Technologies) ===");
  const catStats = new Map();
  const ensureCat = (cat) => {
    if (!catStats.has(cat)) catStats.set(cat, { tp: 0, fp: 0, fn: 0, tn: 0 });
    return catStats.get(cat);
  };

  const failures = [];
  for (const fx of POSITIVE_FIXTURES) {
    const res = analyzeTechnologyEvidence({
      finalUrl: `https://${fx.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.example`,
      headers: fx.headers || {},
      html: fx.html || "",
    });
    const cs = ensureCat(fx.category);
    const matched = res.technologies.find((t) => t.name === fx.name);
    if (matched && matched.evidences && matched.evidences.length > 0) {
      cs.tp++;
    } else {
      cs.fn++;
      failures.push(fx.name);
    }
    const unexpected = res.technologies.filter((t) => t.name !== fx.name);
    cs.fp += unexpected.length;
    if (unexpected.length > 0) {
      console.warn(`  [Unexpected extra on ${fx.name}]: ${unexpected.map((u) => u.name).join(", ")}`);
    }
  }
  assert.strictEqual(failures.length, 0, `Failed positive fixtures: ${failures.join(", ")}`);
  console.log(`All ${POSITIVE_FIXTURES.length}/${POSITIVE_FIXTURES.length} positive fixtures passed!`);

  console.log("\n=== 3. Negative Fixture Evaluation ===");
  let negTn = 0;
  let negFp = 0;
  for (const nf of NEGATIVE_FIXTURES) {
    const res = analyzeTechnologyEvidence({
      finalUrl: "https://negative.example",
      headers: nf.headers,
      html: nf.html,
    });
    if (res.technologies.length === 0) {
      negTn++;
    } else {
      negFp += res.technologies.length;
      console.error(`  [FALSE POSITIVE on "${nf.label}"]:`, res.technologies.map((t) => `${t.name} (${t.confidence}%)`));
    }
  }
  assert.strictEqual(negFp, 0, `Negative fixtures produced ${negFp} false positive(s)!`);
  console.log(`All ${negTn}/${NEGATIVE_FIXTURES.length} negative fixtures produced 0 false positives!`);

  console.log("\n=== 4. Cookie Secret Redaction & Repeated Signal Anti-Inflation ===");
  const cookieRes = analyzeTechnologyEvidence({
    finalUrl: "https://laravel.example",
    headers: { "set-cookie": ["laravel_session=SUPER_SECRET_SESSION_TOKEN; Path=/; HttpOnly"] },
    html: "<html></html>",
  });
  const laravelTech = cookieRes.technologies.find((t) => t.name === "Laravel");
  assert.ok(laravelTech);
  assert.ok(!JSON.stringify(laravelTech).includes("SUPER_SECRET_SESSION_TOKEN"), "Raw cookie value must be redacted!");
  assert.ok(laravelTech.evidence.includes("laravel_session=<redacted>"));

  const dupRes = analyzeTechnologyEvidence({
    finalUrl: "https://dup.example",
    headers: { server: "nginx/1.24.0" },
    html: "<html></html>",
  });
  const nginxTech = dupRes.technologies.find((t) => t.name === "Nginx");
  assert.strictEqual(nginxTech.signals.length, 1, "Repeated identical Header rule must not inflate signals");
  assert.strictEqual(nginxTech.evidences.length, 1, "Repeated identical evidence must be deduplicated");
  assert.strictEqual(nginxTech.confidence, 92, "Single strong Nginx header should remain 92%");
  console.log("[PASS] Cookie redaction & repeated-signal anti-inflation verified");

  console.log("\n=== 5. Mixed Combinations & Conflict Testing ===");
  const mixedCombos = [
    {
      label: "Next.js + React",
      headers: { "x-powered-by": "Next.js" },
      html: '<div data-reactroot=""></div><script id="__NEXT_DATA__">{}</script><script src="/_next/static/app.js"></script>',
      expect: ["Next.js", "React"],
      expectNoConflicts: true,
    },
    {
      label: "WordPress + jQuery",
      headers: {},
      html: '<meta name="generator" content="WordPress 6.4.2"><script src="/wp-includes/js/jquery/jquery-3.7.1.min.js"></script>',
      expect: ["WordPress", "jQuery"],
      expectNoConflicts: true,
    },
    {
      label: "Nginx + Cloudflare",
      headers: { server: "nginx/1.24.0", "cf-ray": "8a1b-SIN" },
      html: "<html></html>",
      expect: ["Nginx", "Cloudflare"],
      expectNoConflicts: true,
    },
    {
      label: "Laravel + Bootstrap",
      headers: { "set-cookie": ["laravel_session=xyz; Path=/"] },
      html: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css">',
      expect: ["Laravel", "Bootstrap"],
      expectNoConflicts: true,
    },
    {
      label: "React + Tailwind CSS",
      headers: {},
      html: '<div data-reactroot=""></div><script src="https://cdn.tailwindcss.com"></script>',
      expect: ["React", "Tailwind CSS"],
      expectNoConflicts: true,
    },
  ];
  for (const mc of mixedCombos) {
    const res = analyzeTechnologyEvidence({ finalUrl: "https://mix.example", headers: mc.headers, html: mc.html });
    for (const exp of mc.expect) {
      assert.ok(res.technologies.some((t) => t.name === exp), `${mc.label} missing ${exp}`);
    }
    if (mc.expectNoConflicts) {
      assert.strictEqual(res.conflictDetails.length, 0, `${mc.label} should have no conflicts`);
    }
  }
  console.log(`[PASS] All ${mixedCombos.length} mixed technology combinations verified`);

  console.log("\n=== 6. Category & Overall Accuracy Metrics ===");
  let totalTp = 0, totalFp = 0, totalFn = 0;
  for (const [cat, s] of catStats.entries()) {
    totalTp += s.tp; totalFp += s.fp; totalFn += s.fn;
    const m = computeMetrics(s.tp, s.fp, s.fn);
    console.log(
      `  ${cat.padEnd(22)} | TP=${s.tp} FP=${s.fp} FN=${s.fn} | P=${m.precision.toFixed(3)} R=${m.recall.toFixed(3)} F1=${m.f1.toFixed(3)}`
    );
  }
  const overall = computeMetrics(totalTp, totalFp, totalFn);
  console.log(
    `  ${"OVERALL".padEnd(22)} | TP=${totalTp} TN=${negTn} FP=${totalFp + negFp} FN=${totalFn} | P=${overall.precision.toFixed(3)} R=${overall.recall.toFixed(3)} F1=${overall.f1.toFixed(3)}`
  );

  console.log("\n=== 7. Live Website Passive Validation ===");
  for (const domain of ["google.com", "github.com", "wordpress.org", "example.com"]) {
    const live = await detectTechnology(domain);
    assert.strictEqual(live.success, true, `Live scan ${domain} failed`);
    console.log(`  [${domain}] (${live.totalDetected} detected):`);
    for (const t of live.technologies) {
      console.log(`    - ${t.name} | ${t.stackCategory} | ${t.confidence}% (${t.status}) | ver=${t.version || "Version Unknown"} | evidence=${t.evidence}`);
    }
  }

  console.log("\nCOMPREHENSIVE TECHNOLOGY AUDIT PASSED!");
}

runAudit().catch((err) => {
  console.error("AUDIT FAILED:", err);
  process.exit(1);
});
