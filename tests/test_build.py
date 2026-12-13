import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.parse import quote
from pathlib import Path
from unittest.mock import patch

import build


class BuildTests(unittest.TestCase):
    def test_build_inlines_styles_and_deferred_module_with_self_hosted_fonts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"):
                build.build()
            html = (root / "dist" / "index.html").read_text(encoding="utf-8")
            self.assertIn("<style>\n" + (root / "site" / "style.css").read_text(encoding="utf-8") + "</style>", html)
            self.assertIn('<script type="module">\n' +
                          (root / "site" / "app.js").read_text(encoding="utf-8") + "</script>", html)
            self.assertNotIn('href="style.css"', html)
            self.assertNotIn('src="app.js"', html)
            self.assertFalse((root / "dist" / "style.css").exists())
            self.assertFalse((root / "dist" / "app.js").exists())
            self.assertIn('<link rel="icon" href="favicon.svg" type="image/svg+xml" sizes="any">', html)
            self.assertEqual((root / "dist" / "favicon.svg").read_bytes(),
                             (root / "site" / "favicon.svg").read_bytes())
            for filename, signature in (("cinzel-variable.ttf", b"\x00\x01\x00\x00"),
                                        ("source-sans-3-variable.woff2", b"wOF2")):
                font = (root / "dist" / "fonts" / filename).read_bytes()
                self.assertEqual(font, (root / "site" / "fonts" / filename).read_bytes())
                self.assertTrue(font.startswith(signature))
                self.assertIn(f'href="fonts/{filename}" as="font"', html)
                self.assertIn(f'url("fonts/{filename}")', html)
            for license_name in ("Cinzel-OFL.txt", "Source-Sans-3-OFL.txt"):
                self.assertIn("SIL OPEN FONT LICENSE",
                              (root / "dist" / "fonts" / license_name).read_text(encoding="utf-8"))
            self.assertEqual(html.count("font-display: swap;"), 2)
            self.assertNotIn("fonts.googleapis.com", html)
            self.assertNotIn("fonts.gstatic.com", html)
            self.assertNotIn("onload=", html)
            self.assertNotIn('media="print"', html)
            self.assertNotIn("<noscript>", html)

    def test_script_identity_includes_author_but_not_tags(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts"
            for author in ("Author A", "Author B"):
                folder = scripts / f"Example - {author} [Grün]"
                folder.mkdir(parents=True)
                (folder / "1.json").write_text("[]", encoding="utf-8")
            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", scripts), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "load_roles", return_value={}):
                build.build()
                catalogue = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"]
                self.assertEqual(len(catalogue), 2)
                self.assertTrue(all("id" not in item and "legacyId" not in item for item in catalogue))
                identities = {(item["name"], item["author"]) for item in catalogue}
                (scripts / "Example - Author A [Grün]").rename(scripts / "Example - Author A [Rot]")
                build.build()
                updated = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"]
                self.assertEqual({(item["name"], item["author"]) for item in updated}, identities)
                duplicate = scripts / "Example - Author A [Gelb]"
                duplicate.mkdir()
                (duplicate / "2.json").write_text("[]", encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "Multiple folders have the script name.*and author"):
                    build.build()

    def test_script_folder_requires_name_author_and_trailing_tags(self):
        for folder in ("Example [Grün]", "Example-Author", "Example - ", " - Author",
                       "Example -   [Grün]", "Example - Author []",
                       "Example - Author [ ]", "Example [Grün] - Author",
                       "Example - Author [Grün] trailing", "Example - Author [Grün"):
            with self.subTest(folder=folder), self.assertRaisesRegex(ValueError, "expected 'Script Name - Author"):
                build.parse_script_folder(folder)
        self.assertEqual(build.parse_script_folder("Everyone Can Play - Ben Burns [Grün] [Homebrew]"),
                         ("Everyone Can Play", "Ben Burns", ["Grün", "Homebrew"]))
        self.assertEqual(build.parse_script_folder("Example - Author"), ("Example", "Author", []))

    def test_build_rejects_old_folder_format(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts" / "Example [Grün]"
            scripts.mkdir(parents=True)
            (scripts / "1.json").write_text("[]", encoding="utf-8")
            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 self.assertRaisesRegex(ValueError, "Invalid script folder"):
                build.build()
            self.assertFalse((root / "dist" / "catalogue.json").exists())

    def test_build_groups_versions_by_folder_and_uses_filenames(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts" / "Example - Folder Author [Rot] [Test]"
            scripts.mkdir(parents=True)
            for filename, name in (("1.json", "Old name"), ("beta.json", "New name")):
                (scripts / filename).write_text(json.dumps([
                    {"id": "_meta", "name": name, "version": "ignored", "author": filename}
                ]), encoding="utf-8")
            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "load_roles", return_value={}):
                build.build()
                catalogue = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"]
                self.assertEqual(len(catalogue), 1)
                self.assertEqual(catalogue[0]["name"], "Example")
                self.assertEqual(catalogue[0]["author"], "Folder Author")
                self.assertEqual(catalogue[0]["tags"], ["Rot", "Test"])
                self.assertEqual([v["version"] for v in catalogue[0]["versions"]], ["1", "beta"])
                self.assertEqual([v["json"][0]["name"] for v in catalogue[0]["versions"]], ["Old name", "New name"])
                self.assertEqual([v["json"][0]["author"] for v in catalogue[0]["versions"]], ["1.json", "beta.json"])
                (scripts / "2.json").write_text("[]", encoding="utf-8")
                (scripts / "3.json").write_text(json.dumps([
                    {"id": "_meta", "name": "", "author": ""}
                ]), encoding="utf-8")
                (scripts / "4.json").write_text(json.dumps([
                    {"id": "_meta", "name": "JSON Name"}
                ]), encoding="utf-8")
                (scripts / "5.json").write_text(json.dumps([
                    {"id": "_meta", "author": "JSON Author"}
                ]), encoding="utf-8")
                build.build()
                result = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"][0]
                self.assertEqual((result["name"], result["author"]), ("Example", "Folder Author"))
                for version in result["versions"]:
                    if version["version"] in ("2", "3"):
                        self.assertFalse(any(item.get("name") or item.get("author") for item in version["json"]))
                    elif version["version"] == "4":
                        self.assertEqual(version["json"][0], {"id": "_meta", "name": "JSON Name"})
                    elif version["version"] == "5":
                        self.assertEqual(version["json"][0], {"id": "_meta", "author": "JSON Author"})

    def test_role_catalogue_refresh_and_cached_fallback(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(build, "ROOT", Path(directory)), \
             patch.object(build, "fetch") as fetch:
            cache = Path(directory) / "role-catalogue.json"
            original = b'[{"id":"washerwoman","name":"Washerwoman"}]'
            fetch.return_value = original
            expected = build.load_roles()
            self.assertEqual(cache.read_bytes(), original)
            for failure in (TimeoutError("timed out"), b"invalid JSON", b'{"error":"unavailable"}'):
                fetch.side_effect = failure if isinstance(failure, Exception) else None
                fetch.return_value = failure
                with self.subTest(failure=failure), self.assertLogs("build", level="WARNING"):
                    self.assertEqual(build.load_roles(), expected)
                self.assertEqual(cache.read_bytes(), original)
            fetch.side_effect = None
            fetch.return_value = b'[{"id":"washerwoman","name":"Updated"}]'
            self.assertEqual(build.load_roles()["washerwoman"]["name"], "Updated")
            self.assertEqual(cache.read_bytes(), fetch.return_value)

    def test_role_catalogue_failure_without_usable_cache_fails(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(build, "ROOT", Path(directory)), \
             patch.object(build, "fetch", side_effect=TimeoutError("timed out")):
            with self.assertRaises(TimeoutError):
                build.load_roles()
            (Path(directory) / "role-catalogue.json").write_bytes(b"invalid JSON")
            with self.assertLogs("build", level="WARNING"), self.assertRaises(ValueError):
                build.load_roles()

    def test_build_uses_fresh_then_cached_official_names_without_role_details(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts" / "Example - Author"
            scripts.mkdir(parents=True)
            (scripts / "1.json").write_text('["washerwoman"]', encoding="utf-8")
            data = b'[{"id":"washerwoman","name":"Fresh Name","ability":"Not needed"}]'
            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "fetch", return_value=data) as fetch:
                build.build()
                fetch.assert_called_once_with(build.ROLES_URL, 5 * 1024 * 1024)
                self.assertEqual(json.loads((root / "dist" / "catalogue.json").read_text())["roleNames"],
                                 {"washerwoman": "Fresh Name"})
                catalogue = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"]
                self.assertEqual(catalogue[0]["versions"][0]["json"], ["washerwoman"])
                self.assertNotIn("characters", catalogue[0]["versions"][0])
                fetch.side_effect = TimeoutError("offline")
                with self.assertLogs("build", level="WARNING"):
                    build.build()
                self.assertEqual(json.loads((root / "dist" / "catalogue.json").read_text())["roleNames"],
                                 {"washerwoman": "Fresh Name"})

    def test_build_archives_images_and_resolves_roles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts" / "Example - Author [Grün] [Homebrew]"
            scripts.mkdir(parents=True)
            url = "https://example.com/image.png"
            svg_url = "https://example.com/background.svg"
            script = [
                {"id": "_meta", "name": "Example", "author": "Author", "version": "2",
                 "logo": url, "background": svg_url},
                "washerwoman",
                {"id": "custom", "name": "Custom", "team": "demon", "ability": "Ability", "image": [url]},
            ]
            (scripts / "2.json").write_text(json.dumps(script), encoding="utf-8")
            png = b"\x89PNG\r\n\x1a\nexample"
            svg = (b'<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg">'
                   b'<image href="https://example.com/texture.png"/></svg>')

            def fetch(url, limit, image=False):
                self.assertTrue(image)
                return svg if url == svg_url else png

            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "load_roles", return_value={
                     "washerwoman": {"id": "washerwoman", "name": "Washerwoman", "ability": "unneeded"}
                 }), \
                 patch.object(build, "fetch", side_effect=fetch) as mocked_fetch:
                with self.assertLogs("build", level="INFO") as logs:
                    build.build()
                output = "\n".join(logs.output)
                self.assertIn("Found 1 scripts", output)
                self.assertIn("Processing script 1/1:", output)
                self.assertIn("Downloading image: example.com/background.svg", output)
                self.assertIn("Built 1 scripts", output)
                data = json.loads((root / "dist" / "catalogue.json").read_text())
                group = data["scripts"][0]
                self.assertEqual((group["name"], group["tags"]), ("Example", ["Grün", "Homebrew"]))
                result = group["versions"][0]
                self.assertEqual(result["version"], "2")
                self.assertNotIn("characters", result)
                self.assertEqual(data["roleNames"],
                                 {"washerwoman": "Washerwoman"})
                archived = result["json"][0]["logo"]
                raw_prefix = "https://raw.githubusercontent.com/IIIMADDINIII/botc-scripts/HEAD/image-archive/"
                self.assertTrue(archived.startswith(raw_prefix))
                self.assertEqual(result["json"][2]["image"], [archived])
                self.assertNotIn("viewerUrl", result)
                self.assertFalse((root / "dist" / "script.html").exists())
                self.assertEqual(data["tags"],
                                 json.loads((root / "site" / "tags.json").read_text()))
                self.assertEqual([path.name for path in (root / "dist").glob("*.json")],
                                 ["catalogue.json"])
                background = result["json"][0]["background"]
                self.assertTrue(background.startswith(raw_prefix))
                self.assertTrue(background.endswith(".svg"))
                self.assertEqual((root / "archive" / background.rsplit("/", 1)[-1]).read_bytes(), svg)
                self.assertFalse((root / "dist" / "image-archive").exists())
                self.assertEqual(mocked_fetch.call_count, 2)
                mocked_fetch.side_effect = TimeoutError("Unexpected network request")
                with self.assertLogs("build", level="INFO") as logs:
                    build.build()
                self.assertIn("Using archived image: example.com/background.svg", "\n".join(logs.output))
                result = json.loads((root / "dist" / "catalogue.json").read_text())["scripts"][0]["versions"][0]
                self.assertNotIn("characters", result)
                self.assertEqual(mocked_fetch.call_count, 2)

    def test_cli_logs_download_and_full_chained_traceback(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "scripts" / "example - Author").mkdir(parents=True)
            (root / "site").mkdir()
            (root / "site" / "fonts").mkdir()
            for name in ("index.html", "app.js", "style.css", "tags.json", "favicon.svg"):
                (root / "site" / name).write_text("{}" if name == "tags.json" else "", encoding="utf-8")
            (root / "scripts" / "example - Author" / "1.json").write_text(json.dumps([
                {"id": "_meta", "background": "https://example.com/image.svg?token=secret"}
            ]), encoding="utf-8")
            code = """
import sys
from pathlib import Path
import build
root = Path(sys.argv[1])
build.ROOT = root
build.SCRIPTS = root / "scripts"
build.ARCHIVE = root / "archive"
build.DIST = root / "dist"
def fetch(url, limit, image=False):
    if image:
        raise TimeoutError("The read operation timed out")
    return b"[]"
build.fetch = fetch
build.main()
"""
            result = subprocess.run(
                [sys.executable, "-c", code, str(root)], capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 1)
            self.assertIn("Processing script 1/1: scripts/example - Author/1.json", result.stderr)
            self.assertIn("Downloading image: example.com/image.svg", result.stderr)
            self.assertNotIn("token=secret", result.stderr)
            self.assertIn("Traceback (most recent call last)", result.stderr)
            self.assertIn("TimeoutError: The read operation timed out", result.stderr)
            self.assertIn("Image archival failed for scripts/example - Author/1.json: _meta.background", result.stderr)
            self.assertIn("ValueError: 1 image(s) could not be archived:", result.stderr)
            self.assertIn("scripts/example - Author/1.json: _meta.background: The read operation timed out", result.stderr)

    def test_failed_images_do_not_stop_downloads_and_successes_are_reused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(build.ROOT / "site", root / "site")
            scripts = root / "scripts"
            (scripts / "a - Author").mkdir(parents=True)
            (scripts / "b - Author").mkdir()
            failed = "https://example.com/failed.png"
            invalid = "https://example.com/invalid.png"
            logo = "https://example.com/logo.png"
            character = "https://example.com/character.png"
            later = "https://example.com/later.png"
            (scripts / "a - Author" / "1.json").write_text(json.dumps([
                {"id": "_meta", "background": failed, "logo": logo},
                {"id": "custom", "image": [invalid, character]},
            ]), encoding="utf-8")
            (scripts / "b - Author" / "1.json").write_text(json.dumps([
                {"id": "_meta", "background": later},
            ]), encoding="utf-8")
            png = b"\x89PNG\r\n\x1a\nexample"

            def fetch(url, limit, image=False):
                if not image:
                    return b"[]"
                if url in (failed, "https://wsrv.nl/?url=" + quote(failed, safe="")):
                    raise TimeoutError("The read operation timed out")
                if url in (invalid, "https://wsrv.nl/?url=" + quote(invalid, safe="")):
                    return b"not an image"
                return png

            with patch.object(build, "ROOT", root), \
                 patch.object(build, "SCRIPTS", scripts), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "load_roles", return_value={}), \
                 patch.object(build, "fetch", side_effect=fetch) as mocked_fetch:
                with self.assertLogs("build", level="INFO") as logs, \
                     self.assertRaisesRegex(ValueError, r"2 image\(s\) could not be archived"):
                    build.build()
                self.assertEqual([call.args[0] for call in mocked_fetch.call_args_list],
                                 [logo, failed,
                                  "https://wsrv.nl/?url=" + quote(failed, safe=""),
                                  invalid, "https://wsrv.nl/?url=" + quote(invalid, safe=""),
                                  character, later])
                self.assertEqual(len(list((root / "archive").glob("*.png"))), 3)
                self.assertFalse((root / "dist" / "catalogue.json").exists())
                self.assertIn("TimeoutError: The read operation timed out", "\n".join(logs.output))
                self.assertIn("Processing script 2/2: scripts/b - Author/1.json", "\n".join(logs.output))
                mocked_fetch.reset_mock()
                mocked_fetch.side_effect = lambda url, limit, image=False: png if image else b"[]"
                build.build()
                self.assertEqual([call.args[0] for call in mocked_fetch.call_args_list],
                                 [failed, invalid])
                self.assertEqual(len(list((root / "archive").glob("*.png"))), 5)
                self.assertFalse((root / "dist" / "image-archive").exists())
                self.assertEqual(len(json.loads((root / "dist" / "catalogue.json").read_text())["scripts"]), 2)

    def test_image_proxy_retry_is_encoded_validated_and_cached_under_original_url(self):
        url = "https://example.com/image?size=2&name=a%20b#fragment"
        proxy = "https://wsrv.nl/?url=" + quote(url, safe="")
        png = b"\x89PNG\r\n\x1a\nexample"
        for failure in (HTTPError(url, 403, "Forbidden", None, None),
                        TimeoutError("timed out"), b"<html>not an image</html>"):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as directory, \
                 patch.object(build, "ARCHIVE", Path(directory)), \
                 patch.object(build, "fetch", side_effect=[failure, png]) as fetch, \
                 self.assertLogs("build", level="WARNING") as logs:
                archived = build.archive_image(url)
                filename = hashlib.sha256(url.encode()).hexdigest() + ".png"
                self.assertEqual(archived, "https://raw.githubusercontent.com/IIIMADDINIII/botc-scripts/HEAD/image-archive/" + filename)
                self.assertEqual((Path(directory) / filename).read_bytes(), png)
                self.assertEqual(fetch.call_args_list, [
                    unittest.mock.call(url, 10 * 1024 * 1024, image=True),
                    unittest.mock.call(proxy, 10 * 1024 * 1024, image=True),
                ])
                self.assertIn("retrying via wsrv.nl", "\n".join(logs.output))
                self.assertEqual(build.archive_image(url), archived)
                self.assertEqual(fetch.call_count, 2)

    def test_image_proxy_failure_is_not_archived_or_retried_again(self):
        for failure in (HTTPError("https://wsrv.nl/", 502, "Bad Gateway", None, None),
                        b"not an image"):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as directory, \
                 patch.object(build, "ARCHIVE", Path(directory)), \
                 patch.object(build, "fetch", side_effect=[b"invalid", failure]) as fetch, \
                 self.assertLogs("build", level="WARNING"):
                with self.assertRaises((HTTPError, ValueError)):
                    build.archive_image("https://example.com/image")
                self.assertEqual(fetch.call_count, 2)
                self.assertFalse(list(Path(directory).glob("*")))

    def test_image_download_validation_errors_do_not_use_proxy(self):
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(build, "ARCHIVE", Path(directory)), \
             patch.object(build, "fetch", side_effect=ValueError("Image host must resolve to public addresses")) as fetch, \
             self.assertRaisesRegex(ValueError, "public addresses"):
            build.archive_image("http://127.0.0.1/image.png")
        self.assertEqual(fetch.call_count, 1)

    def test_rejects_private_image_hosts_and_non_images(self):
        with self.assertRaises(ValueError):
            build.validate_image_url("http://127.0.0.1/image.png")
        with self.assertRaises(ValueError):
            build.image_extension(b"<html></html>")

    def test_svg_formats(self):
        examples = [
            b"<svg></svg>",
            b'\xef\xbb\xbf<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">'
            b'<defs><linearGradient id="g"/></defs><style>rect { fill: url(#g) }</style>'
            b'<rect fill="url(#g)"/></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"/>'.encode("utf-16"),
            b'<s:svg xmlns:s="http://www.w3.org/2000/svg"/>',
        ]
        for data in examples:
            with self.subTest(data=data):
                self.assertEqual(build.image_extension(data), ".svg")

    def test_accepts_svg_without_content_validation(self):
        examples = [
            b'<svg><script>alert(1)</script></svg>',
            b'<svg onload="alert(1)"/>',
            b'<svg><foreignObject><p>text</p></foreignObject></svg>',
            b'<svg><image href="https://example.com/image.png"/></svg>',
            b'<svg xml:base="https://example.com/"><use href="#image"/></svg>',
            b'<svg><style>rect { fill: u<![CDATA[rl(https://example.com/a)]]> }</style></svg>',
            b'<svg><style>rect { fill: image-set("https://example.com/a.png") }</style></svg>',
            b'<!DOCTYPE svg [<!ENTITY x "x">]><svg>&x;</svg>',
            b'<?xml-stylesheet href="https://example.com/a.css"?><svg/>',
            b'<svg><animate attributeName="href" to="https://example.com/"/></svg>',
            b'<svg><unrecognized-element/>',
        ]
        for data in examples:
            with self.subTest(data=data):
                self.assertEqual(build.image_extension(data), ".svg")


if __name__ == "__main__":
    unittest.main()
