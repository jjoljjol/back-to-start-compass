import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(root, f), 'utf8');

test('app code makes zero network calls and keeps location on the device', () => {
  const files = readdirSync(root).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'sw.js');
  for (const required of ['app.js', 'app-core.js', 'geo-core.js', 'compass-core.js']) {
    assert.ok(files.includes(required), `${required} should exist`);
  }
  const banned = /XMLHttpRequest|sendBeacon|new\s+WebSocket|new\s+EventSource|importScripts|navigator\.connection|navigator\.sendBeacon|\.innerHTML\s*=|outerHTML|document\.write|eval\s*\(/;
  for (const file of files) {
    const src = read(file);
    assert.equal(/\bfetch\s*\(/.test(src), false, `${file} must not call fetch`);
    assert.equal(banned.test(src), false, `${file} must not use network APIs or HTML injection`);
    assert.equal(/https?:\/\//.test(src), false, `${file} must not reference remote URLs`);
  }
});

test('pure cores use no random source, external data or DOM', () => {
  const geo = read('geo-core.js');
  assert.equal(/Math\.random|Date\.now|new Date|performance\.now|setTimeout|setInterval/.test(geo), false, 'geo-core must be pure and deterministic');
  const core = read('compass-core.js');
  assert.equal(/Math\.random|Date\.now|new Date|performance\.now|setTimeout|setInterval/.test(core), false, 'compass-core must not use random, clock or timers');
  assert.equal(/document|window\.|navigator/.test(geo + core), false, 'cores must not touch the DOM or browser globals');
});

test('app.js uses geolocation, sensors, wake lock, battery and localStorage only for storage', () => {
  const app = read('app.js');
  assert.match(app, /navigator\.geolocation/);
  assert.match(app, /watchPosition/);
  assert.match(app, /getCurrentPosition/);
  assert.match(app, /enableHighAccuracy:\s*true/);
  assert.match(app, /deviceorientationabsolute/);
  assert.match(app, /deviceorientation/);
  assert.match(app, /requestPermission/);
  assert.match(app, /coords\.heading/);
  assert.match(app, /navigator\.wakeLock/);
  assert.match(app, /request\('screen'\)/);
  assert.match(app, /getBattery/);
  assert.match(app, /localStorage/);
  assert.match(app, /back-to-start-compass:session/);
  assert.match(app, /serviceWorker\.register\('\.\/sw\.js'\)/);
  assert.match(app, /getContext\('2d'\)/);
  assert.match(app, /drawMinimap/);
  assert.ok((app.match(/\.textContent\s*=/g) || []).length >= 8, 'renders text with textContent');
  assert.equal(/document\.createElement\('script'\)|document\.cookie|sessionStorage|\.submit\(/.test(app), false);
  assert.equal(/google|maps\.google|mapbox|leaflet|tile/i.test(app), false, 'no map tiles or third-party map SDK');
});

test('index.html: English only, no form, only AdSense is external, SEO tags and JSON-LD', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="en">/);
  assert.equal(/data-i18n|hreflang|lang="ko"|[\uac00-\ud7af]/.test(html), false, 'EN only: no Korean text or multi-language hooks');
  assert.equal(/<form\b/i.test(html), false);
  assert.equal(/action\s*=\s*["']https?:/i.test(html), false);
  const externalScripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(externalScripts.length, 2);
  assert.ok(externalScripts.some((src) => src === 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9123074917105769'));
  assert.ok(externalScripts.some((src) => src.startsWith('./app.js?v=')));
  assert.equal(/<script[^>]+src="https?:\/\/(?!pagead2\.googlesyndication\.com)/.test(html), false);
  assert.match(html, /name="google-adsense-account" content="ca-pub-9123074917105769"/);
  assert.match(html, /<title>[^<]*AIorSI/);
  assert.match(html, /<meta name="description" content="[^"]{60,}"/);
  assert.match(html, /rel="canonical" href="https:\/\/jjoljjol\.github\.io\/back-to-start-compass\/"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /property="og:url" content="https:\/\/jjoljjol\.github\.io\/back-to-start-compass\/"/);
  assert.match(html, /property="og:site_name" content="AIorSI"/);
  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.match(html, /name="viewport"/);
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url\(/.test(html), false);
  const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLd, 'JSON-LD block is missing');
  const data = JSON.parse(jsonLd[1]);
  const types = data['@graph'].map((n) => n['@type']);
  assert.ok(types.includes('WebApplication') && types.includes('FAQPage'), `JSON-LD types: ${types.join(', ')}`);
  assert.ok(data['@graph'].find((n) => n['@type'] === 'FAQPage').mainEntity.length >= 4);
  assert.equal(JSON.stringify(data).includes('jjoljjol-agent-cowork'), false);
});

test('UI exposes START, HUD, mini-map, interval, wake lock, constraints and privacy wording', () => {
  const html = read('index.html');
  for (const id of [
    'start-btn', 'resume-btn', 'clear-btn', 'heading-permission-btn', 'hud', 'arrow', 'distance', 'accuracy',
    'signal', 'signal-text', 'heading-source', 'battery-item', 'battery', 'wakelock', 'wake-note',
    'interval-select', 'minimap', 'status', 'error-box', 'heading-fallback', 'trail-count', 'elapsed',
    'constraints', 'privacy-note',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  for (const m of ['1', '5', '10']) assert.match(html, new RegExp(`<option value="${m}"`), `missing interval option ${m}`);
  // Required constraint wording.
  assert.match(html, /screen (turns off|is off|goes off)|screen off/i);
  assert.match(html, /background/i);
  assert.match(html, /iOS/);
  assert.match(html, /battery/i);
  assert.match(html, /HTTPS/i);
  assert.match(html, /permission/i);
  assert.match(html, /indoors|indoor/i);
  assert.match(html, /1, 5 or 10|1, 5, or 10|1\/5\/10/i);
  // Privacy wording.
  assert.match(html, /never (leaves|sent)|0 sent|no location data (is )?(sent|leaves)|stays on (this|your) device/i);
  assert.match(html, /default maps? app|maps app/i);
  assert.match(html, /href="\.\/privacy\.html"/);
  assert.match(html, /href="\.\/terms\.html"/);
  assert.equal(/Phase 0|Scaffold|Coming next/.test(html), false, 'index.html must not show scaffold text');
});

test('ads are a hidden placeholder slot only (1 slot at the bottom, no live ad units)', () => {
  const html = read('index.html');
  const slots = [...html.matchAll(/data-ad-slot="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(slots, ['below-content']);
  assert.equal((html.match(/data-ad-slot=/g) || []).length, 1);
  assert.equal((html.match(/<aside class="ad-slot" hidden aria-hidden="true" data-ad-slot=/g) || []).length, 1);
  assert.equal(/data-ad-client|data-ad-slot="\d+"|adsbygoogle\.push/.test(html), false, 'no live ad units');
  const css = read('styles.css');
  assert.match(css, /\.ad-slot\{display:none\}/);
});

test('service worker caches the whole shell from its own origin', () => {
  const sw = read('sw.js');
  assert.match(sw, /aiorsi-back-to-start-compass-v0\.2\.0/);
  assert.match(sw, /req\.method !== 'GET'/);
  assert.match(sw, /new URL\(req\.url\)\.origin !== self\.location\.origin/);
  assert.equal(/XMLHttpRequest|sendBeacon|WebSocket/.test(sw), false);
  assert.match(sw, /caches\.keys\(\)/);
  for (const asset of [
    './', './index.html', './styles.css?v=0.2.0', './app.js?v=0.2.0', './app-core.js',
    './geo-core.js', './compass-core.js', './manifest.webmanifest', './icon.svg',
    './icon-192.png', './icon-512.png', './privacy.html', './terms.html',
  ]) {
    assert.ok(sw.includes(`'${asset}'`), `sw shell should include ${asset}`);
  }
  const html = read('index.html');
  assert.match(html, /styles\.css\?v=0\.2\.0/);
  assert.match(html, /app\.js\?v=0\.2\.0/);
});

test('source contains no real name, personal email, phone number or remote fonts', () => {
  // COWORK.md is the shared repo-ops scaffold note, not part of the shipped site or its docs.
  const files = readdirSync(root).filter((f) => /\.(js|html|css|md|txt|xml|webmanifest|json)$/.test(f) && !f.endsWith('.test.js') && f !== 'COWORK.md');
  const allowedEmail = /AIorSI|noreply|example/;
  for (const file of files) {
    const src = read(file);
    assert.equal(/JB\s*Park|종봉|파티글|jjoljjol-agent-cowork/.test(src), false, `${file} leaks a real name or internal handle`);
    for (const m of src.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) {
      assert.match(m[0], allowedEmail, `${file} contains an email address: ${m[0]}`);
    }
    assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url\(/.test(src), false, `${file} must not load remote fonts`);
  }
});

test('PWA manifest, privacy, terms, sitemap, robots and README are consistent', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.lang, 'en');
  assert.equal(manifest.icons.length, 2);
  for (const icon of manifest.icons) assert.ok(readdirSync(root).includes(icon.src.replace('./', '')), `${icon.src} missing`);
  for (const size of ['192x192', '512x512']) assert.ok(manifest.icons.some((i) => i.sizes === size));
  const robots = read('robots.txt');
  assert.match(robots, /Sitemap: https:\/\/jjoljjol\.github\.io\/back-to-start-compass\/sitemap\.xml/);
  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/jjoljjol\.github\.io\/back-to-start-compass\/<\/loc>/);
  assert.match(sitemap, /<lastmod>2026-12-19<\/lastmod>/);
  assert.match(sitemap, /privacy\.html/);
  assert.match(sitemap, /terms\.html/);
  for (const page of ['privacy.html', 'terms.html']) {
    const src = read(page);
    assert.equal(/<script/.test(src), false, `${page} should not load scripts`);
    assert.match(src, /<html lang="en">/);
    assert.match(src, /AIorSI/);
    assert.match(src, /Effective date: 2026-12-19/);
  }
  const privacy = read('privacy.html');
  assert.match(privacy, /location/i);
  assert.match(privacy, /never (sent|uploaded|leaves)|not sent|is not transmitted/i);
  assert.match(privacy, /localStorage/i);
  assert.match(read('terms.html'), /not (a )?(navigation|safety|emergency)|safety/i);
  const readme = read('README.md');
  assert.equal(/Phase 0|Phase 2|App features are built in/.test(readme), false, 'README must not claim the app is still a scaffold');
  assert.match(readme, /node --test/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'back-to-start-compass');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.scripts.test, 'node --test');
  assert.ok(pkg.version.startsWith('0.2.'));
});
