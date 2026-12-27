(()=>{
'use strict';
const $=s=>document.querySelector(s), api=()=>window.pywebview?.api;
const empty=()=>({profiles:{},draft:null,last:null,options:{}});
const defaults={page:'overview',case:'auto',accent:'mint',resume:true};
const snapshot=clip=>({rgb:rgbStudio.snapshot(),keys:keysStudio.snapshot(),clip});
const nav=page=>$(`nav [data-page="${page}"]`).click();
const count=keys=>Object.keys(keys).length;
function node(tag,text){const e=document.createElement(tag);e.textContent=text;return e}
function browserRead(){try{return JSON.parse(localStorage.getItem('S98.projects'))||empty()}catch{return empty()}}
function browserWrite(part){localStorage.setItem('S98.projects',JSON.stringify({...browserRead(),...part}))}
function timeLabel(ref){return ref?`${ref.count} кадр. · ${(ref.ms/1000).toFixed(2)} с`:'Без экрана'}
function buttons(root){
 root.innerHTML=`<div class="ov-top"><div><div class="eyebrow">JINGSU S98 &nbsp; / &nbsp; <span id="ov-connection">Редактор</span></div><h1 id="ov-title">Моя клавиатура</h1></div><div class="row"><button id="ov-last">Последняя запись</button><button id="ov-draft" aria-pressed="true">В редакторе</button></div></div>
 <div class="ov-layout"><div><section class="panel ov-left"><div class="ov-toolbar"><span class="eyebrow" id="ov-source">Предпросмотр</span><div><button id="ov-rgb">Изменить цвета</button><button id="ov-keys">Назначить клавиши</button></div></div><div class="ov-board"></div><div class="ov-meta"><span class="muted" id="ov-info"></span><span class="muted">Клавиша — назначение · дисплей — GIF</span></div></section>
 <div class="ov-shortcuts"><button data-open="rgb"><b>Подсветка</b><span class="muted" id="ov-colors"></span></button><button data-open="gif"><b>Экран</b><span class="muted" id="ov-clip"></span></button><button data-open="remap"><b>Назначения</b><span class="muted" id="ov-count"></span></button></div></div>
 <aside class="panel ov-profiles"><h2>Мои профили</h2><button id="new-profile">+ Сохранить из редакторов</button><p class="muted ov-empty">Соберите подсветку, оба слоя клавиш и анимацию в один профиль.</p><div id="profile-list"></div><div id="profile-controls" hidden><button id="profile-load">Открыть в редакторах</button><div class="ov-actions"><button id="profile-replace">Обновить</button><button id="profile-delete">Удалить</button></div><hr><button class="primary" id="profile-send">Записать на S98…</button><p id="profile-status" class="muted">Сначала выберите, какие части записать.</p></div></aside></div>`;
 for(const b of root.querySelectorAll('[data-open]'))b.onclick=()=>nav(b.dataset.open);
 $('#ov-rgb').onclick=()=>nav('rgb');$('#ov-keys').onclick=()=>nav('remap');
 const board=$('.ov-board'),boxes=KEYS.map(k=>RgbCore.keyBox(k));
 const x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y)),w=Math.max(...boxes.map(b=>b.x+b.w))-x,h=Math.max(...boxes.map(b=>b.y+b.h))-y;
 board.style.aspectRatio=`${w}/${h}`;
 KEYS.forEach((k,i)=>{const b=node('button',k.label),r=boxes[i];b.className='ov-key';b.dataset.index=k.index;b.title=`${k.label} · открыть назначения`;
  Object.assign(b.style,{left:(r.x-x)*100/w+'%',top:(r.y-y)*100/h+'%',width:r.w*100/w+'%',height:r.h*100/h+'%'});
  b.tabIndex=-1;b.onclick=()=>{nav('remap');keysStudio.select(k.index)};board.append(b)});
 studioUI.decorate(board);
 const audio=async kind=>{
  if(!api()?.audio)return toast('Громкость Windows доступна в S98 Studio.exe');
  try{if(!await api().audio(kind))toast('Windows не приняла команду громкости')}catch{toast('Не удалось изменить громкость')}
 };
 const knob=board.querySelector('.s98-knob');
 knob.addEventListener('wheel',e=>{if(!e.deltaY)return;e.preventDefault();audio(e.deltaY<0?'up':'down')},{passive:false});
 knob.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();audio(e.key==='ArrowUp'?'up':'down')}});
 for(const [part,caption,click] of [['screen','Редактор экрана',()=>nav('gif')],['knob','Громкость Windows · колесо или ↑ ↓ · нажатие выключает и возвращает звук',()=>audio('mute')]]){
  const el=board.querySelector('.s98-'+part);el.removeAttribute('aria-hidden');el.setAttribute('role','button');el.tabIndex=0;el.title=caption;el.ariaLabel=caption;el.onclick=click;el.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();click()}};
 }
}
window.mountWorkspace=({send,modes})=>{
 const root=$('#overview');buttons(root);window.mountTester?.($('#tester'));
 const status=$('#autosave'), parts=$('#parts-dialog'),form=$('#profile-dialog'),name=$('#profile-title');
 let data=empty(),opts={...defaults},page='overview',active='',view='draft',clip=null,latest=null,layers={},loaded=false,restoring=false,working=false;
 let version=0,stored=0,mediaVersion=0,mediaSaved=0,timer,animation,paintVersion=0,queue=Promise.resolve(),configQueue=Promise.resolve();
 const native=()=>!!api()?.workspace;
 const frameSource=ref=>ref.history?api().open_clip(ref.id):api().read_media(ref);
 function notify(text,ok){status.textContent=text;status.dataset.saved=ok?'yes':'no'}
 function edited(media=false){
  if(!loaded||restoring)return;
  version++;if(media)mediaVersion++;
  notify('Изменения в редакторе…',false);clearTimeout(timer);timer=setTimeout(()=>flush().catch(()=>{}),media?1350:480);
 }
 function flush(force=false){
  clearTimeout(timer);
  queue=queue.catch(()=>{}).then(async()=>{
   if(!loaded||restoring||(!force&&stored===version))return;
   const v=version,m=mediaVersion;notify('Сохраняю черновик…',false);
   const doc=snapshot(clip);
   if(native()&&m!==mediaSaved){
    const title=gifStudio.name(),frames=await gifStudio.payload();
    doc.clip=frames.length?await api().save_media(title,frames):null;
   }
   if(native())await api().save_draft(doc);else browserWrite({draft:doc});
   clip=doc.clip;mediaSaved=m;stored=v;data.draft=doc;
   if(version===v)notify(native()?'Черновик сохранён на ПК':'В браузере сохранены цвета и клавиши',true);
  }).catch(e=>{notify('Черновик не сохранён · Ctrl + S — повторить',false);throw e});
  return queue;
 }
 function options(save=true){
  document.documentElement.dataset.case=opts.case;document.documentElement.dataset.accent=opts.accent;
  $('#case-option').value=opts.case;$('#accent-option').value=opts.accent;$('#resume-option').checked=opts.resume;
  if(!save||!loaded)return;
  const o={...opts,page};configQueue=configQueue.then(()=>native()?api().configure(o):browserWrite({options:o})).catch(()=>toast('Не удалось сохранить настройки'));
 }
 function profiles(){
  const list=$('#profile-list');list.replaceChildren();const entries=Object.entries(data.profiles);
  $('.ov-empty').hidden=!!entries.length;$('#profile-controls').hidden=!active;
  for(const [title,doc] of entries){
   const b=node('button',''),bar=node('i','');bar.style.background=`linear-gradient(90deg,${KEYS.filter(k=>k.y===82||k.y===120).map(k=>doc.rgb.map[k.id]).join(',')||Object.values(doc.rgb.map).slice(0,16).join(',')})`;
   b.append(node('b',title),bar,node('span',`${count(doc.keys.base)+count(doc.keys.fn)} назнач. · ${timeLabel(doc.clip)}`));
   b.setAttribute('aria-pressed',String(title===active));b.onclick=()=>{if(working)return;active=title;view='profile';$('#profile-status').textContent='Предпросмотр. Редакторы и клавиатура не изменены.';profiles();render()};list.append(b);
  }
 }
 function animate(frames,token){
  if(!frames?.length||token!==paintVersion||root.hidden)return;
  const screen=$('.ov-board .s98-screen'),c=document.createElement('canvas');c.width=240;c.height=135;screen.append(c);
  const ctx=c.getContext('2d');let n=0;
  function show(){if(token!==paintVersion||root.hidden)return;const f=frames[n++%frames.length];if(!document.hidden)ctx.drawImage(studioUI.toCanvas(f.rgb,240,135),0,0);
   if(frames.length>1&&!matchMedia('(prefers-reduced-motion: reduce)').matches)animation=setTimeout(show,Math.max(f.ms,24));}
  show();
 }
 function render(){
  const token=++paintVersion;clearTimeout(animation);$('.ov-board canvas')?.remove();if(root.hidden)return;
  const last=view==='last',profile=view==='profile'&&active?data.profiles[active]:null;
  const doc=profile||snapshot(clip),ref=last?latest:doc.clip,map=last?data.last?.map:doc.rgb.map;
  const effect=last?data.last?.effect:null;
  $('#ov-title').textContent=profile?active:last?'Последняя запись из Studio':'Моя клавиатура';
  $('#ov-source').textContent=profile?'Профиль · предпросмотр':last?'Локальная история · не чтение устройства':'Черновик · предпросмотр';
  for(const key of KEYS){const el=$(`.ov-key[data-index="${key.index}"]`),hex=effect?(effect.mode===1?effect.color:null):map?.[key.id];
   const color=hex||'#30363b';el.style.backgroundColor=color;el.style.color=RgbCore.luminance(color)>.45?'#111919':'#f6fcfb';el.style.boxShadow=hex?`inset 0 1px 1px #fff3,inset 0 -.36cqw .13cqw #0004,0 0 .58cqw ${hex}62`:'';
  }
  $('#ov-info').textContent=last?(data.last?`Подсветка · ${new Date(data.last.when).toLocaleString('ru-RU')}`:'Записи подсветки ещё нет'):'96 клавиш · 240 × 135';
  $('#ov-colors').textContent=effect?`Эффект: ${modes[effect.mode]}`:map?`${new Set(Object.values(map)).size} цветов`:'Нет данных';
  $('#ov-count').textContent=['base','fn'].map(l=>`${l==='fn'?'Fn':'Основной'}: ${last?(layers[l]?count(layers[l]):'—'):count(doc.keys[l])}`).join(' · ');
  $('#ov-clip').textContent=ref?.name||'Нет анимации';
  $('#ov-last').setAttribute('aria-pressed',String(last));$('#ov-draft').setAttribute('aria-pressed',String(!last&&!profile));
  if(ref&&native())frameSource(ref).then(f=>animate(f,token)).catch(()=>{if(token===paintVersion)$('#ov-clip').textContent='Запись не найдена'});
 }
 async function refreshHistory(){
  if(!native())return;
  const [w,g,k]=await Promise.all([api().workspace(),api().gallery(),api().last_layers()]);data.last=w.last;latest=g.length?{...g[0],history:true}:null;layers=k;
 }
 async function restore(doc){
  restoring=true;
  try{
   const frames=doc.clip?await frameSource(doc.clip):null;
   rgbStudio.restore(structuredClone(doc.rgb));keysStudio.restore(doc.keys);
   if(frames){await gifStudio.open(doc.clip.name,frames);clip=doc.clip}
  }finally{restoring=false}
 }
 function guarded(fn){return async()=>{if(working||!loaded)return;working=true;try{await fn()}catch(err){toast(err.message||'Ошибка библиотеки')}finally{working=false}}}
 function choose(mode){
  if(working||!loaded)return;form.dataset.mode=mode;const del=mode==='delete';name.hidden=mode!=='new';name.value=mode==='new'?'':active;
  $('#profile-heading').textContent=del?`Удалить «${active}»?`:mode==='new'?'Новый профиль':`Обновить «${active}»?`;
  $('#profile-note').textContent=del?'Черновик и клавиатура не изменятся.':native()?'Сохранятся цвета, оба слоя клавиш и готовые кадры из редактора экрана.':'В браузере сохраняются только цвета и клавиши. Для профилей с GIF запустите EXE.';
  $('#profile-ok').textContent=del?'Удалить':mode==='new'?'Сохранить':'Заменить';form.showModal();if(!name.hidden)name.focus();
 }
 $('#new-profile').onclick=()=>choose('new');$('#profile-replace').onclick=()=>choose('replace');$('#profile-delete').onclick=()=>choose('delete');
 $('#profile-cancel').onclick=()=>form.close();name.onkeydown=e=>{if(e.key==='Enter')$('#profile-ok').click()};
 $('#profile-ok').onclick=guarded(async()=>{
  const title=name.value.trim(),mode=form.dataset.mode;
  if(!title||['__proto__','constructor','prototype'].includes(title)||mode==='new'&&Object.hasOwn(data.profiles,title)){$('#profile-note').textContent='Введите другое, свободное название.';return}
  const next={...data.profiles};$('#profile-ok').disabled=true;
  try{
   if(mode==='delete'){if(native())await api().drop_profile(title);delete next[title]}
   else{
    if(native()&&gifStudio.name()&&!clip)mediaVersion++;
    await flush(true);const doc=structuredClone(data.draft);if(native())await api().put_profile(title,doc);next[title]=doc;
   }
   if(!native())browserWrite({profiles:next});data.profiles=next;active=mode==='delete'?'':title;view=active?'profile':'draft';form.close();profiles();render();toast(active?'Профиль сохранён':'Профиль удалён');
  }catch(e){$('#profile-note').textContent=e.message||'Не удалось сохранить профиль'}finally{$('#profile-ok').disabled=false}
 });
 $('#profile-load').onclick=guarded(async()=>{
  await flush();const doc=data.profiles[active];await restore(doc);version++;await flush(true);view='draft';render();toast(doc.clip?'Профиль открыт. Настройки на клавиатуре не изменились.':'Цвета и клавиши открыты. Экран не изменён.');
 });
 const components=[['rgb','Подсветка'],['base','Основной слой'],['fn','Слой Fn'],['gif','Экран']];
 $('#profile-send').onclick=()=>{
  if(working||!active)return;const doc=data.profiles[active];$('#parts-name').textContent=active;const box=$('#parts-choices');box.replaceChildren();$('#parts-ok').disabled=true;
  for(const [part,label] of components){const row=node('label',''),input=document.createElement('input');input.type='checkbox';input.id='part-'+part;input.disabled=part==='gif'&&!doc.clip;
   input.onchange=()=>$('#parts-ok').disabled=!box.querySelector('input:checked');
   const info=part==='rgb'?'96 клавиш':part==='gif'?timeLabel(doc.clip):count(doc.keys[part])?`${count(doc.keys[part])} назнач.`:'сброс всех назначений';
   row.append(input,node('span',label+' · '+info));box.append(row)}parts.showModal();
 };
 $('#parts-cancel').onclick=()=>parts.close();
 $('#parts-ok').onclick=guarded(async()=>{
  const doc=structuredClone(data.profiles[active]),selected=components.filter(([part])=>$('#part-'+part).checked);parts.close();if(!selected.length)return;
  const log=$('#profile-status'),done=[];log.textContent='Подготовка…';$('main').inert=true;$('header').inert=true;
  try{
   const frames=selected.some(([p])=>p==='gif')?await frameSource(doc.clip):null;
   for(const [part,label] of selected){log.textContent='Запись: '+label;
    const ok=part==='rgb'?await send('rgb',doc.rgb.map):part==='gif'?await send('gif',{name:doc.clip.name,frames}):await send('keys',{layer:part,map:doc.keys[part]});
    if(!ok)break;done.push(label);
   }
  }finally{
   $('main').inert=false;$('header').inert=false;
   log.textContent=(done.length<selected.length?'Остановлено. ':'')+(done.length?'Записано: '+done.join(', '):'Нет подтверждённых записей.');
  }
 });
 $('#ov-last').onclick=guarded(async()=>{await refreshHistory();view='last';render()});$('#ov-draft').onclick=()=>{view='draft';render()};
 $('#preferences').onclick=()=>$('#prefs-dialog').showModal();$('#preferences-close').onclick=()=>$('#prefs-dialog').close();
 $('#case-option').onchange=e=>{opts.case=e.target.value;options()};$('#accent-option').onchange=e=>{opts.accent=e.target.value;options()};$('#resume-option').onchange=e=>{opts.resume=e.target.checked;options()};
 $('#backup').onclick=guarded(async()=>{const info=$('#backup-info');if(!native()){info.textContent='Резервная копия доступна в S98 Studio.exe.';return}try{await flush(true);info.textContent=await api().backup_studio()?'Архив сохранён и проверен. Инструкция — внутри.':'Сохранение отменено.'}catch{info.textContent='Не удалось создать архив. Проверьте доступ к папке.'}});
 window.addEventListener('studio-edit',()=>edited());window.addEventListener('studio-media',()=>edited(true));
 window.addEventListener('studio-sent',e=>{const {action,payload}=e.detail;if(action==='keys')keysStudio.sent(payload.layer,payload.map);if(native())refreshHistory().then(()=>{if(!root.hidden&&view==='last')render()}).catch(()=>{})});
 for(const b of document.querySelectorAll('nav button'))b.addEventListener('click',()=>{
  page=b.dataset.page;if(!loaded)return;options();clearTimeout(animation);
  if(page==='overview'){view='draft';render();flush().then(()=>{if(!root.hidden)render()}).catch(()=>{})}
 });
 window.addEventListener('keydown',e=>{
  if(!e.ctrlKey||e.altKey||e.repeat||keysStudio.capturing()||page==='tester'||$('dialog[open]')||working)return;
  if(e.code==='KeyS'){e.preventDefault();flush(true).catch(()=>toast('Не удалось записать черновик'));return}
  if(e.target.matches('input:not([type=range]),textarea,[contenteditable]'))return;
  const editor={rgb:window.rgbStudio,remap:keysStudio,gif:window.gifStudio}[page],key=e.code==='KeyY'||e.code==='KeyZ'&&e.shiftKey?'redo':e.code==='KeyZ'?'undo':'';
  if(key&&editor?.[key]){e.preventDefault();editor[key]()}
 });
 async function init(){
  try{
   if(native()){data=await api().workspace();await refreshHistory()}else data=browserRead();
   opts={...defaults,...data.options};options(false);
   if(data.draft)await restore(data.draft);
   profiles();view=data.draft?'draft':(latest||data.last)?'last':'draft';render();
   if(page==='overview'&&opts.resume&&opts.page!=='overview'&&location.hash!=='#keys')nav(opts.page);
   notify(native()?'Автосохранение на ПК':'Предпросмотр · без USB',true);
  }catch(e){notify('Не удалось открыть рабочее пространство',false);console.error(e)}finally{loaded=true;root.dataset.ready='true'}
 }
 if(api()?.workspace||!document.documentElement.hasAttribute('data-native'))init();else window.addEventListener('pywebviewready',init,{once:true});
};
})();