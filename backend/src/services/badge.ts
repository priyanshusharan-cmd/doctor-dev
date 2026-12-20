import type { HealthScore } from '../types';

// README badges: a shields.io endpoint payload (https://shields.io/badges/endpoint-badge)
// and a self-contained SVG for repositories that would rather commit an image.

const COLORS: Record<HealthScore['grade'], { name: string; hex: string }> = {
  A: { name: 'brightgreen', hex: '#2ea043' },
  B: { name: 'green', hex: '#3fb950' },
  C: { name: 'yellow', hex: '#d29922' },
  D: { name: 'orange', hex: '#db6d28' },
  F: { name: 'red', hex: '#da3633' },
};
const LABEL = 'doctor dev';

const message = (score: Pick<HealthScore, 'grade' | 'overall'>): string => `${score.grade} · ${score.overall}`;

/** JSON for `https://img.shields.io/endpoint?url=<where this file is served>`. */
export function toShieldsEndpoint(score: Pick<HealthScore, 'grade' | 'overall'>): object {
  return { schemaVersion: 1, label: LABEL, message: message(score), color: COLORS[score.grade].name, cacheSeconds: 3600 };
}

/** Width of Verdana 11px text, close enough for a badge (shields' own approximation). */
function textWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[ilj.,:;'|!·]/.test(ch) ? 3.5 : /[mwMW]/.test(ch) ? 9.5 : /[A-Z0-9]/.test(ch) ? 7.5 : 6.5;
  return Math.ceil(w);
}

const escapeXml = (s: string): string => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));

/** A flat-style SVG badge such as "doctor dev | A · 94". */
export function toBadgeSvg(score: Pick<HealthScore, 'grade' | 'overall'>): string {
  const msg = message(score);
  const lw = textWidth(LABEL) + 12;
  const mw = textWidth(msg) + 12;
  const total = lw + mw;
  const color = COLORS[score.grade].hex;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${escapeXml(`${LABEL}: ${msg}`)}">
  <title>${escapeXml(`${LABEL}: ${msg}`)}</title>
  <linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
  <clipPath id="r"><rect width="${total}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${lw}" height="20" fill="#555"/>
    <rect x="${lw}" width="${mw}" height="20" fill="${color}"/>
    <rect width="${total}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${lw / 2}" y="15" fill="#010101" fill-opacity=".3">${LABEL}</text>
    <text x="${lw / 2}" y="14">${LABEL}</text>
    <text x="${lw + mw / 2}" y="15" fill="#010101" fill-opacity=".3">${escapeXml(msg)}</text>
    <text x="${lw + mw / 2}" y="14">${escapeXml(msg)}</text>
  </g>
</svg>
`;
}
