# Clocktower Scripts

A static, framework-free library for Blood on the Clocktower scripts.

## Add scripts

Put each script in its own folder directly under `scripts/`, with one
script-tool JSON array per version. For example:

```text
scripts/
  My Script [Grün] [Homebrew]/
    1.0.json
    1.1.json
    beta.json
```

The folder supplies the script name and any number of optional `[tags]`; script
names must be unique even when tags differ. Each filename (without `.json`)
supplies its version, regardless of `_meta.version`. The `_meta.author` of the
selected version is displayed on the script sheet. List entries always display
the latest version's `_meta.name` (falling back to the folder name) and author,
even when another version is selected. The largest numeric version in `X`, `X.Y`, or
`X.Y.Z` format is selected by default, comparing components numerically and
treating missing components as zero. Other versions remain selectable; if no
version is numeric, the first filename in sorted order is selected. Manual
selections are saved in the browser's local storage. Both official character
IDs and full custom character objects are supported. Script names, character
details, and other supplied data are displayed as authored. Version dropdowns
list numeric versions newest-first, followed by other version names in descending
natural order.
Script links use the folder's script name (without tags), for example
`script.html?name=My%20Script&version=1.1`. Existing ID-based links still work
and are converted to name-based URLs when opened.
Clicking anywhere on a list card opens its selected version; the version
selector and copy button remain independently usable.

### Tag appearance

Edit `site/tags.json` to map folder tags to display labels and CSS border colors:

```json
{
  "Grün": {"label": "🍏Grün", "color": "#65b96e"}
}
```

Labels are used in both views and the tag filter; folder names and filter values
remain unchanged. Unmapped tags retain their original text and have white borders.

External character `image` URLs (including arrays), and `_meta` `logo` and
`background` URLs, are downloaded into `image-archive/`. The copied JSON points
to the deployed copies. PNG, JPEG, GIF, WebP, and SVG images up to
10 MiB are supported. SVG files are archived unchanged without content
validation or sanitization. Only use SVGs from trusted sources: archived files
are served from the site's origin and can contain active content.
An unavailable or unsupported image is logged with its traceback; the build
continues trying the remaining images, then fails if any could not be archived
rather than publishing broken links. Archived images are retained even if a script
is removed. The workflow commits new images to the default branch, so it needs
permission to write to that branch. Do not remove the archive if the original
images may disappear. Image hosts and redirects must resolve to public addresses.
Icons inferred for official character IDs are loaded from the official
repository and are not part of the archive.

## Build and deploy

Run `python3 build.py` with Python 3. The build downloads the official role
catalogue when scripts are present and saves it to `role-catalogue.json`.
If downloading fails, it uses the last successfully downloaded catalogue and
logs a warning that the cached version is stale. Without a usable cache, the
build fails. It logs progress, including script names
and image hosts and paths (without query strings), and prints a full traceback
if it fails. For local preview, run
`python3 -m http.server 8000 --directory dist` and visit
`http://localhost:8000/`. Set `SITE_URL` to the full public site URL (including
the repository path, without a trailing slash) when building for another host;
this is used for image URLs in copied JSON.

In repository settings, enable Pages with **GitHub Actions** as the source.
Run **Build and deploy Pages** from the Actions tab after adding scripts. It
builds the default branch and preserves new images and the downloaded role
catalogue there even if the build fails.
Deployment only runs after a successful build. Rerunning a failed build reuses
the preserved images and tries downloading the missing ones again.
Branch protection must permit the workflow to commit its archive changes.
Clipboard access requires HTTPS or localhost.

Blood on the Clocktower is a trademark of The Pandemonium Institute. This is an
unofficial fan project. Official character data is fetched from
[botc-release](https://github.com/ThePandemoniumInstitute/botc-release).
