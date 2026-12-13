# Lighthouse

An iPhone PWA for aviation weather briefings, built on the Aviation Weather Center Data API.

- **Airports**: decoded METAR and TAF per airport, flight category, runway wind components, density altitude, favorites.
- **Briefing** (in progress): METAR/TAF, winds and temps aloft, area forecast discussions, SIGMETs/AIRMETs, NOTAMs, plain-language rundown and a Claude-powered Q&A.

## Layout
- `public/` static app (no build step). `public/js/decode.js` holds the pure decoding helpers.
- `api/awc.js` Vercel serverless proxy for aviationweather.gov (AWC sends no CORS headers).
- `dev-server.js` local server that mimics Vercel: `npm run dev` then open http://localhost:3000
- `npm test` runs the decoder unit tests.

## Deploy (Vercel)
1. Import this GitHub repo at vercel.com/new (framework preset: Other, no build command, output dir `public`).
2. Later, for the briefing: add `ANTHROPIC_API_KEY`, `FAA_CLIENT_ID`, `FAA_CLIENT_SECRET` under Project → Settings → Environment Variables.

## Install on iPhone
Open the Vercel URL in Safari → Share → Add to Home Screen.

Not an official briefing source. Always get an official briefing before flight.
