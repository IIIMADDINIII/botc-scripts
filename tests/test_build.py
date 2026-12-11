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
            script = [
                {"id": "_meta", "name": "Example", "author": "Author", "version": "2", "logo": url},
                "washerwoman",
                {"id": "custom", "name": "Custom", "team": "demon", "ability": "Ability", "image": [url]},
            ]
            (scripts / "example.json").write_text(json.dumps(script), encoding="utf-8")
            roles = [{"id": "washerwoman", "name": "Washerwoman", "team": "townsfolk", "ability": "Knows a role."}]
            png = b"\x89PNG\r\n\x1a\nexample"

            def fetch(url, limit, image=False):
                return png if image else json.dumps(roles).encode()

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
                self.assertEqual(mocked_fetch.call_count, 2)
                build.build()
                self.assertEqual(mocked_fetch.call_count, 3)

    def test_rejects_private_image_hosts_and_non_images(self):
        with self.assertRaises(ValueError):
            build.validate_image_url("http://127.0.0.1/image.png")
        with self.assertRaises(ValueError):
            build.image_extension(b"<svg></svg>")


if __name__ == "__main__":
    unittest.main()
