# GitHub Actions workflows (manual install)

The Muse GitHub app used to push this repo lacks the `workflows`
permission, so `.github/workflows/` could not be pushed by it. The exact
workflow files live here instead.

To enable CI and the Windows installer build, the repo owner copies:

- `docs/workflows/check.yml` -> `.github/workflows/check.yml`
- `docs/workflows/windows-installer.yml` -> `.github/workflows/windows-installer.yml`

On GitHub: Add file -> Create new file, type the `.github/workflows/...`
path (typing `/` creates folders), paste the contents, commit. Once both
are in, every push to main runs the full check (including npm audit) and
builds the Windows installer as an Actions artifact.
