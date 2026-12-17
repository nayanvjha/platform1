import {
  RoomChangeResult,
  RoomVisualList,
  RoomVisualResult,
  type DesignSceneV2,
  type RoomCameraView,
  type RoomChangeRequest,
  type RoomVisualItem,
  type RoomVisualRequest,
  type RoomLight,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { roomModel } from '@tatva/design';
import { router } from 'expo-router';
import { z } from 'zod';
import { api } from './api';

/**
 * Room to real on the phone: the three routes under `/design/projects/:id`, the layout card waiting
 * to be looked at, and the small page that draws the room in 3D from the room's own sizes.
 */
export const REAL_SCREEN = 'DS-07';
const base = (id: string) => `/design/projects/${encodeURIComponent(id)}`;

export const roomVisualApi = {
  list: (id: string) =>
    api.request(`${base(id)}/visuals`, { schema: RoomVisualList, screenId: REAL_SCREEN }),
  make: (id: string, body: z.input<typeof RoomVisualRequest>) =>
    api.request(`${base(id)}/visuals`, {
      method: 'POST',
      body,
      idempotencyKey: uuidV4(),
      schema: RoomVisualResult,
      screenId: REAL_SCREEN,
    }),
  change: (id: string, body: RoomChangeRequest) =>
    api.request(`${base(id)}/visual-changes`, {
      method: 'POST',
      body,
      idempotencyKey: uuidV4(),
      schema: RoomChangeResult,
      screenId: REAL_SCREEN,
    }),
};

// ---------------------------------------------------------------------------------------------
// A layout from Talk it through that is not saved yet

export interface DraftLayout {
  title: string;
  /** The saved version the layout was made from. */
  version: number;
  scene: DesignSceneV2;
}
const drafts = new Map<string, DraftLayout>();
export const draftLayout = (designId: string) => drafts.get(designId) ?? null;
export const setDraftLayout = (designId: string, d: DraftLayout | null) => {
  if (d) drafts.set(designId, d);
  else drafts.delete(designId);
};

/** Opens "In real life": of a layout card, or of the saved room. */
export function openRoomReal(
  designId: string,
  version: number,
  what: 'picture' | '3d',
  layout?: { title: string; scene: DesignSceneV2 },
) {
  setDraftLayout(designId, layout ? { title: layout.title, version, scene: layout.scene } : null);
  router.push(`/design/${designId}/real${what === 'picture' ? '?go=1' : '?tab=3d'}`);
}

// ---------------------------------------------------------------------------------------------
// Runs

const WORKING = new Set(['queued', 'running', 'partial']);
export const isWorking = (i: Pick<RoomVisualItem, 'status'>) => WORKING.has(i.status);
export const hasPicture = (i: RoomVisualItem) => i.status === 'done' && i.file_id !== null;

/** The newest picture from this view, of the room as it is now. */
export const pictureFrom = (
  items: readonly RoomVisualItem[],
  cameraId: string,
  light: RoomLight | null = null,
) =>
  items.find(
    (i) => hasPicture(i) && i.current && i.camera.id === cameraId && (!light || i.light === light),
  ) ?? null;

/** One plain line for what the check found. */
export function checkLine(i: RoomVisualItem): { tone: 'success' | 'warning'; line: string } | null {
  const c = i.checks;
  if (!c) return null;
  const off = c.parts.filter((p) => ['moved', 'missing', 'changed'].includes(p.state));
  if (c.verdict === 'close')
    return {
      tone: 'success',
      line: 'Follows your layout. Every piece in view is where it should be.',
    };
  if (c.verdict === 'not_checked')
    return { tone: 'warning', line: 'This picture could not be checked against your layout.' };
  const why = [
    ...(c.structure.state === 'in_place' ? [] : ['the walls or ceiling']),
    ...off.map((p) => p.label.toLowerCase()),
    ...(c.extras.length ? ['something that is not in your room'] : []),
  ];
  return {
    tone: 'warning',
    line: why.length
      ? `Loose interpretation. Look again at: ${why.join(', ')}.`
      : 'Loose interpretation. Some parts could not be confirmed.',
  };
}

// ---------------------------------------------------------------------------------------------
// The 3D page

const WALL = { south: 3, north: 4, east: 5, west: 6 } as const;
const r1 = (n: number) => Math.round(n * 100) / 100;

/** The room's solids as flat number lists for the page (about 200 kB for a furnished room). */
export function roomMesh(scene: DesignSceneV2) {
  const m = roomModel(scene);
  return {
    w: m.width_mm,
    d: m.depth_mm,
    h: m.height_mm,
    parts: m.parts.map((p) => ({
      // 0 both sides, 1 front only, 2 lifted off from above, 3 to 6 an opening in that wall.
      k: p.wall ? WALL[p.wall] : p.kind === 'ceiling' || p.kind === 'beam' ? 2 : p.oneSided ? 1 : 0,
      s: p.patches.map((q) => ({
        c: q.fill,
        g: q.finish === 'sky' ? 1 : 0,
        p: q.positions.map((x) => Math.round(x)),
        n: q.normals.map(r1),
      })),
    })),
  };
}

const PageSays = z.union([
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('drawn') }),
  z.object({ type: z.literal('failed') }),
  z.object({
    type: z.literal('turned'),
    eye: z.tuple([z.number(), z.number(), z.number()]),
    target: z.tuple([z.number(), z.number(), z.number()]),
    fov_deg: z.number(),
  }),
]);
export type RoomPageSays = z.infer<typeof PageSays>;
export function readRoomPage(raw: string): RoomPageSays | null {
  try {
    return PageSays.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The view a person turned to, as the server takes it. */
export const freeView = (t: Extract<RoomPageSays, { type: 'turned' }>): RoomCameraView => ({
  id: 'free',
  label: 'Your own view',
  eye: t.eye,
  target: t.target,
  fov_deg: t.fov_deg,
});

/**
 * One page with no network and no library: it draws the triangles it is given with the same camera
 * and the same light as the exact drawing on the server. Drag to look round, pinch to walk; from
 * above, drag to go round the room.
 */
export const roomPage = (
  ground: string,
) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;overflow:hidden;background:${ground}}canvas{width:100%;height:100%;display:block;touch-action:none}</style></head>
<body><canvas id="c"></canvas><script>
(function(){
var say=function(o){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(o))};
var c=document.getElementById('c');
var gl=c.getContext('webgl',{antialias:true,alpha:false});
if(!gl){say({type:'failed'});return}
var vs='attribute vec3 p;attribute vec3 n;attribute vec3 c;attribute float k;uniform vec3 eye,ri,up,fw,size;uniform vec2 f;varying vec3 col;varying float side;void main(){vec3 d=p-eye;float z=dot(d,fw);float near=60.0,far=60000.0;gl_Position=vec4(dot(d,ri)*f.x,dot(d,up)*f.y,(z*(far+near)-2.0*far*near)/(far-near),z);col=c;side=1.0;bool above=eye.z>size.z;if(k>0.5&&k<2.5)side=dot(n,eye-p);if(above){if(k>1.5&&k<2.5)side=-1.0;if(k>2.5&&k<3.5&&eye.y>size.y)side=-1.0;if(k>3.5&&k<4.5&&eye.y<0.0)side=-1.0;if(k>4.5&&k<5.5&&eye.x>size.x)side=-1.0;if(k>5.5&&eye.x<0.0)side=-1.0;}}';
var fs='precision mediump float;varying vec3 col;varying float side;void main(){if(side<=0.0)discard;gl_FragColor=vec4(pow(clamp(col,0.0,1.0),vec3(0.4545)),1.0);}';
var sh=function(t,s){var x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error('shader');return x};
var pr;
try{pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,vs));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw new Error('link')}catch(e){say({type:'failed'});return}
gl.useProgram(pr);gl.enable(gl.DEPTH_TEST);
var u=function(n){return gl.getUniformLocation(pr,n)},U={eye:u('eye'),ri:u('ri'),up:u('up'),fw:u('fw'),size:u('size'),f:u('f')};
var buf=gl.createBuffer(),count=0,R=null,V=null;
var lin=function(b){b/=255;return b<=0.04045?b/12.92:Math.pow((b+0.055)/1.055,2.4)};
var dot=function(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]};
var cross=function(a,b){return[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]};
var unit=function(a){var l=Math.sqrt(dot(a,a))||1;return[a[0]/l,a[1]/l,a[2]/l]};
window.showRoom=function(m){
 R=m;var out=[];
 m.parts.forEach(function(q){q.s.forEach(function(s){
  var h=parseInt(s.c.slice(1),16),b=[lin(h>>16),lin((h>>8)&255),lin(h&255)];
  for(var t=0;t<s.p.length/9;t++){var n=[s.n[t*3],s.n[t*3+1],s.n[t*3+2]];
   var l=s.g?1.25:0.88+0.1*Math.max(0,n[2])+0.11*(n[0]*0.55+n[1]*0.83);
   for(var v=0;v<3;v++)out.push(s.p[t*9+v*3],s.p[t*9+v*3+1],s.p[t*9+v*3+2],n[0],n[1],n[2],b[0]*l,b[1]*l,b[2]*l,q.k)}
 })});
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(out),gl.STATIC_DRAW);count=out.length/10;
 [['p',3,0],['n',3,12],['c',3,24],['k',1,36]].forEach(function(a){var i=gl.getAttribLocation(pr,a[0]);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,a[1],gl.FLOAT,false,40,a[2])});
 draw();say({type:'drawn'});
};
window.showView=function(v){V={eye:v.eye.slice(),target:v.target.slice(),fov:v.fov_deg};draw()};
var bg=parseInt('${ground}'.slice(1),16);
function draw(){
 if(!R||!V)return;
 var k=Math.min(2,window.devicePixelRatio||1),W=Math.round(c.clientWidth*k),H=Math.round(c.clientHeight*k);
 if(!W||!H)return;if(c.width!==W||c.height!==H){c.width=W;c.height=H}
 gl.viewport(0,0,W,H);gl.clearColor((bg>>16)/255,((bg>>8)&255)/255,(bg&255)/255,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 var fw=unit([V.target[0]-V.eye[0],V.target[1]-V.eye[1],V.target[2]-V.eye[2]]),s=cross([0,0,1],fw),ri=unit(dot(s,s)<1e-9?[1,0,0]:s),up=unit(cross(fw,ri)),f=1/Math.tan(V.fov*Math.PI/360);
 gl.uniform3fv(U.eye,V.eye);gl.uniform3fv(U.ri,ri);gl.uniform3fv(U.up,up);gl.uniform3fv(U.fw,fw);gl.uniform3f(U.size,R.w,R.d,R.h);gl.uniform2f(U.f,f*H/W,f);
 gl.drawArrays(gl.TRIANGLES,0,count);
}
window.addEventListener('resize',draw);
var P={},gap=0,moved=false;
c.addEventListener('pointerdown',function(e){P[e.pointerId]=[e.clientX,e.clientY];gap=0});
c.addEventListener('pointermove',function(e){
 var was=P[e.pointerId];if(!was||!V||!R)return;
 var ids=Object.keys(P),dx=e.clientX-was[0],dy=e.clientY-was[1];P[e.pointerId]=[e.clientX,e.clientY];
 var above=V.eye[2]>R.h,d=[V.target[0]-V.eye[0],V.target[1]-V.eye[1],V.target[2]-V.eye[2]],len=Math.sqrt(dot(d,d))||1;
 if(ids.length>1){
  var a=P[ids[0]],b=P[ids[1]],g=Math.hypot(a[0]-b[0],a[1]-b[1]);
  if(gap){
   if(above){var z=Math.max(0.35,Math.min(1.6,gap/g)),far=Math.max(R.w,R.d,R.h)*3.2,near=Math.max(R.w,R.d)*0.9,n=Math.max(near,Math.min(far,len*z))/len;V.eye=[V.target[0]-d[0]*n,V.target[1]-d[1]*n,V.target[2]-d[2]*n]}
   else{var flat=unit([d[0],d[1],0]),st=(g-gap)*9,x=Math.max(180,Math.min(R.w-180,V.eye[0]+flat[0]*st)),y=Math.max(180,Math.min(R.d-180,V.eye[1]+flat[1]*st));V.target=[V.target[0]+x-V.eye[0],V.target[1]+y-V.eye[1],V.target[2]];V.eye=[x,y,V.eye[2]]}
  }
  gap=g;
 }else{
  var yaw=Math.atan2(d[1],d[0]),pitch=Math.asin(d[2]/len),s=above?1:-1;
  yaw+=s*dx*0.006;pitch+=(above?-1:1)*dy*0.005;
  pitch=above?Math.max(-1.45,Math.min(-0.45,pitch)):Math.max(-0.9,Math.min(0.6,pitch));
  var q=[Math.cos(yaw)*Math.cos(pitch)*len,Math.sin(yaw)*Math.cos(pitch)*len,Math.sin(pitch)*len];
  if(above)V.eye=[V.target[0]-q[0],V.target[1]-q[1],V.target[2]-q[2]];else V.target=[V.eye[0]+q[0],V.eye[1]+q[1],V.eye[2]+q[2]];
 }
 moved=true;requestAnimationFrame(draw);
});
var end=function(e){delete P[e.pointerId];gap=0;if(moved&&!Object.keys(P).length){moved=false;var r=function(v){return v.map(Math.round)};say({type:'turned',eye:r(V.eye),target:r(V.target),fov_deg:V.fov})}};
c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
c.addEventListener('webglcontextlost',function(){say({type:'failed'})});
say({type:'ready'});
})();
</script></body></html>`;
