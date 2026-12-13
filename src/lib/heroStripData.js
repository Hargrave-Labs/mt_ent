// Where the hero strip's shots and photos come from, built for slow networks.
//  1. The list: the newest of a build-time snapshot and this browser's cache of the last visit, so the
//     strip can start loading photos at once; Sanity is still asked, and its answer is cached for next time.
//     With neither, ten photos bundled with the site, so the hero never goes without a strip.
//  2. The photos: sized to the strip on this screen (smaller on a slow or data-saving connection), WebP
//     where the browser takes it, loaded once each, decoded off the main thread, retried once.
import snapshot from 'virtual:hero-shots';
import fallback from './heroFallback';
import { client } from '../sanityClient';
import { HERO_QUERY, pickHeroShots } from './heroShots';

const KEY = 'mt_hero_shots_v1';

const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
// slow or data-saving connection: fewer, lighter frames, so the ones that show arrive in time
export const lite = !!(conn && (conn.saveData || /2g|3g/.test(conn.effectiveType || '')));
const fit = (list) => (lite ? list.slice(0, 10) : list);

const readCache = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
};
const cached = readCache();
// the bundled set (at: 0) only wins when there's nothing else
const best = [cached, snapshot, fallback].filter((x) => x?.shots?.length).sort((a, b) => b.at - a.at)[0];

// what the strip shows first
export const initialShots = best ? fit(best.shots) : [];

// what Sanity says now (null if it can't be reached)
export const freshShots = client
  .fetch(HERO_QUERY)
  .then(pickHeroShots)
  .then((shots) => {
    if (shots.length) {
      try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), shots })); } catch { /* private mode, full */ }
    }
    return fit(shots);
  })
  .catch((e) => { console.error('Viewfinder:', e); return null; });

export const sameShots = (a, b) => a.length === b.length && a.every((x, i) => x._id === b[i]._id && x.src === b[i].src);

// Photo height for this screen: the strip is clamp(210px, 36vh, 400px) tall, the frames grow ~16% toward
// the edges, and past 2x (1.5x on a slow line) more pixels don't show. Stepped so the CDN cache is shared.
const stripPx = typeof innerHeight !== 'undefined' ? Math.min(400, Math.max(210, innerHeight * 0.36)) : 400;
const dpr = Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, lite ? 1.5 : 2);
const H = [360, 480, 600, 720].find((h) => h >= stripPx * dpr * 1.1) ?? 720;
// auto=format: WebP/AVIF where the browser takes it (about a third smaller than JPEG)
export const thumb = (src) => (src.startsWith('/') ? src : `${src}?h=${H}&q=${lite ? 60 : 75}&fit=max&auto=format`); // bundled: as is

// One request per photo however many times it's asked for (the loop repeats every card, and a fresh list
// or a remount asks again). Resolves decoded, so handing it to WebGL or an <img> doesn't stall a frame.
const loads = new Map();
const fetchImage = (src, tries) => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = 'anonymous'; // same CORS mode as the strip's <img>s, so they share the cache
  img.decoding = 'async';
  img.onload = () => (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => resolve(img));
  img.onerror = () => (tries > 1
    ? setTimeout(() => fetchImage(src, tries - 1).then(resolve, reject), 1200)
    : reject(new Error(`Viewfinder: couldn't load ${src}`)));
  img.src = src;
});
export const loadImage = (src) => {
  if (!loads.has(src)) loads.set(src, fetchImage(src, src.startsWith('data:') ? 1 : 2));
  return loads.get(src);
};
