import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build


class BuildTests(unittest.TestCase):
    def test_build_archives_images_and_resolves_roles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            scripts = root / "scripts" / "Grün"
            scripts.mkdir(parents=True)
            url = "https://example.com/image.png"
            svg_url = "https://example.com/background.svg"
            script = [
                {"id": "_meta", "name": "Example", "author": "Author", "version": "2",
                 "logo": url, "background": svg_url},
                "washerwoman",
                {"id": "custom", "name": "Custom", "team": "demon", "ability": "Ability", "image": [url]},
            ]
            (scripts / "example.json").write_text(json.dumps(script), encoding="utf-8")
            roles = [{"id": "washerwoman", "name": "Washerwoman", "team": "townsfolk", "ability": "Knows a role."}]
            png = b"\x89PNG\r\n\x1a\nexample"
            svg = b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'

            def fetch(url, limit, image=False):
                return (svg if url == svg_url else png) if image else json.dumps(roles).encode()

            with patch.object(build, "SCRIPTS", root / "scripts"), \
                 patch.object(build, "ARCHIVE", root / "archive"), \
                 patch.object(build, "DIST", root / "dist"), \
                 patch.object(build, "fetch", side_effect=fetch) as mocked_fetch, \
                 patch.dict(os.environ, {"SITE_URL": "https://example.github.io/repo"}):
                build.build()
                result = json.loads((root / "dist" / "catalogue.json").read_text())[0]
                self.assertEqual((result["name"], result["difficulty"], result["version"]), ("Example", "Grün", "2"))
                self.assertEqual(result["characters"][0]["ability"], "Knows a role.")
                archived = result["json"][0]["logo"]
                self.assertTrue(archived.startswith("https://example.github.io/repo/image-archive/"))
                self.assertEqual(result["json"][2]["image"], [archived])
                background = result["json"][0]["background"]
                self.assertTrue(background.endswith(".svg"))
                self.assertEqual((root / "dist" / "image-archive" / background.rsplit("/", 1)[-1]).read_bytes(), svg)
                self.assertEqual(mocked_fetch.call_count, 3)
                build.build()
                self.assertEqual(mocked_fetch.call_count, 4)

    def test_rejects_private_image_hosts_and_non_images(self):
        with self.assertRaises(ValueError):
            build.validate_image_url("http://127.0.0.1/image.png")
        with self.assertRaises(ValueError):
            build.image_extension(b"<html></html>")

    def test_svg_formats_and_safe_local_references(self):
        examples = [
            b"<svg></svg>",
            b'\xef\xbb\xbf<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">'
            b'<defs><linearGradient id="g"/></defs><style>rect { fill: url(#g) }</style>'
            b'<rect fill="url(#g)"/></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"/>'.encode("utf-16"),
        ]
        for data in examples:
            with self.subTest(data=data):
                self.assertEqual(build.image_extension(data), ".svg")

    def test_rejects_unsafe_svg(self):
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
        ]
        for data in examples:
            with self.subTest(data=data), self.assertRaises(ValueError):
                build.image_extension(data)


if __name__ == "__main__":
    unittest.main()
