'use strict';
const $=selector=>document.querySelector(selector);
const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
const pad=n=>String(n).padStart(2,'0');
const params=new URLSearchParams(location.search),root=document.documentElement;
const zh=params.get('lang')==='zh',t=(en,tw)=>zh?tw:en;
root.lang=t('en','zh-Hant');
root.classList.toggle('dark',params.get('theme')==='dark');
root.classList.toggle('transparent',params.has('transparent')?params.get('transparent')!=='0':self!==top);
const area=$('#surface'),art=$('canvas'),ctx=art.getContext('2d'),needle=$('#needle');
const thumbnails=[...document.querySelectorAll('[data-card]')];
const motion=matchMedia('(prefers-reduced-motion: reduce)'),touch=matchMedia('(pointer: coarse)');
const play=$('#play'),message=$('#feedback'),retry=$('#retry');
let active=clamp(Math.trunc(Number(params.get('card'))||1),1,4)-1;
let card=null,visible=false,auto=!motion.matches&&params.get('autoplay')!=='0',frame=0;
let angle=0,target=0,phase=0,previous=0,gesture=null,rest=0,manual=false;
let sheet,paint,diameter,revision=0,lastTap=null;
free=params.get('mode')==='free';
const cache=new Map(),amplitude=20;
const requestedSpeed=Number(params.get('speed'));
const playbackRate=Number.isFinite(requestedSpeed)&&requestedSpeed>0?clamp(requestedSpeed,0.5,3):1.5;
const cycleMs=11200/playbackRate;
document.title=t('HRS-2026 — Lenticular cards · Spring Works','HRS-2026 | 光柵春聯 · Spring Works');
$('#launch span').textContent=t('Open simulator','開啟模擬器');
$('#series').textContent=t('Lenticular cards','光柵春聯');
$('.choices').setAttribute('aria-label',t('Select design','選擇款式'));
$('#modes').setAttribute('aria-label',t('Rotation mode','翻轉模式'));
$('#tilt span').textContent=t('Tilt','單向翻轉');
$('#drag span').textContent=t('Free drag','自由拖曳');
const front=$('#front');
front.title=t('Reset view','回到正面');
front.setAttribute('aria-label',front.title);
retry.textContent=t('Try again','重試');
for(let i=0;i<31;i++)$('#ticks').append(document.createElement('i'));
function labels(){
 const title=auto?t('Pause motion','暫停播放'):t('Play motion','自動播放');
 play.title=title;play.setAttribute('aria-label',title);
 play.classList.toggle('paused',!auto);
 $('#hint').textContent=free?t('Drag to rotate','按住拖曳翻轉'):touch.matches?t('Swipe left or right','左右滑動'):t('Move up or down','上下移動滑鼠');
}
function linkStudio(){
 $('#launch').href='./simulator.html?card='+(active+1)+(free?'&mode=free':'')
}
function showMode(){
 root.classList.toggle('free',free);
 $('#drag').setAttribute('aria-pressed',free);
 $('#tilt').setAttribute('aria-pressed',!free);
 area.setAttribute('aria-label',free?t('Rotate card with arrow keys. Home resets view.','方向鍵旋轉卡片，Home 回到正面'):t('Card tilt','卡片角度'));
 area.setAttribute('role',free?'group':'slider');
 if(free){
  for(const key of ['orientation','valuenow','valuemin','valuemax'])area.removeAttribute('aria-'+key)
 }else{
  area.setAttribute('aria-orientation','vertical');
  area.setAttribute('aria-valuemin','-30');
  area.setAttribute('aria-valuemax','30');
  area.setAttribute('aria-valuenow',Math.round(angle))
 }
 linkStudio();labels()
}
function cancelGrip(){
 const id=gesture?.id;
 gesture=null;
 area.classList.remove('held');
 if(id!==undefined&&area.hasPointerCapture(id))area.releasePointerCapture(id)
}
function resetView(){
 cancelGrip();autoplay(false);lastTap=null;
 orientation=unit();angle=target=phase=previous=0;
 draw()
}
function switchMode(next){
 if(next===free)return;
 cancelGrip();clearTimeout(rest);lastTap=null;manual=false;
 if(next)orientation=pose(angle/30,0,true,30);
 else angle=orientation[8]<0?0:clamp(degreesFor(orientation,true),-30,30);
 target=angle;free=next;
 showMode();draw();
 if(auto)resume()
}
front.onclick=resetView;
$('#tilt').onclick=()=>switchMode(false);
$('#drag').onclick=()=>switchMode(true);
showMode();touch.addEventListener('change',labels);
function getArt(i){
 if(window.hrsArt[i])return Promise.resolve(window.hrsArt[i]);
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='./cards/'+(i+1)+'.js';
  script.onload=()=>window.hrsArt[i]?resolve(window.hrsArt[i]):reject(Error('Card not found'));
  script.onerror=reject;
  document.head.append(script);
 })
}
const mask=canvas(1200,1200),g=mask.getContext('2d');
g.scale(1200/283.465,1200/283.465);
g.fill(new Path2D(cutPath),'evenodd');
function load(i){
 if(!cache.has(i))cache.set(i,getArt(i).then(async data=>{
  const frames=await Promise.all(data.frames.map(async f=>({img:await decode(f.src),x:.5,y:.5,zoom:1})));
  return {...designs[i],frames,mask:{img:mask}};
 }).catch(err=>{cache.delete(i);throw err}));
 return cache.get(i)
}
async function select(i){
 const version=++revision;
 active=i;
 thumbnails.forEach((b,n)=>b.setAttribute('aria-pressed',n===i));
 $('#name').textContent=designs[i].name.split(' · ').pop();
 $('#number').textContent=pad(i+1)+' / '+pad(designs.length);
 linkStudio();cancelGrip();clearTimeout(rest);manual=false;lastTap=null;
 art.hidden=true;area.setAttribute('aria-busy','true');
 message.hidden=retry.hidden=true;
 card=null;cancelAnimationFrame(frame);frame=0;
 const loading=setTimeout(()=>{if(version===revision){message.textContent=t('Loading…','載入中…');message.hidden=false}},300);
 try{
  const next=await load(i);
  if(version!==revision)return;
  card=next;
  orientation=unit();angle=target=phase=previous=0;
  resize();art.hidden=false;message.hidden=true;wake()
 }catch(error){
  if(version!==revision)return;
  message.textContent=t('Could not load this card.','無法載入這款春聯。');
  retry.hidden=message.hidden=false;
  console.warn(error);
 }finally{
  clearTimeout(loading);if(version===revision)area.setAttribute('aria-busy','false')
 }
}
retry.onclick=()=>select(active);
thumbnails.forEach((b,i)=>b.onclick=()=>{if(i!==active)select(i)});
function resize(){
 if(!card||!area.clientWidth||!area.clientHeight)return;
 const w=area.clientWidth,h=area.clientHeight;
 diameter=Math.min(h*.98,w*(innerWidth>650?.79:1.01),880);
 area.style.setProperty('--grip',diameter*.93+'px');
 const dpr=Math.min(Math.max(devicePixelRatio,1.65),1280/diameter);
 const size=Math.round(diameter*dpr);
 sheet=surfaceFor(size,size);
 paint=sheet?null:painter(size,size);
 const side=sheet?Math.min(diameter*1.1,Math.min(h,w)*1.02):diameter;
 art.width=art.height=Math.round(side*dpr);
 art.style.width=art.style.height=side+'px';
 art.style.transform='none';
 draw()
}
new ResizeObserver(resize).observe(area);
function draw(){
 if(!card||(!sheet&&!paint))return;
 const m=free?orientation:pose(angle/30),back=m[8]<0;
 const tilt=free?degreesFor(m):angle;
 ctx.clearRect(0,0,art.width,art.height);
 if(sheet)ctx.drawImage(sheet(m,art.width,art.height),0,0);
 else{
  if(back){
   ctx.save();ctx.fillStyle='#eeebe4';ctx.fillRect(0,0,art.width,art.height);
   ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0,art.width,art.height);ctx.restore()
  }else ctx.drawImage(paint(viewPosition(card,m)),0,0);
  const transform=[...m.slice(0,3),0,...m.slice(3,6),0,...m.slice(6),0,0,0,0,1];
  art.style.transform='perspective('+diameter*2.9+'px) matrix3d('+transform.join(',')+')'
 }
 needle.style.top=(back?50:50+tilt*50/(free?90:30))+'%';
 const a=Math.round(tilt),value=back?t('Back','背面'):(a>0?'+':'')+a+'°';
 if(needle.firstChild.textContent!==value){
  needle.firstChild.textContent=value;
  if(!free)area.setAttribute('aria-valuenow',a)
 }
}
function wake(){
 if(!frame&&visible&&!document.hidden&&card)frame=requestAnimationFrame(tick)
}
function tick(now){
 frame=0;
 if(!visible||document.hidden||!card)return;
 const dt=previous?Math.min(65,now-previous):16;
 previous=now;
 const running=auto&&!manual;
 if(running){
  phase+=dt*2*Math.PI/cycleMs;
  target=amplitude*Math.sin(phase)
 }
 if(running||Math.abs(angle-target)>.01){
  angle+= (target-angle)*(motion.matches&&manual?1:1-Math.exp(-dt/74));
  if(Math.abs(angle-target)<.03)angle=target;
  if(free)orientation=orbit(angle/30,amplitude/30*Math.cos(phase));
  draw()
 }
 if(running||Math.abs(angle-target)>.01)wake()
}
function sync(){
 if(!visible||document.hidden){cancelAnimationFrame(frame);frame=previous=0;return}
 if(!card&&area.getAttribute('aria-busy')!=='true'&&retry.hidden)select(active);
 else wake()
}
new IntersectionObserver(entries=>{visible=entries[entries.length-1].isIntersecting;sync()}).observe(area);
document.addEventListener('visibilitychange',sync);
function resume(){
 clearTimeout(rest);manual=false;
 phase=Math.asin(clamp(angle/amplitude,-1,1));previous=0;wake()
}
function steer(value){
 clearTimeout(rest);manual=true;
 target=clamp(value,-30,30);wake()
}
function release(delay=1000){
 clearTimeout(rest);rest=setTimeout(resume,delay)
}
function autoplay(value){
 auto=value;
 if(value){
  if(free){cancelGrip();angle=orientation[8]<0?0:clamp(degreesFor(orientation,true),-amplitude,amplitude)}
  resume()
 }
 else{clearTimeout(rest);target=angle;manual=false}
 labels()
}
motion.addEventListener('change',()=>{if(motion.matches)autoplay(false)});
play.onclick=()=>autoplay(!auto);
area.onpointerdown=e=>{
 if(!e.isPrimary||!card||e.button!==0)return;
 if(free){
  if(e.pointerType!=='mouse'&&e.target!==$('#gripZone'))return;
  autoplay(false);
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,distance:0};
  area.classList.add('held');area.setPointerCapture(e.pointerId);return
 }
 if(e.pointerType==='mouse'){steer(mouseAngle(e));return}
 gesture={x:e.clientX,start:angle,id:e.pointerId};
 area.setPointerCapture(e.pointerId)
};
function mouseAngle(e){
 const box=area.getBoundingClientRect();
 return (e.clientY-box.top-box.height/2)*60/diameter
}
area.onpointermove=e=>{
 if(!card||!e.isPrimary)return;
 if(free){
  if(gesture?.id!==e.pointerId)return;
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
  gesture.x=e.clientX;gesture.y=e.clientY;gesture.distance+=Math.hypot(dx,dy);
  const scale=Math.PI/clamp(diameter*.88,230,535);
  orientation=turn(orientation,dx*scale,dy*scale);draw();return
 }
 if(e.pointerType==='mouse')steer(mouseAngle(e));
 else if(gesture?.id===e.pointerId)steer(gesture.start+(e.clientX-gesture.x)*90/area.clientWidth);
 else return;
 if(e.pointerType==='mouse')release(2400)
};
area.onpointerleave=e=>{if(!free&&e.pointerType==='mouse')release(600)};
area.onpointerup=area.onpointercancel=area.onlostpointercapture=e=>{
 if(free){
  if(gesture?.id!==e.pointerId)return;
  const tap=e.type==='pointerup'&&gesture.distance<5;
  cancelGrip();
  if(tap&&lastTap&&e.timeStamp-lastTap.at<360&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<24)resetView();
  else lastTap=tap?{at:e.timeStamp,x:e.clientX,y:e.clientY}:null;
  return
 }
 if(e.pointerType==='mouse'||gesture?.id===e.pointerId){gesture=null;release(1800)}
};
area.onkeydown=e=>{
 if(free&&e.key!==' '){
  const step=(e.shiftKey?15:5)*rad;
  const moves={ArrowUp:[0,-step],ArrowDown:[0,step],ArrowLeft:[-step,0],ArrowRight:[step,0]};
  if(e.key==='Home'||e.key==='Escape'){e.preventDefault();resetView()}
  else if(Object.hasOwn(moves,e.key)){
   e.preventDefault();autoplay(false);orientation=turn(orientation,...moves[e.key]);draw()
  }
  return
 }
 const angles={ArrowUp:target+2,ArrowDown:target-2,PageUp:target+10,PageDown:target-10,Home:-30,End:30};
 if(e.key===' '){e.preventDefault();autoplay(!auto)}
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
  e.preventDefault();select(mod(active+(e.key==='ArrowRight'?1:-1),designs.length))
 }else if(Object.hasOwn(angles,e.key)){e.preventDefault();steer(angles[e.key]);release(3500)}
};
