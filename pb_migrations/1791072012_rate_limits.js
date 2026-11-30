/// <reference path="../pb_data/types.d.ts" />

// Enable PocketBase's request rate limits. They ship disabled by default
// (core/settings_model.go: RateLimits.Enabled = false), and Stocky is served
// at a public origin, so without this migration password sign-in and the
// password-reset request endpoint accept unlimited guesses from one address.
//
// The non-auth rules freeze PocketBase's own defaults so behaviour stays
// predictable; the auth rules are the brute-force protection from the
// security audit (AUTHN-001 in docs/security/SECURITY_AUDIT_2026-11-30.md).
// Superuser-authenticated requests are never rate limited by PocketBase.
migrate(
  (app) => {
    const settings = app.settings()
    settings.rateLimits.enabled = true
    settings.rateLimits.rules = [
      { label: '*:auth', maxRequests: 10, duration: 60 },
      { label: '*:requestPasswordReset', maxRequests: 5, duration: 60 },
      { label: '*:create', maxRequests: 20, duration: 5 },
      { label: '/api/batch', maxRequests: 3, duration: 1 },
      { label: '/api/', maxRequests: 300, duration: 10 },
    ]
    app.save(settings)
  },
  (app) => {
    const settings = app.settings()
    settings.rateLimits.enabled = false
    app.save(settings)
  },
)
