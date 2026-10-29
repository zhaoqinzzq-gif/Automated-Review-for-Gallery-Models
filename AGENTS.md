# Local control privacy and Garden release invariant

The human user explicitly requires the private local-control page and timing history to NEVER be deployed to Garden, in any future update. It is for their own local review only.

- `local-only/`, `localControlPlugin.ts`, `src/localControl.d.ts`, and `data/local-control/` are local development tooling/data. Never copy them to a Garden stage, installer, public asset directory, or deployment archive. Do not add a Garden link to `/__local-control` or expose its API.
- The dev Vite plugin serves the page/API only on loopback with same-origin validation. Production builds resolve the timing adapter to a no-op and fail if private code appears. Preserve these guards; do not switch to dynamic public routes or include private modules to fix a build.
- Before any publish, run `node scripts/assert-public-release.mjs <exact-stage-directory>` after staging. Upload only the reviewed prebuilt public dist, existing Garden server/provider, release metadata, and explicitly approved installer payloads. Do NOT run `garden deploy` against this whole source checkout.
- Never upload .env, credentials, user models/evaluations, timing journals, logs or .verification. Keep local timing history append-only; re-evaluation adds a new run, and clearing ordinary evaluations must not clear timing history.
- The owner has only requested timing local Demo tasks. Do not add reporting of other users' Garden activity.
