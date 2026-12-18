# Tab Session Manager (custom) — CI

This branch only holds the release tooling for the `custom` branch, a personal fork of
[sienori/Tab-Session-Manager](https://github.com/sienori/Tab-Session-Manager). It is kept
separate because a workflow token cannot push rebased commits that contain workflow files.

## What the workflow does

Every Monday, or when run by hand from the Actions tab:

1. Rebases `custom` onto upstream `master`.
   - On a conflict it stops and opens an issue with instructions.
2. If `custom` has new commits since the latest release (from upstream, or pushed by hand),
   builds the Firefox extension with `scripts/build-firefox.mjs`,
   which:
   - gives it its own ID (`tab-session-manager@cyborgsquirrel`), name and version
     (`<upstream version>.<run number>`, e.g. `7.4.0.12`);
   - signs it as an unlisted add-on on addons.mozilla.org.
3. Pushes the rebased `custom` and publishes a GitHub release with the signed `.xpi` and an
   `updates.json`.
   - Firefox checks `releases/latest/download/updates.json` and updates the extension on its own.

## Setup

- Repository settings:
  - Make this branch (`ci`) the default branch, since scheduled workflows only run from it.
  - Enable Actions (forks start with them disabled).
- Repository secrets `AMO_API_KEY` and `AMO_API_SECRET`: the JWT issuer and secret from
  addons.mozilla.org → Developer Hub → Tools → Manage API Keys.

## Building locally

```sh
node scripts/build-firefox.mjs path/to/Tab-Session-Manager out          # unsigned
BUILD_NUMBER=1 AMO_API_KEY=... AMO_API_SECRET=... \
  node scripts/build-firefox.mjs path/to/Tab-Session-Manager out --sign # signed
```

## Notes

- Google Drive sync does not work in these builds: it needs a Google OAuth client in
  `src/credentials.js`, which is not in the repository. The manifest therefore declares that
  no data is collected; revisit `data_collection_permissions` if sync is set up.
- GitHub disables scheduled workflows after 60 days without commits to the repository, and
  sends an email when it does. Re-enable it from the Actions tab.
