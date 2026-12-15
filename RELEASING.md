# Releasing @aeorank/core and aeorank-cli

[`.github/workflows/release-cli.yml`](.github/workflows/release-cli.yml) publishes
`@aeorank/core` and then `aeorank-cli` when a `vX.Y.Z` tag is pushed. Nothing else publishes them.

The next tag is `v0.1.2`. Both `packages/core/package.json` and `packages/cli/package.json`
are already at `0.1.2`. npm does not have `0.1.2` yet (`aeorank-cli` latest is `0.1.1`,
`@aeorank/core` latest is `0.0.1`).

## What the owner must do

Do this after the release pull request is merged to `main`. Provenance attestation is tied
to the workflow file on the default branch, so the tag has to point at a commit that contains
this workflow on `main`.

1. Create a granular npm access token that can **publish** both `@aeorank/core` and
   `aeorank-cli`. If the account requires 2FA for publishing, allow that token to bypass 2FA
   or the workflow publish step will fail.
2. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, name
   `NPM_TOKEN`, value the token. Do not commit the token and do not put it in the workflow file.
3. From the merge commit on `main`:

   ```sh
   git switch main && git pull
   git tag v0.1.2
   git push origin v0.1.2
   ```

4. Watch **Release aeorank-cli**. It refuses the tag unless it is `vMAJOR.MINOR.PATCH` and
   both package versions match. It tests and builds core, then the CLI, checks `dist/index.js -V`,
   checks the packed CLI depends on `@aeorank/core@<version>` (not `workspace:*`), publishes
   **core first** and **the CLI second** with `NPM_CONFIG_PROVENANCE=true`, then opens a GitHub
   Release.
5. Verify:

   ```sh
   npm view @aeorank/core@0.1.2 version
   npm view aeorank-cli@0.1.2 version
   npx aeorank-cli@0.1.2 -V
   ```

Do not push the tag before `NPM_TOKEN` exists. This repository copy does not contain the secret.

If the workflow fails before either publish step, delete the tag
(`git push origin :refs/tags/v0.1.2`) and push it again after the fix. If core published and
the CLI step failed, do not reuse `0.1.2`; core versions are immutable. If both published and
only the GitHub Release step failed, create the Release by hand. Do not move or delete a tag
that already published a version.

## Tag policy

- **`vX.Y.Z` is the release tag.** Three numeric parts, no prerelease suffix. `X.Y.Z` must
  equal `version` in both `packages/cli/package.json` and `packages/core/package.json`.
- Older tags (`v0.1.0`, `v1.0`, `v1.0.0`, `v2.0`, `dashboard-v1`, `marketing-v1`) are
  historical milestone markers. They are not npm releases. Do not move them and do not create
  new tags in those shapes. A tag that is not `vX.Y.Z` fails before publish. Re-pushing an
  old three-part tag such as `v0.1.0` fails the version check because the packages are no
  longer `0.1.0`.
- `cli-v*` was an earlier draft of this workflow. The tag that publishes `0.1.2` is `v0.1.2`.

## One-time setup: `NPM_TOKEN`

1. On npmjs.com, signed in as an owner of both packages: **Access Tokens → Generate New
   Token → Granular Access Token**.
2. Scope it to **Read and write** on `@aeorank/core` and `aeorank-cli`, with an expiry date.
   A token that can only publish `aeorank-cli` will fail on the core step, and the CLI will
   not be published.
3. Add it as the `NPM_TOKEN` Actions secret, as above.
4. Put a reminder in your calendar to rotate it before it expires.

Provenance uses the workflow's `id-token: write` permission and the `repository` field in
both package manifests. Those fields point at `github.com/vinpatel/aeorank`.

## Release checklist

1. **Pick the version.** Scoring changes (dimensions, weights, gates, grade bands) change
   users' scores. `0.1.2` is that next version: npm `0.1.1` scores 12 dimensions, and this
   tree scores 36. Say that in the release notes. README and marketing pages that still pin
   `aeorank-cli@0.1.1` describe the package that is on npm today; update those pins when you
   publish, not before, or `npx aeorank-cli@0.1.2` 404s until the tag workflow finishes.
2. **Update the changelog.** Move `Unreleased` items in [CHANGELOG.md](CHANGELOG.md) under
   a dated `## X.Y.Z` heading once the tag is pushed. Re-check each claim against the code.
3. **Bump both versions together** in `packages/cli/package.json` and
   `packages/core/package.json`. Do not hardcode the version in the CLI; `-V` reads
   `packages/cli/package.json`.
4. **Update every pinned version and count** in the same publish, after the version exists
   on npm (or in the commit you are about to tag, if you accept a short window where the
   README points at a version the workflow is about to create):

   ```sh
   grep -rn --exclude-dir=node_modules --exclude-dir=dist -E 'aeorank-cli@[0-9]' README.md apps action
   grep -rn --exclude-dir=node_modules --exclude-dir=dist -E '[0-9]+ (AEO )?dimensions' README.md apps action
   ```

5. **Merge the pull request** so the workflow is on `main`.
6. **Add `NPM_TOKEN` if it is not there, then tag and push** (see above). Do not publish with
   `pnpm publish` from a laptop as a substitute; the workflow is the path that attaches provenance.
7. **Watch the workflow and verify** with `npm view`.

`action/action.yml` runs `npx aeorank-cli@latest`. Action users' scores change when `0.1.2`
becomes `latest`, and a `fail-below` threshold may start failing. Sync `action/` to
`vinpatel/aeorank-action` separately; this monorepo workflow does not publish the Action.

`.github/workflows/demo-scan.yml` also installs the latest CLI.
