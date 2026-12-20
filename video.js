// Local WebView2 decoder. Only the chosen segment is sampled, no audio or file uploads.
(()=>{
'use strict';
function waitFor(video,event,signal){
 return new Promise((resolve,reject)=>{
  const done=err=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal.removeEventListener('abort',cancel);err?reject(err):resolve()};
  const ok=()=>done(),bad=()=>done(Error('Не удалось декодировать видео. Попробуйте MP4 (H.264) или WebM.')),cancel=()=>done(Error('Отменено'));
  const timer=setTimeout(bad,15000);video.addEventListener(event,ok);video.addEventListener('error',bad);signal.addEventListener('abort',cancel,{once:true});
 });
}
window.convertVideo=async file=>{
 const dlg=document.createElement('dialog');dlg.id='video-editor';dlg.setAttribute('aria-label','Видео в GIF');
 dlg.innerHTML=`<h2>Видео в GIF</h2><video muted playsinline controls preload="auto"></video>
 <div class="clip-range"><label>Начало, с<input type="number" id="video-start" min="0" step="0.01" value="0"></label><label>Конец, с<input type="number" id="video-end" min="0" step="0.01"></label>
 <label>Кадров/с<select id="video-fps"><option>5</option><option>10</option><option selected>15</option><option>20</option><option>25</option><option>30</option></select></label></div>
 <div class="row"><button id="mark-in">Начать отсюда</button><button id="mark-out">До этого места</button></div>
 <p class="muted" aria-live="polite">Чтение видео…</p><progress hidden></progress><div class="row usb-actions"><button id="video-cancel">Отмена</button><button id="video-convert" class="primary" disabled>В редактор</button></div>`;
 const $=s=>dlg.querySelector(s),v=$('video'),start=$('#video-start'),end=$('#video-end'),fps=$('#video-fps'),go=$('#video-convert'),msg=$('p'),bar=$('progress');
 const url=URL.createObjectURL(file),controller=new AbortController(),signal=controller.signal;
 document.body.append(dlg);dlg.showModal();v.muted=true;
 let frames=[],working=false;
 try{return await new Promise(resolve=>{
  const abort=()=>{controller.abort();resolve(null)};
  $('#video-cancel').onclick=abort;dlg.oncancel=e=>{e.preventDefault();abort()};
  function update(){
   const a=start.valueAsNumber,b=end.valueAsNumber,sec=b-a;
   const valid=sec>=.02&&sec<=40.80001&&a>=0&&b<=v.duration+.001;
   go.disabled=!valid||working;
   msg.textContent=valid?`${sec.toFixed(2)} с · ${Math.min(80,Math.max(1,Math.ceil(sec*1000/510-1e-8),Math.round(sec*+fps.value)))} кадров · 240 × 135 · без звука`:`Выберите отрезок до 40,8 с в пределах видео (${v.duration.toFixed(2)} с).`;
  }
  for(const field of [start,end,fps,$('#mark-in'),$('#mark-out')])field.disabled=true;
  v.onloadedmetadata=()=>{
   if(!Number.isFinite(v.duration)||v.duration<=0){msg.textContent='Не удалось определить длительность. Используйте MP4 с известной длительностью.';return}
   for(const field of [start,end,fps,$('#mark-in'),$('#mark-out')])field.disabled=false;
   end.max=start.max=String(v.duration);end.value=String(Math.floor(Math.min(40.8,v.duration)*1000)/1000);update();
  };
  v.onerror=()=>{msg.textContent='Видео не поддерживается. Попробуйте MP4 (H.264) или WebM.';go.disabled=true};
  v.src=url;for(const e of [start,end,fps])e.oninput=update;
  $('#mark-in').onclick=()=>{start.value=(Math.floor(v.currentTime*100)/100).toFixed(2);update()};$('#mark-out').onclick=()=>{end.value=(Math.floor(v.currentTime*100)/100).toFixed(2);update()};
  go.onclick=async()=>{
   if(working||go.disabled)return;
   working=true;v.pause();v.controls=false;bar.hidden=false;for(const el of dlg.querySelectorAll('input,select,button:not(#video-cancel)'))el.disabled=true;
   try{
    const a=+start.value,seconds=+end.value-a;
    const n=Math.max(Math.ceil(seconds*1000/510-1e-8),Math.min(80,Math.max(1,Math.round(seconds*+fps.value))));
    const ratio=Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(v.videoWidth*ratio));canvas.height=Math.max(1,Math.round(v.videoHeight*ratio));
    const ctx=canvas.getContext('2d',{alpha:false});ctx.imageSmoothingQuality='high';bar.max=n;
    if(v.readyState<2)await waitFor(v,'loadeddata',signal);
    let last=0;
    for(let i=0;i<n;i++){
     if(signal.aborted)return;
     const time=a+seconds*i/n;
     if(v.seeking||Math.abs(time-v.currentTime)>.0001){const sought=waitFor(v,'seeked',signal);v.currentTime=time;await sought}
     ctx.drawImage(v,0,0,canvas.width,canvas.height);
     const pos=2*Math.round(seconds*500*(i+1)/n),bitmap=await createImageBitmap(canvas);
     if(signal.aborted){bitmap.close();return}
     frames.push({bitmap,ms:pos-last});last=pos;bar.value=i+1;msg.textContent=`Подготовлено кадров: ${i+1} из ${n}`;
    }
    resolve(frames);frames=[];
   }catch(e){if(!signal.aborted){msg.textContent=e.message;frames.forEach(f=>f.bitmap.close());frames=[];working=false;v.controls=true;bar.hidden=true;for(const el of dlg.querySelectorAll('input,select,button'))el.disabled=false}}
  };
 })}finally{frames.forEach(f=>f.bitmap.close());v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(url);dlg.close();dlg.remove()}
};
})();