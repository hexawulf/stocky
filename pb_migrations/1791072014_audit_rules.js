/// <reference path="../pb_data/types.d.ts" />

// Security audit API-003: ingest_tokens had deleteRule: own, so a session
// could silently erase a token record (its hash, scope and revocation flag)
// through the records API, leaving no trace. Deletion is now server-only:
// tokens are revoked via POST /api/stocky/tokens/{id}/revoke (which logs),
// and the cascade delete from users_delete.pb.js is unaffected (hooks and
// superusers bypass API rules).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ingest_tokens')
    col.deleteRule = null
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('ingest_tokens')
    col.deleteRule = 'user = @request.auth.id'
    app.save(col)
  },
)
