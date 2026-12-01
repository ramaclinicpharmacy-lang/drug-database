# IV compatibility network access

Access is checked in this order:

1. A verified, non-anonymous Supabase account can enter from any location and retains existing editor rights.
2. A guest whose request reaches Vercel with public IPv4 **202.28.179.24** can enter without browser location permission. This does not grant an account, token, or editor access.
3. Other guests use a fresh browser location estimate with `enableHighAccuracy: false`, a 30-second timeout and no cached position. This allows the browser to choose available location sources without requesting high accuracy; it does not force a particular provider or guarantee success on LAN. The existing 2 km distance limit is unchanged. Login remains available if location cannot be obtained.

`api/iv-network-access.js` is a zero-dependency Vercel Node.js function at `/api/iv-network-access`. It checks the single `x-vercel-forwarded-for` value supplied by Vercel, and only trusts it when `VERCEL=1`. It matches the exact approved IPv4 (including its IPv4-mapped IPv6 representation); adjacent addresses and address chains are denied. It never accepts an IP from a query, body, `x-forwarded-for`, `x-real-ip`, or `cf-connecting-ip` fallback.

References: [Vercel request headers](https://vercel.com/docs/headers/request-headers), [Node.js functions](https://vercel.com/docs/functions/runtimes/node-js).

The response contains only `{ "allowed": true/false }`, is not cached by browsers or CDNs, and does not return or log the visitor IP. The browser requests the same-origin endpoint without credentials and waits at most four seconds. Missing endpoints, network errors, invalid JSON, unexpected values, or timeouts preserve the GPS/login fallback. Access epochs prevent a delayed approval from replacing a newer access decision.

This extends the existing page access flow; it does not change database RLS or protect clinical data endpoints that were already publicly readable. Authenticated accounts remain the only editors under the existing project policy.

Deployment requires Vercel Functions. On a static-only host the endpoint is unavailable and GPS/login still works. No database migration, secret, environment-variable setup, or new npm dependency is required on the normal Vercel deployment with its standard `VERCEL` system variable. A reverse proxy or different egress route may cause Vercel to see another public IP. All visitors sharing the approved public egress IP qualify, not only one workstation or private subnet. If that public IP changes, update the exact allowlist after confirming the replacement.

Validation uses synthetic request headers and mocked browser responses, never production clinical writes. After deployment, test from the actual LAN with GPS denied and no signed-in account, then from an unapproved network; confirm the approved LAN opens the page without exposing editor controls. The development workspace cannot originate traffic from the hospital's public IP, so actual LAN behavior must be verified there.
