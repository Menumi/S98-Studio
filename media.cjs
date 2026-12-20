const {GIFEncoder, quantize,applyPalette}=require('gifenc');
const {parseGIF,decompressFrames}=require('gifuct-js');
function encodeGif(frames){
 const gif=GIFEncoder(); let carry=0;
 for(const frame of frames){
  const raw=atob(frame.rgb); if(raw.length!==97200)throw Error('Неверный размер кадра');
  const rgba=new Uint8ClampedArray(129600);
  for(let i=0,j=0;i<raw.length;i+=3,j+=4){rgba[j]=raw.charCodeAt(i);rgba[j+1]=raw.charCodeAt(i+1);rgba[j+2]=raw.charCodeAt(i+2);rgba[j+3]=255}
  const palette=quantize(rgba,256), pixels=applyPalette(rgba,palette);
  const delay=Math.max(10,Math.round((frame.ms+carry)/10)*10); carry+=frame.ms-delay;
  gif.writeFrame(pixels,240,135,{palette,delay,repeat:0});
 }
 gif.finish();return gif.bytes();
}
function decodePatches(buffer){
 const gif=parseGIF(buffer),{width,height}=gif.lsd;
 const n=gif.frames.filter(f=>f.image).length;
 if(!n||n>1500||width*height*n>40000000||gif.frames.some(f=>f.image&&f.image.descriptor.width*f.image.descriptor.height>width*height))throw Error('Слишком большой GIF. Уменьшите разрешение или длительность.');
 return {width,height,patches:decompressFrames(gif,true)};
}
async function decodeGif(file){
 const {width,height,patches}=decodePatches(await file.arrayBuffer());
 const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const frames=[];
 for(const p of patches){
  const {left,top,width:w,height:h}=p.dims;
  const keep=p.disposalType===3?ctx.getImageData(0,0,width,height):null;
  const layer=await createImageBitmap(new ImageData(p.patch,w,h));ctx.drawImage(layer,left,top);layer.close();
  frames.push({bitmap:await createImageBitmap(canvas),ms:p.delay||100});
  if(p.disposalType===2)ctx.clearRect(left,top,w,h);if(keep)ctx.putImageData(keep,0,0);
 }
 return frames;
}
module.exports={encodeGif,decodePatches,decodeGif};
