/* Тесты чистого ядра RGB-редактора. Запуск: node --test rgb.test.cjs */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const core = require('./rgb.js');

/* Тестовая раскладка: сетка 5x4 с метками как у реальной клавиатуры. */
const KEYS = [
  { id: 1, label: 'Esc', x: 37, y: 32, w: 40, h: 40 },
  { id: 2, label: 'F1', x: 90, y: 32, w: 40, h: 40 },
  { id: 3, label: '1', x: 37, y: 82, w: 40, h: 40 },
  { id: 4, label: '2', x: 90, y: 82, w: 40, h: 40 },
  { id: 5, label: '3', x: 143, y: 82, w: 40, h: 40 },
  { id: 6, label: 'W', x: 90, y: 132, w: 40, h: 40 },
  { id: 7, label: 'A', x: 37, y: 182, w: 40, h: 40 },
  { id: 8, label: 'S', x: 90, y: 182, w: 40, h: 40 },
  { id: 9, label: 'D', x: 143, y: 182, w: 40, h: 40 },
  { id: 10, label: 'Space', x: 37, y: 232, w: 200, h: 35 },
];

const STOPS = [
  { pos: 0, color: '#000000' },
  { pos: 1, color: '#ffffff' },
];

test('hexToRgb / rgbToHex:roundtrip', () => {
  assert.deepStrictEqual(core.hexToRgb('#8af0c9'), { r: 138, g: 240, b: 201 });
  assert.strictEqual(core.rgbToHex(138, 240, 201), '#8af0c9');
  assert.strictEqual(core.rgbToHex(0, 0, 0), '#000000');
  assert.strictEqual(core.rgbToHex(300, -5, 12.4), '#ff000c');
  assert.strictEqual(core.hexToRgb('#12345'), null);
  assert.strictEqual(core.hexToRgb('red'), null);
  assert.strictEqual(core.hexToRgb(123), null);
});

test('colorAtStops: endpoints, midpoint, unsorted input', () => {
  assert.strictEqual(core.colorAtStops(STOPS, 0), '#000000');
  assert.strictEqual(core.colorAtStops(STOPS, 1), '#ffffff');
  assert.strictEqual(core.colorAtStops(STOPS, 0.5), '#808080');
  assert.strictEqual(core.colorAtStops(STOPS, -0.3), '#000000');
  assert.strictEqual(core.colorAtStops(STOPS, 1.7), '#ffffff');
  const unsorted = [{ pos: 1, color: '#ffffff' }, { pos: 0, color: '#000000' }];
  assert.strictEqual(core.colorAtStops(unsorted, 0.5), '#808080');
  assert.strictEqual(core.colorAtStops([{ pos: 0.4, color: '#ff0000' }], 0.9), '#ff0000');
});

test('applyBrightness: full, half, zero, overflow clamp', () => {
  assert.strictEqual(core.applyBrightness('#804020', 1), '#804020');
  assert.strictEqual(core.applyBrightness('#804020', 0.5), '#402010');
  assert.strictEqual(core.applyBrightness('#804020', 0.1), '#0d0603');
  assert.strictEqual(core.applyBrightness('#ffffff', 0), '#000000');
  assert.strictEqual(core.applyBrightness('#bad', 1), '#000000');
});

test('keyT: linear 0deg -> left-to-right, 90deg -> top-to-bottom', () => {
  const b = core.keysBounds(KEYS);
  assert.ok(b.x0 <= 37 && b.y0 <= 32 && b.x1 >= 245 && b.y1 >= 272);
  // t берётся по центру расширенной рамки клавиши
  const t1 = core.keyT(KEYS[2], b, 0, false); // «1» — левая
  const t5 = core.keyT(KEYS[4], b, 0, false); // «3» — правая
  assert.ok(t1 < 0.2, 't1=' + t1);
  assert.ok(t5 > 0.5, 't5=' + t5);
  assert.ok(t1 < t5);
  const tTop = core.keyT(KEYS[0], b, 90, false); // Esc — верх
  const tBottom = core.keyT(KEYS[9], b, 90, false); // пробел — низ
  assert.ok(tTop < 0.2, 'tTop=' + tTop);
  assert.ok(tBottom > 0.8, 'tBottom=' + tBottom);
  const mid = core.keyT(KEYS[7], b, 0, false); // «S» посередине по горизонтали
  assert.ok(mid > 0.3 && mid < 0.7, 'S t=' + mid);
});

test('keyT: radial center minimal, corner maximal', () => {
  const b = core.keysBounds(KEYS);
  const ts = KEYS.map((k) => core.keyT(k, b, 0, true));
  assert.ok(ts.every((t) => t >= 0 && t <= 1));
  const cornerEsc = ts[0]; // Esc в левом верхнем углу
  const centerS = ts[7]; // «S» ближе всех к центру
  assert.ok(centerS < cornerEsc, 'center=' + centerS + ' corner=' + cornerEsc);
  assert.ok(centerS < 0.4, 'center близок к минимуму');
});

test('computeMap: target all fills every key', () => {
  const map = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, brightness: 1, target: 'all', selected: [],
  }, {});
  assert.strictEqual(Object.keys(map).length, KEYS.length);
  // градиент слева направо: «1» темнее «2», «2» темнее «3»
  const v = (h) => parseInt(h.slice(1, 3), 16);
  assert.ok(v(map[3]) < v(map[4]) && v(map[4]) < v(map[5]));
});

test('computeMap: selected only, preserves others from baseMap', () => {
  const base = { 1: '#112233', 3: '#445566', 99: '#abcdef' };
  const map = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, brightness: 1,
    target: 'selected', selected: [3, 4, 5],
  }, base);
  assert.strictEqual(map[1], '#112233'); // сохранён
  assert.strictEqual(map[3], '#282828'); // пересчитан: t≈0.156 -> 40
  assert.strictEqual(map[5], '#d7d7d7'); // пересчитан: t≈0.844 -> 215
  assert.strictEqual(map[99], '#abcdef'); // посторонний id сохранён
  assert.strictEqual(map[6], undefined); // вне выделения — не тронут
});

test('computeMap: brightness applies to computed keys only', () => {
  const base = { 1: '#804020' };
  const map = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, brightness: 0.5,
    target: 'selected', selected: [5],
  }, base);
  assert.strictEqual(map[1], '#804020'); // вне выделения не изменён
  // t по центру единственной выделенной клавиши = 0.5 -> #808080 -> * 0.5
  assert.strictEqual(map[5], '#404040');
  const zero = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, brightness: 0,
    target: 'selected', selected: [5],
  }, {});
  assert.strictEqual(zero[5], '#000000');
});

test('computeMap: empty selection returns baseMap copy', () => {
  const base = { 1: '#101010' };
  const map = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, brightness: 1,
    target: 'selected', selected: [],
  }, base);
  assert.deepStrictEqual(map, base);
});

test('groupKeys: WASD, digits, fnrow', () => {
  const g = core.groupKeys(KEYS);
  assert.deepStrictEqual(g.wasd.sort((a, b) => a - b), [6, 7, 8, 9]);
  assert.deepStrictEqual(g.digits.sort((a, b) => a - b), [3, 4, 5]);
  assert.deepStrictEqual(g.fnrow, [2]);
  assert.strictEqual(g.all.length, KEYS.length);
});

test('stopsToCss: linear and radial', () => {
  const lin = core.stopsToCss(STOPS, 90, false);
  assert.ok(lin.startsWith('linear-gradient(90deg,'), lin);
  assert.ok(lin.includes('#000000 0%') && lin.includes('#ffffff 100%'));
  const rad = core.stopsToCss(STOPS, 90, true);
  assert.ok(rad.startsWith('radial-gradient(circle at 50% 50%,'), rad);
});

test('validateScheme: ok, normalization, errors', () => {
  const ok = core.validateScheme({ 1: '#AABBCC', '2': '#000000' });
  assert.ok(ok.ok);
  assert.deepStrictEqual(ok.map, { 1: '#aabbcc', 2: '#000000' });

  const bad = core.validateScheme({
    0: '#ff0000',      // id < 1
    1.5: '#ff0000',    // не целое
    3: 'red',          // не hex
    4: '#12345',       // короткий
    5: '#GGHHII',      // не hex-символы
  });
  assert.strictEqual(bad.ok, false);
  // 5 некорректных записей + ошибка «схема пуста» (ни одного валидного цвета)
  assert.strictEqual(bad.errors.length, 6);
  assert.deepStrictEqual(bad.map, {});

  const empty = core.validateScheme({});
  assert.strictEqual(empty.ok, false);

  const notObj = core.validateScheme([['1', '#ffffff']]);
  assert.strictEqual(notObj.ok, false);
  const str = core.validateScheme('nope');
  assert.strictEqual(str.ok, false);
});

test('normalizeStops clamps positions and drops invalid colors', () => {
  const s = core.normalizeStops([
    { pos: 1.5, color: '#ff0000' },
    { pos: -1, color: 'oops' },
    { pos: 0.5, color: '#00ff00' },
  ]);
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s[0].pos, 0.5);
  assert.strictEqual(s[1].pos, 1);
});
