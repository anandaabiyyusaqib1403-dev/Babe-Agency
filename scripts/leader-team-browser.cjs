"use strict";
const assert = require("assert/strict");
const http = require("http");
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const os = require("os");

const root = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "babe-team-"));
const file = (name, contents) => fs.writeFileSync(path.join(tmp, name), contents);
file("loader.cjs", `const swc=require(${JSON.stringify(require.resolve("next/dist/build/swc"))});module.exports=function(s){const done=this.async();swc.loadBindings().then(()=>swc.transform(s,{jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}},target:'es2020'},module:{type:'es6'}})).then(r=>done(null,r.code),done)}`);
file("link.js", `import React from 'react';export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`);
file("entry.tsx", `import React from 'react';import{createRoot}from'react-dom/client';import{LeaderHubWorkspace,LeaderTeamExperience}from ${JSON.stringify(path.join(root,"src/components/leader-hub-workspace.tsx"))};import{resolveLeaderOverviewCapabilities}from ${JSON.stringify(path.join(root,"src/lib/leader-overview-model.ts"))};const q=new URLSearchParams(location.search);const caps={role:q.has('admin')?'super_admin':'leader',scope:q.has('agency')?'agency':'team',canManage:q.has('admin')||q.has('agency')};createRoot(document.getElementById('root')).render(<LeaderHubWorkspace activePath="/leader/team" capabilities={caps} overviewCapabilities={resolveLeaderOverviewCapabilities(caps)}><LeaderTeamExperience/></LeaderHubWorkspace>);`);

const webpack = require("next/dist/compiled/webpack/webpack").webpack;
webpack({ mode: "development", entry: path.join(tmp, "entry.tsx"), output: { path: tmp, filename: "bundle.js" }, resolve: { extensions: [".tsx", ".ts", ".js", ".mjs"], modules: [path.join(root, "node_modules")], alias: { "@": path.join(root, "src"), "next/link$": path.join(tmp, "link.js") } }, module: { rules: [{ test: /\.(tsx?|js)$/, exclude: /node_modules/, use: path.join(tmp, "loader.cjs") }] } }, (error, stats) => {
  if (error || stats.hasErrors()) { console.error(error || stats.toString({ all: false, errors: true })); process.exitCode = 1; return; }
  runBrowserChecks().catch(error => { console.error(error); process.exitCode = 1; });
});

async function runBrowserChecks() {
  const css = ["src/app/globals.css", "src/app/app.css", "src/app/leader/leader.css", "src/app/leader/leader-interactions.css", "src/app/leader/team/team.css"].map(name => fs.readFileSync(path.join(root, name), "utf8").replace(/@import[^;]+;/g, "")).join("\n");
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", req.url === "/bundle.js" ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8");
    res.end(req.url === "/bundle.js" ? fs.readFileSync(path.join(tmp, "bundle.js")) : `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{padding:24px;background:var(--color-background);font-family:Arial,sans-serif}#root{max-width:1120px;margin:auto}</style><div id="root"></div><script src="/bundle.js"></script></html>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  let releaseCreate;
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    const writes = [];
    const teamRequests = [];
    let directoryRequests = [];
    let mode = "empty";
    let directoryScope = "agency";
    let directoryEmpty = false;
    let holdCreate = false;
    let memberErrorCount = 0;
    page.on("pageerror", error => { errors.push(error.message); console.error("BROWSER ERROR", error.message); });
    await page.route("**/api/leader/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET") {
        writes.push({ method: request.method(), url: url.pathname, body: request.postDataJSON() });
        if (url.pathname === "/api/leader/teams" && request.method() === "POST") {
          if (holdCreate) await new Promise(resolve => { releaseCreate = resolve; });
          mode = "created";
          return route.fulfill({ status: 201, json: { data: { id: "00000000-0000-4000-8000-000000000010", complete: false, leaderFailure: true, membershipFailures: ["00000000-0000-4000-8000-000000000002"] } } });
        }
        return route.fulfill({ status: 201, json: { data: { id: "membership-id" } } });
      }
      if (url.pathname === "/api/leader/teams") {
        teamRequests.push(url);
        const pageNumber = Number(url.searchParams.get("page") ?? 1);
        const pageSize = Number(url.searchParams.get("pageSize") ?? 25);
        const search = url.searchParams.get("search") ?? "";
        const isStats = pageSize === 1;
        if (isStats) {
          const total = mode === "populated" ? (url.searchParams.get("status") === "active" ? 8 : 30) : mode === "assigned" ? 1 : 0;
          return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize, total }, capabilities: { memberSort: true, leaderSearch: true } } });
        }
        if (search && search.toLowerCase().includes("missing")) return route.fulfill({ json: { data: [], pagination: { page: pageNumber, pageSize, total: 0 }, capabilities: { memberSort: true, leaderSearch: true } } });
        const total = mode === "populated" ? 30 : mode === "assigned" ? 1 : 0;
        const data = Array.from({ length: Math.max(0, Math.min(pageSize, total - (pageNumber - 1) * pageSize)) }, (_, index) => ({ id: `team-${(pageNumber - 1) * pageSize + index + 1}`, name: `Team ${(pageNumber - 1) * pageSize + index + 1}`, description: "Operations", status: "active", created_at: "2026-11-22T00:00:00Z", membershipCount: 2, leaders: [] }));
        return route.fulfill({ json: { data, pagination: { page: pageNumber, pageSize, total }, capabilities: { memberSort: true, leaderSearch: true } } });
      }
      if (url.pathname === "/api/leader/members") {
        directoryRequests.push(url);
        if (memberErrorCount > 0) { memberErrorCount--; return route.fulfill({ status: 503, json: { error: "member_directory_unavailable" } }); }
        if (directoryScope === "team" && mode !== "assigned") return route.fulfill({ json: { data: [], pagination: { page: Number(url.searchParams.get("page") ?? 1), pageSize: Number(url.searchParams.get("pageSize") ?? 25), total: 0 }, summary: { activeMembers: 0, assignedMembers: 0, unassignedMembers: 0, inactiveMembers: 0 }, capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: true } } });
        if (directoryScope === "team" && mode === "assigned") return route.fulfill({ json: { data: [{ id: "00000000-0000-4000-8000-000000000003", fullName: "Assigned Member", isActive: true, joinedAt: "2026-01-01", jobTitle: "Designer", role: null, teams: [{ teamId: "team-1", teamName: "Team 1", status: "active", teamStatus: "active", position: "Designer", department: "Studio" }] }], pagination: { page: 1, pageSize: 25, total: 1 }, summary: { activeMembers: 1, assignedMembers: 1, unassignedMembers: 0, inactiveMembers: 0 }, capabilities: { memberStatus: false, assignmentFilter: false, teamFilter: true } } });
        if (directoryEmpty) return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 25, total: 0 }, capabilities: { memberStatus: false, assignmentFilter: false } } });
        if (url.searchParams.has("search") && !url.searchParams.get("search").toLowerCase().includes("member")) return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 25, total: 0 }, capabilities: { memberStatus: false, assignmentFilter: false } } });
        if (url.searchParams.get("search") === "Member 2") return route.fulfill({ json: { data: [{ id: "00000000-0000-4000-8000-000000000003", fullName: "Member 2", isActive: true, joinedAt: "2026-01-01", jobTitle: "Designer", role: null, teams: [] }], pagination: { page: 1, pageSize: 25, total: 1 }, capabilities: { memberStatus: false, assignmentFilter: false } } });
        const members = [{ id: "00000000-0000-4000-8000-000000000002", fullName: "Member 1", isActive: true, joinedAt: "2026-01-01", jobTitle: "Designer", role: null, leaderEligible: true, teams: [] }, { id: "00000000-0000-4000-8000-000000000003", fullName: "Member 2", isActive: true, joinedAt: "2026-01-01", jobTitle: "Producer", role: null, leaderEligible: false, teams: mode === "created" ? [{ teamId: "00000000-0000-4000-8000-000000000010", teamName: "Studio", status: "active", teamStatus: "active", position: "", department: "" }] : [] }];
        return route.fulfill({ json: { data: members, pagination: { page: 1, pageSize: 100, total: members.length }, capabilities: { memberStatus: false, assignmentFilter: false, searchFields: "name" } } });
      }
      if (url.pathname === "/api/leader/overview") return route.fulfill({ json: { data: { metrics: { status: "ready", data: { activeTeams: mode === "populated" ? 8 : 0, inactiveTeams: 0, activeMembers: 2, membersWithoutTeam: 1, publishedAnnouncements: 0, scheduledAnnouncements: 0, evaluations: 0 } }, activity: { status: "ready", data: [] }, announcements: { status: "ready", data: [] }, teamDistribution: { status: "ready", data: [] } } } });
      if (url.pathname.endsWith("/members")) return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 100, total: 0 } } });
      if (url.pathname.endsWith("/history")) return route.fulfill({ json: { data: { membership: [], activity: [] } } });
      return route.fulfill({ json: { data: [] } });
    });

    const base = `http://127.0.0.1:${server.address().port}`;
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}/?admin`);
    await page.getByText("Belum ada struktur tim", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Struktur Tim" }).waitFor();
    await page.getByRole("button", { name: "Buat Tim", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Buat Tim Pertama" }).count(), 1);
    assert.equal(await page.getByText("Metrik dan direktori anggota agency-wide memerlukan cakupan akses agency.").count(), 1);

    await page.setViewportSize({ width: 1115, height: 900 });
    await page.screenshot({ path: path.join(tmp, "team-1115.png"), fullPage: true });
    await page.setViewportSize({ width: 768, height: 900 });
    await page.screenshot({ path: path.join(tmp, "team-768.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(tmp, "team-390.png"), fullPage: true });

    directoryScope = "team";
    await page.goto(base);
    await page.getByText("Belum ada tim yang ditugaskan.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Buat Tim", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Buat Tim Pertama" }).count(), 0);
    await page.getByRole("tab", { name: "Direktori anggota" }).click();
    await page.getByText("Belum ada tim yang ditugaskan.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Tambahkan ke tim/ }).count(), 0);

    mode = "assigned";
    await page.goto(base);
    await page.getByText("Team 1", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Buat Tim", exact: true }).count(), 0);
    await page.getByRole("tab", { name: "Direktori anggota" }).click();
    await page.getByText("Assigned Member", { exact: true }).waitFor();
    assert.equal(await page.getByText("Team 1", { exact: true }).count(), 1);

    mode = "empty";

    directoryScope = "agency";
    memberErrorCount = 1;
    await page.goto(`${base}/?agency`);
    await page.getByRole("heading", { name: "Struktur Tim" }).waitFor();
    await page.getByRole("button", { name: "Buat Tim", exact: true }).waitFor();
    await page.getByRole("tab", { name: "Direktori anggota" }).click();
    await page.getByRole("alert").getByRole("button", { name: "Coba lagi" }).waitFor();
    await page.getByRole("button", { name: "Coba lagi" }).click();
    await page.getByText("Member 1", { exact: true }).waitFor();
    for (const width of [1440, 1115, 768, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(tmp, `directory-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 700 });
    await page.getByLabel("Cari anggota atau tim").fill("Member 2");
    await page.waitForFunction(() => [...document.querySelectorAll("tbody tr")].some(row => row.textContent.includes("Member 2")));
    await page.waitForFunction(() => [...document.querySelectorAll("tbody tr")].length === 1);
    assert(directoryRequests.some(url => url.searchParams.get("search") === "Member 2"));
    await page.getByLabel("Cari anggota atau tim").fill("Missing");
    await page.getByText("Tidak ada anggota yang cocok dengan pencarian Anda.").waitFor();
    directoryEmpty = true;
    await page.getByLabel("Cari anggota atau tim").fill("");
    await page.getByText("Belum ada anggota aktif yang tersedia.").waitFor();
    directoryEmpty = false;

    mode = "populated";
    await page.goto(`${base}/?agency`);
    await page.getByText("30 catatan").waitFor();
    await page.getByLabel("Filter status tim").selectOption("active");
    await page.getByLabel("Urutkan tim").selectOption("newest");
    await page.getByLabel("Cari tim, deskripsi, atau ketua").fill("missing team");
    await page.getByText("Tidak ada tim yang cocok dengan pencarian atau filter.").waitFor();
    await page.getByLabel("Cari tim, deskripsi, atau ketua").fill("");
    await page.getByRole("button", { name: "Berikutnya" }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("article")].some(article => article.textContent.includes("Team 26")));
    assert(teamRequests.some(url => url.searchParams.get("page") === "2"));

    mode = "empty";
    await page.goto(`${base}/?admin`);
    await page.getByRole("button", { name: "Buat Tim Pertama" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const dialogBounds = await dialog.boundingBox();
    assert(dialogBounds && dialogBounds.y >= 0 && dialogBounds.y + dialogBounds.height <= 700);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(tmp, "team-create-dialog-390.png") });
    await page.getByLabel("Nama tim", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Buat Tim", exact: true }).count(), 2);
    const name = page.getByLabel("Nama tim", { exact: true });
    const createButton = dialog.getByRole("button", { name: "Buat Tim", exact: true });
    const createButtonBounds = await createButton.boundingBox();
    assert(createButtonBounds && createButtonBounds.y + createButtonBounds.height <= 700);
    await createButton.click();
    assert.equal(writes.length, 0);
    await name.fill("Studio");
    await page.getByLabel("Ketua tim (opsional)").selectOption("00000000-0000-4000-8000-000000000002");
    await page.getByText("1 anggota dipilih").waitFor();
    holdCreate = true;
    const submit = dialog.getByRole("button", { name: "Buat Tim", exact: true });
    await submit.click();
    await page.waitForFunction(() => document.querySelector('[role="dialog"] button[type="submit"]')?.disabled);
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 1);
    assert.equal(writes.filter(write => write.url === "/api/leader/teams" && write.method === "POST").length, 1);
    const createPayload = writes.find(write => write.url === "/api/leader/teams").body;
    assert(createPayload.initialMemberIds.includes(createPayload.leaderId));
    releaseCreate();
    holdCreate = false;
    await page.getByRole("dialog").filter({ hasText: "Anggota tim" }).waitFor();
    await page.getByRole("heading", { name: "Anggota tim" }).waitFor();
    await page.getByText("Tim dibuat, tetapi 1 penambahan anggota awal dan penetapan ketua belum berhasil.").waitFor();
    await page.getByLabel("Tambahkan anggota").selectOption("00000000-0000-4000-8000-000000000002");
    await page.getByRole("button", { name: "Tambahkan", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[role="status"].leader-hub-toast')?.textContent.includes("Perubahan berhasil disimpan"));
    assert.equal(writes.filter(write => write.url.endsWith("/members") && write.method === "POST").length, 1);
    assert.equal(writes.length, 2);
    await page.getByRole("button", { name: "Close dialog" }).click();
    await page.waitForFunction(() => document.activeElement?.textContent.includes("Buat Tim Pertama"));
    assert.deepEqual(errors, []);
    console.log(`PASS: team scope and capability states, empty states, directory search, team sorting/filtering/pagination, create dialog, leader membership ordering, double-submit guard, partial failure retry; desktop 1440/1115, tablet 768, mobile 390 no overflow; mocked writes only. Screenshots: ${tmp}`);
  } finally {
    releaseCreate?.();
    await browser.close();
    server.close();
  }
}
