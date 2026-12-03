/* AutoClick · engine.js
 * Tìm và thao tác phần tử theo NGỮ NGHĨA (chữ hiển thị + loại phần tử) chứ không theo toạ độ màn hình,
 * nên nút đổi chỗ, phải cuộn mới thấy, hiện ra chậm hay bị vẽ lại vẫn tìm đúng.
 * File này chỉ dùng DOM API (không gọi chrome.* bắt buộc), nạp thẳng vào trang thường cũng chạy (xem test/cases.html).
 */
(() => {
  'use strict';
  const AC = (globalThis.__autoclick = globalThis.__autoclick || {});
  if (AC.engine) return;

  const HOST_ID = 'autoclick-host';
  const RADIO_SEL = 'input[type="radio"], [role="radio"], [role="menuitemradio"]';
  const RADIO_ROLE_SEL = '[role="radio"], [role="menuitemradio"]';
  // Phần tử "bấm được" rõ ràng. Từ chữ tìm thấy sẽ leo lên tối đa vài cấp để gặp một trong số này.
  const CLICKABLE_SEL = [
    'button', 'a[href]', 'summary', 'label', 'input[type="button"]', 'input[type="submit"]',
    'input[type="reset"]', 'input[type="image"]', '[role="button"]', '[role="link"]', '[role="menuitem"]',
    '[role="menuitemradio"]', '[role="menuitemcheckbox"]', '[role="option"]', '[role="tab"]',
    '[role="radio"]', '[role="checkbox"]', '[role="switch"]', '[onclick]',
  ].join(', ');
  const INPUT_BTN_SEL = 'input[type="button"], input[type="submit"], input[type="reset"], input[type="image"]';
  const FOCUSABLE_SEL = 'button, a[href], input, select, textarea, summary, [tabindex]';
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'title', 'meta', 'link']);
  const LOADING_SEL = '.ant-spin-spinning, .ant-skeleton-active, [aria-busy="true"], .MuiCircularProgress-root, .spinner-border, .spinner-grow';
  const STATE_CLS = /(^|[\s_-])(checked|selected|active|chosen)($|[\s_-])/i;
  const DISABLED_CLS = /(^|[\s_-])disabled($|[\s_-])/i;
  const VOLATILE_CLS = /(^|[\s_-])(checked|selected|active|chosen|disabled|hover|hovered|focus|focused|loading|open|opened|show|shown|visible|hidden|current|cur)($|[\s_-])/i;
  const TRANSPARENT = /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/;

  /* ---------------- chữ ---------------- */
  const ZW = /[​-‍⁠﻿­]/g;
  // NFC + bỏ ký tự vô hình + gộp khoảng trắng + chữ thường ("Tiếp" dựng sẵn hay tổ hợp đều như nhau)
  const norm = (s) => String(s ?? '').normalize('NFC').replace(ZW, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // bỏ dấu tiếng Việt: "Cả hai biển" → "ca hai bien"
  const fold = (s) => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  // "3-cả hai biển." → "cả hai biển", "tiếp ›" → "tiếp"
  const core = (s) => s.replace(/^[«‹<←\s]+/, '').replace(/^(?:\d{1,2}|[a-z])\s*[-.):/]\s*/, '').replace(/[\s.:;,!?…›»>→]+$/, '');
  const short = (s, n = 48) => {
    s = String(s ?? '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };

  function cmpText(h, n) {
    if (h === n) return 0;
    const hc = core(h);
    if (hc && hc === core(n)) return 1;
    if (h.startsWith(n)) return 2;
    if (h.includes(n)) return 3;
    return -1;
  }
  // Điểm khớp, càng nhỏ càng tốt: 0 trùng hẳn, 1 trùng sau khi bỏ số thứ tự / dấu câu / mũi tên,
  // 2 bắt đầu bằng, 3 có chứa; cộng 10 nếu chỉ khớp khi bỏ dấu. -1 = không khớp.
  function matchScore(hay, needle) {
    const h = norm(hay), n = norm(needle);
    if (!h || !n) return -1;
    const s = cmpText(h, n);
    if (s >= 0) return s;
    const s2 = cmpText(fold(h), fold(n));
    return s2 >= 0 ? 10 + s2 : -1;
  }

  /* ---------------- DOM ---------------- */
  const sleepRaw = (ms) => new Promise((r) => setTimeout(r, ms));
  const parentEl = (n) => n.parentElement || (n.parentNode && n.parentNode.nodeType === 11 ? n.parentNode.host : null);
  const viewOf = (el) => el.ownerDocument.defaultView;
  const clsOf = (el) => (el && (typeof el.className === 'string' ? el.className : el.getAttribute && el.getAttribute('class'))) || '';
  function containsDeep(a, b) {
    for (let n = b; n; n = parentEl(n)) if (n === a) return true;
    return false;
  }
  function isOurs(n) {
    for (; n; n = n.parentNode || n.host) if (n.id === HOST_ID) return true;
    return false;
  }

  function textOf(el) {
    if (!el || el.nodeType !== 1) return '';
    let t;
    if (el.localName === 'input') t = ['button', 'submit', 'reset'].includes(el.type) ? el.value : '';
    else t = el.innerText ?? el.textContent ?? '';
    t = String(t).replace(/\s+/g, ' ').trim();
    if (!t) t = (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '').trim();
    return t;
  }
  // chỉ chữ nằm trực tiếp trong phần tử (bỏ chữ của icon con như "arrow_forward")
  function ownText(el) {
    let t = '';
    for (const c of el.childNodes) if (c.nodeType === 3) t += c.data;
    return t.replace(/\s+/g, ' ').trim();
  }

  // Shadow DOM đóng chỉ mở được bằng API của tiện ích
  function shadowOf(el) {
    if (el.shadowRoot) return el.shadowRoot;
    if (el.localName.includes('-')) {
      try { return globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el) || null; } catch { return null; }
    }
    return null;
  }
  // document + shadow root + iframe cùng origin
  function collectRoots() {
    const roots = [];
    const visit = (root) => {
      roots.push(root);
      for (const el of root.querySelectorAll('*')) {
        if (el.id === HOST_ID) continue;
        const sr = shadowOf(el);
        if (sr) visit(sr);
        if (el.localName === 'iframe' || el.localName === 'frame') {
          let d = null;
          try { d = el.contentDocument; } catch { /* khác origin */ }
          if (d && d.documentElement) visit(d);
        }
      }
    };
    visit(document);
    return roots;
  }
  const collectDocs = () => collectRoots().filter((r) => r.nodeType === 9);

  function isVisible(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    if (!el.getClientRects().length) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 && r.height < 2) return false;
    if (typeof el.checkVisibility === 'function') {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) return false;
    } else {
      const cs = viewOf(el).getComputedStyle(el);
      if (cs.visibility !== 'visible' || +cs.opacity === 0) return false;
    }
    const v = viewOf(el);
    if (r.right + v.scrollX < 0 || r.bottom + v.scrollY < 0) return false; // kiểu .sr-only left:-9999px
    return true;
  }

  function isDisabled(el) {
    for (let n = el, i = 0; n && i < 3; n = parentEl(n), i++) {
      if (n.disabled === true || n.getAttribute?.('aria-disabled') === 'true' || DISABLED_CLS.test(clsOf(n))) return true;
      if (n.matches?.('button, a, input, [role="button"]')) break;
    }
    if (el.closest?.('fieldset[disabled]')) return true;
    return viewOf(el).getComputedStyle(el).pointerEvents === 'none';
  }

  // Từ một phần tử chứa chữ, tìm phần tử thực sự nhận click (button, a, label, role=button, cursor:pointer…)
  function actionableOf(el) {
    for (let n = el, i = 0; n && i < 7; n = parentEl(n), i++) {
      if (n.localName === 'body' || n.localName === 'html') break;
      if (n.matches(CLICKABLE_SEL)) return { el: n, strong: true };
      if (i <= 1 && n.matches('[tabindex]:not([tabindex="-1"])')) return { el: n, strong: true };
    }
    const v = viewOf(el);
    if (v.getComputedStyle(el).cursor === 'pointer') {
      // cursor được kế thừa → lấy tổ tiên ngoài cùng vẫn còn cursor:pointer
      let top = el;
      for (let n = parentEl(el), i = 0; n && i < 4; n = parentEl(n), i++) {
        if (n.localName === 'body' || v.getComputedStyle(n).cursor !== 'pointer') break;
        top = n;
      }
      return { el: top, strong: true };
    }
    return { el, strong: false };
  }

  /* ---------------- tìm theo chữ ---------------- */
  // Các phần tử SÂU NHẤT có chứa chữ cần tìm (không con nào chứa trọn chữ đó)
  function textHits(needle, roots, folded) {
    const conv = folded ? fold : norm;
    const want = conv(needle);
    const has = (t) => !!t && conv(t).includes(want);
    const hits = new Set();
    for (const root of roots) {
      const start = root.nodeType === 9 ? root.body : root;
      if (!start) continue;
      for (const el of start.querySelectorAll(INPUT_BTN_SEL)) if (has(textOf(el))) hits.add(el);
      for (const el of start.querySelectorAll('[aria-label], [title]')) {
        if (!has(el.textContent) && has(el.getAttribute('aria-label') || el.getAttribute('title'))) hits.add(el);
      }
      if (!has(start.textContent)) continue;
      const stack = [start];
      while (stack.length) {
        const el = stack.pop();
        let deeper = false;
        for (const c of el.children) {
          if (SKIP.has(c.localName) || c.id === HOST_ID) continue;
          if (has(c.textContent)) { deeper = true; stack.push(c); }
        }
        if (!deeper && el.nodeType === 1) hits.add(el);
      }
    }
    return hits;
  }

  const candCmp = (a, b) =>
    a.score - b.score ||
    (b.strong ? 1 : 0) - (a.strong ? 1 : 0) ||
    (a.disabled ? 1 : 0) - (b.disabled ? 1 : 0) ||
    a.len - b.len;

  // mode 'text' (mặc định): chữ phải trùng (bỏ qua hoa/thường, số thứ tự, dấu câu, mũi tên)
  // mode 'contains': chấp nhận nút có chứa chữ
  function textCandidates(needle, roots, folded, mode) {
    const out = new Map();
    for (const hit of textHits(needle, roots, folded)) {
      if (isOurs(hit)) continue;
      const text = textOf(hit);
      let s = -1;
      // so với: chữ hiển thị, chữ trực tiếp (bỏ icon con), aria-label / title (nút chỉ có icon)
      for (const t of [text, ownText(hit), hit.getAttribute('aria-label'), hit.getAttribute('title')]) {
        const s2 = t ? matchScore(t, needle) : -1;
        if (s2 >= 0 && (s < 0 || s2 < s)) s = s2;
      }
      if (s < 0) continue;
      if (mode !== 'contains' && s % 10 > 1) continue;
      const act = actionableOf(hit);
      if (!act.strong && s % 10 > 1) continue; // chữ thường (không phải nút) thì luôn phải trùng
      const c = { el: act.el, hit, strong: act.strong, score: s, text: textOf(act.el) || text, len: text.length };
      const prev = out.get(act.el);
      if (!prev || candCmp(c, prev) < 0) out.set(act.el, c);
    }
    return [...out.values()];
  }

  function checkCss(sel) {
    document.createDocumentFragment().querySelector(sel); // ném lỗi nếu CSS sai cú pháp
  }

  // step: { by: 'text' | 'contains' | 'css', value, nth? } → { el, hit, disabled, text } | null
  function findClickTarget(step, roots = collectRoots()) {
    if (step.by === 'css') {
      const cands = [];
      for (const root of roots) {
        for (const el of root.querySelectorAll(step.value)) {
          if (!isOurs(el) && isVisible(el)) cands.push({ el, hit: el, strong: true, score: 0, text: textOf(el), len: 0 });
        }
      }
      const c = cands[Math.max(1, parseInt(step.nth, 10) || 1) - 1] || null;
      if (c) c.disabled = isDisabled(c.el);
      return c;
    }
    let cands = [];
    for (const folded of [false, true]) {
      cands = textCandidates(step.value, roots, folded, step.by).filter((c) => isVisible(c.el) || isVisible(c.hit));
      if (cands.length) break;
    }
    for (const c of cands) c.disabled = isDisabled(c.el);
    cands.sort(candCmp);
    return cands[0] || null;
  }

  function textVisible(needle, roots = collectRoots()) {
    const n = norm(needle), nf = fold(needle);
    if (!n) return false;
    for (const r of roots) {
      const t = norm(r.nodeType === 9 ? r.body?.innerText || '' : [...r.children].map((c) => c.innerText || '').join(' '));
      if (t.includes(n) || fold(t).includes(nf)) return true;
    }
    return false;
  }

  /* ---------------- ô tròn (radio) ---------------- */
  function radioUnits(root) {
    const out = [];
    for (const el of root.querySelectorAll(RADIO_SEL)) {
      if (el.localName === 'input') {
        const p = parentEl(el);
        if (p && p.closest(RADIO_ROLE_SEL)) continue; // input nằm trong role=radio → tính 1 lần
      }
      out.push(el);
    }
    return out;
  }

  // "Hàng" của một lựa chọn: label, hoặc tổ tiên gần nhất chỉ chứa đúng 1 ô tròn và có chữ
  function climbRow(el, isGroup) {
    let best = null, cur = el;
    for (let i = 0; i < 6; i++) {
      const p = parentEl(cur);
      if (!p || p.localName === 'body' || p.localName === 'html' || isGroup(p)) break;
      cur = p;
      if (!best && textOf(cur)) best = cur;
    }
    return best || cur;
  }
  function radioRow(el) {
    if (el.labels && el.labels.length && textOf(el.labels[0])) return el.labels[0];
    if (el.localName !== 'input' && textOf(el)) return el;
    return climbRow(el, (p) => radioUnits(p).length > 1);
  }

  const ids = new WeakMap();
  let idSeq = 0;
  const idOf = (o) => {
    if (!ids.has(o)) ids.set(o, ++idSeq);
    return ids.get(o);
  };
  // Nhóm = role=radiogroup, hoặc tổ tiên thấp nhất chứa ≥2 ô tròn; tách thêm theo name của input
  function groupKey(el, row) {
    let c = el.closest('[role="radiogroup"]');
    if (!c) {
      for (let p = parentEl(row), i = 0; p && i < 8; p = parentEl(p), i++) {
        if (radioUnits(p).length > 1) { c = p; break; }
      }
    }
    const name = el.localName === 'input' ? el.name : '';
    return (c ? idOf(c) : 0) + '|' + name;
  }

  // Ô tròn chỉ vẽ bằng CSS (div có border-radius 50%), dùng khi trang không có radio "chuẩn"
  function looksRound(el, r) {
    if (r.width < 8 || r.width > 36 || Math.abs(r.width - r.height) > 2) return false;
    if (el.localName === 'img' || el.localName === 'input') return false;
    if (norm(el.textContent)) return false; // bong bóng số câu (1, 2, 3…) có chữ → không phải ô chọn
    if (el.localName === 'svg') return !!el.querySelector('circle');
    const cs = viewOf(el).getComputedStyle(el);
    const rad = cs.borderTopLeftRadius;
    const px = rad.endsWith('%') ? (parseFloat(rad) / 100) * r.width : parseFloat(rad);
    if (!(px >= r.width * 0.4)) return false;
    const border = parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== 'none' && !TRANSPARENT.test(cs.borderTopColor);
    return border || !TRANSPARENT.test(cs.backgroundColor) || cs.boxShadow !== 'none';
  }
  function roundGroups(roots) {
    const circles = [];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (SKIP.has(el.localName) || el.id === HOST_ID) continue;
        if (looksRound(el, el.getBoundingClientRect()) && isVisible(el)) circles.push(el);
      }
    }
    const outer = circles.filter((c) => !circles.some((o) => o !== c && containsDeep(o, c)));
    const count = (p) => outer.reduce((k, c) => k + (containsDeep(p, c) ? 1 : 0), 0);
    const map = new Map();
    for (const c of outer) {
      const row = climbRow(c, (p) => count(p) > 1);
      if (!textOf(row)) continue;
      let g = null;
      for (let p = parentEl(row), i = 0; p && i < 8; p = parentEl(p), i++) {
        if (count(p) > 1) { g = p; break; }
      }
      if (!g) continue;
      if (!map.has(g)) map.set(g, []);
      map.get(g).push({ el: c, row, text: textOf(row), round: true });
    }
    return [...map.values()].filter((g) => g.length > 1);
  }

  // → mảng các nhóm (mỗi câu hỏi 1 nhóm), mỗi nhóm là mảng lựa chọn { el, row, text } theo thứ tự trên trang
  function radioGroups(roots = collectRoots()) {
    const map = new Map();
    for (const root of roots) {
      for (const el of radioUnits(root)) {
        if (isOurs(el)) continue;
        const row = radioRow(el);
        if (!isVisible(row) && !isVisible(el)) continue;
        const key = groupKey(el, row);
        if (!map.has(key)) map.set(key, []);
        const text = textOf(row) || el.getAttribute('aria-label') || (el.value && el.value !== 'on' ? el.value : '');
        map.get(key).push({ el, row, text });
      }
    }
    const groups = [...map.values()];
    return groups.length ? groups : roundGroups(roots);
  }

  function pickOption(group, by, value) {
    if (!group || !group.length) return null;
    if (by === 'random') return group[Math.floor(Math.random() * group.length)];
    if (by === 'text') {
      let best = null, bs = Infinity;
      for (const o of group) {
        const s = matchScore(o.text, value);
        if (s >= 0 && s < bs) { bs = s; best = o; }
      }
      return best;
    }
    const n = parseInt(value, 10) || 1;
    return group[n > 0 ? n - 1 : group.length + n] || null;
  }

  function hasDot(el) {
    const v = viewOf(el);
    for (const k of el.querySelectorAll('*')) {
      if (isVisible(k) && !TRANSPARENT.test(v.getComputedStyle(k).backgroundColor)) return true;
    }
    for (const pseudo of ['::before', '::after']) {
      const cs = v.getComputedStyle(el, pseudo);
      if (cs.content !== 'none' && cs.content !== 'normal' && cs.display !== 'none' && !TRANSPARENT.test(cs.backgroundColor)) return true;
    }
    return false;
  }
  function optChecked(o) {
    const el = o.el;
    if (el.localName === 'input') return el.checked;
    const a = el.getAttribute('aria-checked') ?? el.getAttribute('aria-selected');
    if (a != null) return a === 'true';
    if (STATE_CLS.test(clsOf(el)) || STATE_CLS.test(clsOf(o.row))) return true;
    return !!o.round && hasDot(el);
  }

  /* ---------------- thao tác ---------------- */
  class Aborted extends Error {
    constructor() { super('Đã dừng'); this.name = 'Aborted'; }
  }
  function sleep(ms, signal) {
    return new Promise((res, rej) => {
      if (signal?.aborted) return rej(new Aborted());
      const on = () => { clearTimeout(t); rej(new Aborted()); };
      const t = setTimeout(() => { signal?.removeEventListener('abort', on); res(); }, ms);
      signal?.addEventListener('abort', on, { once: true });
    });
  }
  // Gọi fn lặp lại tới khi trả về giá trị "truthy" hoặc hết giờ (→ null)
  async function waitFor(fn, { timeout = 10000, interval = 150, signal } = {}) {
    const end = Date.now() + timeout;
    for (;;) {
      if (signal?.aborted) throw new Aborted();
      const v = await fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await sleep(interval, signal);
    }
  }

  function reveal(el) {
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); } catch { el.scrollIntoView(); }
  }
  function deepFromPoint(doc, x, y) {
    // bỏ qua chính bảng AutoClick nếu nó đang nằm đè lên phần tử
    let el = doc.elementsFromPoint(x, y).find((e) => !isOurs(e)) || null;
    for (let i = 0; el && i < 10; i++) {
      const sr = shadowOf(el);
      if (!sr) break;
      const inner = sr.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  // Bấm như chuột thật: pointer/mouse down → up → click tại tâm phần tử (sau khi cuộn tới)
  async function clickElement(el, { noScroll = false } = {}) {
    if (!noScroll) { reveal(el); await sleepRaw(30); }
    const doc = el.ownerDocument, v = doc.defaultView;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = deepFromPoint(doc, x, y);
    const inside = !!hit && (hit === el || containsDeep(el, hit));
    const t = inside ? hit : el;
    const base = { bubbles: true, cancelable: true, composed: true, view: v, clientX: x, clientY: y, screenX: v.screenX + x, screenY: v.screenY + y, button: 0 };
    const Ptr = v.PointerEvent || v.MouseEvent;
    const ptr = (type, buttons, pressure) => new Ptr(type, { ...base, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, pressure, width: 1, height: 1 });
    const mouse = (type, buttons, detail) => new v.MouseEvent(type, { ...base, buttons, detail });
    t.dispatchEvent(ptr('pointerover', 0, 0));
    t.dispatchEvent(mouse('mouseover', 0, 0));
    t.dispatchEvent(ptr('pointermove', 0, 0));
    t.dispatchEvent(mouse('mousemove', 0, 0));
    t.dispatchEvent(ptr('pointerdown', 1, 0.5));
    if (t.dispatchEvent(mouse('mousedown', 1, 1))) {
      try { el.closest?.(FOCUSABLE_SEL)?.focus?.({ preventScroll: true }); } catch { /* bỏ qua */ }
    }
    t.dispatchEvent(ptr('pointerup', 0, 0));
    t.dispatchEvent(mouse('mouseup', 0, 1));
    t.dispatchEvent(mouse('click', 0, 1));
    return { covered: !inside, target: t };
  }

  // → 'ok' | 'already' | 'unsure'
  async function selectRadio(o, { signal } = {}) {
    if (optChecked(o)) return 'already';
    const el = o.el;
    reveal(o.row);
    await sleep(30, signal);
    // Ưu tiên bấm chính ô input: chuẩn nhất với React/Ant Design kể cả khi ô bị ẩn (opacity 0)
    if (el.localName === 'input' && !el.disabled) el.click();
    else await clickElement(el.closest?.(RADIO_ROLE_SEL) || el, { noScroll: true });
    if (await waitFor(() => optChecked(o), { timeout: 700, interval: 50, signal })) return 'ok';
    // Cách 2: bấm vào cả hàng chữ như người thật
    await clickElement(o.row, { noScroll: true });
    return (await waitFor(() => optChecked(o), { timeout: 700, interval: 50, signal })) ? 'ok' : 'unsure';
  }

  /* ---------------- trạng thái trang ---------------- */
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + s.length;
  }
  // "Dấu vân tay" nội dung trang. Bỏ chữ số để đồng hồ đếm ngược không bị tính là trang đã đổi.
  function pageSignature(roots = collectRoots()) {
    let s = location.href;
    for (const r of roots) {
      const base = r.nodeType === 9 ? r.body : r;
      if (!base) continue;
      const t = r.nodeType === 9 ? base.innerText || '' : [...base.children].map((c) => c.innerText || '').join('\n');
      s += '\u0001' + t.replace(/\d+/g, '#');
      let k = 0;
      for (const im of base.querySelectorAll('img')) {
        if (++k > 80) break;
        if (im.getClientRects().length) s += '\u0002' + (im.currentSrc || im.src);
      }
    }
    return hash(s);
  }
  function isLoading(roots = collectRoots()) {
    for (const r of roots) for (const el of r.querySelectorAll(LOADING_SEL)) if (isVisible(el)) return true;
    return false;
  }
  // Chờ trang "yên": nội dung không đổi trong `quiet` ms và không còn vòng xoay đang tải
  async function settle({ quiet = 500, max = 6000, signal } = {}) {
    const end = Date.now() + max;
    let last = pageSignature(), since = Date.now();
    while (Date.now() < end) {
      await sleep(120, signal);
      const s = pageSignature();
      if (s !== last) { last = s; since = Date.now(); continue; }
      if (Date.now() - since >= quiet && !isLoading()) return true;
    }
    return false;
  }

  // Toạ độ phần tử so với cửa sổ chính (cộng dồn vị trí iframe)
  function rectInTop(el) {
    const r = el.getBoundingClientRect();
    let left = r.left, top = r.top;
    try {
      for (let w = viewOf(el); w && w !== window && w.frameElement; w = w.parent) {
        const fe = w.frameElement, fr = fe.getBoundingClientRect();
        left += fr.left + fe.clientLeft;
        top += fr.top + fe.clientTop;
      }
    } catch { /* bỏ qua */ }
    return { left, top, width: r.width, height: r.height };
  }

  /* ---------------- chế độ 🎯 chỉ phần tử ---------------- */
  function cssPath(el) {
    const root = el.getRootNode();
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n.localName !== 'html' && n.localName !== 'body'; n = n.parentElement) {
      let part;
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id) && !/\d{3,}/.test(n.id)) {
        part = '#' + CSS.escape(n.id);
      } else {
        part = n.localName;
        const cls = [...n.classList]
          .filter((c) => /^[A-Za-z][\w-]*$/.test(c) && !/\d{3,}/.test(c) && !/^(css|sc|jsx|emotion|svelte)-/i.test(c) && !VOLATILE_CLS.test(c))
          .slice(0, 2);
        if (cls.length) part += '.' + cls.map((c) => CSS.escape(c)).join('.');
        const p = n.parentElement;
        if (p) {
          const same = [...p.children].filter((c) => c.matches(part));
          if (same.length > 1) part += `:nth-of-type(${[...p.children].filter((c) => c.localName === n.localName).indexOf(n) + 1})`;
        }
      }
      parts.unshift(part);
      const sel = parts.join(' > ');
      try { if (root.querySelectorAll(sel).length === 1) return sel; } catch { /* thử cấp trên */ }
    }
    return parts.join(' > ');
  }

  // Xem nhanh khi rê chuột: phần tử nào sẽ được chọn
  function previewPick(el) {
    for (let n = el, i = 0; n && i < 6; n = parentEl(n), i++) {
      if (n.localName === 'body' || n.localName === 'html') break;
      if (n.matches(RADIO_SEL)) return { kind: 'radio', el: radioRow(n) };
      const units = radioUnits(n);
      if (units.length === 1) return { kind: 'radio', el: radioRow(units[0]) };
      if (units.length > 1) break;
    }
    return { kind: 'click', el: actionableOf(el).el };
  }

  // Khi bấm chọn: biến phần tử thành một "bước" dùng được cho lần sau (theo vị trí/chữ, không theo toạ độ)
  function describePick(el) {
    for (const g of radioGroups()) {
      for (let i = 0; i < g.length; i++) {
        const o = g[i];
        const inRow = o.row === el || o.el === el || containsDeep(o.row, el) || containsDeep(o.el, el);
        const around = containsDeep(el, o.row) && g.filter((x) => containsDeep(el, x.row)).length === 1;
        if (inRow || around) return { kind: 'radio', index: i + 1, count: g.length, text: o.text, el: o.row };
      }
    }
    const act = actionableOf(el).el;
    const css = cssPath(act);
    for (const t of [act.getAttribute('aria-label'), textOf(act), ownText(act)]) {
      if (!t || t.length > 60) continue;
      const found = findClickTarget({ by: 'text', value: t });
      if (found && (found.el === act || containsDeep(act, found.el) || containsDeep(found.el, act))) {
        return { kind: 'click', by: 'text', value: t, css, el: act };
      }
    }
    return { kind: 'click', by: 'css', value: css, css, el: act };
  }

  AC.engine = {
    HOST_ID, norm, fold, short, matchScore, textOf, isVisible, isDisabled, actionableOf,
    collectRoots, collectDocs, findClickTarget, checkCss, textVisible,
    radioGroups, pickOption, optChecked, selectRadio, clickElement, reveal,
    Aborted, sleep, waitFor, pageSignature, isLoading, settle, rectInTop,
    cssPath, previewPick, describePick,
  };
})();
