'use strict';
// Columns are the local right, down and front axes of the card in camera space.
const unit=()=>[1,0,0,0,1,0,0,0,1],rad=Math.PI/180;
let orientation=unit(),free=false,grip=null,gpu,engineFailed=false;
function turn(m,dx,dy){
 const t=Math.hypot(dx,dy);
 if(!t)return m;
 const u=-dy/t,v=dx/t,c=Math.cos(t),s=Math.sin(t),b=1-c,r=[];
 for(let i=0;i<9;i+=3){
  const x=m[i],y=m[i+1],z=m[i+2],dot=u*x+v*y;
  r.push(x*c+v*z*s+b*u*dot,y*c-u*z*s+b*v*dot,z*c+(u*y-v*x)*s)
 }
 return r
}
function defaultThreshold(n,max=30){return n===2?0:Math.round(max*(n-2)/n*2)/2}
function limits(c){
 const n=c.frames.length;
 return [n===2?.5-c.maxAngle:.5*(n-2),c.maxAngle-.5]
}
function constrain(c){
 const [lo,hi]=limits(c);
 c.threshold=clamp(Math.round(c.threshold*2)/2,lo,hi);normalizeCycle(c)
}
function cyclic(c){return c.changeMode==='cycle'}
function mod(x,n){return ((x%n)+n)%n}
function period(c){return c.viewWidth*c.frames.length}
function defaultsWidth(n){return Math.min(10,Math.floor(120/n)*.5)}
function normalizeCycle(c){
 c.viewWidth=clamp(Math.round(c.viewWidth*2)/2,1,60);
 const total=period(c),half=total/2;
 let offset=Math.round(c.phaseOffset*4)/4;
 if(Math.abs(offset)>half)offset=mod(offset+half,total)-half;
 c.phaseOffset=offset
}
// A positive phase offset moves the complete sequence towards positive angles.
function cycleSlot(c,deg){return (deg-c.phaseOffset)/c.viewWidth+.5}
function cycleFrame(c,slot){
 const n=c.frames.length;
 return mod(Math.floor((n-1)/2)-slot,n)
}
function boundsFor(c){
 const n=c.frames.length,m=c.maxAngle,t=c.threshold;
 if(cyclic(c)){
  const edges=[-m],first=Math.floor(cycleSlot(c,-m)+1e-8)+1;
  for(let k=first;k<cycleSlot(c,m)-1e-8;k++)edges.push(c.phaseOffset+(k-.5)*c.viewWidth);
  edges.push(m);return edges
 }
 if(n===2)return [-m,t,m];
 return [-m,...Array.from({length:n-1},(_,i)=>t*(2*i/(n-2)-1)),m]
}
function timing(c,a){
 const deg=a*c.maxAngle,soft=c.fade*.0049;
 if(cyclic(c)){
  const pos=cycleSlot(c,deg),slot=Math.floor(pos+1e-8),boundary=Math.round(pos);
  const index=cycleFrame(c,slot),delta=pos-boundary;
  return {index,left:cycleFrame(c,boundary-1),right:cycleFrame(c,boundary),delta,soft,blend:Math.abs(delta)<soft}
 }
 const edges=boundsFor(c),n=edges.length-1;
 let index=0;
 while(index<n-1&&deg+1e-8>=edges[index+1])index++;
 const k=index===0?1:index===n-1?n-1:deg-edges[index]<edges[index+1]-deg?index:index+1;
 const width=Math.min(edges[k]-edges[k-1],edges[k+1]-edges[k]);
 const delta=(deg-edges[k])/width;
 return {index,left:k-1,right:k,delta,soft,blend:Math.abs(delta)<soft}
}
function viewPosition(c,m){
 const v=degreesFor(m,c.axis==='y')/c.maxAngle;
 return cyclic(c)?v:clamp(v,-1,1)
}
function segmentsFor(c){
 const e=boundsFor(c);
 return e.slice(1).map((end,i)=>{
  const start=e[i],middle=(start+end)/2;
  return {start,end,middle,index:timing(c,middle/c.maxAngle).index}
 })
}
function lightVector(c){
 const az=c.azimuth*rad,el=c.elevation*rad;
 return [Math.sin(az)*Math.cos(el),-Math.cos(az)*Math.cos(el),Math.sin(el)]
}
function pose(a,cross=0,up=vertical(),limit=card.maxAngle){
 return turn(unit(),(up?cross:a)*limit*rad,(up?a:cross)*limit*rad)
}
function degreesFor(m,up=vertical()){
 return Math.atan2(-m[up?5:2],Math.max(.00001,m[8]))/rad
}
function lensAngle(m,up=vertical(),limit=card.maxAngle){
 return clamp(degreesFor(m,up)/limit,-1,1)
}
function orbit(a,cross=0,up=vertical(),limit=card.maxAngle){
 return pose(a,cross*.64,up,limit)
}
// March the 50% alpha contour, including holes, and join the two faces with triangles.
function contour(mask){
 const W=mask.width,H=mask.height,scale=Math.min(1,700/Math.max(W,H));
 const w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale)),c=canvas(w+2,h+2),g=c.getContext('2d',{willReadFrequently:true});
 g.drawImage(mask,1,1,w,h);
 const pixels=g.getImageData(0,0,w+2,h+2).data,mesh=[],stride=(w+2)*4;
 for(let y=0;y<=h;y++)for(let x=0;x<=w;x++){
  const k=y*stride+4*x+3,a=pixels[k],b=pixels[k+4],d=pixels[k+stride],e=pixels[k+stride+4];
  if((a>=128)===(b>=128)&&(a>=128)===(d>=128)&&(a>=128)===(e>=128))continue;
  const pts=[],X=x-.5,Y=y-.5;
  if((a>=128)!==(b>=128))pts.push([X+(127.5-a)/(b-a),Y]);
  if((b>=128)!==(e>=128))pts.push([X+1,Y+(127.5-b)/(e-b)]);
  if((e>=128)!==(d>=128))pts.push([X+(127.5-d)/(e-d),Y+1]);
  if((a>=128)!==(d>=128))pts.push([X,Y+(127.5-a)/(d-a)]);
  for(let j=0;j<pts.length;j+=2){
   const [p,q]=[pts[j],pts[j+1]],l=Math.hypot(q[0]-p[0],q[1]-p[1])||1;
   const nx=(q[1]-p[1])/l,ny=(p[0]-q[0])/l;
   for(const [v,z] of [[p,-1],[p,1],[q,1],[q,1],[q,-1],[p,-1]])mesh.push(v[0]/w,v[1]/h,z,nx,ny)
  }
  if(mesh.length>2500000)return new Float32Array()
 }
 return new Float32Array(mesh)
}
function makeEngine(){
 const target=canvas(2,2),gl=target.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,depth:true});
 if(!gl)return null;
 const vs=`#version 300 es
 precision highp float;
 layout(location=0) in vec3 point;
 layout(location=1) in vec2 wall;
 uniform mat3 R;
 uniform vec2 sheet,viewSize;
 uniform float zoom;
 out vec2 uv;
 out vec3 eye;
 out vec3 side;
 out float depthZ;
 void main(){
  uv=point.xy;
  vec3 pos=R*vec3((point.xy-.5)*sheet,point.z*.0042);
  eye=transpose(R)*(vec3(0.,0.,2.9)-pos);
  side=R*vec3(wall,0.);
  depthZ=point.z;
  gl_Position=vec4(pos.xy*vec2(2.,-2.)*zoom/viewSize,-pos.z,1.-pos.z/2.9);
 }`;
 const fs=`#version 300 es
 precision highp float;
 in vec2 uv;in vec3 eye;in vec3 side;in float depthZ;
 uniform sampler2D front0,front1,shape,reversePrint;
 uniform vec2 sheet,axis;
 uniform mat3 R;
 uniform float relief,gloss,lines,phase,softness;
 uniform vec3 light;
 uniform int face;
 uniform bool printed;
 out vec4 color;
 float bell(float x){return exp(-x*x);}
 void main(){
  if(face==2){
   float l=abs(dot(normalize(side),light));
   float stripe=.42+.29*l+.19*smoothstep(.52,.97,depthZ)-.23*bell((depthZ+.47)*8.);
   color=vec4(vec3(.94,.97,1.)*stripe,1.);return;
  }
  vec3 V=normalize(eye);
  vec2 dir=axis.yx;
  vec2 texel=1./vec2(textureSize(shape,0));
  float alpha=texture(shape,uv).a;
  vec2 edge=vec2(texture(shape,uv+vec2(texel.x,0)).a-texture(shape,uv-vec2(texel.x,0)).a,
                 texture(shape,uv+vec2(0,texel.y)).a-texture(shape,uv-vec2(0,texel.y)).a);
  if(face==1){
   vec3 back=printed?texture(reversePrint,vec2(1.-uv.x,uv.y)).rgb:vec3(.963,.957,.939);
   vec3 n=-R[2];
   back*=.72+.29*max(0.,dot(n,light))+.09*dot(uv-.5,(transpose(R)*light).xy);
   back+=.09*length(edge)+.048*pow(abs(V.z),9.);
   if(alpha<.002)discard;
   color=vec4(min(back,vec3(1.))*alpha,alpha);return;
  }
  // Cylindrical lens normals, sampled in card space. Filter the narrow highlight at grazing angles.
  float coord=dot((uv-.5)*sheet,axis)*lines;
  float px=max(.002,fwidth(coord));
  float vis=1.-smoothstep(.24,.62,px);
  float t=fract(coord+.5)-.5;
  float turnV=dot(V.xy,axis);
  float turnH=dot(V.xy,dir);
  float arc=clamp(t*1.54,-.81,.81);
  vec3 N=vec3(axis*arc,sqrt(1.-arc*arc));
  vec3 refl=reflect(-V,N);
  vec3 key=transpose(R)*light;
  float av=dot(key.xy,axis),ah=dot(key.xy,dir);
  float a=dot(refl.xy,axis),b=dot(refl.xy,dir);
  float p=dot(uv-.5,axis),q=dot(uv-.5,dir);
  float amount=relief*vis;
  // A small optical displacement across the ridge keeps the artwork registered.
  float shift=amount*(.12*t+.074*sin(6.283185*t)+.12*turnV)/lines;
  vec2 st=uv+axis*shift/sheet;
  vec2 gx=dFdx(uv),gy=dFdy(uv);
  vec3 base=textureGrad(front0,st,gx,gy).rgb;
  if(softness>0.){
   float blend=smoothstep(-softness,softness,phase+softness*(.65*p+.31*t));
   base=mix(base,textureGrad(front1,st,gx,gy).rgb,blend);
  }
  if(alpha<.002)discard;
  // Two long softboxes and one narrow light strip reflected by each rounded ridge.
  float spread=.106+.73*px;
  float spec=bell((a-av)/spread)*max(0.,refl.z)*(.29+.71*bell((b-ah+.11*p)/.57));
  float stripe=bell((a+.86*av)/(.068+.62*px))*max(0.,refl.z)*bell((b-.42*ah)/.38);
  float groove=smoothstep(.36-.2*px,.50,abs(t));
  float slope=clamp(dot(N,normalize(vec3(axis*av,.36+.69*max(0.,key.z)))),0.,1.);
  float dark=groove*.265+(.78-slope)*.31;
  float fresnel=pow(1.-max(0.,V.z),3.);
  vec3 result=base*(1.-amount*dark-.18*(1.-max(0.,V.z)))*(.84+.215*max(0.,key.z)+.09*dot(uv-.5,key.xy));
  vec3 ice=vec3(.88,.95,1.);
  // A broad softbox and a narrow rim follow the lamp in camera space.
  vec2 hotspot=vec2(p,q)-.39*vec2(av,ah)-.52*vec2(turnV,turnH);
  float bar=hotspot.x+.32*hotspot.y;
  float band=hotspot.y-.31*hotspot.x;
  float window=bell(band/.12)*bell(hotspot.x/.42);
  float rim=bell((band+.108)/.015)+.38*bell((band+.075)/.009);
  float lamp=.24*bell(bar/.138)+.07*bell((bar-.11)/.022)+.11*bell((q+.66*ah+.61*turnH-.16*p)/.12);
  lamp+=.33*window+.12*rim*bell(hotspot.x/.24);
  float lit=smoothstep(-.35,.5,key.z);
  lamp*=lit;
  float peak=.30*av+.18*turnV;
  float shine=amount*(.15+1.22*gloss)*(spec+.45*stripe)*(.093/spread);
  shine+=amount*gloss*(.37+1.9*window+.56*rim)*bell((t-peak)/(.079+.64*px));
  shine*=.25+.75*lit;
  result=mix(result,ice,clamp(shine+gloss*(lamp+.38*fresnel),0.,.86));
  result+=amount*.034*(1.-groove)*ice;
  float lip=clamp(length(edge),0.,1.);
  result=mix(result,vec3(.87,.91,.96),lip*(.28+.35*gloss));
  color=vec4(clamp(result,0.,1.)*alpha,alpha);
 }`;
 function compile(type,source){
  const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh
 }
 const program=gl.createProgram();
 gl.attachShader(program,compile(gl.VERTEX_SHADER,vs));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const uni={};
 for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){const name=gl.getActiveUniform(program,i).name;uni[name]=gl.getUniformLocation(program,name)}
 const tex=new Map(),buffers=new Map();
 function upload(key,fn,slot){
  gl.activeTexture(gl.TEXTURE0+slot);
  const hit=tex.get(key);
  if(hit){tex.delete(key);tex.set(key,hit);gl.bindTexture(gl.TEXTURE_2D,hit);return}
  const src=fn(),t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);gl.generateMipmap(gl.TEXTURE_2D);tex.set(key,t);
  if(tex.size>12){const old=tex.keys().next().value;gl.deleteTexture(tex.get(old));tex.delete(old)}
 }
 function buffer(vertices){
  const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
  return {b,n:vertices.length/5}
 }
 const faces=[];
 for(const z of [1,-1])for(const [x,y] of [[0,0],[1,0],[1,1],[1,1],[0,1],[0,0]])faces.push(x,y,z,0,0);
 const front=buffer(new Float32Array(faces));
 gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);
 function bind(b){
  gl.bindBuffer(gl.ARRAY_BUFFER,b.b);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12)
 }
 gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
 for(const [i,name] of ['front0','front1','shape','reversePrint'].entries())gl.uniform1i(uni[name],i);
 target.addEventListener('webglcontextlost',e=>{e.preventDefault();engineFailed=true;gpu=null;requestAnimationFrame(resize)});
 target.addEventListener('webglcontextrestored',()=>{engineFailed=false;gpu=undefined;resize()});
 return function renderSheet(surface,m,W,H,scale,still){
  const {owner:c,w,h,mask,images,back,key}=surface;
  const longest=Math.max(w,h),sw=w/longest,sh=h/longest;
  if(target.width!==W||target.height!==H){target.width=W;target.height=H}
  gl.viewport(0,0,W,H);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const up=c.axis==='y',angle=viewPosition(c,m);
  const {index,left,right,delta,soft:f,blend}=timing(c,angle);
  const i=still??(blend?left:index),j=still??(blend?right:index);
  upload(images[i],images[i],0);upload(images[j],images[j],1);upload(key,()=>mask,2);upload(c.back?back:key,c.back?back:()=>mask,3);
  if(!buffers.has(key)){
   buffers.set(key,buffer(contour(mask)));
   if(buffers.size>5){const old=buffers.keys().next().value;gl.deleteBuffer(buffers.get(old).b);buffers.delete(old)}
  }
  const wall=buffers.get(key);
  gl.uniformMatrix3fv(uni.R,false,m);gl.uniform2f(uni.sheet,sw,sh);
  gl.uniform2f(uni.viewSize,W/longest,H/longest);gl.uniform1f(uni.zoom,scale);
  gl.uniform2f(uni.axis,up?0:1,up?1:0);gl.uniform1i(uni.printed,!!c.back);
  gl.uniform1f(uni.lines,c.density);gl.uniform1f(uni.relief,c.texture*.01);gl.uniform1f(uni.gloss,c.gloss*.01);
  gl.uniform3fv(uni.light,lightVector(c));gl.uniform1f(uni.phase,delta);gl.uniform1f(uni.softness,blend?f:0);
  bind(wall);gl.uniform1i(uni.face,2);gl.drawArrays(gl.TRIANGLES,0,wall.n);
  bind(front);const side=m[8]<0?1:0;gl.uniform1i(uni.face,side);gl.drawArrays(gl.TRIANGLES,side*6,6);
  return target
 }
}
function surfaceFor(w,h){
 if(gpu===undefined&&!engineFailed){
  try{gpu=makeEngine()}catch(e){console.warn('3D',e);gpu=null}
 }
 if(!gpu)return null;
 const owner=card,mask=makeMask(w,h);
 function source(f,i){
  return ()=>{
   const c=canvas(w,h),g=c.getContext('2d');
   g.fillStyle='#fafafa';g.fillRect(0,0,w,h);
   if(f)drawPhoto(g,f,w,h);
   else{g.fillStyle='#313339';g.fillRect(0,0,w,h);g.fillStyle='#c7ced9';g.textAlign='center';g.font='500 '+Math.min(w,h)*.06+'px sans-serif';g.fillText('＋  加入圖片 '+pad(i+1),w/2,h*.52)}
   return c
  }
 }
 const hull=[];
 const iw=64,probe=canvas(iw,iw),pc=probe.getContext('2d',{willReadFrequently:true});
 pc.drawImage(mask,0,0,iw,iw);const data=pc.getImageData(0,0,iw,iw).data;
 for(let y=0;y<iw;y++){
  let x0=iw,x1=-1;
  for(let x=0;x<iw;x++)if(data[4*(y*iw+x)+3]>0){x0=Math.min(x0,x);x1=Math.max(x1,x)}
  if(x0<=x1)for(const i of [x0,x1+1])for(const j of [y,y+1])hull.push([(i/iw-.5)*w,(j/iw-.5)*h])
 }
 const surface={owner,w,h,mask,images:owner.frames.map(source),back:source(owner.back,-1),key:mask};
 let lastBack=owner.back;
 return (m,W,H,still)=>{
  if(lastBack!==owner.back){lastBack=owner.back;surface.back=source(lastBack,-1)}
  // Keep the entire tilted shape inside the preview even on a narrow screen.
  const l=Math.max(w,h);let zoom=1;
  for(const [x,y] of hull){
   const z=1-(x*m[2]+y*m[5])/(l*2.9);
   zoom=Math.min(zoom,W*.497*z/(Math.abs(x*m[0]+y*m[3])+.01),H*.497*z/(Math.abs(x*m[1]+y*m[4])+.01))
  }
  return gpu(surface,m,W,H,zoom,still)
 }
}

function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c}
function decode(src){return new Promise((ok,fail)=>{let img=new Image();img.onload=()=>ok(img);img.onerror=()=>fail(Error('圖片無法讀取，請確認格式。'));img.src=src})}
function vertical(){return card.axis==='y'}
function drawPhoto(g,f,w,h){
 const im=f.img,z=Math.max(w/im.width,h/im.height)*f.zoom,iw=im.width*z,ih=im.height*z;
 g.drawImage(im,(w-iw)*f.x,(h-ih)*f.y,iw,ih)
}
function makeMask(w,h){
 const c=canvas(w,h),g=c.getContext('2d');
 if(card.shape==='custom')g.drawImage(card.mask.img,0,0,w,h);
 else{g.beginPath();g.roundRect(0,0,w,h,Math.min(w,h)*(card.shape==='round'?.5:.045));g.fill()}
 return c
}
function painter(w,h){
 const out=canvas(w,h),g=out.getContext('2d'),mask=makeMask(w,h),cache=new Map(),grain=canvas(w,h),gg=grain.getContext('2d');
 const up=vertical(),length=up?h:w,breadth=up?w:h;
 const pitch=Math.max(4,Math.round(Math.max(w,h)/card.density));
 if(up)gg.transform(0,1,1,0,0,0);
 for(let x=0;x<length;x+=pitch){gg.fillStyle='rgba(255,255,255,.18)';gg.fillRect(x,0,1,breadth);gg.fillStyle='rgba(0,0,0,.25)';gg.fillRect(x+1,0,1,breadth)}
 function layer(i){
  if(cache.has(i))return cache.get(i);
  const c=canvas(w,h),p=c.getContext('2d'),f=card.frames[i];
  p.fillStyle='#f6f6f5';p.fillRect(0,0,w,h);
  if(f)drawPhoto(p,f,w,h);
  else{p.fillStyle='#313339';p.fillRect(0,0,w,h);p.fillStyle='#aeb3c1';p.textAlign='center';p.font='500 '+Math.min(w,h)*.06+'px sans-serif';p.fillText('＋  加入圖片 '+pad(i+1),w/2,h*.52)}
  if(cache.size>=5)cache.delete(cache.keys().next().value);cache.set(i,c);return c
 }
 return (a,still)=>{
  const {left,right,blend,index,soft:f,delta:d}=timing(card,a),[lx,ly,lz]=lightVector(card),lean=a*card.maxAngle/30;
  g.clearRect(0,0,w,h);
  if(blend&&still==null){
   g.drawImage(layer(left),0,0);
   const next=layer(right);
   for(let x=0;x<length;x+=pitch){
    let t=clamp(.5+.76*d/f+(x/length-.5)*.43+.05*Math.sin(x*32));
    g.globalAlpha=t*t*(3-2*t);if(up)g.drawImage(next,0,x,w,pitch,0,x,w,pitch);else g.drawImage(next,x,0,pitch,h,x,0,pitch,h)
   }
   g.globalAlpha=1
  }else g.drawImage(layer(still??index),0,0);
  if(card.texture){
   gg.clearRect(0,0,length,breadth);
   const grad=gg.createLinearGradient(0,0,pitch,0),u=clamp(.43+(up?ly:lx)*.21+lean*.12,.13,.63);
   grad.addColorStop(0,'#0006');grad.addColorStop(.08,'#0001');grad.addColorStop(u,'#ffffff77');grad.addColorStop(u+.17,'#ffffff08');grad.addColorStop(.84,'#0001');grad.addColorStop(1,'#0005');
   gg.fillStyle=grad;
   for(let i=0;i<length;i+=pitch){gg.save();gg.translate(i,0);gg.fillRect(0,0,pitch,breadth);gg.restore()}
   g.globalAlpha=card.texture/100;g.drawImage(grain,0,0);g.globalAlpha=1
  }
  if(card.gloss){
   const cx=w*(.5+.33*lx+(up?0:lean*.43)),cy=h*(.5+.33*ly+(up?lean*.43:0));
   const dx=.38*w*(lx+.26*lz),dy=.38*h*(ly+.66*lz);
   const s=g.createLinearGradient(cx-dx,cy-dy,cx+dx,cy+dy);
   s.addColorStop(0,'#fff0');s.addColorStop(.44,'#ffffff14');s.addColorStop(.52,'#ffffff80');s.addColorStop(.58,'#ffffff32');s.addColorStop(1,'#fff0');
   g.globalAlpha=card.gloss/100;g.fillStyle=s;g.fillRect(0,0,w,h);g.globalAlpha=1
  }
  if(card.shape!=='custom'){g.strokeStyle='#ffffff60';g.lineWidth=Math.max(2,w/240);g.beginPath();g.roundRect(0,0,w,h,Math.min(w,h)*(card.shape==='round'?.5:.045));g.stroke()}
  g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);g.globalCompositeOperation='source-over';return out
 }
}
