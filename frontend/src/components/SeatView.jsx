import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const ROWS = 12;
const PER_ROW = 48;
const TOTAL = ROWS * PER_ROW;
const HOME = new THREE.Vector3(0, 24, 32);
const STAGE = new THREE.Vector3(0, 3, -6);

const seatInfo = (id) => {
  const row = Math.floor(id / PER_ROW);
  return { row: row + 1, num: (id % PER_ROW) + 1, tier: row < 4 ? 'Gold' : row < 8 ? 'Silver' : 'General' };
};
const angleOf = (id) => -2.1 + (4.2 * (id % PER_ROW)) / (PER_ROW - 1);
const part = (w, h, d, x, y, z, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z);

export default function SeatView({ tour = false }) {
  const mount = useRef(null);
  const goal = useRef(HOME.clone());
  const [seat, setSeat] = useState(null);
  const [tip, setTip] = useState(null);

  useEffect(() => {
    const el = mount.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      el.textContent = '3D preview is not supported on this device.';
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05030f');
    scene.fog = new THREE.Fog('#05030f', 40, 90);
    const camera = new THREE.PerspectiveCamera(55, el.clientWidth / el.clientHeight, 0.1, 200);
    camera.position.copy(HOME);
    scene.add(new THREE.HemisphereLight('#c7d2fe', '#1e1020', 1.6));
    const key = new THREE.DirectionalLight('#ffe4d6', 1.4);
    key.position.set(5, 20, 10);
    scene.add(key);

    const add = (geometry, material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    };
    const solid = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({
      color, opacity, transparent: opacity < 1, depthWrite: opacity === 1,
      blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide,
    });

    // Floor, stage, lighting truss and speaker stacks
    add(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), solid('#0f0a1f'), 0, -0.1, -6);
    add(new THREE.BoxGeometry(14, 1.2, 6), solid('#1f1b2e'), 0, 0.6, -7);
    add(new THREE.BoxGeometry(14, 0.12, 0.12), glow('#fb923c'), 0, 1.2, -4);
    add(new THREE.BoxGeometry(14, 0.3, 0.3), solid('#64748b'), 0, 8, -8);
    [-7, 7].forEach((x) => {
      add(new THREE.BoxGeometry(0.3, 8, 0.3), solid('#64748b'), x, 4, -8);
      add(new THREE.BoxGeometry(1.4, 3.6, 1.2), solid('#111018'), x * 0.85, 3, -6);
    });

    // LED screen with a moving equaliser
    const board = document.createElement('canvas');
    board.width = 512;
    board.height = 224;
    const pen = board.getContext('2d');
    const screen = new THREE.CanvasTexture(board);
    screen.colorSpace = THREE.SRGBColorSpace;
    add(new THREE.PlaneGeometry(11, 4.8), new THREE.MeshBasicMaterial({ map: screen }), 0, 4.4, -9.4);
    const paint = (t) => {
      pen.fillStyle = '#2a0718';
      pen.fillRect(0, 0, 512, 224);
      for (let i = 0; i < 32; i += 1) {
        const h = 20 + 90 * Math.abs(Math.sin(t * 2.3 + i * 0.6) * Math.sin(t + i * 0.21));
        pen.fillStyle = `hsl(${(i * 2 + 340) % 360} 90% 58%)`;
        pen.fillRect(i * 16 + 2, 224 - h, 11, h);
      }
      pen.fillStyle = '#fff';
      pen.font = 'bold 56px sans-serif';
      pen.textAlign = 'center';
      pen.fillText('EVENTIC LIVE', 256, 80);
      screen.needsUpdate = true;
    };

    // Sweeping spotlight beams (apex at the truss)
    const beamShape = new THREE.ConeGeometry(2.4, 14, 24, 1, true).translate(0, -7, 0);
    const beams = ['#f43f5e', '#fb923c', '#a855f7', '#38bdf8', '#f43f5e'].map(
      (color, i) => add(beamShape, glow(color, 0.11), -6 + i * 3, 8, -8));

    // Standing crowd with phone lights
    const PEOPLE = 280;
    const people = new THREE.InstancedMesh(
      mergeGeometries([new THREE.CylinderGeometry(0.16, 0.22, 0.7, 6), new THREE.SphereGeometry(0.17, 8, 6).translate(0, 0.52, 0)]),
      solid('#3b2f55'), PEOPLE);
    const crowd = Array.from({ length: PEOPLE }, () => {
      const r = 2 + Math.sqrt(Math.random()) * 7.5;
      const a = (Math.random() - 0.5) * 2.4;
      return [Math.sin(a) * r, Math.max(-3, Math.cos(a) * r - 6), Math.random() * 6];
    });
    scene.add(people);
    const phones = new THREE.BufferGeometry();
    phones.setAttribute('position', new THREE.Float32BufferAttribute(
      crowd.slice(0, 90).flatMap(([x, z]) => [x, 1.2, z]), 3));
    scene.add(new THREE.Points(phones, new THREE.PointsMaterial({ color: '#fef9c3', size: 0.14 })));

    // Chairs: cushion, backrest, armrests and leg, on a stepped tier
    const chair = mergeGeometries([
      part(0.5, 0.1, 0.46, 0, 0, 0), part(0.5, 0.56, 0.09, 0, 0.3, 0.27, 0.15),
      part(0.06, 0.06, 0.42, -0.28, 0.18, 0.03), part(0.06, 0.06, 0.42, 0.28, 0.18, 0.03),
      part(0.09, 0.32, 0.09, 0, -0.2, 0.05),
    ]);
    const seats = new THREE.InstancedMesh(chair, solid('#ffffff'), TOTAL);
    const steps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), solid('#1a1528'), TOTAL);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const spots = [];
    const tint = (id) => (id < PER_ROW * 4 ? '#fb923c' : id < PER_ROW * 8 ? '#f43f5e' : '#94a3b8');
    for (let i = 0; i < TOTAL; i += 1) {
      const row = Math.floor(i / PER_ROW);
      const a = angleOf(i);
      const r = 11 + row;
      const p = new THREE.Vector3(Math.sin(a) * r, 0.6 + row * 0.55, Math.cos(a) * r - 6);
      spots.push(p);
      dummy.position.copy(p);
      dummy.rotation.set(0, a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seats.setMatrixAt(i, dummy.matrix);
      seats.setColorAt(i, color.set(tint(i)));
      dummy.position.y = (p.y - 0.36) / 2;
      dummy.scale.set((r * 4.2) / (PER_ROW - 1), p.y - 0.36, 1);
      dummy.updateMatrix();
      steps.setMatrixAt(i, dummy.matrix);
    }
    scene.add(seats, steps);

    let chosen = null;
    let hovered = null;
    const recolor = (id) => {
      if (id === null) return;
      seats.setColorAt(id, color.set(id === chosen ? '#fde047' : id === hovered ? '#ffffff' : tint(id)));
      seats.instanceColor.needsUpdate = true;
    };
    const select = (id) => {
      const old = chosen;
      chosen = id;
      recolor(old);
      recolor(id);
      setSeat(id === null ? null : seatInfo(id));
    };
    const eye = (id) => spots[id].clone().add(new THREE.Vector3(0, 1, 0));

    // Automated tour: whole arena, stand, chosen seat, view from that seat
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let touched = -1e9;
    let step = -1;
    let picked = 200;
    const direct = (now) => {
      if (!tour || still || now - touched < 6000) return;
      const next = Math.floor(now / 3500) % 4;
      if (next === step) return;
      step = next;
      const a = angleOf(picked);
      if (step === 0) { goal.current = HOME.clone(); select(null); picked = Math.floor(Math.random() * TOTAL); }
      else if (step === 1) goal.current = new THREE.Vector3(Math.sin(a) * 27, 13, Math.cos(a) * 27 - 6);
      else if (step === 2) { select(picked); goal.current = spots[picked].clone().add(new THREE.Vector3(Math.sin(a) * 3, 3, Math.cos(a) * 3)); }
      else goal.current = eye(picked);
    };
    const interrupt = () => { touched = performance.now(); step = -1; };

    // Hover card, click to sit, middle/touch drag to orbit, wheel to zoom
    const ray = new THREE.Raycaster();
    const canvas = renderer.domElement;
    const hit = (e) => {
      const b = canvas.getBoundingClientRect();
      const x = e.clientX - b.left;
      const y = e.clientY - b.top;
      ray.setFromCamera(new THREE.Vector2((x / b.width) * 2 - 1, 1 - (y / b.height) * 2), camera);
      return { id: ray.intersectObject(seats)[0]?.instanceId ?? null, x, y, width: b.width };
    };
    const hover = (h) => {
      const old = hovered;
      hovered = h.id;
      recolor(old);
      recolor(h.id);
      canvas.style.cursor = h.id === null ? 'default' : 'pointer';
      setTip(h.id === null ? null : {
        ...seatInfo(h.id), left: Math.min(h.x + 14, h.width - 150), top: Math.max(h.y - 70, 8),
      });
    };
    const orbit = (dx, dy, zoom) => {
      interrupt();
      const s = new THREE.Spherical().setFromVector3(goal.current.clone().sub(STAGE));
      s.theta -= dx * 0.008;
      s.phi = THREE.MathUtils.clamp(s.phi - dy * 0.008, 0.2, 1.5);
      s.radius = THREE.MathUtils.clamp(s.radius * zoom, 8, 55);
      goal.current = new THREE.Vector3().setFromSpherical(s).add(STAGE);
    };
    let drag = null;
    canvas.style.touchAction = 'none';
    canvas.onpointerdown = (e) => {
      if (e.button !== 1 && e.pointerType !== 'touch') return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drag = [e.clientX, e.clientY];
    };
    canvas.onpointermove = (e) => {
      if (!drag) { hover(hit(e)); return; }
      orbit(e.clientX - drag[0], e.clientY - drag[1], 1);
      drag = [e.clientX, e.clientY];
    };
    canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
    canvas.onpointerleave = () => hover({ id: null });
    canvas.onclick = (e) => {
      const { id } = hit(e);
      if (id === null) return;
      interrupt();
      select(id);
      goal.current = eye(id);
    };
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); orbit(0, 0, e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
    const resize = () => {
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener('resize', resize);

    let frame;
    const loop = (now = 0) => {
      const t = still ? 0 : now / 1000;
      direct(now);
      paint(t);
      beams.forEach((b, i) => b.rotation.set(-0.7 + Math.sin(t * 0.7 + i) * 0.25, 0, Math.sin(t * 0.9 + i * 1.7) * 0.6));
      crowd.forEach(([x, z, phase], i) => {
        dummy.position.set(x, 0.3 + Math.abs(Math.sin(t * 3 + phase)) * 0.18, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        people.setMatrixAt(i, dummy.matrix);
      });
      people.instanceMatrix.needsUpdate = true;
      camera.position.lerp(goal.current, still ? 1 : 0.06);
      camera.lookAt(STAGE);
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      screen.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [tour]);

  return (
    <div>
      <div className="relative">
        <div ref={mount} className={`${tour ? 'h-80 lg:h-[30rem]' : 'h-64'} w-full rounded-xl overflow-hidden text-xs text-slate-400`} />
        {tip && (
          <div role="tooltip" style={{ left: tip.left, top: tip.top }}
            className="pointer-events-none absolute w-36 rounded-lg border border-orange-400/50 bg-slate-900/95 p-2 text-xs text-slate-300 shadow-xl">
            <p className="font-bold text-orange-300">{tip.tier} stand</p>
            <p>Row {tip.row}, seat {tip.num}</p>
            <p className="text-slate-500">Click to see the view</p>
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between gap-2 text-xs text-slate-400">
        <span>{seat ? `${seat.tier} stand, row ${seat.row}, seat ${seat.num}` : 'Hover a seat for details'}. Middle-drag to rotate, scroll to zoom. Sample layout.</span>
        {seat && (
          <button type="button" className="text-orange-300" onClick={() => { goal.current = HOME.clone(); setSeat(null); }}>
            Whole arena
          </button>
        )}
      </div>
    </div>
  );
}