# Releasing aeorank-cli

`aeorank-cli` is published to npm by [`.github/workflows/release-cli.yml`](.github/workflows/release-cli.yml)
when a `cli-vX.Y.Z` tag is pushed. Nothing else publishes it.

## Tag policy

- **`cli-vX.Y.Z` is the only release tag.** `X.Y.Z` must equal `version` in
  `packages/cli/package.json`, or the workflow fails before publishing.
- Older tags (`v0.1.0`, `v1.0`, `v1.0.0`, `v2.0`, `dashboard-v1`, `marketing-v1`) are
  historical milestone markers. They are **not** npm releases and do not match any
  published version. Do not create new tags in those formats.
- Never move or delete a `cli-v*` tag after it has been pushed; npm versions are immutable.

## One-time setup: `NPM_TOKEN`

1. On npmjs.com, signed in as an owner of `aeorank-cli`: **Access Tokens → Generate New
   Token → Granular Access Token**.
2. Scope it to **Read and write** on the `aeorank-cli` package only, with an expiry date.
   If the account requires 2FA for publishing, enable "bypass 2FA" for this token, or the
   CI publish will fail.
3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, name
   `NPM_TOKEN`.
4. Put a reminder in your calendar to rotate it before it expires.

Provenance (`NPM_CONFIG_PROVENANCE=true`) uses the workflow's `id-token: write`
permission and needs the `repository` field in `packages/cli/package.json` to point at
this repo.

## Release checklist

1. **Pick the version.** Any change to scoring (dimensions, weights, gates, grade bands)
   changes users' scores and is at least a minor bump while we are on 0.x.
2. **Update the changelog.** Move the `Unreleased` items in [CHANGELOG.md](CHANGELOG.md)
   under a new `## X.Y.Z — YYYY-MM-DD` heading. Re-check each claim against the code.
3. **Bump the version** in `packages/cli/package.json` only. Do not hardcode it anywhere
   else in the CLI; `-V` reads `package.json`.
4. **Update every pinned version and count.** These must say the new version and the real
   dimension / file counts (`DIMENSION_COUNT`, `GENERATED_FILE_COUNT` in
   `packages/core/src/constants.ts`):

   ```sh
   grep -rn --exclude-dir=node_modules --exclude-dir=dist -E 'aeorank-cli@[0-9]' README.md apps action
   grep -rn --exclude-dir=node_modules --exclude-dir=dist -E '[0-9]+ (AEO )?dimensions' README.md apps action
   ```

   That covers `README.md` (including the share links), `apps/marketing` (notably
   `src/lib/cta.ts`, which holds `CLI_SCAN_CMD`) and `apps/docs`. Both searches should
   return no stale values.
5. **Open a PR** with the above and merge it after CI passes.
6. **Tag the merge commit and push the tag:**

   ```sh
   git switch main && git pull
   git tag cli-vX.Y.Z
   git push origin cli-vX.Y.Z
   ```

7. **Watch the workflow.** It checks the tag against `package.json`, runs core and CLI
   tests, builds, checks `dist/index.js -V`, checks the packed manifest has no
   `@aeorank/*` runtime dependency, publishes with provenance, and creates the GitHub
   release.
8. **Verify:** `npx aeorank-cli@X.Y.Z -V` and `npm view aeorank-cli dist-tags`.

If the workflow fails before "Publish to npm", fix forward, delete the tag
(`git push origin :refs/tags/cli-vX.Y.Z`) and re-tag. If it fails after publishing, do not
re-tag; create the GitHub release by hand.

## The next release changes users' scores: ship it as 0.2.0

npm has 0.1.1 (12 dimensions). `main` scores 36 dimensions in 5 pillars with different
weights and a coherence cap, so the same site gets a different score. Release it as
**0.2.0**, not 0.1.2, and say so at the top of the release notes.

Things that pick the new version up straight away:

- `action/action.yml` runs `npx aeorank-cli@latest`, so GitHub Action users' scores
  change as soon as 0.2.0 is published, and any threshold they set may start failing.
- `.github/workflows/demo-scan.yml` installs the latest CLI.

Marketing and docs pages that pin `aeorank-cli@0.1.1` and say "12 dimensions" must change
in the same release PR (step 4).
