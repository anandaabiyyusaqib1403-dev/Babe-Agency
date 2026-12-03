"use strict";
const assert = require("assert/strict");
const http = require("http");
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const os = require("os");

const root = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "babe-perf-"));
const file = (name, contents) => fs.writeFileSync(path.join(tmp, name), contents);
file("loader.cjs", `const swc=require(${JSON.stringify(require.resolve("next/dist/build/swc"))});module.exports=function(s){const done=this.async();swc.loadBindings().then(()=>swc.transform(s,{jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}},target:'es2020'},module:{type:'es6'}})).then(r=>done(null,r.code),done)}`);
file("link.js", `import React from 'react';export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`);
file("entry.tsx", `import React from 'react';import{createRoot}from'react-dom/client';import{LeaderHubWorkspace,LeaderPerformanceExperience}from ${JSON.stringify(path.join(root,"src/components/leader-hub-workspace.tsx"))};import{resolveLeaderOverviewCapabilities}from ${JSON.stringify(path.join(root,"src/lib/leader-overview-model.ts"))};const q=new URLSearchParams(location.search);const caps={role:q.has('admin')?'super_admin':'leader',scope:q.has('agency')?'agency':'team',canManage:q.has('admin')||q.has('agency')};createRoot(document.getElementById('root')).render(<LeaderHubWorkspace activePath="/leader/performance" capabilities={caps} overviewCapabilities={resolveLeaderOverviewCapabilities(caps)}><LeaderPerformanceExperience/></LeaderHubWorkspace>);`);

const webpack = require("next/dist/compiled/webpack/webpack").webpack;
webpack({ mode: "development", entry: path.join(tmp, "entry.tsx"), output: { path: tmp, filename: "bundle.js" }, resolve: { extensions: [".tsx", ".ts", ".js", ".mjs"], modules: [path.join(root, "node_modules")], alias: { "@": path.join(root, "src"), "next/link$": path.join(tmp, "link.js") } }, module: { rules: [{ test: /\.(tsx?|js)$/, exclude: /node_modules/, use: path.join(tmp, "loader.cjs") }] } }, (error, stats) => {
  if (error || stats.hasErrors()) { console.error(error || stats.toString({ all: false, errors: true })); process.exitCode = 1; return; }
  runBrowserChecks().catch(error => { console.error(error); process.exitCode = 1; });
});

async function runBrowserChecks() {
  const css = ["src/app/globals.css", "src/app/app.css", "src/app/leader/leader.css", "src/app/leader/leader-interactions.css", "src/app/leader/performance/performance.css"].map(name => fs.readFileSync(path.join(root, name), "utf8").replace(/@import[^;]+;/g, "")).join("\n");
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", req.url === "/bundle.js" ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8");
    res.end(req.url === "/bundle.js" ? fs.readFileSync(path.join(tmp, "bundle.js")) : `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{padding:24px;background:var(--color-background);font-family:Arial,sans-serif}#root{max-width:1120px;margin:auto}</style><div id="root"></div><script src="/bundle.js"></script></html>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    const writes = [];
    let scenario = "populated"; // populated | empty | error | no_assigned_teams
    let performanceErrorCount = 0;

    page.on("pageerror", error => { errors.push(error.message); console.error("BROWSER ERROR", error.message); });

    await page.route("**/api/leader/**", async route => {
      const request = route.request();
      const url = new URL(request.url());

      if (request.method() !== "GET") {
        writes.push({ method: request.method(), url: url.pathname, body: request.postDataJSON() });
        return route.fulfill({ status: 201, json: { data: { id: "eval-123" } } });
      }

      if (url.pathname === "/api/leader/teams") {
        if (scenario === "no_assigned_teams") {
          return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 25, total: 0 } } });
        }
        return route.fulfill({
          json: {
            data: [
              { id: "team-1", name: "Creative Studio", status: "active" },
              { id: "team-2", name: "Media Performance", status: "active" }
            ],
            pagination: { page: 1, pageSize: 25, total: 2 }
          }
        });
      }

      if (url.pathname === "/api/leader/members") {
        return route.fulfill({
          json: {
            data: [
              { id: "mem-1", fullName: "Budi Santoso", isActive: true, jobTitle: "Senior Art Director", teams: [{ teamId: "team-1", teamName: "Creative Studio", status: "active" }] },
              { id: "mem-2", fullName: "Siti Rahma", isActive: true, jobTitle: "Copywriter", teams: [{ teamId: "team-1", teamName: "Creative Studio", status: "active" }] }
            ],
            pagination: { page: 1, pageSize: 100, total: 2 }
          }
        });
      }

      if (url.pathname === "/api/leader/performance") {
        if (performanceErrorCount > 0) {
          performanceErrorCount--;
          return route.fulfill({ status: 503, json: { error: "performance_service_unavailable" } });
        }

        const search = url.searchParams.get("search") ?? "";
        if (search && search.toLowerCase().includes("nomatch")) {
          return route.fulfill({
            json: {
              data: {
                available: true,
                hasActivity: false,
                summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
                completionsByDate: [],
                byMember: []
              },
              pagination: { total: 0, page: 1, pageSize: 25 },
              summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 }
            }
          });
        }

        if (scenario === "empty") {
          return route.fulfill({
            json: {
              data: {
                available: true,
                hasActivity: false,
                summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 },
                completionsByDate: [],
                byMember: []
              },
              pagination: { total: 0, page: 1, pageSize: 25 },
              summary: { assignedTasks: 0, completedTasks: 0, inProgressTasks: 0 }
            }
          });
        }

        return route.fulfill({
          json: {
            data: {
              available: true,
              hasActivity: true,
              summary: { assignedTasks: 10, completedTasks: 6, inProgressTasks: 3 },
              completionsByDate: [
                { date: "2026-11-10", completedTasks: 2 },
                { date: "2026-11-12", completedTasks: 4 }
              ],
              byMember: [
                {
                  member_id: "mem-1",
                  full_name: "Budi Santoso",
                  teams: ["Creative Studio"],
                  assigned_tasks: 6,
                  completed_tasks: 4,
                  in_progress_tasks: 2,
                  completion_rate: 66.7,
                  last_activity_at: "2026-11-12T14:30:00Z",
                  recent_tasks: [
                    { title: "Key Visual Launch", status: "done", due_date: "2026-11-12", updated_at: "2026-11-12T14:30:00Z" }
                  ]
                },
                {
                  member_id: "mem-2",
                  full_name: "Siti Rahma",
                  teams: ["Creative Studio"],
                  assigned_tasks: 4,
                  completed_tasks: 2,
                  in_progress_tasks: 1,
                  completion_rate: 50.0,
                  last_activity_at: "2026-11-10T11:00:00Z",
                  recent_tasks: [
                    { title: "Brand Voice Copy", status: "in_progress", due_date: "2026-11-15", updated_at: "2026-11-10T11:00:00Z" }
                  ]
                }
              ]
            },
            pagination: { total: 2, page: 1, pageSize: 25 },
            summary: { assignedTasks: 10, completedTasks: 6, inProgressTasks: 3 }
          }
        });
      }

      if (url.pathname === "/api/leader/evaluations") {
        if (scenario === "empty") {
          return route.fulfill({ json: { data: [], pagination: { total: 0, page: 1, pageSize: 25 } } });
        }
        return route.fulfill({
          json: {
            data: [
              {
                id: "eval-1",
                team_id: "team-1",
                member_id: "mem-1",
                evaluator_id: "leader-1",
                period_start: "2026-10-01",
                period_end: "2026-10-31",
                ratings: {},
                observations: "Performa kreatif sangat memuaskan.",
                strengths: "Kepemimpinan visual yang tajam.",
                improvement_areas: "Manajemen waktu revisi klien.",
                recommendations: "Fokus pada efisiensi aset.",
                status: "finalized",
                created_at: "2026-11-01T00:00:00Z"
              }
            ],
            pagination: { total: 1, page: 1, pageSize: 25 }
          }
        });
      }

      return route.continue();
    });

    const checkNoOverflow = async (label) => {
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const innerWidth = await page.evaluate(() => window.innerWidth);
      assert.ok(scrollWidth <= innerWidth + 1, `Horizontal overflow at ${label}: ${scrollWidth} > ${innerWidth}`);
    };

    // 1. Desktop 1440px Populated (Agency Scope)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${server.address().port}/?agency=1&admin=1`);
    await page.waitForSelector(".leader-performance-header h2");
    await page.waitForSelector(".leader-hub-performance-trend");
    await page.waitForSelector(".leader-hub-table tbody tr");
    await page.waitForSelector(".leader-hub-evaluation-list article");
    await checkNoOverflow("desktop-1440");
    await page.screenshot({ path: path.join(tmp, "01-desktop-1440.png") });

    // Verify Metrics and Completion Rate
    const metricsText = await page.textContent(".leader-hub-metrics");
    assert.match(metricsText, /Tugas ditugaskan/);
    assert.match(metricsText, /Tugas selesai/);
    assert.match(metricsText, /Sedang dikerjakan/);
    assert.match(metricsText, /Tingkat penyelesaian/);
    assert.match(metricsText, /60,0%/);

    // Verify Header Scope Badge
    const headerScopeText = await page.textContent(".leader-performance-scope-badge");
    assert.match(headerScopeText, /Seluruh Agensi/);

    // 2. Compact Desktop 1115px
    await page.setViewportSize({ width: 1115, height: 800 });
    await checkNoOverflow("desktop-1115");
    await page.screenshot({ path: path.join(tmp, "02-desktop-1115.png") });

    // 3. Tablet 768px
    await page.setViewportSize({ width: 768, height: 1024 });
    await checkNoOverflow("tablet-768");
    await page.screenshot({ path: path.join(tmp, "03-tablet-768.png") });

    // 4. Mobile 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await checkNoOverflow("mobile-390");
    await page.screenshot({ path: path.join(tmp, "04-mobile-390.png") });

    // 5. Test Member Detail Dialog
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.click(".leader-hub-title-button");
    await page.waitForSelector(".ui-dialog");
    const detailTitle = await page.textContent(".ui-dialog h2, .ui-dialog [role='heading']");
    assert.match(detailTitle, /Performa · Budi Santoso/);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".ui-dialog", { state: "detached" });

    // 6. Test Create Evaluation Dialog validation & lock
    await page.click("button:has-text('+ Buat evaluasi')");
    await page.waitForSelector(".leader-hub-evaluation-form");
    // Select member (auto-selects the team)
    const selects = page.locator(".leader-hub-evaluation-form select");
    await selects.nth(0).selectOption("mem-1");
    // Invalid dates (end < start)
    const dateInputs = page.locator(".leader-hub-evaluation-form input[type='date']");
    await dateInputs.nth(0).fill("2026-11-20");
    await dateInputs.nth(1).fill("2026-11-10");
    await page.click(".leader-hub-evaluation-form button:has-text('Simpan Evaluasi')");
    await page.waitForSelector(".leader-hub-field-error");
    const errorMsg = await page.textContent(".leader-hub-field-error");
    assert.match(errorMsg, /Periode selesai tidak boleh lebih awal/);
    await page.click(".leader-hub-evaluation-form button:has-text('Batal')");
    await page.waitForSelector(".ui-dialog", { state: "detached" });

    // 7. Search no match
    await page.fill("input[placeholder='Cari anggota']", "nomatch");
    await page.waitForSelector(".leader-hub-empty-inline");
    const noMatchText = await page.textContent(".leader-hub-empty-inline strong");
    assert.equal(noMatchText, "Anggota tidak ditemukan");
    await page.fill("input[placeholder='Cari anggota']", "");

    // 8. Empty state scenario (succeeds with no records)
    scenario = "empty";
    await page.selectOption("select[aria-label='Rentang tanggal']", "today");
    await page.waitForSelector(".leader-hub-empty-compact");
    const emptyTrend = await page.textContent(".leader-hub-empty-compact strong");
    assert.equal(emptyTrend, "Belum ada aktivitas penyelesaian");
    const emptyOp = await page.textContent(".leader-hub-empty-inline strong");
    assert.equal(emptyOp, "Belum ada aktivitas operasional");
    const emptyEval = await page.textContent(".leader-hub-panel:has-text('Evaluasi Anggota') .leader-hub-empty-inline strong");
    assert.equal(emptyEval, "Belum ada evaluasi tercatat");
    await page.screenshot({ path: path.join(tmp, "05-empty-states.png") });

    // 9. Error and Recoverability
    performanceErrorCount = 1;
    await page.selectOption("select[aria-label='Rentang tanggal']", "month");
    await page.waitForSelector(".leader-hub-performance-error");
    const errorBanner = await page.textContent(".leader-hub-performance-error");
    assert.match(errorBanner, /Layanan performa tugas belum tersedia/);
    // Click Coba lagi to recover
    scenario = "populated";
    await page.click(".leader-hub-performance-error button:has-text('Coba lagi')");
    await page.waitForSelector(".leader-hub-table tbody tr");
    await page.screenshot({ path: path.join(tmp, "06-recovered.png") });

    // 10. Team Scoped Leader with NO Assigned Teams
    scenario = "no_assigned_teams";
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForSelector(".leader-performance-empty");
    const emptyState = page.locator(".leader-performance-empty");
    const emptyTitle = await page.getByRole("heading", { name: "Saatnya menemukan tim Anda." }).textContent();
    assert.equal(emptyTitle, "Saatnya menemukan tim Anda.");
    assert.equal(await emptyState.getAttribute("aria-labelledby"), "leader-empty-title");
    assert.equal(await emptyState.getAttribute("role"), "status");
    assert.equal(await page.textContent(".leader-performance-empty-label"), "TEAM ASSIGNMENT");
    const refreshTeamsButton = page.getByRole("button", { name: "Muat ulang tim" });
    assert.equal(await refreshTeamsButton.count(), 1);
    const refreshedTeams = page.waitForResponse(response => new URL(response.url()).pathname === "/api/leader/teams");
    await refreshTeamsButton.click();
    assert.equal((await refreshedTeams).status(), 200);
    await page.screenshot({ path: path.join(tmp, "07-no-assigned-teams.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkNoOverflow("mobile-no-assigned-teams");
    await page.screenshot({ path: path.join(tmp, "08-mobile-no-assigned-teams.png") });
    await page.setViewportSize({ width: 320, height: 800 });
    await checkNoOverflow("small-mobile-no-assigned-teams");

    assert.equal(errors.length, 0, `Browser errors detected: ${JSON.stringify(errors)}`);
    console.log(`PASS: desktop 1440/1115, tablet 768, mobile 390; no overflow; empty states; error recovery; no-assigned-teams state; detail and create evaluation dialogs. Screenshots saved at ${tmp}`);
  } finally {
    await browser.close();
    server.close();
  }
}
