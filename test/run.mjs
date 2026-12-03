#!/usr/bin/env node
// Kiểm thử AutoClick:
//   1) engine: test/cases.html trong Chromium headless (nhiều kiểu ô tròn, nút mồi, Shadow DOM, iframe…)
//   2) tiện ích thật (nạp thư mục extension/) chạy trên demo/quiz.html:
//      chạy kịch bản, 🎯 chỉ phần tử, nút Dừng / phím Esc, trang tải lại sau mỗi câu.
// Chạy:  node test/run.mjs            (hoặc node test/run.mjs engine | ext)
// Cần playwright-core; nếu thư mục này chưa cài thì dùng bản trong ../webtest.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');
const SHOTS = process.env.AUTOCLICK_SHOTS || path.join(ROOT, 'test', 'shots');
const TMP = process.env.AUTOCLICK_TMP || os.tmpdir();
const ONLY = process.argv[2] || '';

async function loadChromium() {
  const specs = ['playwright-core', pathToFileURL(path.join(ROOT, '..', 'webtest', 'node_modules', 'playwright-core', 'index.mjs')).href];
  for (const s of specs) {
    try { return (await import(s)).chromium; } catch { /* thử cái sau */ }
  }
  console.error('Thiếu playwright-core. Cài: npm i -D playwright-core && npx playwright-core install chromium');
  process.exit(2);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const p = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    const buf = await fs.readFile(p);
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }).end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  console.log(`${cond ? '✓' : '✗'} ${name}${detail !== '' && detail != null ? '  — ' + detail : ''}`);
  if (cond) pass++; else fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function poll(fn, timeout = 60000, every = 250) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch { /* trang đang tải lại */ }
    await sleep(every);
  }
  return null;
}

const chromium = await loadChromium();
await fs.mkdir(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name) });

/* ---------------- 1. engine ---------------- */
if (!ONLY || ONLY === 'engine') {
  console.log('\n# Engine (test/cases.html)');
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on('pageerror', (e) => check('trang cases không lỗi JS', false, e.message));
  await page.goto(`${BASE}/test/cases.html`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 60000 });
  for (const r of await page.evaluate(() => window.__results)) check(r.name, r.ok, r.ok ? '' : r.detail);
  await browser.close();
}

/* ---------------- 2. tiện ích thật ---------------- */
if (!ONLY || ONLY === 'ext') {
  const userDir = await fs.mkdtemp(path.join(TMP, 'autoclick-profile-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    console.log('\n# Tiện ích');
    check('nạp được tiện ích (service worker chạy)', !!sw, sw && sw.url());
    const page = ctx.pages()[0] || (await ctx.newPage());
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // = bấm biểu tượng tiện ích trên thanh công cụ
    const toggle = () => sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return togglePanel(tabs.find((t) => t.active) || tabs[0]);
    });
    const P = (sel) => page.locator(`#autoclick-host ${sel}`);
    const state = () => page.evaluate(() => document.getElementById('autoclick-host')?.shadowRoot?.querySelector('.panel')?.dataset.state);
    const status = () => P('.status').textContent().catch(() => '');
    const setScenario = async (sc) => {
      await P('[data-act="json"]').click();
      await P('.json textarea').fill(JSON.stringify(sc));
      await P('[data-act="apply"]').click();
    };
    const started = () => poll(async () => (await state()) === 'running', 5000, 40);
    const ended = (timeout) => poll(async () => {
      const s = await state();
      return ['done', 'stopped', 'error'].includes(s) ? s : null;
    }, timeout, 200);

    const MAIN = {
      repeat: 0, gap: 100, timeout: 6,
      steps: [
        { type: 'stopIf', value: 'Hoàn thành' },
        { type: 'click', by: 'text', value: 'Đồng ý', optional: true, waitChange: true },
        { type: 'radio', by: 'index', value: '3', all: true, skipAnswered: true },
        { type: 'click', by: 'text', value: 'Tiếp', waitChange: true },
      ],
    };

    // ---- A. SPA: 12 câu, 4 kiểu ô tròn, 3 kiểu nút, nút đổi chỗ / ở xa, hộp thoại giữa bài
    console.log('\n# Demo trắc nghiệm (SPA): nút đổi chỗ, phải cuộn, hiện chậm');
    await page.goto(`${BASE}/demo/quiz.html?seed=11`);
    const shown = await toggle();
    check('bấm biểu tượng → hiện bảng', (await P('.panel').count()) === 1, JSON.stringify(shown));
    await shot(page, '1-bang-mac-dinh.png');
    await setScenario(MAIN);
    check('nhập kịch bản JSON → 4 bước', (await P('.step').count()) === 4);
    const tA = Date.now();
    await P('[data-act="run"]').click();
    await started();
    await sleep(3000);
    await shot(page, '2-dang-chay.png');
    const endA = await ended(180000);
    const dA = await page.evaluate(() => window.__demo);
    check('chạy xong, tự dừng khi thấy “Hoàn thành”', endA === 'done', `${endA} · ${await status()} · ${Math.round((Date.now() - tA) / 1000)}s`);
    check('trả lời đủ 12 câu', dA.answers.length === 12, dA.answers.length);
    check('câu nào cũng chọn đúng đáp án thứ 3 (đủ 4 kiểu ô tròn)', dA.answers.every((a) => a.choice === 2), dA.answers.map((a) => a.choice + 1).join(','));
    check('không bấm nhầm link “Tiếp tục sau”', !dA.exited);
    check('qua được hộp thoại “Đồng ý” giữa bài', dA.finished);
    check('nút nằm dưới bảng AutoClick không bị coi là “bị che”', !(await P('.log').textContent()).includes('bị lớp khác che'));
    await shot(page, '3-xong.png');

    // ---- B. 🎯 chỉ phần tử
    console.log('\n# 🎯 Chỉ phần tử trên trang');
    await page.goto(`${BASE}/demo/quiz.html?seed=5`);
    await toggle();
    check('kịch bản được nhớ theo trang web', (await P('.step').count()) === 4);
    await setScenario({ repeat: 0, gap: 100, timeout: 6, steps: [] });
    await P('[data-act="pick"]').click();
    let box = await page.getByText('2-Biển 2.', { exact: true }).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(150);
    await shot(page, '4-chi-phan-tu.png');
    await page.mouse.down();
    await page.mouse.up();
    await sleep(250);
    const by1 = await P('.step[data-i="0"] [data-f="by"]').inputValue().catch(() => null);
    const v1 = await P('.step[data-i="0"] [data-f="value"]').inputValue().catch(() => null);
    check('🎯 bấm vào đáp án 2 → thêm bước “Ô tròn thứ 2”', by1 === 'index' && v1 === '2', `${by1} ${v1}`);
    check('🎯 cú bấm đó không lọt xuống trang', await page.evaluate(() => !document.querySelector('input[type=radio]:checked') && window.__demo.answers.length === 0));

    await P('[data-act="pick"]').click();
    const next = page.locator('.next');
    await next.scrollIntoViewIfNeeded();
    box = await next.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(150);
    await page.mouse.down();
    await page.mouse.up();
    await sleep(250);
    const by2 = await P('.step[data-i="1"] [data-f="by"]').inputValue().catch(() => null);
    const v2 = await P('.step[data-i="1"] [data-f="value"]').inputValue().catch(() => null);
    check('🎯 bấm vào nút “Tiếp” đang khoá → thêm bước “Bấm Tiếp”', by2 === 'text' && v2 === 'Tiếp', `${by2} ${v2}`);
    await shot(page, '5-sau-khi-chi.png');

    await P('[data-act="once"]').click();
    await started();
    const endB = await ended(30000);
    const dB = await page.evaluate(() => window.__demo);
    check('“Chạy 1 vòng” với 2 bước vừa chỉ → câu 1 chọn đáp án 2 rồi sang câu 2', endB === 'done' && dB.answers.length === 1 && dB.answers[0].choice === 1, `${endB} · ${JSON.stringify(dB.answers)}`);

    // ---- E. Chọn “Biển 1.” → chờ → rồi mới bấm “Tiếp” (yêu cầu thật là 60 giây; ở đây thử 3 giây cho nhanh)
    console.log('\n# Chọn “Biển 1.”, chờ rồi mới bấm “Tiếp”');
    await P('[data-add="wait"]').click();
    const w = P('.step').last().locator('[data-f="sec"]');
    const def = await w.inputValue();
    await w.fill('1.5');
    await P('[data-act="json"]').click();
    const js = JSON.parse(await P('.json textarea').inputValue());
    await P('[data-act="json"]').click();
    check('“+ Chờ” mặc định 60 giây; gõ 1.5 → lưu 1500 ms', def === '60' && js.steps.at(-1).ms === 1500, `${def} · ${js.steps.at(-1).ms}`);
    await setScenario({ repeat: 0, gap: 0, timeout: 6, steps: [
      { type: 'radio', by: 'text', value: 'Biển 1.' },
      { type: 'wait', ms: 3000 },
      { type: 'click', by: 'text', value: 'Tiếp', waitChange: true },
    ] });
    const tE = Date.now();
    await P('[data-act="once"]').click();
    await started();
    const countdown = await poll(async () => { const t = await status(); return /còn \d+ giây/.test(t) ? t : null; }, 3000, 100);
    check('bảng đếm ngược trong lúc chờ', !!countdown, countdown);
    const mid = await page.evaluate(() => ({ n: window.__demo.answers.length, sel: document.querySelector('.ant-radio-wrapper-checked')?.textContent.trim() }));
    check('trong lúc chờ: đã chọn “1-Biển 1.” nhưng CHƯA bấm “Tiếp”', mid.n === 1 && mid.sel === '1-Biển 1.', JSON.stringify(mid));
    await shot(page, '7-dang-cho.png');
    const endE = await ended(20000);
    const dE = await page.evaluate(() => window.__demo);
    check('hết giờ chờ mới bấm “Tiếp” → sang câu sau', endE === 'done' && dE.answers.length === 2 && dE.answers[1].choice === 0 && Date.now() - tE >= 3000,
      `${endE} · ${dE.answers.length} câu · ${Date.now() - tE}ms`);

    // ---- C. Dừng
    console.log('\n# Dừng giữa chừng');
    await setScenario({ repeat: 0, gap: 0, timeout: 5, steps: [{ type: 'wait', ms: 5000 }] });
    await P('[data-act="run"]').click();
    await started();
    await sleep(300);
    let t0 = Date.now();
    await P('[data-act="stop"]').click();
    let s = await poll(async () => ((await state()) === 'stopped' ? 'stopped' : null), 3000, 30);
    check('nút ■ Dừng dừng ngay', s === 'stopped' && Date.now() - t0 < 1500, `${s} sau ${Date.now() - t0}ms`);
    await P('[data-act="run"]').click();
    await started();
    await sleep(300);
    t0 = Date.now();
    await page.keyboard.press('Escape');
    s = await poll(async () => ((await state()) === 'stopped' ? 'stopped' : null), 3000, 30);
    check('phím Esc cũng dừng', s === 'stopped', `${s} sau ${Date.now() - t0}ms`);

    // ---- D. Trang tải lại hoàn toàn sau mỗi lần bấm "Tiếp"
    console.log('\n# Trang tải lại sau mỗi câu');
    await page.goto(`${BASE}/demo/quiz.html?mode=reload&seed=3`);
    await toggle();
    await setScenario(MAIN);
    const tD = Date.now();
    await P('[data-act="run"]').click();
    const fin = await poll(() => page.evaluate(() => window.__demo?.finished && document.getElementById('autoclick-host')?.shadowRoot?.querySelector('.panel')?.dataset.state === 'done'), 180000, 400);
    const dD = await page.evaluate(() => window.__demo);
    check('chạy tiếp được qua 12 lần tải lại trang', !!fin && dD.answers.length === 12 && dD.answers.every((a) => a.choice === 2),
      `${dD.answers.length} câu · ${dD.answers.map((a) => a.choice + 1).join(',')} · ${await status()} · ${Math.round((Date.now() - tD) / 1000)}s`);
    await shot(page, '6-reload-xong.png');

    check('trang demo không có lỗi JS', pageErrors.length === 0, pageErrors.join(' | '));
  } finally {
    await ctx.close();
    await fs.rm(userDir, { recursive: true, force: true });
  }
}

server.close();
console.log(`\n${fail ? '✗' : '✓'} ${pass} đạt, ${fail} lỗi  (ảnh chụp: ${SHOTS})`);
process.exit(fail ? 1 : 0);
