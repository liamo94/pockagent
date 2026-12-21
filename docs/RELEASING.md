# Releasing pockagent

How a version gets from `main` to a GitHub release (13.3). The decisions behind it are in
[DECISIONS.md](DECISIONS.md) under Release builds.

## Once: the secrets

The tag build (`.github/workflows/release.yml`) signs with your Developer ID and notarizes with an
App Store Connect API key. It reads them from the repo's Actions secrets (Settings → Secrets and
variables → Actions):

| Secret                     | What                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| `MAC_CERTIFICATE_P12`      | The Developer ID Application certificate with its private key, base64 |
| `MAC_CERTIFICATE_PASSWORD` | The password the .p12 was exported with                               |
| `APPLE_API_KEY_P8`         | The API key's .p8 file, as text                                       |
| `APPLE_API_KEY_ID`         | Its Key ID (App Store Connect → Users and Access → Integrations)      |
| `APPLE_API_ISSUER`         | Its Issuer ID, on the same page                                       |

To export the certificate: in Keychain Access, under My Certificates, right-click
"Developer ID Application: …", Export, save as a .p12 with a password. Then:

```sh
base64 -i DeveloperID.p12 | gh secret set MAC_CERTIFICATE_P12
gh secret set MAC_CERTIFICATE_PASSWORD
gh secret set APPLE_API_KEY_P8 < AuthKey_XXXXXXXXXX.p8
gh secret set APPLE_API_KEY_ID
gh secret set APPLE_API_ISSUER
```

Delete the .p12 afterwards. The certificate stays in your Keychain.

## Each release

1. **Check the notes.** Everything since the last release is under `## Unreleased` in
   [CHANGELOG.md](../CHANGELOG.md), one line per change, written for people using the app.
2. **Name the version** on a branch:

   ```sh
   pnpm changelog release 0.9.1
   ```

   Unreleased's notes move under `## 0.9.1` with today's date, and package.json's version becomes
   0.9.1. Open a pull request with that and merge it.

3. **Tag it** from main:

   ```sh
   git fetch origin
   git tag v0.9.1 origin/main
   git push origin v0.9.1
   ```

   The Release workflow checks the tag matches package.json, builds, signs and notarizes the app
   (`pnpm release`), and makes a **draft** release with the dmg, the zip, `latest-mac.yml` (what
   auto-update reads: the version and the zip's checksum; `beta-mac.yml` for a beta) and the
   notes. It takes about 20 minutes, most of it Apple's notary service.

4. **Try it and publish.** Open the draft under Releases, download the dmg, open it, and run the
   app. If it's right, Publish. Nobody sees a draft, and auto-update (13.4) only offers
   published releases: once you publish, everyone on an older version gets it within a day.

## Betas

A version like `0.9.1-beta.1` is released the same way. Its GitHub release is marked a
prerelease, which only people who turn on Get betas (13.4) are offered.

## Trying auto-update without GitHub

`POCKAGENT_UPDATE_URL` points a packaged app at a folder served over HTTP instead of the GitHub
releases: a `latest-mac.yml` and the zip it names. Build the app with a zip (`electron-builder
--mac zip --arm64 --publish never`; a `--dir` build has no `app-update.yml`, which
electron-updater needs even then), make a newer zip (a copy of the app with a higher
`CFBundleShortVersionString`, zipped with `ditto -c -k --keepParent`), write its `latest-mac.yml`
(version, `url`, `sha512` as base64, `size`), serve the folder with `python3 -m http.server`, and
start the app with `POCKAGENT_DATA_DIR` set to a scratch folder too. Its log goes to the
terminal. An unsigned app gets as far as "ready"; installing needs both builds signed with the
same Developer ID (`pnpm release --no-notarize`). After installing, Squirrel opens the app again
without your environment, so it would open your real data: keep another copy of pockagent (the dev
app) running, whose single-instance lock makes that one quit at once.

## When the build fails

The draft isn't made, so nothing is out. Delete the tag, fix it on main, and tag again:

```sh
git push --delete origin v0.9.1
git tag -d v0.9.1
```

## Going public

GitHub allows rulesets and approval for outside pull requests only on a public repo, so these go
on right after the switch (Settings → General → Danger Zone → Change visibility):

```sh
pnpm repo:protect --dry-run   # what it will send
pnpm repo:protect
```

It refuses while the repo is private, and it's safe to run again. What it turns on, and why, is
in [DECISIONS.md](DECISIONS.md) under Going public: main can't be force-pushed or deleted, changes
reach main by pull request with Checks (Linux) green (you can bypass it), only you can make a `v*`
tag, outside pull requests wait for your approval before Actions runs them, and GitHub refuses a
push that contains a key. It ends by printing each setting, so check that's what you expected.

If the CI job is ever renamed, change `Checks (Linux)` in `scripts/protect-repo.mjs` too, or pull
requests wait for a check that never comes.

## Pull requests and CI

`.github/workflows/ci.yml` runs typecheck, lint, the tests and `pnpm changelog pr` on every pull
request. While the repo is private it runs them on Linux only, because macOS minutes cost 10×, and
runs the tests on macOS once a day and from Actions → CI → Run workflow. Once the repo is public,
every pull request runs both. Windows joins in Phase 14.

A pull request that changes nothing people using the app would notice (tests, docs, a refactor)
gets the **no changelog** label, which skips the changelog check.
