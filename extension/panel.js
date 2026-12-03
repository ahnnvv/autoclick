/* AutoClick · panel.js
 * Bảng điều khiển nổi trên trang (Shadow DOM nên không lẫn CSS với trang) + bộ chạy kịch bản
 * + chế độ 🎯 chỉ phần tử. Kịch bản lưu theo từng tên miền trong chrome.storage.local.
 */
(() => {
  'use strict';
  const AC = globalThis.__autoclick;
  if (!AC || !AC.engine) return;
  const alive = () => {
    try { return !!chrome.runtime?.id; } catch { return false; }
  };
  if (AC.panel && AC.panel.alive()) return;
  const E = AC.engine;

  const SITE_KEY = 'site:' + (location.host || location.protocol);
  const UI_KEY = 'ui';
  const RESUME_KEY = '__autoclick_resume';
  const OPTIONAL_WAIT = 800; // bước "không thấy thì bỏ qua" chỉ chờ chừng này
  const FOREVER = 100000;

  const STEP = {
    radio: { type: 'radio', by: 'index', value: '1', all: true, skipAnswered: true, optional: false },
    click: { type: 'click', by: 'text', value: 'Tiếp', waitChange: true, optional: false },
    wait: { type: 'wait', ms: 60000 },
    waitText: { type: 'waitText', value: '', optional: false },
    stopIf: { type: 'stopIf', value: 'Hoàn thành' },
  };
  const DEFAULT = { repeat: 0, gap: 300, timeout: 10, steps: [{ ...STEP.radio }, { ...STEP.click }] };

  class Done extends Error {}
  class NotFound extends Error {}

  function clean(x) {
    if (!x || typeof x !== 'object' || !Array.isArray(x.steps)) return null;
    const num = (v, d, min = 0) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= min ? n : d;
    };
    return {
      repeat: Math.floor(num(x.repeat, 0)),
      gap: num(x.gap, 300),
      timeout: num(x.timeout, 10, 1),
      steps: x.steps.filter((s) => s && STEP[s.type]).map((s) => {
        const d = { ...STEP[s.type], ...s };
        if ('value' in STEP[s.type]) d.value = String(d.value ?? '');
        if (s.type === 'wait') d.ms = num(d.ms, 60000);
        return d;
      }),
    };
  }

  /* ---------------- lưu trữ ---------------- */
  let sc = clean(DEFAULT);
  let prefs = {};
  const loadP = (async () => {
    try {
      const got = await chrome.storage.local.get([SITE_KEY, UI_KEY]);
      sc = clean(got[SITE_KEY]) || clean(DEFAULT);
      prefs = got[UI_KEY] || {};
    } catch { /* dùng mặc định */ }
  })();
  let saveT = 0;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      if (!alive()) return log('⚠ Tiện ích vừa được tải lại — bấm F5 để trang dùng bản mới.', 'warn');
      chrome.storage.local.set({ [SITE_KEY]: sc }).catch(() => {});
    }, 250);
  }
  function savePrefs() {
    if (alive()) chrome.storage.local.set({ [UI_KEY]: prefs }).catch(() => {});
  }

  /* ---------------- giao diện ---------------- */
  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box}
  .panel{--bg:#fff;--fg:#1f2328;--mut:#656d76;--line:#d8dee4;--soft:#f6f8fa;--acc:#1f6feb;--ok:#1a7f37;--warn:#9a6700;--err:#cf222e;
    position:fixed;right:16px;bottom:16px;width:392px;max-height:min(82vh,720px);display:flex;flex-direction:column;
    background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:12px;overflow:hidden;
    box-shadow:0 12px 32px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08);
    font:12.5px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;text-align:left}
  @media (prefers-color-scheme:dark){.panel{--bg:#161b22;--fg:#e6edf3;--mut:#9198a1;--line:#30363d;--soft:#0d1117;--acc:#4493f8;--ok:#3fb950;--warn:#d29922;--err:#f85149}}
  header{display:flex;align-items:center;gap:8px;padding:7px 8px 7px 12px;background:var(--soft);border-bottom:1px solid var(--line);cursor:grab;user-select:none}
  header b{font-size:13px}
  .led{width:8px;height:8px;border-radius:50%;background:var(--mut);flex:none}
  .running .led{background:var(--ok);box-shadow:0 0 0 3px rgba(26,127,55,.22)}
  .picking .led{background:var(--acc);box-shadow:0 0 0 3px rgba(31,111,235,.22)}
  .mini{flex:1;min-width:0;color:var(--mut);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;visibility:hidden}
  .min .mini{visibility:visible}
  .body{display:flex;flex-direction:column;gap:9px;padding:10px 12px 12px;overflow:auto}
  .min .body{display:none}
  .min{width:300px}
  button,input,select,textarea{font:inherit;color:inherit}
  button{background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:3px 9px;cursor:pointer;white-space:nowrap}
  button:hover:not(:disabled){background:var(--soft)}
  button:disabled{opacity:.45;cursor:default}
  button.primary{background:var(--acc);border-color:var(--acc);color:#fff}
  button.primary:hover:not(:disabled){background:var(--acc);filter:brightness(1.08)}
  button.danger:not(:disabled){color:var(--err);border-color:var(--err)}
  button.ghost{border-color:transparent;color:var(--mut)}
  button.ic{border:0;background:transparent;color:var(--mut);padding:0 6px;font-size:16px;line-height:22px}
  input,select,textarea{background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:2px 6px;height:24px;min-width:0}
  input:focus,select:focus,textarea:focus{outline:2px solid rgba(31,111,235,.35);outline-offset:0;border-color:var(--acc)}
  input[type=checkbox]{height:auto;margin:0 4px 0 0;vertical-align:-2px}
  .steps{display:flex;flex-direction:column;gap:6px}
  .empty{color:var(--mut);padding:8px;border:1px dashed var(--line);border-radius:8px;text-align:center}
  .step{border:1px solid var(--line);border-radius:8px;padding:6px 6px 6px 8px}
  .step.now{border-color:var(--acc);box-shadow:0 0 0 2px rgba(31,111,235,.18)}
  .l1{display:flex;align-items:center;gap:6px}
  .n{color:var(--mut);font-variant-numeric:tabular-nums;width:12px;flex:none}
  .k{font-weight:600;white-space:nowrap;flex:none}
  .v{flex:1;width:60px}
  .v.num{flex:0 0 76px}
  .u{color:var(--mut)}
  .tools{display:flex;margin-left:auto;flex:none}
  .tools button{border:0;background:transparent;color:var(--mut);padding:1px 4px}
  .tools button:hover{color:var(--fg)}
  .l2{display:flex;flex-wrap:wrap;gap:2px 12px;margin:5px 0 0 18px;color:var(--mut);font-size:11.5px}
  .ck{cursor:pointer;white-space:nowrap}
  .add{display:flex;flex-wrap:wrap;gap:5px}
  .add .pick{border-color:var(--acc);color:var(--acc)}
  .picking .add .pick{background:var(--acc);color:#fff}
  .settings{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--mut)}
  .settings input{width:58px;color:var(--fg)}
  .hint{color:var(--mut);font-size:11.5px;margin-top:-4px}
  .run{display:flex;align-items:center;gap:6px}
  .sp{flex:1}
  .json textarea{width:100%;height:190px;font:11.5px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical;padding:6px}
  .json .row{display:flex;gap:6px;margin-top:6px}
  .status{padding:6px 8px;border-radius:6px;background:var(--soft);min-height:30px;word-break:break-word}
  .status.ok{color:var(--ok)}.status.warn{color:var(--warn)}.status.err{color:var(--err)}.status.info{color:var(--acc)}
  .log{font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:150px;overflow:auto;color:var(--mut);white-space:pre-wrap;word-break:break-word}
  .log:empty{display:none}
  .log .warn{color:var(--warn)}.log .err{color:var(--err)}.log .ok{color:var(--ok)}.log .dim{opacity:.7}
  .hl{position:fixed;display:none;pointer-events:none;border:2px solid #1f6feb;border-radius:6px;background:rgba(31,111,235,.08);z-index:1}
  .hl.run{border-color:#1a7f37;background:rgba(26,127,55,.12)}
  .hl span{position:absolute;left:-2px;bottom:100%;margin-bottom:3px;background:#1f6feb;color:#fff;padding:3px 6px;border-radius:4px;white-space:nowrap;max-width:340px;overflow:hidden;text-overflow:ellipsis;font:11px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
  .hl.run span{background:#1a7f37}
  .hl span:empty{display:none}`;

  const HTML = `
  <div class="panel" data-state="idle">
    <header>
      <span class="led"></span><b>AutoClick</b><span class="mini"></span>
      <button class="ic" data-act="min" title="Thu gọn / mở rộng">−</button>
      <button class="ic" data-act="close" title="Ẩn bảng (Alt+Shift+A để mở lại)">✕</button>
    </header>
    <div class="body">
      <div class="steps"></div>
      <div class="add">
        <button data-add="radio">+ Ô tròn</button><button data-add="click">+ Bấm</button><button data-add="wait">+ Chờ</button><button data-add="waitText">+ Chờ chữ</button><button data-add="stopIf">+ Dừng khi</button>
        <button data-act="pick" class="pick" title="Rê chuột tới phần tử trên trang rồi click để thêm bước">🎯 Chỉ trên trang</button>
      </div>
      <div class="settings">
        <label>Lặp <input data-s="repeat" type="number" min="0"> vòng</label>
        <label>Nghỉ <input data-s="gap" type="number" min="0" step="100"> ms</label>
        <label>Chờ tối đa <input data-s="timeout" type="number" min="1"> s</label>
      </div>
      <div class="hint">Lặp 0 = chạy tới khi không còn gì để bấm. Esc để dừng.</div>
      <div class="run">
        <button data-act="run" class="primary">▶ Chạy</button>
        <button data-act="once">Chạy 1 vòng</button>
        <button data-act="stop" class="danger" disabled>■ Dừng</button>
        <span class="sp"></span>
        <button data-act="json" class="ghost" title="Xem / sửa / chép kịch bản dạng JSON">{ } JSON</button>
      </div>
      <div class="json" hidden>
        <textarea spellcheck="false"></textarea>
        <div class="row"><button data-act="apply" class="primary">Áp dụng</button><button data-act="reset" class="ghost">Về mặc định</button></div>
      </div>
      <div class="status">Sẵn sàng.</div>
      <div class="log"></div>
    </div>
  </div>
  <div class="hl"><span></span></div>`;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const opt = (v, label, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label}</option>`;
  const chk = (f, label, on) => `<label class="ck"><input type="checkbox" data-f="${f}"${on ? ' checked' : ''}>${label}</label>`;
  const TOOLS = '<span class="tools"><button data-sa="up" title="Đưa lên">↑</button><button data-sa="down" title="Đưa xuống">↓</button><button data-sa="del" title="Xoá bước">✕</button></span>';

  function stepHTML(s, i) {
    let main = '', extra = '';
    switch (s.type) {
      case 'radio':
        main = `<span class="k">◉ Ô tròn</span><select data-f="by">${opt('index', 'thứ', s.by)}${opt('text', 'có chữ', s.by)}${opt('random', 'ngẫu nhiên', s.by)}</select>` +
          (s.by === 'random' ? '<span class="v"></span>' : `<input class="v" data-f="value" value="${esc(s.value)}" placeholder="${s.by === 'index' ? '1, 2, 3… (-1 = cuối)' : 'chữ trong đáp án'}">`);
        extra = chk('all', 'mọi câu trên trang', s.all) + chk('skipAnswered', 'chỉ câu chưa chọn', s.skipAnswered) + chk('optional', 'không thấy thì bỏ qua', s.optional);
        break;
      case 'click':
        main = `<span class="k">▣ Bấm</span><select data-f="by">${opt('text', 'chữ', s.by)}${opt('contains', 'chữ chứa', s.by)}${opt('css', 'CSS', s.by)}</select>` +
          `<input class="v" data-f="value" value="${esc(s.value)}" placeholder="${s.by === 'css' ? '.btn-next' : 'Tiếp'}">`;
        extra = chk('waitChange', 'chờ trang đổi', s.waitChange) + chk('optional', 'không thấy thì bỏ qua', s.optional);
        break;
      case 'wait':
        main = `<span class="k">⏱ Chờ</span><input class="v num" data-f="sec" type="number" min="0" step="1" value="${esc(secs(s.ms))}"><span class="u">giây</span>`;
        break;
      case 'waitText':
        main = `<span class="k">⏳ Chờ thấy chữ</span><input class="v" data-f="value" value="${esc(s.value)}" placeholder="Câu 2">`;
        extra = chk('optional', 'không thấy thì bỏ qua', s.optional);
        break;
      case 'stopIf':
        main = `<span class="k">✋ Dừng nếu thấy</span><input class="v" data-f="value" value="${esc(s.value)}" placeholder="Hoàn thành">`;
        break;
    }
    return `<div class="step" data-i="${i}"><div class="l1"><span class="n">${i + 1}</span>${main}${TOOLS}</div>${extra ? `<div class="l2">${extra}</div>` : ''}</div>`;
  }

  const secs = (ms) => +((Number(ms) || 0) / 1000).toFixed(1); // 60000 → 60, 1500 → 1.5

  function summary(s) {
    switch (s.type) {
      case 'radio': return 'chọn ô tròn ' + (s.by === 'index' ? 'thứ ' + s.value : s.by === 'text' ? `có chữ “${s.value}”` : 'ngẫu nhiên');
      case 'click': return s.by === 'css' ? `bấm ${s.value}` : `bấm “${s.value}”`;
      case 'wait': return `chờ ${secs(s.ms)} giây`;
      case 'waitText': return `chờ thấy “${s.value}”`;
      case 'stopIf': return `dừng nếu thấy “${s.value}”`;
      default: return s.type;
    }
  }

  let ui = null;
  const logs = [];

  function mount() {
    if (ui) return;
    document.getElementById(E.HOST_ID)?.remove(); // bảng cũ còn sót lại sau khi tải lại tiện ích
    const host = document.createElement('div');
    host.id = E.HOST_ID;
    host.setAttribute('style', 'all:initial !important;position:fixed !important;top:0 !important;left:0 !important;width:0 !important;height:0 !important;z-index:2147483647 !important;display:block !important;');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style>${HTML}`;
    (document.documentElement || document.body).appendChild(host);
    const $ = (s) => root.querySelector(s);
    ui = { host, root, panel: $('.panel'), steps: $('.steps'), status: $('.status'), mini: $('.mini'), log: $('.log'), hl: $('.hl') };

    ui.panel.addEventListener('click', onPanelClick);
    ui.steps.addEventListener('input', onStepInput);
    ui.steps.addEventListener('change', onStepInput);
    root.querySelectorAll('[data-s]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const k = inp.dataset.s;
        sc[k] = Math.max(k === 'timeout' ? 1 : 0, Number(inp.value) || 0);
        if (k === 'repeat') sc[k] = Math.floor(sc[k]);
        inp.value = sc[k];
        save();
      }),
    );
    // Phím gõ trong bảng không được lọt xuống trang (tránh kích hoạt phím tắt của trang, ví dụ phím 1/2/3 chọn đáp án)
    for (const t of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'input', 'change', 'focusin', 'focusout']) {
      ui.panel.addEventListener(t, (e) => e.stopPropagation());
    }
    enableDrag(root.querySelector('header'));
    window.addEventListener('resize', () => prefs.pos && place(prefs.pos.x, prefs.pos.y));
    render();
    if (prefs.pos) place(prefs.pos.x, prefs.pos.y);
    setMin(!!prefs.min, false);
    logs.forEach(appendLog);
  }

  function show(on) {
    if (!ui.host.isConnected) (document.documentElement || document.body).appendChild(ui.host);
    ui.host.style.setProperty('display', on ? 'block' : 'none', 'important');
  }
  async function toggle() {
    await loadP;
    if (!ui) { mount(); return true; }
    const hidden = ui.host.style.getPropertyValue('display') === 'none' || !ui.host.isConnected;
    show(hidden);
    return hidden;
  }

  function render() {
    if (!ui) return;
    ui.steps.innerHTML = sc.steps.length
      ? sc.steps.map(stepHTML).join('')
      : '<div class="empty">Chưa có bước nào. Thêm bằng các nút bên dưới, hoặc bấm 🎯 rồi click lên trang.</div>';
    for (const k of ['repeat', 'gap', 'timeout']) ui.root.querySelector(`[data-s="${k}"]`).value = sc[k];
  }

  function onPanelClick(e) {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.add) return addStep(b.dataset.add);
    if (b.dataset.sa) return stepAction(+b.closest('.step').dataset.i, b.dataset.sa);
    switch (b.dataset.act) {
      case 'run': return void start();
      case 'once': return void start({ once: true });
      case 'stop': return stop();
      case 'pick': return picking ? picking.cancel() : startPick();
      case 'min': return setMin(!ui.panel.classList.contains('min'));
      case 'close': return show(false);
      case 'json': return toggleJson();
      case 'apply': return applyJson();
      case 'reset':
        sc = clean(DEFAULT);
        save();
        render();
        return toggleJson(true);
    }
  }

  function onStepInput(e) {
    const t = e.target, row = t.closest('.step');
    if (!row || !t.dataset.f) return;
    const s = sc.steps[+row.dataset.i];
    if (!s) return;
    const f = t.dataset.f;
    if (t.type === 'checkbox') s[f] = t.checked;
    else if (f === 'ms') s[f] = Math.max(0, Number(t.value) || 0);
    else if (f === 'sec') s.ms = Math.max(0, Math.round((Number(t.value) || 0) * 1000)); // ô nhập theo giây, lưu theo ms
    else s[f] = t.value;
    if (f === 'by' && e.type === 'change') {
      const isNum = /^-?\d+$/.test(s.value);
      if (s.type === 'radio' && s.by === 'text') s.value = s.pickedText || (isNum ? '' : s.value);
      if (s.type === 'radio' && s.by === 'index') s.value = s.pickedIndex || (isNum ? s.value : '1');
      if (s.type === 'click' && s.by === 'css' && s.pickedCss) s.value = s.pickedCss;
      if (s.type === 'click' && s.by !== 'css' && s.pickedText) s.value = s.pickedText;
      render();
    }
    save();
  }

  function addStep(type) {
    sc.steps.push(structuredClone(STEP[type]));
    save();
    render();
    const last = ui.steps.lastElementChild;
    last?.scrollIntoView({ block: 'nearest' });
    const inp = last?.querySelector('input.v');
    inp?.focus();
    inp?.select?.();
  }
  function stepAction(i, act) {
    const st = sc.steps;
    if (act === 'del') st.splice(i, 1);
    if (act === 'up' && i > 0) [st[i - 1], st[i]] = [st[i], st[i - 1]];
    if (act === 'down' && i < st.length - 1) [st[i + 1], st[i]] = [st[i], st[i + 1]];
    save();
    render();
  }

  function toggleJson(force) {
    const box = ui.root.querySelector('.json');
    const on = force ?? box.hidden;
    box.hidden = !on;
    if (on) box.querySelector('textarea').value = JSON.stringify(sc, null, 2);
  }
  function applyJson() {
    try {
      const x = clean(JSON.parse(ui.root.querySelector('.json textarea').value));
      if (!x) throw new Error('cần dạng { "steps": [ … ] }');
      sc = x;
      save();
      render();
      toggleJson(false);
      setStatus('Đã áp dụng kịch bản JSON.', 'ok');
    } catch (err) {
      setStatus('JSON lỗi: ' + err.message, 'err');
    }
  }

  function setMin(on, persist = true) {
    ui.panel.classList.toggle('min', on);
    ui.root.querySelector('[data-act="min"]').textContent = on ? '+' : '−';
    if (persist) { prefs.min = on; savePrefs(); }
  }
  function place(x, y) {
    const p = ui.panel;
    x = Math.min(Math.max(0, x), Math.max(0, innerWidth - Math.min(p.offsetWidth, 140)));
    y = Math.min(Math.max(0, y), Math.max(0, innerHeight - 40));
    Object.assign(p.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    prefs.pos = { x, y };
  }
  function enableDrag(handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = ui.panel.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => place(ev.clientX - dx, ev.clientY - dy);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        savePrefs();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }

  function setStatus(msg, cls = '', stepIndex = -1) {
    if (!ui) return;
    ui.status.textContent = msg;
    ui.status.className = 'status ' + cls;
    ui.mini.textContent = msg;
    ui.steps.querySelectorAll('.step.now').forEach((x) => x.classList.remove('now'));
    if (stepIndex >= 0) ui.steps.querySelector(`.step[data-i="${stepIndex}"]`)?.classList.add('now');
  }
  function appendLog(l) {
    const d = document.createElement('div');
    d.className = l.cls;
    d.textContent = `${l.t} ${l.msg}`;
    ui.log.append(d);
    while (ui.log.childElementCount > 300) ui.log.firstChild.remove();
    ui.log.scrollTop = ui.log.scrollHeight;
  }
  function log(msg, cls = '') {
    const l = { t: new Date().toTimeString().slice(0, 8), msg, cls };
    logs.push(l);
    if (logs.length > 300) logs.shift();
    if (ui) appendLog(l);
  }

  let hlTok = 0;
  function showHL(el, label, kind) {
    const r = E.rectInTop(el);
    const hl = ui.hl;
    hl.className = 'hl ' + kind;
    Object.assign(hl.style, { display: 'block', left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
    hl.firstChild.textContent = label || '';
  }
  function hideHL() {
    if (ui) ui.hl.style.display = 'none';
  }
  // Cuộn tới + khung xanh nháy lên để nhìn thấy sắp bấm vào đâu
  async function mark(el, label, signal) {
    E.reveal(el);
    await E.sleep(40, signal);
    showHL(el, label, 'run');
    const tok = ++hlTok;
    await E.sleep(160, signal);
    setTimeout(() => { if (tok === hlTok) hideHL(); }, 450);
  }

  /* ---------------- bộ chạy ---------------- */
  let run = null;
  let picking = null;

  function setRunning(on, state) {
    ui.panel.classList.toggle('running', on);
    ui.panel.dataset.state = state || (on ? 'running' : 'idle');
    for (const a of ['run', 'once', 'pick']) ui.root.querySelector(`[data-act="${a}"]`).disabled = on;
    ui.root.querySelector('[data-act="stop"]').disabled = !on;
  }

  // Ghi tiến độ vào sessionStorage để nếu nút "Tiếp" làm tải lại cả trang thì chạy tiếp được
  function keep(s, phase) {
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify({ sc: s, loop: run.loop, step: run.step, phase, once: run.once, actions: run.actions, logs: logs.slice(-40), ts: Date.now() }));
    } catch { /* trang chặn sessionStorage */ }
  }
  function clearKeep() {
    try { sessionStorage.removeItem(RESUME_KEY); } catch { /* bỏ qua */ }
  }

  async function start({ once = false, resume = null } = {}) {
    if (run || picking) return;
    await loadP;
    if (!ui) mount();
    const s = clean(resume ? resume.sc : sc);
    if (!s || !s.steps.length) return setStatus('Chưa có bước nào để chạy.', 'warn');
    const ctl = new AbortController();
    run = { ctl, once, loop: 1, step: 0, actions: resume?.actions || 0 };
    setRunning(true);
    const max = once ? 1 : s.repeat > 0 ? s.repeat : FOREVER;
    const timeout = s.timeout * 1000;
    let loop = resume ? resume.loop : 1;
    let i = resume ? resume.step + (resume.phase === 'clicked' ? 1 : 0) : 0;
    if (!resume) log(`▶ Chạy ${s.steps.length} bước × ${max === FOREVER ? 'tới khi hết' : max + ' vòng'}`);
    try {
      for (; loop <= max; loop++, i = 0) {
        for (; i < s.steps.length; i++) {
          if (ctl.signal.aborted) throw new E.Aborted();
          run.loop = loop;
          run.step = i;
          const step = s.steps[i];
          keep(s, 'start');
          const label = `Vòng ${loop}${max === FOREVER ? '' : '/' + max} · bước ${i + 1}/${s.steps.length}: ${summary(step)}`;
          setStatus(label, '', i);
          await execStep(step, { s, timeout, signal: ctl.signal, label, i });
          if (s.gap > 0) await E.sleep(s.gap, ctl.signal);
        }
      }
      finish(`✅ Xong ${max} vòng · ${run.actions} thao tác`, 'ok', 'done');
    } catch (err) {
      if (err instanceof Done) finish(`✅ ${err.message} · ${run.actions} thao tác`, 'ok', 'done');
      else if (err?.name === 'Aborted') finish(`⏹ Đã dừng ở vòng ${run.loop} · ${run.actions} thao tác`, 'warn', 'stopped');
      else if (err instanceof NotFound) finish(`⏹ Dừng ở vòng ${run.loop}, bước ${run.step + 1}: ${err.message}${run.loop > 1 ? ' (có thể đã hết việc)' : ''}`, 'warn', 'stopped');
      else finish(`⚠ Lỗi ở vòng ${run.loop}, bước ${run.step + 1}: ${err?.message || err}`, 'err', 'error');
    }
  }
  function finish(msg, cls, state) {
    clearKeep();
    log(msg, cls);
    run = null;
    hideHL();
    setRunning(false, state);
    setStatus(msg, cls);
  }
  function stop() {
    if (run) run.ctl.abort();
  }

  async function execStep(step, c) {
    const { signal } = c;
    const wait = step.optional ? Math.min(OPTIONAL_WAIT, c.timeout) : c.timeout;
    const miss = (msg) => {
      if (step.optional) return log(`↷ ${msg} → bỏ qua`, 'dim');
      throw new NotFound(msg);
    };
    switch (step.type) {
      case 'radio': {
        const want = (g) => !step.skipAnswered || !g.some((o) => E.optChecked(o));
        const groups = await E.waitFor(() => {
          const gs = E.radioGroups().filter(want);
          return gs.length ? gs : null;
        }, { timeout: wait, signal });
        if (!groups) return miss(step.skipAnswered ? 'không thấy câu nào chưa chọn' : 'không thấy ô tròn nào');
        let done = 0;
        for (const g of step.all ? groups : groups.slice(0, 1)) {
          const o = E.pickOption(g, step.by, step.value);
          if (!o) continue;
          await mark(o.row, '◉ ' + E.short(o.text, 40), signal);
          const r = await E.selectRadio(o, { signal });
          run.actions++;
          done++;
          if (r === 'unsure') log(`◉ Đã bấm “${E.short(o.text)}” nhưng chưa thấy được chọn`, 'warn');
          else log(`◉ ${r === 'already' ? 'Đã chọn sẵn' : 'Chọn'} “${E.short(o.text)}”`);
        }
        if (!done) return miss(step.by === 'text' ? `không có đáp án chứa “${step.value}”` : `không có đáp án thứ ${step.value}`);
        return;
      }
      case 'click': {
        if (!String(step.value).trim()) throw new Error('bước “Bấm” chưa có chữ/CSS');
        if (step.by === 'css') {
          try { E.checkCss(step.value); } catch { throw new Error(`CSS không hợp lệ: ${step.value}`); }
        }
        const name = step.by === 'css' ? step.value : `“${step.value}”`;
        let seen = null;
        const t = await E.waitFor(() => {
          seen = E.findClickTarget(step);
          return seen && !seen.disabled ? seen : null;
        }, { timeout: wait, signal });
        if (!t) return miss(seen ? `${name} vẫn bị khoá (disabled)` : `không thấy ${name}`);
        const label = E.short(E.textOf(t.el) || step.value, 40);
        const before = step.waitChange ? E.pageSignature() : null;
        await mark(t.el, '▣ ' + label, signal);
        run.actions++;
        keep(c.s, 'clicked'); // lưu trước khi bấm: nếu cú bấm làm tải lại trang thì chạy tiếp từ bước sau
        const r = await E.clickElement(t.el);
        log(`▣ Bấm “${label}”${r.covered ? ' (đang bị lớp khác che)' : ''}`);
        if (step.waitChange) {
          const changed = await E.waitFor(() => E.pageSignature() !== before, { timeout: c.timeout, signal });
          if (!changed) throw new Error(`đã bấm ${name} nhưng trang không đổi sau ${c.timeout / 1000}s`);
          await E.settle({ signal });
        }
        return;
      }
      case 'wait': {
        // chờ từng giây một, đếm ngược trên bảng để biết nó vẫn đang chạy (Esc / ■ Dừng vẫn dừng ngay)
        const end = Date.now() + Math.max(0, Number(step.ms) || 0);
        for (let left = end - Date.now(); left > 0; left = end - Date.now()) {
          if (left >= 1000) setStatus(`${c.label} — còn ${Math.ceil(left / 1000)} giây`, '', c.i);
          await E.sleep(Math.min(left, 1000), signal);
        }
        return;
      }
      case 'waitText': {
        const ok = await E.waitFor(() => E.textVisible(step.value), { timeout: wait, signal });
        if (!ok) return miss(`không thấy chữ “${step.value}”`);
        return;
      }
      case 'stopIf':
        if (step.value && E.textVisible(step.value)) throw new Done(`Thấy chữ “${step.value}” → dừng`);
        return;
    }
  }

  /* ---------------- 🎯 chỉ phần tử trên trang ---------------- */
  function startPick() {
    if (run || picking) return;
    const wins = E.collectDocs().map((d) => d.defaultView).filter(Boolean);
    const ours = (e) => e.composedPath().includes(ui.host);
    const targetOf = (e) => {
      const t = e.composedPath()[0];
      return t && t.nodeType === 1 ? t : e.target && e.target.nodeType === 1 ? e.target : null;
    };
    let hover = null, chosen = false, unhookT = 0;
    const onMove = (e) => {
      if (chosen) return;
      if (ours(e)) { hideHL(); hover = null; return; }
      const t = targetOf(e);
      if (!t || t === hover) return;
      hover = t;
      const p = E.previewPick(t);
      showHL(p.el, p.kind === 'radio' ? '◉ ô tròn' : '▣ ' + (E.short(E.textOf(p.el), 30) || p.el.localName), 'pick');
    };
    // chặn mọi cú bấm xuống trang trong lúc chọn
    const swallow = (e) => {
      if (ours(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (chosen && e.type === 'click') { clearTimeout(unhookT); unhookT = setTimeout(unhook, 0); }
    };
    const onDown = (e) => {
      if (ours(e)) return;
      swallow(e);
      if (!chosen) finishPick(targetOf(e) || hover);
    };
    const onKey = (e) => {
      if (chosen) return;
      if (e.key === 'Escape') { swallow(e); finishPick(null); }
      else if (e.key === 'Enter' && hover) { swallow(e); finishPick(hover); }
    };
    const SWALLOW = ['pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'];
    const hook = (fn) => wins.forEach((w) => {
      try {
        w[fn]('mousemove', onMove, true);
        w[fn]('pointerdown', onDown, true);
        w[fn]('mousedown', onDown, true);
        w[fn]('keydown', onKey, true);
        SWALLOW.forEach((t) => w[fn](t, swallow, true));
      } catch { /* iframe đã bị gỡ */ }
    });
    const unhook = () => hook('removeEventListener');
    function finishPick(el) {
      chosen = true;
      picking = null;
      clearTimeout(unhookT);
      unhookT = setTimeout(unhook, 3000); // vẫn nuốt mouseup/click của chính cú bấm này rồi mới gỡ
      hideHL();
      ui.panel.classList.remove('picking');
      if (el) onPicked(el);
      else setStatus('Đã huỷ chọn.');
    }
    picking = { cancel: () => finishPick(null) };
    hook('addEventListener');
    ui.panel.classList.add('picking');
    setStatus('🎯 Rê chuột tới ô tròn hoặc nút cần bấm rồi click (Esc để huỷ).', 'info');
  }

  function onPicked(el) {
    const d = E.describePick(el);
    if (d.kind === 'radio') {
      sc.steps.push({ ...STEP.radio, by: 'index', value: String(d.index), pickedIndex: String(d.index), pickedText: d.text });
      const msg = `🎯 Thêm: chọn ô tròn thứ ${d.index}/${d.count} (“${E.short(d.text, 40)}”). Muốn chọn theo chữ thì đổi “thứ” → “có chữ”.`;
      log(msg);
      setStatus(msg, 'ok');
    } else {
      sc.steps.push({ ...STEP.click, by: d.by, value: d.value, pickedCss: d.css, ...(d.by === 'text' ? { pickedText: d.value } : {}) });
      const msg = `🎯 Thêm: bấm ${d.by === 'text' ? `“${d.value}”` : `phần tử CSS ${d.value}`}`;
      log(msg);
      setStatus(msg, 'ok');
    }
    save();
    render();
  }

  /* ---------------- khởi động ---------------- */
  async function tryResume() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(RESUME_KEY) || 'null'); } catch { /* bỏ qua */ }
    if (!r) return;
    // chỉ chạy tiếp khi trang tải lại ngay sau cú bấm của chính AutoClick (không phải do bạn tự F5)
    if (!r.sc || r.phase !== 'clicked' || Date.now() - r.ts > 10000) return clearKeep();
    await loadP;
    (r.logs || []).forEach((l) => logs.push(l));
    mount();
    log(`↻ Trang vừa tải lại → chạy tiếp vòng ${r.loop}, bước ${r.step + (r.phase === 'clicked' ? 2 : 1)}`);
    await E.settle({ max: 8000 }).catch(() => {});
    start({ resume: r, once: r.once });
  }

  AC.panel = { alive, toggle };
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === 'autoclick:toggle') {
      toggle().then((shown) => reply({ ok: true, shown }));
      return true;
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && run && !picking) stop();
  }, true);
  tryResume();
})();
