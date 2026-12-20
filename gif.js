/* S98 Studio — GIF-редактор. Офлайн, без зависимостей.
   Чистое ядро тестируется в Node (gif.test.cjs), браузерная часть монтируется
   родителем через window.mountGif(root). Один общий canvas 240x135 для
   предпросмотра и сборки кадров sendGif/exportGif. */
(function () {
  'use strict';

  var OUT_W = 240, OUT_H = 135;
  var MAX_FRAMES = 80;
  var MIN_MS = 2, MAX_MS = 510;
  var MAX_FILE_BYTES = 64 * 1024 * 1024;   // лимит размера входного файла
  var MAX_DECODE_FRAMES = 1500;             // лимит декодированных кадров
  var MAX_SRC_SIDE = 640;                  // лимит стороны исходного кадра
  var MAX_ZOOM = 5, MIN_ZOOM = 1;
  var DEFAULT_MS = 100;

  /* ------------------------------------------------------------------ */
  /* Чистое ядро                                                         */
  /* ------------------------------------------------------------------ */

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function evenMs(ms) {
    ms = Math.round(Number(ms) || 0);
    if (ms % 2 !== 0) ms -= 1;
    if (ms > MAX_MS) ms = MAX_MS;
    if (ms < MIN_MS) ms = MIN_MS;
    return ms;
  }

  /* Вписывание источника в экран 240x135: contain/cover + зум + сдвиг.
     Сдвиг ограничен так, чтобы изображение не уходило за пределы экрана. */
  function fitRect(srcW, srcH, dstW, dstH, mode, zoom, panX, panY) {
    if (!(srcW > 0 && srcH > 0)) srcW = dstW, srcH = dstH;
    var base = mode === 'cover'
      ? Math.max(dstW / srcW, dstH / srcH)
      : Math.min(dstW / srcW, dstH / srcH);
    var scale = base * clamp(zoom || 1, MIN_ZOOM, MAX_ZOOM);
    var dw = srcW * scale, dh = srcH * scale;
    var loX = Math.min(0, dstW - dw), hiX = Math.max(0, dstW - dw);
    var loY = Math.min(0, dstH - dh), hiY = Math.max(0, dstH - dh);
    var dx = clamp((dstW - dw) / 2 + (panX || 0), loX, hiX);
    var dy = clamp((dstH - dh) / 2 + (panY || 0), loY, hiY);
    return { scale: scale, dx: dx, dy: dy, dw: dw, dh: dh };
  }

  /* Таймлайн после обрезки и смены скорости. start/end — индексы кадров. */
  function buildTimeline(frames, opts) {
    opts = opts || {};
    var speed = clamp(Number(opts.speed) || 1, 0.05, 8);
    var n = frames.length;
    var start = clamp(Math.floor(opts.start) || 0, 0, Math.max(0, n - 1));
    var end = clamp(Math.floor(opts.end), 0, n);
    if (!(end > start)) { start = 0; end = n; }
    var items = [];
    var totalMs = 0;
    for (var i = start; i < end; i++) {
      var ms = evenMs((frames[i].ms || DEFAULT_MS) / speed);
      items.push({ index: i, ms: ms });
      totalMs += ms;
    }
    return { items: items, count: items.length, totalMs: totalMs, start: start, end: end };
  }

  /* Прореживание до maxFrames: убираются самые короткие кадры, их длительность
     переносится к более короткому соседу — средний тайминг сохраняется. */
  function thinTimeline(items, maxFrames) {
    var src = items.map(function (it) { return { index: it.index, ms: it.ms }; });
    var total = src.reduce(function (s, it) { return s + it.ms; }, 0);
    if (src.length <= maxFrames) {
      return { items: src, removed: 0, adjusted: false, totalMs: total };
    }
    var removed = 0;
    while (src.length > maxFrames) {
      var mi = 0;
      for (var i = 1; i < src.length; i++) if (src[i].ms < src[mi].ms) mi = i;
      var left = mi > 0 ? src[mi - 1] : null;
      var right = mi < src.length - 1 ? src[mi + 1] : null;
      var target = left && right ? (left.ms <= right.ms ? left : right) : (left || right);
      target.ms += src[mi].ms;
      src.splice(mi, 1);
      removed++;
    }
    var adjusted = false, sum = 0;
    let surplus=src.reduce((n,f)=>n+Math.max(0,f.ms-510),0);
    if(surplus){for(const f of src)f.ms=Math.min(f.ms,510);
      for(const f of src){const extra=Math.min(surplus,510-f.ms);f.ms+=extra;surplus-=extra;}adjusted=true;}
    for (var j = 0; j < src.length; j++) {
      var c = evenMs(src[j].ms);
      if (c !== src[j].ms) adjusted = true;
      src[j].ms = c;
      sum += c;
    }
    return { items: src, removed: removed, adjusted: adjusted, totalMs: sum };
  }

  /* Бумеранг: вперёд + назад без повторов крайних кадров, с соблюдением
     лимита кадров (при превышении применяется то же прореживание). */
  function boomerangTimeline(items, maxFrames) {
    maxFrames = Math.max(1, Math.floor(Number(maxFrames) || MAX_FRAMES));
    var fwd = items.map(function (it) { return { index: it.index, ms: it.ms }; });
    var total = fwd.reduce(function (s, it) { return s + it.ms; }, 0);
    if (fwd.length < 2) {
      return { items: fwd, added: 0, thinned: false, totalMs: total };
    }
    var back = [];
    for (var i = fwd.length - 2; i >= 1; i--) back.push({ index: fwd[i].index, ms: fwd[i].ms });
    var thinned = false;
    if (fwd.length + back.length > maxFrames) {
      // Reserve enough slots for the return even on an already full screen.
      if(fwd.length>maxFrames*.75 && maxFrames>=4){
        const n=Math.ceil(maxFrames/2);
        const sample=(leg,count)=>{
          const out=[];
          for(let i=0;i<count;i++){
            const start=Math.floor(i*leg.length/count),end=Math.floor((i+1)*leg.length/count);
            const index=leg[Math.round(i*(leg.length-1)/(count-1))].index;
            out.push({index,ms:leg.slice(start,end).reduce((sum,f)=>sum+f.ms,0)});
          }
          return out;
        };
        const combined=sample(fwd,n).concat(sample(back,maxFrames-n));
        let spare=combined.reduce((sum,f)=>sum+Math.max(0,f.ms-510),0);
        for(const f of combined){f.ms=Math.min(f.ms,510);const extra=Math.min(510-f.ms,spare);f.ms+=extra;spare-=extra}
        return {items:combined,added:combined.length-items.length,thinned:true,adjusted:spare>0,totalMs:combined.reduce((sum,f)=>sum+f.ms,0)};
      }
      back = thinTimeline(back, Math.max(1, maxFrames - fwd.length)).items;
      thinned = true;
    }
    var combined = fwd.concat(back);
    if (combined.length > maxFrames) {
      combined = thinTimeline(combined, maxFrames).items;
      thinned = true;
    }
    return {
      items: combined,
      added: combined.length - fwd.length,
      thinned: thinned,
      totalMs: combined.reduce(function (s, it) { return s + it.ms; }, 0)
    };
  }

  /* Текстовый слой: нормализация параметров. */
  var TEXT_ANIMS = ['none', 'blink', 'slide', 'pulse'];

  function isHexColor(c) { return /^#[0-9a-fA-F]{6}$/.test(String(c || '')); }

  function normalizeText(spec) {
    spec = spec || {};
    return {
      text: String(spec.text == null ? '' : spec.text).slice(0, 80),
      x: clamp(Number(spec.x) || 0, 0, 100),
      y: clamp(Number(spec.y) || 0, 0, 100),
      size: clamp(Math.round(Number(spec.size) || 16), 8, 48),
      color: isHexColor(spec.color) ? spec.color : '#ffffff',
      outline: isHexColor(spec.outline) ? spec.outline : '#000000',
      outlineWidth: clamp(Math.round(Number(spec.outlineWidth) || 0), 0, 8),
      animation: TEXT_ANIMS.indexOf(spec.animation) >= 0 ? spec.animation : 'none'
    };
  }

  /* Состояние текста на кадре i из count: видимость, позиция, масштаб. */
  function textFrame(spec, i, count) {
    spec = normalizeText(spec);
    i = Math.max(0, Math.floor(Number(i) || 0));
    count = Math.max(1, Math.floor(Number(count) || 1));
    var out = { visible: true, x: spec.x, y: spec.y, scale: 1 };
    switch (spec.animation) {
      case 'blink':
        out.visible = i % 2 === 0;
        break;
      case 'slide': {
        var p = count > 1 ? i / (count - 1) : 0;
        out.x = clamp(105 - p * 130, -25, 105);
        break;
      }
      case 'pulse':
        out.scale = 1 + 0.15 * Math.sin(2 * Math.PI * (i / count));
        break;
    }
    return out;
  }

  /* RGB888 -> RGB565 (RRRRRGGGGGGBBBBB). */
  function rgb888To565(rgb) {
    var n = Math.floor(rgb.length / 3);
    var out = new Uint16Array(n);
    for (var i = 0; i < n; i++) {
      var j = i * 3;
      out[i] = ((rgb[j] >> 3) << 11) | ((rgb[j + 1] >> 2) << 5) | (rgb[j + 2] >> 3);
    }
    return out;
  }

  /* RGB565 -> RGB888 (старшие биты в младшие разряды). */
  function rgb565To888(words) {
    var out = new Uint8Array(words.length * 3);
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      out[i * 3] = ((w >> 11) & 31) << 3;
      out[i * 3 + 1] = ((w >> 5) & 63) << 2;
      out[i * 3 + 2] = (w & 31) << 3;
    }
    return out;
  }

  /* Квантование RGBA-массива до точности RGB565 на месте (альфа не трогается). */
  function rgb565Data(rgba) {
    for (var i = 0; i + 2 < rgba.length; i += 4) {
      rgba[i] = (rgba[i] >> 3) << 3;
      rgba[i + 1] = (rgba[i + 1] >> 2) << 2;
      rgba[i + 2] = (rgba[i + 2] >> 3) << 3;
    }
    return rgba;
  }

  /* Перемещение элемента списка (без мутации исходника). */
  function moveAt(arr, from, to) {
    var n = arr.length;
    if (!n) return [];
    from = clamp(Math.floor(Number(from) || 0), 0, n - 1);
    to = clamp(Math.floor(Number(to) || 0), 0, n - 1);
    var out = arr.slice();
    if (from !== to) {
      var it = out.splice(from, 1)[0];
      out.splice(to, 0, it);
    }
    return out;
  }

  /* Дублирование элемента: копия вставляется следом, объекты клонируются. */
  function dupAt(arr, at) {
    var n = arr.length;
    if (!n) return [];
    at = clamp(Math.floor(Number(at) || 0), 0, n - 1);
    var out = arr.slice();
    var src = out[at];
    out.splice(at + 1, 0, src && typeof src === 'object' ? Object.assign({}, src) : src);
    return out;
  }

  /* RGBA -> RGB888 (без альфы, 240*135*3 = 97200 байт на кадр). */
  function rgbaToRgb(rgba) {
    var n = rgba.length >> 2;
    var out = new Uint8Array(n * 3);
    for (var i = 0, j = 0; i < n; i++) {
      out[j++] = rgba[i * 4];
      out[j++] = rgba[i * 4 + 1];
      out[j++] = rgba[i * 4 + 2];
    }
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof btoa === 'function') {
      var s = '';
      for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return btoa(s);
    }
    return Buffer.from(bytes).toString('base64');
  }

  var core = {
    OUT_W: OUT_W, OUT_H: OUT_H,
    MAX_FRAMES: MAX_FRAMES, MIN_MS: MIN_MS, MAX_MS: MAX_MS,
    MAX_FILE_BYTES: MAX_FILE_BYTES, MAX_DECODE_FRAMES: MAX_DECODE_FRAMES, MAX_SRC_SIDE: MAX_SRC_SIDE,
    clamp: clamp, evenMs: evenMs, fitRect: fitRect,
    buildTimeline: buildTimeline, thinTimeline: thinTimeline,
    boomerangTimeline: boomerangTimeline,
    normalizeText: normalizeText, textFrame: textFrame,
    rgb888To565: rgb888To565, rgb565To888: rgb565To888, rgb565Data: rgb565Data,
    moveAt: moveAt, dupAt: dupAt,
    rgbaToRgb: rgbaToRgb, bytesToBase64: bytesToBase64
  };

  /* В Node отдаём только ядро — браузерная часть не выполняется. */
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = core;
    return;
  }

  /* ------------------------------------------------------------------ */
  /* Браузерная часть                                                    */
  /* ------------------------------------------------------------------ */

  var dom = null;       // ссылки на элементы
  var state = {
    frames: [],         // [{bitmap, ms, w, h}]
    fileName: '',
    trimStart: 0, trimEnd: 0,
    speed: 1,
    mode: 'contain',
    zoom: 1, panX: 0, panY: 0,
    timeline: { items: [], count: 0, totalMs: 0 },
    cur: 0,
    seq: null,          // явный порядок кадров (после перемещения/дублирования)
    playing: false,
    playTimer: 0
  };

  var stageCanvas = null, stageCtx = null;
  var outCanvas = null, outCtx = null;   // 240x135, только для сборки payload
  var SS = 3;                            // множитель backing store предпросмотра

  function toast(text) { if (typeof window.toast === 'function') window.toast(text); }

  /* --- разметка панели --- */
  var MARKUP =
    '<div class="gif-wrap">' +
      '<div class="gif-row gif-toolbar">' +
        '<button type="button" class="gif-open">Открыть файл</button><button type="button" class="gif-history">История загрузок</button>' +
        '<input type="file" class="gif-file" accept=".gif,image/*,video/*,.mp4,.webm,.mov,.m4v" hidden />' +
        '<span class="gif-name muted">Файл не выбран</span>' +
        '<span class="gif-space"></span>' +
        '<label class="gif-label">Кадрирование' +
          '<select class="gif-mode">' +
            '<option value="contain">Вписать</option>' +
            '<option value="cover">Заполнить</option>' +
          '</select></label>' +
        '<label class="gif-label">Масштаб' +
          '<input type="range" class="gif-zoom" min="1" max="5" step="0.05" value="1" /></label>' +
        '<span class="gif-zoomval muted">×1.00</span>' +
        '<button type="button" class="gif-reset">Сброс вида</button>' +
      '</div>' +
      '<div class="gif-row gif-stage">' +
        '<canvas class="gif-canvas" width="' + (OUT_W * SS) + '" height="' + (OUT_H * SS) + '"></canvas>' +
        '<div class="gif-hint muted">Перетащите GIF, видео или фото либо нажмите здесь</div>' +
      '</div>' +
      '<div class="gif-row gif-controls">' +
        '<button type="button" class="gif-play">Пуск</button>' +
        '<input type="range" class="gif-scrub" min="0" max="0" step="1" value="0" />' +
        '<span class="gif-time muted">—</span>' +
      '</div>' +
      '<div class="gif-row gif-trim">' +
        '<label class="gif-label">Начало' +
          '<input type="range" class="gif-trimstart" min="0" max="0" step="1" value="0" /></label>' +
        '<label class="gif-label">Конец' +
          '<input type="range" class="gif-trimend" min="0" max="0" step="1" value="0" /></label>' +
        '<label class="gif-label">Скорость' +
          '<input type="range" class="gif-speed" min="0.25" max="4" step="0.05" value="1" /></label>' +
        '<span class="gif-speedval muted">×1.00</span>' +
      '</div>' +
      '<div class="gif-row gif-striprow">' +
        '<div class="gif-strip"></div>' +
      '</div>' +
      '<div class="gif-row gif-stats muted">—</div>' +
      '<div class="gif-row gif-actions">' +
        '<button type="button" class="primary gif-send">Загрузить на экран</button>' +
        '<button type="button" class="gif-export">Экспорт GIF</button>' +
      '</div>' +
    '</div>';

  function buildDom(root) {
    root.innerHTML = MARKUP;
    stageCanvas = root.querySelector('.gif-canvas');
    stageCtx = stageCanvas.getContext('2d');
    return {
      root: root,
      wrap: root.querySelector('.gif-wrap'),
      openBtn: root.querySelector('.gif-open'),
      fileInput: root.querySelector('.gif-file'),
      nameEl: root.querySelector('.gif-name'),
      modeSel: root.querySelector('.gif-mode'),
      zoomEl: root.querySelector('.gif-zoom'),
      zoomVal: root.querySelector('.gif-zoomval'),
      resetBtn: root.querySelector('.gif-reset'),
      stage: root.querySelector('.gif-stage'),
      hint: root.querySelector('.gif-hint'),
      playBtn: root.querySelector('.gif-play'),
      scrub: root.querySelector('.gif-scrub'),
      timeEl: root.querySelector('.gif-time'),
      trimStart: root.querySelector('.gif-trimstart'),
      trimEnd: root.querySelector('.gif-trimend'),
      speedEl: root.querySelector('.gif-speed'),
      speedVal: root.querySelector('.gif-speedval'),
      strip: root.querySelector('.gif-strip'),
      stats: root.querySelector('.gif-stats'),
      sendBtn: root.querySelector('.gif-send'),
      exportBtn: root.querySelector('.gif-export')
    };
  }

  /* --- декодирование --- */

  function isGif(file) {
    return file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
  }

  function scaledSize(w, h) {
    var side = Math.max(w, h);
    if (side <= MAX_SRC_SIDE) return { w: w, h: h };
    var k = MAX_SRC_SIDE / side;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  function bitmapFromSource(src, w, h) {
    var opts = (w && h && (w !== src.width || h !== src.height))
      ? { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }
      : undefined;
    return opts ? createImageBitmap(src, opts) : createImageBitmap(src);
  }

  async function decodeGifFile(file) {
    if (typeof ImageDecoder === 'function') {
      var buf = await file.arrayBuffer();
      var dec = new ImageDecoder({ data: buf, type: 'image/gif' });
      var frames = [];
      try {
      await dec.tracks.ready;
      var track = dec.tracks.selectedTrack;
      if (!track) throw new Error('В файле нет видеодорожки');
      var count=track.frameCount || 1;
      if(count>MAX_DECODE_FRAMES)throw Error('Больше 1500 кадров. Сократите GIF перед открытием.');
      for (var i = 0; i < count; i++) {
        var res = await dec.decode({ frameIndex: i, completeFramesOnly: true });
        var vf = res.image;
        try {
          var size = scaledSize(vf.displayWidth || vf.width, vf.displayHeight || vf.height);
          const ratio=Math.min(1,Math.sqrt(54000000/(count*size.w*size.h)));
          var bmp = await bitmapFromSource(vf, Math.max(1,Math.floor(size.w*ratio)), Math.max(1,Math.floor(size.h*ratio)));
          frames.push({ bitmap: bmp, ms: evenMs((vf.duration || 100000) / 1000) });
        } finally {
          vf.close();
        }
      }
      return frames;
      } catch(err){frames.forEach(f=>f.bitmap.close());throw err;} finally {dec.close();}
    }
    /* Откат: родитель предоставляет window.decodeGif(file) => [{bitmap, ms}] */
    if (typeof window.decodeGif === 'function') {
      var raw = await window.decodeGif(file);
      var out = [];
      for (var k = 0; k < Math.min(raw.length, MAX_DECODE_FRAMES); k++) {
        var f = raw[k];
        var s = scaledSize(f.bitmap.width, f.bitmap.height);
        out.push({
          bitmap: (f.bitmap.width !== s.w || f.bitmap.height !== s.h)
            ? await createImageBitmap(f.bitmap, { resizeWidth: s.w, resizeHeight: s.h, resizeQuality: 'medium' })
            : f.bitmap,
          ms: evenMs(f.ms || DEFAULT_MS)
        });
        if (out[out.length - 1].bitmap !== f.bitmap) f.bitmap.close();
      }
      return out;
    }
    throw new Error('ImageDecoder недоступен и откат decodeGif не найден');
  }

  async function decodeImageFile(file) {
    var probe = await createImageBitmap(file);
    var size = scaledSize(probe.width, probe.height);
    var bmp = probe;
    if (probe.width !== size.w || probe.height !== size.h) {
      bmp = await createImageBitmap(probe, { resizeWidth: size.w, resizeHeight: size.h, resizeQuality: 'medium' });
      probe.close();
    }
    return [{ bitmap: bmp, ms: DEFAULT_MS }];
  }

  function disposeFrames() {
    for (var i = 0; i < state.frames.length; i++) {
      if (state.frames[i].bitmap && state.frames[i].bitmap.close) {
        try { state.frames[i].bitmap.close(); } catch (e) { /* уже закрыт */ }
      }
    }
    state.frames = [];
  }

  async function loadFile(file) {
    if (!file) return;
    const video=file.type.startsWith('video/')||/\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(file.name);
    if (!video && file.size > MAX_FILE_BYTES) {
      toast('Файл слишком большой (лимит 64 МБ)');
      return;
    }
    try {
      stopPlay();
      var frames = video ? await window.convertVideo(file) : isGif(file) ? await decodeGifFile(file) : await decodeImageFile(file);
      if(!frames)return;
      setFrames(file.name,frames);
    } catch (err) {
      toast('Ошибка открытия файла: ' + (err && err.message ? err.message : err));
    }
  }
  function setFrames(name,frames) {
      if (!frames.length) throw new Error('Не удалось декодировать ни одного кадра');
      stopPlay();disposeFrames();
      state.frames = frames.map(function (f) {
        return { bitmap: f.bitmap, ms: f.ms || DEFAULT_MS, w: f.bitmap.width, h: f.bitmap.height };
      });
      state.fileName = name || 'изображение';
      state.mode='contain';resetTools();
      state.trimStart = 0;
      state.trimEnd = frames.length;
      state.zoom = 1; state.panX = 0; state.panY = 0;
      state.speed = 1; state.cur = 0;
      dom.zoomEl.value = '1';
      dom.speedEl.value = '1';
      dom.modeSel.value = state.mode;
      dom.nameEl.textContent = state.fileName;
      dom.hint.classList.add('hidden');
      dom.wrap.querySelectorAll('.gif-actions button,.gif-play').forEach(b=>b.disabled=false);
      refreshControls();
      rebuildTimeline();
      render();
      updateUndoButtons();
      toast('Загружено кадров: ' + frames.length);
      notifyEdit();
  }

  /* --- таймлайн и элементы управления --- */

  function rebuildTimeline() {
    if (!state.frames.length) {
      state.timeline = { items: [], count: 0, totalMs: 0 };
      return;
    }
    var tl = core.buildTimeline(state.frames, {
      start: state.trimStart, end: state.trimEnd, speed: state.speed
    });
    var limit = Number(tool('#gif-limit').value)||MAX_FRAMES;
    var items;
    if(state.seq){
      items=state.seq.filter(it=>it.index>=state.trimStart&&it.index<state.trimEnd).map(it=>({index:it.index,ms:evenMs(it.ms/state.speed)}));
      if(!items.length){state.seq=null;items=tl.items;toast('В выбранном отрезке нет кадров ручной последовательности. Использованы исходные кадры.')}
      if(reverse)items.reverse();
    }else{
      items=tl.items.filter(it=>!excluded.has(it.index));
      if(!items.length){excluded.delete(state.trimStart);items=[{index:state.trimStart,ms:evenMs(state.frames[state.trimStart].ms/state.speed)}]}
      if(reverse)items.reverse();
    }
    var thin = core.thinTimeline(items, limit);
    if(!state.seq)for(const it of thin.items)if(delays.has(it.index))it.ms=evenMs(delays.get(it.index)/state.speed);
    thin.totalMs=thin.items.reduce((s,f)=>s+f.ms,0);
    if(boomerang)thin=core.boomerangTimeline(thin.items,limit);
    state.timeline = {
      items: thin.items,
      count: thin.items.length,
      totalMs: thin.totalMs,
      sourceCount: tl.items.length,
      removed: thin.removed,
      adjusted: thin.adjusted
    };
    if (state.cur >= state.timeline.count) state.cur = 0;
    buildStrip();
  }

  function refreshControls() {
    var n = state.frames.length;
    dom.trimStart.max = String(Math.max(0, n - 1));
    dom.trimEnd.max = String(n);
    dom.trimStart.value = String(state.trimStart);
    dom.trimEnd.value = String(state.trimEnd);
    dom.scrub.max = '0';
    dom.scrub.value = '0';
    dom.speedVal.textContent = '×' + Number(state.speed).toFixed(2);
    dom.zoomVal.textContent = '×' + Number(state.zoom).toFixed(2);
    dom.timeEl.textContent = '—';
  }

  function fmtSec(ms) { return (ms / 1000).toFixed(2) + ' с'; }

  function updateStats() {
    var t = state.timeline;
    if (!t.count) { dom.stats.textContent = '—'; return; }
    var parts = [
      'Исходных кадров: ' + state.frames.length,
      'после обрезки: ' + t.sourceCount,
      'на экране 240 × 135: ' + t.count + (t.removed ? ' (прорежено, убрано ' + t.removed + ')' : ''),
      'длительность: ' + fmtSec(t.totalMs)
    ];
    if (t.adjusted) parts.push('длительности кадров скорректированы');
    if(boomerang)parts.push('бумеранг');
    if(state.seq)parts.push('ручной порядок');
    dom.stats.textContent = parts.join(' · ');
    dom.timeEl.textContent = 'Кадр ' + (state.cur + 1) + ' / ' + t.count + ' · ' + fmtSec(t.totalMs);
    dom.scrub.max = String(Math.max(0, t.count - 1));
    dom.scrub.value = String(state.cur);
    if(document.activeElement!==tool('#frame-ms'))tool('#frame-ms').value=t.items[state.cur].ms;
    tool('#frame-drop').disabled=t.count<2;
    tool('#frame-dup').disabled=!t.count||t.count>=(Number(tool('#gif-limit').value)||MAX_FRAMES);
    tool('#frame-left').disabled=t.count<2||state.cur<=0;
    tool('#frame-right').disabled=t.count<2||state.cur>=t.count-1;
    tool('#trim-info').textContent=`${state.trimStart+1} – ${state.trimEnd} из ${state.frames.length}`;
  }

  /* Лента кадров итогового таймлайна с длительностями. */
  function buildStrip() {
    var strip = dom.strip;
    while (strip.firstChild) strip.removeChild(strip.firstChild);
    var items = state.timeline.items;
    for (var i = 0; i < items.length; i++) {
      (function (idx) {
        var cell = document.createElement('div');
        cell.className = 'gif-cell';
        var c = document.createElement('canvas');
        c.className = 'gif-thumb';
        c.width = 96; c.height = 54;
        var src = state.frames[items[idx].index];
        if (src) {
          var g = c.getContext('2d');
          paint(g,src,96,54,idx,items.length);
        }
        var cap = document.createElement('span');
        cap.className = 'gif-cellms muted';
        cap.textContent = String(items[idx].ms);
        cell.appendChild(c);
        cell.appendChild(cap);
        cell.addEventListener('click', function () { setCur(idx); });
        strip.appendChild(cell);
      })(i);
    }
    markStrip();
  }

  function markStrip() {
    var cells = dom.strip.children;
    for (var i = 0; i < cells.length; i++) {
      cells[i].className = i === state.cur ? 'gif-cell gif-cur' : 'gif-cell';
    }
  }

  /* --- отрисовка --- */

  const tool=s=>dom.wrap.querySelector(s),excluded=new Set(),delays=new Map();
  let reverse=false,mirror=false,boomerang=false;
  const undoStack=[],redoStack=[];
  function resetTools(){
    excluded.clear();delays.clear();mirror=false;reverse=false;boomerang=false;state.seq=null;
    for(const name of ['#gif-mirror','#gif-reverse','#gif-boomerang'])tool(name).setAttribute('aria-pressed','false');
    for(const id of ['brightness','contrast','saturation']){tool('#gif-'+id).value=100;tool('#gif-'+id).nextElementSibling.textContent='100%'}
    tool('#gif-limit').value='80';tool('#frame-ms').blur();tool('#gif-bg').value='#000000';tool('.gif-tools').disabled=false;
    tool('#gif-rgb565').checked=false;
    tool('#gif-text-on').checked=false;tool('#gif-text-str').value='';
    tool('#gif-text-size').value='16';tool('#gif-text-ow').value='2';
    tool('#gif-text-color').value='#ffffff';tool('#gif-text-oc').value='#000000';
    tool('#gif-text-x').value='50';tool('#gif-text-y').value='85';
    tool('#gif-text-anim').value='none';
    undoStack.length=0;redoStack.length=0;updateUndoButtons();
  }
  function mountTools(){
    dom.stage.insertAdjacentHTML('beforeend',`<fieldset class="gif-tools" disabled>
      <button type="button" id="gif-tools-toggle" aria-expanded="true">Свернуть инструменты</button>
      <div class="gif-tools-body">
      <div class="eyebrow">Изображение</div>
      ${[['brightness','Яркость'],['contrast','Контраст'],['saturation','Насыщенность']].map(([id,label])=>`<label>${label}<input type="range" id="gif-${id}" min="0" max="200" value="100"><output>100%</output></label>`).join('')}
      <div class="row"><label>Поля <input type="color" id="gif-bg" value="#000000"></label><button id="gif-mirror" aria-pressed="false">Отразить</button><label class="gif-check"><input type="checkbox" id="gif-rgb565"> RGB565</label></div>
      <div class="eyebrow">Анимация</div>
      <div class="row"><label>Лимит <select id="gif-limit"><option>80</option><option>60</option><option>40</option><option>20</option><option>10</option></select></label><button id="gif-reverse" aria-pressed="false">Реверс</button><button id="gif-boomerang" aria-pressed="false">Бумеранг</button></div>
      <div class="row"><button id="frame-prev" aria-label="Предыдущий кадр">‹</button><label>мс <input id="frame-ms" type="number" min="2" max="510" step="2" value="80"></label><button id="frame-next" aria-label="Следующий кадр">›</button><button id="frame-dup" aria-label="Дублировать кадр">Дубль</button><button id="frame-left" aria-label="Сдвинуть кадр влево">←</button><button id="frame-right" aria-label="Сдвинуть кадр вправо">→</button></div>
      <div class="row"><button id="frame-drop">Убрать кадр</button><button id="gif-undo">Отменить</button><button id="gif-redo">Вернуть</button><button id="gif-clear">Сбросить</button></div>
      <details class="gif-toolsec"><summary>Текст на кадрах</summary>
        <label class="gif-check"><input type="checkbox" id="gif-text-on"> Показывать</label>
        <input type="text" id="gif-text-str" maxlength="80" placeholder="Текст на кадре">
        <div class="row"><label>Размер <input type="range" id="gif-text-size" min="8" max="48" value="16"></label><label>Обводка <input type="range" id="gif-text-ow" min="0" max="6" value="2"></label></div>
        <div class="row"><label>Цвет <input type="color" id="gif-text-color" value="#ffffff"></label><label>Контур <input type="color" id="gif-text-oc" value="#000000"></label></div>
        <div class="row"><label>X <input type="range" id="gif-text-x" min="0" max="100" value="50"></label><label>Y <input type="range" id="gif-text-y" min="0" max="100" value="85"></label></div>
        <label>Анимация <select id="gif-text-anim"><option value="none">Нет</option><option value="blink">Мигание</option><option value="slide">Прокрутка</option><option value="pulse">Пульс</option></select></label>
      </details>
      </div>
    </fieldset>`);
    dom.trimEnd.parentElement.insertAdjacentHTML('afterend','<span id="trim-info" class="muted"></span>');
    const refresh=()=>{stopPlay();rebuildTimeline();render();notifyEdit()};
    for(const id of ['brightness','contrast','saturation']){const el=tool('#gif-'+id);el.oninput=()=>{el.nextElementSibling.textContent=el.value+'%';drawStage();notifyEdit()};el.onchange=buildStrip}
    tool('#gif-bg').oninput=()=>{drawStage();notifyEdit()};tool('#gif-bg').onchange=buildStrip;
    tool('#gif-limit').onchange=()=>{pushUndo();refresh()};
    tool('#gif-mirror').onclick=e=>{pushUndo();mirror=!mirror;e.currentTarget.setAttribute('aria-pressed',String(mirror));refresh()};
    tool('#gif-reverse').onclick=e=>{pushUndo();reverse=!reverse;e.currentTarget.setAttribute('aria-pressed',String(reverse));state.cur=0;refresh()};
    tool('#gif-boomerang').onclick=e=>{pushUndo();boomerang=!boomerang;e.currentTarget.setAttribute('aria-pressed',String(boomerang));refresh()};
    tool('#gif-tools-toggle').onclick=e=>{const fs=tool('.gif-tools');const folded=fs.classList.toggle('gif-folded');e.currentTarget.setAttribute('aria-expanded',String(!folded));e.currentTarget.textContent=folded?'Показать инструменты':'Свернуть инструменты'};
    tool('#gif-rgb565').onchange=()=>{drawStage();buildStrip();notifyEdit()};
    for(const [id,n] of [['#frame-next',1],['#frame-prev',-1]])tool(id).onclick=()=>{stopPlay();setCur(state.cur+n)};
    const delay=tool('#frame-ms');delay.onfocus=stopPlay;delay.onkeydown=e=>{if(e.key==='Enter')delay.blur()};
    delay.onchange=()=>{pushUndo();delay.value=evenMs(+delay.value);if(state.seq||boomerang){ensureSeq();state.seq[state.cur].ms=+delay.value*state.speed}else{delays.set(state.timeline.items[state.cur].index,+delay.value*state.speed)}refresh()};
    tool('#frame-drop').onclick=()=>{if(state.timeline.count>1){pushUndo();if(state.seq||boomerang){ensureSeq();state.seq.splice(state.cur,1)}else excluded.add(state.timeline.items[state.cur].index);refresh()}};
    tool('#frame-dup').onclick=()=>{if(!state.timeline.count)return;if(state.timeline.count>=+tool('#gif-limit').value)return toast('Достигнут лимит. Уберите кадр или увеличьте лимит.');pushUndo();ensureSeq();const it=state.seq[state.cur];state.seq.splice(state.cur+1,0,{index:it.index,ms:it.ms});refresh()};
    tool('#frame-left').onclick=()=>{if(state.cur<=0||!state.timeline.count)return;pushUndo();ensureSeq();state.seq=core.moveAt(state.seq,state.cur,state.cur-1);state.cur--;refresh()};
    tool('#frame-right').onclick=()=>{if(state.cur>=state.timeline.count-1||!state.timeline.count)return;pushUndo();ensureSeq();state.seq=core.moveAt(state.seq,state.cur,state.cur+1);state.cur++;refresh()};
    tool('#gif-undo').onclick=undo;tool('#gif-redo').onclick=redo;
    for(const id of ['#gif-text-on','#gif-text-str','#gif-text-size','#gif-text-ow','#gif-text-color','#gif-text-oc','#gif-text-x','#gif-text-y','#gif-text-anim']){
      const el=tool(id);
      el.addEventListener('input',()=>{drawStage();notifyEdit()});
      el.addEventListener('change',()=>{drawStage();buildStrip();notifyEdit()});
    }
    for(const el of [dom.trimStart,dom.trimEnd,dom.speedEl,dom.zoomEl,tool('#gif-bg'),tool('#gif-brightness'),tool('#gif-contrast'),tool('#gif-saturation'),tool('#gif-text-size'),tool('#gif-text-ow'),tool('#gif-text-x'),tool('#gif-text-y')])gestureUndo(el);
    tool('#gif-clear').onclick=()=>{resetTools();state.cur=state.trimStart=0;state.trimEnd=state.frames.length;state.speed=1;dom.speedEl.value=1;state.mode=dom.modeSel.value='contain';dom.resetBtn.click();refreshControls();refresh()};
    for(const el of [dom.zoomEl,dom.modeSel])el.addEventListener('change',()=>{if(state.frames.length)buildStrip()});
    dom.resetBtn.addEventListener('click',()=>requestAnimationFrame(buildStrip));
    stageCanvas.addEventListener('pointerup',()=>requestAnimationFrame(buildStrip));
    let timer;stageCanvas.addEventListener('wheel',()=>{clearTimeout(timer);timer=setTimeout(buildStrip,160)});
  }
  /* Текстовый слой: параметры из элементов управления, состояние на кадре. */
  function textSpecNow(){
    if(!tool('#gif-text-on').checked)return null;
    return core.normalizeText({
      text:tool('#gif-text-str').value,
      x:+tool('#gif-text-x').value,y:+tool('#gif-text-y').value,
      size:+tool('#gif-text-size').value,
      color:tool('#gif-text-color').value,outline:tool('#gif-text-oc').value,
      outlineWidth:+tool('#gif-text-ow').value,
      animation:tool('#gif-text-anim').value
    });
  }
  function drawText(ctx,w,h,fidx,fcount){
    const s=textSpecNow();
    if(!s||!s.text)return;
    const f=core.textFrame(s,fidx||0,fcount||1);
    if(!f.visible)return;
    const k=h/OUT_H,size=s.size*k*f.scale;
    ctx.save();
    ctx.font='bold '+size+'px "Segoe UI",sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    const cx=f.x/100*w,cy=f.y/100*h;
    if(s.outlineWidth>0){ctx.lineWidth=s.outlineWidth*k;ctx.lineJoin='round';ctx.strokeStyle=s.outline;ctx.strokeText(s.text,cx,cy)}
    ctx.fillStyle=s.color;ctx.fillText(s.text,cx,cy);
    ctx.restore();
  }
  function paint(ctx,src,w,h,fidx,fcount){
    const fit=fitFor(src),scale=w/OUT_W;
    ctx.save();ctx.fillStyle=tool('#gif-bg').value;ctx.fillRect(0,0,w,h);
    if(mirror){ctx.translate(w,0);ctx.scale(-1,1)}
    const br=tool('#gif-brightness').value,ct=tool('#gif-contrast').value,sat=tool('#gif-saturation').value;
    if(br!=='100'||ct!=='100'||sat!=='100')ctx.filter=`brightness(${br}%) contrast(${ct}%) saturate(${sat}%)`;
    ctx.imageSmoothingQuality='high';ctx.drawImage(src.bitmap,fit.dx*scale,fit.dy*scale,fit.dw*scale,fit.dh*scale);ctx.restore();
    drawText(ctx,w,h,fidx,fcount);
    if(tool('#gif-rgb565').checked){
      const d=ctx.getImageData(0,0,w,h);
      core.rgb565Data(d.data);
      ctx.putImageData(d,0,0);
    }
  }
  function fitFor(src) {
    return core.fitRect(src.w, src.h, OUT_W, OUT_H, state.mode, state.zoom, state.panX, state.panY);
  }

  function drawStage() {
    stageCtx.clearRect(0, 0, stageCanvas.width, stageCanvas.height);
    if (!state.frames.length) return;
    var src = state.frames[state.timeline.items.length
      ? state.timeline.items[state.cur].index
      : state.trimStart] || state.frames[0];
    paint(stageCtx,src,stageCanvas.width,stageCanvas.height,state.cur,state.timeline.count);
  }

  function render() {
    drawStage();
    markStrip();
    updateStats();
  }

  function renderToRgb(src,i,count) {
    if (!outCtx) {
      outCanvas = document.createElement('canvas');
      outCanvas.width = OUT_W;
      outCanvas.height = OUT_H;
      outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    }
    paint(outCtx,src,OUT_W,OUT_H,i,count);
    return core.rgbaToRgb(outCtx.getImageData(0, 0, OUT_W, OUT_H).data);
  }

  /* --- воспроизведение --- */

  function setCur(i) {
    state.cur = clamp(i, 0, Math.max(0, state.timeline.count - 1));
    render();
  }

  function stopPlay() {
    state.playing = false;
    if (state.playTimer) { clearTimeout(state.playTimer); state.playTimer = 0; }
    dom.playBtn.textContent = 'Пуск';
  }

  function stepPlay() {
    if (!state.playing) return;
    var t = state.timeline;
    if (!t.count) { stopPlay(); return; }
    var next = (state.cur + 1) % t.count;
    setCur(next);
    state.playTimer = setTimeout(stepPlay, t.items[state.cur].ms || DEFAULT_MS);
  }

  function togglePlay() {
    if (state.playing) { stopPlay(); return; }
    if (!state.timeline.count) { toast('Сначала откройте файл'); return; }
    state.playing = true;
    dom.playBtn.textContent = 'Пауза';
    stepPlay();
  }

  /* --- сборка и отправка --- */

  async function buildPayload() {
    var t = state.timeline;
    if (!t.count) throw new Error('Нет кадров для отправки');
    var out = [];
    for (var i = 0; i < t.items.length; i++) {
      var src = state.frames[t.items[i].index];
      if (!src) throw new Error('Кадр ' + i + ' недоступен');
      out.push({ rgb: core.bytesToBase64(renderToRgb(src,i,t.count)), ms: t.items[i].ms });
    }
    return out;
  }

  async function onSend() {
    try {
      if (typeof window.sendGif !== 'function') {
        toast('sendGif недоступна в браузере (только редактор)');
        return;
      }
      var frames = await buildPayload();
      await window.sendGif(frames,state.fileName);
    } catch (err) {
      toast('Ошибка отправки: ' + (err && err.message ? err.message : err));
    }
  }

  async function onExport() {
    try {
      if (typeof window.exportGif !== 'function') {
        toast('exportGif недоступна в браузере (только редактор)');
        return;
      }
      var frames = await buildPayload();
      toast(await window.exportGif(frames) ? 'GIF экспортирован' : 'Сохранение отменено');
    } catch (err) {
      toast('Ошибка экспорта: ' + (err && err.message ? err.message : err));
    }
  }

  /* --- события --- */

  function bindEvents() {
    var d = dom;

    d.wrap.querySelectorAll('.gif-actions button,.gif-play').forEach(b=>b.disabled=true);
    d.wrap.querySelector('.gif-hint').onclick=()=>d.fileInput.click();
    d.openBtn.addEventListener('click', function () { d.fileInput.click(); });
    d.fileInput.addEventListener('change', function () {
      if (d.fileInput.files && d.fileInput.files[0]) loadFile(d.fileInput.files[0]);
      d.fileInput.value = '';
    });

    d.modeSel.addEventListener('change', function () {
      state.mode = d.modeSel.value === 'cover' ? 'cover' : 'contain';
      render();
      notifyEdit();
    });

    d.zoomEl.addEventListener('input', function () {
      state.zoom = clamp(parseFloat(d.zoomEl.value) || 1, MIN_ZOOM, MAX_ZOOM);
      d.zoomVal.textContent = '×' + state.zoom.toFixed(2);
      render();
      notifyEdit();
    });

    d.resetBtn.addEventListener('click', function () {
      state.zoom = 1; state.panX = 0; state.panY = 0;
      d.zoomEl.value = '1';
      d.zoomVal.textContent = '×1.00';
      render();
      notifyEdit();
    });

    /* Перетаскивание файла на панель */
    ['dragover', 'dragenter'].forEach(function (ev) {
      d.wrap.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    d.wrap.addEventListener('drop', function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) loadFile(f);
    });

    /* Панорамирование перетаскиванием по предпросмотру */
    var drag = null;
    stageCanvas.addEventListener('pointerdown', function (e) {
      if (!state.frames.length) return;
      drag = { x: e.clientX, y: e.clientY, px: state.panX, py: state.panY };
      stageCanvas.setPointerCapture(e.pointerId);
    });
    stageCanvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = (e.clientX - drag.x) * OUT_W / stageCanvas.clientWidth;
      var dy = (e.clientY - drag.y) * OUT_H / stageCanvas.clientHeight;
      state.panX = drag.px + (mirror?-dx:dx);
      state.panY = drag.py + dy;
      drawStage();
    });
    stageCanvas.addEventListener('pointerup', function (e) {
      if (drag) { stageCanvas.releasePointerCapture(e.pointerId); drag = null; render(); notifyEdit(); }
    });
    stageCanvas.addEventListener('wheel', function (e) {
      if (!state.frames.length) return;
      e.preventDefault();
      var k = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      state.zoom = clamp(state.zoom * k, MIN_ZOOM, MAX_ZOOM);
      d.zoomEl.value = String(state.zoom);
      d.zoomVal.textContent = '×' + state.zoom.toFixed(2);
      drawStage();
      notifyEdit();
    }, { passive: false });

    d.playBtn.addEventListener('click', togglePlay);
    d.scrub.addEventListener('input', function () {
      stopPlay();
      setCur(parseInt(d.scrub.value, 10) || 0);
    });

    d.trimStart.addEventListener('input', function () {
      var v = parseInt(d.trimStart.value, 10) || 0;
      state.trimStart = clamp(v, 0, Math.max(0, state.frames.length - 1));
      if (state.trimEnd <= state.trimStart) {
        state.trimEnd = Math.min(state.frames.length, state.trimStart + 1);
        d.trimEnd.value = String(state.trimEnd);
      }
      state.cur = 0;
      stopPlay();
      rebuildTimeline();
      render();
      notifyEdit();
    });
    d.trimEnd.addEventListener('input', function () {
      var v = parseInt(d.trimEnd.value, 10) || 0;
      state.trimEnd = clamp(v, 1, state.frames.length);
      if (state.trimEnd <= state.trimStart) {
        state.trimStart = Math.max(0, state.trimEnd - 1);
        d.trimStart.value = String(state.trimStart);
      }
      state.cur = 0;
      stopPlay();
      rebuildTimeline();
      render();
      notifyEdit();
    });

    d.speedEl.addEventListener('input', function () {
      state.speed = clamp(parseFloat(d.speedEl.value) || 1, 0.25, 4);
      d.speedVal.textContent = '×' + state.speed.toFixed(2);
      rebuildTimeline();
      render();
      notifyEdit();
    });

    d.sendBtn.addEventListener('click', onSend);      // только по нажатию
    d.exportBtn.addEventListener('click', onExport);
  }

  /* --- события для родителя и отмен действий --- */

  function notifyEdit(){
    try{ window.dispatchEvent(new Event('studio-media')); }catch(e){ /* среда без событий */ }
  }

  function updateUndoButtons(){
    if(!dom)return;
    tool('#gif-undo').disabled=!undoStack.length;
    tool('#gif-redo').disabled=!redoStack.length;
  }

  function snapshotState(){
    const v=id=>{const el=tool(id);return el?el.value:null};
    return JSON.stringify({
      trimStart:state.trimStart,trimEnd:state.trimEnd,speed:state.speed,cur:state.cur,
      mode:state.mode,zoom:state.zoom,panX:state.panX,panY:state.panY,
      mirror:mirror,reverse:reverse,boomerang:boomerang,
      excluded:Array.from(excluded),delays:Array.from(delays.entries()),seq:state.seq,
      limit:v('#gif-limit'),bg:v('#gif-bg'),
      brightness:v('#gif-brightness'),contrast:v('#gif-contrast'),saturation:v('#gif-saturation'),
      rgb565:tool('#gif-rgb565').checked,
      text:{on:tool('#gif-text-on').checked,str:v('#gif-text-str'),size:v('#gif-text-size'),ow:v('#gif-text-ow'),color:v('#gif-text-color'),oc:v('#gif-text-oc'),x:v('#gif-text-x'),y:v('#gif-text-y'),anim:v('#gif-text-anim')}
    });
  }
  function commitSnap(snap){
    if(!state.frames.length||snap===null||snap===undoStack[undoStack.length-1])return;
    undoStack.push(snap);
    if(undoStack.length>60)undoStack.shift();
    redoStack.length=0;
    updateUndoButtons();
  }
  function pushUndo(){ commitSnap(snapshotState()); }
  /* Непрерывные жесты (ползунки): снимок до начала жеста, фиксация по change. */
  function gestureUndo(el){
    let snap=null;
    el.addEventListener('pointerdown',()=>{snap=snapshotState()});
    el.addEventListener('input',()=>{if(snap===null)snap=snapshotState()});
    el.addEventListener('change',()=>{if(snap!==null){commitSnap(snap);snap=null}});
  }
  function applySnapshot(json){
    const s=JSON.parse(json);
    state.trimStart=s.trimStart;state.trimEnd=s.trimEnd;state.speed=s.speed;state.cur=s.cur||0;
    state.mode=s.mode||'contain';state.zoom=s.zoom||1;state.panX=s.panX||0;state.panY=s.panY||0;
    mirror=!!s.mirror;reverse=!!s.reverse;boomerang=!!s.boomerang;
    excluded.clear();(s.excluded||[]).forEach(x=>excluded.add(x));
    delays.clear();(s.delays||[]).forEach(en=>delays.set(en[0],en[1]));
    state.seq=s.seq?s.seq.map(it=>({index:it.index,ms:it.ms})):null;
    tool('#gif-limit').value=s.limit||'80';tool('#gif-bg').value=s.bg||'#000000';
    for(const id of ['brightness','contrast','saturation']){tool('#gif-'+id).value=s[id];tool('#gif-'+id).nextElementSibling.textContent=s[id]+'%'}
    tool('#gif-mirror').setAttribute('aria-pressed',String(mirror));
    tool('#gif-reverse').setAttribute('aria-pressed',String(reverse));
    tool('#gif-boomerang').setAttribute('aria-pressed',String(boomerang));
    tool('#gif-rgb565').checked=!!s.rgb565;
    const t=s.text||{};
    tool('#gif-text-on').checked=!!t.on;tool('#gif-text-str').value=t.str||'';
    tool('#gif-text-size').value=t.size||'16';tool('#gif-text-ow').value=t.ow||'2';
    tool('#gif-text-color').value=t.color||'#ffffff';tool('#gif-text-oc').value=t.oc||'#000000';
    tool('#gif-text-x').value=t.x!=null?t.x:'50';tool('#gif-text-y').value=t.y!=null?t.y:'85';
    tool('#gif-text-anim').value=t.anim||'none';
    dom.modeSel.value=state.mode;dom.zoomEl.value=String(state.zoom);
    dom.zoomVal.textContent='×'+Number(state.zoom).toFixed(2);
    dom.speedEl.value=String(state.speed);
    dom.speedVal.textContent='×'+Number(state.speed).toFixed(2);
    refreshControls();rebuildTimeline();render();notifyEdit();
  }
  function undo(){
    if(!undoStack.length){toast('Нечего отменять');return}
    const cur=snapshotState(),snap=undoStack.pop();
    redoStack.push(cur);updateUndoButtons();applySnapshot(snap);
  }
  function redo(){
    if(!redoStack.length){toast('Нечего возвращать');return}
    const cur=snapshotState(),snap=redoStack.pop();
    undoStack.push(cur);updateUndoButtons();applySnapshot(snap);
  }

  /* Ручной порядок: снимок текущего таймлайна в state.seq. */
  function ensureSeq(){
    state.seq=state.timeline.items.map(it=>({index:it.index,ms:it.ms*state.speed}));
    if(boomerang){boomerang=false;tool('#gif-boomerang').setAttribute('aria-pressed','false')}
    if(reverse){reverse=false;tool('#gif-reverse').setAttribute('aria-pressed','false')}
  }

  /* --- точка монтажа --- */

  /* --- публичные хуки редактора (CONTRACT.md) --- */

  async function studioOpen(name, frames) {
    if (typeof window.studioUI !== 'object' || typeof window.studioUI.bitmapFrames !== 'function') {
      throw new Error('studioUI.bitmapFrames недоступна');
    }
    if (!Array.isArray(frames) || !frames.length) {
      throw new Error('Нет кадров для открытия');
    }
    var bmps = await window.studioUI.bitmapFrames(frames);
    if (!Array.isArray(bmps) || bmps.length !== frames.length) {
      throw new Error('bitmapFrames вернула неверное число кадров');
    }
    setFrames(name || '', bmps);
  }

  window.gifStudio = {
    payload: async function () { return state.timeline.count ? buildPayload() : []; },
    name: function () { return state.fileName || ''; },
    open: studioOpen,
    undo: function () { undo(); },
    redo: function () { redo(); }
  };

  var mounted = false;

  function mountGif(root) {
    if (!root || mounted) return;
    mounted = true;
    dom = buildDom(root);
    mountTools();
    studioUI.mountHistory(setFrames);
    bindEvents();
    updateUndoButtons();
    render();
  }

  window.__gifCore = core;
  window.mountGif = mountGif;
})();