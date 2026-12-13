#!/usr/bin/env python3
"""Build the static catalogue from scripts/."""

import base64
import copy
import hashlib
import http.client
import ipaddress
import json
import logging
import os
import re
import shutil
import socket
import sys
import tempfile
import urllib.request
import zlib
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent
SCRIPTS = ROOT / "scripts"
ARCHIVE = ROOT / "image-archive"
DIST = ROOT / "dist"
ROLES_URL = "https://raw.githubusercontent.com/ThePandemoniumInstitute/botc-release/main/resources/data/roles.json"
logger = logging.getLogger(__name__)


def validate_image_url(url):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError(f"Image must be a public HTTP(S) URL: {url}")
    addresses = socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    if not addresses or any(not ipaddress.ip_address(address[4][0]).is_global for address in addresses):
        raise ValueError(f"Image host must resolve to public addresses: {url}")


class ImageRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_image_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, limit, image=False):
    request = urllib.request.Request(url, headers={"User-Agent": "botc-scripts-builder"})
    if image:
        validate_image_url(url)
    opener = urllib.request.build_opener(ImageRedirectHandler()) if image else urllib.request.build_opener()
    with opener.open(request, timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"Download too large: {url}")
    return data


def parse_roles(data):
    roles = json.loads(data)
    if not isinstance(roles, list) or any(
        not isinstance(role, dict) or not isinstance(role.get("id"), str) for role in roles
    ):
        raise ValueError("Official role catalogue must be an array of objects with string IDs")
    return {role["id"]: role for role in roles}


def load_roles():
    cache = ROOT / "role-catalogue.json"
    logger.info("Downloading official role catalogue")
    try:
        data = fetch(ROLES_URL, 5 * 1024 * 1024)
        roles = parse_roles(data)
    except (OSError, ValueError, http.client.HTTPException):
        if not cache.exists():
            raise
        logger.warning("Official role catalogue download failed; using stale cached version from %s",
                       cache, exc_info=True)
        return parse_roles(cache.read_bytes())
    with tempfile.NamedTemporaryFile(dir=cache.parent, delete=False) as temporary:
        temporary_path = Path(temporary.name)
        try:
            temporary.write(data)
            temporary.close()
            temporary_path.replace(cache)
        finally:
            temporary_path.unlink(missing_ok=True)
    return roles


def image_extension(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return ".webp"
    encoding = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    if re.search(r"<(?:[\w.-]+:)?svg(?:\s|/?>)", data.decode(encoding, errors="replace")):
        return ".svg"
    raise ValueError("Only PNG, JPEG, GIF, WebP, and SVG images are supported")


def archive_image(url, base_url):
    if not isinstance(url, str) or not url:
        return url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError(f"Image must be an absolute HTTP(S) URL: {url}")
    key = hashlib.sha256(url.encode()).hexdigest()
    existing = sorted(ARCHIVE.glob(key + ".*"))
    if existing:
        logger.info("Using archived image: %s%s", parsed.hostname, parsed.path)
        image = existing[0]
    else:
        logger.info("Downloading image: %s%s", parsed.hostname, parsed.path)
        try:
            data = fetch(url, 10 * 1024 * 1024, image=True)
        except (OSError, http.client.HTTPException):
            logger.warning("Image download failed; retrying via wsrv.nl: %s%s",
                           parsed.hostname, parsed.path, exc_info=True)
            data = None
        if data is not None:
            try:
                extension = image_extension(data)
            except ValueError:
                logger.warning("Unsupported image data; retrying via wsrv.nl: %s%s",
                               parsed.hostname, parsed.path, exc_info=True)
                data = None
        if data is None:
            data = fetch("https://wsrv.nl/?url=" + quote(url, safe=""), 10 * 1024 * 1024, image=True)
            extension = image_extension(data)
        image = ARCHIVE / (key + extension)
        image.write_bytes(data)
    return f"{base_url}/image-archive/{image.name}"


def map_script_images(script, transform):
    for item in script:
        if not isinstance(item, dict):
            continue
        fields = ("logo", "background") if item.get("id") == "_meta" else ("image",)
        for field in fields:
            if field in item:
                value = item[field]
                item[field] = ([transform(url, item, field) for url in value]
                               if isinstance(value, list) else transform(value, item, field))


def archive_script_images(script, base_url, script_path):
    errors = []

    def archive(url, item, field):
        try:
            return archive_image(url, base_url)
        except (OSError, ValueError, http.client.HTTPException) as error:
            context = f"{script_path}: {item.get('id', 'unknown')}.{field}"
            logger.exception("Image archival failed for %s", context)
            errors.append(f"{context}: {error}")
            return url

    map_script_images(script, archive)
    return errors


def parse_script_folder(folder):
    match = re.fullmatch(r"([^\[\]]+?) - ([^\[\]]+?)((?:\s*\[[^\[\]]+\])*)", folder)
    if match:
        name, author, suffix = match.groups()
        tags = [tag.strip() for tag in re.findall(r"\[([^\[\]]+)\]", suffix)]
        if name.strip() and author.strip() and all(tags):
            return name.strip(), author.strip(), tags
    raise ValueError(f"Invalid script folder {folder!r}: expected 'Script Name - Author [tag]'")


def script_viewer_url(script, base_url):
    viewer_script = copy.deepcopy(script)
    archive_prefix = f"{base_url}/image-archive/"

    def viewer_image(url, item, field):
        if isinstance(url, str) and url.startswith(archive_prefix):
            # The viewer allows GitHub raw images, but not our Pages host.
            return ("https://raw.githubusercontent.com/IIIMADDINIII/botc-scripts/HEAD/image-archive/"
                    + url[len(archive_prefix):])
        return url

    map_script_images(viewer_script, viewer_image)
    data = json.dumps(viewer_script, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressor = zlib.compressobj(wbits=-15)
    compressed = compressor.compress(data) + compressor.flush()
    encoded = base64.urlsafe_b64encode(compressed).decode("ascii")
    return f"https://botc-script-viewer.sthom.kiwi/json/{encoded}/"


def build():
    base_url = os.environ.get("SITE_URL", "http://localhost:8000").rstrip("/")
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.query or parsed.fragment:
        raise ValueError("SITE_URL must be an absolute HTTP(S) URL without a query or fragment")
    ARCHIVE.mkdir(exist_ok=True)
    shutil.rmtree(DIST, ignore_errors=True)
    DIST.mkdir()
    for name in ("index.html", "app.js", "style.css", "tags.json"):
        shutil.copy(ROOT / "site" / name, DIST / name)

    paths = sorted(SCRIPTS.rglob("*.json")) if SCRIPTS.exists() else []
    folders = {}
    if SCRIPTS.exists():
        for path in sorted(SCRIPTS.iterdir()):
            if path.is_dir():
                folders[path.name] = parse_script_folder(path.name)
    logger.info("Found %d scripts", len(paths))
    roles = {}
    if paths:
        roles = load_roles()
    catalogue = {}
    image_errors = []
    for index, path in enumerate(paths, 1):
        logger.info("Processing script %d/%d: scripts/%s", index, len(paths), path.relative_to(SCRIPTS))
        try:
            relative = path.relative_to(SCRIPTS)
            if len(relative.parts) != 2:
                raise ValueError("Expected scripts/<script name> - <author> [tag]/<version>.json")
            folder = relative.parent.name
            name, author, tags = folders[folder]
            script = json.loads(path.read_text(encoding="utf-8-sig"))
            if not isinstance(script, list):
                raise ValueError("Expected a JSON array")
            image_errors.extend(archive_script_images(script, base_url, Path("scripts") / path.relative_to(SCRIPTS)))
            characters = []
            for item in script:
                if isinstance(item, str):
                    role = roles.get(item, {"id": item, "name": item})
                elif isinstance(item, dict) and item.get("id") != "_meta":
                    role = {**roles.get(item.get("id"), {}), **item}
                else:
                    continue
                characters.append(role)
            identity = json.dumps([name, author], ensure_ascii=False, separators=(",", ":"))
            key = hashlib.sha256(identity.encode()).hexdigest()[:20]
            if any(existing["id"] == key for other, existing in catalogue.items() if other != folder):
                raise ValueError(f"Multiple folders have the script name {name!r} and author {author!r}")
            group = catalogue.setdefault(folder, {
                "id": key, "legacyId": hashlib.sha256(name.encode()).hexdigest()[:20],
                "name": name, "author": author, "tags": tags, "versions": [],
            })
            group["versions"].append({
                "version": path.stem,
                "characters": characters, "json": script, "viewerUrl": script_viewer_url(script, base_url),
            })
        except Exception as error:
            raise ValueError(f"{path.relative_to(ROOT)}: {error}") from error
    if image_errors:
        raise ValueError(f"{len(image_errors)} image(s) could not be archived:\n" + "\n".join(image_errors))
    catalogue = sorted(catalogue.values(), key=lambda item: (item["name"].casefold(), item["author"].casefold()))
    logger.info("Writing catalogue and copying archived images")
    (DIST / "catalogue.json").write_text(json.dumps(catalogue, ensure_ascii=False), encoding="utf-8")
    shutil.copytree(ARCHIVE, DIST / "image-archive")
    logger.info("Built %d scripts in %s", len(catalogue), DIST)


def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    try:
        build()
    except Exception:
        logger.exception("Build failed")
        sys.exit(1)


if __name__ == "__main__":
    main()
