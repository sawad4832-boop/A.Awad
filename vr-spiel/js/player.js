// Spieler: VR im Sitzen, Hände, Controller, Komfort – plus Tastatur/Maus zum Ausprobieren am PC
import { THREE, V3, clamp, lerp, angDiff, rig, camera, renderer, scene, glb, mat, G, canvas } from './core.js';
import * as W from './world.js';
import { sfx } from './audio.js';
export const inp = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, lg: 0, rg: 0, now: {}, old: {}, ate: {}, eat: k => { inp.ate[k] = true; }, down: k => inp.now[k] && !inp.old[k] && !inp.ate[k], up: k => !inp.now[k] && inp.old[k], held: k => !!inp.now[k] };
export const set = Object.assign({ snap: true, vignette: .7, smoothSpeed: 1.6, mus: .7, fx: 1, hand: false, wheel: true }, JSON.parse(localStorage.getItem('nordhafen-einst') || '{}'));
export const saveSet = () => localStorage.setItem('nordhafen-einst', JSON.stringify(set));
export const pl = { x: 0, y: 0, z: 0, yaw: 0, vy: 0, hp: 100, seat: null, v: 0, head: V3(), quat: new THREE.Quaternion(), dir: V3(0, 0, -1), eyeH: 1.68, frozen: false, flash: 0 };
// ---------------------------------------------------------------- Hände
const FING = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']; export const hands = [];
export async function loadHands() {
  for (const [i, n] of [[0, 'left'], [1, 'right']]) {
    const g = await glb(`model/${n}.glb`), root = g.scene, by = {}; let mesh; root.traverse(o => { by[o.name] = o; if (o.isSkinnedMesh) mesh = o; }); root.updateMatrixWorld(true);
    for (const f of FING) { const ch = [f + '-metacarpal', f + '-phalanx-proximal', ...(f === 'thumb' ? [] : [f + '-phalanx-intermediate']), f + '-phalanx-distal', f + '-tip'].map(k => by[k]).filter(Boolean); for (let k = 1; k < ch.length; k++) ch[k - 1].attach(ch[k]); }
    const col = [.56, .33, .235]; const N = mesh.geometry.attributes.position.count, P = mesh.geometry.attributes.position, c = new Float32Array(N * 3); for (let k = 0; k < N; k++) { const y = P.getY(k), glove = y > -.026; const s = glove ? [.045, .048, .055] : col; c.set(s, k * 3); } mesh.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); mesh.material = mat({ vertexColors: true, roughness: .62 }, { key: 'hand', lampK: .5 }); mesh.frustumCulled = false; mesh.receiveShadow = false;
    const h = new THREE.Group(); h.add(root); scene.add(h); const fing = FING.map(f => (f === 'thumb' ? ['proximal', 'distal'] : ['proximal', 'intermediate', 'distal']).map(p => { const b = by[f + '-phalanx-' + p]; return { b, q: b.quaternion.clone() }; }));
    hands.push({ side: i, o: h, fing, curl: [0, 0, 0, 0, 0], tgt: [0, 0, 0, 0, 0], pos: V3(), quat: new THREE.Quaternion(), vel: V3(), last: V3(), hold: null, item: null, tip: by['index-finger-tip'], hist: [], wave: 0 });
  }
}
const qx = new THREE.Quaternion(), X = V3(1, 0, 0);
function animHands(dt) { for (const h of hands) h.fing.forEach((f, i) => { h.curl[i] = lerp(h.curl[i], h.tgt[i], 1 - Math.exp(-dt * 18)); f.forEach(({ b, q }, k) => b.quaternion.copy(q).multiply(qx.setFromAxisAngle(X, -h.curl[i] * (i === 0 ? .55 : [1.05, 1.35, .8][k])))); }); }
const POSE = { offen: [.12, .12, .14, .18, .22], faust: [.8, 1, 1, 1, 1], zeigen: [.75, .0, 1, 1, 1], griff: [.55, .42, .95, .98, 1], lenkrad: [.6, .92, .95, .95, .95] };
export const poseHand = (h, p) => { h.tgt = POSE[p]; };
// ---------------------------------------------------------------- Controller
const src = [null, null], grips = [0, 1].map(i => { const c = renderer.xr.getControllerGrip(i); scene.add(c); c.addEventListener('connected', e => { c.h = e.data.handedness === 'left' ? 0 : e.data.handedness === 'right' ? 1 : -1; if (c.h >= 0) { src[c.h] = e.data; gripOf[c.h] = c; } }); c.addEventListener('disconnected', () => { if (c.h >= 0) { src[c.h] = null; } }); return c; }); const gripOf = [null, null];
export const rays = [0, 1].map(i => { const c = renderer.xr.getController(i); c.addEventListener('connected', e => { c.h = e.data.handedness === 'left' ? 0 : 1; rayOf[c.h] = c; }); rig.add(c); return c; }); const rayOf = [null, null]; for (const g of grips) rig.add(g);
export const rayFrom = (h, o, d) => { const r = rayOf[h]; if (xr() && r) { r.getWorldPosition(o); d.set(0, 0, -1).transformDirection(r.matrixWorld); } else { camera.getWorldPosition(o); camera.getWorldDirection(d); } };
export const rayQuat = (h, q) => { const r = rayOf[h]; return xr() && r ? q.setFromRotationMatrix(r.matrixWorld) : camera.getWorldQuaternion(q); };
export const xr = () => renderer.xr.isPresenting;
export const rumble = (h, s = .5, ms = 40) => { try { const a = src[h]?.gamepad?.hapticActuators?.[0]; a?.pulse?.(clamp(s, 0, 1), ms); } catch (e) { /* egal */ } };
const dz = v => Math.abs(v) < .14 ? 0 : (v - Math.sign(v) * .14) / .86;
// Tastatur/Maus
const keys = {}, mouse = { x: 0, y: 0, l: 0, r: 0 }; export const flat = { yaw: 0, pitch: 0, reach: 0 }; addEventListener('keydown', e => { if (e.repeat) return; keys[e.code] = 1; if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); }); addEventListener('keyup', e => { keys[e.code] = 0; }); addEventListener('blur', () => { for (const k in keys) keys[k] = 0; mouse.l = mouse.r = 0; });
canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.l = 1; if (e.button === 2) mouse.r = 1; if (!document.pointerLockElement && !xr()) canvas.requestPointerLock?.()?.catch?.(() => {}); }); addEventListener('mouseup', e => { if (e.button === 0) mouse.l = 0; if (e.button === 2) mouse.r = 0; }); addEventListener('contextmenu', e => e.preventDefault()); addEventListener('mousemove', e => { if (document.pointerLockElement) { flat.yaw -= e.movementX * .0023; flat.pitch = clamp(flat.pitch - e.movementY * .0023, -1.4, 1.4); } });
export const key = k => !!keys[k];
export function readInput() {
  inp.ate = {}; inp.old = inp.now; const n = inp.now = {}; inp.lx = inp.ly = inp.rx = inp.ry = inp.lt = inp.rt = inp.lg = inp.rg = 0;
  if (xr()) { for (const h of [0, 1]) { const g = src[h]?.gamepad; if (!g) continue; const b = i => g.buttons[i]?.value || 0, p = i => !!g.buttons[i]?.pressed, x = dz(g.axes[2] ?? g.axes[0] ?? 0), y = dz(g.axes[3] ?? g.axes[1] ?? 0); if (h === 0) { inp.lx = x; inp.ly = y; inp.lt = b(0); inp.lg = b(1); n.l3 = p(3); n.x = p(4); n.y = p(5); } else { inp.rx = x; inp.ry = y; inp.rt = b(0); inp.rg = b(1); n.r3 = p(3); n.a = p(4); n.b = p(5); } } }
  else { inp.lx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); inp.ly = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); n.a = keys.KeyE; n.b = keys.KeyF || keys.Tab; n.x = keys.Space; n.y = keys.KeyQ; n.l3 = keys.ShiftLeft; n.r3 = keys.KeyC; inp.rt = mouse.l; inp.rg = mouse.r; inp.lt = 0; inp.rx = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0); inp.ry = (keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0); }
  n.rt = inp.rt > .5; n.lt = inp.lt > .5; n.rg = inp.rg > .5; n.lg = inp.lg > .5; n.up = inp.ry < -.6 || keys.ArrowUp; n.dn = inp.ry > .6 || keys.ArrowDown; n.rl = inp.rx < -.6; n.rr = inp.rx > .6;
}
// ---------------------------------------------------------------- Sitzkalibrierung: aktuelle Kopfhaltung wird Augenhöhe der Figur
const cal = { p: V3(0, 0, 0), yaw: 0, ok: false }, calM = new THREE.Matrix4(), T1 = new THREE.Matrix4(), T2 = new THREE.Matrix4(), hE = new THREE.Euler(0, 0, 0, 'YXZ');
let want = 0; export const recenter = () => { want = 3; }; export const needCal = () => { cal.ok = false; want = 4; };
const headL = new THREE.Matrix4(); let headOk = false;
function headLocal() { const f = renderer.xr.getFrame?.(), rs = renderer.xr.getReferenceSpace(); const p = f && rs && f.getViewerPose(rs); if (p) { headL.fromArray(p.transform.matrix); headOk = true; } }
function calibrate() { headLocal(); if (!headOk) return; if (want > 0 && --want === 0) { const m = headL; cal.p.setFromMatrixPosition(m); hE.setFromRotationMatrix(m); cal.yaw = hE.y; cal.ok = true; } }
/** Kamera-Rig so setzen, dass der kalibrierte Kopf genau im Auge der Figur bzw. auf dem Fahrersitz ist */
export function placeRig(base) {
  if (xr()) { calibrate(); calM.makeRotationY(-cal.yaw).multiply(T2.makeTranslation(-cal.p.x, -cal.p.y, -cal.p.z)); rig.matrix.copy(base).multiply(calM); }
  else { rig.matrix.copy(base); camera.rotation.set(flat.pitch, pl.seat ? flat.yaw : 0, 0, 'YXZ'); camera.position.set(0, 0, 0); }
  rig.matrixAutoUpdate = false; rig.matrixWorldNeedsUpdate = true; rig.updateMatrixWorld(true);
}
const camW = new THREE.Matrix4(); export function headPose() { if (xr()) { camW.multiplyMatrices(rig.matrixWorld, headL); pl.head.setFromMatrixPosition(camW); pl.dir.set(0, 0, -1).transformDirection(camW); pl.quat.setFromRotationMatrix(camW); } else { camera.getWorldPosition(pl.head); camera.getWorldDirection(pl.dir); } }
const base = new THREE.Matrix4(), tv = V3(); let turned = 0, stepD = 0; export const comfort = { v: 0 };
export function walk(dt, busy) {
  const headYaw = xr() ? Math.atan2(-pl.dir.x, -pl.dir.z) : pl.yaw; if (!xr()) { pl.yaw = flat.yaw; }
  let turnV = 0; if (xr() && !busy) { if (set.snap) { if (Math.abs(inp.rx) > .65) { if (!turned) { pl.yaw -= Math.sign(inp.rx) * Math.PI / 6; turned = 1; } } else if (Math.abs(inp.rx) < .3) turned = 0; } else { pl.yaw -= inp.rx * set.smoothSpeed * dt; turnV = Math.abs(inp.rx); } }
  const m = Math.min(1, Math.hypot(inp.lx, inp.ly)), run = inp.held('l3') || run_ && m > .8; run_ = m > .5 && run; const sp = pl.frozen ? 0 : m * (run ? 5.6 : 2.6), a = Math.atan2(inp.lx, -inp.ly); pl.v = lerp(pl.v, sp, 1 - Math.exp(-dt * 10)); if (m > .05) dirA = headYaw - a; const ox = pl.x, oz = pl.z; const nx = pl.x - Math.sin(dirA) * pl.v * dt, nz = pl.z - Math.cos(dirA) * pl.v * dt; const h0 = W.floorAt(pl.x, pl.z, pl.y), h1 = W.floorAt(nx, nz, pl.y); if (h1 - h0 < .55 && (h1 > W.SEA - .9 || h1 >= h0)) { pl.x = nx; pl.z = nz; } W.pushCircle(pl, .28, pl.y);
  const g = W.floorAt(pl.x, pl.z, pl.y); if (inp.down('x') && pl.y < g + .05 && !busy && !pl.frozen) pl.vy = 4.6; pl.vy -= 11 * dt; pl.y += pl.vy * dt; if (pl.y <= g) { if (pl.vy < -9) { pl.hp -= (-pl.vy - 9) * 7; pl.flash = 1; sfx.hurt(); } pl.y = pl.vy < -.1 ? g : lerp(pl.y, g, .4); pl.y = g; pl.vy = 0; } else if (pl.vy <= 0 && pl.y - g < .3) { pl.y = lerp(pl.y, g, 1 - Math.exp(-dt * 16)); }
  stepD += Math.hypot(pl.x - ox, pl.z - oz); if (stepD > (run ? 1.5 : .85) && pl.y < g + .1) { stepD = 0; sfx.step(); } ey = lerp(ey, pl.y, 1 - Math.exp(-dt * 14)); if (Math.abs(ey - pl.y) > 1.5) ey = pl.y;
  comfort.v = lerp(comfort.v, clamp(pl.v / 5.6 * .8 + turnV, 0, 1) * set.vignette, 1 - Math.exp(-dt * 6)); base.makeRotationY(pl.yaw).setPosition(pl.x, ey + pl.eyeH, pl.z); placeRig(base);
}
let run_ = false, dirA = 0, ey = 0; export const teleport = (x, z, yaw, y) => { pl.x = x; pl.z = z; pl.y = y ?? W.groundH(x, z); ey = pl.y; pl.vy = 0; if (yaw !== undefined) { pl.yaw = yaw; flat.yaw = yaw; } };
/** Handpositionen aus Controllern bzw. am PC vor der Kamera */
export function updateHands(dt, seatPose) {
  hands.forEach((h, i) => { const g = gripOf[i]; h.active = true; if (xr()) { if (g && src[i]) { g.matrixWorld.decompose(h.pos, h.quat, tv); } else h.active = false; } else { camera.updateMatrixWorld(); tv.set(i ? .2 : -.2, -.17 - (i ? 0 : 0), -.42 - (i ? flat.reach : 0)).applyMatrix4(camera.matrixWorld); h.pos.copy(tv); camera.getWorldQuaternion(h.quat); h.quat.multiply(qx.setFromAxisAngle(X, 1.25)); }
    if (dt > 0) { tv.copy(h.pos).sub(h.last).divideScalar(dt); if (tv.length() < 40) h.vel.lerp(tv, .45); h.last.copy(h.pos); } if (!h.lock) { h.o.position.copy(h.pos); h.o.quaternion.copy(h.quat); } h.o.visible = h.active && !(h.hide) && (xr() || !!h.item || !!h.hold || !!h.lock); });
  animHands(dt);
}
/** Winken erkennen: Hand über Schulterhöhe, seitlich schnell hin und her */
export function waving(h, dt) { if (!xr()) return key('KeyG'); const y = h.pos.y - pl.head.y; tv.set(-pl.dir.z, 0, pl.dir.x); const v = tv.dot(h.vel) - (pl.seat ? 0 : 0); if (y > -.22 && Math.abs(v) > .45) { const s = Math.sign(v); if (s !== h.ws) { h.ws = s; h.wave += .34; } } h.wave = Math.max(0, h.wave - dt * .55); if (h.wave > 1) { h.wave = 0; return true; } return false; }
// ---------------------------------------------------------------- Tunnelblick gegen Übelkeit + Trefferanzeige
const vig = new THREE.Mesh(new THREE.SphereGeometry(.22, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, uniforms: { v: { value: 0 }, r: { value: 0 }, b: { value: 0 } }, vertexShader: 'varying vec3 p; void main(){p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p; uniform float v,r,b; void main(){ float d=acos(clamp(-normalize(p).z,-1.,1.)); float a=smoothstep(mix(1.7,.55,v),mix(2.1,.95,v),d)*step(.01,v); float q=smoothstep(.45,1.35,d)*r*.75; gl_FragColor=vec4(vec3(.75,.02,.02)*step(a,q)*(1.-b),max(max(a,q*.7),b)); }' })); vig.renderOrder = 999; vig.frustumCulled = false; scene.add(vig); export const fade = { b: 1, to: 0 };
export function updateVignette(dt) { fade.b = clamp(fade.b + Math.sign(fade.to - fade.b) * dt * 2.6, 0, 1); if (Math.abs(fade.to - fade.b) < .03) fade.b = fade.to; pl.flash = Math.max(0, pl.flash - dt * 1.6); const u = vig.material.uniforms; u.v.value = xr() ? comfort.v : 0; u.r.value = pl.flash + (pl.hp < 25 ? .25 : 0); u.b.value = fade.b; vig.visible = u.v.value > .02 || u.r.value > .01 || fade.b > .01; vig.position.copy(pl.head); vig.quaternion.copy(pl.quat); }
