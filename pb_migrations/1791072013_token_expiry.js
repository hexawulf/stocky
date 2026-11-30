/// <reference path="../pb_data/types.d.ts" />

// ingest_tokens.expiresAt (security audit CRYPTO-002): tokens used to live
// forever, although spec §13.3.4 requires token expiry. New tokens get a
// default 90-day expiry from pb_hooks/tokens.pb.js; ingest rejects expired
// tokens. Existing active tokens are backfilled with a 180-day grace period
// so long-lived automation (the nightly fleet collect) keeps working while
// it rotates to the expiry-aware flow; revoked tokens stay empty.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ingest_tokens')
    col.fields.add(new TextField({ name: 'expiresAt', max: 40, required: false }))
    app.save(col)

    const grace = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString()
    const active = app.findRecordsByFilter('ingest_tokens', 'revoked = false', '', 0, 0, {})
    for (const t of active) {
      if (t.getString('expiresAt')) continue
      t.set('expiresAt', grace)
      app.saveNoValidate(t)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('ingest_tokens')
    col.fields.removeByName('expiresAt')
    app.save(col)
  },
)
