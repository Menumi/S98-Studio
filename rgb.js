/* S98 Studio — RGB подсветка: чистое ядро (без DOM) + UI (mountRgb).
   Зависимостей нет. Экспорт: module.exports = RgbCore (для node --test),
   window.RgbCore и window.mountRgb(root) — для оболочки. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* ЧИСТОЕ ЯДРО                                                         */
  /* ------------------------------------------------------------------ */

  function clamp01(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function clamp255(v) {
    v = Math.round(Number(v));
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    var m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(r, g, b) {
    return (
      '#' +
      ((1 << 24) | (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b))
        .toString(16)
        .slice(1)
    );
  }

  function mixRgb(a, b, t) {
    t = clamp01(t);
    return {
      r: Math.round(a.r + (b.r - a.r) * t),
      g: Math.round(a.g + (b.g - a.g) * t),
      b: Math.round(a.b + (b.b - a.b) * t),
    };
  }

  /* stops: [{pos:0..1, color:'#rrggbb'}] -> отсортированная копия */
  function normalizeStops(stops) {
    if (!Array.isArray(stops)) return [];
    var out = [];
    for (var i = 0; i < stops.length; i++) {
      var s = stops[i];
      var rgb = hexToRgb(s && s.color);
      if (!rgb) continue;
      out.push({ pos: clamp01(s.pos), color: rgbToHex(rgb.r, rgb.g, rgb.b) });
    }
    if (out.length === 0) out.push({ pos: 0, color: '#000000' });
    out.sort(function (a, b) { return a.pos - b.pos; });
    return out;
  }

  /* Цвет градиента в точке t (0..1) по стопам. */
  function colorAtStops(stops, t) {
    var s = normalizeStops(stops);
    t = clamp01(t);
    if (s.length === 1) return s[0].color;
    if (t <= s[0].pos) return s[0].color;
    if (t >= s[s.length - 1].pos) return s[s.length - 1].color;
    for (var i = 1; i < s.length; i++) {
      if (t <= s[i].pos) {
        var a = s[i - 1], b = s[i];
        var span = b.pos - a.pos;
        var k = span <= 0 ? 1 : (t - a.pos) / span;
        var c = mixRgb(hexToRgb(a.color), hexToRgb(b.color), k);
        return rgbToHex(c.r, c.g, c.b);
      }
    }
    return s[s.length - 1].color;
  }

  function applyBrightness(hex, factor) {
    var rgb = hexToRgb(hex);
    if (!rgb) return '#000000';
    var f = clamp01(factor == null ? 1 : factor);
    return rgbToHex(rgb.r * f, rgb.g * f, rgb.b * f);
  }

  /* Расширенная рамка клавиши: ширина +8, высота +5 (кепки/зазор 10px). */
  function keyBox(k) {
    return { x: k.x, y: k.y, w: k.w + 8, h: k.h + 5 };
  }

  /* Габариты набора клавиш (по расширенным рамкам). */
  function keysBounds(keys) {
    var b = null;
    for (var i = 0; i < keys.length; i++) {
      var k = keyBox(keys[i]);
      if (!b) b = { x0: k.x, y0: k.y, x1: k.x + k.w, y1: k.y + k.h };
      else {
        if (k.x < b.x0) b.x0 = k.x;
        if (k.y < b.y0) b.y0 = k.y;
        if (k.x + k.w > b.x1) b.x1 = k.x + k.w;
        if (k.y + k.h > b.y1) b.y1 = k.y + k.h;
      }
    }
    return b;
  }

  /* t (0..1) центра клавиши на градиенте: линейный под углом или радиальный. */
  function keyT(key, bounds, angleDeg, radial) {
    var k = keyBox(key);
    var cx = k.x + k.w / 2, cy = k.y + k.h / 2;
    if (radial) {
      var ccx = (bounds.x0 + bounds.x1) / 2;
      var ccy = (bounds.y0 + bounds.y1) / 2;
      var corners = [
        [bounds.x0, bounds.y0], [bounds.x1, bounds.y0],
        [bounds.x0, bounds.y1], [bounds.x1, bounds.y1],
      ];
      var maxD = 0;
      for (var i = 0; i < corners.length; i++) {
        var d = Math.hypot(corners[i][0] - ccx, corners[i][1] - ccy);
        if (d > maxD) maxD = d;
      }
      var dist = Math.hypot(cx - ccx, cy - ccy);
      return maxD <= 0 ? 0 : clamp01(dist / maxD);
    }
    var a = (Number(angleDeg) || 0) * Math.PI / 180;
    var dx = Math.cos(a), dy = Math.sin(a);
    var projs = [
      bounds.x0 * dx + bounds.y0 * dy,
      bounds.x1 * dx + bounds.y0 * dy,
      bounds.x0 * dx + bounds.y1 * dy,
      bounds.x1 * dx + bounds.y1 * dy,
    ];
    var mn = Math.min.apply(null, projs);
    var mx = Math.max.apply(null, projs);
    var p = cx * dx + cy * dy;
    return mx - mn <= 0 ? 0 : clamp01((p - mn) / (mx - mn));
  }

  /* CSS-градиент для панели предпросмотра. */
  function stopsToCss(stops, angleDeg, radial) {
    var s = normalizeStops(stops);
    var parts = [];
    for (var i = 0; i < s.length; i++) {
      parts.push(s[i].color + ' ' + Math.round(s[i].pos * 100) + '%');
    }
    if (radial) return 'radial-gradient(circle at 50% 50%, ' + parts.join(', ') + ')';
    return 'linear-gradient(' + (Number(angleDeg) || 0) + 'deg, ' + parts.join(', ') + ')';
  }

  var GROUP_DEFS = [
    { key: 'wasd', test: /^[wasdцуфыв]$/i },
    { key: 'digits', test: /^\d$/ },
    { key: 'fnrow', test: /^F\d{1,2}$/i },
  ];

  /* Группы клавиш: { wasd:[id], digits:[id], fnrow:[id], all:[id] } */
  function groupKeys(keys) {
    var res = { wasd: [], digits: [], fnrow: [], all: [] };
    if (!Array.isArray(keys)) return res;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!k || typeof k.id !== 'number') continue;
      res.all.push(k.id);
      var label = String(k.label == null ? '' : k.label).trim();
      for (var j = 0; j < GROUP_DEFS.length; j++) {
        if (GROUP_DEFS[j].test.test(label)) res[GROUP_DEFS[j].key].push(k.id);
      }
    }
    return res;
  }

  /*
   * params = {
   *   stops:[{pos,color}], angle:deg, radial:bool, brightness:0..1,
   *   target:'all'|'selected', selected:[id]
   * }
   * baseMap: {id:'#hex'} — цвета вне области применения сохраняются.
   * Возвращает НОВЫЙ map.
   */
  function computeMap(keys, params, baseMap) {
    var map = {};
    var base = baseMap || {};
    var target = params && params.target === 'selected' ? 'selected' : 'all';
    var sel = null;
    if (target === 'selected') {
      sel = new Set(Array.isArray(params.selected) ? params.selected : []);
    }
    var list = [];
    if (Array.isArray(keys)) {
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (!k || typeof k.id !== 'number') continue;
        if (target === 'selected' && !sel.has(k.id)) continue;
        list.push(k);
      }
    }
    for (var id in base) {
      if (Object.prototype.hasOwnProperty.call(base, id)) map[id] = base[id];
    }
    if (!list.length) return map;
    var bounds = keysBounds(list);
    var stops = (params && params.stops) || [{ pos: 0, color: '#000000' }];
    var angle = params ? params.angle : 0;
    var radial = !!(params && params.radial);
    var conic = !!(params && params.conic);
    var mirrored = !!(params && params.mirror);
    var brightness = params ? params.brightness : 1;
    for (var j = 0; j < list.length; j++) {
      var t = conic ? conicT(list[j], bounds) : keyT(list[j], bounds, angle, radial);
      if (mirrored) t = mirrorT(t);
      map[list[j].id] = applyBrightness(colorAtStops(stops, t), brightness);
    }
    return map;
  }

  /* Слои: [{name, stops, angle, radial, conic, mirror, brightness, mask:[id], visible}].
     Накладываются в порядке массива: поздний перекрывает ранний. Цвета клавиш
     вне масок (и в baseMap) сохраняются как есть. */
  function normalizeLayers(layers, startIndex) {
    var out = [];
    if (!Array.isArray(layers)) return out;
    var base = Number(startIndex) || 0;
    for (var i = 0; i < layers.length; i++) {
      var L = layers[i];
      if (!L || typeof L !== 'object') continue;
      var mask = [];
      if (Array.isArray(L.mask)) {
        for (var j = 0; j < L.mask.length; j++) {
          var id = Number(L.mask[j]);
          if (Number.isInteger(id) && id >= 1 && mask.indexOf(id) < 0) mask.push(id);
        }
      }
      var n = base + i + 1;
      out.push({
        id: typeof L.id === 'string' && L.id ? L.id : 'layer' + n,
        name: typeof L.name === 'string' && L.name.trim() ? L.name.trim() : 'Слой ' + n,
        stops: normalizeStops(L.stops),
        angle: Number(L.angle) || 0,
        radial: !!L.radial,
        conic: !!L.conic,
        mirror: !!L.mirror,
        brightness: clamp01(L.brightness == null ? 1 : L.brightness),
        mask: mask,
        visible: L.visible == null ? true : !!L.visible,
      });
    }
    return out;
  }

  function computeLayersMap(keys, layers, baseMap) {
    var map = {};
    var base = baseMap || {};
    for (var id in base) {
      if (Object.prototype.hasOwnProperty.call(base, id)) map[id] = base[id];
    }
    if (!Array.isArray(keys)) return map;
    var norm = normalizeLayers(layers);
    for (var li = 0; li < norm.length; li++) {
      var L = norm[li];
      if (!L.visible || !L.mask.length) continue;
      var maskKeys = [];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k && typeof k.id === 'number' && L.mask.indexOf(k.id) >= 0) maskKeys.push(k);
      }
      if (!maskKeys.length) continue;
      var bounds = keysBounds(maskKeys);
      for (var m = 0; m < maskKeys.length; m++) {
        var kk = maskKeys[m];
        var t = L.conic ? conicT(kk, bounds) : keyT(kk, bounds, L.angle, L.radial);
        if (L.mirror) t = mirrorT(t);
        map[kk.id] = applyBrightness(colorAtStops(L.stops, t), L.brightness);
      }
    }
    return map;
  }

  /* Инверсия выделения: все клавиши раскладки, не входящие в selected. */
  function invertSelection(keys, selected) {
    var sel = new Set(Array.isArray(selected) ? selected : []);
    var out = [];
    if (!Array.isArray(keys)) return out;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k && typeof k.id === 'number' && !sel.has(k.id)) out.push(k.id);
    }
    return out;
  }

  /* Палитра из пикселей (медианный квантователь). pixels: плоский массив
     [r,g,b,...] или массив {r,g,b}. Возвращает до count hex-цветов,
     отсортированных по яркости. */
  function paletteFromPixels(pixels, count) {
    var c = Number(count);
    if (!isFinite(c)) c = 6;
    count = Math.max(1, Math.min(16, Math.round(c)));
    var pts = [];
    if (Array.isArray(pixels)) {
      if (pixels.length && typeof pixels[0] === 'object' && pixels[0] !== null) {
        for (var i = 0; i < pixels.length; i++) {
          var p = pixels[i];
          if (p && typeof p.r === 'number') pts.push({ r: p.r, g: p.g, b: p.b });
        }
      } else {
        for (var j = 0; j + 2 < pixels.length; j += 3) {
          pts.push({ r: pixels[j], g: pixels[j + 1], b: pixels[j + 2] });
        }
      }
    }
    if (!pts.length) return [];
    if (pts.length > 8192) {
      var step = Math.ceil(pts.length / 8192);
      var sub = [];
      for (var s = 0; s < pts.length; s += step) sub.push(pts[s]);
      pts = sub;
    }
    var buckets = [pts];
    var chans = ['r', 'g', 'b'];
    while (buckets.length < count) {
      var bi = -1, best = -1, bestChan = 'r';
      for (var b = 0; b < buckets.length; b++) {
        var bk = buckets[b];
        if (bk.length < 2) continue;
        for (var c = 0; c < 3; c++) {
          var ch = chans[c], mn = Infinity, mx = -Infinity;
          for (var q = 0; q < bk.length; q++) {
            var v = bk[q][ch];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
          if (mx - mn > best) { best = mx - mn; bi = b; bestChan = ch; }
        }
      }
      if (bi < 0) break;
      var target = buckets[bi].slice().sort(function (a, b2) { return a[bestChan] - b2[bestChan]; });
      var mid = target.length >> 1;
      buckets.splice(bi, 1, target.slice(0, mid), target.slice(mid));
    }
    var out = buckets.map(function (bk) {
      var r = 0, g = 0, b3 = 0;
      for (var q = 0; q < bk.length; q++) { r += bk[q].r; g += bk[q].g; b3 += bk[q].b; }
      return rgbToHex(r / bk.length, g / bk.length, b3 / bk.length);
    });
    out.sort(function (a, b4) { return luminance(a) - luminance(b4); });
    return out;
  }

  /* Пространственная карта: цвет каждого пикселя фото в точке центра клавиши.
     pixels: плоский [r,g,b,...] размера width*height*3, bounds — рамки раскладки. */
  function sampleMapFromPixels(pixels, width, height, keys, bounds) {
    var map = {};
    width = Math.max(1, Math.round(Number(width) || 1));
    height = Math.max(1, Math.round(Number(height) || 1));
    if (!Array.isArray(pixels) || !Array.isArray(keys) || !bounds || typeof bounds !== 'object') return map;
    var bw = bounds.x1 - bounds.x0;
    var bh = bounds.y1 - bounds.y0;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!k || typeof k.id !== 'number') continue;
      var kb = keyBox(k);
      var cx = kb.x + kb.w / 2, cy = kb.y + kb.h / 2;
      var px = bw > 0 ? clamp01((cx - bounds.x0) / bw) : 0;
      var py = bh > 0 ? clamp01((cy - bounds.y0) / bh) : 0;
      var xi = Math.max(0, Math.min(width - 1, Math.round(px * (width - 1))));
      var yi = Math.max(0, Math.min(height - 1, Math.round(py * (height - 1))));
      var off = (yi * width + xi) * 3;
      if (off + 2 < pixels.length) map[k.id] = rgbToHex(pixels[off], pixels[off + 1], pixels[off + 2]);
    }
    return map;
  }

  /* JSON-безопасный снимок состояния редактора (полная карта цветов). */
  function serializeSnapshot(st) {
    st = st || {};
    var params = (st.params && typeof st.params === 'object') ? st.params : {};
    var selected = st.selected && typeof st.selected.has === 'function'
      ? Array.from(st.selected)
      : (Array.isArray(st.selected) ? st.selected.slice() : []);
    return {
      version: 1,
      map: Object.assign({}, st.baseMap || {}),
      params: {
        stops: normalizeStops(params.stops),
        angle: Number(params.angle) || 0,
        radial: !!params.radial,
        conic: !!params.conic,
        mirror: !!params.mirror,
        brightness: clamp01(params.brightness == null ? 1 : params.brightness),
      },
      layers: normalizeLayers(st.layers),
      selected: selected,
      targetAll: st.targetAll !== false,
    };
  }

  /* Разбор снимка: {ok, data:{map,params,layers,selected,targetAll}} или
     {ok:false, errors, map}. keys (опционально) — проверка полноты карты. */
  function parseSnapshot(obj, keys) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, errors: ['Снимок повреждён или имеет неверный формат'], map: {} };
    }
    var errors = [];
    var map = {};
    var src = obj.map;
    if (!src || typeof src !== 'object' || Array.isArray(src)) {
      errors.push('Снимок не содержит карты цветов');
    } else {
      for (var k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
        var id = Number(k);
        var v = src[k];
        if (!Number.isInteger(id) || id < 1) {
          errors.push('Клавиша «' + k + '»: некорректный номер');
          continue;
        }
        if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) {
          errors.push('Клавиша ' + k + ': некорректный цвет');
          continue;
        }
        map[id] = v.toLowerCase();
      }
    }
    if (Array.isArray(keys)) {
      for (var i = 0; i < keys.length; i++) {
        var kid = keys[i] && keys[i].id;
        if (typeof kid === 'number' && !(kid in map)) {
          errors.push('В снимке нет цвета клавиши ' + kid);
          break;
        }
      }
    }
    if (errors.length) return { ok: false, errors: errors, map: map };
    var selIn = obj.selected;
    var selected = selIn instanceof Set
      ? Array.from(selIn)
      : (Array.isArray(selIn) ? selIn.map(Number).filter(Number.isInteger) : []);
    var p = (obj.params && typeof obj.params === 'object') ? obj.params : {};
    return {
      ok: true,
      errors: [],
      data: {
        map: map,
        params: {
          stops: normalizeStops(p.stops),
          angle: Number(p.angle) || 0,
          radial: !!p.radial,
          conic: !!p.conic,
          mirror: !!p.mirror,
          brightness: clamp01(p.brightness == null ? 1 : p.brightness),
        },
        layers: normalizeLayers(obj.layers),
        selected: selected,
        targetAll: obj.targetAll !== false,
      },
    };
  }

  /* Валидация импортируемой схемы: {id:int>=1 -> '#rrggbb'}. */
  function validateScheme(obj) {
    var errors = [];
    var map = {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, map: {}, errors: ['Ожидается JSON-объект вида {"1":"#rrggbb", ...}'] };
    }
    for (var k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
      var id = Number(k);
      if (!Number.isInteger(id) || id < 1) {
        errors.push('Ключ «' + k + '» не является номером клавиши');
        continue;
      }
      var v = obj[k];
      if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) {
        errors.push('Клавиша ' + k + ': цвет «' + v + '» должен быть вида #rrggbb');
        continue;
      }
      map[id] = v.toLowerCase();
    }
    if (!Object.keys(map).length) errors.push('Схема не содержит ни одного корректного цвета');
    return { ok: errors.length === 0, map: map, errors: errors };
  }

  /* Зеркальное отражение t: треугольная волна (0..0.5 -> 0..1, 0.5..1 -> 1..0). */
  function mirrorT(t) {
    t = clamp01(t);
    return t < 0.5 ? t * 2 : 2 - t * 2;
  }

  /* Конический градиент: t по углу вокруг центра рамки (0 сверху, по часовой). */
  function conicT(key, bounds) {
    var k = keyBox(key);
    var cx = k.x + k.w / 2, cy = k.y + k.h / 2;
    var ccx = (bounds.x0 + bounds.x1) / 2;
    var ccy = (bounds.y0 + bounds.y1) / 2;
    var deg = Math.atan2(cx - ccx, ccy - cy) * 180 / Math.PI;
    return ((deg + 360) % 360) / 360;
  }

  /* Отражённые стопы для CSS-предпросмотра зеркального градиента. */
  function mirrorStopsList(stops) {
    var s = normalizeStops(stops);
    if (s.length < 2) return s.map(function (p) { return { pos: p.pos, color: p.color }; });
    var out = [];
    for (var i = 0; i < s.length; i++) out.push({ pos: s[i].pos * 0.5, color: s[i].color });
    for (var j = s.length - 1; j >= 0; j--) out.push({ pos: 1 - s[j].pos * 0.5, color: s[j].color });
    return out;
  }

  /* CSS-градиент по полным параметрам: {stops, angle, radial, conic, mirror}. */
  function gradientCss(params) {
    var p = params || {};
    var stops = p.mirror ? mirrorStopsList(p.stops) : normalizeStops(p.stops);
    var parts = [];
    for (var i = 0; i < stops.length; i++) {
      parts.push(stops[i].color + ' ' + Math.round(stops[i].pos * 100) + '%');
    }
    if (p.conic) return 'conic-gradient(from ' + (Number(p.angle) || 0) + 'deg at 50% 50%, ' + parts.join(', ') + ')';
    if (p.radial) return 'radial-gradient(circle at 50% 50%, ' + parts.join(', ') + ')';
    return 'linear-gradient(' + (Number(p.angle) || 0) + 'deg, ' + parts.join(', ') + ')';
  }

  function luminance(hex) {
    var c = hexToRgb(hex);
    if (!c) return 0;
    return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  }

  var RgbCore = {
    clamp01: clamp01,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    mixRgb: mixRgb,
    normalizeStops: normalizeStops,
    colorAtStops: colorAtStops,
    applyBrightness: applyBrightness,
    keyBox: keyBox,
    keysBounds: keysBounds,
    keyT: keyT,
    conicT: conicT,
    mirrorT: mirrorT,
    gradientCss: gradientCss,
    stopsToCss: stopsToCss,
    groupKeys: groupKeys,
    computeMap: computeMap,
    normalizeLayers: normalizeLayers,
    computeLayersMap: computeLayersMap,
    invertSelection: invertSelection,
    paletteFromPixels: paletteFromPixels,
    sampleMapFromPixels: sampleMapFromPixels,
    serializeSnapshot: serializeSnapshot,
    parseSnapshot: parseSnapshot,
    validateScheme: validateScheme,
    luminance: luminance,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = RgbCore;
  if (typeof window === 'undefined') return; // дальше — только DOM

  /* ------------------------------------------------------------------ */
  /* UI                                                                  */
  /* ------------------------------------------------------------------ */

  var PRESETS = [
    { name: 'Мята', stops: [{ pos: 0, color: '#0e3b2e' }, { pos: 0.45, color: '#2fbf8f' }, { pos: 1, color: '#8af0c9' }], angle: 90, radial: false },
    { name: 'Океан', stops: [{ pos: 0, color: '#0b2545' }, { pos: 0.5, color: '#1d6fa5' }, { pos: 1, color: '#7fd8ff' }], angle: 45, radial: false },
    { name: 'Закат', stops: [{ pos: 0, color: '#2b0a3d' }, { pos: 0.55, color: '#c2337b' }, { pos: 1, color: '#ff9e6d' }], angle: 60, radial: false },
    { name: 'Пламя', stops: [{ pos: 0, color: '#3d0a0a' }, { pos: 0.5, color: '#e04a1a' }, { pos: 1, color: '#ffd166' }], angle: 90, radial: true },
    { name: 'Лёд', stops: [{ pos: 0, color: '#101826' }, { pos: 0.5, color: '#3a5a8c' }, { pos: 1, color: '#cfe6ff' }], angle: 120, radial: false },
    { name: 'Пурпур', stops: [{ pos: 0, color: '#16072e' }, { pos: 0.5, color: '#6a2fbf' }, { pos: 1, color: '#d9b0ff' }], angle: 30, radial: false },
    { name: 'Неон', stops: [{ pos: 0, color: '#07100b' }, { pos: 0.6, color: '#0e8a5f' }, { pos: 1, color: '#3dffb0' }], angle: 135, radial: false },
  ];

  const classicCount = PRESETS.length;
  // Hold each end over whole keys, not just the corners of the keyboard.
  const duos = [
    ['Синтвейв', '#00eaff', '#ff168b', 0],
    ['Полярис', '#6633ff', '#00ff9a', 28],
    ['Манго', '#ff2973', '#ffdb00', 325],
    ['Лагуна', '#0045ff', '#13ff9d', 345],
    ['Сакура', '#ff82ae', '#7420ff', 0, 'mirror'],
    ['Искра', '#ffb600', '#ff144d', 0, 'radial'],
    ['Кобальт', '#153bff', '#ff7021', 17],
    ['Лайм', '#c4ff00', '#009aff', 50],
    ['Плазма', '#ff134a', '#5a18ff', 340],
    ['Аркада', '#f800ff', '#54ff24', 0],
    ['Комета', '#00faff', '#5120ff', 0, 'radial'],
    ['Карнавал', '#9125ff', '#ffcd20', 0, 'mirror']
  ];
  for(const [name,a,b,angle,shape] of duos){
    PRESETS.push({name,angle,radial:shape==='radial',mirror:shape==='mirror',
      stops:[{pos:0.19,color:a},{pos:0.81,color:b}]});
  }

  var OFF_BG = '#15181c';

  function toast(text) {
    if (typeof window.toast === 'function') window.toast(text);
    else console.log('[rgb] ' + text);
  }

  /* Событие редактирования для родителя (он делает дебаунс). */
  function emitEdit() {
    try { window.dispatchEvent(new Event('studio-edit')); } catch (err) { /* noop */ }
  }

  function mountRgb(root) {
    if (!root) return;
    var keys = Array.isArray(window.KEYS) ? window.KEYS : [];
    var maxId = 0;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] && keys[i].id > maxId) maxId = keys[i].id;
    }

    var state = {
      baseMap: {},           // зафиксированные цвета {id:'#hex'}
      dirty: false,          // параметры градиента изменены, не применены
      selected: new Set(),
      mode: 'select',        // 'select' | 'brush'
      brush: '#8af0c9',
      targetAll: true,
      params: {
        stops: PRESETS[0].stops.map(function (s) { return { pos: s.pos, color: s.color }; }),
        angle: PRESETS[0].angle,
        radial: PRESETS[0].radial,
        conic: false,
        mirror: false,
        brightness: 1,
      },
      undo: [],
      redo: [],
      layers: [],            // слои градиента: {name,stops,angle,...,mask,visible}
    };

    /* ---------- вспомогательные DOM ---------- */
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    function row(cls) { return el('div', 'row ' + (cls || '')); }
    function eyebrow(text) { return el('div', 'eyebrow', text); }
    function button(label, cls) { var b = el('button', cls || '', label); b.type = 'button'; return b; }

    /* ---------- каркас ---------- */
    var wrap = el('div', 'rgb-editor');
    var left = el('div', 'rgb-controls panel');
    var right = el('div', 'rgb-board');

    var title = el('div', 'rgb-title', 'Подсветка клавиатуры');
    left.appendChild(title);

    /* --- пресеты --- */
    left.appendChild(eyebrow('Пресет'));
    var presetSel = el('select', 'rgb-preset');
    for (var p = 0; p < PRESETS.length; p++) {
      var opt = el('option', '', PRESETS[p].name);
      opt.value = String(p);
      presetSel.appendChild(opt);
    }
    var presetRow = row('rgb-preset-row');
    presetRow.appendChild(presetSel);
    left.appendChild(presetRow);

    /* --- галерея миниатюр --- */
    const groups = el('div','rgb-groups');
    groups.setAttribute('role','group');groups.setAttribute('aria-label','Подборка градиентов');
    let category='duo', appliedPreset=presetSel.value;
    const presetGroup=value=>value.startsWith('user:')?'mine':Number(value)<classicCount?'classic':'duo';
    for(const [id,title] of [['duo','Дуэты'],['classic','Классика'],['mine','Мои']]){
      const tab=button(title,'rgb-group');tab.dataset.gallery=id;
      tab.onclick=()=>{category=id;renderGallery()};groups.appendChild(tab);
    }
    left.appendChild(groups);
    var gallery = el('div', 'rgb-gallery');
    left.appendChild(gallery);
    function applyPreset(pr) {
      if (!pr) return;
      pushUndo();
      original = pr.map || null;
      referenceBrightness = 1;
      state.params.brightness = 1;
      state.params.stops = pr.stops.map(function (s) { return { pos: s.pos, color: s.color }; });
      state.params.angle = pr.angle;
      state.params.radial = pr.radial;
      state.params.conic = !!pr.conic;
      state.params.mirror = !!pr.mirror;
      syncControls();
      onParamsChanged(true);
    }
    function renderGallery() {
      var personal = [];
      try {
        if (window.studioUI && typeof window.studioUI.presets === 'function') {
          var list = window.studioUI.presets();
          if (Array.isArray(list)) personal = list.filter(function (x) { return x && x.name; });
        }
      } catch (err) { /* нет библиотеки — только встроенные пресеты */ }
      gallery.textContent = '';
      var items = PRESETS.concat(personal);
      if(category==='mine'&&!personal.length)category='duo';
      for(const tab of groups.children){
        tab.setAttribute('aria-pressed',String(tab.dataset.gallery===category));
        tab.disabled=tab.dataset.gallery==='mine'&&!personal.length;
      }
      gallery.scrollTop=0;
      items.forEach(function (item, idx) {
        if(category!==(idx<classicCount?'classic':idx<PRESETS.length?'duo':'mine'))return;
        var b = button('', 'rgb-gallery-item');
        b.type = 'button';
        b.title = item.name;
        b.dataset.idx = String(idx);
        var thumb = el('div', 'rgb-thumb');
        b.dataset.value=idx<PRESETS.length?String(idx):'user:'+item.name;
        b.setAttribute('aria-pressed',String(b.dataset.value===presetSel.value));
        var p = {...(item.params||item)};
        if(!p.radial&&!p.conic)p.angle=((p.angle||0)+90)%360;
        if (!p.stops) p.stops = item.stops;
        thumb.style.background = RgbCore.gradientCss(p);
        b.appendChild(thumb);
        b.appendChild(el('span', 'rgb-thumb-name', item.name));
        b.addEventListener('click', function () {
          presetSel.value=idx<PRESETS.length?String(idx):'user:'+item.name;
          presetSel.dispatchEvent(new Event('change'));
        });
        gallery.appendChild(b);
      });
    }
    function markPreset(){
      for(const card of gallery.children){
        const active=card.dataset.value===presetSel.value;
        card.setAttribute('aria-pressed',String(active));
        if(active && gallery.clientHeight){
          const top=card.getBoundingClientRect().top-gallery.getBoundingClientRect().top;
          if(top<0||top+card.offsetHeight>gallery.clientHeight)gallery.scrollTop+=top;
        }
      }
    }
    window.addEventListener('presets-updated',()=>{
      appliedPreset=presetSel.value;
      if(appliedPreset.startsWith('user:'))category='mine';
      renderGallery();markPreset();
    });

    const savePreset=button('Сохранить в пресеты'),delPreset=button('Удалить');
    savePreset.id='save-preset';delPreset.id='delete-preset';delPreset.hidden=true;
    const libraryRow=row('rgb-actions');libraryRow.append(savePreset,delPreset);left.append(libraryRow);

    /* --- градиент --- */
    left.appendChild(eyebrow('Градиент'));
    var preview = el('div', 'rgb-preview');
    left.appendChild(preview);

    var stopsBox = el('div', 'rgb-stops');
    left.appendChild(stopsBox);

    var addStopBtn = button('Добавить цвет', 'rgb-small');
    var stopsRow = row('rgb-gap');
    stopsRow.appendChild(addStopBtn);
    left.appendChild(stopsRow);

    var angleLabel = el('div', 'rgb-inline muted', 'Угол: 90°');
    var angle = el('input');
    angle.type = 'range'; angle.min = '0'; angle.max = '359'; angle.step = '1';
    var angleRow = row('rgb-gap');
    angleRow.appendChild(angle);
    angleRow.appendChild(angleLabel);
    left.appendChild(angleRow);

    var dirGrid = el('div', 'rgb-dir-grid');
    [0, 45, 90, 135, 180, 225, 270, 315].forEach(function (a) {
      var b = button(a + '°', 'rgb-small rgb-dir');
      b.dataset.angle = String(a);
      dirGrid.appendChild(b);
    });
    left.appendChild(dirGrid);

    var radialWrap = el('label', 'rgb-check');
    var radial = el('input');
    radial.type = 'checkbox';
    radialWrap.appendChild(radial);
    radialWrap.appendChild(el('span', '', 'Радиальный'));
    left.appendChild(radialWrap);

    /* --- форма градиента: конический и зеркальный (свёрнутый блок) --- */
    var foldForm = el('details', 'rgb-fold');
    foldForm.appendChild(el('summary', '', 'Форма градиента'));
    var conicWrap = el('label', 'rgb-check');
    var conic = el('input');
    conic.type = 'checkbox';
    conicWrap.appendChild(conic);
    conicWrap.appendChild(el('span', '', 'Конический'));
    var mirrorWrap = el('label', 'rgb-check');
    var mirror = el('input');
    mirror.type = 'checkbox';
    mirrorWrap.appendChild(mirror);
    mirrorWrap.appendChild(el('span', '', 'Зеркальный'));
    foldForm.appendChild(conicWrap);
    foldForm.appendChild(mirrorWrap);
    left.appendChild(foldForm);

    var brightLabel = el('div', 'rgb-inline muted', 'Яркость: 100%');
    var bright = el('input');
    bright.type = 'range'; bright.min = '10'; bright.max = '100'; bright.step = '1';
    var brightRow = row('rgb-gap');
    brightRow.appendChild(bright);
    brightRow.appendChild(brightLabel);
    left.appendChild(brightRow);

    /* --- область и выделение --- */

    var targetSel = el('select', 'rgb-target');
    var optAll = el('option', '', 'Все клавиши'); optAll.value = 'all';
    var optSel = el('option', '', 'Только выделенные'); optSel.value = 'selected';
    targetSel.appendChild(optAll);
    targetSel.appendChild(optSel);
    var targetRow = row('rgb-gap');
    targetRow.appendChild(targetSel);
    left.appendChild(targetRow);

    var chips = el('div', 'rgb-chips');
    var chipDefs = [
      ['WASD', 'wasd'], ['Num', 'num'], ['Цифры', 'digits'], ['F-ряд', 'fnrow'], ['Всё', 'all'], ['Инвертировать', 'invert'], ['Снять', 'none'],
    ];
    chipDefs.forEach(function (d) {
      var b = button(d[0], 'rgb-chip');
      b.dataset.group = d[1];
      chips.appendChild(b);
    });
    left.appendChild(chips);

    var modeRow = row('rgb-gap');
    var modeSel = button('Выделение', 'rgb-mode is-active');
    var modeBrush = button('Кисть', 'rgb-mode');
    modeRow.appendChild(modeSel);
    modeRow.appendChild(modeBrush);
    var brushColor = el('input', 'rgb-color');
    brushColor.type = 'color';
    brushColor.value = state.brush;
    modeRow.appendChild(brushColor);
    var btnEye = button('Пипетка', 'rgb-small rgb-eye');
    btnEye.title = 'Взять цвет: с экрана или с клавиши';
    modeRow.appendChild(btnEye);
    left.appendChild(modeRow);

    var hint = el('div', 'rgb-hint muted', 'Выделите клавиши мышью и настройте градиент. Закрепите цвета перед переходом к другой зоне.');
    left.appendChild(hint);

    /* --- действия --- */

    var btnApplyGrad = button('Закрепить цвета', 'rgb-wide');
    var btnUndo = button('Отменить', 'rgb-wide');
    var btnRedo = button('Повторить', 'rgb-wide');
    var btnReset = button('Сброс', 'rgb-wide');
    var actRow = row('rgb-actions');
    actRow.appendChild(btnApplyGrad);
    actRow.appendChild(btnUndo);
    actRow.appendChild(btnRedo);
    actRow.appendChild(btnReset);
    right.appendChild(el('div','eyebrow','Локальный редактор  /  96 клавиш'));

    var btnSave = button('Экспорт в файл', 'rgb-wide');
    var importInput = el('input');
    importInput.type = 'file';
    importInput.accept = 'application/json,.json';
    var btnImport = button('Импорт из файла', 'rgb-wide');
    btnImport.addEventListener('click', function () { importInput.click(); });
    var fileRow = row('rgb-actions');
    fileRow.appendChild(btnSave);
    fileRow.appendChild(btnImport);


    var btnSend = button('Записать подсветку на S98', 'primary rgb-wide');

    left.appendChild(importInput);
    importInput.hidden = true;

    /* --- клавиатура --- */
    var stage = el('div', 'rgb-stage');
    right.appendChild(el('h1','','Предпросмотр подсветки'));
    right.appendChild(stage);
    var legend = el('div', 'rgb-legend muted', 'Клавиш: ' + keys.length);
    right.appendChild(legend);
    targetRow.appendChild(chips);
    left.appendChild(fileRow);

    /* --- слои градиента (свёрнутый блок) --- */
    var foldLayers = el('details', 'rgb-fold rgb-layers-fold');
    foldLayers.appendChild(el('summary', '', 'Слои градиента'));
    var layerList = el('div', 'rgb-layer-list');
    var layerActions = row('rgb-gap');
    var btnLayerAdd = button('Слой из градиента', 'rgb-small');
    btnLayerAdd.title = 'Зафиксировать текущий градиент слоем на выделенных клавишах';
    layerActions.appendChild(btnLayerAdd);
    foldLayers.appendChild(layerList);
    foldLayers.appendChild(layerActions);
    foldLayers.appendChild(el('div', 'rgb-hint muted', 'Последний слой в списке перекрывает предыдущие. «Маска» выделяет его клавиши, «Задать» заменяет их текущим выделением.'));
    left.appendChild(foldLayers);

    /* --- фото → палитра (свёрнутый блок) --- */
    var foldPhoto = el('details', 'rgb-fold');
    foldPhoto.appendChild(el('summary', '', 'Фото → палитра'));
    var photoInput = el('input');
    photoInput.type = 'file';
    photoInput.accept = 'image/*';
    photoInput.hidden = true;
    var btnPhotoPick = button('Выбрать фото', 'rgb-small');
    var photoCount = el('select', 'rgb-photo-count');
    for (var pc = 3; pc <= 8; pc++) {
      var po = el('option', '', pc + ' цветов');
      po.value = String(pc);
      photoCount.appendChild(po);
    }
    photoCount.value = '6';
    var btnPhotoStops = button('Цвета в градиент', 'rgb-small');
    btnPhotoStops.title = 'Извлечь палитру и записать её в точки градиента';
    var btnPhotoMap = button('Карта по фото', 'rgb-small');
    btnPhotoMap.title = 'Раскрасить все клавиши по цвету фото в точке клавиши';
    var photoRow1 = row('rgb-gap');
    photoRow1.appendChild(btnPhotoPick);
    photoRow1.appendChild(photoCount);
    var photoRow2 = row('rgb-gap');
    photoRow2.appendChild(btnPhotoStops);
    photoRow2.appendChild(btnPhotoMap);
    foldPhoto.appendChild(photoRow1);
    foldPhoto.appendChild(photoRow2);
    foldPhoto.appendChild(photoInput);
    foldPhoto.appendChild(el('div', 'rgb-hint muted', 'Файл обрабатывается только локально: усреднённая палитра для градиента или пространственная карта по положению клавиш.'));
    left.appendChild(foldPhoto);

    right.append(targetRow,modeRow,hint,actRow,btnSend);

    wrap.appendChild(left);
    wrap.appendChild(right);
    root.appendChild(wrap);

    /* ---------- рендер клавиш ---------- */
    var keyEls = new Map();
    var bounds = keys.length ? RgbCore.keysBounds(keys) : { x0: 0, y0: 0, x1: 100, y1: 60 };

    function layoutStage() {
      var cw = stage.clientWidth;
      if (!cw) return;
      var bw = bounds.x1 - bounds.x0;
      var bh = bounds.y1 - bounds.y0;
      var scale = cw / bw;
      stage.style.height = Math.round(bh * scale) + 'px';
      keys.forEach(function (k) {
        var e = keyEls.get(k.id);
        if (!e) return;
        var b = RgbCore.keyBox(k);
        e.style.left = Math.round((b.x - bounds.x0) * scale) + 'px';
        e.style.top = Math.round((b.y - bounds.y0) * scale) + 'px';
        e.style.width = Math.round(b.w * scale) + 'px';
        e.style.height = Math.round(b.h * scale) + 'px';
        e.style.fontSize = Math.max(8, Math.min(11, Math.round(10 * scale / 1.1))) + 'px';
      });
    }

    function buildKeys() {
      stage.textContent = '';
      keyEls.clear();
      keys.forEach(function (k) {
        var e = el('div', 'rgb-key');
        e.dataset.id = String(k.id);
        e.textContent = String(k.label == null ? k.id : k.label);
        keyEls.set(k.id, e);
        stage.appendChild(e);
      });
      layoutStage();
    }

    let original=null,referenceBrightness=1;
    /* Базовая карта без слоёв: градиент/кисть/закреплённые цвета. */
    function baseMapNow() {
      if(original && state.dirty){
        const map={...state.baseMap};
        // A personal preset can contain hand-painted keys. Scale its saved colors, not its approximate stops.
        const ratio=state.params.brightness/referenceBrightness;
        for(const k of keys)if(state.targetAll||state.selected.has(k.id)){
          const {r,g,b}=RgbCore.hexToRgb(original[k.id]);
          map[k.id]=RgbCore.rgbToHex(r*ratio,g*ratio,b*ratio);
        }
        return map;
      }
      if (!state.dirty) return state.baseMap;
      return RgbCore.computeMap(keys, {
        stops: state.params.stops,
        angle: state.params.angle,
        radial: state.params.radial,
        conic: state.params.conic,
        mirror: state.params.mirror,
        brightness: state.params.brightness,
        target: state.targetAll ? 'all' : 'selected',
        selected: Array.from(state.selected),
      }, state.baseMap);
    }
    function effMap() {
      var m = baseMapNow();
      if (state.layers.length) m = RgbCore.computeLayersMap(keys, state.layers, m);
      return m;
    }

    function renderKeys() {
      var m = effMap();
      legend.textContent=state.selected.size?'Выбрано клавиш: '+state.selected.size:'Клавиш: '+keys.length;
      keys.forEach(function (k) {
        var e = keyEls.get(k.id);
        if (!e) return;
        var color = m[k.id];
        if (color) {
          e.classList.add('is-on');
          e.style.background = color;
          e.style.color = RgbCore.luminance(color) > 0.45 ? '#101214' : '#eff2f5';
        } else {
          e.classList.remove('is-on');
          e.style.background = OFF_BG;
          e.style.color = '#9da8b4';
        }
        e.classList.toggle('is-sel', state.selected.has(k.id));
      });
    }

    function renderPreview() {
      var p = state.params;
      preview.style.background = RgbCore.gradientCss({
        stops: p.stops,
        angle: p.conic ? p.angle : (p.angle + 90) % 360,
        radial: p.radial,
        conic: p.conic,
        mirror: p.mirror,
      });
    }

    /* ---------- стопы ---------- */
    function renderStops() {
      stopsBox.textContent = '';
      var stops = RgbCore.normalizeStops(state.params.stops);
      state.params.stops = stops.map(function (s) { return { pos: s.pos, color: s.color }; });
      stops.forEach(function (s, idx) {
        var r = row('rgb-stop-row');
        var c = el('input', 'rgb-color');
        c.type = 'color';
        c.value = s.color;
        c.addEventListener('input', function () {
          state.params.stops[idx].color = c.value;
          onParamsChanged();
        });
        var pos = el('input', 'rgb-pos');
        pos.type = 'number';
        pos.min = '0'; pos.max = '100'; pos.step = '1';
        pos.value = String(Math.round(s.pos * 100));
        pos.addEventListener('input', function () {
          var v = Number(pos.value);
          if (isFinite(v)) state.params.stops[idx].pos = Math.max(0, Math.min(100, v)) / 100;
          onParamsChanged();
        });
        r.appendChild(c);
        r.appendChild(pos);
        r.appendChild(el('span', 'rgb-pos-pct muted', '%'));
        if (stops.length > 2) {
          var del = button('×', 'rgb-small rgb-del');
          del.addEventListener('click', function () {
            state.params.stops.splice(idx, 1);
            syncControls();
            onParamsChanged();
          });
          r.appendChild(del);
        }
        stopsBox.appendChild(r);
      });
    }

    function addStop() {
      var stops = RgbCore.normalizeStops(state.params.stops);
      if (stops.length >= 8) { toast('Не более 8 цветов'); return; }
      var mid = stops.length === 1 ? 0.5 : (stops[stops.length - 2].pos + stops[stops.length - 1].pos) / 2;
      state.params.stops.push({ pos: mid, color: RgbCore.colorAtStops(stops, mid) });
      syncControls();
      onParamsChanged();
    }

    /* ---------- синхронизация контролов ---------- */
    function syncControls() {
      appliedPreset=presetSel.value;
      markPreset();
      delPreset.hidden=!presetSel.value.startsWith('user:');
      renderStops();
      angle.value = String(state.params.angle);
      angleLabel.textContent = 'Угол: ' + state.params.angle + '°';
      radial.checked = !!state.params.radial;
      conic.checked = !!state.params.conic;
      mirror.checked = !!state.params.mirror;
      bright.value = String(Math.round(state.params.brightness * 100));
      brightLabel.textContent = 'Яркость: ' + Math.round(state.params.brightness * 100) + '%';
      targetSel.value = state.targetAll ? 'all' : 'selected';
      modeSel.classList.toggle('is-active', state.mode === 'select');
      modeBrush.classList.toggle('is-active', state.mode === 'brush');
      btnEye.classList.toggle('is-active', state.mode === 'pick');
      brushColor.value = state.brush;
      renderPreview();
    }

    function onParamsChanged(keepOriginal=false) {
      if(!keepOriginal)original=null;
      state.dirty = true;
      renderPreview();
      renderKeys();
      emitEdit();
    }

    function pushUndo() {
      state.undo.push({
        baseMap: Object.assign({}, state.baseMap),
        params: JSON.parse(JSON.stringify(state.params)),
        layers: JSON.parse(JSON.stringify(state.layers)),
        dirty: state.dirty, original, referenceBrightness, preset:appliedPreset, selected:[...state.selected],
        targetAll: state.targetAll,
      });
      if (state.undo.length > 40) state.undo.shift();
      state.redo.length = 0;
    }

    /* Снимки истории для отмены/повтора. */
    function currentHistory() {
      return {
        baseMap: Object.assign({}, state.baseMap),
        params: JSON.parse(JSON.stringify(state.params)),
        layers: JSON.parse(JSON.stringify(state.layers)),
        dirty: state.dirty, original, referenceBrightness,
        preset: presetSel.value, selected: Array.from(state.selected),
        targetAll: state.targetAll,
      };
    }
    function applyHistory(snap) {
      state.baseMap = snap.baseMap;
      original = snap.original;
      referenceBrightness = snap.referenceBrightness;
      state.selected = new Set(snap.selected);
      presetSel.value = snap.preset;
      if(presetSel.value){category=presetGroup(presetSel.value);renderGallery()}
      state.params = snap.params;
      state.layers = Array.isArray(snap.layers) ? JSON.parse(JSON.stringify(snap.layers)) : [];
      state.dirty = snap.dirty;
      state.targetAll = snap.targetAll;
      syncControls();
      renderLayers();
      renderKeys();
    }
    function undoNow() {
      var snap = state.undo.pop();
      if (!snap) { toast('Отменять нечего'); return; }
      state.redo.push(currentHistory());
      applyHistory(snap);
      emitEdit();
    }
    function redoNow() {
      var snap = state.redo.pop();
      if (!snap) { toast('Повторять нечего'); return; }
      state.undo.push(currentHistory());
      applyHistory(snap);
      emitEdit();
    }

    function commitGradient() {
      pushUndo();
      state.baseMap = baseMapNow();
      original=null;
      state.dirty = false;
      renderKeys();
      emitEdit();
    }

    /* ---------- события ---------- */
    presetSel.addEventListener('change', function () {
      const next=presetGroup(presetSel.value);
      if(category!==next){category=next;renderGallery()}
      markPreset();
      if(next==='mine')return;
      applyPreset(PRESETS[Number(presetSel.value)] || PRESETS[0]);
      emitEdit();
    });

    conic.addEventListener('change', function () {
      pushUndo();
      state.params.conic = conic.checked;
      onParamsChanged();
    });

    mirror.addEventListener('change', function () {
      pushUndo();
      state.params.mirror = mirror.checked;
      onParamsChanged();
    });

    addStopBtn.addEventListener('click', addStop);

    for (const range of [bright,angle]) {
      range.addEventListener('pointerdown',pushUndo);
      range.addEventListener('keydown',e=>{if(!e.repeat&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))pushUndo()});
    }
    angle.addEventListener('input', function () {
      state.params.angle = Number(angle.value) || 0;
      angleLabel.textContent = 'Угол: ' + state.params.angle + '°';
      onParamsChanged();
    });

    dirGrid.addEventListener('click', function (e) {
      var b = e.target.closest('.rgb-dir');
      if (!b) return;
      pushUndo();
      state.params.angle = Number(b.dataset.angle) || 0;
      syncControls();
      onParamsChanged();
    });

    radial.addEventListener('change', function () {
      state.params.radial = radial.checked;
      onParamsChanged();
    });

    bright.addEventListener('input', function () {
      state.params.brightness = (Number(bright.value) || 100) / 100;
      brightLabel.textContent = 'Яркость: ' + bright.value + '%';
      onParamsChanged(true);
    });

    targetSel.addEventListener('change', function () {
      state.targetAll = targetSel.value !== 'selected';
      if (state.targetAll === false && state.selected.size === 0) {
        toast('Сначала выделите клавиши');
        state.targetAll = true;
        targetSel.value = 'all';
        return;
      }
      onParamsChanged();
    });

    chips.addEventListener('click', function (e) {
      var b = e.target.closest('.rgb-chip');
      if (!b) return;
      var g = b.dataset.group;
      if (g === 'none') {
        state.selected.clear();
      } else if (g === 'invert') {
        var inv = RgbCore.invertSelection(keys, Array.from(state.selected));
        if (!inv.length) { toast('Нечего инвертировать'); return; }
        state.selected = new Set(inv);
      } else {
        var ids = g==='num' ? keys.filter(k=>k.x>620&&k.y>60).map(k=>k.id) : RgbCore.groupKeys(keys)[g] || [];
        if (!ids.length) { toast('Группа «' + b.textContent + '» не найдена на раскладке'); return; }
        state.selected=new Set(ids);
      }
      updateScope();
    });

    function updateScope() {
      state.targetAll=!state.selected.size || state.selected.size===keys.length;
      targetSel.value=state.targetAll?'all':'selected';
      renderKeys();
      emitEdit();
    }
    function setMode(mode) {
      if(mode==='brush' && state.dirty)commitGradient();
      state.mode = mode;
      modeSel.classList.toggle('is-active', mode === 'select');
      modeBrush.classList.toggle('is-active', mode === 'brush');
      btnEye.classList.toggle('is-active', mode === 'pick');
      hint.textContent = mode === 'select'
        ? 'Клик — выделить, протяните — выделить группу.'
        : mode === 'brush'
        ? 'Кисть: красит нажатые клавиши выбранным цветом.'
        : 'Пипетка: кликните клавишу, чтобы взять её цвет в кисть.';
    }
    modeSel.addEventListener('click', function () { setMode('select'); });
    modeBrush.addEventListener('click', function () { setMode('brush'); });
    brushColor.addEventListener('input', function () { state.brush = brushColor.value; });

    /* пипетка: системный EyeDropper, иначе взятие цвета с клавиши */
    btnEye.addEventListener('click', function () {
      if (typeof window.EyeDropper === 'function') {
        try {
          new window.EyeDropper().open()
            .then(function (res) {
              if (res && res.sRGBHex) {
                state.brush = res.sRGBHex;
                brushColor.value = res.sRGBHex;
                setMode('brush');
                toast('Цвет выбран: ' + res.sRGBHex);
              }
            })
            .catch(function () { /* отмена выбора */ });
          return;
        } catch (err) { /* нет поддержки — резервный режим ниже */ }
      }
      setMode(state.mode === 'pick' ? 'select' : 'pick');
    });

    /* мышь/тач: клик-переключение, протягивание — группа/покраска */
    var drag = null;
    function keyAtPoint(x, y) {
      var t = document.elementFromPoint(x, y);
      var e = t && t.closest ? t.closest('.rgb-key') : null;
      return e ? Number(e.dataset.id) : null;
    }

    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var id = keyAtPoint(e.clientX, e.clientY);
      if (state.mode === 'pick') {
        if (id != null) {
          var cur = effMap()[id];
          if (cur) { state.brush = cur; brushColor.value = cur; }
          setMode('brush');
          toast('Цвет взят с клавиши');
        }
        return;
      }
      if (state.mode === 'brush') {
        pushUndo();
        if (id != null) { state.baseMap[id] = state.brush; original=null;state.dirty = false; }
        drag = { mode: 'brush' };
        renderKeys();
      } else {
        drag = { mode: 'select', downId: id, add: id != null ? !state.selected.has(id) : true, moved: false };
      }
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      e.preventDefault();
    });

    stage.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var id = keyAtPoint(e.clientX, e.clientY);
      if (id == null) return;
      if (drag.mode === 'brush') {
        if (state.baseMap[id] !== state.brush) {
          state.baseMap[id] = state.brush;
          renderKeys();
        }
      } else {
        if (id !== drag.downId && !drag.moved) {
          if(drag.downId!=null)state.selected[drag.add?'add':'delete'](drag.downId);
          drag.moved = true;
        }
        if(!drag.moved)return;
        if (drag.add) state.selected.add(id);
        else state.selected.delete(id);
        renderKeys();
      }
    });

    function endDrag() {
      if (!drag) return;
      if (drag.mode === 'select' && !drag.moved && drag.downId != null) {
        if (state.selected.has(drag.downId)) state.selected.delete(drag.downId);
        else state.selected.add(drag.downId);
        renderKeys();
      }
      if(drag.mode==='select'){updateScope();}
      else if(drag.mode==='brush'){emitEdit();}
      drag = null;
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', function () { drag = null; });

    btnApplyGrad.addEventListener('click', function () {
      if (state.targetAll === false && state.selected.size === 0) {
        toast('Нет выделенных клавиш');
        return;
      }
      commitGradient();
      toast('Градиент применён к ' + (state.targetAll ? 'всем клавишам' : 'выделенным (' + state.selected.size + ')'));
    });

    btnUndo.addEventListener('click', undoNow);
    btnRedo.addEventListener('click', redoNow);

    /* ---------- слои ---------- */
    function renderLayers() {
      layerList.textContent = '';
      state.layers = RgbCore.normalizeLayers(state.layers);
      state.layers.forEach(function (L, idx) {
        var r = row('rgb-layer-row');
        var vis = el('input', 'rgb-layer-vis');
        vis.type = 'checkbox';
        vis.checked = L.visible;
        vis.title = 'Показать или скрыть слой';
        vis.addEventListener('change', function () {
          pushUndo();state.layers[idx].visible = vis.checked;
          onLayersChanged();
        });
        var name = el('input', 'rgb-layer-name');
        name.type = 'text';
        name.value = L.name;
        name.title = 'Имя слоя';
        name.addEventListener('change', function () {
          pushUndo();state.layers[idx].name = name.value.trim().slice(0,48) || L.name;
          onLayersChanged();
        });
        var maskBtn = button('Маска', 'rgb-small');
        maskBtn.title = 'Показать клавиши слоя в редакторе';
        maskBtn.addEventListener('click', function () {
          state.selected = new Set(L.mask);
          setMode('select');
          updateScope();
          toast('Маска слоя «' + L.name + '»: ' + L.mask.length + ' клавиш');
        });
        var setMask = button('Задать', 'rgb-small');
        setMask.title = 'Записать текущее выделение как маску слоя';
        setMask.addEventListener('click', function () {
          if (!state.selected.size) { toast('Сначала выделите клавиши'); return; }
          pushUndo();
          state.layers[idx].mask = Array.from(state.selected);
          onLayersChanged();
          toast('Маска слоя «' + L.name + '» обновлена: ' + state.selected.size + ' клавиш');
        });
        var up = button('↑', 'rgb-small');
        up.title = 'Слой выше';
        up.disabled = idx === 0;
        up.addEventListener('click', function () {
          pushUndo();
          var t = state.layers[idx - 1];
          state.layers[idx - 1] = state.layers[idx];
          state.layers[idx] = t;
          onLayersChanged();
        });
        var down = button('↓', 'rgb-small');
        down.title = 'Слой ниже';
        down.disabled = idx === state.layers.length - 1;
        down.addEventListener('click', function () {
          pushUndo();
          var t = state.layers[idx + 1];
          state.layers[idx + 1] = state.layers[idx];
          state.layers[idx] = t;
          onLayersChanged();
        });
        var del = button('×', 'rgb-small rgb-del');
        del.title = 'Удалить слой';
        del.addEventListener('click', function () {
          pushUndo();
          state.layers.splice(idx, 1);
          onLayersChanged();
        });
        r.append(vis, name, maskBtn, setMask, up, down, del);
        layerList.appendChild(r);
      });
    }
    function onLayersChanged() {
      renderLayers();
      renderKeys();
      emitEdit();
    }
    btnLayerAdd.addEventListener('click', function () {
      var ids = state.targetAll ? keys.map(function (k) { return k.id; }) : Array.from(state.selected);
      if (!ids.length) { toast('Сначала выделите клавиши'); return; }
      pushUndo();
      state.layers.push({
        name: 'Слой ' + (state.layers.length + 1),
        stops: state.params.stops.map(function (s) { return { pos: s.pos, color: s.color }; }),
        angle: state.params.angle,
        radial: state.params.radial,
        conic: state.params.conic,
        mirror: state.params.mirror,
        brightness: state.params.brightness,
        mask: ids.slice(),
        visible: true,
      });
      renderLayers();
      renderKeys();
      emitEdit();
      toast('Слой добавлен: ' + ids.length + ' клавиш');
    });

    /* ---------- фото → палитра ---------- */
    var lastPhoto = null;
    btnPhotoPick.addEventListener('click', function () { photoInput.click(); });
    photoInput.addEventListener('change', function () {
      var f = photoInput.files && photoInput.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var maxSide = 128;
            var s = Math.min(1, maxSide / img.naturalWidth, maxSide / img.naturalHeight);
            var w = Math.max(1, Math.round(img.naturalWidth * s));
            var h = Math.max(1, Math.round(img.naturalHeight * s));
            var c = document.createElement('canvas');
            c.width = w; c.height = h;
            var g = c.getContext('2d');
            g.drawImage(img, 0, 0, w, h);
            var d = g.getImageData(0, 0, w, h).data;
            var px = [];
            for (var i = 0; i + 3 < d.length; i += 4) px.push(d[i], d[i + 1], d[i + 2]);
            lastPhoto = { pixels: px, width: w, height: h };
            toast('Фото загружено: ' + w + '×' + h);
          } catch (err) {
            toast('Не удалось прочитать изображение');
          }
        };
        img.onerror = function () { toast('Не удалось открыть изображение'); };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(f);
      photoInput.value = '';
    });
    btnPhotoStops.addEventListener('click', function () {
      if (!lastPhoto) { toast('Сначала выберите фото'); return; }
      var pal = RgbCore.paletteFromPixels(lastPhoto.pixels, Number(photoCount.value) || 6);
      if (!pal.length) { toast('Не удалось извлечь цвета'); return; }
      pushUndo();
      state.params.stops = pal.map(function (color, i) {
        return { pos: pal.length === 1 ? 0 : i / (pal.length - 1), color: color };
      });
      state.params.mirror = false;
      original = null;
      syncControls();
      onParamsChanged();
      toast('Палитра из фото: ' + pal.length + ' цветов');
    });
    btnPhotoMap.addEventListener('click', function () {
      if (!lastPhoto) { toast('Сначала выберите фото'); return; }
      pushUndo();
      var m = RgbCore.sampleMapFromPixels(lastPhoto.pixels, lastPhoto.width, lastPhoto.height, keys, bounds);
      if (!Object.keys(m).length) { toast('Не удалось построить карту'); return; }
      state.baseMap = m;
      original = {...m};referenceBrightness=state.params.brightness=1;
      state.dirty = false;
      state.selected.clear();
      state.targetAll = true;
      syncControls();
      renderKeys();
      emitEdit();
      toast('Карта по фото применена ко всем клавишам');
    });

    btnReset.addEventListener('click', function () {
      pushUndo();
      referenceBrightness=1;original=PRESETS[0].map||null;state.baseMap=original?{...original}:RgbCore.computeMap(keys,{...PRESETS[0],brightness:1},{});
      state.targetAll = true;state.selected.clear();
      state.dirty = false;
      state.params = {
        stops: PRESETS[0].stops.map(function (s) { return { pos: s.pos, color: s.color }; }),
        angle: PRESETS[0].angle,
        radial: PRESETS[0].radial,
        conic: false,
        mirror: false,
        brightness: 1,
      };
      presetSel.value = '0';category='classic';renderGallery();state.layers=[];renderLayers();
      syncControls();
      renderKeys();
      emitEdit();
      toast('Сброшено');
    });

    /* ---------- экспорт/импорт ---------- */
    btnSave.addEventListener('click', function () {
      var map=effMap();
      var n = Object.keys(map).length;
      if (!n) { toast('Схема пуста'); return; }
      if (typeof window.saveScheme === 'function') {
        Promise.resolve(window.saveScheme(Object.assign({}, map)))
          .then(function (ok) { toast(ok?'Схема сохранена':'Сохранение отменено'); })
          .catch(function (err) { toast('Ошибка сохранения: ' + (err && err.message ? err.message : err)); });
      } else {
        var blob = new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'rgb-scheme.json';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        toast('Схема сохранена в файл (' + n + ' клавиш)');
      }
    });

    importInput.addEventListener('change', function () {
      var f = importInput.files && importInput.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var res;
        try {
          res = RgbCore.validateScheme(JSON.parse(String(reader.result)));
        } catch (err) {
          toast('Не удалось разобрать JSON');
          return;
        }
        if (!res.ok) { toast('Ошибки схемы: ' + res.errors[0]); return; }
        pushUndo();
        if(keys.some(k=>!res.map[k.id])||Object.keys(res.map).length!==keys.length){toast('Нужна полная схема S98');return;}
        state.baseMap = res.map;original={...res.map};referenceBrightness=1;state.params.brightness=1;state.selected.clear();state.targetAll=true;state.layers=[];syncControls();renderLayers();
        state.dirty = false;
        renderKeys();
        emitEdit();
        toast('Схема загружена: ' + Object.keys(res.map).length + ' клавиш');
      };
      reader.readAsText(f);
      importInput.value = '';
    });

    /* ---------- отправка на устройство (только явная кнопка) ---------- */
    btnSend.addEventListener('click', function () {
      var map = Object.assign({}, effMap());
      if (!Object.keys(map).length) { toast('Нет цветов для применения'); return; }
      if (typeof window.sendRgb !== 'function') {
        toast('Отправка недоступна (нет устройства)');
        return;
      }
      btnSend.disabled = true;
      Promise.resolve(window.sendRgb(map))
        .then(function (ok) { if(ok) toast('Схема отправлена на клавиатуру'); })
        .catch(function (err) { toast('Ошибка отправки: ' + (err && err.message ? err.message : err)); })
        .then(function () { btnSend.disabled = false; });
    });

    /* ---------- инициализация ---------- */
    studioUI.mountPresets({select:presetSel,read:()=>({map:effMap(),params:state.params,underlay:baseMapNow(),layers:state.layers}),apply:item=>{
      if(window.rgbStudio.restore(item))emitEdit();
    }});
    buildKeys();
    original=PRESETS[0].map||null;state.baseMap=original?{...original}:RgbCore.computeMap(keys, Object.assign({}, state.params,{target:'all'}), {});
    syncControls();
    renderLayers();
    renderGallery();
    renderKeys();

    /* Публичные хуки: снимок/восстановление и отмена/повтор (без USB). */
    window.rgbStudio = {
      snapshot: function () {
        return {...RgbCore.serializeSnapshot({
          baseMap: effMap(),
          params: state.params,
          layers: state.layers,
          selected: Array.from(state.selected),
          targetAll: state.targetAll,
        }),underlay:{...baseMapNow()}};
      },
      restore: function (obj) {
        var res = RgbCore.parseSnapshot(obj, keys);
        if (!res.ok) {
          toast('Снимок не восстановлен: ' + (res.errors[0] || 'повреждён'));
          return false;
        }
        pushUndo();
        state.baseMap = obj.underlay ? {...obj.underlay} : res.data.map;
        state.params = res.data.params;
        state.layers = res.data.layers;
        state.selected = new Set(res.data.selected);
        state.targetAll = res.data.targetAll;
        original = {...state.baseMap};
        referenceBrightness = res.data.params.brightness || 1;
        state.dirty = false;
        syncControls();
        renderLayers();
        renderKeys();
        toast('Состояние подсветки восстановлено');
        return true;
      },
      undo: undoNow,
      redo: redoNow,
    };

    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () { layoutStage(); renderKeys(); });
      ro.observe(stage);
    } else {
      window.addEventListener('resize', layoutStage);
    }
  }

  window.RgbCore = RgbCore;
  window.mountRgb = mountRgb;
})();