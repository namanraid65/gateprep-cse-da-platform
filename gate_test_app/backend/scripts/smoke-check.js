/**
 * Non-destructive post-deployment smoke checker.
 * Verifies core HTTP endpoints, SEO files, and auth protection without creating or modifying student data.
 *
 * Usage:
 *   BASE_URL=https://gateprep-platform.onrender.com node scripts/smoke-check.js
 *   (Optional read-only auth check: SMOKE_TEST_TOKEN=<jwt> BASE_URL=... node scripts/smoke-check.js)
 */
const baseUrl = String(process.env.BASE_URL || "").trim().replace(/\/+$/, "");
if (!baseUrl) {
  console.error(JSON.stringify({ ok: false, error: "BASE_URL environment variable is required." }));
  process.exit(1);
}

const token = String(process.env.SMOKE_TEST_TOKEN || "").trim();

async function check(name, path, { expectStatus = 200, headers = {}, validate } = {}) {
  const url = `${baseUrl}${path}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (res.status !== expectStatus) {
    throw new Error(`${name}: expected HTTP ${expectStatus}, got ${res.status}`);
  }
  if (validate) validate(text, res);
  return { name, path, status: res.status, ok: true };
}

async function main() {
  const checks = [];
  checks.push(
    await check("health", "/api/health", {
      validate: (text) => {
        const json = JSON.parse(text);
        if (!json.ok || !json.dbConnected) throw new Error("Health endpoint reports DB disconnected.");
      },
    })
  );
  checks.push(
    await check("frontend-shell", "/", {
      validate: (text) => {
        if (!text.includes('<div id="root"></div>')) throw new Error("Missing SPA root container.");
      },
    })
  );
  checks.push(
    await check("robots-txt", "/robots.txt", {
      validate: (text) => {
        if (!text.includes("Disallow: /admin")) throw new Error("robots.txt missing private route rules.");
      },
    })
  );
  checks.push(
    await check("sitemap-xml", "/sitemap.xml", {
      validate: (text) => {
        if (!text.includes("<urlset")) throw new Error("sitemap.xml is not valid XML.");
      },
    })
  );
  checks.push(await check("admin-auth-guard", "/api/admin/overview", { expectStatus: 401 }));
  checks.push(await check("questions-auth-guard", "/api/questions", { expectStatus: 401 }));

  if (token) {
    checks.push(
      await check("read-only-questions", "/api/questions?limit=1", {
        headers: { Authorization: `Bearer ${token}` },
        validate: (text) => {
          const json = JSON.parse(text);
          if (!Array.isArray(json.items)) throw new Error("Unexpected /api/questions payload.");
        },
      })
    );
  }

  console.log(JSON.stringify({ ok: true, baseUrl, checks }, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, baseUrl, error: err?.message || "Smoke check failed" }));
  process.exit(1);
});
