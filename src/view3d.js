import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { meshOf } from './geometry.js';
import { keyPixels } from './legend.js';
/** three.js 预览: 爆炸、按下、剖切 */
export function createView(el) {
  const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(Math.min(2, devicePixelRatio)); r.localClippingEnabled = true; el.append(r.domElement);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(28, 1, 1, 5000), ctl = new OrbitControls(cam, r.domElement), g = new T.Group(); scene.add(g);
  g.rotation.x = -Math.PI / 2;
  scene.add(new T.HemisphereLight(0xffffff, 0x9aa5a1, 1.35)); const sun = new T.DirectionalLight(0xffffff, 1.5); sun.position.set(-200, 400, 160); scene.add(sun);
  const clip = new T.Plane(new T.Vector3(0, 0, -1), 0), st = { explode: 0, press: 0, cut: false, cutY: 0 }; let items = [], Z = null, dirty = true;
  const paint = () => { dirty = true; };
  ctl.addEventListener('change', paint); ctl.maxPolarAngle = Math.PI;
  const lift = { lid: -1, plate: 0, spring: 0.35, nano: 1.0, cap: 1.5, shell: 2.4 };
  function apply() {
    for (const it of items) { it.m.position.z = st.explode * 45 * (lift[it.kind] ?? 0) - (it.kind === 'cap' ? st.press * (Z?.t ?? 0) : 0); it.m.material.clippingPlanes = st.cut ? [clip] : []; }
    clip.constant = st.cutY; paint();
  }
  function add(kind, geo, color, o = {}) { const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, side: T.DoubleSide, ...o })); g.add(m); items.push({ kind, m }); }
  function load(built, project) {
    items.forEach(i => { i.m.geometry.dispose(); i.m.material.dispose(); g.remove(i.m); }); items = []; Z = built.stack;
    for (const p of built.parts) if (p.kind !== 'test') { const { pos, tri } = meshOf(p.solid), geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos.slice(), 3)); geo.setIndex(new T.BufferAttribute(tri.slice(), 1)); add(p.kind, geo, p.color); }
    for (const k of project.keys) {       // 刻痕底部着色，便于预览图案
      const v = []; for (const [x, y] of keyPixels(k)) v.push(x, -y - 1, 0, x + 1, -y - 1, 0, x + 1, -y, 0, x, -y - 1, 0, x + 1, -y, 0, x, -y, 0);
      if (!v.length) continue; const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(v, 3)); q.translate(0, 0, Z.capTop + k.lift - 0.56); add('cap', q, k.ink);
    }
    const L = built.layout, B = L.bay, len = B.dir === 'back' ? [18, 43.3] : [43.3, 18];
    const px = B.dir === 'left' ? B.x0 + 22 : B.dir === 'right' ? B.x1 - 22 : (B.x0 + B.x1) / 2, py = B.dir === 'back' ? B.y0 + 22 : (B.y0 + B.y1) / 2;
    const pcb = new T.BoxGeometry(len[0], len[1], 1.6); pcb.translate(px, -py, Z.ledge + 0.8); add('nano', pcb, '#1f5f8b');
    const o = 18.5, usb = new T.BoxGeometry(B.dir === 'back' ? 8.9 : 9, B.dir === 'back' ? 9 : 8.9, 3.2); usb.translate(px + (B.dir === 'left' ? -o : B.dir === 'right' ? o : 0), -(py - (B.dir === 'back' ? o : 0)), Z.ledge - 1.6); add('nano', usb, '#c8ccd0', { metalness: 0.5 });
    class Helix extends T.Curve { constructor(r, h, n) { super(); Object.assign(this, { r, h, n }); } getPoint(t) { const a = t * this.n * Math.PI * 2; return new T.Vector3(Math.cos(a) * this.r, Math.sin(a) * this.r, t * this.h); } }
    const coil = (s, h) => new T.TubeGeometry(new Helix((s.od - s.wire) / 2, h, 12), 150, s.wire / 2, 5);
    const a = coil(Z.feel.R, Z.zH - Z.seatR), b = coil(Z.feel.C, Z.feel.C.len);
    for (const m of L.mechs) { add('spring', a.clone().translate(m.x - Z.R.x, -m.y, Z.seatR), '#2f5dff'); add('spring', b.clone().translate(m.x + Z.C.x, -m.y, Z.seatC), '#d4481f'); }
    const O = L.outer, W = O.x1 - O.x0, D = O.y1 - O.y0; g.position.set(-(O.x0 + O.x1) / 2, 0, -(O.y0 + O.y1) / 2);
    st.cutY = L.mechs[0].y - (O.y0 + O.y1) / 2; const dist = Math.max(W, D * 1.6, 90) * 2.1; cam.position.set(-dist * 0.28, dist * 0.72, dist * 0.68); ctl.target.set(0, 12, 0); ctl.update(); apply();
  }
  const size = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); paint(); };
  new ResizeObserver(size).observe(el);
  (function loop() { requestAnimationFrame(loop); ctl.update(); if (dirty && el.clientWidth) { dirty = false; r.render(scene, cam); } })();
  return { load, set(o) { Object.assign(st, o); apply(); }, st };
}
