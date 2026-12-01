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
3. Merging the release pull request tags the release and creates the GitHub release. The
   workflow then stages each new package version on npm with provenance (`npm stage publish`).
   A staged version is not installable yet. A version npm already has is skipped, so a rerun
   is safe.
4. A maintainer approves each staged version with 2FA, the transport library first so the
   server's caret range resolves:

   ```bash
   npm stage list @pymodel/verdict-mcp-agent-tools
   npm stage approve <stage-id>
   npm stage list @pymodel/verdict-mcp
   npm stage approve <stage-id>
   ```

   `npm stage reject <stage-id>` drops a version instead. The workflow run's summary lists what
   it staged.

Merging the release pull request and approving the staged versions are separate steps; each
needs an explicit go from a maintainer. To stage versions that a failed run left unpublished,
run the release workflow by hand (Actions > release > Run workflow on `main`).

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
  `PyModel/verdict-mcp`, workflow `release.yml`, environment `npm`. Leave "Allow npm publish"
  and "Allow npm dist-tag" unchecked: the workflow only stages versions, which npm always allows,
  and nothing goes live without a maintainer's 2FA approval. No npm token is stored in the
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
npx -y @pymodel/verdict-mcp --version
```

> [!WARNING]
> Moving a tag that has already been pushed rewrites what that version means, and the `v*` tag
> ruleset refuses it. Publish a new version instead.

## Rollback

npm does not allow republishing a version. If a release is broken:

1. Deprecate it: `npm deprecate @pymodel/verdict-mcp@X.Y.Z "Broken release; use the next release"`.
2. Publish the next minor release with the fix.
3. Do not delete the tag; add a corrected release note.
