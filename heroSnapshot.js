// Vite plugin: `import snapshot from 'virtual:hero-shots'` gives { at, shots }: the hero strip's shots as
// they were at build time, so a first visit can start loading photos without a round trip to Sanity first.
// The browser still asks Sanity and takes the fresh list if it arrives while the studio is dark.
// No network at build time (or Sanity down): the snapshot is empty and the site behaves as before.
import { HERO_QUERY, pickHeroShots, SANITY } from './src/lib/heroShots.js';

const ID = 'virtual:hero-shots';

async function fetchShots() {
  const { projectId, dataset, apiVersion } = SANITY;
  const url = `https://${projectId}.apicdn.sanity.io/v${apiVersion}/data/query/${dataset}?query=${encodeURIComponent(HERO_QUERY)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const shots = pickHeroShots((await res.json()).result);
    console.log(`[hero-shots] baked ${shots.length} hero shots into the build`);
    return shots;
  } catch (e) {
    console.warn(`[hero-shots] no snapshot (${e.message}); the hero strip will load from Sanity at runtime`);
    return [];
  }
}

export default function heroSnapshot() {
  let shots = null;
  return {
    name: 'hero-shots',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      shots ??= fetchShots();
      return `export default ${JSON.stringify({ at: Date.now(), shots: await shots })};`;
    },
  };
}
