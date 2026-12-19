# Back to Start Compass

Save your starting GPS point with one tap and follow an offline arrow, distance, and mini-map back to it from anywhere.

- Live: https://jjoljjol.github.io/back-to-start-compass/
- Brand: AIorSI
- Language: English
- Processing: no server, static GitHub Pages, data stays in the browser

## Features (design baseline)

| Feature | Detail |
|---|---|
| One-tap start | High-accuracy start point, then position watch |
| HUD | Rotating arrow, haversine distance, accuracy, signal |
| Mini-map | Canvas trail, start marker, north and scale bar |
| Privacy | Location stays on the device; nothing is uploaded |

> This repository is at the Phase 0 common scaffold state. App features are built in Phase 2.

## Run

No build step. Serve the folder as a static site.

```bash
python3 -m http.server 8080
# open http://localhost:8080/ in a browser
```

## Test

```bash
node --test
```

## Privacy · Terms

- Privacy policy: [privacy.html](./privacy.html)
- Terms of use: [terms.html](./terms.html)

All processing happens in your browser. Files, location, and inputs are never sent to a server.

## License

MIT · [LICENSE](./LICENSE)
