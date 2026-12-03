"use strict";
const assert = require('assert/strict'), http = require('http');
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path'), os = require('os');
const root = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'babe-overview-'));
fs.writeFileSync(path.join(tmp, 'loader.cjs'), `const swc=require(${JSON.stringify(require.resolve('next/dist/build/swc'))});module.exports=function(s){const done=this.async();swc.loadBindings().then(()=>swc.transform(s,{jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}},target:'es2020'},module:{type:'es6'}})).then(r=>done(null,r.code),done)}`);
fs.writeFileSync(path.join(tmp, 'link.js'), `import React from 'react';export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`);
fs.writeFileSync(path.join(tmp, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import{LeaderHubWorkspace,LeaderOverviewExperience}from ${JSON.stringify(path.join(root, 'src/components/leader-hub-workspace.tsx'))};import{resolveLeaderOverviewCapabilities}from ${JSON.stringify(path.join(root,'src/lib/leader-overview-model.ts'))};const q=new URLSearchParams(location.search);const capabilities={role:q.has('admin')?'super_admin':'leader',scope:q.has('agency')?'agency':'team',canManage:q.has('admin')||q.has('agency')};window.updateCapabilities=(changes)=>render({...capabilities,...changes});function render(caps){app.render(<LeaderHubWorkspace activePath="/leader" capabilities={caps} overviewCapabilities={resolveLeaderOverviewCapabilities(caps)}><LeaderOverviewExperience currentDate="Minggu, 22 November 2026"/></LeaderHubWorkspace>)}const app=createRoot(document.getElementById('root'));render(capabilities);`);
const webpack = require('next/dist/compiled/webpack/webpack').webpack;
webpack({
    mode: 'development',
    entry: path.join(tmp, 'entry.tsx'),
    output: {
        path: tmp,
        filename: 'bundle.js'
    },
    resolve: {
        extensions: [
            '.tsx',
            '.ts',
            '.js',
            '.mjs'
        ],
        modules: [
            path.join(root, 'node_modules')
        ],
        alias: {
            '@': path.join(root, 'src'),
            'next/link$': path.join(tmp, 'link.js')
        }
    },
    module: {
        rules: [
            {
                test: /\.(tsx?|js)$/,
                exclude: /node_modules/,
                use: path.join(tmp, 'loader.cjs')
            }
        ]
    }
}, async (err, stats)=>{
    if (err || stats.hasErrors()) {
        console.error(err || stats.toString({
            all: false,
            errors: true
        }));
        process.exitCode = 1;
        return;
    }
    runBrowserChecks(tmp).catch((error)=>{
        console.error(error);
        process.exitCode = 1;
    });
});
async function runBrowserChecks(tmp) {
    const css = [
        'src/app/globals.css',
        'src/app/app.css',
        'src/app/leader/leader.css',
        'src/app/leader/leader-interactions.css',
        'src/app/leader/leader-overview.css'
    ].map((p)=>fs.readFileSync(p, 'utf8').replace(/@import[^;]+;/g, '')).join('\n');
    const server = http.createServer((req, res)=>{
        res.setHeader('Content-Type', req.url === '/bundle.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8');
        res.end(req.url === '/bundle.js' ? fs.readFileSync(path.join(tmp, 'bundle.js')) : `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{padding:24px;background:var(--color-background);font-family:Arial,sans-serif}#root{max-width:1120px;margin:auto}</style><div id="root"></div><script src="/bundle.js"></script></html>`);
    });
    await new Promise((r)=>server.listen(0, '127.0.0.1', r));
    const browser = await chromium.launch({
        channel: 'msedge',
        headless: true
    });
    try {
        const page = await browser.newPage();
        let mode = 'empty', writes = 0;
        const errors = [];
        page.on('pageerror', (e)=>{errors.push(e.message);console.error(e.message)});
        await page.route('**/api/leader/**', async (route)=>{
            if (route.request().method() !== 'GET') {
                writes++;
                return route.abort();
            }
            if (mode === 'loading') await new Promise((r)=>setTimeout(r, 1200));
            if (route.request().url().includes('/history')) return route.fulfill({json:{data:{membership:[],activity:[]}}});
            if (mode === 'member-error' && route.request().url().includes('/members')) return route.fulfill({status:503,json:{error:'member_directory_unavailable'}});
            if (route.request().url().includes('/members')) return route.fulfill({json:{data:route.request().url().includes('/teams/') ? (mode==='membership-empty'?[]:[{membership_id:'membership-one',full_name:'Authorized member',status:'active'}]) : [{id:'member-one',fullName:'Authorized member',isActive:true,leaderEligible:false,teams:[]}],pagination:{page:1,pageSize:1,total:mode==='membership-empty'?0:1}}});
            if (mode === 'error') return route.fulfill({
                status: 503,
                json: {
                    error: 'leader_hub_unavailable'
                }
            });
            if (route.request().url().includes('/overview')) return route.fulfill({
                json: {
                    data: {
                        metrics: {
                            status: 'ready',
                            data: {
                                activeTeams: mode === 'assigned' ? 1 : 0,
                                inactiveTeams: 0,activeMembers:1,membersWithoutTeam:0,publishedAnnouncements:0,scheduledAnnouncements:0,evaluations:0
                            }
                        },
                        activity: {
                            status: 'ready',
                            data: []
                        },
                        announcements: {
                            status: 'ready',
                            data: []
                        },
                        teamDistribution: {
                            status: 'ready',
                            data: []
                        }
                    }
                }
            });
            return route.fulfill({
                json: {
                    data: ['assigned','membership-empty'].includes(mode) ? [
                        {
                            id: '00000000-0000-4000-8000-000000000001',
                            name: 'Assigned team',status:'active',membershipCount:1,created_at:'2026-11-22T00:00:00Z',capabilities:{teamId:'00000000-0000-4000-8000-000000000001',canView:true,canManage:true,canManageMemberships:true}
                        }
                    ] : [],
                    pagination: {
                        page: 1,
                        pageSize: 1,
                        total: ['assigned','membership-empty'].includes(mode) ? 1 : 0
                    }
                }
            });
        });
        const base = `http://127.0.0.1:${server.address().port}`;
        for (const width of [
            1440,
            768,
            390
        ]){
            await page.setViewportSize({
                width,
                height: 1000
            });
            await page.goto(base + '/?admin');
            await page.getByRole('button', {
                name: 'Buat Tim Pertama'
            }).waitFor();
            assert.equal(await page.locator('.leader-onboarding-orbit-ring').count(), 3);
            assert.equal(await page.locator('.leader-onboarding-avatar').count(), 5);
            assert.equal(await page.getByRole('link', { name: 'Lihat Direktori Anggota' }).getAttribute('href'), '/leader/team?view=members');
            assert.equal(await page.locator('.leader-getting-started').count(), 0);
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth), false);
            assert.equal(await page.getByText('&nearr;', {exact:true}).count(),0);
            await page.screenshot({
                path: path.join(tmp, `overview-${width}.png`),
                fullPage: true
            });
        }
        await page.getByRole('button', {
            name: 'Buat Tim Pertama'
        }).click();
        await page.getByRole('dialog').waitFor();
        await page.getByLabel('Nama tim', {
            exact: true
        }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('dialog').count(), 0);
        await page.waitForFunction(()=>document.activeElement?.textContent.includes('Buat Tim Pertama'));
        await page.goto(base + '/?admin&agency');
        await page.getByRole('button', { name: 'Buat Tim Pertama' }).waitFor();
        assert.equal(await page.getByText('Tampilan ringkasan agency-wide tidak tersedia dalam cakupan akses Anda.').count(), 0);
        await page.goto(base);
        await page.getByRole('heading', {
            name: 'Belum ada tim yang ditugaskan'
        }).waitFor();
        assert.equal(await page.getByRole('button', {
            name: 'Buat Tim Pertama'
        }).count(), 0);
        assert.equal(await page.getByRole('link', { name: 'Lihat Direktori Anggota' }).count(), 0);
        const links = await page.locator('nav[aria-label="Akses cepat Leader Hub"] a').evaluateAll((els)=>els.map((e)=>e.getAttribute('href')));
        assert.deepEqual(links, [
            '/leader/team',
            '/leader/announcements',
            '/leader/announcements/history'
        ]);
        mode = 'assigned';
        await page.goto(base);
        await page.getByRole('heading', {
            name: 'Tim dalam ruang kerja Anda'
        }).waitFor();
        await page.getByText('1 anggota dalam tim.',{exact:false}).waitFor();
        assert.equal(await page.getByRole('link',{name:/Performa Tim/}).getAttribute('href'),'/leader/performance?teamId=00000000-0000-4000-8000-000000000001');
        await page.goto(base+'/?agency');
        await page.getByLabel('Ringkasan Leader Hub').waitFor();
        mode='membership-empty';
        await page.goto(base);
        await page.getByText('Tim sudah tersedia',{exact:true}).waitFor();
        await page.getByRole('button',{name:'Kelola anggota'}).click();
        await page.getByRole('dialog').waitFor();
        assert.equal(await page.getByText('Kepemimpinan tim',{exact:true}).count(),0);
        await page.keyboard.press('Escape');
        mode='empty';
        await page.goto(base+'/?agency');
        await page.getByRole('button',{name:'Buat Tim Pertama'}).waitFor();
        await page.evaluate(()=>window.updateCapabilities({scope:'team',canManage:false}));
        await page.getByRole('heading',{name:'Belum ada tim yang ditugaskan'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Buat Tim Pertama'}).count(),0);
        mode='member-error';
        await page.goto(base+'/?admin');
        await page.getByRole('button',{name:'Buat Tim Pertama'}).click();
        await page.getByRole('button',{name:'Muat ulang anggota'}).waitFor();
        mode='empty';
        await page.getByRole('button',{name:'Muat ulang anggota'}).click();
        await page.getByText('Authorized member',{exact:true}).waitFor();
        await page.keyboard.press('Escape');
        mode = 'error';
        await page.goto(base + '/?admin');
        await page.getByRole('button', {
            name: 'Coba lagi'
        }).waitFor();
        assert.equal(await page.getByRole('button', {
            name: 'Buat Tim Pertama'
        }).count(), 0);
        mode = 'empty';
        await page.getByRole('button', {
            name: 'Coba lagi'
        }).click();
        await page.getByRole('button', {
            name: 'Buat Tim Pertama'
        }).waitFor();
        mode = 'loading';
        await page.goto(base + '/?admin');
        await page.getByRole('status', {
            name: 'Memuat ruang kerja tim'
        }).waitFor();
        assert.equal(await page.getByRole('button', {
            name: 'Buat Tim Pertama'
        }).count(), 0);
        assert.equal(writes, 0);
        assert.deepEqual(errors, []);
        console.log('PASS: desktop/tablet/mobile, no overflow, authorized onboarding, scoped no assignment, assigned team, existing dialog, Escape and focus restore, routes, error/retry, loading; zero writes or runtime errors. Screenshots: ' + tmp);
    } finally{
        await browser.close();
        server.close();
    }
}
