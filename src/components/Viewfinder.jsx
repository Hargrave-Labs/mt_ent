import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import MagneticButton from './MagneticButton';
import { initialShots, freshShots, sameShots, thumb, loadImage, lite } from '../lib/heroStripData';

gsap.registerPlugin(ScrollTrigger);

// Nel's hero (~/dev/Nell/site/src/components/home/Viewfinder.tsx), built for Milan:
// DOM cards drive WebGL planes; drag, wheel, scroll and an idle step move the strip;
// velocity bends and RGB-splits the frames; the hero pins so scrolling slides the strip first.
// Milan's twist: his softboxes light it. Each LED flicker flashes the frames, the wipe floods them.
//
// Slow networks: the intro never waits. Every frame starts as its blurred preview (it comes with the list,
// no request), so the flicker always has pictures to catch. Each photo then "develops" in when it lands:
// it pulls focus out of the blur, in order from the centre out, whatever order the network delivers them.

// three.js starts downloading with the page, beside the photos, not after the shot list arrives
const glModule = import('./viewfinderGL');
glModule.catch(() => {});

const hexRGB = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x1c1c1c; // no palette: an unexposed slate
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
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

// Fit the strip into the room it actually has: from the lowest softbox (or the header, where the
// softboxes are hidden) down to the bottom row or the M/T, whichever is higher. The strip is centred
// there with an even margin above and below, measured to its curved edges (CURVE makes the frames at
// the screen edge that much taller), so it can't drift into the lights or leave a gap under itself on
// one screen height or another. It keeps its preferred size (--s-pref) and only shrinks when it must.
const fitStrip = (el) => {
  const host = el.closest('.hero-section') || el.parentElement;
  const strip = el.querySelector('.vf-strip');
  const row = el.querySelector('.vf-bottom');
  if (!strip || !row) return;
  el.style.setProperty('--s', 'var(--s-pref)');
  const pref = strip.offsetHeight;
  const vt = el.getBoundingClientRect().top;
  let top = 0;
  const header = host.querySelector('.header');
  if (header) top = header.getBoundingClientRect().bottom - vt;
  host.querySelectorAll('.studio-light').forEach((light) => {
    if (getComputedStyle(light).visibility === 'hidden') return;
    const fixture = light.querySelector('.fixture') || light;
    // drop the mouse parallax drift, so the strip doesn't chase the lights
    top = Math.max(top, fixture.getBoundingClientRect().bottom - (Number(gsap.getProperty(light, 'y')) || 0) - vt);
  });
  // layout boxes (offsetTop), so the intro's rise and fades don't count
  let floor = row.offsetTop;
  el.querySelectorAll('.vf-letter').forEach((l) => {
    // the letter's box is padded out for Safari (see .vf-letter): its glyphs start at about the line box
    const cs = getComputedStyle(l);
    const glyph = l.offsetTop + parseFloat(cs.paddingTop) - 0.05 * parseFloat(cs.fontSize);
    floor = Math.min(floor, (l.offsetParent === el ? 0 : l.offsetParent.offsetTop) + glyph);
  });
  const room = floor - top;
  const margin = Math.min(32, Math.max(12, el.offsetHeight * 0.03));
  const size = Math.max(100, Math.min(pref, (room - 2 * margin) / (1 + CURVE)));
  el.style.setProperty('--s', `${Math.round(size)}px`);
  el.style.setProperty('--c', `${Math.round(top + room / 2)}px`);
};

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

// DEVELOP: how far (in mip levels) a photo starts out of focus as it develops in over its preview.
const DEVELOP = 4.5;

const frag = /* glsl */ `
uniform sampler2D uTex; uniform sampler2D uLq; uniform vec2 uSize; uniform vec2 uImg;
uniform float uVelocity; uniform float uHover; uniform float uLoaded; uniform float uHasLq;
uniform float uDevelop; uniform vec3 uBg; uniform float uTime;
uniform float uBeamL; uniform float uBeamR; uniform float uFlood; uniform float uDof;
varying vec2 vUv; varying float vNx;

// depth of field: read a blurrier mip, plus 4 diagonal taps so it stays soft instead of blocky
vec3 tap(sampler2D t, vec2 uv, float b) {
  vec2 r = vec2(b * 0.006, b * 0.006 * uSize.x / uSize.y);
  return (texture2D(t, uv, b).rgb
    + texture2D(t, uv + vec2(r.x, r.y), b).rgb
    + texture2D(t, uv + vec2(-r.x, r.y), b).rgb
    + texture2D(t, uv + vec2(r.x, -r.y), b).rgb
    + texture2D(t, uv + vec2(-r.x, -r.y), b).rgb) * 0.2;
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

  // until its photo lands, a frame is its blurred preview (or its dominant colour), with a little film grain
  float d = uDevelop;
  vec3 lq = mix(uBg, tap(uLq, uv, 2.5), uHasLq);
  float grain = fract(sin(dot(floor(gl_FragCoord.xy) + fract(uTime) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
  lq += (grain - 0.5) * 0.045 * (1.0 - d);
  // the photo develops in: it fades up out of focus over the preview, then pulls focus
  float fb = b + (1.0 - d) * ${DEVELOP};
  vec3 full = vec3(tap(uTex, uv + off, fb).r, tap(uTex, uv, fb).g, tap(uTex, uv - off, fb).b);
  vec3 c = mix(lq, full, smoothstep(0.0, 0.45, d));
  c += sin(d * 3.14159) * 0.035; // a breath of exposure as it comes up, like a print in the tray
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
  const [items, setItems] = useState(initialShots);

  // Sanity's answer replaces the snapshot/cache only while nothing is on screen yet (the studio is still
  // dark), or if there was nothing to show. Later, it's saved for the next visit instead of swapping
  // photos under the visitor's eyes.
  useEffect(() => {
    let live = true;
    freshShots.then((fresh) => {
      if (!live || !fresh?.length) return;
      setItems((cur) => {
        if (sameShots(cur, fresh)) return cur;
        return !cur.length || (!window.__mtHeroDark && !window.__mtHeroLit) ? fresh : cur;
      });
    });
    return () => { live = false; };
  }, []);

  // ---- fit the strip between the softboxes and the bottom row ----
  // A layout effect, so it's placed before the first paint, and its listeners are added before the strip's
  // own: on every resize the strip is fitted first, then its cards are measured for WebGL.
  useLayoutEffect(() => {
    const el = root.current;
    const fit = () => fitStrip(el);
    fit();
    addEventListener('resize', fit);
    ScrollTrigger.addEventListener('refresh', fit);
    // the promise's wrap and the letters' size settle once the web fonts land
    let live = true;
    document.fonts?.ready.then(() => { if (live) ScrollTrigger.refresh(); });
    return () => {
      live = false;
      removeEventListener('resize', fit);
      ScrollTrigger.removeEventListener('refresh', fit);
      el.style.removeProperty('--s');
      el.style.removeProperty('--c');
    };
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

    // M and T wait in their corners in the dark, and each softbox catches its own letter as it flickers.
    // The flood then lands everything in one move.
    const letters = [...el.querySelectorAll('[data-letter]')];
    const beams = ['left', 'right'].map((side) => host.querySelector(`.studio-light.${side} .light-beam`));
    let catching = null;
    const stopCatching = () => { if (catching) gsap.ticker.remove(catching); catching = null; };


    // the softboxes have started flickering: the letters show only where their light falls
    const onDark = () => {
      if (still || catching || window.__mtHeroLit) return;
      ctx.add(() => gsap.set(letters, { color: '#ffffff', opacity: 0 }));
      catching = () => {
        const L = +beams[0]?.style.opacity || 0, R = +beams[1]?.style.opacity || 0;
        letters.forEach((l, i) => {
          const b = i ? R : L;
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
        tl.fromTo('[data-scope]', { scale: 1.08, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.7, ease: 'power3.out' }, 0.1);
        tl.fromTo('[data-chrome]', { opacity: 0, y: 10 }, { opacity: 1, y: 0, stagger: 0.05, duration: 0.5, ease: 'power3.out' }, 0.15);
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
    const s = { target: 0, pos: 0, vel: 0, drag: false, lastX: 0, half: 0, scroll: scrollY, visible: true, rolling: false, lastInput: 0, lastStep: 0, locked: '', glide: null, centre: 0 };
    // Card boxes are measured once per resize, not read back every frame: the loop writes the track's
    // transform and then would force a layout per card per frame, which phones feel most.
    // A card's box on screen is its cached spot, shifted by the strip position.
    const L = { w: 0, h: 0, top: 0, cards: [] };
    const measure = () => {
      s.half = ul.scrollWidth / 2;
      const hr = el.getBoundingClientRect(), tr = ul.getBoundingClientRect(); // the canvas fills .vf (the visible screen), not the whole hero
      L.w = hr.width; L.h = hr.height; L.top = tr.top - hr.top;
      const x0 = tr.left - hr.left + s.pos; // track left with the strip at rest
      L.cards = lis.map((li) => ({ x: x0 + li.offsetLeft, w: li.offsetWidth, ht: li.offsetHeight }));
    };
    const box = (i) => { const c = L.cards[i]; const left = c.x - s.pos; return { left, right: left + c.w, width: c.w, height: c.ht, mid: left + c.w / 2 }; };
    measure();

    let dead = false, gl = null, noGL = false, THREE = null;
    // the frames can be seen from the moment the softboxes start flickering
    const onScreen = () => !!(window.__mtHeroDark || window.__mtHeroLit);

    // ---- photos: previews at once, full photos in the order they'll be seen ----
    // One group per photo. The loop's copies share its textures and uniforms (the same uniform objects in
    // every copy's material), so a photo develops in once, everywhere it appears.
    const byThumb = new Map(items.map((it) => [thumb(it.src), it]));
    const groups = new Map();
    lis.forEach((li) => {
      const src = li.dataset.src;
      if (groups.has(src)) { groups.get(src).lis.push(li); return; }
      const it = byThumb.get(src) || {};
      groups.set(src, {
        src, lis: [li], it, bg: hexRGB(it.bg),
        lq: null, // no preview: the frame is a slate of its dominant colour
        full: null, settled: false, onGpu: false, developed: false, dist: Infinity,
        u: null, // its uniforms, once WebGL is up
      });
    });

    // Load order: the frames on screen at rest (the flicker shows them), then where the roll lands (seen a
    // second or two later), then the rest in the order the roll passes them.
    const seen = (P, pad) => lis
      .filter((_, i) => { const c = L.cards[i], left = c.x - P, m = pad * c.w; return left < innerWidth + m && left + c.w > -m; })
      .map((li) => li.dataset.src);
    const atRest = seen(s.pos, 0);
    const landing = still ? [] : seen(s.half * 0.5, 1); // a card of margin: the magnetic pull shifts it
    // already lit (a repeat visit): the strip rolls straight on, so where it lands comes first
    const first = window.__mtHeroLit ? [...landing, ...atRest] : [...atRest, ...landing];
    const order = [...new Set([...first, ...lis.map((li) => li.dataset.src)])].map((src) => groups.get(src));

    // Hero holds the lights (up to 1.8s) for the frames on screen at rest; a failed one counts, its preview stands in
    const heroSet = [...new Set(atRest)].map((src) => groups.get(src));
    const checkReady = () => {
      if (dead || window.__mtStripReady || !heroSet.every((g) => g.settled)) return;
      window.__mtStripReady = true;
      dispatchEvent(new Event('mt:strip-ready'));
    };

    // no WebGL (yet): the <img>s show, over a blurred preview in CSS
    const showDom = (g) => {
      if (gl || !g.full) return;
      g.lis.forEach((li) => { const img = li.querySelector('img'); if (img && !img.getAttribute('src')) img.src = g.src; });
    };

    const texture = (img, mips) => {
      const t = new THREE.Texture(img);
      t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; // mips: the blur reads them, and downscaled frames stop shimmering
      t.generateMipmaps = mips;
      t.needsUpdate = true;
      gl.renderer.initTexture(t); // upload now, not on the frame it first shows
      return t;
    };
    const fadeIn = (u) => {
      if (u.uLoaded.value) return;
      if (onScreen()) gsap.to(u.uLoaded, { value: 1, duration: 0.5, ease: 'power2.out' });
      else u.uLoaded.value = 1;
    };
    const attachLq = (g) => {
      if (!gl || !g.lq) return;
      g.u.uLq.value = texture(g.lq, false);
      g.u.uHasLq.value = 1;
      fadeIn(g.u);
    };
    // Photos go up to the GPU one per frame from tick (an upload plus its mips can cost a phone a frame),
    // and once there, tick decides when each develops in
    const uploads = [];
    const attachFull = (g) => {
      if (!gl || !g.full || g.onGpu) return;
      g.u.uTex.value = texture(g.full, true);
      g.u.uImg.value.set(g.full.naturalWidth, g.full.naturalHeight);
      g.onGpu = true;
      fadeIn(g.u);
    };

    groups.forEach((g) => {
      if (!g.it.lqip) return;
      loadImage(g.it.lqip).then(
        (img) => { if (dead) return; g.lq = img; attachLq(g); },
        () => {},
      );
    });

    // a few at a time, so on a thin connection the frames that show finish first instead of all crawling
    let nextLoad = 0;
    const pump = () => {
      if (dead || nextLoad >= order.length) return;
      const g = order[nextLoad++];
      loadImage(g.src).then(
        (img) => { g.full = img; },
        (e) => console.warn(e.message),
      ).finally(() => {
        if (dead) return;
        g.settled = true;
        pump();
        checkReady();
        if (g.full) { uploads.push(g); showDom(g); }
      });
    };
    for (let k = 0; k < (lite ? 3 : 4); k++) pump();

    // ---- WebGL: three.js has been downloading since the page loaded ----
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
      gl.shared.uScreen.value.set(width, height);
    };
    const fallBack = () => { noGL = true; groups.forEach(showDom); };
    glModule.then((mod) => {
      if (dead) return;
      THREE = mod;
      try {
        // at 2x the pixels already hide jaggies: MSAA there only costs phones fill rate and battery
        const renderer = new THREE.WebGLRenderer({ canvas: canvas.current, antialias: devicePixelRatio < 2, alpha: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, 1, 1, 3000);
        camera.position.z = 800;
        const geo = new THREE.PlaneGeometry(1, 1, 24, 24);
        // the same for every frame: the studio's light, the strip's speed, the lens
        const shared = {
          uScreen: { value: new THREE.Vector2(1, 1) }, uVelocity: { value: 0 }, uTime: { value: 0 },
          uBeamL: { value: 0 }, uBeamR: { value: 0 }, uFlood: { value: 0 },
          uCurve: { value: CURVE }, uDof: { value: DOF },
        };
        gl = { renderer, scene, camera, geo, shared, meshes: [] };
        groups.forEach((g) => {
          const [w, h] = g.it.dim ? [g.it.dim.width, g.it.dim.height] : [3, 4]; // the preview crops like the photo
          g.u = {
            uTex: { value: null }, uLq: { value: null }, uHasLq: { value: 0 }, uImg: { value: new THREE.Vector2(w, h) },
            uBg: { value: new THREE.Vector3(...g.bg) }, uDevelop: { value: 0 },
            uLoaded: { value: g.it.lqip ? 0 : 1 }, // a slate shows at once; a preview fades in when it decodes
          };
          attachLq(g);
          // landed before WebGL did: it may already be showing sharp in the <img>, so no develop
          if (g.full && el.classList.contains('is-lit')) { attachFull(g); g.u.uDevelop.value = 1; g.developed = true; }
        });
        gl.meshes = lis.map((li) => {
          const g = groups.get(li.dataset.src);
          const mat = new THREE.ShaderMaterial({
            vertexShader: vert, fragmentShader: frag, transparent: true,
            uniforms: { ...shared, ...g.u, uSize: { value: new THREE.Vector2(1, 1) }, uHover: { value: 0 } },
          });
          const mesh = new THREE.Mesh(geo, mat);
          scene.add(mesh);
          const on = () => gsap.to(mat.uniforms.uHover, { value: 1, duration: 0.7, ease: 'sine.out' });
          const off = () => gsap.to(mat.uniforms.uHover, { value: 0, duration: 0.7, ease: 'sine.out' });
          if (canHover()) {
            li.addEventListener('pointerenter', on);
            li.addEventListener('pointerleave', off);
            hovers.push([li, on, off]);
          }
          return { li, mesh, mat, g };
        });
        el.classList.add('gl-on');
        resize();
      } catch {
        gl = null;
        fallBack(); // no WebGL (e.g. Chrome with graphics acceleration off): the CSS fallback in tick takes over
      }
    }).catch(fallBack);
    let lastDevelop = 0;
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
        // the idle step waits (up to 8s) for the next frame's photo, rather than gliding onto a blur
        const ahead = groups.get(lis[(s.centre + 1) % lis.length]?.dataset.src);
        const aheadReady = !ahead || ahead.developed || (ahead.settled && !ahead.full) || !gl || now - s.lastStep > 8000;
        if (s.rolling && !s.drag && !s.glide && aheadReady && now - s.lastInput > 2600 && now - s.lastStep > 2000) {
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
        if (Math.abs(off) < Math.abs(bestOff)) { bestOff = off; best = li; s.centre = i; }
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
      const sh = gl.shared;
      sh.uBeamL.value = +beamL?.style.opacity || 0;
      sh.uBeamR.value = +beamR?.style.opacity || 0;
      sh.uFlood.value = +studio?.style.opacity || 0;
      sh.uVelocity.value += (s.vel - sh.uVelocity.value) * 0.2;
      sh.uTime.value = Math.floor(now / 41.7) / 24; // the grain moves at 24 frames a second, like film
      groups.forEach((g) => { g.dist = Infinity; });
      gl.meshes.forEach(({ mesh, mat, g }, i) => {
        const r = box(i);
        const on = r.right > -200 && r.left < innerWidth + 200;
        mesh.visible = on;
        if (!on) return;
        mesh.position.set(r.mid - L.w / 2, L.h / 2 - L.top - r.height / 2, 0);
        mesh.scale.set(r.width, r.height, 1);
        mat.uniforms.uSize.value.set(r.width, r.height);
        g.dist = Math.min(g.dist, Math.abs(r.mid - cx));
      });

      if (uploads.length) attachFull(uploads.shift());

      // Photos that have landed develop in: all at once while nobody can see (the studio is dark, or the
      // frame is off screen), otherwise one at a time from the centre out, whatever order they arrived in
      let pick = null;
      const showing = onScreen();
      groups.forEach((g) => {
        if (g.developed || !g.onGpu) return;
        if (!showing || g.dist === Infinity) { g.developed = true; g.u.uDevelop.value = 1; return; }
        if (!pick || g.dist < pick.dist) pick = g;
      });
      if (pick && now - lastDevelop > 110) {
        lastDevelop = now;
        pick.developed = true;
        gsap.to(pick.u.uDevelop, { value: 1, duration: still ? 0.6 : 1.2, ease: 'power2.out' });
      }
      // nothing to see in the dark studio: leave the GPU (and the main thread) to the photos
      if (!showing) return;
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
      lis.forEach((li) => { li.style.transform = ''; li.style.filter = ''; delete li.dataset.blur; li.querySelector('img')?.removeAttribute('src'); });
      hovers.forEach(([li, on, off]) => { li.removeEventListener('pointerenter', on); li.removeEventListener('pointerleave', off); });
      if (gl) {
        gl.meshes.forEach(({ mat }) => { gsap.killTweensOf(mat.uniforms.uHover); mat.dispose(); });
        groups.forEach(({ u }) => {
          if (!u) return;
          gsap.killTweensOf([u.uLoaded, u.uDevelop]);
          u.uTex.value?.dispose();
          u.uLq.value?.dispose();
        });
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
              <li
                key={`${it._id}-${i}`} data-src={thumb(it.src)} data-key={it._id} aria-hidden={copy || undefined}
                style={{ '--lqip': it.lqip ? `url("${it.lqip}")` : 'none', '--tone': it.bg || '#1c1c1c' }}
              >
                <Link to={`/works/${it.category.toLowerCase()}`} draggable={false} tabIndex={copy ? -1 : 0} aria-label={it.title?.trim() ? `${it.category}: ${it.title.trim()}` : it.category}>
                  {/* src is set once the photo has loaded (and only if WebGL isn't painting it) */}
                  <img alt="" crossOrigin="anonymous" draggable={false} />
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
