/// <reference path="../pb_data/types.d.ts" />

// Security audit AUTHZ-002: the hosts telemetry fields (machineIdHash,
// lastSeenAt, lastCollector, specs, smartSummary, driftCount) are written by
// the ingest and drift routes, but the records API let any signed-in owner
// set them directly, contradicting migration 2011's "protected" comment
// (spare/nameKey/matchKeys/discoveryIgnored have :isset guards; these did
// not). This migration APPENDS the same style of guards to the current
// hosts create and update rules - appending, like migration 1791072009,
// keeps any guard added by earlier migrations intact. The app never writes
// these fields through the records API, and the server-side routes bypass
// API rules, so no behaviour changes.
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
    const guards =
      ' && ' + telemetry.map((f) => `@request.body.${f}:isset = false`).join(' && ')
    hosts.createRule += guards
    hosts.updateRule += guards
    app.save(hosts)
  },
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
    const guards =
      ' && ' + telemetry.map((f) => `@request.body.${f}:isset = false`).join(' && ')
    hosts.createRule = hosts.createRule.replace(guards, '')
    hosts.updateRule = hosts.updateRule.replace(guards, '')
    app.save(hosts)
  },
)
