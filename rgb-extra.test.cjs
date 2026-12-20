/* Тесты расширения RGB-редактора: слои, конические/зеркальные градиенты,
   палитра и пространственная карта из фото, инверсия выделения, снимки
   состояния. Запуск: node --test rgb-extra.test.cjs */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const core = require('./rgb.js');

/* Тестовая раскладка: как в rgb.test.cjs. */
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

/* Крестовина для конического градиента: N/E/S/W вокруг центра. */
const PLUS = [
  { id: 1, label: 'N', x: 60, y: 0, w: 40, h: 40 },
  { id: 2, label: 'E', x: 120, y: 60, w: 40, h: 40 },
  { id: 3, label: 'S', x: 60, y: 120, w: 40, h: 40 },
  { id: 4, label: 'W', x: 0, y: 60, w: 40, h: 40 },
];

const STOPS = [
  { pos: 0, color: '#000000' },
  { pos: 1, color: '#ffffff' },
];

test('mirrorT: треугольная волна 0..1', () => {
  assert.strictEqual(core.mirrorT(0), 0);
  assert.strictEqual(core.mirrorT(0.25), 0.5);
  assert.strictEqual(core.mirrorT(0.5), 1);
  assert.strictEqual(core.mirrorT(0.75), 0.5);
  assert.strictEqual(core.mirrorT(1), 0);
  assert.strictEqual(core.mirrorT(-0.4), 0);
  assert.strictEqual(core.mirrorT(1.7), 0);
});

test('conicT: 0 сверху, рост по часовой стрелке', () => {
  const b = core.keysBounds(PLUS);
  const tN = core.conicT(PLUS[0], b);
  const tE = core.conicT(PLUS[1], b);
  const tS = core.conicT(PLUS[2], b);
  const tW = core.conicT(PLUS[3], b);
  assert.ok(tN >= 0 && tN <= 1, 'tN=' + tN);
  assert.ok(tN < 0.02, 'верх почти 0, tN=' + tN);
  assert.ok(tE > 0.2 && tE < 0.3, 'tE=' + tE);
  assert.ok(tS > 0.45 && tS < 0.55, 'tS=' + tS);
  assert.ok(tW > 0.7 && tW < 0.8, 'tW=' + tW);
  assert.ok(tN < tE && tE < tS && tS < tW);
});

test('gradientCss: linear, conic, radial, mirror', () => {
  const lin = core.gradientCss({ stops: STOPS, angle: 90 });
  assert.ok(lin.startsWith('linear-gradient(90deg,'), lin);
  const con = core.gradientCss({ stops: STOPS, angle: 45, conic: true });
  assert.ok(con.startsWith('conic-gradient(from 45deg at 50% 50%,'), con);
  const rad = core.gradientCss({ stops: STOPS, angle: 90, radial: true });
  assert.ok(rad.startsWith('radial-gradient(circle at 50% 50%,'), rad);
  const mir = core.gradientCss({ stops: STOPS, angle: 0, mirror: true });
  assert.ok(mir.includes('#000000 0%'), mir);
  assert.ok(mir.includes('#ffffff 50%'), mir);
  assert.ok(mir.includes('#000000 100%'), mir);
});

test('computeMap: конический градиент', () => {
  const m = core.computeMap(PLUS, {
    stops: STOPS, angle: 0, radial: false, conic: true,
    brightness: 1, target: 'all', selected: [],
  }, {});
  assert.strictEqual(m[1], '#000000'); // север: t=0
  assert.strictEqual(m[3], '#808080'); // юг: t=0.5
});

test('computeMap: зеркальный градиент', () => {
  const m0 = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false,
    brightness: 1, target: 'all', selected: [],
  }, {});
  const mm = core.computeMap(KEYS, {
    stops: STOPS, angle: 0, radial: false, mirror: true,
    brightness: 1, target: 'all', selected: [],
  }, {});
  assert.notStrictEqual(mm[1], m0[1]); // зеркаление меняет крайние клавиши
  assert.strictEqual(mm[10], '#ffffff'); // пробел: t=0.5 -> зеркал. 1 -> белый
});

test('normalizeLayers: нормализация, id/имя, маска, умолчания', () => {
  const ls = core.normalizeLayers([{
    stops: [{ pos: 5, color: '#ff0000' }, { pos: -1, color: 'bad' }],
    mask: [3, 'x', 4, 3],
    angle: '45',
    brightness: 2,
    visible: 0,
  }], 1);
  assert.strictEqual(ls.length, 1);
  assert.strictEqual(ls[0].name, 'Слой 2');
  assert.ok(typeof ls[0].id === 'string' && ls[0].id);
  assert.strictEqual(ls[0].stops.length, 1); // невалидный цвет отброшен
  assert.deepStrictEqual(ls[0].mask, [3, 4]);
  assert.strictEqual(ls[0].angle, 45);
  assert.strictEqual(ls[0].brightness, 1);
  assert.strictEqual(ls[0].visible, false);
  const def = core.normalizeLayers([{}])[0];
  assert.strictEqual(def.visible, true);
  assert.strictEqual(def.name, 'Слой 1');
  assert.deepStrictEqual(def.mask, []);
  assert.deepStrictEqual(core.normalizeLayers('nope'), []);
  assert.deepStrictEqual(core.normalizeLayers(null), []);
});

test('computeLayersMap: перекрытие, порядок, скрытие, яркость, сохранение базы', () => {
  const base = { 1: '#112233' };
  const layers = [
    { name: 'Зона', stops: STOPS, angle: 0, mask: [3, 4, 5] },
    { name: 'Акцент', stops: [{ pos: 0, color: '#ff0000' }, { pos: 1, color: '#ff0000' }], mask: [4] },
  ];
  const map = core.computeLayersMap(KEYS, layers, base);
  assert.strictEqual(map[1], '#112233'); // база сохранена
  assert.strictEqual(map[4], '#ff0000'); // верхний слой перекрывает
  assert.notStrictEqual(map[3], '#112233'); // пересчитан градиентом зоны
  assert.ok(/^#[0-9a-f]{6}$/.test(map[5]));
  assert.strictEqual(map[6], undefined); // вне масок не тронут
  assert.strictEqual(map[99], undefined);

  // скрытый слой не участвует
  const hidden = core.computeLayersMap(KEYS, [
    { stops: STOPS, angle: 0, mask: [3, 4, 5], visible: false },
    { stops: [{ pos: 0, color: '#ff0000' }, { pos: 1, color: '#ff0000' }], mask: [4] },
  ], base);
  assert.strictEqual(hidden[3], undefined);
  assert.strictEqual(hidden[4], '#ff0000');

  // порядок: поздний в массиве перекрывает ранний
  const ordered = core.computeLayersMap(KEYS, [
    { stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: '#ffffff' }], mask: [4] },
    { stops: [{ pos: 0, color: '#000000' }, { pos: 1, color: '#000000' }], mask: [4] },
  ], {});
  assert.strictEqual(ordered[4], '#000000');

  // яркость слоя
  const dim = core.computeLayersMap(KEYS, [
    { stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: '#ffffff' }], mask: [5], brightness: 0.5 },
  ], {});
  assert.strictEqual(dim[5], '#808080');

  // маска вне раскладки не ломает расчёт
  const stray = core.computeLayersMap(KEYS, [
    { stops: STOPS, angle: 0, mask: [99] },
  ], { 1: '#101010' });
  assert.strictEqual(stray[1], '#101010');
  assert.strictEqual(Object.keys(stray).length, 1);

  // зеркальный слой
  const mir = core.computeLayersMap(KEYS, [
    { stops: STOPS, angle: 0, mask: [3, 4, 5], mirror: true },
  ], {});
  assert.strictEqual(mir[3], mir[5]); // симметричные точки
  assert.strictEqual(mir[4], '#ffffff'); // центр -> зеркал. 1
});

test('invertSelection: инверсия выделения', () => {
  assert.deepStrictEqual(core.invertSelection(KEYS, [1, 2, 3]), [4, 5, 6, 7, 8, 9, 10]);
  assert.deepStrictEqual(core.invertSelection(KEYS, []), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepStrictEqual(core.invertSelection(KEYS, KEYS.map((k) => k.id)), []);
  assert.deepStrictEqual(core.invertSelection([], [1]), []);
});

test('paletteFromPixels: медианный квантователь', () => {
  const flat = [0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255];
  assert.deepStrictEqual(core.paletteFromPixels(flat, 2), ['#000000', '#ffffff']);
  const obj = [{ r: 255, g: 0, b: 0 }, { r: 255, g: 0, b: 0 }, { r: 0, g: 0, b: 255 }];
  assert.deepStrictEqual(core.paletteFromPixels(obj, 2), ['#0000ff', '#ff0000']);
  assert.deepStrictEqual(core.paletteFromPixels([], 4), []);
  assert.deepStrictEqual(core.paletteFromPixels(flat, 0), ['#808080']); // один бакет — средний
  const many = core.paletteFromPixels(flat, 99);
  assert.ok(many.length <= 16);
  for (const c of many) assert.ok(/^#[0-9a-f]{6}$/.test(c), c);
});

test('sampleMapFromPixels: пространственная карта по фото', () => {
  /* 2×2: (0,0) красный, (1,0) зелёный, (0,1) синий, (1,1) жёлтый. */
  const pixels = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0];
  const bounds = { x0: 0, y0: 0, x1: 100, y1: 100 };
  const keys = [
    { id: 1, label: 'L', x: 0, y: 0, w: 40, h: 40 },
    { id: 2, label: 'R', x: 60, y: 0, w: 40, h: 40 },
    { id: 3, label: 'Out', x: 200, y: 500, w: 40, h: 40 },
  ];
  const map = core.sampleMapFromPixels(pixels, 2, 2, keys, bounds);
  assert.strictEqual(map[1], '#ff0000');
  assert.strictEqual(map[2], '#00ff00');
  assert.strictEqual(map[3], '#ffff00'); // вне границ — зажим к углу (жёлтый пиксель)
  assert.deepStrictEqual(core.sampleMapFromPixels(pixels, 2, 2, [], bounds), {});
  assert.deepStrictEqual(core.sampleMapFromPixels(pixels, 2, 2, keys, null), {});
});

test('serializeSnapshot/parseSnapshot: полный цикл', () => {
  const snap = core.serializeSnapshot({
    baseMap: { 1: '#000000', 2: '#ffffff' },
    params: {
      stops: STOPS, angle: 90, radial: false,
      brightness: 0.5, conic: true, mirror: false,
    },
    layers: [{ name: 'Акцент', stops: [{ pos: 0, color: '#ff0000' }], mask: [2], visible: false }],
    selected: new Set([2]),
    targetAll: false,
  });
  const json = JSON.parse(JSON.stringify(snap));
  assert.strictEqual(json.version, 1);
  assert.deepStrictEqual(json.selected, [2]);
  assert.strictEqual(json.params.conic, true);
  assert.strictEqual(json.targetAll, false);
  assert.ok(Array.isArray(json.layers) && json.layers.length === 1);
  assert.strictEqual(json.layers[0].visible, false);

  const keys = [{ id: 1 }, { id: 2 }];
  const back = core.parseSnapshot(json, keys);
  assert.ok(back.ok, JSON.stringify(back.errors));
  assert.strictEqual(back.data.map[1], '#000000');
  assert.strictEqual(back.data.map[2], '#ffffff');
  assert.strictEqual(back.data.params.angle, 90);
  assert.strictEqual(back.data.params.brightness, 0.5);
  assert.strictEqual(back.data.layers[0].name, 'Акцент');
  assert.deepStrictEqual(back.data.selected, [2]);
  assert.strictEqual(back.data.targetAll, false);

  /* неполная карта относительно раскладки */
  const incomplete = core.parseSnapshot({ map: { 1: '#000000' }, params: {}, layers: [] }, keys);
  assert.strictEqual(incomplete.ok, false);
  assert.ok(incomplete.errors.length > 0);

  /* мусор */
  assert.strictEqual(core.parseSnapshot(null).ok, false);
  assert.strictEqual(core.parseSnapshot([1]).ok, false);
  assert.strictEqual(core.parseSnapshot('nope').ok, false);
  assert.strictEqual(core.parseSnapshot({ map: { 1: 'red' } }).ok, false);
  assert.strictEqual(core.parseSnapshot({ map: { x: '#ffffff' } }).ok, false);
});
