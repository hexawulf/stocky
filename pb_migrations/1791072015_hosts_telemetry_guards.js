/// <reference path="../pb_data/types.d.ts" />

// Security audit AUTHZ-002: the hosts telemetry fields (machineIdHash,
// lastSeenAt, lastCollector, specs, smartSummary, driftCount) are written by
// the ingest and drift routes, but the records API let any signed-in owner
// set them directly, contradicting migration 2011's "protected" comment
// (spare/nameKey/matchKeys/discoveryIgnored have :isset guards; these did
// not). This migration adds the same guards to the hosts create and update
// rules. The app never writes these fields through the records API, and the
// server-side routes bypass API rules, so no behaviour changes.
migrate(
  (app) => {
    const hosts = app.findCollectionByNameOrId('hosts')
    const telemetry = [
      'machineIdHash',
      'lastSeenAt',
      'lastCollector',
      'specs',
      'smartSummary',
      'driftCount',
    ]
    const guards = telemetry.map((f) => `@request.body.${f}:isset = false`).join(' && ')
    hosts.createRule =
      '@request.auth.id != "" && @request.body.user = @request.auth.id' +
      ' && @request.body.key:isset = false && @request.body.referenced:isset = false' +
      ' && @request.body.site.user = @request.auth.id && @request.body.site.kind = "site"' +
      ' && ' +
      guards
    hosts.updateRule =
      '@request.auth.id != "" && user = @request.auth.id' +
      ' && @request.body.user:isset = false && @request.body.key:isset = false' +
      ' && @request.body.referenced:isset = false' +
      ' && (@request.body.site:isset = false || (@request.body.site.user = @request.auth.id && @request.body.site.kind = "site"))' +
      ' && ' +
      guards
    app.save(hosts)
  },
  (app) => {
    const hosts = app.findCollectionByNameOrId('hosts')
    hosts.createRule =
      '@request.auth.id != "" && @request.body.user = @request.auth.id' +
      ' && @request.body.key:isset = false && @request.body.referenced:isset = false' +
      ' && @request.body.site.user = @request.auth.id && @request.body.site.kind = "site"'
    hosts.updateRule =
      '@request.auth.id != "" && user = @request.auth.id' +
      ' && @request.body.user:isset = false && @request.body.key:isset = false' +
      ' && @request.body.referenced:isset = false' +
      ' && (@request.body.site:isset = false || (@request.body.site.user = @request.auth.id && @request.body.site.kind = "site"))'
    app.save(hosts)
  },
)
