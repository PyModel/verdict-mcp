# Releasing

Verdict-mcp publishes two packages from one workspace:

| Package | Current version |
| --- | --- |
| `@pymodel/verdict-mcp-agent-tools` | 0.1.0 |
| `@pymodel/verdict-mcp` | 0.2.0 |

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

The public server line starts at `0.1.0` and advances one minor version per release:

```text
0.1.0 → 0.2.0 → 0.3.0 → ...
```

Tags use the same version (`v0.1.0`, `v0.2.0`, `v0.3.0`).

The transport library keeps its own version. Publish it first when it changes, so the
server's caret dependency resolves.

Update `packages/verdict-mcp/package.json`, the root `package.json`, and the root
`package-lock.json` (an `npm install` refreshes the lock), then update
[CHANGELOG.md](CHANGELOG.md).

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

Tag the commit that contains the version bump, after the publish succeeds:

```bash
VERSION=X.Y.Z
git tag -s "v$VERSION" -m "v$VERSION"
git push origin "v$VERSION"
gh release create "v$VERSION" --generate-notes --title "v$VERSION"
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

1. Deprecate it: `npm deprecate @pymodel/verdict-mcp@X.Y.Z "Broken release; use the next release"`.
2. Publish the next minor release with the fix.
3. Do not delete the tag; add a corrected release note.
