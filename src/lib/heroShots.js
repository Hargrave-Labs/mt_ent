// The hero strip's shots: one query, shared by the browser (Viewfinder) and the build (vite.config.js),
// which bakes a snapshot into the bundle so a first visit can light the strip without waiting on Sanity.

// Milan picks the strip in Studio: "Show in homepage hero" on a gallery item, in his gallery order.
// Nothing ticked yet: every 3rd shot of his gallery order, so one shoot can't fill the strip.
// lqip (a ~20px blurred preview, as a data URL) and the dominant colour come with the query, so every
// frame has something to show the moment the list arrives, long before its photo does.
const SHOT = `{
  _id, category, title,
  "src": coalesce(image.asset->url, videoThumbnail.asset->url),
  "dim": coalesce(image.asset->metadata.dimensions, videoThumbnail.asset->metadata.dimensions) { width, height },
  "lqip": coalesce(image.asset->metadata.lqip, videoThumbnail.asset->metadata.lqip),
  "bg": coalesce(image.asset->metadata.palette.dominant.background, videoThumbnail.asset->metadata.palette.dominant.background)
}`;
const BASE = `_type == "galleryItem" && category in ["Photography", "Cinematography", "Videography"] && defined(coalesce(image, videoThumbnail))`;

export const HERO_QUERY = `{
  "picked": *[${BASE} && showInHero == true] | order(orderRank asc)[0...16] ${SHOT},
  "auto": *[${BASE}] | order(orderRank asc)[0...60] ${SHOT}
}`;

export const pickHeroShots = ({ picked = [], auto = [] } = {}) => (picked.length
  ? picked.filter((x) => x.src)
  : auto
    .filter((x) => x.src && x.dim && x.dim.width / x.dim.height < 1.9) // cinemascope title cards crop badly to 3:4
    .filter((_, i) => i % 3 === 0)
    .slice(0, 16));

export const SANITY = { projectId: 'nmjgru1q', dataset: 'production', apiVersion: '2024-03-03' };
