// Fahrzeuge: Physik, Verkehr, Polizei, Rennfahrer, Wegsuche
import { THREE, V3, clamp, lerp, angDiff, rng, scene, G, time } from './core.js';
import * as W from './world.js';
import { SPECS, TYPES, buildCar, merged, wheelGeo, instanced } from './carshape.js';
const R = Math.random, pick = a => a[Math.floor(R() * a.length)];
export const COLORS = [[.62, .64, .66], [.02, .022, .026], [.86, .86, .84], [.33, .03, .025], [.03, .07, .2], [.18, .2, .21], [.02, .14, .12], [.75, .3, .03], [.5, .46, .38], [.02, .2, .38], [.6, .52, .06], [.24, .05, .2]];
export const cars = []; export const events = { crash: () => {}, hitPed: () => {}, honk: () => {}, skid: () => {} };
const built = {}, fleet = {}; let wheelsHi, wheelsLo, blobs;
export function initCars() {
  for (const t of TYPES) { const b = built[t] = buildCar(t), l = buildCar(t, 1); const hi = instanced(merged(b), 14), lo = instanced(merged(l), 44); scene.add(hi, lo); fleet[t] = { hi, lo }; const c = SPECS[t]; c.wb = (c.wr - c.wf) * c.L; c.hw = c.w[4][1]; c.wheels = b.wheels; c.eye = b.eye; }
  wheelsHi = instanced(wheelGeo(), 90); wheelsLo = instanced(wheelGeo(1), 240); scene.add(wheelsHi, wheelsLo);
  const bg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, uniforms: { uNight: G.uNight }, vertexShader: 'varying vec2 u; void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u; uniform float uNight; void main(){vec2 q=max(abs(u)-vec2(.55,.7),0.)/vec2(.45,.3); float a=1.-smoothstep(0.,1.,length(q)); gl_FragColor=vec4(0.,0.,0.,a*mix(.72,.5,uNight));}' });
  blobs = new THREE.InstancedMesh(bg, bm, 160); blobs.frustumCulled = false; blobs.renderOrder = 3; scene.add(blobs);
  // Scheinwerferkegel des Verkehrs am Boden
  const hm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { uNight: G.uNight }, vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u; uniform float uNight; void main(){float d=u.y; float w=.12+.36*d; float x=abs(u.x-.5); float a=(1.-smoothstep(w*.3,w,x))*smoothstep(0.,.12,d)*pow(1.-d,1.4); gl_FragColor=vec4(vec3(1.,.93,.78)*a*.34*uNight,1.);}' });
  beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), hm, 60); beams.frustumCulled = false; beams.renderOrder = 4; scene.add(beams);
}
let beams;
// ---------------------------------------------------------------- Straßennetz
export const nodes = []; const NX = 7, NZ = 6, nid = (i, j) => j * NX + i;
export function buildGraph() {
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) nodes.push({ x: W.XS[i], z: W.ZS[j], a: [], i, j, y: 0 });
  const link = (a, b) => { const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); nodes[a].a.push([b, d]); nodes[b].a.push([a, d]); };
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { if (i < NX - 1) link(nid(i, j), nid(i + 1, j)); if (j < NZ - 1) link(nid(i, j), nid(i, j + 1)); }
  let p = nid(4, 0); for (let k = 3; k < W.road.length - 2; k += 4) { nodes.push({ x: W.road[k].x, z: W.road[k].z, y: W.road[k].y, a: [], hill: 1 }); link(p, nodes.length - 1); p = nodes.length - 1; } link(p, nid(6, 2));
  for (let j = 0; j < NZ; j++) { nodes.push({ x: -300, z: W.ZS[j], y: 0, a: [], quay: 1 }); link(nid(0, j), nodes.length - 1); if (j) link(nodes.length - 2, nodes.length - 1); }
}
export const nearestNode = (x, z) => { let b = 0, bd = 1e9; nodes.forEach((n, i) => { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
export function route(x0, z0, x1, z1) {
  const s = nearestNode(x0, z0), e = nearestNode(x1, z1), g = new Map([[s, 0]]), from = new Map(), open = [[0, s]], E = nodes[e];
  while (open.length) { let k = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i; const [, n] = open.splice(k, 1)[0]; if (n === e) break; for (const [m, d] of nodes[n].a) { const c = g.get(n) + d; if (c < (g.get(m) ?? 1e9)) { g.set(m, c); from.set(m, n); open.push([c + Math.hypot(nodes[m].x - E.x, nodes[m].z - E.z), m]); } } }
  const p = [e]; let n = e; while (n !== s && from.has(n)) { n = from.get(n); p.push(n); } p.reverse(); const pts = p.map(i => nodes[i]);
  if (pts.length > 1) { const a = pts[0], b = pts[1], t = ((x0 - a.x) * (b.x - a.x) + (z0 - a.z) * (b.z - a.z)); if (t > 0) pts.shift(); } if (pts.length > 1) { const a = pts.at(-1), b = pts.at(-2); if ((x1 - a.x) * (b.x - a.x) + (z1 - a.z) * (b.z - a.z) > 0) pts.pop(); } return pts;
}
// ---------------------------------------------------------------- Auto
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = V3(), ONE = V3(1, 1, 1);
export class Car {
  constructor(type, x, z, yaw, mode = 'parked', col) { this.t = type; this.c = SPECS[type]; this.x = x; this.z = z; this.y = W.groundH(x, z); this.yaw = yaw; this.pitch = this.roll = 0; this.vx = this.vy = this.vz = 0; this.w = 0; this.steer = 0; this.gas = 0; this.brake = 0; this.hand = 0; this.spin = 0; this.mode = mode; this.hp = 100; this.lights = 0; this.col = col || (this.c.taxi ? [.86, .66, .1] : this.c.cop ? [.8, .82, .84] : pick(COLORS)); this.air = false; this.id = Car.n++; this.m = new THREE.Matrix4(); this.squat = 0; cars.push(this); this.slip = 0; this.stuck = 0; }
  static n = 1;
  get fx() { return -Math.sin(this.yaw); } get fz() { return -Math.cos(this.yaw); }
  get speed() { return this.vx * this.fx + this.vz * this.fz; }
  remove() { const i = cars.indexOf(this); if (i >= 0) cars.splice(i, 1); this.gone = true; }
  /** Arcade-Physik: Längs-/Querkräfte, Handbremse, Sprünge, Hangneigung */
  drive(dt) {
    const c = this.c, fx = this.fx, fz = this.fz, rx = -fz, rz = fx; let vf = this.vx * fx + this.vz * fz, vl = this.vx * rx + this.vz * rz; const dead = this.hp <= 0;
    const gh = W.groundH(this.x, this.z), off = this.onGrass = gh > .3 && !this.nearRoad() || gh < -.35;
    if (!this.air) {
      const g = off ? .62 : 1, gas = dead ? 0 : this.gas; let a = 0;
      if (gas > 0) a += vf < -.5 ? 16 * gas : gas * c.power * g * Math.max(0, 1 - Math.max(0, vf) / c.vmax) * (vf < 12 ? 1.12 : 1); if (this.brake > 0) a -= vf > .6 ? this.brake * 19 * g : dead ? 0 : this.brake * 6.5 * Math.max(0, 1 + vf / 11);
      if (this.hand) a -= Math.sign(vf) * Math.min(Math.abs(vf) / dt, 8.5); a -= vf * .035 + Math.sign(vf) * Math.min(Math.abs(vf) / dt, off ? 1.9 : gas || this.brake ? .25 : .9); a += Math.sin(this.pitch) * -9.8 * .9; this.acc = a; vf += a * dt;
      const grip = c.grip * g * (this.hand ? .38 : 1), sp = Math.abs(vf), maxA = lerp(.62, .10, clamp(sp / 42, 0, 1)); const st = clamp(this.steer, -1, 1) * maxA; let yr = vf / c.wb * Math.tan(st); const lim = (grip * (this.hand ? 3.2 : 1.05)) / Math.max(4, sp); yr = clamp(yr, -lim, lim); this.w = lerp(this.w, yr, 1 - Math.exp(-dt * (this.hand ? 4 : 11)));
      const f = Math.min(Math.abs(vl), (Math.abs(vl) * 5 + grip * .55) * dt * (this.hand ? .32 : 1)); vl -= Math.sign(vl) * f; this.slip = Math.abs(vl) + (this.hand && sp > 4 ? 3 : 0); if (this.brake > .85 && sp > 9 && vf > 0) this.slip += 1.5;
    } else { this.slip = 0; this.w *= Math.exp(-dt * .3); }
    this.yaw -= this.w * dt; const nf = this.air ? [fx, fz] : [this.fx, this.fz], r2 = [-nf[1], nf[0]]; this.vx = nf[0] * vf + r2[0] * vl; this.vz = nf[1] * vf + r2[1] * vl; this.x += this.vx * dt; this.z += this.vz * dt; this.spin += vf / c.r * dt;
    this.settle(dt); if (this.collideStatic()) { /* */ }
  }
  nearRoad() { for (let i = 0; i < W.road.length; i += 1) { const r = W.road[i]; if (Math.abs(r.x - this.x) < 7 && Math.abs(r.z - this.z) < 7) return true; } return false; }
  settle(dt) {
    const c = this.c, fx = this.fx, fz = this.fz, a = c.wb / 2, b = c.hw * .8; const H = (f, s) => W.groundH(this.x + fx * f - fz * s, this.z + fz * f + fx * s); const fl = H(a, -b), fr = H(a, b), rl = H(-a, -b), rr = H(-a, b), g = Math.max((fl + fr + rl + rr) / 4, H(0, 0) - .1);
    this.vy -= 13.5 * dt; const ny = this.y + this.vy * dt; const wasAir = this.air;
    if (ny <= g + .02 || (!this.air && ny < g + .16 && this.vy < 1.5)) { const rate = (g - this.y) / Math.max(dt, .004); if (this.air && this.vy < -5) { this.land = -this.vy; events.crash(this, -this.vy * .5, 'landung'); } this.y = lerp(this.y, g, g > this.y ? 1 - Math.exp(-dt * 26) : 1 - Math.exp(-dt * 16)); this.vy = clamp(rate * .8, -6, 9); if (g < -1.0 && this.x > -345) this.wet = true; this.air = false; } else { this.y = ny; this.air = this.y > g + .22; }
    if (wasAir && !this.air && this.airT > .7) this.jumped = this.airT; this.airT = this.air ? (this.airT || 0) + dt : 0;
    const tp = this.air ? this.pitch - dt * .12 : Math.atan2((fl + fr - rl - rr) / 2, c.wb), tr = this.air ? this.roll : Math.atan2((fl + rl - fr - rr) / 2, b * 2), k = 1 - Math.exp(-dt * (this.air ? 2 : 13)); this.pitch = lerp(this.pitch, tp, k); this.roll = lerp(this.roll, tr, k); this.squat = lerp(this.squat, clamp((this.acc || 0) * .0028, -.045, .03), 1 - Math.exp(-dt * 6)); this.lean = lerp(this.lean || 0, clamp(this.w * this.speed * .0042, -.05, .05), 1 - Math.exp(-dt * 6));
    if (this.y < W.SEA - .4) this.sunk = true;
  }
  collideStatic() {
    const c = this.c, hl = c.L / 2, hw = c.hw, fx = this.fx, fz = this.fz; let hit = false;
    for (const o of W.query(this.x, this.z, hl + 1)) {
      if (this.y > o.y1 - .3 || this.y + c.H < o.y0) continue; let nx, nz, dep;
      if (o.c) { const dx = o.x - this.x, dz = o.z - this.z, f = dx * fx + dz * fz, s = -dx * fz + dz * fx, cf = clamp(f, -hl, hl), cs = clamp(s, -hw, hw), ex = f - cf, es = s - cs, d = Math.hypot(ex, es); if (d >= o.r) continue; let lf, ls; if (d > 1e-4) { lf = -ex / d; ls = -es / d; dep = o.r - d; } else if (hl - Math.abs(f) < hw - Math.abs(s)) { lf = -Math.sign(f); ls = 0; dep = hl - Math.abs(f) + o.r; } else { lf = 0; ls = -Math.sign(s); dep = hw - Math.abs(s) + o.r; } nx = lf * fx - ls * fz; nz = lf * fz + ls * fx; }
      else { const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, ex = (o.x1 - o.x0) / 2, ez = (o.z1 - o.z0) / 2, dx = this.x - cx, dz = this.z - cz; let best = 1e9; for (const [ax, az] of [[1, 0], [0, 1], [fx, fz], [-fz, fx]]) { const d = dx * ax + dz * az, r = Math.abs(ax) * ex + Math.abs(az) * ez + hl * Math.abs(ax * fx + az * fz) + hw * Math.abs(-ax * fz + az * fx), p = r - Math.abs(d); if (p <= 0) { best = -1; break; } if (p < best) { best = p; const s = Math.sign(d) || 1; nx = ax * s; nz = az * s; } } if (best < 0) continue; dep = best; }
      this.x += nx * dep; this.z += nz * dep; const vn = this.vx * nx + this.vz * nz; if (vn < 0) { const imp = -vn, e = 1.22; this.vx -= vn * nx * e; this.vz -= vn * nz * e; const tx = -nz, tz = nx, vt = this.vx * tx + this.vz * tz; this.vx -= tx * vt * .1; this.vz -= tz * vt * .1; const side = (fx * nz - fz * nx); this.w += clamp(side * imp * .05, -1.4, 1.4) * (vt > 0 ? 1 : 1); if (imp > 2) { hit = true; this.damage(imp * (o.c ? 1.1 : 1.5)); events.crash(this, imp, o); } }
    } return hit;
  }
  damage(v) { if (v < 4) return; if (this.mode === 'player' && this.tough) v *= .5; this.hp = Math.max(0, this.hp - v * .9); }
  mat4(out = this.m) { E.set(this.pitch + this.squat, this.yaw, this.roll + (this.lean || 0)); return out.compose(P.set(this.x, this.y, this.z), Q.setFromEuler(E), ONE); }
}
/** Zusammenstoß zweier Autos (OBB) mit Impulsaustausch */
function pair(a, b, dt) {
  const dx = b.x - a.x, dz = b.z - a.z, r = (a.c.L + b.c.L) / 2; if (dx * dx + dz * dz > r * r || Math.abs(a.y - b.y) > 1.6) return; let best = 1e9, nx, nz; const A = [a.fx, a.fz], B = [b.fx, b.fz];
  for (const [ax, az] of [[A[0], A[1]], [-A[1], A[0]], [B[0], B[1]], [-B[1], B[0]]]) { const d = dx * ax + dz * az, ra = a.c.L / 2 * Math.abs(ax * A[0] + az * A[1]) + a.c.hw * Math.abs(-ax * A[1] + az * A[0]), rb = b.c.L / 2 * Math.abs(ax * B[0] + az * B[1]) + b.c.hw * Math.abs(-ax * B[1] + az * B[0]), p = ra + rb - Math.abs(d); if (p <= 0) return; if (p < best) { best = p; const s = Math.sign(d) || 1; nx = ax * s; nz = az * s; } }
  const ma = a.c.mass, mb = b.c.mass, t = ma + mb; a.x -= nx * best * mb / t; a.z -= nz * best * mb / t; b.x += nx * best * ma / t; b.z += nz * best * ma / t;
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz; if (rv < 0) { const j = -rv * 1.28 / (1 / ma + 1 / mb); a.vx -= nx * j / ma; a.vz -= nz * j / ma; b.vx += nx * j / mb; b.vz += nz * j / mb; const cr = (dx * nz - dz * nx) * .10; a.w += clamp(cr * -rv * .2, -1.6, 1.6); b.w += clamp(cr * -rv * .2, -1.6, 1.6); const imp = -rv; if (imp > 1.2) { a.damage(imp * 1.1); b.damage(imp * 1.1); events.crash(a, imp, b); for (const q of [a, b]) if (q.mode === 'traffic' || q.mode === 'parked') { q.was = q.mode; q.mode = 'wreck'; q.wt = 6; } } }
}
// ---------------------------------------------------------------- Verkehr auf Fahrspuren
const D = [[0, -1], [1, 0], [0, 1], [-1, 0]], LANE = 2.05; export const traffic = { n: 14, on: true };
function edge(c, i, j, d) { const [dx, dz] = D[d], rx = -dz, rz = dx, x = W.XS[i], z = W.ZS[j]; c.p = { i, j, d, x0: x + dx * 9 + rx * LANE, z0: z + dz * 9 + rz * LANE, x1: x + dx * 81 + rx * LANE, z1: z + dz * 81 + rz * LANE, len: 72, line: 1 }; }
const valid = (i, j, d) => { const a = i + D[d][0], b = j + D[d][1]; return a >= 0 && b >= 0 && a < NX && b < NZ; };
function turn(c) { const p = c.p, i = p.i + D[p.d][0], j = p.j + D[p.d][1]; const o = [p.d, p.d, (p.d + 1) % 4, (p.d + 3) % 4].filter(d => valid(i, j, d)); const d = o.length ? pick(o) : (p.d + 2) % 4, q = {}; edge(q, i, j, d); const n = q.p, st = d === p.d; const cx = st ? (p.x1 + n.x0) / 2 : D[p.d][0] ? n.x0 : p.x1, cz = st ? (p.z1 + n.z0) / 2 : D[p.d][0] ? p.z1 : n.z0; c.p = { x0: p.x1, z0: p.z1, cx, cz, x1: n.x0, z1: n.z0, len: st ? 18 : Math.hypot(n.x0 - p.x1, n.z0 - p.z1) * 1.12, next: n }; }
export function spawnTraffic(f, near = 80, far = 175, type) {
  for (let k = 0; k < 12; k++) { const i = Math.floor(R() * NX), j = Math.floor(R() * NZ), d = Math.floor(R() * 4); if (!valid(i, j, d)) continue; const q = {}; edge(q, i, j, d); const t = R() * 60, x = q.p.x0 + D[d][0] * t, z = q.p.z0 + D[d][1] * t, r = Math.hypot(x - f.x, z - f.z); if (r < near || r > far) continue; if (cars.some(c => Math.hypot(c.x - x, c.z - z) < 11)) continue; const c = new Car(type || pick(['limo', 'limo', 'klein', 'klein', 'kombi', 'kombi', 'van', 'taxi', 'sport', 'limo']), x, z, Math.atan2(-D[d][0], -D[d][1]), 'traffic'); c.p = q.p; c.s = t; c.v = 8; c.vm = 9 + R() * 5; return c; } return null;
}
const ped = []; export const obstacles = ped;               // Fußgänger/Spieler als Hindernis: {x,z}
function trafficStep(c, dt) {
  const p = c.p, fx = c.fx, fz = c.fz; let lim = p.line ? c.vm : 6.2; const rest = p.len - c.s;
  if (p.line) { const ax = D[p.d][0] ? 2 : 0; if (W.signalPhase !== ax && rest < 34 && rest > .5) lim = Math.min(lim, Math.sqrt(Math.max(0, rest - 1.6) * 7)); if (rest < 14) lim = Math.min(lim, 7.5); }
  let wait = false; const look = 6 + c.v * 1.25, me = c.c.L / 2; const chk = (x, z, r, w) => { const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz - me - r; if (f < -1.2 || f > look) return; const s = Math.abs(-dx * fz + dz * fx); if (s < c.c.hw + w) { lim = Math.min(lim, Math.max(0, (f - 1.8) * 1.4)); wait = true; } };
  if (!(c.ghost > 0)) for (const o of cars) if (o !== c && Math.abs(o.x - c.x) < 30 && Math.abs(o.z - c.z) < 30) { if (o.p?.line && c.p.line && o.p.d === (c.p.d + 2) % 4) continue; if (o.mode === 'parked' && p.line) continue; chk(o.x, o.z, o.c.L * .42, .75); } for (const o of ped) chk(o.x, o.z, .2, .45);
  c.v += clamp(lim - c.v, -9 * dt, 3.2 * dt); c.v = Math.max(0, c.v); c.brakeL = lim < c.v - .4 || c.v < .3; if (c.v < .3 && wait) { c.wait = (c.wait || 0) + dt; if (c.wait > 7) { c.ghost = 2.5; c.wait = 0; } if (c.wait > 2.5 && c.wait < 2.5 + dt * 1.5 && R() < .5) events.honk(c); } else c.wait = 0; if (c.ghost > 0) c.ghost -= dt;
  c.s += c.v * dt; if (c.s >= p.len) { c.s -= p.len; if (p.line) turn(c); else c.p = { ...p.next }; } const q = c.p, t = clamp(c.s / q.len, 0, 1); let x, z, tx, tz; if (q.line) { x = lerp(q.x0, q.x1, t); z = lerp(q.z0, q.z1, t); tx = q.x1 - q.x0; tz = q.z1 - q.z0; } else { const u = 1 - t; x = u * u * q.x0 + 2 * u * t * q.cx + t * t * q.x1; z = u * u * q.z0 + 2 * u * t * q.cz + t * t * q.z1; tx = u * (q.cx - q.x0) + t * (q.x1 - q.cx); tz = u * (q.cz - q.z0) + t * (q.z1 - q.cz); }
  c.vx = (x - c.x) / dt; c.vz = (z - c.z) / dt; if (Math.hypot(c.vx, c.vz) > 40) c.vx = c.vz = 0; c.x = x; c.z = z; const ny = Math.atan2(-tx, -tz), dy = angDiff(ny, c.yaw); c.steer = clamp(-dy * 9 / Math.max(1, c.v * dt * 8), -1, 1) * (q.line ? 0 : .7); c.yaw += dy * (1 - Math.exp(-dt * 14)); c.spin += c.v / c.c.r * dt; c.y = 0; c.pitch = c.roll = 0; c.squat = lerp(c.squat, c.brakeL && c.v > 1 ? -.015 : 0, dt * 5);
}
// ---------------------------------------------------------------- KI-Fahrer (Polizei, Rennen, Flucht)
export function aiDrive(c, tx, tz, vmax, dt, direct) {
  c.rt = (c.rt || 0) - dt; const dist = Math.hypot(tx - c.x, tz - c.z); let gx = tx, gz = tz;
  if (!direct && dist > 30) { if (!c.path || c.rt < 0) { c.path = route(c.x, c.z, tx, tz); c.rt = 1.6 + R(); } while (c.path.length && Math.hypot(c.path[0].x - c.x, c.path[0].z - c.z) < (c.path[0].hill ? 9 : 13)) c.path.shift(); if (c.path.length) { gx = c.path[0].x; gz = c.path[0].z; } }
  const a = angDiff(c.yaw, Math.atan2(-(gx - c.x), -(gz - c.z))), sp = c.speed; const gd = Math.hypot(gx - c.x, gz - c.z);
  if (c.rev > 0) { c.rev -= dt; c.gas = 0; c.brake = 1; c.steer = -clamp(a * 2, -1, 1); c.hand = 0; c.drive(dt); return; }
  c.steer = clamp(a * 1.9, -1, 1); let v = vmax * lerp(1, .32, clamp(Math.abs(a) * 1.25 - .1, 0, 1)); if (!direct && c.path?.length > 1) { const n = c.path[1], q = c.path[0], turnA = Math.abs(angDiff(Math.atan2(n.x - q.x, n.z - q.z), Math.atan2(q.x - c.x, q.z - c.z))); if (turnA > .5) v = Math.min(v, 11 + Math.max(0, gd - 12) * .75); }
  for (const o of cars) if (o !== c && o !== c.target) { const dx = o.x - c.x, dz = o.z - c.z, f = dx * c.fx + dz * c.fz, s = -dx * c.fz + dz * c.fx; if (f > 0 && f < 9 + sp * .8 && Math.abs(s) < 2.1) { c.steer = clamp(c.steer + (s > 0 ? -.5 : .5), -1, 1); if (f < 6) v = Math.min(v, 7); } }
  c.gas = sp < v ? 1 : 0; c.brake = sp > v + 3 ? .8 : 0; c.hand = Math.abs(a) > 1.1 && sp > 11 ? 1 : 0; c.drive(dt); if (sp < 1.2 && c.gas) { c.stuck += dt; if (c.stuck > 1.4) { c.rev = 1.3; c.stuck = 0; c.path = null; } } else c.stuck = 0;
}
// ---------------------------------------------------------------- Aktualisierung & Zeichnen
export const near = []; const col3 = new THREE.Color();
export function updateCars(dt, f, view, hidden) {
  let n = 0; for (let i = cars.length - 1; i >= 0; i--) { const c = cars[i], d = Math.hypot(c.x - f.x, c.z - f.z); if (c.mode === 'traffic') { n++; if (d > 230) { c.remove(); continue; } trafficStep(c, dt); } else if (c.mode === 'wreck' || c.mode === 'free') { c.gas = 0; c.brake = 0; c.hand = 1; c.steer = 0; if (Math.abs(c.vx) + Math.abs(c.vz) > .05 || c.air) c.drive(dt); if (d > 170 && !c.keep) c.remove(); } }
  if (traffic.on && n < traffic.n && R() < .25) spawnTraffic(f, f.y > 25 ? 40 : 75);
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) { const a = cars[i], b = cars[j], dyn = a.mode !== 'parked' && a.mode !== 'traffic' || b.mode !== 'parked' && b.mode !== 'traffic'; if (dyn) pair(a, b, dt); }
  draw(f, view, hidden);
}
export function parkedAround(f, spots) { for (const s of spots) { const d = Math.hypot(s[0] - f.x, s[1] - f.z); if (d < 170 && !s.car && !s.taken && d > (s.init ? 60 : 0) && !cars.some(c => c.mode !== 'traffic' && Math.abs(c.x - s[0]) < 5 && Math.abs(c.z - s[1]) < 5)) { s.car = new Car(s[4] ? pick(['sport', 'kombi', 'limo']) : pick(['limo', 'klein', 'klein', 'kombi', 'kombi', 'van', 'limo', 'sport']), s[0], s[1], s[2] + (R() < .5 ? Math.PI : 0) * 0, 'parked'); s.init = 1; } else if (s.car && d > 200) { if (s.car.mode === 'parked') s.car.remove(); s.car = null; } if (s.car && s.car.mode !== 'parked') { s.car = null; s.taken = 1; } } }
const wm = new THREE.Matrix4(), ws = new THREE.Matrix4(), rot = new THREE.Matrix4(), ry = new THREE.Matrix4();
function draw(f, v, hidden) {
  const cnt = {}; for (const t in fleet) cnt[t] = [0, 0]; let wh = 0, wl = 0, bn = 0, hn = 0; const night = time.night > .35 ? 1 : 0;
  for (const c of cars) { const dx = c.x - f.x, dz = c.z - f.z, d = Math.hypot(dx, dz); c.mat4(); if (d > 320 || (d > 14 && v && dx * v.x + dz * v.z < -d * .35)) continue; let lv = d < 32 ? 0 : 1; const fl = fleet[c.t]; if (lv === 0 && cnt[c.t][0] >= 14) lv = 1; if (lv && cnt[c.t][1] >= 44) continue; const im = lv ? fl.lo : fl.hi; const L = c.mode === 'parked' ? 0 : c.lights || night;
    if (c !== hidden) { const k = cnt[c.t][lv]++; im.setMatrixAt(k, c.m); im.iCol.setXYZ(k, ...c.col); im.iSt.setXYZW(k, L, c.brakeL || c.mode === 'player' && c.brake > .1 ? 1 : 0, c.siren ? 1 : 0, c.hp <= 0 ? .8 : 0); }
    if (d < 150) { const wi = lv ? wheelsLo : wheelsHi, cap = lv ? 240 : 90; for (let k = 0; k < 4; k++) { if ((lv ? wl : wh) >= cap) break; const w = c.c.wheels[k]; wm.copy(c.m).multiply(ws.makeTranslation(w.x, w.y - (c.squat || 0) * (k < 2 ? -1 : 1) * .9 * 0, w.z)); if (k < 2) wm.multiply(ry.makeRotationY(-c.steer * .5)); wm.multiply(rot.makeRotationX(-c.spin)); wm.scale(P.set(c.c.tw, c.c.r, c.c.r)); const q = lv ? wl++ : wh++; wi.setMatrixAt(q, wm); } }
    if (d < 120 && !c.air && bn < 158) { M.copy(c.m); M.elements[13] += .035; M2.makeScale(c.c.hw * 2.5, 1, c.c.L * 1.12); blobs.setMatrixAt(bn++, M.multiply(M2)); if (night && L && c !== hidden && hn < 60) { M.copy(c.m).multiply(M2.makeTranslation(0, .05, -c.c.L / 2 - 6.5)).multiply(ws.makeScale(8, 1, 14)); beams.setMatrixAt(hn++, M); } } }
  for (const t in fleet) for (const [k, im] of [[0, fleet[t].hi], [1, fleet[t].lo]]) { im.count = cnt[t][k]; im.visible = im.count > 0; im.instanceMatrix.needsUpdate = im.iCol.needsUpdate = im.iSt.needsUpdate = true; }
  wheelsHi.count = wh; wheelsLo.count = wl; wheelsHi.instanceMatrix.needsUpdate = wheelsLo.instanceMatrix.needsUpdate = true; blobN = bn; blobs.count = bn; beams.count = hn; beams.instanceMatrix.needsUpdate = true;
}
let blobN = 0; export function blob(x, y, z, r) { if (blobN > 158) return; M.compose(P.set(x, y + .03, z), Q.identity(), V3(r * 2, 1, r * 2)); blobs.setMatrixAt(blobN++, M); blobs.count = blobN; } export const blobsDone = () => { blobs.instanceMatrix.needsUpdate = true; };
