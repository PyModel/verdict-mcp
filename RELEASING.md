# Releasing

Verdict-mcp publishes two packages from one workspace, `@pymodel/verdict-mcp` and
`@pymodel/verdict-mcp-agent-tools`. Their released versions are in
`.release-please-manifest.json`.

The unscoped npm name `verdict-mcp` belongs to an unrelated project, so everything is
published under the `@pymodel` scope.


## How a release happens

The release bot ([release-please](https://github.com/googleapis/release-please)) runs on every
push to `main`:

1. It reads the Conventional Commit titles merged since the last release. Pull requests are
   squash-merged, so each pull request title becomes one commit; CI rejects a title that is
   not a Conventional Commit.
2. It opens or updates one release pull request, `chore: release main`, that bumps the versions
   and adds the changelog entries. `.github/workflows/release.yml` then runs
   `scripts/sync-workspace-versions.mjs` on that branch: it copies the server version into
   `packages/verdict-mcp/package.json`, sets the server's `@pymodel/verdict-mcp-agent-tools`
   range to the new transport version, and refreshes `package-lock.json`.
3. Merging the release pull request tags the release, creates the GitHub release, and publishes
   each new package version to npm with provenance. The transport library is published first,
   so the server's caret range resolves; if it fails, the server is not published. A version npm
   already has is skipped, so a rerun is safe. The workflow run's summary lists what it published.

The release bot acts as the `pymodel-release-bot` GitHub App when the organization variable
`RELEASE_BOT_CLIENT_ID` and secret `RELEASE_BOT_PRIVATE_KEY` are shared with this repository.
Its pushes start CI on the release pull request like any other push. Without them the workflow
falls back to `GITHUB_TOKEN`, whose pushes start no workflows, and starts CI by hand instead.

Merging the release pull request is the publish step: it changes a public registry, so it needs
an explicit go from a maintainer. To publish versions that a failed run left unpublished, run the
release workflow by hand (Actions > release > Run workflow on `main`).

## Versioning

| Package | Tag | Bump |
| --- | --- | --- |
| `@pymodel/verdict-mcp` | `vX.Y.Z` | one minor version per release: `0.1.0 → 0.2.0 → 0.3.0` |
| `@pymodel/verdict-mcp-agent-tools` | `agent-tools-vX.Y.Z` | `feat` bumps the minor version, `fix` the patch |

The server is released whenever anything in the repository changes; the transport library only
when a file under `packages/verdict-mcp-agent-tools` changes. Versions and the transport range
are kept in step by CI: the `Workspace versions agree` step fails if
`scripts/sync-workspace-versions.mjs` would change a file.

## One-time setup

- npm trusted publishing: on npmjs.com, for both `@pymodel/verdict-mcp` and
  `@pymodel/verdict-mcp-agent-tools`, add a trusted publisher for the GitHub repository
  `PyModel/verdict-mcp`, workflow `release.yml`, environment `npm`, with "Allow npm publish"
  checked. Releases then publish with no manual approval. No npm token is stored in the
  repository.
- GitHub: Settings → Actions → General → Workflow permissions must allow GitHub Actions to
  create pull requests, so the bot can open the release pull request.

## Manual publish

Only if the release workflow cannot run. From a clean, green `main` with the release commit:

```bash
npm ci
npm run typecheck
npm test
npm run pack:check
npm publish -w @pymodel/verdict-mcp-agent-tools --access public
npm publish -w @pymodel/verdict-mcp --access public
```

Add `--otp <code>` if npm prompts for a one-time password. Local publishes have no provenance.

Verify:

```bash
npm view @pymodel/verdict-mcp version
npm view @pymodel/verdict-mcp-agent-tools version
npm install -g @pymodel/verdict-mcp@latest
verdict-mcp --version
```

> [!WARNING]
> Moving a tag that has already been pushed rewrites what that version means, and the `v*` tag
> ruleset refuses it. Publish a new version instead.

## Rollback

npm does not allow republishing a version. If a release is broken:

1. Deprecate it: `npm deprecate @pymodel/verdict-mcp@X.Y.Z "Broken release; use the next release"`.
2. Publish the next minor release with the fix.
3. Do not delete the tag; add a corrected release note.
