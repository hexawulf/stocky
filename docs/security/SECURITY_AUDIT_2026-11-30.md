# Security Audit — Stocky — 2026-11-30

Audited commit: `03466ecf0f8cbb088910cd786d028f0aba4b4676` (main, 2026-11-24). All fixes in this PR.

## 1. Executive summary

Overall risk: **medium**, trending low after this PR. Stocky's server side is in good shape: every
PocketBase collection rule is per-user, movement transactions run inside `runInTransaction` with fresh
stock reads, ingest tokens are 42-char random and stored SHA-256-hashed with constant-time comparison, and
the fleet snapshot validator is strict (size/item caps, kind whitelists, control-character stripping).
The swarm found no critical issues and no IDOR. The two real gaps were operational: PocketBase's request
rate limits ship **disabled** and nothing enabled them (unlimited sign-in guessing, AUTHN-001, high), and
the Docker image **could not be built from main at all** because `scripts/check-robots.mjs` is never
copied into the build (CONTAINERS-001) — CI never builds an image, so this had gone unnoticed since #9.

**Manual actions required (cannot be done in code):**

- **Rotate the production ingest token before 2027-05-29.** Migration 1791072013 gives existing active
  tokens a 180-day expiry; the nightly fleet collect will start getting `401 expired_token` after that.
- **Move the Docker Hub secrets from repo level into a `release` environment** (CICD-005), then add the
  `protect-main` ruleset with the final CI job names as required checks (CICD-006), and enable Dependabot
  alerts + private vulnerability reporting.

**Post-audit update (2026-11-30, after the 1.3.0 release).** The counts in the table below are as
audited and are not changed. Since then:

- **CICD-004** (Trivy gate lets fixable HIGH through) and **DEPS-001** (Vue release candidate) were fixed
  in the 1.3.0 release PR (#13): the release gate now fails on fixable CRITICAL **and** HIGH for both
  architectures, and Vue is on the stable 3.5 line.
- **CICD-005** is done: the Docker Hub secrets live only in the `release` environment (deployments limited
  to `main` and `v*.*.*` tags); the repo-level copies were deleted.
- **CICD-006** (ruleset part) is done: `protect-main` requires `Test` and `Trivy image scan (amd64)`, and a
  `protect-release-tags` ruleset covers `v*` tags. Dependabot alerts, Dependabot security updates and
  private vulnerability reporting are on.
- Still open by design: CICD-001 (accepted residual), AUTHN-002, AUTHZ-004, DEPS-002 and the info items.
  The ingest-token rotation before 2027-05-29 remains a manual action.

Findings by severity (found → confirmed → fixed in this PR / deferred):

| Severity | Found | Confirmed | Fixed | Deferred / report-only |
|---|---|---|---|---|
| Critical | 0 | 0 | 0 | 0 |
| High | 2 | 1 | 1 (AUTHN-001) | 0 |
| Medium | 8 | 8 | 4 | 4 (CICD-001*, CICD-004, CICD-005, DEPS-001) |
| Low | 17 | 16 | 13 | 3 (AUTHN-002, AUTHZ-004, DEPS-002) + CICD-006 ruleset part* |
| Info | 13 | 10 | 5 | 5 |
| **Total** | **40** | **35** | **23** | **12** |

\* partially fixed: see the finding. One "high" (CICD-001) was downgraded to medium on verification
(claude-code-action gates issue/comment triggers to users with write access), and WEB-004 was downgraded
low → info (the live origin sends `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'`).

Top 3 risks in plain language:
1. Anyone could try passwords all day — no rate limit was enabled anywhere (fixed: migration 2012).
2. A leaked "single site" ingest token could update telemetry and open drift for any host in the fleet,
   and tokens never expired (fixed: scope enforcement + expiry).
3. The release pipeline had drifted: the image could not build from main, and the published Trivy gate
   lets fixable HIGH vulnerabilities through (build fixed here; the HIGH gate is tightened in the
   release PR, as planned).

## 2. Scope & method

- Commit audited: `03466ecf` (main). Branch: `security/audit-2026-11-30` (this PR).
- Layers covered (swarm, parallel agents, one per layer): secrets, dependencies, authentication,
  authorization, injection, web/client, API surface, cryptography/business logic, containers/infrastructure,
  CI/CD. LLM features: skipped, none exist. The repo was prepared from a private mirror, so **all git
  history** (44 commits, every historical blob) was scanned for credentials — clean.
- Independent verification: a second agent re-verified every finding against the code and merged 9
  duplicates into 4 root causes (token scope ×3, ingest limiter ×2, localStorage token ×2, dashboard
  reachability ×2). 33 confirmed, 2 downgraded, 0 rejected.
- Deployment context (generic, repo-safe): single container behind a reverse proxy with TLS and an
  enforced CSP at a public origin; the PocketBase dashboard `/_/` and the superusers API are 403'd at the
  proxy; the container port is reachable on the LAN; a nightly cron pushes fleet snapshots with a
  long-lived ingest token; production data is real inventory (never touched by the audit).
- Tools: manual review + `npm audit`; no native gitleaks/semgrep/actionlint on the audit host — history
  scanning was done with `git cat-file --batch-all-objects` over every blob, and workflows were reviewed
  by hand. Trivy ran against a locally built image with the same image digest and flags as `release.yml`.
- Limitations: static analysis (plus the repo's own test suites run on throwaway PocketBase instances);
  PocketBase binary internals are out of scope; production `pb_data` settings could not be read (if
  rate limits had been enabled by hand in the dashboard, AUTHN-001 would be partially mitigated in prod —
  nothing in the repo or docs does this).

## 3. Architecture & trust boundaries

PocketBase 0.40.6 (API + rules + custom JSVM routes in `pb_hooks/`) serves the built Vue 3 SPA
same-origin. Trust boundaries: (1) the public origin, behind a TLS-terminating reverse proxy with an
enforced CSP; (2) unauthenticated custom routes — `POST /api/stocky/ingest` (bearer token) and the
PocketBase auth endpoints; (3) the authenticated per-user records API, constrained by collection rules;
(4) server-only code (pb_hooks) and the LAN-reachable container port (dashboard admin).

## 4. Findings

Every confirmed finding appears below with its status. Exploit detail for unfixed findings is kept
intentionally brief (public repo).

### High

**[HIGH] AUTHN-001 — No rate limiting on password sign-in or password-reset requests.**
`pb_migrations/1791072001_users.js` (absence); PocketBase 0.40.6 ships `rateLimits.enabled = false`.
An unauthenticated attacker can guess passwords without limit; the SPA's 429 handler answers a throttle
that never fires. CWE-307.
**Fix:** migration `1791072012` enables rate limits — `*:auth` 10/min, `*:requestPasswordReset` 5/min,
plus PocketBase's frozen defaults (`*:create` 20/5 min, `/api/batch` 3/s, `/api/` 300/10 s). Superuser-authed
requests are exempt (PocketBase behavior). Regression: `scripts/test-ratelimits.sh` (429 after the Nth
attempt; authed superuser traffic unaffected), registered in `scripts/test-api.sh`.
**Status: Fixed in 1992b2f.**

### Medium

**[MED] API-001 — Ingest rate limit counted retained rows, not requests.**
`pb_hooks/ingest.pb.js:61-79`: the 60/hour check counted `pending_snapshots` rows, but retention keeps ~10
clean rows per host, so the threshold was unreachable; the route did full snapshot parsing and
transactional writes per request. CWE-770.
**Status: Fixed in 37237a5** — in-memory 60 requests/hour bucket per token record (in `lib/stocky.js`;
JSVM route callbacks do not share file scope). Regression: `test-discovery.mjs` (61st request in an hour
→ 429 even with invalid snapshots).

**[MED] CONTAINERS-001 — The Docker image cannot be built from main.**
`npm run build` runs `scripts/check-robots.mjs` (added in #9), but the web stage never COPYs `scripts/`
and `.dockerignore` excludes it: `MODULE_NOT_FOUND /app/scripts/check-robots.mjs`. CI never builds an
image, so release builds from current main would fail. CWE-494.
**Status: Fixed in 0e49fb3** — `COPY scripts/check-robots.mjs scripts/` + `.dockerignore`
`!scripts/check-robots.mjs`. Verified by a full local `docker build` (evidence a1-01-docker-build.log).
The release PR adds a PR image-scan job that builds the image in CI, so this cannot drift silently again.

**[MED] CICD-002 / CICD-003 — claude.yml: persisted write token + floating action tags.**
The Claude Code job has `contents/issues/pull-requests: write`, its checkout persisted the job token in
`.git/config` (a prompt-injected instruction becomes a `git push`), and it floated on `@v7`/`@v1` while
every other workflow pins full SHAs. CWE-284.
**Status: Fixed in ad773db** — `persist-credentials: false`, both actions pinned to full commit SHAs
(`claude-code-action` v1 tag → `4411a9e9`). This edits `claude.yml`, allowed only to fix these confirmed
findings, and flagged for the reviewer.

**[MED] CICD-001 — claude.yml trigger surface (downgraded from high).**
Any issue/comment containing "@claude" drives a write-capable agent. Verified mitigation: current
`claude-code-action` releases gate issue/PR/comment triggers to users with **write access**, so a
stranger cannot drive it directly; the gating guarantee lived in an unpinned floating tag (now pinned,
see CICD-003).
**Status: Deferred (residual accepted)** — maintainer-triggered prompt injection into a write-capable
agent remains possible by design; recommend a future change to drop unneeded permissions or gate the
trigger to a label.

**[MED] CICD-004 — Release Trivy gate blocks only fixable CRITICAL.**
Fixable HIGH vulnerabilities publish to Docker Hub. CWE-1104.
**Status: Deferred to the release PR** — the runbook's release PR tightens the gate to fixable HIGH as
part of the release-workflow rework (with `.trivyignore` + reason + expiry for PocketBase-binary-only
HIGHs). Listed here so the counts reconcile.

**[MED] CICD-005 — Docker Hub credentials are repo-level secrets.**
CWE-799.
**Status: Manual action** — move `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` into a protected `release`
environment (the publish job already keeps reading repo-level secrets; settings changes are out of scope
for code).

**[MED] DEPS-001 — Production dependency on a Vue release candidate with a floating prerelease range.**
`vue ^3.6.0-rc.0` and the compiler overrides; the lockfile already drifted to rc.9 via Dependabot.
CWE-1104.
**Status: Deferred to the release PR** — the runbook's release PR moves Vue off the RC (or to the newest
RC with a CHANGELOG note) as its own commit.

### Low

**[LOW] API-002 — 'site' token scope never enforced (merged with AUTHZ-001, CRYPTO-001).**
A site-scoped token matched hosts across the whole fleet (`machineIdHash`/hostname over all user hosts);
only `single_host` was pinned. CWE-863.
**Status: Fixed in 45c5980** — ingest fails closed with `site_mismatch` when the resolved host is
outside the token's site; auto-registration was already site-bound. Regression in `test-discovery.mjs`.

**[LOW] API-003 — No audit trail for token events; tokens deletable via the records API.**
`ingest_tokens.deleteRule: own` let a session silently erase a token record. CWE-778.
**Status: Fixed in 27a2dc5** — migration `1791072014` sets `deleteRule: null` (revoke route only),
and token create/revoke/use emit structured stdout audit lines (prefix only, never the token).

**[LOW] CRYPTO-002 — Ingest tokens never expire (spec §13.3.4 requires expiry).**
CWE-613.
**Status: Fixed in c63d8bd** — migration `1791072013` adds `expiresAt`; new tokens default to 90 days
(`expiresDays` 1–365 accepted); ingest rejects expired tokens; the UI shows the date; existing active
tokens get a 180-day grace (see the manual action above).

**[LOW] AUTHZ-002 — Hosts telemetry fields client-writable.**
`machineIdHash`, `lastSeenAt`, `lastCollector`, `specs`, `smartSummary`, `driftCount` lacked the
`:isset = false` guards that protect `spare`/`nameKey`/`matchKeys`. CWE-915.
**Status: Fixed in 48cf8af** — migration `1791072015` adds the guards to the hosts create/update rules
(server-side ingest/drift writes bypass rules). Regression in `test-rules.sh` (note: PocketBase reports
update-rule rejections as 404, matching the existing suite's convention).

**[LOW] CONTAINERS-002 — PocketBase binary verified only against a same-origin checksum.**
`checksums.txt` is fetched from the same release as the zip: corruption protection, not tamper
protection. CWE-494.
**Status: Fixed in 0e49fb3** — both per-arch zip digests are pinned in the Dockerfile and verified in
addition to `checksums.txt` (bump together with `PB_VERSION`).

**[LOW] CONTAINERS-004 — No container runtime hardening.**
CWE-250.
**Status: Fixed in ecb37ff** — the compose template drops all capabilities, sets
`no-new-privileges:true` and `pids_limit: 100` (the app needs no capabilities: unprivileged port,
non-root uid 1000).

**[LOW] CONTAINERS-005 — X-Forwarded-For trust vs direct port reachability.**
Rate-limit and audit IP spoofing is possible when the container port is reached directly, bypassing the
proxy. CWE-348.
**Status: Documented (bbfa61a)** — deploy docs now state the port must stay loopback/trusted-LAN only.
The compose template already binds loopback. (The reverse proxy config itself is out of scope.)

**[LOW] CICD-006 — No CODEOWNERS; branch protection unverifiable from the clone.**
**Status: Fixed in f2b7e79** (`.github/CODEOWNERS`: `* @hexawulf`). The ruleset itself is a settings
change: **manual action** (see §1).

**[LOW] DEPS-002 — npm overrides force major bumps beyond consumer ranges.**
Tested: removing the `glob`/`minimatch`/`source-map-js` overrides brings back `glob` 13.0.7
(GHSA-3g3m-2fjr-6pw4) and `minimatch` 10.2.6 (GHSA-g3hv-75wg-m249) and 5 moderate audit findings.
**Status: Deferred** — the overrides are load-bearing security pins, not cruft; keep them and revisit
when consumers catch up.

**[LOW] DEPS-003 — No install-script suppression.**
CWE-1104.
**Status: Fixed in 07b8a17** — `.npmrc` `ignore-scripts=true`; `npm ci`, `npm run build` and `npm test`
all verified green with it (the tree has zero install scripts).

**[LOW] INJECTION-001 — stocky-fleet-pull.sh builds the SSH command from unvalidated hosts.conf values.**
CWE-78. The flags, names and exit codes are unchanged (cron contract); the values are now validated
against a conservative allowlist and quoted.
**Status: Fixed in ec6b0c6.** `tools/test-collect.sh` passes unchanged (53/0).

**[LOW] INJECTION-002 — stocky-collect.sh -o used a predictable temp file (`$out.tmp.$$`).**
CWE-377.
**Status: Fixed in d166bd0** — `mktemp`, same atomic-move behavior and permissions.

**[LOW] SECRETS-001 — .gitignore missed extension-less key files and generic token/keystore files.**
CWE-778.
**Status: Fixed in 5593ea1.**

**[LOW] WEB-001 — Fleet Markdown export interpolated stored strings unescaped.**
Host/site labels and CPU/GPU model strings went into a `.md` file designed for sharing with zero
escaping (markdown/HTML injection downstream). CWE-79.
**Status: Fixed in 912e95e** — `escapeMd()` (backslash escapes + `& < >` defanging) on every
interpolated stored value; hostile-string Vitest coverage.

**[LOW] AUTHN-002 — Auth token + user record in localStorage (SDK default store).**
CWE-522. 5-day token, stealable by any future XSS; the enforced CSP (no `unsafe-eval`, `script-src
'self'`) is the current mitigation and no XSS vector was found.
**Status: Deferred (conscious trade-off)** — switching to `sessionStorage`/in-memory re-auth or shorter
`authToken` durations is an auth-design change beyond this audit's scope; recommend revisiting with the
next auth work.

**[LOW] AUTHZ-004 — Dashboard and superusers API blocked only at the proxy.**
The app serves `/_/` and `/api/collections/_superusers/` on its port; the proxy 403s them publicly, but
the LAN port is the operator's only dashboard access path, so an app-level block would remove admin
access entirely.
**Status: Deferred (by design)** — keep the container port on loopback/trusted LAN only (documented in
deploy docs, bbfa61a); an app-level toggle can be added later if admin access moves to a tunnel.

### Info

- **AUTHN-003** — auth settings are implicit PocketBase defaults (min password length 8, no
  verification/MFA/OAuth2, AppURL default). Recommendation: pin them in a migration when auth work
  happens (password-reset SMTP is dormant). *Report only.*
- **API-004** — non-`fail()` route errors escape `respond()` raw to PocketBase's default handler.
  Recommendation: catch-all with a generic 500 + server-side detail. *Report only.*
- **AUTHZ-003** — the full access matrix was verified as part of the audit: every collection rule is
  per-user, `users` is dashboard-only CUD, `movements`/`imports`/`units` are server-written, all custom
  routes use `findOwned`/bound `{:uid}` filters, and the SPA router guards match the server. No IDOR.
  *Positive observation (kept as evidence in the audit workspace).*
- **CICD-007** — claude-code-review.yml is well-guarded (forks/drafts skipped, `permissions: {}`,
  SHA-pinned, read-only allowlist); bounded prompt-injection residual remains. *Report only.*
- **CONTAINERS-006** — OCI version/revision labels default to `dev`/`unknown` for out-of-workflow
  builds (the released images are correctly labeled — verified against the registry). *Documented
  (bbfa61a): always deploy the released image.*
- **DEPS-004** — no npm audit gate in CI. **Fixed in a4f48d4** (`npm audit --omit=dev --audit-level=high`
  step in CI).
- **INJECTION-003** — `--print-cron`/`--print-systemd` embedded unquoted URLs/paths. **Fixed in
  922156f.**
- **WEB-003** — the `v-html` SVG export is XSS-safe today (`escXml` on every user-controlled value,
  attribute contexts included). **Fixed in 2ff3702** as a regression test pinning the escaping against
  hostile input.
- **WEB-004** (downgraded low→info) — no app-level frame protection; the live origin already sends
  `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'` (verified verbatim), and the headerless LAN
  port is trusted-network only. *Report only.*
- **WEB-005** — no CSV export exists (SVG/PNG/Markdown/JSON only), so formula injection does not apply
  today. **Documented (bbfa61a):** any future CSV writer must prefix `= + - @` cells with `'`.

## 5. Route / endpoint access matrix

| Method | Path | Auth required | Authorization check | Notes |
|---|---|---|---|---|
| GET | `/api/health` | no | — | healthcheck |
| * | `/` and app paths | session (SPA) | per-user rules | static, no-cache |
| GET | `/assets/*`, `/tools/stocky-collect.sh(.sha256)` | no | — | traversal-guarded, immutable cache |
| POST | `/api/collections/users/auth-with-password` | no | — | rate-limited 10/min (this PR) |
| POST | `/api/collections/users/request-password-reset` | no | — | rate-limited 5/min (this PR), 204 either way |
| * | `/api/collections/<user collections>` | user token | `user = @request.auth.id` + field guards | movements/imports/units server-written only |
| POST | `/api/stocky/ingest` | bearer ingest token | hashed token + revoked/expiry checks, 60 req/h/token (this PR) | size-capped, strict snapshot validation |
| POST | `/api/stocky/tokens`, `/tokens/{id}/revoke` | user | `requireAuth('users')`, ownership | audit-logged (this PR) |
| POST | `/api/stocky/movements(/{id}/undo)` | user | `requireAuth('users')`, transaction | |
| POST | `/api/stocky/seed`, `/api/stocky/demo-fleet` | user | `requireAuth('users')` | demo-fleet only on empty accounts |
| POST | `/api/stocky/parts/{id}/recalculate` | user | `findOwned` | |
| POST | `/api/stocky/drift/{id}/apply|dismiss` | user | `findOwned`, fresh previewHash | |
| * | `/_/`, `/api/collections/_superusers/` | superuser | proxy 403s publicly | LAN-only admin path (deferred by design) |

## 6. Dependency summary

`npm audit --omit=dev`: **0 vulnerabilities** (re-verified on this branch). No vulnerable packages to
upgrade. PocketBase stays pinned at 0.40.6; the only image-level finding is
`golang.org/x/net v0.61.0 → 0.62.0 CVE-2026-78661 (HIGH, fixable)` inside the PocketBase binary, which
only a newer PocketBase can fix — the release PR's tightened gate handles it via `.trivyignore` with a
reason and an expiry. Vue's RC pin is handled in the release PR (DEPS-001).

## 7. Positive observations (do not remove)

- Ingest tokens: `$security.randomString(42)` (crypto/rand), SHA-256-hashed at rest, constant-time
  compare, plaintext returned once, refused on argv in the collectors.
- Every filter/query uses bound `{:params}`; no string-concatenated filters anywhere.
- Movements: single `runInTransaction`, fresh stock reads, negative-write invariant, replay-guarded undo.
- `validateSnapshot`: size/item caps, kind whitelists, per-field truncation, control-character stripping.
- No secrets in git history; secrets only via `${{ secrets.* }}` in workflows; `.env*` gitignored and
  dockerignored.
- Dashboard-thwarting defaults in the container: non-root uid 1000, `--automigrate=false --dev=false`,
  healthcheck on `/api/health`, `apk upgrade`, multi-stage build with a sha256-verified binary.

## 8. Recommendations beyond this PR

1. Pin auth options (password policy, AppURL) in a migration when auth work happens (AUTHN-003).
2. Catch-all error handling in `respond()` (API-004).
3. Revisit the localStorage auth store vs cookie/short-token design (AUTHN-002).
4. Consider a `pull_request_target`-free, label-gated trigger for the Claude workflows (CICD-001).
5. Keep the container port off untrusted networks permanently (AUTHZ-004, CONTAINERS-005).

## 9. Out-of-scope observations

- The reverse proxy config (enforced CSP, `/_/` 403s) is not in this repo; the live headers were recorded
  read-only during the audit and match the documented deployment.
- The running production container was found to be a **locally built** image tagged `1.2.0` (created
  2026-11-24, no repo digests, `version=dev` labels), not the released registry artifact (whose labels
  are correct). The upcoming release deploys the pulled, attested image and fixes this drift.

## Appendix A — Rejected findings

None (0 of 40 raw findings were rejected as false positives; 9 were merged into 4 root causes and 2 were
downgraded with reasons).

## Appendix B — Raw tool output summary

Kept in the audit workspace outside the repo: per-layer findings JSON, the verifier's merged+verdict
JSON, local Trivy scan (0 fixable CRITICAL / 1 fixable HIGH, `golang.org/x/net`), `npm audit` outputs,
live header capture, and the before/after screenshot logs.
