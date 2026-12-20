# Luma

Phase 1 development build. Open http://127.0.0.1:4182/ on this computer. To restart, double-click Start Luma.cmd with Node 24 installed. Always use the same browser profile and origin to retain records. Clearing browser storage loses the journal.

## Run and check

- Run npm ci if dependencies are missing. Run npm test and npm run build, then npm run preview -- --host 127.0.0.1 --port 4182 --strictPort. The build step adds the offline asset list. A development server alone does not precache assets.
- The app stores records, revisions and forecasts in IndexedDB. Use synthetic information until clinical and device checks are complete. Records do not sync between devices.
- The existing .env.local selects an isolated Convex development deployment and provides public browser configuration. The private VAPID key stays in Convex. Never commit .env.local or copy private keys into VITE_ variables. A fresh checkout without configuration still supports local tracking.
- To recreate the scheduler separately, initialize a fresh project with npx convex dev --once, generate a Web Push VAPID pair using the web-push package, and set VAPID_PUBLIC and VAPID_PRIVATE in that project's dashboard. Match VITE_CONVEX_URL and VITE_VAPID_PUBLIC in .env.local and rebuild.

## Reminder checks

Use the bell to enable alerts, schedule a 30-second test and close Luma, and configure schedules. Product timing starts at actual application. The three-day lead applies when a future estimate is available. Sleep checks schedule one week ahead on app use. Reopen after travel or reconnecting. Changes made offline may leave earlier notifications scheduled until sync. Product limits are independent of snoozing. Disabling push or pausing product alerts also stops limit notices. Always use an independent alarm for essential timing.

The Vercel production build uses the production Convex scheduler. A physical phone needs a trusted HTTPS origin. On iPhone add the site to the Home Screen, launch from there and enable notifications. Platform actions may fall back to opening Luma. Test closed, locked, offline, revoked permission, expired subscription, Focus and power-saving states before pilot use.

## Scope

This is a planning tool. Dates use a recent median and uncertainty range with exclusions, not a clinically calibrated probability. No prediction of ovulation or contraception. Review product labels, timing rules, care wording, device access controls, abuse prevention and delivery monitoring before broader use. No wearable, voice, sensor or clinician report integration. See Companion.html for the product specification.

