// 29.12: link preview (Telegram, WhatsApp, Facebook), tab icon and home-screen
// icon. The pictures live in frontend/static and are drawn by render.py there.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../static/', import.meta.url);
const ORIGIN = 'https://regional-watch.pages.dev';
export const staticFiles = () =>
  readdirSync(DIR)
    .filter(f => /\.(png|svg|ico|webmanifest)$/.test(f))
    .map(name => ({ name, body: readFileSync(new URL(name, DIR)) }));
// The content hash lets Pages serve the file as immutable, like app.js.
const asset = name =>
  '/assets/' +
  name +
  '?v=' +
  createHash('sha256')
    .update(readFileSync(new URL(name, DIR)))
    .digest('hex')
    .slice(0, 12);

const ICONS =
  `<link rel="icon" href="${asset('icon.svg')}" type="image/svg+xml">` +
  `<link rel="icon" href="${asset('icon-192.png')}" sizes="192x192" type="image/png">` +
  `<link rel="apple-touch-icon" href="${asset('icon-180.png')}">`;

export const withIcons = html => html.replace('</head>', ICONS + '</head>');

export function withHead(html, lang) {
  const url = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  if (!url) throw Error('canonical address missing');
  const he = lang === 'he';
  const alt = he
    ? 'REGIONAL WATCH — תמונת מצב: ישראל והמזרח התיכון'
    : 'REGIONAL WATCH — обстановка в Израиле и на Ближнем Востоке';
  const og = {
    'og:type': 'website',
    'og:site_name': 'REGIONAL WATCH',
    'og:url': url,
    'og:locale': he ? 'he_IL' : 'ru_RU',
    'og:image': ORIGIN + asset('og-' + lang + '.png'),
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': alt,
  };
  return withIcons(
    html.replace(
      '</head>',
      Object.entries(og)
        .map(([k, v]) => `<meta property="${k}" content="${v}">`)
        .join('') +
        '<meta name="twitter:card" content="summary_large_image">' +
        `<link rel="manifest" href="${asset('manifest-' + lang + '.webmanifest')}">` +
        '</head>',
    ),
  );
}
