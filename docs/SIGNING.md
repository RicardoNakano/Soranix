# Signing Soranix for Spotify playback (castLabs VMP)

Spotify's songs are protected with Google's **Widevine** DRM. Soranix uses the
[castLabs build of Electron](https://github.com/castlabs/electron-releases), which includes Widevine,
but Widevine only plays in an app that carries a **VMP signature** (Verified Media Path). castLabs
signs apps for free through its **EVS** service (Electron VMP Signing).

Without the signature the app opens and everything else works, but Spotify Premium mode stays
silent. Signing is needed on **Windows** and **Mac**. Linux has no VMP, so there's nothing to sign
there.

You need a castLabs EVS account (free) and Python 3.

## 1. Install the EVS tool

**Mac** (in its own Python environment, so it doesn't mix with other Python setups):

```bash
python3 -m venv ~/.evs
~/.evs/bin/pip install castlabs-evs
```

Below, `EVS` means `~/.evs/bin/python`.

**Windows** (`build.js` runs `python`, so install it into the Python on your PATH):

```powershell
python -m pip install --upgrade castlabs-evs
```

Below, `EVS` means `python`.

## 2. Create an account (once)

Run this in a **Terminal / PowerShell window**. The tool asks questions and can't run where it
can't ask, such as a script or an editor's command box.

```bash
EVS -m castlabs_evs.account signup
```

It asks for an account name, a password, your e-mail, first and last name, and an organization
(anything is fine, for example `Soranix`). castLabs then e-mails you a confirmation code:

```bash
EVS -m castlabs_evs.account confirm-signup
```

Lost the code? `EVS -m castlabs_evs.account resend` sends it again.

## 3. Log in (on each computer that signs)

```bash
EVS -m castlabs_evs.account reauth
```

It asks for the account name and password, and keeps the login on this computer, so builds can
sign without asking again. When the login runs out, signing asks for the password again (or run
`reauth` again).

## 4. Sign

### Windows

```powershell
npm install
node build.js     # builds release\Soranix\Soranix.exe and signs it as its last step
```

`build.js` signs without asking questions, so log in first (step 3). The signature must come last:
any change to the exe afterwards breaks it, which is why `build.js` signs after setting the icon and
name.

### Mac

```bash
npm ci
VMP_SIGN=1 PYTHON=~/.evs/bin/python npx electron-builder@26.18.0 --mac --publish never
```

Run it in a Terminal window: if the saved login has run out, the tool asks for your password.
`scripts/vmp-sign.js` signs each app before the Mac code signature that electron-builder adds right
after it (that order matters). The build log shows `Signature request successful` for each app, and
the files land in `dist/` (`Soranix-<version>-x64.dmg` for Intel Macs, `-arm64.dmg` for Apple
Silicon).

Without `VMP_SIGN=1` (and without `EVS_ACCOUNT_NAME`), the build skips signing and says
`VMP signing SKIPPED`: the app works, but Spotify won't play in it.

### GitHub Actions (Mac builds)

Add the account as repository secrets (**Settings > Secrets and variables > Actions**):

- `EVS_ACCOUNT_NAME`: the account name
- `EVS_PASSWD`: its password

Then run **Actions > Build Mac & Linux** with **Build for Mac too** ticked. The workflow logs in
with the secrets and signs without asking questions.

## 5. Check a signature

```bash
EVS -m castlabs_evs.vmp verify-pkg dist/mac            # Mac (Intel); dist/mac-arm64 for Apple Silicon
EVS -m castlabs_evs.vmp verify-pkg release\Soranix     # Windows
```

A good result says `Signature is valid: streaming, <n> days left`. On a Mac, also check the code
signature with `codesign --verify --deep dist/mac/Soranix.app`.

## Notes

- A signature lasts a few years (the tool shows how many days are left). Sign again before it runs
  out, or just whenever you build a release.
- Apple's own signing is separate. Soranix's Mac builds use an ad-hoc signature (no Apple Developer
  ID), so people who download them run `xattr -cr /Applications/Soranix.app` once. A build you made
  on your own Mac doesn't need that.
- More about EVS: <https://github.com/castlabs/electron-releases/wiki/EVS>.
