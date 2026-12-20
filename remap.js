(()=>{
'use strict';
const format='S98-0104/v1';
const names={}, codes={};
function register(n,code,name){codes[code]=n; names[n]=name;}
for(let i=0;i<26;i++){const c=String.fromCharCode(65+i);register(4+i,'Key'+c,c)}
for(let i=1;i<=10;i++) register(29+i,'Digit'+i%10,String(i%10));
for(let i=1;i<=12;i++) register(57+i,'F'+i,'F'+i);
for(let i=1;i<=9;i++) register(88+i,'Numpad'+i,'Num '+i);
function sequence(start,rows){rows.forEach((s,i)=>{if(s){const [code,name]=s.split('|');register(start+i,code,name||code)}})}
sequence(40,['Enter','Escape|Esc','Backspace','Tab','Space|Пробел','Minus|-','Equal|=','BracketLeft|[','BracketRight|]','Backslash|\\',null,'Semicolon|;','Quote|\'','Backquote|`','Comma|,','Period|.','Slash|/','CapsLock|Caps Lock']);
sequence(70,['PrintScreen|Print Screen','ScrollLock|Scroll Lock','Pause','Insert','Home','PageUp|Page Up','Delete','End','PageDown|Page Down','ArrowRight|→','ArrowLeft|←','ArrowDown|↓','ArrowUp|↑','NumLock|Num Lock','NumpadDivide|Num /','NumpadMultiply|Num *','NumpadSubtract|Num −','NumpadAdd|Num +','NumpadEnter|Num Enter']);
sequence(98,['Numpad0|Num 0','NumpadDecimal|Num .','IntlBackslash|ISO \\','ContextMenu|Меню']);
sequence(224,['ControlLeft|Ctrl','ShiftLeft|Shift','AltLeft|Alt','MetaLeft|Win','ControlRight|Правый Ctrl','ShiftRight|Правый Shift','AltRight|Правый Alt','MetaRight|Правый Win']);
const media={play:'Воспроизведение / пауза',prev:'Предыдущий трек',next:'Следующий трек',stop:'Стоп',mute:'Выключить звук',quieter:'Тише',louder:'Громче'};
const mouse={left:'Левая кнопка',right:'Правая кнопка',middle:'Средняя кнопка',double:'Двойной щелчок',back:'Кнопка 4',forward:'Кнопка 5',wheelUp:'Прокрутка вверх',wheelDown:'Прокрутка вниз'};
const system={'k:0:70':'Print Screen','k:0:73':'Insert','k:0:74':'Home','k:0:77':'End','k:8:7':'Рабочий стол','k:8:8':'Проводник','k:8:15':'Блокировка ПК','k:4:43':'Смена окна','k:1:6':'Копировать','k:1:25':'Вставить','k:1:27':'Вырезать','k:1:29':'Отменить ввод'};
const actions={...media,...mouse,off:'Отключена'};
const symbols={play:'▶Ⅱ',prev:'|◀',next:'▶|',stop:'■',mute:'Mute',louder:'Vol+',quieter:'Vol−',off:'Выкл','k:0:70':'Prt',wheelUp:'↥',wheelDown:'↧',left:'ЛКМ',right:'ПКМ',middle:'СКМ',back:'M4',forward:'M5',double:'×2'};
function fromEvent(e,pressed=0){
 const c=codes[e.code];if(!c)return null;
 const flags=[e.ctrlKey,e.shiftKey,e.altKey,e.metaKey];
 const mods=c>=224?0:flags.reduce((mask,down,i)=>{
  const left=1<<i,both=left|(left<<4);
  return down?mask|(pressed&both||left):mask;
 },0);
 return `k:${mods}:${c}`;
}
function describe(a){
 if(!a)return 'По умолчанию';
 if(Object.hasOwn(actions,a))return actions[a];
 const [kind,...numbers]=a.split(':'),[mask,c]=numbers.map(Number);
 if(kind==='multi')return numbers.map(n=>names[n]).join(' + ');
 return [...Array.from({length:8},(_,i)=>mask&(1<<i)?names[224+i]:'').filter(Boolean),names[c]].join(' + ');
}
function locked(k,layer){return [41,175].includes(k.code)||(layer==='fn'&&(k.fnLocked||[44,227].includes(k.code)))}
function validAction(a){
 if(typeof a!=='string'||a.length>24)return false;
 if(Object.hasOwn(actions,a))return true;
 const [kind,...parts]=a.split(':'),v=parts.map(Number);
 if(!parts.every((s,i)=>s===String(v[i])&&Number.isInteger(v[i])))return false;
 if(kind==='multi')return v.length>=2&&v.length<=3&&v.every(n=>n<224&&Object.hasOwn(names,n))&&new Set(v).size===v.length;
 return kind==='k'&&v.length===2&&v[0]>=0&&v[0]<=255&&Object.hasOwn(names,v[1])&&(!v[0]||v[1]<224);
}
function validate(p,keys){
 function fail(){throw Error('Некорректный профиль клавиш S98')}
 if(!p||p.format!==format||Object.keys(p).length!==3)fail();
 for(const layer of ['base','fn']){
  const map=p[layer];if(!map||Array.isArray(map)||typeof map!=='object')fail();
  for(const [id,a] of Object.entries(map)){
   const k=keys.find(k=>String(k.index)===id);if(!k||locked(k,layer)||!validAction(a))fail();
  }
 }
 return p;
}
if(typeof module!=='undefined'){module.exports={validate,describe,fromEvent};return}
window.mountRemap=root=>{
 const keys=window.KEYS, $=s=>root.querySelector(s), all=s=>root.querySelectorAll(s);
 const original=validate({format,base:{},fn:{}},keys);
 const clone=v=>JSON.parse(JSON.stringify(v));
 let profile=clone(original),initial=clone(original),layer='fn',selected=32,capture=false,held=false,writing=false,changed=false;
 const undo=[],redo=[],buttons=new Map(),origins={fn:'Пустой профиль',base:'Пустой профиль'};
 const sourceName=k=>names[k.code]||k.label;
 const selectedKey=()=>keys.find(k=>k.index===selected);
 const active=()=>held?'fn':layer;
 const size=m=>Object.keys(m).length;
 const different=l=>JSON.stringify(initial[l])!==JSON.stringify(profile[l]);
 root.innerHTML=`<div class="km-top row"><div class="km-layers row"><button id="km-base"></button><button id="km-fn"></button></div>
 <div class="row km-tools"><button id="km-undo" title="Отменить правку">↶ Отменить</button><button id="km-redo" title="Повторить правку">↷</button><button id="km-original">Очистить оба слоя в редакторе</button><button id="km-import">Импорт</button><button id="km-export">Экспорт</button><input id="km-file" type="file" accept=".json" hidden></div></div>
 <div class="km-layout"><div class="km-left"><div class="km-keyboard panel"><div class="row km-caption"><b id="km-heading"></b><span id="km-origin" class="muted"></span></div>
 <div class="km-scroll"><div class="km-board"></div></div>
 <div class="km-legend row"><span>Назначено</span><span>Выбрано</span><span>Защищено</span></div></div>
 <div class="km-listbar row"><div class="eyebrow" id="km-count"></div><span class="muted" id="km-edits"></span></div><div class="km-list"></div></div>
 <div class="km-right panel"><div class="km-edit"><div class="row km-title"><b id="km-source"></b><button id="km-reset">Сбросить</button></div>
 <div id="km-current" aria-live="polite"></div><button id="km-capture">Нажать сочетание</button>
 <div class="km-tabs"><button data-tab="media">Медиа</button><button data-tab="keyboard">Клавиши</button><button data-tab="system">Система</button><button data-tab="mouse">Мышь</button></div>
 <div id="km-options"></div>
 <div id="km-manual" hidden><label>Действие<select id="km-mode"><option value="key">Клавиша с модификаторами</option><option value="multi">Одновременное нажатие</option></select></label>
 <div class="km-mods row">${['Ctrl','Shift','Alt','Win'].map((m,i)=>`<button data-bit="${1<<i}" aria-pressed="false">${m}</button>`).join('')}</div>
 <div id="km-targets"></div><button id="km-assign">Назначить</button></div>
 <button id="km-disable">Отключить клавишу</button></div>
 <div class="km-commit"><p class="muted" id="km-note"></p><button class="primary" id="km-write"></button></div></div></div>`;
 const board=$('.km-board'),bounds=RgbCore.keysBounds(keys),bw=bounds.x1-bounds.x0,bh=bounds.y1-bounds.y0;
 board.style.aspectRatio=`${bw} / ${bh}`;
 function button(parent,text,click){const b=document.createElement('button');b.textContent=text;b.onclick=click;parent.appendChild(b);return b}
 function select(id){if(writing||held)return;stopCapture();selected=id;render()}
 for(const k of keys){
  const b=button(board,'',()=>select(k.index));b.className='km-key';b.dataset.index=k.index;
  const box=RgbCore.keyBox(k);
  for(const [field,n] of Object.entries({left:(box.x-bounds.x0)/bw,top:(box.y-bounds.y0)/bh,width:box.w/bw,height:box.h/bh}))b.style[field]=100*n+'%';
  b.append(document.createElement('span'),document.createElement('small'));buttons.set(k.index,b);
 }
 function snapshot(){return {profile:clone(profile),layer,selected}}
 function edit(next){
  validate(next,keys);if(writing||held||JSON.stringify(next)===JSON.stringify(profile))return;
  changed=true;undo.push(snapshot());if(undo.length>80)undo.shift();redo.length=0;profile=next;stopCapture();render();window.dispatchEvent(new Event('studio-edit'));
 }
 function assign(a){
  if(locked(selectedKey(),layer)||writing||held)return;
  const next=clone(profile);if(a)next[layer][selected]=a;else delete next[layer][selected];edit(next);
 }
 function step(from,to){if(!from.length||writing||held)return;stopCapture();to.push(snapshot());({profile,layer,selected}=from.pop());render();window.dispatchEvent(new Event('studio-edit'))}
 function render(){
  const l=active(),map=profile[l],isFn=l==='fn',title=isFn?'Fn':'Основной';
  for(const id of ['base','fn']){
   const b=$('#km-'+id);b.textContent=(id==='base'?'Основной':'Fn')+' · '+size(profile[id])+(different(id)?' *':'');b.setAttribute('aria-pressed',String(l===id));
  }
  $('#km-heading').textContent=held?'Fn · просмотр':isFn?'Слой Fn':'Основной слой';
  $('#km-origin').textContent=(different(l)?'Черновик':origins[l])+' · локально';
  const list=$('.km-list');list.replaceChildren();
  for(const k of keys){
   const b=buttons.get(k.index),a=map[k.index],name=(isFn?'Fn + ':'')+sourceName(k),protect=locked(k,l);
   b.disabled=protect;b.classList.toggle('mapped',!!a);b.classList.toggle('chosen',k.index===selected&&!protect);
   b.firstChild.textContent=({PgUp:'Pg↑',PgDn:'Pg↓',Enter:'↵'})[k.label]||k.label;b.lastChild.textContent=a?(symbols[a]||describe(a).replaceAll(' + ','+').replace('Ctrl+','^').replace('Shift+','⇧').replace('Alt+','⎇').replace('Win+','⊞')):'';
   b.title=name+' · '+(protect?'Защищено':describe(a));b.setAttribute('aria-label',b.title);
   if(a){const row=button(list,'',()=>select(k.index));row.className='km-item';row.setAttribute('aria-pressed',String(k.index===selected));
    const tag=document.createElement('b');tag.textContent=name;const txt=document.createElement('span');txt.textContent=describe(a);row.append(tag,txt);}
  }
  if(!size(map))list.textContent='Заводские действия. Выберите клавишу на схеме, чтобы изменить её назначение.';
  $('#km-count').textContent='Назначения · '+size(map);$('#km-edits').textContent=different(l)?'Есть правки в редакторе':'';
  $('#km-source').textContent=(isFn?'Fn + ':'')+sourceName(selectedKey());$('#km-current').textContent=describe(map[selected]);
  $('#km-reset').disabled=!map[selected];$('#km-undo').disabled=!undo.length;$('#km-redo').disabled=!redo.length;
  $('#km-original').disabled=JSON.stringify(profile)===JSON.stringify(original);
  $('#km-write').textContent='Записать слой «'+title+'»';$('#km-write').disabled=writing||held||capture;
  $('#km-note').textContent='Заменится весь слой «'+title+'». Второй слой не изменится. Профиль не считан с устройства.';
  $('.km-edit').inert=held||writing;
 }
 function tab(id){
  for(const b of all('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===id));
  const options=$('#km-options');options.replaceChildren();options.hidden=id==='keyboard';$('#km-manual').hidden=!options.hidden;
  for(const [a,text] of Object.entries(({media,system,mouse})[id]||{})){const b=button(options,text,()=>assign(a));b.dataset.action=a}
 }
 for(const b of all('[data-tab]'))b.onclick=()=>{stopCapture();tab(b.dataset.tab)};
 tab('media');
 const targets=[];
 for(let i=0;i<3;i++){
  const select=document.createElement('select');select.setAttribute('aria-label','Клавиша '+(i+1));
  if(i===2)select.add(new Option('Без третьей клавиши',''));
  for(const [code,name] of Object.entries(names))if(!i||+code<224)select.add(new Option(name,code));
  select.value=['4','5',''][i];targets.push(select);$('#km-targets').append(select);
 }
 const multi=()=>$('#km-mode').value==='multi';
 function targetMode(){const m=multi();$('.km-mods').hidden=m;targets[1].hidden=targets[2].hidden=!m;
  for(const opt of targets[0].options)opt.disabled=m&&+opt.value>=224;
  if(m&&+targets[0].value>=224)targets[0].value='4';
  for(const b of all('[data-bit]')){b.disabled=+targets[0].value>=224;if(b.disabled)b.setAttribute('aria-pressed','false')}
 }
 for(const b of all('[data-bit]'))b.onclick=()=>b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
 $('#km-mode').onchange=targets[0].onchange=targetMode;targetMode();
 $('#km-assign').onclick=()=>{
  const mask=[...all('[data-bit][aria-pressed=true]')].reduce((n,b)=>n|+b.dataset.bit,0);
  const a=multi()?'multi:'+targets.map(t=>t.value).filter(Boolean).join(':'):`k:${mask}:${targets[0].value}`;
  if(!validAction(a))return toast('Выберите разные клавиши');assign(a);
 };
 $('#km-reset').onclick=()=>assign(null);$('#km-disable').onclick=()=>assign('off');
 $('#km-undo').onclick=()=>step(undo,redo);$('#km-redo').onclick=()=>step(redo,undo);
 $('#km-original').onclick=()=>edit(clone(original));
 for(const id of ['base','fn'])$('#km-'+id).onclick=()=>{
  if(held||writing)return;layer=id;stopCapture();if(locked(selectedKey(),layer))selected=32;render();
 };
 let pressed=0;
 root.addEventListener('pointerdown',e=>{if(capture&&e.target!==$('#km-capture'))stopCapture()},true);
 function stopCapture(){pressed=0;capture=false;$('#km-capture').textContent='Нажать сочетание';$('#km-capture').setAttribute('aria-pressed','false');$('#km-write').disabled=writing||held}
 $('#km-capture').onclick=()=>{
  if(capture)return stopCapture();capture=true;$('#km-capture').textContent='Нажмите клавиши · Esc — отмена';$('#km-capture').setAttribute('aria-pressed','true');$('#km-write').disabled=true;
 };
 // A keyboard that handles Fn internally sends no Fn event to Windows.
 window.addEventListener('keydown',e=>{
  if(root.hidden||writing||e.repeat)return;
  if(capture){e.preventDefault();e.stopPropagation();if(e.code==='Escape')return stopCapture();
   if(codes[e.code]>=224){pressed|=1<<(codes[e.code]-224);return}
   const a=fromEvent(e,pressed);if(!a)return toast('Выберите действие из каталога');stopCapture();assign(a);
  }else if(e.key==='Fn'&&layer==='base'&&!held){held=true;render()}
 },true);
 function release(){if(held){held=false;render()}}
 window.addEventListener('keyup',e=>{if(capture&&codes[e.code]>=224)pressed&=~(1<<(codes[e.code]-224));if(e.key==='Fn')release()});window.addEventListener('blur',()=>{stopCapture();release()});
 new MutationObserver(()=>{if(root.hidden){stopCapture();release()}}).observe(root,{attributes:true,attributeFilter:['hidden']});
 $('#km-export').onclick=async()=>{try{if(await saveScheme(profile))toast('Оба слоя сохранены')}catch(e){toast(e.message)}};
 $('#km-import').onclick=()=>$('#km-file').click();
 $('#km-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{if(file.size>65536)throw Error();edit(validate(JSON.parse(await file.text()),keys));toast('Загружены оба слоя. Записи в клавиатуру не было.')}catch{toast('Некорректный профиль клавиш S98')}
 };
 $('#km-write').onclick=async()=>{
  if(writing||held||capture)return;
  const l=layer,map=clone(profile[l]);writing=true;root.inert=true;
  try{if(await sendLayer(l,map)){initial[l]=map;origins[l]='Передано из Studio'}}finally{writing=false;root.inert=false;render()}
 };
 async function restore(){
  try{const saved=await window.pywebview.api.last_layers();if(changed||writing)return;
   const restored=validate({...original,...saved},keys);profile=clone(restored);initial=clone(restored);
   for(const l of Object.keys(saved))origins[l]='Последняя отправка';render();
  }catch{toast('Не удалось открыть локальные назначения. Проверьте профиль перед записью.')}
 }
 window.keysStudio={snapshot:()=>clone(profile),restore:p=>{changed=true;edit(clone(validate(p,keys)))},
   select:id=>{const key=keys.find(k=>k.index===id);if(key&&!locked(key,layer))select(id)},
   sent:(l,map)=>{initial[l]=clone(map);origins[l]='Передано из Studio';render()},
   capturing:()=>capture,undo:()=>step(undo,redo),redo:()=>step(redo,undo)};
 if(window.pywebview?.api)restore();else window.addEventListener('pywebviewready',restore,{once:true});
 render();
};
})();