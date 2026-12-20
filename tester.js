/* S98 Studio — тестер клавиатуры: чистое ядро (без DOM) + UI (mountTester).
   Зависимостей нет. Экспорт: module.exports = TesterCore (для node --test),
   window.mountTester(root) — для оболочки (section#tester, скрыт по умолчанию).
   Ядро ничего не хранит и не пишет: только счётчики текущего запуска в памяти.
   Последовательности ввода не собираются и никуда не сохраняются. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* ЧИСТОЕ ЯДРО                                                         */
  /* ------------------------------------------------------------------ */

  /* Таблица event.code → HID-код раскладки S98 (поля code в keys.json).
     Составлена по hid-кодам USB HID Keyboard/Keypad (0x04..0xE6). */
  const codeMap = (function () {
    const m = {};
    for (let i = 0; i < 26; i++) m['Key' + String.fromCharCode(65 + i)] = 4 + i;
    for (let i = 1; i <= 9; i++) m['Digit' + i] = 29 + i;
    m.Digit0 = 39;
    const seq = (start, codes) => codes.forEach((c, i) => { if (c) m[c] = start + i; });
    seq(40, ['Enter', 'Escape', 'Backspace', 'Tab', 'Space', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', null, 'Semicolon', 'Quote', 'Backquote', 'Comma', 'Period', 'Slash', 'CapsLock']);
    seq(58, ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']);
    seq(75, ['PageUp', 'Delete', null, 'PageDown', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']);
    seq(83, ['NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract', 'NumpadAdd', 'NumpadEnter']);
    seq(89, ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8', 'Numpad9']);
    seq(98, ['Numpad0', 'NumpadDecimal']);
    seq(224, ['ControlLeft', 'ShiftLeft', 'AltLeft', 'MetaLeft', null, 'ShiftRight', 'AltRight', null]);
    return m;
  })();

  function createSession(keys, options) {
    const dupMs = options && Number.isFinite(options.dupMs) ? Math.max(1, options.dupMs) : 100;
    /* id клавиши → event.code (для подписей и подсветки) */
    const byHid = new Map();
    for (const k of keys || []) {
      for (const [ev, hid] of Object.entries(codeMap)) {
        if (hid === k.code) { byHid.set(k.id, ev); break; }
      }
    }
    let running = false;
    let pressed = new Set();      // event.code зажатых
    let perKey = {};              // event.code → количество нажатий
    let unknown = 0;
    let peak = 0;
    let lastT = null;             // время предыдущего нажатия (любой клавиши)
    let gapsSum = 0, gapsN = 0;
    let lastKey = null;
    let lastPress = new Map();    // event.code → время последнего нажатия
    let duplicates = [];          // [{code, gap}] — подряд, без накопления истории

    function stats() {
      return {
        running,
        total: Object.keys(perKey).reduce((n, c) => n + perKey[c], 0),
        unique: Object.keys(perKey).length,
        peak,
        unknown,
        pressed: [...pressed].sort(),
        perKey,
        duplicates: duplicates.slice(),
        avgInterval: gapsN ? Math.round(gapsSum / gapsN) : null,
        lastKey,
      };
    }
    function press(ev, t) {
      const hid = typeof ev === 'string' ? codeMap[ev] : null;
      if (!hid) { if (running) unknown++; return false; }
      if (!running || pressed.has(ev)) return false;
      if (lastPress.has(ev)) {
        const gap = t - lastPress.get(ev);
        if (gap > 0 && gap < dupMs) duplicates.push({ code: ev, gap: Math.round(gap) });
      }
      pressed.add(ev);
      perKey[ev] = (perKey[ev] || 0) + 1;
      if (Number.isFinite(t)) {
        if (lastT !== null) { gapsSum += Math.max(0, t - lastT); gapsN++; }
        lastT = t;
      }
      lastKey = ev;
      lastPress.set(ev, t);
      if (pressed.size > peak) peak = pressed.size;
      return true;
    }
    function release(ev) {
      if (!pressed.has(ev)) return false;
      pressed.delete(ev);
      return true;
    }
    function releaseAll() { pressed = new Set(); }
    function start() { running = true; }
    function stop() { running = false; releaseAll(); }
    function reset() {
      pressed = new Set();
      perKey = {};
      unknown = 0;
      peak = 0;
      lastT = null;
      gapsSum = 0; gapsN = 0;
      lastKey = null;
      lastPress = new Map();
      duplicates = [];
    }
    return { stats, press, release, releaseAll, start, stop, reset, codeFor: (id) => byHid.get(id) || null };
  }

  /* Подписи для UI: id клавиши → label из keys.json (метка по умолчанию). */
  function keyLabels(keys) {
    const labels = {};
    for (const k of keys || []) labels[k.id] = String(k.label || '');
    return labels;
  }

  const TesterCore = { codeMap, createSession, keyLabels };

  if (typeof module !== 'undefined' && module.exports) { module.exports = TesterCore; return; }

  /* ------------------------------------------------------------------ */
  /* UI                                                                  */
  /* ------------------------------------------------------------------ */

  window.mountTester = function (root) {
    if (!root || root.dataset.ktMounted) return;
    root.dataset.ktMounted = '1';
    const keys = window.KEYS || [];
    const session = createSession(keys);
    const labels = keyLabels(keys);

    root.innerHTML = `<div class="kt-top row"><div class="row kt-tools">
  <button id="kt-start" class="primary"></button><button id="kt-reset">Сбросить</button>
</div><span id="kt-status" class="muted" aria-live="polite"></span></div>
<div class="kt-stats row" id="kt-stats">
  <div class="kt-stat"><b id="kt-total">0</b><span class="muted">Нажатий</span></div>
  <div class="kt-stat"><b id="kt-unique">0</b><span class="muted">Разных клавиш</span></div>
  <div class="kt-stat"><b id="kt-peak">0</b><span class="muted">Пик одновременно</span></div>
  <div class="kt-stat"><b id="kt-interval">—</b><span class="muted">Средний интервал, мс</span></div>
  <div class="kt-stat"><b id="kt-unknown">0</b><span class="muted">Вне раскладки</span></div>
</div>
<div class="kt-keyboard panel"><div class="row kt-caption"><b>Раскладка S98 · 96 клавиш</b><span class="muted">рамка — зажата · заливка — была нажата</span><span class="muted" id="kt-live"></span></div>
<div class="kt-scroll"><div class="kt-board" id="kt-board"></div></div></div>
<div class="kt-bottom">
<div class="kt-dups panel"><div class="eyebrow">Подозрительные повторы</div><div id="kt-duplist" class="kt-duplist muted" aria-live="polite">Дребезг контактов: два нажатия одной клавиши быстрее 100 мс. Тест запущен — нажимайте клавиши.</div></div>
<div class="kt-note panel"><div class="eyebrow">Ограничения Fn и системы</div>
<ul class="muted"><li>Клавиша Fn обрабатывается самой клавиатурой и в Windows не отправляется — её нажатие тестер увидеть не может.</li>
<li>Сочетания уровня системы (Alt+Tab, Ctrl+Alt+Del, Win+L и другие) перехватывает ОС: в тест попадут не все клавиши.</li>
<li>При выключенном Num Lock цифровые клавиши могут работать как стрелки и клавиши навигации.</li>
<li>Тестер видит только события клавиатуры, которые передала Windows. Неизвестные коды учитываются как «Вне раскладки».</li>
<li>Ничего не сохраняется: счётчики живут в памяти только пока открыта вкладка и обнуляются кнопкой «Сбросить».</li></ul></div>
</div>`;

    const $ = (s) => root.querySelector(s);
    const startBtn = $('#kt-start'), resetBtn = $('#kt-reset'), statusEl = $('#kt-status');
    const board = $('#kt-board'), liveEl = $('#kt-live'), dupList = $('#kt-duplist');
    const dupMsg = 'Отмечаются повторные нажатия одной клавиши с интервалом менее 100 мс. Быстрый повтор сам по себе не доказывает неисправность.';

    /* Схема клавиатуры: абсолютное позиционирование в процентах от габаритов. */
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const boxes = new Map();
    for (const k of keys) {
      const b = { x: k.x, y: k.y, w: k.w + 8, h: k.h + 5 };
      boxes.set(k.id, b);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    if (!keys.length) { x0 = 0; y0 = 0; x1 = 1; y1 = 1; }
    const bw = x1 - x0, bh = y1 - y0;
    board.style.aspectRatio = `${bw} / ${bh}`;
    const keyEls = new Map();
    for (const k of keys) {
      const b = boxes.get(k.id);
      const el = document.createElement('div');
      el.className = 'kt-key';
      const label = document.createElement('span');
      label.textContent = labels[k.id] || '';
      const badge = document.createElement('small');
      el.append(label, badge);
      el.style.left = 100 * (b.x - x0) / bw + '%';
      el.style.top = 100 * (b.y - y0) / bh + '%';
      el.style.width = 100 * b.w / bw + '%';
      el.style.height = 100 * b.h / bh + '%';
      board.appendChild(el);
      keyEls.set(k.id, el);
    }

    function render() {
      const st = session.stats();
      startBtn.textContent = st.running ? 'Остановить' : 'Запустить тест';
      statusEl.textContent = st.running
        ? 'Тест идёт: нажмите несколько клавиш, затем отпустите.'
        : 'Тест остановлен. Нажатия не учитываются.';
      $('#kt-total').textContent = st.total;
      $('#kt-unique').textContent = st.unique;
      $('#kt-peak').textContent = st.peak;
      $('#kt-interval').textContent = st.avgInterval === null ? '—' : st.avgInterval;
      $('#kt-unknown').textContent = st.unknown;
      $('#kt-reset').disabled = !st.total && !st.unknown && !st.peak;
      liveEl.textContent = st.running && st.pressed.length
        ? 'Зажато: ' + st.pressed.length : 'Зажато: 0';
      for (const k of keys) {
        const el = keyEls.get(k.id), code = session.codeFor(k.id);
        const n = code ? (st.perKey[code] || 0) : 0;
        el.classList.toggle('on', !!code && st.pressed.includes(code));
        el.classList.toggle('hit', n > 0);
        el.classList.toggle('nofn', !code);
        el.lastElementChild.textContent = n > 0 ? (n > 99 ? '99+' : n) : '';
        el.title = labels[k.id] + (code ? '' : ' · не приходит в систему');
      }
      if (st.duplicates.length) {
        const last = st.duplicates[st.duplicates.length - 1];
        const name = keys.find((k) => session.codeFor(k.id) === last.code);
        dupList.textContent = `«${(name && name.label) || last.code}» повторилась через ${last.gap} мс — похоже на дребезг. Всего случаев: ${st.duplicates.length}.`;
        dupList.classList.add('kt-warn');
      } else {
        dupList.textContent = dupMsg;
        dupList.classList.remove('kt-warn');
      }
    }

    /* Слушаем только когда вкладка видима и тест запущен — никаких фоновых сборов. */
    function active() { return !root.hidden && !document.hidden && !document.querySelector('dialog[open]') && session.stats().running; }
    function editable(e) {
      const t = e.target;
      return t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName || ''));
    }
    function onKeyDown(e) {
      if (!active() || e.repeat) return;
      if (!editable(e)) e.preventDefault();
      session.press(e.code, e.timeStamp); // неизвестные считаются в ядре как «вне раскладки»
      render();
    }
    function onKeyUp(e) {
      if (!active()) return;
      session.release(e.code);
      render();
    }
    function onLeave() { session.releaseAll(); render(); }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onLeave);
    document.addEventListener('visibilitychange', () => { if (document.hidden) onLeave(); });
    root.addEventListener('pointerleave', onLeave);
    /* Вкладку спрятали — тест останавливается сам, зажатые клавиши сбрасываются. */
    new MutationObserver(() => {
      if (root.hidden) { session.stop(); session.reset(); render(); }
    }).observe(root, { attributes: true, attributeFilter: ['hidden'] });

    startBtn.onclick = () => {
      if (session.stats().running) session.stop(); else session.start();
      render();
    };
    resetBtn.onclick = () => { session.reset(); render(); };

    render();
  };
})();
