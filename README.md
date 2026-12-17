# Maison Aurum (Editorial Commerce in Astro 5 + Node HTTP)

Clean-room luxury editorial commerce showcase built with **Astro 5** and a zero-dependency **Node.js HTTP production server** (`server.mjs`).

## Key Engineering Features

- **Editorial Design System**: `Newsreader` + `Plus Jakarta Sans` (Google Fonts OFL) paired with obsidian, alabaster, and champagne-gold tokens.
- **Interactive Collections Catalog**: Lightweight, zero-framework client-side filtering by complication (`Chronograph`, `Tourbillon`, `Dress`, `GMT`) and case material (`18k Rose Gold`, `Grade 5 Titanium`, `Platinum 950`) with authorial geometric SVG dial artwork.
- **Privacy-First Telemetry (`aurum:journey`)**: Records anonymous navigation and filter events in `sessionStorage`, dispatches native `CustomEvent`s, and beacons to `POST /api/telemetry` with zero PII and zero cookies.
- **Production Node Server (`server.mjs`)**: Serves `dist/` with byte-range support, `Cache-Control` policies, `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy-Report-Only`, `/healthz`, and `POST /api/telemetry`.
- **Automated HTTP Tests**: `node --test` suite in `tests/server.test.mjs` verifying security headers, routes, telemetry endpoint, and traversal protection.
- **GitHub Pages Ready**: `astro.config.mjs` supports `GITHUB_PAGES_BASE` (default `/`), paired with `.github/workflows/deploy-pages.yml`.

## Local Development & Verification

```bash
npm install
npm run build
npm test
npm start
```

## License

MIT
