// Author:      0xWulf
// Description: Contract test for .github/workflows/release.yml: the release
//              workflow must stay tag-gated, least-privilege, SHA-pinned and
//              credential-clean; the Trivy gate must fail on fixable CRITICAL
//              and HIGH; the image must be attested; and the GitHub release
//              must be created from the CHANGELOG with SBOM + SHA256SUMS
//              assets. Run by CI (node scripts/release-workflow.test.mjs).
// Modified:    2026-11-30
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
const wf = readFileSync(`${ROOT}/.github/workflows/release.yml`, 'utf8')
const ci = readFileSync(`${ROOT}/.github/workflows/ci.yml`, 'utf8')

let pass = 0
let fail = 0
function check(name, ok, detail = '') {
  if (ok) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fail++
    console.log(`FAIL  ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`)
  }
}

// 1. only release tags (and manual dispatch) trigger it
check('triggered by tags v*.*.*', /tags:\s*\['v\*\.\*\.\*'\]/.test(wf))
check('no pull_request trigger', !/\n\s*pull_request:/.test(wf))

// 2. least privilege: top level contents: read only
check(
  'top-level permissions are contents: read',
  /^permissions:\s*\n\s*contents: read\s*$/m.test(wf),
)
const publishBlock = wf.slice(wf.indexOf('  publish:'), wf.indexOf('  release:'))
check('publish job declares environment: release', /environment: release/.test(publishBlock))
check(
  'publish job has no contents: write',
  !/contents:\s*write/.test(publishBlock),
)
check(
  'release job only writes contents',
  (() => {
    const block = wf.slice(wf.indexOf('  release:'))
    return /contents:\s*write/.test(block) && !/(pull-requests|issues|id-token|attestations):\s*write/.test(block)
  })(),
)

// 3. every uses: is pinned to a full SHA (local workflow refs like ./.github/workflows/ci.yml are fine)
const uses = [...wf.matchAll(/uses:\s*([^\s]+)\s*(?:#\s*(.+))?$/gm)]
  .map((m) => ({ ref: m[1], comment: m[2] || '' }))
  .filter((u) => !u.ref.startsWith('./'))
check('all actions pinned to full SHAs', uses.every((u) => /@[0-9a-f]{40}$/.test(u.ref)), uses)
check('every SHA pin carries a version comment', uses.every((u) => /^v?\d/.test(u.comment)), uses)

// 4. no persisted credentials anywhere
check(
  'all checkouts set persist-credentials: false',
  (wf.match(/persist-credentials:\s*false/g) || []).length ===
    (wf.match(/uses: actions\/checkout/g) || []).length,
)

// 4b. every image build refreshes the apk upgrade layer (no stale cached packages)
check(
  'every image build passes APK_REFRESH=${{ github.run_id }}',
  (wf.match(/APK_REFRESH=\$\{\{ github\.run_id \}\}/g) || []).length ===
    (wf.match(/uses: docker\/build-push-action/g) || []).length,
)

// 5. tag == package.json version
check('tag matches package.json version', /v\$pkg" != "\$TAG"/.test(wf))

// 6. Trivy gate: fixable CRITICAL and HIGH both fail
check(
  'gate checks CRITICAL and HIGH',
  /Trivy gate \(fixable CRITICAL and HIGH\)/.test(wf) &&
    /\$CRIT" -eq 0 \] && \[ "\$HIGH" -eq 0 \]/.test(wf),
)
check('trivy image itself pinned by digest', /aquasec\/trivy:[0-9.]+@sha256:[0-9a-f]{64}/.test(wf))
check(
  '.trivyignore entries carry an expiry (see .trivyignore)',
  readFileSync(`${ROOT}/.trivyignore`, 'utf8')
    .split('\n')
    .filter((l) => /^CVE-/.test(l))
    .every((l) => / exp:\d{4}-\d{2}-\d{2}/.test(l)),
)

// 7. artifact attestation of the pushed image
check(
  'attest-build-provenance step present and SHA-pinned',
  /actions\/attest-build-provenance@[0-9a-f]{40}/.test(wf),
)
check(
  'attestation subject is the docker hub image',
  /subject-name:\s*index\.docker\.io\/0xwulf\/stocky/.test(wf) &&
    /subject-digest:\s*"\$\{\{ steps\.push\.outputs\.digest \}\}"/.test(wf),
)
check('attestation pushed to the registry', /push-to-registry:\s*true/.test(wf))
check('publish job can attest (id-token + attestations)', /id-token:\s*write/.test(publishBlock) && /attestations:\s*write/.test(publishBlock))

// 8. sbom + provenance stay on the build
check('build pushes sbom: true', /sbom:\s*true/.test(wf))
check('build pushes provenance: mode=max', /provenance:\s*mode=max/.test(wf))

// 9. GitHub release job
const releaseBlock = wf.slice(wf.indexOf('  release:'))
check('release job needs publish', /needs:\s*\[tag, publish\]/.test(releaseBlock))
check('gh release create with --verify-tag', /gh release create "\$TAG" --verify-tag/.test(releaseBlock))
check('release title is Stocky <ver>', /--title "Stocky \$ver"/.test(releaseBlock))
check('notes come from the CHANGELOG', /CHANGELOG\.md/.test(releaseBlock) && /awk/.test(releaseBlock))
check('notes must be non-empty', /no non-empty section for/.test(releaseBlock))
check('SBOM asset extracted with imagetools', /imagetools inspect .*--format '{{json \.SBOM}}'/.test(releaseBlock))
check('SHA256SUMS asset', /sha256sum "stocky-\$ver-sbom\.spdx\.json" > SHA256SUMS/.test(releaseBlock))

// 10. both pushed architectures are scanned before Docker Hub (A5-9)
check(
  'amd64 and arm64 are both built for the scan',
  /name: Build amd64 for the scan/.test(wf) && /name: Build arm64 for the scan/.test(wf),
)
check('scan builds match the push build (pull: true)', (wf.match(/pull: true/g) || []).length >= 3)
check('Trivy scans both archs and the gate sums them', /trivy stocky:scan-arm64/.test(wf) && /fixable-arm64\.json/.test(wf))

// 11. CI runs this contract test
check('CI runs the contract test', /node scripts\/release-workflow\.test\.mjs/.test(ci))

console.log(`release-workflow contract: passed: ${pass}  failed: ${fail}`)
process.exit(fail ? 1 : 0)
