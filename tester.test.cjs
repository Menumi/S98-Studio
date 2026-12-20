/* Тесты чистого ядра тестера клавиатуры. Запуск: node --test tester.test.cjs */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Tester = require('./tester.js');
const keys = require('./keys.json');

function fresh(dupMs) {
  const s = Tester.createSession(keys, dupMs !== undefined ? { dupMs } : {});
  s.start();
  return s;
}

test('codeMap покрывает все 96 физических клавиш, кроме Fn', () => {
  const hids = new Set(Object.values(Tester.codeMap));
  assert.equal(hids.size, Object.keys(Tester.codeMap).length, 'в таблице нет дубликатов');
  const mapped = new Set();
  for (const k of keys) {
    if (k.code === 175) {
      // Fn аппаратная: ни один event.code на неё не замыкается
      const hit = [...Object.entries(Tester.codeMap)].find(([, hid]) => hid === 175);
      assert.equal(hit, undefined, 'Fn не должен иметь event.code');
      continue;
    }
    const hit = [...Object.entries(Tester.codeMap)].find(([, hid]) => hid === k.code);
    assert.ok(hit, 'нет event.code для ' + k.label + ' (code ' + k.code + ')');
    mapped.add(k.code);
  }
  assert.equal(mapped.size, keys.length - 1);
  // все события из таблицы существуют на реальной клавиатуре S98
  for (const hid of hids) assert.ok(keys.some((k) => k.code === hid), 'лишний hid ' + hid);
});

test('учёт нажатий: счётчики, зажатые, уникальные', () => {
  const s = fresh();
  assert.equal(s.press('KeyA', 0), true);
  assert.equal(s.press('KeyB', 10), true);
  assert.equal(s.press('KeyC', 20), true);
  let st = s.stats();
  assert.equal(st.total, 3);
  assert.equal(st.unique, 3);
  assert.deepEqual(st.pressed, ['KeyA', 'KeyB', 'KeyC']);
  assert.deepEqual(st.perKey, { KeyA: 1, KeyB: 1, KeyC: 1 });
  assert.equal(s.release('KeyB', 30), true);
  st = s.stats();
  assert.deepEqual(st.pressed, ['KeyA', 'KeyC']);
  assert.equal(st.unique, 3, 'уникальные не сбрасываются при отпускании');
  assert.equal(st.peak, 3);
});

test('повторное press уже зажатой клавиши игнорируется (повторы e.repeat)', () => {
  const s = fresh();
  assert.equal(s.press('KeyA', 0), true);
  assert.equal(s.press('KeyA', 5), false);
  assert.equal(s.press('KeyA', 40), false);
  const st = s.stats();
  assert.equal(st.total, 1);
  assert.deepEqual(st.perKey, { KeyA: 1 });
  assert.deepEqual(st.duplicates, []);
});

test('неизвестные event.code считаются отдельно, не портят статистику', () => {
  const s = fresh();
  assert.equal(s.press('MediaPlay', 0), false);
  assert.equal(s.press('KeyA', 10), true);
  assert.equal(s.press('Fn', 20), false, 'Fn не приходит как обычное событие');
  const st = s.stats();
  assert.equal(st.total, 1);
  assert.equal(st.unknown, 2);
  assert.deepEqual(st.perKey, { KeyA: 1 });
  assert.equal(s.release('MediaPlay', 30), false);
});

test('пик одновременных удержаний не уменьшается', () => {
  const s = fresh();
  s.press('ShiftLeft', 0);
  s.press('KeyW', 10);
  s.press('KeyA', 20);
  assert.equal(s.stats().peak, 3);
  s.release('ShiftLeft', 30);
  s.release('KeyA', 35);
  s.press('KeyD', 40);
  const st = s.stats();
  assert.equal(st.peak, 3);
  assert.equal(st.pressed.length, 2);
});

test('средний интервал между нажатиями', () => {
  const s = fresh();
  s.press('KeyA', 0);
  assert.equal(s.stats().avgInterval, null);
  s.press('KeyB', 100);
  s.press('KeyC', 300);
  assert.equal(s.stats().avgInterval, 150);
  assert.equal(s.stats().lastKey, 'KeyC');
});

test('подозрительные дубли: быстрый повтор той же клавиши, повторы игнорируются', () => {
  const s = fresh({ dupMs: 100 });
  s.press('KeyA', 0);
  s.release('KeyA', 15);
  assert.equal(s.press('KeyA', 60), true, 'дребезг: второй тап через 60 мс');
  let st = s.stats();
  assert.equal(st.duplicates.length, 1);
  assert.equal(st.duplicates[0].code, 'KeyA');
  assert.equal(st.duplicates[0].gap, 60);
  s.press('KeyB', 80);
  assert.equal(s.stats().duplicates.length, 1, 'другая клавиша — не дубль');
  s.release('KeyA', 90);
  assert.equal(s.press('KeyA', 400), true);
  assert.equal(s.stats().duplicates.length, 1, 'пауза 340 мс — не дубль');
  // удержание с повторами: press уже зажатой — не дубль и не нажатие
  assert.equal(s.press('KeyA', 405), false);
  assert.equal(s.stats().duplicates.length, 1);
  // первый тап клавиши вообще не может быть дублем
  const n = fresh();
  n.press('Numpad5', 0);
  n.press('Numpad5', 10);
  assert.deepEqual(n.stats().duplicates, []);
  assert.equal(n.stats().total, 1);
});

test('старт/стоп: без запуска ничего не считается, стоп отпускает зажатые', () => {
  const s = Tester.createSession(keys);
  assert.equal(s.stats().running, false);
  assert.equal(s.press('KeyA', 0), false);
  s.start();
  assert.equal(s.press('KeyA', 10), true);
  s.press('KeyB', 20);
  s.stop();
  const st = s.stats();
  assert.equal(st.running, false);
  assert.deepEqual(st.pressed, []);
  assert.equal(st.total, 2, 'ранее учтённое не теряется');
  assert.equal(st.peak, 2);
  assert.equal(s.press('KeyC', 30), false);
  assert.equal(s.stats().total, 2);
});

test('reset очищает статистику, не останавливая тест', () => {
  const s = fresh();
  s.press('KeyA', 0);
  s.press('KeyA', 50);
  s.release('KeyA', 55);
  s.reset();
  const st = s.stats();
  assert.equal(st.running, true);
  assert.equal(st.total, 0);
  assert.equal(st.unique, 0);
  assert.equal(st.peak, 0);
  assert.equal(st.unknown, 0);
  assert.deepEqual(st.perKey, {});
  assert.deepEqual(st.pressed, []);
  assert.deepEqual(st.duplicates, []);
  assert.equal(st.avgInterval, null);
  assert.equal(s.press('KeyB', 60), true, 'после сброса тест продолжает работать');
});

test('releaseAll (blur/leave) отпускает зажатые, статистика сохраняется', () => {
  const s = fresh();
  s.press('KeyA', 0);
  s.press('KeyB', 10);
  s.releaseAll();
  const st = s.stats();
  assert.deepEqual(st.pressed, []);
  assert.equal(st.total, 2);
  assert.equal(st.peak, 2);
});

test('накладка «/», «-», «.» и Enter основной/цифровой — разные клавиши', () => {
  const s = fresh();
  s.press('Slash', 0);
  s.press('NumpadDivide', 10);
  s.press('Minus', 20);
  s.press('NumpadSubtract', 30);
  s.press('Enter', 40);
  s.press('NumpadEnter', 50);
  const st = s.stats();
  assert.equal(st.unique, 6);
  assert.equal(st.peak, 6);
});

test('статистика JSON-безопасна и не содержит последовательностей ввода', () => {
  const s = fresh();
  s.press('KeyH', 0);
  s.press('KeyI', 100);
  const st = JSON.parse(JSON.stringify(s.stats()));
  assert.deepEqual(st, s.stats());
  const dump = JSON.stringify(s.stats());
  assert.ok(!dump.includes('KeyIKey'), 'никаких строк ввода');
  for (const key of Object.keys(st)) assert.equal(typeof key, 'string');
});

test('метки клавиш для UI: у каждой клавиши есть подпись', () => {
  const labels = Tester.keyLabels(keys);
  assert.equal(Object.keys(labels).length, keys.length);
  for (const k of keys) assert.equal(typeof labels[k.id], 'string');
});
