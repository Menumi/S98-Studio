/* Тесты новых функций ядра gif.js (node --test gif-extra.test.cjs).
   Без DOM и сети: бумеранг, текстовый слой, RGB565, операции с кадрами. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('./gif.js');

/* ------------------------------------------------------------------ */
/* Бумеранг                                                            */
/* ------------------------------------------------------------------ */

test('boomerangTimeline: разворот без дублирования крайних кадров', () => {
  const items = [
    { index: 0, ms: 10 },
    { index: 1, ms: 20 },
    { index: 2, ms: 30 },
  ];
  const r = core.boomerangTimeline(items, core.MAX_FRAMES);
  assert.deepStrictEqual(r.items.map(i => i.index), [0, 1, 2, 1]);
  assert.deepStrictEqual(r.items.map(i => i.ms), [10, 20, 30, 20]);
  assert.strictEqual(r.totalMs, 80);
  assert.strictEqual(r.added, 1);
});

test('boomerangTimeline: короткие последовательности не портятся', () => {
  const one = [{ index: 0, ms: 40 }];
  const r1 = core.boomerangTimeline(one, core.MAX_FRAMES);
  assert.strictEqual(r1.items.length, 1);
  assert.strictEqual(r1.added, 0);

  const two = [{ index: 0, ms: 40 }, { index: 1, ms: 60 }];
  const r2 = core.boomerangTimeline(two, core.MAX_FRAMES);
  assert.deepStrictEqual(r2.items.map(i => i.index), [0, 1]);
  assert.strictEqual(r2.totalMs, 100);
});

test('boomerangTimeline: исходный список не мутируется', () => {
  const items = [{ index: 0, ms: 10 }, { index: 1, ms: 20 }, { index: 2, ms: 30 }];
  const copy = JSON.stringify(items);
  core.boomerangTimeline(items, core.MAX_FRAMES);
  assert.strictEqual(JSON.stringify(items), copy);
});

test('boomerangTimeline: уважает лимит 80 кадров и сохраняет длительность', () => {
  const items = Array.from({ length: 60 }, (_, i) => ({ index: i, ms: 40 }));
  const r = core.boomerangTimeline(items, core.MAX_FRAMES);
  assert.strictEqual(r.items.length, core.MAX_FRAMES);
  assert.strictEqual(r.totalMs, 60 * 40 + 58 * 40);
  for (const it of r.items) {
    assert.ok(it.ms >= 2 && it.ms <= 510 && it.ms % 2 === 0, 'ms=' + it.ms);
    assert.ok(Number.isInteger(it.index) && it.index >= 0 && it.index < 60);
  }
  // прямой проход не прорежен: первый и последний его кадры на месте
  assert.strictEqual(r.items[0].index, 0);
  assert.strictEqual(r.items[59].index, 59);
});

test('boomerangTimeline: при 80 исходных кадрах остаётся обратный ход',()=>{
  const r=core.boomerangTimeline(Array.from({length:80},(_,index)=>({index,ms:50})),80);
  assert.strictEqual(r.totalMs,7900);
  assert(r.items.at(-1).index<5 && r.items[60].index<60);
});

test('boomerangTimeline: меньший лимит тоже уважается', () => {
  const items = Array.from({ length: 50 }, () => ({ index: 0, ms: 40 }));
  const r = core.boomerangTimeline(items, 30);
  assert.ok(r.items.length <= 30, 'len=' + r.items.length);
});

/* ------------------------------------------------------------------ */
/* Текстовый слой                                                      */
/* ------------------------------------------------------------------ */

test('normalizeText: значения по умолчанию и отсечение диапазонов', () => {
  const s = core.normalizeText({});
  assert.strictEqual(s.text, '');
  assert.strictEqual(s.x, 0);
  assert.strictEqual(s.y, 0);
  assert.strictEqual(s.size, 16);
  assert.strictEqual(s.color, '#ffffff');
  assert.strictEqual(s.outline, '#000000');
  assert.strictEqual(s.outlineWidth, 0);
  assert.strictEqual(s.animation, 'none');

  const c = core.normalizeText({
    text: 'x'.repeat(120),
    x: 150, y: -20, size: 100, outlineWidth: 99,
    color: 'red', outline: 'blue', animation: 'zoom',
  });
  assert.strictEqual(c.text.length, 80);
  assert.strictEqual(c.x, 100);
  assert.strictEqual(c.y, 0);
  assert.strictEqual(c.size, 48);
  assert.strictEqual(c.outlineWidth, 8);
  assert.strictEqual(c.color, '#ffffff');
  assert.strictEqual(c.outline, '#000000');
  assert.strictEqual(c.animation, 'none');
});

test('normalizeText: валидные цвета и анимация проходят', () => {
  const s = core.normalizeText({
    text: 'Привет', x: 50, y: 85, size: 24,
    color: '#8af0c9', outline: '#101214', outlineWidth: 2, animation: 'slide',
  });
  assert.strictEqual(s.color, '#8af0c9');
  assert.strictEqual(s.outline, '#101214');
  assert.strictEqual(s.animation, 'slide');
});

test('textFrame: без анимации текст статичен и видим', () => {
  const spec = { text: 'А', x: 50, y: 50, animation: 'none' };
  for (let i = 0; i < 5; i++) {
    const f = core.textFrame(spec, i, 5);
    assert.strictEqual(f.visible, true);
    assert.strictEqual(f.x, 50);
    assert.strictEqual(f.y, 50);
    assert.strictEqual(f.scale, 1);
  }
});

test('textFrame: мигание чередует видимость', () => {
  const spec = { text: 'А', animation: 'blink' };
  const vis = [0, 1, 2, 3, 4, 5].map(i => core.textFrame(spec, i, 6).visible);
  assert.deepStrictEqual(vis, [true, false, true, false, true, false]);
});

test('textFrame: прокрутка движется справа налево монотонно', () => {
  const spec = { text: 'А', animation: 'slide' };
  const xs = [0, 1, 2, 3, 4].map(i => core.textFrame(spec, i, 5).x);
  assert.strictEqual(xs[0], 105);
  assert.strictEqual(xs[4], -25);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] < xs[i - 1], 'не убывает: ' + xs);
});

test('textFrame: пульс меняет масштаб в разумных пределах', () => {
  const spec = { text: 'А', animation: 'pulse' };
  for (let i = 0; i < 12; i++) {
    const f = core.textFrame(spec, i, 12);
    assert.ok(f.scale >= 0.85 && f.scale <= 1.15, 'scale=' + f.scale);
    assert.strictEqual(f.visible, true);
  }
  assert.ok(Math.abs(core.textFrame(spec, 0, 12).scale - 1) < 1e-9);
});

test('textFrame: некорректные индексы безопасны', () => {
  const f = core.textFrame({ text: 'А', animation: 'blink' }, -3, 0);
  assert.strictEqual(f.visible, true); // i -> 0
  const f2 = core.textFrame(null, 0, 0);
  assert.strictEqual(f2.visible, true);
});

/* ------------------------------------------------------------------ */
/* RGB565                                                              */
/* ------------------------------------------------------------------ */

test('rgb888To565: раскладка бит RRGBRRRR RRRGGGGGG GGBBBBBB', () => {
  assert.strictEqual(core.rgb888To565(new Uint8Array([255, 0, 0]))[0], 0xf800);
  assert.strictEqual(core.rgb888To565(new Uint8Array([0, 255, 0]))[0], 0x07e0);
  assert.strictEqual(core.rgb888To565(new Uint8Array([0, 0, 255]))[0], 0x001f);
  assert.strictEqual(core.rgb888To565(new Uint8Array([255, 255, 255]))[0], 0xffff);
  assert.strictEqual(core.rgb888To565(new Uint8Array([0, 0, 0]))[0], 0x0000);
});

test('rgb888To565: длина и построчное преобразование', () => {
  const rgb = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const w = core.rgb888To565(rgb);
  assert.ok(w instanceof Uint16Array);
  assert.strictEqual(w.length, 3);
  assert.strictEqual(w[0], ((1 >> 3) << 11) | ((2 >> 2) << 5) | (3 >> 3));
  assert.strictEqual(w[2], ((7 >> 3) << 11) | ((8 >> 2) << 5) | (9 >> 3));
});

test('rgb565To888: обратное преобразование с точностью квантования', () => {
  const bytes = new Uint8Array(300);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + 11) & 255;
  const words = core.rgb888To565(bytes);
  const back = core.rgb565To888(words);
  assert.strictEqual(back.length, bytes.length);
  for (let px = 0; px < 100; px++) {
    assert.ok(Math.abs(back[px * 3] - bytes[px * 3]) <= 7, 'r px' + px);
    assert.ok(Math.abs(back[px * 3 + 1] - bytes[px * 3 + 1]) <= 3, 'g px' + px);
    assert.ok(Math.abs(back[px * 3 + 2] - bytes[px * 3 + 2]) <= 7, 'b px' + px);
  }
});

test('rgb565Data: квантование RGBA на месте, альфа не трогается', () => {
  const d = new Uint8ClampedArray([255, 255, 255, 128, 9, 130, 250, 7]);
  core.rgb565Data(d);
  assert.strictEqual(d[0], 248);   // 255 -> старшие 5 бит
  assert.strictEqual(d[1], 252);   // 255 -> старшие 6 бит
  assert.strictEqual(d[2], 248);
  assert.strictEqual(d[3], 128);   // альфа без изменений
  assert.strictEqual(d[4], 8);
  assert.strictEqual(d[5], 128);
  assert.strictEqual(d[6], 248);
  assert.strictEqual(d[7], 7);
});

test('rgb565Data: идемпотентность', () => {
  const d = new Uint8ClampedArray([200, 100, 50, 255]);
  core.rgb565Data(d);
  const once = Array.from(d);
  core.rgb565Data(d);
  assert.deepStrictEqual(Array.from(d), once);
});

/* ------------------------------------------------------------------ */
/* Перемещение и дублирование кадров                                   */
/* ------------------------------------------------------------------ */

test('moveAt: перемещение внутри списка без мутации исходника', () => {
  const a = { index: 0 }, b = { index: 1 }, c = { index: 2 }, d = { index: 3 };
  const src = [a, b, c, d];
  const out = core.moveAt(src, 0, 2);
  assert.strictEqual(out[2], a);
  assert.deepStrictEqual(out.map(x => x.index), [1, 2, 0, 3]);
  assert.deepStrictEqual(src.map(x => x.index), [0, 1, 2, 3]);
});

test('moveAt: выход за границы и одинаковые позиции безопасны', () => {
  const src = [{ index: 0 }, { index: 1 }, { index: 2 }];
  assert.deepStrictEqual(core.moveAt(src, -5, 99).map(x => x.index), [1, 2, 0]);
  assert.deepStrictEqual(core.moveAt(src, 1, 1).map(x => x.index), [0, 1, 2]);
  assert.deepStrictEqual(core.moveAt(src, 1, NaN).map(x => x.index), [1, 0, 2]); // NaN -> 0, как и всюду в ядре
});

test('dupAt: копия вставляется следом, объект клонируется', () => {
  const it = { index: 1, ms: 40 };
  const out = core.dupAt([it, { index: 2, ms: 60 }], 0);
  assert.strictEqual(out.length, 3);
  assert.deepStrictEqual(out.map(x => x.index), [1, 1, 2]);
  assert.deepStrictEqual(out.map(x => x.ms), [40, 40, 60]);
  assert.notStrictEqual(out[0], out[1]);       // независимая копия
  assert.strictEqual(out[0], it);              // оригинал на месте
});

test('dupAt: границы и пустой список', () => {
  assert.deepStrictEqual(core.dupAt([], 0), []);
  const src = [{ index: 0 }, { index: 1 }];
  const out = core.dupAt(src, 99);
  assert.strictEqual(out.length, 3);
  assert.strictEqual(out[2].index, 1);
});

/* ------------------------------------------------------------------ */
/* Сборка payload c бумерангом: контракт {rgb, ms}, 1..80 кадров       */
/* ------------------------------------------------------------------ */

test('payload с бумерангом: не более 80 кадров, чётные мс 2..510', () => {
  const frames = Array.from({ length: 120 }, () => ({ ms: 25 }));
  const tl = core.buildTimeline(frames, { start: 0, end: 120, speed: 1 });
  const thin = core.thinTimeline(tl.items, core.MAX_FRAMES);
  const boom = core.boomerangTimeline(thin.items, core.MAX_FRAMES);
  assert.ok(boom.items.length >= 1 && boom.items.length <= 80);
  const rgbLen = 240 * 135 * 3;
  const payload = boom.items.map(it => ({
    rgb: 'A'.repeat(Math.ceil(rgbLen / 3) * 4),
    ms: it.ms,
  }));
  for (const f of payload) {
    assert.ok(f.ms >= 2 && f.ms <= 510 && f.ms % 2 === 0);
    assert.ok(typeof f.rgb === 'string' && f.rgb.length > 0);
  }
  assert.strictEqual(payload.length, 80);
});
