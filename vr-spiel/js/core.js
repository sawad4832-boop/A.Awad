// Kern: Renderer, gemeinsame Shader-Bausteine, Tageszeit, Laden, Hilfsfunktionen
import * as THREE from 'three';
import { GLTFLoader } from '../lib/loaders/GLTFLoader.js';
export { THREE };

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
export const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export function rng(seed) { let s = seed >>> 0 || 1; const f = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; f.r = (a, b) => a + (b - a) * f(); f.i = (a, b) => Math.floor(f.r(a, b + 1)); f.pick = a => a[Math.floor(f() * a.length)]; return f; }

export const WORLD = 1500;                       // Kantenlänge der Insel in Metern
export const canvas = document.getElementById('spiel');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');       // Sitzspiel: eigene Nullstellung statt Raummaße
renderer.xr.setFoveation(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(72, 1, .06, 2600);
export const rig = new THREE.Group(); rig.add(camera); scene.add(rig);

// ---------------------------------------------------------------- Laden
const base = new URL('../assets/', import.meta.url).href;
let total = 0, done = 0; const listeners = [];
export const onProgress = f => listeners.push(f);
const track = p => { total++; return p.then(r => { done++; listeners.forEach(f => f(done / total)); return r; }); };
const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
export function tex(path, { srgb = true, repeat = true, raw = false } = {}) {
  const t = new THREE.Texture(); t.colorSpace = srgb && !raw ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  t.ready = track(new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => { t.image = i; t.needsUpdate = true; ok(t); }; i.onerror = () => no(new Error('Bild fehlt: ' + path)); i.src = base + path; }));
  pending.push(t.ready); return t;
}
export const pending = [];
export const bin = path => track(fetch(base + path).then(r => { if (!r.ok) throw new Error('Datei fehlt: ' + path); return r.arrayBuffer(); }));
export const glb = path => track(new GLTFLoader().loadAsync(base + path));

// ---------------------------------------------------------------- Himmel & Tageszeit
const skyTex = {}; for (const n of ['tag', 'abend', 'daemmerung', 'nacht']) { const t = skyTex[n] = tex('sky/' + n + '.jpg', { raw: true, repeat: false }); t.wrapS = THREE.RepeatWrapping; }
const SUN_U = .6933;
const stage = {
  tag: { off: .5947 - SUN_U, el: 48, col: [1, .95, .86], sun: 4.4, env: 1.12, gain: 1.04, exp: .95 },
  abend: { off: .6123 - SUN_U, el: 11, col: [1, .62, .34], sun: 3.8, env: 1.2, gain: 1.05, exp: 1.0 },
  daemmerung: { off: .5898 - SUN_U, el: 7, col: [1, .55, .52], sun: .75, env: .6, gain: .9, exp: 1.0 },
  nacht: { off: .5 - SUN_U, el: 41, col: [.55, .68, 1], sun: .42, env: 1.5, gain: 1, exp: 1.25 }
};
const keys = [[0, 'nacht'], [5, 'nacht'], [6.3, 'daemmerung'], [8, 'tag'], [16.2, 'tag'], [18.2, 'abend'], [19.3, 'abend'], [20.4, 'daemmerung'], [21.5, 'nacht'], [24, 'nacht']];
export const G = {
  uNight: { value: 0 }, uSunDir: { value: V3(0, 1, 0) }, uTime: { value: 0 }, uSkyA: { value: skyTex.tag }, uSkyB: { value: skyTex.abend },
  uSkyP: { value: new THREE.Vector4() }, uSkyG: { value: new THREE.Vector2(1, 1) }, uFog: { value: .00125 }, uLamp: { value: null }, uNoise: { value: null },
  uHeadP: { value: V3() }, uHeadD: { value: V3(0, 0, -1) }, uHeadI: { value: 0 }, uRooms: { value: null }, uWet: { value: 0 }
};
G.uNoise.value = tex('tex/rauschen.jpg', { srgb: false }); G.uRooms.value = tex('tex/raum.jpg');
const lampFallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); lampFallback.needsUpdate = true; G.uLamp.value = lampFallback;

const skyGLSL = `
uniform sampler2D uSkyA,uSkyB; uniform vec4 uSkyP; uniform vec2 uSkyG;
vec2 skyUv(vec3 d,float o){return vec2(atan(d.z,d.x)*.15915494+.5+o,1.-acos(clamp(d.y,-1.,1.))*.31830989/.5625);}
`;
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: G,
  vertexShader: 'varying vec3 vD; void main(){vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww;}',
  fragmentShader: skyGLSL + `varying vec3 vD; uniform vec3 uSunDir; uniform float uNight;
  vec3 s(sampler2D t,vec3 d,float o){vec2 u=skyUv(d,o); return textureLod(t,vec2(u.x,clamp(u.y,.01,.99)),0.).rgb;}
  void main(){vec3 d=normalize(vD); vec3 c=mix(s(uSkyA,d,uSkyP.x)*uSkyG.x,s(uSkyB,d,uSkyP.y)*uSkyG.y,uSkyP.z);
  float g=max(dot(d,uSunDir),0.); c+=vec3(1.,.8,.55)*(pow(g,900.)*.9+pow(g,60.)*.10)*(1.-uNight); gl_FragColor=vec4(c,1.);}`
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = 50; scene.add(sky);

export const sun = new THREE.DirectionalLight(0xffffff, 4); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .12; sun.shadow.radius = 1.6;
{ const c = sun.shadow.camera; c.left = c.bottom = -88; c.right = c.top = 88; c.near = 1; c.far = 420; }
scene.add(sun, sun.target);

const envs = [];
export const time = { h: 15, speed: 1 / 60, night: 0, frozen: false };
function sample(h) {
  h = (h % 24 + 24) % 24; let i = 0; while (i < keys.length - 2 && keys[i + 1][0] <= h) i++;
  const a = keys[i], b = keys[i + 1], k = a[1] === b[1] ? 0 : clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
  return { a: a[1], b: b[1], k };
}
function applySky(s, u = G) {
  const A = stage[s.a], B = stage[s.b], k = s.k;
  u.uSkyA.value = skyTex[s.a]; u.uSkyB.value = skyTex[s.b]; u.uSkyP.value.set(A.off, B.off, k, 0); u.uSkyG.value.set(A.gain, B.gain);
}
const tmpDir = V3();
export function buildEnvs() {
  const pm = new THREE.PMREMGenerator(renderer), sc = new THREE.Scene();
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: G, vertexShader: 'varying vec3 vD; void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: skyGLSL + `varying vec3 vD; uniform float uNight; vec3 l(vec3 c){c=pow(c,vec3(2.2)); return c*(1.+5.*pow(max(c.r,max(c.g,c.b)),4.));}
    void main(){vec3 d=normalize(vD);vec3 e=vec3(d.x,max(d.y,.015),d.z);e=normalize(e);vec3 c=mix(l(textureLod(uSkyA,skyUv(e,uSkyP.x),2.).rgb*uSkyG.x),l(textureLod(uSkyB,skyUv(e,uSkyP.y),2.).rgb*uSkyG.y),uSkyP.z);
    vec3 g=c*vec3(.30,.29,.27)+vec3(.05,.032,.016)*uNight; c=mix(c,g,smoothstep(.02,-.10,d.y)); c+=vec3(.10,.062,.03)*uNight*smoothstep(.35,-.05,abs(d.y)); gl_FragColor=vec4(c,1.);}` });
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), m));
  const pairs = [['nacht', 'daemmerung'], ['daemmerung', 'tag'], ['tag', 'abend'], ['abend', 'daemmerung']];
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  for (const [a, b] of pairs) for (const k of [0, .25, .5, .75]) { applySky({ a, b, k }); G.uNight.value = (a === 'nacht' ? 1 - k : 0) + (a === 'daemmerung' ? .35 * (1 - k) : 0) + (b === 'daemmerung' ? .35 * k : 0); envs.push({ a, b, k, t: pm.fromScene(sc, 0, .1, 100).texture }); }
  renderer.toneMapping = tm; pm.dispose();
}
const envFor = s => { let { a, b, k } = s; if (a === b) { b = null; k = 0; } let best = null, bd = 9; for (const e of envs) { let d = 9; if (b === null) { if (e.a === a && e.k === 0) d = 0; } else if (e.a === a && e.b === b) d = Math.abs(e.k - k); else if (e.a === b && e.b === a) d = Math.abs(1 - e.k - k); if (d < bd) { bd = d; best = e; } } return best.t; };
export function updateTime(dt, focus) {
  if (!time.frozen) time.h = (time.h + dt * time.speed) % 24;
  const s = sample(time.h), A = stage[s.a], B = stage[s.b], k = s.k; applySky(s);
  const w = { nacht: 1, daemmerung: .72, abend: .22, tag: 0 }; const n = lerp(w[s.a], w[s.b], k); time.night = n; G.uNight.value = n;
  let el = lerp(A.el, B.el, k); const swap = s.a === 'nacht' && s.b !== 'nacht' || s.b === 'nacht' && s.a !== 'nacht'; let inten = lerp(A.sun, B.sun, k);
  if (swap) { const m = s.a === 'nacht' ? k : 1 - k; el = m < .5 ? 41 : 7; inten = m < .5 ? lerp(.42, 0, m * 2) : lerp(0, .75, m * 2 - 1); }
  el *= Math.PI / 180; const az = (SUN_U - .5) * Math.PI * 2;
  tmpDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)); G.uSunDir.value.copy(tmpDir);
  sun.color.setRGB(lerp(A.col[0], B.col[0], k), lerp(A.col[1], B.col[1], k), lerp(A.col[2], B.col[2], k)); sun.intensity = inten;
  scene.environmentIntensity = lerp(A.env, B.env, k); renderer.toneMappingExposure = lerp(A.exp, B.exp, k);
  if (envs.length) { const e = envFor(s); if (scene.environment !== e) scene.environment = e; }
  G.uTime.value += dt; G.uTime.value %= 3600;
  shadowStep(focus);
}
// Schattenkarte nur neu zeichnen, wenn sich Spieler oder Sonne deutlich bewegt haben
const lastS = V3(1e9), lastD = V3(); export const shadowState = { dirty: true };
function shadowStep(f) {
  if (!f) return; const d = Math.hypot(f.x - lastS.x, f.z - lastS.z), a = lastD.distanceTo(tmpDir);
  if (d < 14 && a < .012 && !shadowState.dirty) return;
  shadowState.dirty = false; lastS.copy(f); lastD.copy(tmpDir);
  sun.target.position.set(f.x, 0, f.z); sun.position.copy(sun.target.position).addScaledVector(tmpDir, 210); sun.target.updateMatrixWorld(); sun.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
}

// ---------------------------------------------------------------- Material-Bausteine
const C = THREE.ShaderChunk;
/** Standardmaterial mit Himmelsnebel, Laternenlicht, Scheinwerfer; opt.* schaltet Zusatzfunktionen */
export function mat(p = {}, o = {}) {
  const m = p.isMaterial ? p : new THREE.MeshStandardMaterial(p);
  m.onBeforeCompile = s => {
    for (const k in G) s.uniforms[k] = G[k]; if (o.uniforms) Object.assign(s.uniforms, o.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vWp; varying vec3 vFogC; varying float vFogF; uniform float uTime,uFog; ${skyGLSL} ${o.vpars || ''}`)
      .replace('#include <beginnormal_vertex>', (o.vnormal || '') + '\n#include <beginnormal_vertex>\n' + (o.vnormal2 || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vertex || ''))
      .replace('#include <fog_vertex>', `
      { vec4 wq=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        wq=instanceMatrix*wq;
      #endif
      wq=modelMatrix*wq; vWp=wq.xyz; vec3 fd=wq.xyz-cameraPosition; float fl=length(fd); fd/=max(fl,.01); fd=normalize(vec3(fd.x,max(fd.y,.012)+.02,fd.z));
      vFogC=mix(textureLod(uSkyA,skyUv(fd,uSkyP.x),4.5).rgb*uSkyG.x,textureLod(uSkyB,skyUv(fd,uSkyP.y),4.5).rgb*uSkyG.y,uSkyP.z);
      float fq=fl*uFog; vFogF=1.-exp(-fq*fq*1.0-fq*.22); vFogF*=mix(1.,exp(-max(wq.y,0.)*.004),.6); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWp; varying vec3 vFogC; varying float vFogF; uniform float uNight,uTime,uHeadI; uniform sampler2D uLamp,uNoise; uniform vec3 uHeadP,uHeadD; ${o.fpars || ''}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (o.map || ''))
      .replace('#include <color_fragment>', (o.color0 ? '' : '#include <color_fragment>\n') + (o.color || ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough || ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (o.metal || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (o.normal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (o.emit || ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 lm=texture2D(uLamp,vWp.xz/${WORLD.toFixed(1)}+.5).rgb; lm*=lm*uNight*${(7*(o.lampK??1)).toFixed(2)}*exp(-max(vWp.y-1.,0.)*.2);
      vec3 hv=vWp-uHeadP; float hd=length(hv); hv/=max(hd,.01); float hc=smoothstep(.80,.985,dot(hv,uHeadD))*uHeadI/(1.+hd*hd*.012);
      if(hc>.002){ vec3 wn=inverseTransformDirection(normal,viewMatrix); hc*=max(dot(wn,-hv),0.)*.85+.15; }
      reflectedLight.indirectDiffuse+=material.diffuseColor*(lm+vec3(1.,.95,.84)*hc); }` + (o.end || ''))
      .replace('#include <fog_fragment>', (o.fade || '') + 'gl_FragColor.rgb=mix(gl_FragColor.rgb,vFogC,vFogF);');
  };
  m.customProgramCacheKey = () => o.key || ''; return m;
}
let keyN = 0; const K = s => s + (++keyN);
/** Boden-/Wandtextur in Metern (Planprojektion) mit großflächiger Variation */
export function surface(name, scale, p = {}, o = {}) {
  const map = tex(`tex/${name}_c.jpg`), nm = tex(`tex/${name}_n.jpg`, { srgb: false }); map.repeat.set(1 / scale, 1 / scale); nm.repeat.copy(map.repeat);
  return mat({ map, normalMap: nm, roughness: .92, vertexColors: true, ...p }, { key: K('s'), ...o, color: `{ float nz=texture2D(uNoise,vWp.xz*.013).r*.6+texture2D(uNoise,vWp.xz*.0031).r*.4; diffuseColor.rgb*=mix(.66,1.36,nz); }` + (o.color || '') });
}
/** Fassade: Textur je 2x2 Fensterachsen + echte Räume hinter dem Glas (Interior Mapping) */
export function facade(name, win, rough = 1) {
  const map = tex(`tex/${name}_c.jpg`), nm = tex(`tex/${name}_n.jpg`, { srgb: false }), mm = tex(`tex/${name}_m.jpg`, { srgb: false });
  const shop = name === 'laden';
  return mat({ map, normalMap: nm, roughnessMap: mm, metalnessMap: mm, metalness: 1, roughness: rough, vertexColors: true, normalScale: new THREE.Vector2(1.15, 1.15) }, {
    key: K('f'), uniforms: { uWin: { value: new THREE.Vector4(...win) }, uCell: { value: new THREE.Vector2(2, shop ? 1 : 2) } },
    fpars: 'uniform vec4 uWin; uniform vec2 uCell; uniform sampler2D uRooms; float glw; float h21(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}',
    color0: true, color: `
    glw=texture2D(roughnessMap,vRoughnessMapUv).r; float gls=smoothstep(.35,.65,glw);
    diffuseColor.rgb*=mix(vColor.rgb,vec3(1.),gls); float nz=texture2D(uNoise,vec2(vWp.x+vWp.z,vWp.y)*.021).r; diffuseColor.rgb*=mix(.8,1.18,nz)*mix(.62,1.,smoothstep(-.2,2.2,vWp.y));`,
    emit: `
    if(gls>.01){
      vec3 vd=normalize(vWp-cameraPosition); vec3 fn=inverseTransformDirection(nonPerturbedNormal,viewMatrix); vec3 tx=normalize(cross(vec3(0.,1.,0.),fn));
      vec3 rd=vec3(dot(vd,tx),vd.y,-dot(vd,fn)); rd.z=max(rd.z,.02);
      vec2 cu=vMapUv*uCell; vec2 id=floor(cu); vec2 f=fract(cu); float bay=${shop ? '4.' : '3.5'}; float flh=${shop ? '4.' : '3.2'};
      vec2 lo=vec2(uWin.x-.06,uWin.y-.05),hi=vec2(uWin.z+.06,uWin.w+.05); ${name === 'glas' ? 'lo=vec2(0.,.2);hi=vec2(1.);' : ''}
      vec3 p=vec3((f.x-lo.x)*bay,(f.y-lo.y)*flh,0.); vec3 bs=vec3((hi.x-lo.x)*bay,(hi.y-lo.y)*flh,${shop ? '5.5' : '3.6'});
      vec3 tM=(step(0.,rd)*bs-p)/(rd+vec3(1e-4)*sign(rd+vec3(1e-5))); float t=min(tM.x,min(tM.y,tM.z)); vec3 q=p+rd*t;
      vec3 seed=vec3(id,floor(dot(fn,vec3(3.,5.,7.))*2.)+floor(vWp.x*.02)*3.+floor(vWp.z*.02)*7.); float r1=h21(seed+1.3),r2=h21(seed+7.7),r3=h21(seed+15.1);
      vec3 wall=mix(vec3(.62,.55,.46),vec3(.5,.56,.6),r2); vec3 rc;
      if(t==tM.z){ float ri=${shop ? 'floor(6.+r2*1.99)' : name === 'glas' || name === 'stein' || name === 'halle' ? 'floor(4.+r2*1.99)' : 'floor(r2*3.99)'}; vec2 ru=clamp(q.xy/bs.xy,.01,.99); if(r3>.5)ru.x=1.-ru.x; rc=textureLod(uRooms,vec2((mod(ri,4.)+ru.x)*.25,(1.-floor(ri/4.)+ru.y)*.5),1.).rgb;${shop ? ' rc=mix(vec3(dot(rc,vec3(.35,.5,.15))),rc,.55)*1.05;' : ''} }
      else if(t==tM.y) rc=rd.y>0.?vec3(.8):vec3(.22,.15,.10); else rc=${shop ? 'mix(wall*.8,textureLod(uRooms,vec2(.5+fract(q.z*.36)*.25,(clamp(q.y/bs.y,.01,.99))*.5),1.).rgb,.9)*.85; rc=mix(vec3(dot(rc,vec3(.35,.5,.15))),rc,.55)' : 'wall*.8'};
      rc*=mix(1.,.42,clamp(q.z/bs.z,0.,1.)); 
      float cur=${shop ? '0.' : 'step(.62,r3)'}; float cx=abs(f.x-(lo.x+hi.x)*.5)/(hi.x-lo.x)*2.; float cv=cur*smoothstep(.42,.5,cx+.02*sin(f.x*140.)); rc=mix(rc,mix(vec3(.75,.72,.66),vec3(.55,.42,.36),r1)*(.75+.25*sin(f.x*150.)),cv);
      ${shop ? '' : 'float bl=step(.86,r1)*step(lo.y+(hi.y-lo.y)*(.35+.4*r2),f.y); rc=mix(rc,vec3(.72,.71,.68)*(.86+.14*sin(f.y*260.)),bl);'}
      float on=${shop ? '1.' : name === 'glas' ? 'step(.45,r3)' : 'step(.52,r1)'}*smoothstep(.12+r2*.5,.2+r2*.5,uNight); vec3 lc=mix(vec3(1.,.72,.42),vec3(.86,.93,1.),step(.72,r2)*${name === 'glas' ? '1.' : '.5'});
      float fr=pow(1.-clamp(-dot(vd,fn),0.,1.),4.);
      totalEmissiveRadiance+=rc*rc*(vec3(.30,.33,.36)*(1.-uNight*.9)+lc*on*${shop ? '1.05' : '1.2'})*gls*(1.-fr*.9);
    }`,
    metal: `{ float g2=smoothstep(.35,.65,glw); metalnessFactor=mix(metalnessFactor,${name === 'glas' ? '.72' : '.05'},g2); diffuseColor.rgb=mix(diffuseColor.rgb,${name === 'glas' ? 'mix(vec3(.34,.46,.54),vec3(.5,.58,.6),texture2D(uNoise,vWp.xz*.004+.3).r)' : 'vec3(.08,.09,.10)'},g2); }`,
    normal: 'normal=normalize(mix(normal,nonPerturbedNormal,smoothstep(.35,.65,texture2D(roughnessMap,vRoughnessMapUv).r)*.93));'
  });
}

// ---------------------------------------------------------------- Geometrie-Sammler
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.ex = {}; }
  get count() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, u, v, c) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(c[0], c[1], c[2]); return this.p.length / 3 - 1; }
  /** Viereck a(ul) b(ur) c(or) d(ol), gegen den Uhrzeigersinn von vorn gesehen */
  quad(a, b, c, d, uv, col = [1, 1, 1]) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
    uv = uv || [0, 0, Math.hypot(...e), Math.hypot(...f)]; const i = this.count;
    this.v(...a, ...n, uv[0], uv[1], col); this.v(...b, ...n, uv[2], uv[1], col); this.v(...c, ...n, uv[2], uv[3], col); this.v(...d, ...n, uv[0], uv[3], col); this.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /** Bodenplatte mit UV in Metern, optional unterteilt (für weichen Nebelverlauf) */
  floor(x0, z0, x1, z1, y, col, step = 30) {
    const nx = Math.max(1, Math.ceil((x1 - x0) / step)), nz = Math.max(1, Math.ceil((z1 - z0) / step)), b = this.count;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = lerp(x0, x1, i / nx), z = lerp(z0, z1, j / nz); this.v(x, y, z, 0, 1, 0, x, -z, col || [1, 1, 1]); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = b + j * (nx + 1) + i; this.i.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
  }
  box(cx, cy, cz, sx, sy, sz, col, ry = 0, skip = '') {
    const X = sx / 2, Y = sy / 2, Z = sz / 2, c = Math.cos(ry), s = Math.sin(ry), P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    if (!skip.includes('f')) this.quad(P(-X, -Y, Z), P(X, -Y, Z), P(X, Y, Z), P(-X, Y, Z), null, col);
    if (!skip.includes('b')) this.quad(P(X, -Y, -Z), P(-X, -Y, -Z), P(-X, Y, -Z), P(X, Y, -Z), null, col);
    if (!skip.includes('r')) this.quad(P(X, -Y, Z), P(X, -Y, -Z), P(X, Y, -Z), P(X, Y, Z), null, col);
    if (!skip.includes('l')) this.quad(P(-X, -Y, -Z), P(-X, -Y, Z), P(-X, Y, Z), P(-X, Y, -Z), null, col);
    if (!skip.includes('t')) this.quad(P(-X, Y, Z), P(X, Y, Z), P(X, Y, -Z), P(-X, Y, -Z), null, col);
    if (!skip.includes('u')) this.quad(P(-X, -Y, -Z), P(X, -Y, -Z), P(X, -Y, Z), P(-X, -Y, Z), null, col);
  }
  /** Drehkörper: Profil [[r,y],...] um Achse; m = optionale Matrix */
  lathe(prof, seg, col, m, sm = true) {
    const b = this.count, v = V3(), n = V3(), nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    for (let j = 0; j < prof.length; j++) { const a = prof[Math.max(0, j - 1)], c = prof[Math.min(prof.length - 1, j + 1)]; let nr = c[1] - a[1], ny = -(c[0] - a[0]); const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
      for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, x = Math.cos(t), z = Math.sin(t); v.set(prof[j][0] * x, prof[j][1], prof[j][0] * z); n.set(nr * x, ny, nr * z); if (m) { v.applyMatrix4(m); n.applyMatrix3(nm).normalize(); } this.v(v.x, v.y, v.z, n.x, n.y, n.z, i / seg * 2, prof[j][1], typeof col === 'function' ? col(j, i) : Array.isArray(col[0]) ? col[j] : col); } }
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < seg; i++) { const a = b + j * (seg + 1) + i, d = a + seg + 1; this.i.push(a, d, a + 1, a + 1, d, d + 1); }
  }
  cyl(x, y, z, r0, r1, h, seg, col) { this.lathe([[r0, 0], [r1, h], [0, h]], seg, col, new THREE.Matrix4().makeTranslation(x, y, z)); }
  /** Zylinder zwischen zwei Punkten */
  rod(a, b, r, seg, col) { const d = V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize()); this.lathe([[r, 0], [r, l]], seg, col, new THREE.Matrix4().compose(V3(...a), q, V3(1, 1, 1))); }
  /** Glatte Fläche aus Punktreihen */
  grid(rows, col, flip = false, uvf) {
    const R = rows.length, S = rows[0].length, b = this.count, P = (r, s) => rows[clamp(r, 0, R - 1)][clamp(s, 0, S - 1)];
    for (let r = 0; r < R; r++) for (let s = 0; s < S; s++) { const a = P(r, s + 1), c = P(r, s - 1), d = P(r + 1, s), e = P(r - 1, s), u = [a[0] - c[0], a[1] - c[1], a[2] - c[2]], w = [d[0] - e[0], d[1] - e[1], d[2] - e[2]]; let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n) || 1, k = (flip ? -1 : 1) / l; const p = P(r, s); this.v(p[0], p[1], p[2], n[0] * k, n[1] * k, n[2] * k, uvf ? uvf(r, s)[0] : s / (S - 1), uvf ? uvf(r, s)[1] : r / (R - 1), typeof col === 'function' ? col(r, s) : col); }
    for (let r = 0; r < R - 1; r++) for (let s = 0; s < S - 1; s++) { const a = b + r * S + s, d = a + S; if (flip) this.i.push(a, d, a + 1, a + 1, d, d + 1); else this.i.push(a, a + 1, d, a + 1, d + 1, d); }
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    for (const k in this.ex) g.setAttribute(k, new THREE.Float32BufferAttribute(this.ex[k][1], this.ex[k][0]));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
/** Instanzen-Pool: hält alle Standorte, zeichnet nur die in Reichweite (2 Detailstufen) */
export class Pool {
  constructor(levels, { cast = false, tint = false } = {}) { this.levels = levels; this.items = []; this.tint = tint; this.cast = cast; this.last = V3(1e9); }
  add(x, y, z, ry = 0, s = 1, col) { const m = new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), typeof s === 'number' ? V3(s, s, s) : s); const it = { x, z, m, col, on: true }; this.items.push(it); return it; }
  init() { for (const l of this.levels) { l.meshes = l.parts.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, Math.min(l.max || 200, this.items.length + 4)); im.frustumCulled = false; im.castShadow = !!(this.cast && l.cast !== false); im.receiveShadow = l.receive !== false; im.count = 0; if (this.tint) im.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(im); return im; }); } return this; }
  update(f, force) {
    if (!force && Math.hypot(f.x - this.last.x, f.z - this.last.z) < 6 && Math.abs(f.y - this.last.y) < 8) return; this.last.copy(f); const c = this.levels.map(() => 0), col = new THREE.Color();
    for (const it of this.items) { if (!it.on) continue; const d = Math.hypot(it.x - f.x, it.z - f.z); let a = 0; for (let k = 0; k < this.levels.length; k++) { const l = this.levels[k]; if (d < l.far) { if (c[k] < l.meshes[0].instanceMatrix.count) { for (const m of l.meshes) { m.setMatrixAt(c[k], it.m); if (this.tint) m.setColorAt(c[k], col.set(it.col ?? 0xffffff)); } c[k]++; } break; } } }
    this.levels.forEach((l, k) => l.meshes.forEach(m => { m.count = c[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }));
  }
}
export const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.ctx = x; t.w = w; t.h = h; if (draw) draw(x, w, h); return t; };
