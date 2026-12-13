import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import MagneticButton from './MagneticButton';
import { client } from '../sanityClient';

gsap.registerPlugin(ScrollTrigger);

// Nel's hero (~/dev/Nell/site/src/components/home/Viewfinder.tsx), built for Milan:
// DOM cards drive WebGL planes; drag, wheel, scroll and an idle step move the strip;
// velocity bends and RGB-splits the frames; the hero pins so scrolling slides the strip first.
// Milan's twist: his softboxes light it. Each LED flicker flashes the frames, the wipe floods them.

// ponytail: Milan's Studio order, every 3rd shot so one shoot can't fill the strip.
// A "featured" flag on galleryItem is the upgrade if he wants to hand-pick.
const QUERY = `*[_type == "galleryItem" && category in ["Photography", "Cinematography", "Videography"] && defined(coalesce(image, videoThumbnail))] | order(orderRank asc)[0...60] {
  _id, category, title,
  "src": coalesce(image.asset->url, videoThumbnail.asset->url),
  "file": coalesce(image.asset->originalFilename, videoThumbnail.asset->originalFilename),
  "dim": coalesce(image.asset->metadata.dimensions, videoThumbnail.asset->metadata.dimensions) { width, height }
}`;
// started at import so the frames are usually loaded before the lights flicker
const shots = client
  .fetch(QUERY)
  .then((d) => d
    .filter((x) => x.src && x.dim && x.dim.width / x.dim.height < 1.9) // cinemascope title cards crop badly to 3:4
    .filter((_, i) => i % 3 === 0)
    .slice(0, 16))
  .catch((e) => { console.error('Viewfinder:', e); return []; });

const thumb = (src) => `${src}?h=720&q=75&fit=max&auto=format&fm=jpg`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Nel's .5x / 1x / 2x, in a cinematographer's focal lengths: wide barrel, flat, tele pinch.
const LENSES = [
  { id: '24', label: '24mm', variant: 1 },
  { id: '50', label: '50mm', variant: 0 },
  { id: '85', label: '85mm', variant: -1 },
];

// Calibration knobs. CURVE: how much taller frames sit at the screen edge when the strip is still
// (0.16 = 16%; speed adds Nel's bend on top). DOF: side blur, as a mip bias at the edge (0 = all sharp).
const CURVE = 0.16;
const DOF = 2.5;

const vert = /* glsl */ `
uniform vec2 uScreen; uniform float uVelocity; uniform float uVariant; uniform float uPress; uniform float uCurve;
varying vec2 vUv; varying float vNx;
void main() {
  vUv = uv;
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  float nx = clamp(wp.x / (uScreen.x * 0.5), -1.4, 1.4);
  vNx = nx;
  // resting curve, like a wraparound screen, then Nel's bend on top with speed
  float k = uCurve + clamp(abs(uVelocity), 0.0, 70.0) / 70.0 * 0.6 + uPress * 0.22;
  float d = nx * nx;
  if (uVariant > 0.5) p.y *= 1.0 + k * d;               // 24mm: barrel
  else if (uVariant < -0.5) p.y *= 1.0 - k * d * 0.85;  // 85mm: pinch
  else p.y *= 1.0 - k * d * 0.2;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}`;

const frag = /* glsl */ `
uniform sampler2D uTex; uniform vec2 uSize; uniform vec2 uImg;
uniform float uVelocity; uniform float uHover; uniform float uLoaded;
uniform float uBeamL; uniform float uBeamR; uniform float uFlood; uniform float uDof;
varying vec2 vUv; varying float vNx;

// depth of field: read a blurrier mip, plus 4 diagonal taps so it stays soft instead of blocky
vec3 tap(vec2 uv, float b) {
  vec2 r = vec2(b * 0.006, b * 0.006 * uSize.x / uSize.y);
  return (texture2D(uTex, uv, b).rgb
    + texture2D(uTex, uv + vec2(r.x, r.y), b).rgb
    + texture2D(uTex, uv + vec2(-r.x, r.y), b).rgb
    + texture2D(uTex, uv + vec2(r.x, -r.y), b).rgb
    + texture2D(uTex, uv + vec2(-r.x, -r.y), b).rgb) * 0.2;
}

void main() {
  float a = uSize.x / uSize.y, ia = uImg.x / uImg.y;
  vec2 s = a < ia ? vec2(a / ia, 1.0) : vec2(1.0, ia / a);
  vec2 uv = (vUv - 0.5) * s + 0.5;
  float h = smoothstep(0.0, 1.0, uHover * 2.0 + vUv.y - 1.0 - vUv.x);
  float v = clamp(uVelocity, -70.0, 70.0);
  float dist = abs(vNx);
  vec2 off = vec2(dist * v * 0.0011 + h * 0.006, 0.0);
  // sharp in the focus brackets, softening toward the sides; hovering a side frame pulls it into focus
  float b = smoothstep(0.18, 0.95, dist) * uDof * (1.0 - uHover);
  vec3 c = vec3(tap(uv + off, b).r, tap(uv, b).g, tap(uv - off, b).b);
  c += abs(v) / 900.0;
  c = mix(c, c * 1.22, h * 0.7);

  // the studio: each softbox lights its own side through the centre, the wipe floods everything
  float L = uBeamL * smoothstep(0.75, -0.45, vNx);
  float R = uBeamR * smoothstep(-0.75, 0.45, vNx);
  float lit = clamp(max(uFlood, max(L, R)), 0.0, 1.0);
  c += (1.0 - uFlood) * lit * 0.15; // a flicker reads hotter than the steady light
  gl_FragColor = vec4(c, lit * uLoaded);
}`;

export default function Viewfinder({ onCreate }) {
  const root = useRef(null);
  const canvas = useRef(null);
  const list = useRef(null);
  const code = useRef(null);
  const focus = useRef(null);
  const kind = useRef(null);
  const lensRef = useRef({ variant: 1, kick: () => {} });
  const [lens, setLens] = useState(0);
  const [items, setItems] = useState([]);

  useEffect(() => {
    let live = true;
    shots.then((d) => live && setItems(d));
    return () => { live = false; };
  }, []);

  // ---- frame, pin, timecode, intro (no data needed) ----
  useEffect(() => {
    const el = root.current;
    const host = el.closest('.hero-section');
    const still = reduced();
    const start = performance.now();
    const tc = () => {
      const t = (performance.now() - start) / 1000;
      code.current.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}:${String(Math.floor((t % 1) * 30)).padStart(2, '0')}`;
    };
    gsap.ticker.add(tc);

    const ctx = gsap.context(() => {
      // scrolling first slides the strip, then releases the page. Created at mount, before the reel's
      // pin, and refreshed first, so everything below measures with the extra 70%.
      ScrollTrigger.create({ trigger: host, start: 'top top', end: '+=70%', pin: true, refreshPriority: 1 });
    }, el);

    const letters = el.querySelectorAll('[data-letter]');
    const intro = (instant) => ctx.add(() => {
      if (instant || still) { gsap.set([...letters, ...el.querySelectorAll('[data-chrome], [data-scope]')], { clearProps: 'opacity,transform' }); return; }
      const tl = gsap.timeline();
      // M and T land together as "MT" over the lit strip, then fly out to their corners
      const rs = [...letters].map((l) => l.getBoundingClientRect());
      const total = rs.reduce((w, r) => w + r.width * 0.9, 0);
      let x = innerWidth / 2 - total / 2;
      letters.forEach((l, i) => {
        const r = rs[i];
        const cx = x + r.width * 0.45;
        x += r.width * 0.9;
        tl.fromTo(l, { x: cx - (r.left + r.width / 2), y: innerHeight / 2 - (r.top + r.height / 2) }, { x: 0, y: 0, duration: 1.3, ease: 'power3.inOut' }, 0.55);
      });
      tl.fromTo(letters, { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, stagger: 0.08, duration: 0.6, ease: 'power3.out' }, 0);
      tl.fromTo('[data-scope]', { scale: 1.08, opacity: 0 }, { scale: 1, opacity: 1, duration: 1.1, ease: 'power3.out' }, 1.0);
      tl.fromTo('[data-chrome]', { opacity: 0, y: 10 }, { opacity: 1, y: 0, stagger: 0.06, duration: 0.6, ease: 'power3.out' }, 1.3);
    });
    const onLit = (e) => intro(e.detail?.instant);
    if (window.__mtHeroLit) intro(window.__mtHeroLit === 'instant');
    else {
      ctx.add(() => {
        gsap.set(letters, { opacity: 0 });
        gsap.set('[data-chrome], [data-scope]', { opacity: 0 });
      });
      addEventListener('mt:hero-lit', onLit, { once: true });
    }

    return () => {
      gsap.ticker.remove(tc);
      removeEventListener('mt:hero-lit', onLit);
      ctx.revert();
    };
  }, []);

  // ---- the strip ----
  useEffect(() => {
    if (!items.length) return;
    const el = root.current, ul = list.current, focusEl = focus.current, kindEl = kind.current;
    const host = el.closest('.hero-section');
    const lis = Array.from(ul.children);
    const still = reduced();
    const brackets = el.querySelector('[data-focus]');
    // light comes from the real fixtures: whatever Hero's intro does to them, the frames follow
    const beamL = host.querySelector('.studio-light.left .light-beam');
    const beamR = host.querySelector('.studio-light.right .light-beam');
    const studio = document.querySelector('.light-theme-bg');
    const s = { target: 0, pos: 0, vel: 0, drag: false, lastX: 0, half: 0, scroll: scrollY, visible: true, rolling: false, lastInput: 0, lastStep: 0, locked: '' };
    const measure = () => { s.half = ul.scrollWidth / 2; };
    measure();

    // three.js loads beside the intro instead of in the first bundle
    let dead = false, gl = null, noGL = false;
    const hovers = [];
    const resize = () => {
      measure();
      if (!gl) return;
      const { width, height } = host.getBoundingClientRect();
      gl.camera.aspect = width / height;
      gl.camera.fov = (2 * Math.atan(height / 2 / 800) * 180) / Math.PI;
      gl.camera.updateProjectionMatrix();
      gl.renderer.setSize(width, height, false);
      gl.meshes.forEach((m) => m.mat.uniforms.uScreen.value.set(width, height));
    };
    import('./viewfinderGL').then((THREE) => {
      if (dead) return;
      try {
        const renderer = new THREE.WebGLRenderer({ canvas: canvas.current, antialias: true, alpha: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, 1, 1, 3000);
        camera.position.z = 800;
        const geo = new THREE.PlaneGeometry(1, 1, 24, 24);
        const loader = new THREE.TextureLoader();
        // the loop repeats every card: load each photo once and share it across its copies
        const bySrc = new Map();
        let loaded = 0;
        const meshes = lis.map((li) => {
          const mat = new THREE.ShaderMaterial({
            vertexShader: vert, fragmentShader: frag, transparent: true,
            uniforms: {
              uTex: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uImg: { value: new THREE.Vector2(3, 4) },
              uScreen: { value: new THREE.Vector2(1, 1) }, uVelocity: { value: 0 }, uVariant: { value: 1 }, uPress: { value: 0 },
              uHover: { value: 0 }, uLoaded: { value: 0 }, uBeamL: { value: 0 }, uBeamR: { value: 0 }, uFlood: { value: 0 },
              uCurve: { value: CURVE }, uDof: { value: DOF },
            },
          });
          const src = li.dataset.src;
          if (bySrc.has(src)) bySrc.get(src).push(mat);
          else {
            bySrc.set(src, [mat]);
            loader.load(src, (t) => {
              if (dead) return;
              t.minFilter = THREE.LinearMipmapLinearFilter; // mips: the blur reads them, and downscaled frames stop shimmering
              bySrc.get(src).forEach((m) => {
                m.uniforms.uTex.value = t;
                m.uniforms.uImg.value.set(t.image.width, t.image.height);
                gsap.to(m.uniforms.uLoaded, { value: 1, duration: 0.4 });
              });
              // Hero holds the lights in the dark until this, so the flicker has frames to catch
              if (++loaded === bySrc.size) {
                window.__mtStripReady = true;
                dispatchEvent(new Event('mt:strip-ready'));
              }
            });
          }
          const mesh = new THREE.Mesh(geo, mat);
          scene.add(mesh);
          const on = () => gsap.to(mat.uniforms.uHover, { value: 1, duration: 0.7, ease: 'sine.out' });
          const off = () => gsap.to(mat.uniforms.uHover, { value: 0, duration: 0.7, ease: 'sine.out' });
          li.addEventListener('pointerenter', on);
          li.addEventListener('pointerleave', off);
          hovers.push([li, on, off]);
          return { li, mesh, mat };
        });
        gl = { renderer, scene, camera, geo, meshes };
        el.classList.add('gl-on');
        resize();
      } catch {
        noGL = true; // no WebGL (e.g. Chrome with graphics acceleration off): the CSS fallback in tick takes over
      }
    }).catch(() => { noGL = true; });
    addEventListener('resize', resize);

    // ---- input: drag, horizontal wheel, page scroll, idle step ----
    let downX = 0;
    const down = (e) => { s.drag = true; s.lastX = downX = e.clientX; s.lastInput = performance.now(); el.classList.add('is-grabbing'); };
    const move = (e) => { if (!s.drag) return; s.target -= (e.clientX - s.lastX) * 1.15; s.lastX = e.clientX; s.lastInput = performance.now(); };
    const up = () => { s.drag = false; el.classList.remove('is-grabbing'); };
    const wheel = (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { s.target += e.deltaX; s.lastInput = performance.now(); e.preventDefault(); } };
    const clk = (e) => { if (Math.abs(e.clientX - downX) > 6) e.preventDefault(); }; // no click after a drag
    const track = ul.parentElement;
    // keyboard: bring a focused card into the brackets instead of letting the browser scroll the strip
    const focusIn = (e) => {
      const r = e.target.closest('li')?.getBoundingClientRect();
      if (r) { s.target += r.left + r.width / 2 - innerWidth / 2; s.lastInput = performance.now(); }
      track.scrollLeft = 0;
      host.scrollLeft = 0;
    };
    track.addEventListener('pointerdown', down);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    track.addEventListener('wheel', wheel, { passive: false });
    track.addEventListener('click', clk, true);
    track.addEventListener('focusin', focusIn);

    const io = new IntersectionObserver(([e]) => { s.visible = e.isIntersecting; });
    io.observe(host);

    lensRef.current.kick = () => {
      if (still || !gl) return;
      s.target += s.half * 0.18;
      gl.meshes.forEach(({ mat }) => gsap.fromTo(mat.uniforms.uPress, { value: 1 }, { value: 0, duration: 1.4, ease: 'power3.out' }));
    };

    // the film starts rolling when the studio floods
    const roll = () => {
      if (s.rolling) return;
      s.rolling = true;
      el.classList.add('is-lit');
      if (!still) s.target += s.half * 0.5;
      s.lastStep = performance.now() + 1200;
    };
    if (window.__mtHeroLit) roll();
    else addEventListener('mt:hero-lit', roll, { once: true });

    // Without WebGL the <img>s show, so give them the same lens per card: CSS scaleY for the curve and a
    // blur filter for the focus falloff. ponytail: blur is stepped so it only repaints when a card changes step.
    const bend = () => { const v = lensRef.current.variant; return v > 0.5 ? 1 : v < -0.5 ? -0.85 : -0.2; };
    const cssLens = (cx) => {
      const k = CURVE + (Math.min(Math.abs(s.vel), 70) / 70) * 0.6;
      for (const li of lis) {
        const r = li.getBoundingClientRect();
        if (r.right < -200 || r.left > innerWidth + 200) continue;
        const nx = Math.max(-1.4, Math.min(1.4, (r.left + r.width / 2 - cx) / cx));
        li.style.transform = `scaleY(${1 + k * nx * nx * bend()})`;
        const t = Math.min(Math.max((Math.abs(nx) - 0.18) / 0.77, 0), 1);
        const blur = li.matches(':hover') ? 0 : Math.round(t * t * (3 - 2 * t) * 4) * DOF * 0.5;
        if (li.dataset.blur !== String(blur)) { li.style.filter = blur ? `blur(${blur}px)` : ''; li.dataset.blur = blur; }
      }
    };

    let lastLabel = '';
    const tick = () => {
      const dy = scrollY - s.scroll;
      s.scroll = scrollY;
      if (!s.visible) return;
      const now = performance.now();
      if (!still) {
        if (dy) { s.target += dy * 1.3; s.lastInput = now; }
        // idle: step to the next shot, like the camera finding focus
        if (s.rolling && !s.drag && now - s.lastInput > 2600 && now - s.lastStep > 2600) {
          s.target += lis[1].offsetLeft - lis[0].offsetLeft;
          s.lastStep = now;
        }
      }
      s.pos += (s.target - s.pos) * 0.075;
      s.vel = s.target - s.pos;
      if (s.half > 0) {
        if (s.pos >= s.half) { s.pos -= s.half; s.target -= s.half; }
        if (s.pos < 0) { s.pos += s.half; s.target += s.half; }
      }
      ul.style.transform = `translate3d(${-s.pos}px,0,0)`;

      // nearest card to centre: magnetic pull when idle + focus label
      const cx = innerWidth / 2;
      let best = null, bestOff = Infinity;
      for (const li of lis) {
        const r = li.getBoundingClientRect();
        const off = r.left + r.width / 2 - cx;
        if (Math.abs(off) < Math.abs(bestOff)) { bestOff = off; best = li; }
      }
      if (!s.drag && Math.abs(s.vel) < 3 && Math.abs(bestOff) > 1) s.target += bestOff * 0.05;
      const label = best?.dataset.label ?? '';
      if (label !== lastLabel) { focusEl.textContent = label; kindEl.textContent = best.dataset.kind; lastLabel = label; }
      // focus confirm: brackets pulse once when a shot settles in the centre
      const key = best?.dataset.key ?? '';
      if (Math.abs(s.vel) < 0.4 && Math.abs(bestOff) < 2 && key !== s.locked) {
        s.locked = key;
        if (brackets && s.rolling) gsap.fromTo(brackets, { scale: 1.07 }, { scale: 1, duration: 0.6, ease: 'back.out(3)' });
      }
      if (Math.abs(s.vel) > 6) s.locked = '';

      if (!gl) {
        if (noGL) cssLens(cx);
        return;
      }
      const bl = +beamL?.style.opacity || 0, br = +beamR?.style.opacity || 0, fl = +studio?.style.opacity || 0;
      const h = host.getBoundingClientRect();
      for (const { li, mesh, mat } of gl.meshes) {
        const r = li.getBoundingClientRect();
        const on = r.right > -200 && r.left < innerWidth + 200;
        mesh.visible = on;
        if (!on) continue;
        mesh.position.set(r.left - h.left - h.width / 2 + r.width / 2, h.height / 2 - (r.top - h.top) - r.height / 2, 0);
        mesh.scale.set(r.width, r.height, 1);
        const u = mat.uniforms;
        u.uSize.value.set(r.width, r.height);
        u.uVelocity.value += (s.vel - u.uVelocity.value) * 0.2;
        u.uVariant.value = lensRef.current.variant;
        u.uBeamL.value = bl;
        u.uBeamR.value = br;
        u.uFlood.value = fl;
      }
      gl.renderer.render(gl.scene, gl.camera);
    };
    gsap.ticker.add(tick);

    return () => {
      dead = true;
      window.__mtStripReady = false;
      gsap.ticker.remove(tick);
      io.disconnect();
      removeEventListener('resize', resize);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      removeEventListener('mt:hero-lit', roll);
      track.removeEventListener('pointerdown', down);
      track.removeEventListener('wheel', wheel);
      track.removeEventListener('click', clk, true);
      track.removeEventListener('focusin', focusIn);
      el.classList.remove('gl-on', 'is-lit', 'is-grabbing');
      lis.forEach((li) => { li.style.transform = ''; li.style.filter = ''; delete li.dataset.blur; });
      hovers.forEach(([li, on, off]) => { li.removeEventListener('pointerenter', on); li.removeEventListener('pointerleave', off); });
      if (gl) {
        gl.meshes.forEach(({ mat }) => { gsap.killTweensOf(mat.uniforms); mat.uniforms.uTex.value?.dispose(); mat.dispose(); });
        gl.geo.dispose();
        gl.renderer.dispose();
      }
    };
  }, [items]);

  const pickLens = (i) => {
    setLens(i);
    lensRef.current.variant = LENSES[i].variant;
    lensRef.current.kick();
  };

  const doubled = [...items, ...items];

  return (
    <div ref={root} className="vf">
      <canvas ref={canvas} className="vf-gl" aria-hidden="true" />

      {/* outer crop frame: softboxes hold the top corners, M and T the bottom */}
      <div className="vf-frame" aria-hidden="true">
        <div data-scope className="scope"><i /><i /><i /><i /></div>
        <span data-letter className="vf-letter vf-letter--l">M</span>
        <span data-letter className="vf-letter vf-letter--r">T</span>
      </div>

      <div className="vf-chip-row">
        <div data-chrome className="vf-chip"><span className="rec-dot" /> <span ref={code}>00:00:00</span></div>
      </div>

      <div className="vf-strip" role="region" aria-roledescription="carousel" aria-label="Recent work">
        <ul ref={list} className="vf-track">
          {doubled.map((it, i) => {
            const copy = i >= items.length;
            // films have titles; stills have none, so show the camera's own frame name (DSC07191)
            const label = it.title?.trim() || it.file?.replace(/\.[^.]+$/, '') || it.category;
            return (
              <li key={`${it._id}-${i}`} data-src={thumb(it.src)} data-label={label} data-kind={it.category} data-key={it._id} aria-hidden={copy || undefined}>
                <Link to={`/works/${it.category.toLowerCase()}`} draggable={false} tabIndex={copy ? -1 : 0} aria-label={`${it.category}: ${label}`}>
                  <img src={thumb(it.src)} alt="" crossOrigin="anonymous" draggable={false} loading={i < 10 ? 'eager' : 'lazy'} />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {/* centre focus brackets + crosshair */}
      <div className="vf-focus" aria-hidden="true">
        <div data-scope className="vf-focus-in">
          <div data-focus className="scope"><i /><i /><i /><i /></div>
          <span className="vf-cross vf-cross--v" />
          <span className="vf-cross vf-cross--h" />
        </div>
      </div>
      <p data-chrome className="vf-caption">
        <span ref={kind} className="vf-caption-k" /> <span ref={focus} className="vf-caption-v" aria-live="off" />
      </p>

      {/* bottom row: what Milan does, lenses, the way in */}
      <div className="vf-bottom">
        <p data-chrome className="vf-promise">Cinematography, photography and event films, shot across Melbourne.</p>
        <div data-chrome className="vf-actions">
          <div className="vf-lens" role="radiogroup" aria-label="Lens">
            {LENSES.map((l, i) => (
              <button key={l.id} type="button" role="radio" aria-checked={lens === i} aria-label={l.label} onClick={() => pickLens(i)}>
                {l.id}<span className="vf-mm">mm</span>
              </button>
            ))}
          </div>
          <MagneticButton className="cta-secondary vf-cta" onClick={onCreate}>
            <span className="btn-text">Let's create</span>
          </MagneticButton>
        </div>
      </div>
    </div>
  );
}
