/* Тесты чистого ядра gif.js (node --test gif.test.cjs). Без DOM и сети. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('./gif.js');

test('evenMs: чётность и диапазон 2..510', () => {
  assert.strictEqual(core.evenMs(41), 40);
  assert.strictEqual(core.evenMs(2), 2);
  assert.strictEqual(core.evenMs(510), 510);
  assert.strictEqual(core.evenMs(511), 510);
  assert.strictEqual(core.evenMs(1001), 510);
  assert.strictEqual(core.evenMs(1), 2);
  assert.strictEqual(core.evenMs(0.4), 2);
  assert.strictEqual(core.evenMs(7.6), 8); // ближайшее чётное
  for (let ms = -5; ms <= 600; ms += 7) {
    const v = core.evenMs(ms);
    assert.ok(v >= 2 && v <= 510 && v % 2 === 0, 'ms=' + ms + ' -> ' + v);
  }
});

test('fitRect: contain центрирует и вписывает', () => {
  const f1 = core.fitRect(1920, 1080, 240, 135, 'contain', 1, 0, 0);
  assert.strictEqual(f1.scale, 0.125);
  assert.strictEqual(f1.dw, 240);
  assert.strictEqual(f1.dh, 135);
  assert.strictEqual(f1.dx, 0);
  assert.strictEqual(f1.dy, 0);

  const f2 = core.fitRect(100, 100, 240, 135, 'contain', 1, 0, 0);
  assert.strictEqual(f2.scale, 1.35);
  assert.strictEqual(f2.dw, 135);
  assert.strictEqual(f2.dh, 135);
  assert.strictEqual(f2.dx, 52.5);
  assert.strictEqual(f2.dy, 0);
});

test('fitRect: cover заполняет без пустых полос', () => {
  const f = core.fitRect(100, 100, 240, 135, 'cover', 1, 0, 0);
  assert.strictEqual(f.dw, 240);
  assert.strictEqual(f.dh, 240);
  assert.strictEqual(f.dy, -52.5);
  assert.strictEqual(f.dx, 0);
});

test('fitRect: зум и панорамирование ограничены кадром', () => {
  const base = core.fitRect(100, 100, 240, 135, 'contain', 2, 0, 0);
  assert.strictEqual(base.scale, 2.7);
  // pan вправо не уводит картинку за правый край
  const panned = core.fitRect(100, 100, 240, 135, 'contain', 2, 500, -500);
  assert.ok(panned.dx <= 0 && panned.dx >= -30, 'dx=' + panned.dx);
  assert.ok(panned.dy >= -135 && panned.dy <= 0, 'dy=' + panned.dy);
  // при zoom=1 contain: панорама ограничена свободным местом (dw=135 -> 0..105)
  const z1 = core.fitRect(100, 100, 240, 135, 'contain', 1, 999, -999);
  assert.strictEqual(z1.dx, 105);
  assert.strictEqual(z1.dy, 0); // картинка по высоте ровно вписана — сдвига нет
});

test('buildTimeline: обрезка и скорость', () => {
  const frames = [100, 100, 100, 100, 100].map(ms => ({ ms }));
  const t1 = core.buildTimeline(frames, { start: 1, end: 4, speed: 1 });
  assert.strictEqual(t1.count, 3);
  assert.deepStrictEqual(t1.items.map(i => i.index), [1, 2, 3]);
  assert.strictEqual(t1.totalMs, 300);

  const t2 = core.buildTimeline(frames, { start: 1, end: 4, speed: 2 });
  assert.strictEqual(t2.totalMs, 150);
  assert.ok(t2.items.every(i => i.ms === 50));

  // обращённый диапазон -> весь файл
  const t3 = core.buildTimeline(frames, { start: 3, end: 1, speed: 1 });
  assert.strictEqual(t3.count, 5);
});

test('buildTimeline: длительности всегда чётные 2..510', () => {
  const frames = [0, 1, 3, 777, 5].map(ms => ({ ms }));
  const t = core.buildTimeline(frames, { start: 0, end: 5, speed: 1 });
  for (const it of t.items) {
    assert.ok(it.ms >= 2 && it.ms <= 510 && it.ms % 2 === 0, 'ms=' + it.ms);
  }
});

test('thinTimeline: до 80 кадров ничего не меняет', () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ index: i, ms: 40 }));
  const r = core.thinTimeline(items, core.MAX_FRAMES);
  assert.strictEqual(r.items.length, 50);
  assert.strictEqual(r.removed, 0);
  assert.strictEqual(r.adjusted, false);
  assert.strictEqual(r.totalMs, 2000);
});

test('thinTimeline: 100 кадров -> 80, тайминг сохранён', () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ index: i, ms: 40 }));
  const r = core.thinTimeline(items, core.MAX_FRAMES);
  assert.strictEqual(r.items.length, core.MAX_FRAMES);
  assert.strictEqual(r.removed, 20);
  assert.strictEqual(r.totalMs, 4000);
  // убраны самые короткие кадры, слиты с соседями
  assert.ok(r.items.every(it => it.ms === 80 || it.ms === 40));
  // индексы возрастают
  for (let i = 1; i < r.items.length; i++) assert.ok(r.items[i].index > r.items[i - 1].index);
});

test('thinTimeline: 200 кадров по 2 мс -> 80, суммарная длительность сохранена', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ index: i, ms: 2 }));
  const r = core.thinTimeline(items, core.MAX_FRAMES);
  assert.strictEqual(r.items.length, 80);
  assert.strictEqual(r.totalMs, 400);
  assert.ok(r.items.every(it => it.ms >= 2 && it.ms <= 510));
});

test('rgbaToRgb: упаковка RGB888', () => {
  const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 0]);
  const rgb = core.rgbaToRgb(rgba);
  assert.deepStrictEqual(Array.from(rgb), [1, 2, 3, 4, 5, 6]);
  assert.strictEqual(rgb.length, 6);
});

test('bytesToBase64: корректная кодировка', () => {
  assert.strictEqual(core.bytesToBase64(new Uint8Array([104, 105])), 'aGk=');
  const big = new Uint8Array(240 * 135 * 3);
  big[0] = 200; big[1] = 100; big[2] = 50;
  const b64 = core.bytesToBase64(big);
  assert.strictEqual(b64.length, Math.ceil((240 * 135 * 3) / 3) * 4);
});

test('сборка кадра payload: {rgb, ms} валидны', () => {
  // имитация: 90 кадров -> таймлайн -> прореживание -> payload-форма
  const frames = Array.from({ length: 90 }, () => ({ ms: 33 }));
  const tl = core.buildTimeline(frames, { start: 0, end: 90, speed: 1 });
  const thin = core.thinTimeline(tl.items, core.MAX_FRAMES);
  assert.strictEqual(thin.items.length, 80);
  const rgbLen = 240 * 135 * 3;
  const payload = thin.items.map(it => ({
    rgb: 'A'.repeat(Math.ceil(rgbLen / 3) * 4),
    ms: it.ms,
  }));
  assert.ok(payload.length >= 1 && payload.length <= 80);
  for (const f of payload) {
    assert.ok(f.ms >= 2 && f.ms <= 510 && f.ms % 2 === 0);
    assert.ok(typeof f.rgb === 'string' && f.rgb.length > 0);
  }
});
