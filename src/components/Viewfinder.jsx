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

// Milan picks the strip in Studio: "Show in homepage hero" on a gallery item, in his gallery order.
// Nothing ticked yet: every 3rd shot of his gallery order, so one shoot can't fill the strip.
const SHOT = `{
  _id, category, title,
  "src": coalesce(image.asset->url, videoThumbnail.asset->url),
  "dim": coalesce(image.asset->metadata.dimensions, videoThumbnail.asset->metadata.dimensions) { width, height }
}`;
const BASE = `_type == "galleryItem" && category in ["Photography", "Cinematography", "Videography"] && defined(coalesce(image, videoThumbnail))`;
const QUERY = `{
  "picked": *[${BASE} && showInHero == true] | order(orderRank asc)[0...16] ${SHOT},
  "auto": *[${BASE}] | order(orderRank asc)[0...60] ${SHOT}
}`;
// started at import so the frames are usually loaded before the lights flicker
const shots = client
  .fetch(QUERY)
  .then(({ picked, auto }) => (picked.length
    ? picked.filter((x) => x.src)
    : auto
      .filter((x) => x.src && x.dim && x.dim.width / x.dim.height < 1.9) // cinemascope title cards crop badly to 3:4
      .filter((_, i) => i % 3 === 0)
      .slice(0, 16)))
  .catch((e) => { console.error('Viewfinder:', e); return []; });

const thumb = (src) => `${src}?h=720&q=75&fit=max&auto=format&fm=jpg`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// which intro plays: ?intro=lights|flight picks one for the rest of the visit (default lights)
const introStyle = () => {
  const q = new URLSearchParams(location.search).get('intro');
  if (q === 'lights' || q === 'flight') sessionStorage.setItem('mt_intro_style', q);
  return sessionStorage.getItem('mt_intro_style') === 'flight' ? 'flight' : 'lights';
};
const canHover = () => matchMedia('(hover: hover)').matches; // touch screens: no sticky hover focus
// Touch screens scroll the page normally: no pin, and a vertical swipe never moves the strip. Only a
// sideways swipe or the idle glide does. Mouse and trackpad keep the scroll-driven strip.
const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

// Calibration knobs. CURVE: how much taller frames sit at the screen edge when the strip is still
// (0.16 = 16%). DOF: side blur, as a mip bias at the edge (0 = all sharp). FULL: the lag (px) at which
// speed reaches its strongest bend and colour split; a scroll flick gets about half, an idle glide a quarter.
const CURVE = 0.16;
const DOF = 1.2;
const FULL = 250;

const vert = /* glsl */ `
uniform vec2 uScreen; uniform float uVelocity; uniform float uCurve;
varying vec2 vUv; varying float vNx;
void main() {
  vUv = uv;
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  float nx = clamp(wp.x / (uScreen.x * 0.5), -1.4, 1.4);
  vNx = nx;
  // resting curve, like a wraparound screen (a 24mm barrel), bending a little more with speed
  float k = uCurve + clamp(abs(uVelocity) / ${FULL}.0, 0.0, 1.0) * 0.4;
  p.y *= 1.0 + k * nx * nx;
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
  float e = clamp(uVelocity / ${FULL}.0, -1.0, 1.0);
  float dist = abs(vNx);
  vec2 off = vec2(dist * e * 0.01, 0.0); // colour split: a hint at the edges, only while moving
  // sharp in the focus brackets, softening toward the sides; hovering a side frame pulls it into focus
  float b = smoothstep(0.18, 0.95, dist) * uDof * (1.0 - uHover);
  vec3 c = vec3(tap(uv + off, b).r, tap(uv, b).g, tap(uv - off, b).b);
  c += abs(e) * 0.03;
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
  const [items, setItems] = useState([]);

  useEffect(() => {
    let live = true;
    shots.then((d) => live && setItems(d));
    return () => { live = false; };
  }, []);

  // ---- frame, pin, intro (no data needed) ----
  useEffect(() => {
    const el = root.current;
    const host = el.closest('.hero-section');
    const still = reduced();

    const ctx = gsap.context(() => {
      // scrolling first slides the strip, then releases the page. Created at mount, before the reel's
      // pin, and refreshed first, so everything below measures with the extra 70%.
      if (!touchOnly()) ScrollTrigger.create({ trigger: host, start: 'top top', end: '+=70%', pin: true, anticipatePin: 1, refreshPriority: 1 });
    }, el);

    // Two intros to compare (/intro?intro=lights or /intro?intro=flight; lights is the default):
    //  lights: M and T wait in their corners in the dark, and each softbox catches its own letter as it
    //          flickers. The flood then lands everything in one move.
    //  flight: "MT" glows in the middle while the lights flicker, and splits to the corners on the flood.
    const style = introStyle();
    const letters = [...el.querySelectorAll('[data-letter]')];
    const beams = ['left', 'right'].map((side) => host.querySelector(`.studio-light.${side} .light-beam`));
    let catching = null, home = null;
    const stopCatching = () => { if (catching) gsap.ticker.remove(catching); catching = null; };

    // the softboxes have started flickering: the letters show only where their light falls
    const onDark = () => {
      if (still || catching || window.__mtHeroLit) return;
      ctx.add(() => {
        if (style === 'flight') {
          // side by side as "MT" in the middle of the screen
          const rs = letters.map((l) => l.getBoundingClientRect());
          const total = rs.reduce((w, r) => w + r.width * 0.9, 0);
          let x = innerWidth / 2 - total / 2;
          home = rs.map((r) => {
            const cx = x + r.width * 0.45;
            x += r.width * 0.9;
            return { x: cx - (r.left + r.width / 2), y: innerHeight / 2 - (r.top + r.height / 2) };
          });
          letters.forEach((l, i) => gsap.set(l, home[i]));
        }
        gsap.set(letters, { color: '#ffffff', opacity: 0 });
      });
      catching = () => {
        const L = +beams[0]?.style.opacity || 0, R = +beams[1]?.style.opacity || 0;
        letters.forEach((l, i) => {
          const b = style === 'flight' ? Math.max(L, R) : (i ? R : L);
          l.style.opacity = Math.min(1, b * 1.15);
          l.style.textShadow = `0 0 ${16 + b * 28}px rgba(255,255,255,${(b * 0.45).toFixed(3)})`;
        });
      };
      gsap.ticker.add(catching);
    };

    const intro = (instant) => {
      const caught = !!catching;
      stopCatching();
      ctx.add(() => {
        if (instant || still) {
          gsap.set([...letters, ...el.querySelectorAll('[data-chrome], [data-scope]')], { clearProps: 'opacity,transform,color,textShadow' });
          return;
        }
        // one move as the studio floods: letters take the room's ink, brackets settle, the text rises
        const tl = gsap.timeline({ onComplete: () => gsap.set(letters, { clearProps: 'color,textShadow' }) });
        if (caught) {
          tl.to(letters, { color: '#121212', opacity: 1, textShadow: '0 0 0px rgba(255,255,255,0)', duration: 0.5, ease: 'power2.out' }, 0);
        } else {
          tl.fromTo(letters, { opacity: 0, yPercent: 40 }, { opacity: 1, yPercent: 0, stagger: 0.06, duration: 0.6, ease: 'power3.out' }, 0);
        }
        if (style === 'flight') {
          if (!home) { // missed the dark (e.g. the flicker ran before mount): start from the middle anyway
            const rs = letters.map((l) => l.getBoundingClientRect());
            const total = rs.reduce((w, r) => w + r.width * 0.9, 0);
            let x = innerWidth / 2 - total / 2;
            home = rs.map((r) => { const cx = x + r.width * 0.45; x += r.width * 0.9; return { x: cx - (r.left + r.width / 2), y: innerHeight / 2 - (r.top + r.height / 2) }; });
          }
          letters.forEach((l, i) => tl.fromTo(l, home[i], { x: 0, y: 0, duration: 0.7, ease: 'power3.inOut' }, 0));
        }
        tl.fromTo('[data-scope]', { scale: 1.08, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.7, ease: 'power3.out' }, 0.1);
        tl.fromTo('[data-chrome]', { opacity: 0, y: 10 }, { opacity: 1, y: 0, stagger: 0.05, duration: 0.5, ease: 'power3.out' }, style === 'flight' ? 0.25 : 0.15);
      });
    };
    const onLit = (e) => intro(e.detail?.instant);
    if (window.__mtHeroLit) intro(window.__mtHeroLit === 'instant');
    else {
      ctx.add(() => {
        gsap.set(letters, { opacity: 0 });
        gsap.set('[data-chrome], [data-scope]', { opacity: 0 });
      });
      addEventListener('mt:hero-dark', onDark, { once: true });
      addEventListener('mt:hero-lit', onLit, { once: true });
    }

    return () => {
      removeEventListener('mt:hero-dark', onDark);
      removeEventListener('mt:hero-lit', onLit);
      stopCatching();
      ctx.revert();
    };
  }, []);

  // ---- the strip ----
  useEffect(() => {
    if (!items.length) return;
    const el = root.current, ul = list.current;
    const host = el.closest('.hero-section');
    const lis = Array.from(ul.children);
    const still = reduced();
    const scrollDrives = !touchOnly();
    const brackets = el.querySelector('[data-focus]');
    // light comes from the real fixtures: whatever Hero's intro does to them, the frames follow
    const beamL = host.querySelector('.studio-light.left .light-beam');
    const beamR = host.querySelector('.studio-light.right .light-beam');
    const studio = document.querySelector('.light-theme-bg');
    const s = { target: 0, pos: 0, vel: 0, drag: false, lastX: 0, half: 0, scroll: scrollY, visible: true, rolling: false, lastInput: 0, lastStep: 0, locked: '', glide: null };
    // Card boxes are measured once per resize, not read back every frame: the loop writes the track's
    // transform and then would force a layout per card per frame, which phones feel most.
    // A card's box on screen is its cached spot, shifted by the strip position.
    const L = { w: 0, h: 0, top: 0, cards: [] };
    const measure = () => {
      s.half = ul.scrollWidth / 2;
      const hr = host.getBoundingClientRect(), tr = ul.getBoundingClientRect();
      L.w = hr.width; L.h = hr.height; L.top = tr.top - hr.top;
      const x0 = tr.left - hr.left + s.pos; // track left with the strip at rest
      L.cards = lis.map((li) => ({ x: x0 + li.offsetLeft, w: li.offsetWidth, ht: li.offsetHeight }));
    };
    const box = (i) => { const c = L.cards[i]; const left = c.x - s.pos; return { left, right: left + c.w, width: c.w, height: c.ht, mid: left + c.w / 2 }; };
    measure();

    // three.js loads beside the intro instead of in the first bundle
    let dead = false, gl = null, noGL = false;
    const hovers = [];
    let vw = 0, vh = 0;
    const resize = () => {
      measure();
      if (!gl) return;
      const width = L.w, height = L.h;
      if (width === vw && height === vh) return; // iOS fires resize as its toolbars move: keep the canvas
      vw = width; vh = height;
      gl.camera.aspect = width / height;
      gl.camera.fov = (2 * Math.atan(height / 2 / 800) * 180) / Math.PI;
      gl.camera.updateProjectionMatrix();
      gl.renderer.setSize(width, height, false);
      gl.meshes.forEach((m) => m.mat.uniforms.uScreen.value.set(width, height));
    };
    import('./viewfinderGL').then((THREE) => {
      if (dead) return;
      try {
        // at 2x the pixels already hide jaggies: MSAA there only costs phones fill rate and battery
        const renderer = new THREE.WebGLRenderer({ canvas: canvas.current, antialias: devicePixelRatio < 2, alpha: true, powerPreference: 'high-performance' });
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
              uScreen: { value: new THREE.Vector2(1, 1) }, uVelocity: { value: 0 },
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
          if (canHover()) {
            li.addEventListener('pointerenter', on);
            li.addEventListener('pointerleave', off);
            hovers.push([li, on, off]);
          }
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
    // the pin holds the hero at its old pixel size until ScrollTrigger refreshes (e.g. a phone turned
    // on its side), so measure again once it has: otherwise the canvas keeps the old shape and stretches
    ScrollTrigger.addEventListener('refresh', resize);

    // ---- input: drag, horizontal wheel, page scroll, idle step ----
    let downX = 0, downY = 0, swiping = false;
    const down = (e) => {
      s.drag = true; s.lastX = downX = e.clientX; downY = e.clientY;
      swiping = e.pointerType !== 'touch'; // a finger has to show it's going sideways first
      if (swiping) s.lastInput = performance.now();
      el.classList.add('is-grabbing');
    };
    const move = (e) => {
      if (!s.drag) return;
      if (!swiping) {
        const dx = Math.abs(e.clientX - downX), dy = Math.abs(e.clientY - downY);
        if (dx < 8 || dx < dy) return; // still could be a page scroll (the browser cancels it if so)
        swiping = true;
        s.lastX = e.clientX;
      }
      s.target -= (e.clientX - s.lastX) * 1.15; s.lastX = e.clientX; s.lastInput = performance.now();
    };
    const up = () => { s.drag = false; el.classList.remove('is-grabbing'); };
    const wheel = (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { s.target += e.deltaX; s.lastInput = performance.now(); e.preventDefault(); } };
    const clk = (e) => { if (Math.abs(e.clientX - downX) > 6) e.preventDefault(); }; // no click after a drag
    const track = ul.parentElement;
    // keyboard: bring a focused card into the brackets instead of letting the browser scroll the strip
    const focusIn = (e) => {
      const i = lis.indexOf(e.target.closest('li'));
      if (i >= 0) { s.target += box(i).mid - innerWidth / 2; s.lastInput = performance.now(); }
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
    const hoverable = canHover();
    const cssLens = (cx) => {
      const k = CURVE + Math.min(Math.abs(s.vel) / FULL, 1) * 0.4;
      lis.forEach((li, i) => {
        const r = box(i);
        if (r.right < -200 || r.left > innerWidth + 200) return;
        const nx = Math.max(-1.4, Math.min(1.4, (r.mid - cx) / cx));
        li.style.transform = `scaleY(${1 + k * nx * nx})`;
        const t = Math.min(Math.max((Math.abs(nx) - 0.18) / 0.77, 0), 1);
        const blur = hoverable && li.matches(':hover') ? 0 : Math.round(t * t * (3 - 2 * t) * 4) * DOF * 0.5;
        if (li.dataset.blur !== String(blur)) { li.style.filter = blur ? `blur(${blur}px)` : ''; li.dataset.blur = blur; }
      });
    };

    const tick = () => {
      const dy = scrollY - s.scroll;
      s.scroll = scrollY;
      if (!s.visible) return;
      const now = performance.now();
      if (!still) {
        if (dy && scrollDrives) { s.target += dy * 1.3; s.lastInput = now; }
        // idle: glide to the next shot. Tweening the target (not jumping it) eases the start as well as
        // the stop; it adds the change each frame, so the loop wrap and any input still compose with it.
        if (s.rolling && !s.drag && !s.glide && now - s.lastInput > 2600 && now - s.lastStep > 2000) {
          const step = lis[1].offsetLeft - lis[0].offsetLeft;
          const g = { p: 0 };
          let done = 0;
          s.lastStep = now;
          s.glide = gsap.to(g, {
            p: 1, duration: 1.5, ease: 'power2.inOut',
            onUpdate: () => { s.target += (g.p - done) * step; done = g.p; },
            onComplete: () => { s.glide = null; s.lastStep = performance.now(); },
          });
        }
        if (s.glide && s.lastInput > s.lastStep) { s.glide.kill(); s.glide = null; } // the visitor took over
      }
      s.pos += (s.target - s.pos) * 0.075;
      s.vel = s.target - s.pos;
      if (s.half > 0) {
        if (s.pos >= s.half) { s.pos -= s.half; s.target -= s.half; }
        if (s.pos < 0) { s.pos += s.half; s.target += s.half; }
      }
      ul.style.transform = `translate3d(${-s.pos}px,0,0)`;

      // nearest card to centre: magnetic pull when idle
      const cx = innerWidth / 2;
      let best = null, bestOff = Infinity;
      lis.forEach((li, i) => {
        const off = box(i).mid - cx;
        if (Math.abs(off) < Math.abs(bestOff)) { bestOff = off; best = li; }
      });
      if (!s.drag && !s.glide && Math.abs(s.vel) < 3 && Math.abs(bestOff) > 1) s.target += bestOff * 0.05;
      // focus confirm: the brackets breathe once when a shot settles in the centre
      const key = best?.dataset.key ?? '';
      if (Math.abs(s.vel) < 0.4 && Math.abs(bestOff) < 2 && key !== s.locked) {
        s.locked = key;
        if (brackets && s.rolling) gsap.fromTo(brackets, { scale: 1 }, { scale: 1.025, duration: 0.5, ease: 'sine.inOut', yoyo: true, repeat: 1 });
      }
      if (Math.abs(s.vel) > 6) s.locked = '';

      if (!gl) {
        if (noGL) cssLens(cx);
        return;
      }
      const bl = +beamL?.style.opacity || 0, br = +beamR?.style.opacity || 0, fl = +studio?.style.opacity || 0;
      gl.meshes.forEach(({ mesh, mat }, i) => {
        const r = box(i);
        const on = r.right > -200 && r.left < innerWidth + 200;
        mesh.visible = on;
        if (!on) return;
        mesh.position.set(r.mid - L.w / 2, L.h / 2 - L.top - r.height / 2, 0);
        mesh.scale.set(r.width, r.height, 1);
        const u = mat.uniforms;
        u.uSize.value.set(r.width, r.height);
        u.uVelocity.value += (s.vel - u.uVelocity.value) * 0.2;
        u.uBeamL.value = bl;
        u.uBeamR.value = br;
        u.uFlood.value = fl;
      });
      gl.renderer.render(gl.scene, gl.camera);
    };
    gsap.ticker.add(tick);

    return () => {
      dead = true;
      window.__mtStripReady = false;
      gsap.ticker.remove(tick);
      s.glide?.kill();
      io.disconnect();
      removeEventListener('resize', resize);
      ScrollTrigger.removeEventListener('refresh', resize);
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

      <div className="vf-strip" role="region" aria-roledescription="carousel" aria-label="Recent work">
        <ul ref={list} className="vf-track">
          {doubled.map((it, i) => {
            const copy = i >= items.length;
            return (
              <li key={`${it._id}-${i}`} data-src={thumb(it.src)} data-key={it._id} aria-hidden={copy || undefined}>
                <Link to={`/works/${it.category.toLowerCase()}`} draggable={false} tabIndex={copy ? -1 : 0} aria-label={it.title?.trim() ? `${it.category}: ${it.title.trim()}` : it.category}>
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
      {/* bottom row: what Milan does, the way in */}
      <div className="vf-bottom">
        <p data-chrome className="vf-promise">Cinematography, photography and event films, shot across Melbourne.</p>
        <div data-chrome className="vf-actions">
          <MagneticButton className="cta-secondary vf-cta" onClick={onCreate}>
            <span className="btn-text">Let's create</span>
          </MagneticButton>
        </div>
      </div>
    </div>
  );
}
