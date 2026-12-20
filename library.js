(()=>{
'use strict';
const api=()=>window.pywebview?.api, $=s=>document.querySelector(s);
function create(tag,cls,text){const e=document.createElement(tag);e.className=cls;if(text)e.textContent=text;return e}
const mode=$('#theme');
function paint(theme){
 document.documentElement.dataset.theme=theme;
 mode.title=mode.ariaLabel=theme==='light'?'Включить тёмную тему':'Включить светлую тему';
 mode.setAttribute('aria-pressed',String(theme==='light'));
}
function browserSettings(){try{return JSON.parse(localStorage.getItem('S98.library.v1'))||{theme:'dark',presets:[]}}catch{return {theme:'dark',presets:[]}}}
async function save(method,value){
 if(api()?.settings)return api()[method](value);
 const s=browserSettings();
 if(method==='set_theme')s.theme=value;
 else {s.presets=s.presets.filter(x=>x.name!==(value.name||value));if(method==='save_preset')s.presets.push(value)}
 localStorage.setItem('S98.library.v1',JSON.stringify(s));
}
mode.onclick=async()=>{
 const theme=document.documentElement.dataset.theme==='light'?'dark':'light';paint(theme);
 try{await save('set_theme',theme)}catch{toast('Не удалось запомнить тему')}
};
function decorate(stage){
 const shell=create('div','s98-case');stage.before(shell);shell.append(stage);
 const screen=create('div','s98-screen'),time=create('time',''),led=create('div','s98-led');
 screen.append(time,led);stage.append(screen,create('div','s98-knob'));
 screen.setAttribute('aria-hidden','true');
 const update=()=>time.textContent=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});update();setInterval(update,15000);
 if(stage.classList.contains('km-board'))for(const k of KEYS){
  const key=stage.querySelector(`[data-index="${k.index}"]`);
  key.classList.add([41,40,44,79,80,81,82,88].includes(k.code)?'cap-accent':(k.code>=224||[175,42,43,57,62,63,64,65,75,76,78,83,84,85,86,87].includes(k.code))?'cap-mod':'cap-white');
 }
}
let savedItems=[];
function mountPresets({select,read,apply}){
 const group=document.createElement('optgroup');group.label='Мои пресеты';select.appendChild(group);
 const remove=$('#delete-preset'), modal=$('#preset-dialog'),input=$('#preset-name'), ok=$('#preset-ok');
 let items=[],deleting=false;
 function current(){return items.find(x=>'user:'+x.name===select.value)}
 function fill(list,value){
  items=savedItems=list;group.replaceChildren();group.hidden=!items.length;
  for(const item of items)group.append(new Option(item.name,'user:'+item.name));
  select.value=value;if(select.selectedIndex<0)select.value='0';remove.hidden=!current();
  queueMicrotask(()=>window.dispatchEvent(new Event('presets-updated')));
 }
 function show(del){
  deleting=del;input.value=del?current().name:'';input.hidden=del;
  $('#preset-title').textContent=del?'Удалить «'+input.value+'»?':'Сохранить в пресеты';
  $('#preset-msg').textContent=del?'Цвета в редакторе и на клавиатуре не изменятся.':'Сохранятся цвета всех клавиш, точки градиента, угол и яркость.';
  ok.textContent=del?'Удалить':'Сохранить';modal.showModal();if(!del)input.focus();
 }
 $('#save-preset').onclick=()=>show(false);remove.onclick=()=>show(true);
 select.addEventListener('change',()=>{const item=current();remove.hidden=!item;if(item)apply(structuredClone(item))});
 input.oninput=()=>{ok.textContent=items.some(p=>p.name===input.value.trim())?'Заменить':'Сохранить'};
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();ok.click()}};
 $('#preset-cancel').onclick=()=>modal.close();
 ok.onclick=async()=>{
  const name=input.value.trim();if(!name){input.focus();return}
  const next=items.filter(x=>x.name!==name);ok.disabled=true;
  try{
   if(deleting)await save('remove_preset',name);
   else{const item={name,...structuredClone(read())};await save('save_preset',item);next.push(item)}
   fill(next,deleting?'0':'user:'+name);modal.close();toast(deleting?'Пресет удалён':'Пресет сохранён');
  }catch(e){$('#preset-msg').textContent=e.message||'Ошибка сохранения'}finally{ok.disabled=false}
 };
 async function init(){
  try{const s=api()?.settings?await api().settings():browserSettings();paint(s.theme);fill(s.presets,select.value)}catch{toast('Не удалось прочитать библиотеку')}
 }
 init();window.addEventListener('pywebviewready',init,{once:true});
}
function toCanvas(data,width,height){
 const c=document.createElement('canvas');c.width=width;c.height=height;
 const g=c.getContext('2d'),im=g.createImageData(width,height),raw=atob(data);
 if(raw.length!==width*height*3)throw Error('Повреждённый кадр');
 for(let i=0,j=0;i<raw.length;i+=3,j+=4){im.data[j]=raw.charCodeAt(i);im.data[j+1]=raw.charCodeAt(i+1);im.data[j+2]=raw.charCodeAt(i+2);im.data[j+3]=255}
 g.putImageData(im,0,0);return c;
}
async function bitmapFrames(frames){
 const out=[];try{for(const f of frames)out.push({bitmap:await createImageBitmap(toCanvas(f.rgb,240,135)),ms:f.ms});return out}
 catch(e){out.forEach(f=>f.bitmap.close());throw e}
}
function mountHistory(load){
 const dlg=$('#history'),list=$('#history-list');
 async function refresh(){
  list.replaceChildren();if(!api()?.gallery){list.textContent='История загрузок доступна в S98 Studio.exe.';return}
  const id=loadId,data=await api().gallery();if(id!==loadId)return;
  if(!data.length)list.textContent= 'Здесь появятся анимации и картинки после успешной записи на экран.';
  for(const item of data){
   const row=create('div','history-row'),desc=create('div','history-desc'),open=create('button','','Открыть'),remove=create('button','remove-clip','Удалить');
   const thumb=toCanvas(item.thumb,80,45);
   desc.append(create('b','',item.name),create('span','muted',`${new Date(item.uploaded).toLocaleString('ru-RU')} · ${item.count} кадр. · ${(item.ms/1000).toFixed(2)} с`));
   row.append(thumb,desc,open,remove);list.append(row);
   open.onclick=async()=>{open.disabled=true;try{const frames=await api().open_clip(item.id);await load(item.name,await bitmapFrames(frames));dlg.close()}catch{desc.textContent='Не удалось открыть анимацию'}finally{open.disabled=false}};
   remove.onclick=async()=>{if(remove.textContent==='Удалить'){remove.textContent='Точно удалить?';setTimeout(()=>remove.textContent='Удалить',3500);return}
    try{await api().remove_clip(item.id);await refresh()}catch{desc.textContent='Не удалось удалить запись'}};
  }
 }
 const legacy=document.createElement('button');legacy.textContent='Из S98 Driver';legacy.id='open-legacy';
 const nativeHistory=document.createElement('button');nativeHistory.textContent='Мои загрузки';
 const tabs=create('div','row history-tabs');tabs.append(nativeHistory,legacy);list.before(tabs);
 let loadId=0;
 function switchTab(stock){
  nativeHistory.setAttribute('aria-pressed',String(!stock));legacy.setAttribute('aria-pressed',String(stock));++loadId;
  dlg.querySelector('p').textContent=stock?'Исходники на этом ПК. По ним нельзя определить, какие анимации были записаны на клавиатуру.':'Открытие записи не меняет экран. Чтобы вернуть анимацию, нажмите «Загрузить на экран».';
 }
 nativeHistory.onclick=()=>{switchTab(false);refresh().catch(()=>list.textContent='Не удалось прочитать историю')};
 legacy.onclick=async()=>{
  switchTab(true);const id=loadId;list.textContent='Ищу сохранённые кадры…';
  try{
   const records=await api().legacy_gallery();if(id!==loadId)return;
   list.textContent=records.length?'':'На этом ПК нет доступных исходников S98 Driver.';
   for(const item of records){
    const row=create('div','history-row'),desc=create('div','history-desc'),open=create('button','','Открыть'),img=document.createElement('img');
    img.src='data:image/png;base64,'+item.preview;img.width=80;img.height=45;img.style.objectFit='contain';img.alt='';
    desc.append(create('b','',item.name),create('span','muted',`${item.count} кадр. · ${(item.ms/1000).toFixed(2)} с`));row.append(img,desc,open);list.append(row);
    open.onclick=async()=>{
     const frames=[];tabs.inert=list.inert=true;open.textContent='Чтение…';
     try{
      const files=await api().legacy_frames(item.id);
      for(const f of files){
       if(!dlg.open||id!==loadId)throw Error('Отменено');
       const buf=Uint8Array.from(atob(f.png),c=>c.charCodeAt(0));
       frames.push({bitmap:await createImageBitmap(new Blob([buf],{type:'image/png'})),ms:f.ms});
      }
      if(!dlg.open||id!==loadId)throw Error('Отменено');
      await load(item.name,frames);dlg.close();
     }catch(e){frames.forEach(f=>f.bitmap.close());desc.textContent=e.message||'Ошибка загрузки'}
     finally{tabs.inert=list.inert=false;open.textContent='Открыть'}
    };
   }
  }catch{if(id===loadId)list.textContent='Не удалось открыть библиотеку драйвера. Закройте S98 Driver и повторите.'}
 };
 $('.gif-history').onclick=async()=>{tabs.hidden=!api()?.legacy_gallery;switchTab(false);dlg.showModal();try{await refresh()}catch{list.textContent='Не удалось открыть историю'}};
 $('#history-close').onclick=()=>dlg.close();
}
window.studioUI={mountPresets,mountHistory,decorate,bitmapFrames,toCanvas,presets:()=>structuredClone(savedItems)};
})();