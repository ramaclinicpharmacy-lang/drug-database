# Shared PIN for IV compatibility

The location overlay includes **เข้าใช้งานด้วย PIN**. Verified, non-anonymous account holders see **ตั้งค่า PIN** in the IV navigation and can set/replace an 8–12 digit PIN or disable it. This follows the project's existing policy that all provisioned accounts are editors. No default PIN is seeded. A successful PIN grants page access only; it does not create a Supabase login or grant database writes/editor controls.

The browser sends PINs over HTTPS to `iv-access-pin`; it never receives the stored hash or salt. The server derives a PBKDF2-HMAC-SHA256 hash (600,000 iterations, fresh 128-bit salt). Settings changes require an access token verified against Supabase Auth's `/user` endpoint; anonymous sign-ins are rejected. The supplied actor ID is ignored in favor of the verified account. Atomic settings updates record the actor UUID and action in `iv_pin_audit`, without PIN/hash values in the audit trail.

The Edge Function uses only built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, server-side. Sensitive tables and the two security-invoker RPCs are inaccessible to `anon` and `authenticated`; only `service_role` can use them. There are no new packages or custom secrets. The function is deployed with `verify_jwt=false` because guest PIN entry has no Auth JWT; the handler implements PIN authentication and independently verifies Auth JWTs for settings mutations.

PIN verification is limited atomically to five attempts per client bucket and thirty attempts globally per minute, including successful attempts. The global cap still applies if an attacker spoofs/rotates the forwarded-address hint. Client bucket identifiers are keyed hashes, not stored raw IPs; stale buckets are pruned after a day. Throttled users receive HTTP 429 with Retry-After. A busy guard also prevents duplicate browser submissions.

Successful verification returns a domain-separated HMAC-signed, eight-hour page-access token, not a Supabase JWT. The browser stores only this grant in sessionStorage (with memory fallback if storage is unavailable), clears PIN inputs after requests, and checks the grant server-side on refresh and at least every five minutes while using PIN access. Expiry is checked independently on the server. Changing or disabling PIN rotates its version and invalidates previous tokens at the next check; current PIN-based pages recheck within five minutes. Account and approved-network access remain independent alternatives. Invalid/expired tokens are removed and GPS/login/PIN options remain available. Delayed responses cannot override a newer access decision.

This extends the existing page gate; existing public clinical reads and database RLS are unchanged. It is not a new database read-access boundary. Database writes still require the existing signed-in account permissions.

## Deployment order

1. Apply the reviewed SQL currently staged as `supabase/iv_access_pin.pending.sql` using the database migration tool. After success, record its actual generated version in `supabase/migrations/` and update the PR path; do not invent a migration timestamp.
2. Deploy `supabase/functions/iv-access-pin/index.ts`, `handler.mjs` and `deno.json` as the `iv-access-pin` Edge Function with `verify_jwt=false`.
3. Verify the initial setting is disabled and anonymous settings mutation is denied; no real PIN needs to be set for this check.
4. Merge/deploy the page. Sign in, open **ตั้งค่า PIN**, and choose the PIN privately in the website. Do not put it in the repository, chat or deployment logs.

At PR preparation time the SQL is staged only; the tables have not been created and the Edge Function has not been deployed. Apply the backend before merging the page. The UI fails closed if the backend is unavailable.

Validation: endpoint tests cover authorization, salted hashing, no secret disclosure, incorrect PIN, token tampering/expiry/version changes, disabling, rate limits and error handling. Synthetic PostgreSQL tests verify private role permissions, atomic settings/audit behavior, and concurrent client/global rate limits. Browser tests cover guest PIN entry, masked/cleared inputs, refresh, expiry, editor separation, settings confirmation, disabling, duplicate submission and stale responses; all earlier IV account/network/location cases remain tested. Mobile settings and entry dialogs were visually inspected.
