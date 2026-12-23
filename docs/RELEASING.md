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
| `HOMEBREW_TAP_DEPLOY_KEY`  | A deploy key's private half, which updates the Homebrew cask          |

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

The Homebrew key is an SSH key with write access to
[liamo94/homebrew-tap](https://github.com/liamo94/homebrew-tap) and nothing else. To make a new
one (it was set up on 22 December 2026):

```sh
ssh-keygen -t ed25519 -N '' -C "pockagent release workflow" -f tap-key
gh repo deploy-key add tap-key.pub --repo liamo94/homebrew-tap --allow-write --title "pockagent release workflow"
gh secret set HOMEBREW_TAP_DEPLOY_KEY < tap-key
rm tap-key tap-key.pub
```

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

   Only the repo's admin (Liam) can push a `v*` tag (`pnpm repo:protect`), because a tag starts a
   signed release. The Release workflow checks the tag matches package.json, builds, signs and
   notarizes the app (`pnpm release`), and makes a **draft** release with the dmg, the zip, its
   blockmap, `latest-mac.yml` (what auto-update reads: the version and the zip's checksum) and the
   notes. It takes about 5 minutes.

4. **Try it and publish.** Open the draft under Releases, download the dmg, open it, and run the
   app. If it's right, Publish. Nobody sees a draft, and auto-update (13.4) only offers
   published releases: once you publish, everyone on an older version gets it within a day.
   The dmg's name has no version (`pockagent-arm64.dmg`), so
   <https://github.com/liamo94/pockagent/releases/latest/download/pockagent-arm64.dmg>, which the
   README and pockagent.com link to, is now this one.

   Publishing also runs the Homebrew workflow (`.github/workflows/homebrew.yml`), which points
   `Casks/pockagent.rb` in [liamo94/homebrew-tap](https://github.com/liamo94/homebrew-tap) at the
   new zip and its checksum, so `brew install --cask pockagent` gets this version. If it fails,
   Actions → Homebrew → Run workflow with the version runs it again.

## No betas

Every release goes to everyone: 0.9.x is "beta" in name only (Liam, 21 December 2026).
`pnpm changelog` won't take a version like `0.9.1-beta.1`, and the app never takes a release
marked a prerelease on GitHub, so don't mark one.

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

If it failed while uploading to the draft, a draft with only some of the files is left under
Releases. Delete it before tagging again (`gh release delete v0.9.1`), so you don't publish it by
mistake.

## Going public

GitHub allows rulesets and approval for outside pull requests only on a public repo, so these go
on right after the switch (Settings → General → Danger Zone → Change visibility):

```sh
pnpm repo:protect --dry-run   # what it will send
pnpm repo:protect
```

It refuses while the repo is private, and it's safe to run again. What it turns on, and why, is
in [DECISIONS.md](DECISIONS.md) under Going public: main can't be force-pushed or deleted, changes
reach main by pull request with Checks (Linux) and Changelog green (you can
bypass it), only you can make a `v*` tag, outside pull requests wait for your approval before Actions runs them, and GitHub refuses a
push that contains a key. It ends by printing each setting, so check that's what you expected.

If a CI job is ever renamed, change `Checks (Linux)` or `Changelog` in
`scripts/protect-repo.mjs` too, and run it again, or pull requests wait for a check that never
comes.

## Pull requests and CI

`.github/workflows/ci.yml` runs typecheck, lint and the tests on Linux, and the tests on macOS,
for every pull request and from Actions → CI → Run workflow; main runs the Linux job after each
merge, but not macOS, whose cancelled job put a red ✗ on the merge commit. A pull request that
changes only docs (`docs/` and Markdown files) skips the macOS tests, since a macOS runner can
take minutes to free up. `.github/workflows/changelog.yml` runs `pnpm changelog pr`, on
its own so that adding or removing the label below doesn't run the tests again. Checks (Linux) and
Changelog have to pass before a merge. Tests (macOS) doesn't block one, since GitHub sometimes finds
no macOS runner for it at all and cancels it after 15 minutes; if it fails, fix it before the
next merge. (While the repo was private, pull
requests ran on Linux only, because macOS minutes cost 10×; the workflow still checks.) Windows
joins in Phase 15.

A pull request that changes nothing people using the app would notice (tests, docs, a refactor)
gets the **no changelog** label, which skips the changelog check.
