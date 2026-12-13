# Lighthouse

An iPhone PWA for aviation weather briefings, built on the Aviation Weather Center (AWC) Data API.

- **Airports**: decoded METAR and TAF per airport, flight category, runway wind components, pressure and density altitude, METAR history, favorites.
- **Briefing**: pick From / To / Alternate, departure time, time enroute and cruise altitude. Lighthouse pulls METARs, TAFs (at your departure and arrival times), winds and temps aloft along the route, area forecast discussions, SIGMETs / AIRMETs / G-AIRMETs / CWAs that touch the route, PIREPs and NOTAMs, then writes a plain-language rundown. **Ask Lighthouse** answers questions about that briefing using Claude.

Not an official briefing source. Always get an official briefing before flight.

## Data sources
| Product | Source |
|---|---|
| METAR, TAF, airport info, SIGMET/AIRMET, G-AIRMET, CWA, PIREP, forecast discussions | aviationweather.gov Data API (via `api/awc.js`, `api/afd.js`) |
| NWS office lookup for the forecast discussion | api.weather.gov |
| Winds and temps aloft | GFS/HRRR via Open-Meteo (`api/winds.js`). The NWS FB text winds aloft ended in Nov 2026. |
| NOTAMs | FAA NOTAM API (`api/notams.js`), needs your own FAA key |
| Q&A | Claude (`api/ask.js`), needs your own Anthropic key |

## Vercel settings (Project → Settings → Environment Variables)
| Name | Needed for | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | Ask Lighthouse | platform.claude.com → API keys |
| `APP_PASSCODE` | Keeps strangers from using your AI credits. Pick any phrase, then enter it in Briefing → AI settings on your phone. | you choose |
| `FAA_CLIENT_ID`, `FAA_CLIENT_SECRET` | NOTAMs | register an app at api.faa.gov |

After adding or changing variables, redeploy (Deployments → ⋯ → Redeploy).

## Layout
- `public/` the app (no build step). `public/js/decode.js` and `public/js/geo.js` are pure helpers with unit tests.
- `api/` Vercel serverless functions.
- `dev-server.js` local server that mimics Vercel: `npm install`, then `npm run dev`, then open http://localhost:3000
- `npm test` runs the unit tests.

## Install on iPhone
Open the Vercel URL in Safari → Share → Add to Home Screen.
