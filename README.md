# Back to Start Compass

Save your starting GPS point with one tap and follow an offline arrow, distance, and mini-map back to it from anywhere. No map tiles, no account, no upload.

- Live: https://jjoljjol.github.io/back-to-start-compass/
- Brand: AIorSI
- Language: English
- Processing: no server, static GitHub Pages, location stays on the device

## Features

| Feature | Detail |
|---|---|
| One-tap START | High-accuracy single fix saves the start point (lat, lon, accuracy, time), then `watchPosition` follows you |
| HUD | Big rotating arrow (start bearing minus device heading), haversine distance in m/km, accuracy ±m, GPS signal color (strong/fair/weak), battery level where supported, Wake Lock status |
| Mini-map | Canvas only, no map tiles: trail line, start marker (S), current position, north arrow, scale bar, north up |
| Heading | `deviceorientationabsolute` / `deviceorientation` (iOS uses a `requestPermission()` button), GPS `coords.heading` when walking, else a clear fallback message pointing to the default maps app |
| Intervals | GPS update interval 1, 5 or 10 seconds to save battery |
| Tracking | Wake Lock (`navigator.wakeLock.request('screen')`) while tracking, re-requested when the page is visible again |
| Local storage | Start point and trail saved to `localStorage` on every fix and restored on revisit; one-tap clear |
| Limits | Screen off / background pauses GPS (iOS cannot track in the background), battery use, HTTPS + permission needed, indoor accuracy drops — all shown in the page |
| Offline PWA | Installable app shell cache (`sw.js`) |

### Privacy

Location, start point and trail stay in this browser's `localStorage`. There is no server, no account, no analytics and no network call in the app code: 0 bytes leave the device.

## Structure

| File | Role |
|---|---|
| `index.html`, `styles.css` | UI, SEO meta, JSON-LD, constraints and privacy wording, one hidden ad slot |
| `app.js`, `app-core.js` | DOM wiring, geolocation, sensors, Wake Lock, battery, canvas draw, localStorage |
| `geo-core.js` | haversine, bearing, heading delta, arrow rotation, formatting, heading source choice, trail projection, scale bar, `drawMinimap(ctx, view)` |
| `compass-core.js` | session create/normalize/append, stats, throttle, storage save/load/clear |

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

- haversine, bearing, heading difference and arrow rotation unit tests
- trail projection + mini-map draw with mock positions (recorder canvas context)
- session create/append/cap, throttle, serialize/parse and localStorage restore/clear (offline revisit)
- no-network, EN-only, ad slot, PWA, SEO, privacy/terms/README checks

## Privacy · Terms

- Privacy policy: [privacy.html](./privacy.html)
- Terms of use: [terms.html](./terms.html)

Location data stays on your device. This app is a simple helper and not a safety or navigation device.

## License

MIT · [LICENSE](./LICENSE)
