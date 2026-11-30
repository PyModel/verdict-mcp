# Releasing

Verdict-mcp publishes two packages from one workspace:

| Package | Current version |
| --- | --- |
| `@pymodel/verdict-mcp-agent-tools` | 0.1.0 |
| `@pymodel/verdict-mcp` | 0.15.0 |

The unscoped npm name `verdict-mcp` belongs to an unrelated project, so everything is
published under the `@pymodel` scope.

## Prerequisites

- An npm account with publish access to the **`@pymodel`** organization.
- `npm login`, then verify: `npm org ls pymodel`.
- Two-factor authentication enabled on the publishing account.
- A clean working tree and a green CI run on `main`.

Publishing is the only step here that changes a public registry. It needs an explicit go
from a maintainer.

## Versioning

The packages version independently:

- Breaking tool-surface changes to the server: major (or minor while `0.x`).
- New tools or options: minor.
- Fixes: patch.
- `agent-tools` follows its own semver.

The server depends on `@pymodel/verdict-mcp-agent-tools` with a caret range. Publish the
transport library first when both change, so the server's dependency resolves.

Update both `packages/*/package.json` and the root `package-lock.json` (an `npm install`
refreshes the lock), then update [CHANGELOG.md](CHANGELOG.md).

## Preflight

```bash
npm ci
npm run typecheck
npm test
npm run pack:check
```

`pack:check` runs the build and prints both tarball contents. Confirm `dist/`, `README.md`,
`LICENSE`, and `skills/` are present, and that no tests, sources, or secrets are included.

## Publish

```bash
# Transport library first.
npm publish -w @pymodel/verdict-mcp-agent-tools --access public

# Then the server.
npm publish -w @pymodel/verdict-mcp --access public
```

Add `--otp <code>` if npm prompts for a one-time password. From a supported CI provider you
can add `--provenance` to attach a signed build attestation; local publishes do not have
provenance.

Verify:

```bash
npm view @pymodel/verdict-mcp version
npm view @pymodel/verdict-mcp-agent-tools version
npx -y @pymodel/verdict-mcp --version
```

## Tag and release

```bash
git tag -a v0.15.0 -m "v0.15.0"
git push origin v0.15.0
gh release create v0.15.0 --generate-notes --title "v0.15.0"
```

Use the server version for the repository tag. If only `agent-tools` changed, tag
`agent-tools-vX.Y.Z` instead and say so in the release notes.

> [!WARNING]
> Moving a tag that has already been pushed rewrites what that version means. Clones that
> fetched the old tag must run `git fetch --tags --force origin` and
> `git reset --hard origin/main` (or re-clone); a normal `git fetch` refuses with
> `would clobber existing tag`. Prefer a new tag for future releases.

## Rollback

npm does not allow republishing a version. If a release is broken:

1. Deprecate it: `npm deprecate @pymodel/verdict-mcp@0.15.0 "Broken release; use 0.15.1"`.
2. Publish a patch with the fix.
3. Do not delete the tag; add a corrected release note.
