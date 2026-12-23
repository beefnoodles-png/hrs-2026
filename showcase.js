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
let sheet,paint,diameter,revision=0;
const cache=new Map(),amplitude=20;
document.title=t('HRS-2026 — Lenticular cards · Spring Works','HRS-2026 | 光柵春聯 · Spring Works');
$('#launch span').textContent=t('Open simulator','開啟模擬器');
$('#series').textContent=t('Lenticular cards','光柵春聯');
$('.choices').setAttribute('aria-label',t('Select design','選擇款式'));
area.setAttribute('aria-label',t('Card tilt','卡片角度'));
retry.textContent=t('Try again','重試');
for(let i=0;i<31;i++)$('#ticks').append(document.createElement('i'));
function labels(){
 const title=auto?t('Pause motion','暫停播放'):t('Play motion','自動播放');
 play.title=title;play.setAttribute('aria-label',title);
 play.classList.toggle('paused',!auto);
 $('#hint').textContent=touch.matches?t('Swipe left or right','左右滑動'):t('Move up or down','上下移動滑鼠');
}
labels();touch.addEventListener('change',labels);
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
 $('#launch').href='./simulator.html?card='+(i+1);
 art.hidden=true;area.setAttribute('aria-busy','true');
 message.hidden=retry.hidden=true;
 card=null;cancelAnimationFrame(frame);frame=0;
 const loading=setTimeout(()=>{if(version===revision){message.textContent=t('Loading…','載入中…');message.hidden=false}},300);
 try{
  const next=await load(i);
  if(version!==revision)return;
  card=next;
  angle=target=phase=previous=0;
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
 const m=pose(angle/30);
 ctx.clearRect(0,0,art.width,art.height);
 if(sheet)ctx.drawImage(sheet(m,art.width,art.height),0,0);
 else{
  ctx.drawImage(paint(angle/30),0,0);
  art.style.transform='perspective('+diameter*2.9+'px) rotateX('+(-angle)+'deg)'
 }
 needle.style.top=(50+angle*50/30)+'%';
 const a=Math.round(angle),value=(a>0?'+':'')+a+'°';
 if(needle.firstChild.textContent!==value){
  needle.firstChild.textContent=value;
  area.setAttribute('aria-valuenow',a)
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
  phase+=dt*Math.PI/5600;
  target=amplitude*Math.sin(phase)
 }
 if(running||Math.abs(angle-target)>.01){
  angle+= (target-angle)*(motion.matches&&manual?1:1-Math.exp(-dt/74));
  if(Math.abs(angle-target)<.03)angle=target;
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
 if(value)resume();
 else{clearTimeout(rest);target=angle;manual=false}
 labels()
}
motion.addEventListener('change',()=>{if(motion.matches)autoplay(false)});
play.onclick=()=>autoplay(!auto);
area.onpointerdown=e=>{
 if(!e.isPrimary||!card||e.button!==0)return;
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
 if(e.pointerType==='mouse')steer(mouseAngle(e));
 else if(gesture?.id===e.pointerId)steer(gesture.start+(e.clientX-gesture.x)*90/area.clientWidth);
 else return;
 if(e.pointerType==='mouse')release(2400)
};
area.onpointerleave=e=>{if(e.pointerType==='mouse')release(600)};
area.onpointerup=area.onpointercancel=area.onlostpointercapture=e=>{
 if(e.pointerType==='mouse'||gesture?.id===e.pointerId){gesture=null;release(1800)}
};
area.onkeydown=e=>{
 const angles={ArrowUp:target+2,ArrowDown:target-2,PageUp:target+10,PageDown:target-10,Home:-30,End:30};
 if(e.key===' '){e.preventDefault();autoplay(!auto)}
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
  e.preventDefault();select(mod(active+(e.key==='ArrowRight'?1:-1),designs.length))
 }else if(Object.hasOwn(angles,e.key)){e.preventDefault();steer(angles[e.key]);release(3500)}
};
