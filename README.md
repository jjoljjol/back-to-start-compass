# Back to Start Compass

Save your starting GPS point with one tap and follow an offline arrow, distance, and mini-map back to it from anywhere. No map tiles, no account, no upload.

- Live: https://jjoljjol.github.io/back-to-start-compass/
- Brand: AIorSI
- Language: English
- Processing: no server, static GitHub Pages, location stays on the device

## Features

| Feature | Detail |
|---|---|
| One-tap START | High-accuracy single fix saves the start point (lat, lon, accuracy, time), then `watchPosition` follows you. Accuracy worse than `START_ACCURACY_GATE_M` (30 m) needs a confirmation before saving |
| HUD | Big rotating arrow (start bearing minus absolute device heading), haversine distance in m/km, accuracy ±m, GPS signal color (strong/fair/weak), north reference line, battery level where supported, Wake Lock status |
| Mini-map | Canvas only, no map tiles: trail line, start marker (S), current position, north arrow, scale bar, north up |
| Heading | Only absolute headings: `deviceorientationabsolute` / `absolute: true` alpha and iOS `webkitCompassHeading` (iOS uses a `requestPermission()` button). Relative alpha is ignored and the screen says the sensor is not reliable. GPS `coords.heading` (true north) is used when walking; else a clear fallback message |
| North reference | GPS start bearing is true north; the compass sensor is magnetic north. Magnetic declination from the GPS fix (`coords.declination`) is applied when available; otherwise the screen shows “Declination not applied” |
| Intervals | GPS update interval 1, 5 or 10 seconds to save battery |
| Tracking | Wake Lock (`navigator.wakeLock.request('screen')`) while tracking, re-requested when the page is visible again |
| Local storage | Start point and trail saved to `localStorage` on every fix and restored on revisit; Clear asks for confirmation first (English/Korean i18n key) |
| Limits | Screen off / background pauses GPS (iOS cannot track in the background), battery use, HTTPS + permission needed, indoor accuracy drops — all shown in the page |
| Offline PWA | Installable app shell cache (`sw.js`), network-first with an offline cache fallback |

### Privacy

Location, start point and trail stay in this browser's `localStorage`. There is no server, no account, no analytics, no ad script and no network call in the app code: 0 bytes leave the device.

## Structure

| File | Role |
|---|---|
| `index.html`, `styles.css` | UI, SEO meta, JSON-LD, constraints and privacy wording, one hidden empty ad slot (no ad scripts) |
| `app.js`, `app-core.js` | DOM wiring, geolocation, absolute heading parsing, declination notice, accuracy gate, Wake Lock, battery, canvas draw, localStorage |
| `geo-core.js` | haversine, bearing, heading delta, arrow rotation, absolute orientation parsing, declination conversion, `resolveArrow`, formatting, heading source choice, trail projection, scale bar, `drawMinimap(ctx, view)` |
| `compass-core.js` | session create/normalize/append, stats, throttle, storage save/load/clear, `START_ACCURACY_GATE_M`, `accuracyAcceptable`, `shouldSaveStart` |
| `i18n.js` | English/Korean keys for confirm dialogs (Clear, start accuracy warning) with `t(key, lang, vars)` |

## Run

No build step. Serve the folder as a static site. GPS needs HTTPS or localhost.

```bash
python3 -m http.server 8080
# open http://localhost:8080/ in a browser
```

## Test

```bash
node --test
```

- haversine, bearing, heading difference, arrow rotation, absolute-vs-relative heading branching and declination unit tests
- start accuracy gate and confirmation decision tests (injected accuracy and confirm function)
- Clear confirmation i18n keys (English and Korean)
- trail projection + mini-map draw with mock positions (recorder canvas context)
- session create/append/cap, throttle, serialize/parse and localStorage restore/clear (offline revisit)
- no-network, EN-only, ad slot, PWA, SEO, privacy/terms/README checks

## Privacy · Terms

- Privacy policy: [privacy.html](./privacy.html)
- Terms of use: [terms.html](./terms.html)

Location data stays on your device. This app is a simple helper and not a safety or navigation device.

## License

MIT · [LICENSE](./LICENSE)
