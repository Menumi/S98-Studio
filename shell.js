(()=>{
const $=sel=>document.querySelector(sel),api=()=>window.pywebview?.api;
let toastTimer,busy=false;
window.toast=msg=>{const el=$('#toast');el.hidden=false;el.textContent=msg;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,4700)};
function as64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)}
async function save(ext,bytes){
 if(api())return api().save(ext,as64(bytes));
 const a=document.createElement('a');a.download='S98.'+ext;a.href=URL.createObjectURL(new Blob([bytes],{type:ext==='gif'?'image/gif':'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return true;
}
window.saveScheme=map=>save('json',new TextEncoder().encode(JSON.stringify(map,null,2)));
window.decodeGif=s98Media.decodeGif;
window.exportGif=async frames=>{toast('Подготовка GIF…');await new Promise(r=>setTimeout(r,40));return save('gif',s98Media.encodeGif(frames))};
const dialog=$('#usb-confirm'),always=$('#usb-always'),reset=$('#usb-reset');
window.askUSB=(title,message)=>{
 if(dialog.open)return Promise.resolve('cancel');
 $('#usb-title').textContent=title;
 $('#usb-message').textContent=message;
 always.checked=false;
 dialog.showModal();
 return new Promise(resolve=>{
  // WebView2 can defer the close event while the window is hidden.
  const finish=choice=>{
   if(!dialog.open)return;
   dialog.close();
   resolve(choice);
  };
  dialog.oncancel=e=>{e.preventDefault();finish('cancel')};
  $('#usb-no').onclick=()=>finish('cancel');
  $('#usb-yes').onclick=()=>finish(always.checked?'always':'once');
 });
};
reset.onclick=async()=>{
 if(busy||!api())return;
 try{
  if(!await api().reset_confirmation())throw Error();
  reset.hidden=true;
  toast('Перед записью снова будет появляться запрос.');
 }catch{toast('Не удалось вернуть запросы. Проверьте права на папку S98 Studio.')}
};
const progress=$('#progress');progress.oncancel=e=>e.preventDefault();
async function status(){if(!api())return;try{
 const s=await api().status();reset.hidden=s.always!==true;reset.disabled=busy;$('#device').textContent=s.usb?'S98  ·  USB':'Нет связи по USB';$('#device').classList.toggle('usb',s.usb);
 if(busy&&s.busy&&s.progress[1]){if(!progress.open)progress.showModal();const [i,n]=s.progress;$('progress').max=n;$('progress').value=i;$('#count').textContent=`${Math.round(i/n*100)} %   ·   ${i} / ${n}`}
 }catch{ $('#device').textContent='Нет связи' }}
async function send(action,payload){
 if(!api()){toast('Для записи по USB откройте S98 Studio.exe в Windows.');return false}
 if(busy)return false;
 busy=true;let timer;
 try{if(!(await api().status()).usb){toast('Подключите S98 по USB.');return false}
 timer=setInterval(status,450);const result=await api().apply(action,payload);
 if(result.state==='ok')window.dispatchEvent(new CustomEvent('studio-sent',{detail:{action,payload}}));
 toast(result.state==='cancel'?'Запись отменена':result.message);return result.state==='ok';
 }catch(err){toast(err.message||'Ошибка связи с S98');return false}finally{clearInterval(timer);busy=false;progress.close();status()}
}
window.sendLayer=(layer,map)=>send('keys',{layer,map});
window.sendGif=(frames,name)=>send('gif',{frames,name});window.sendRgb=map=>send('rgb',map);
window.addEventListener('pywebviewready',status);setInterval(()=>{if(!busy&&!document.hidden)status()},4500);
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>{for(const t of document.querySelectorAll('nav button')){t.setAttribute('aria-pressed',String(t===btn));$('#'+t.dataset.page).hidden=t!==btn}};
for(const event of ['dragover','drop'])window.addEventListener(event,e=>e.preventDefault());
const modes=['Выключить','Один цвет','Вспышка','Затухание','Мерцание','Капли','Разноцветье','Дыхание','Спектр','От центра','Прокрутка','Перекат','Вращение','Взрыв','Импульс','Рябь','Поток','Пульсация','Наклон','Челнок'];
let mode=1;for(const id of [...modes.keys()].slice(1).concat(0)){
 const b=document.createElement('button');b.textContent=modes[id];b.onclick=()=>{mode=id;$('#mode-name').textContent=b.textContent;for(const el of $('#modes').children)el.setAttribute('aria-pressed',String(el===b));for(const el of document.querySelectorAll('.params label'))el.hidden=!id};$('#modes').appendChild(b);if(id===1)b.click()}
for(const el of document.querySelectorAll('.params input[type=range]'))el.oninput=()=>el.nextElementSibling.value=el.value;
$('#rainbow').onchange=()=>$('#tone').disabled=$('#rainbow').checked;
$('#send-effect').onclick=()=>send('effect',{mode,brightness:+$('#bright').value,speed:+$('#speed').value,color:$('#tone').value,rainbow:$('#rainbow').checked});
window.mountGif($('#gif'));window.mountRgb($('#rgb'));window.mountRemap($('#remap'));
for(const board of document.querySelectorAll('.rgb-stage,.km-board'))studioUI.decorate(board);
window.mountWorkspace({send,modes});
if(location.hash==='#keys')$('[data-page=remap]').click();
})();