#!/usr/bin/env python3
"""Build the static catalogue from scripts/."""

import hashlib
import ipaddress
import json
import os
import re
import shutil
import socket
import sys
import urllib.request
import xml.parsers.expat
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent
SCRIPTS = ROOT / "scripts"
ARCHIVE = ROOT / "image-archive"
DIST = ROOT / "dist"
ROLES_URL = "https://raw.githubusercontent.com/ThePandemoniumInstitute/botc-release/main/resources/data/roles.json"
DIFFICULTIES = ("Junior", "Grün", "Gelb", "Rot", "Homebrew", "changed rules", "playtest")
SVG_NAMESPACE = "http://www.w3.org/2000/svg"
SVG_ELEMENTS = frozenset("""
    svg g defs symbol use image switch a title desc metadata
    path rect circle ellipse line polyline polygon text tspan textPath
    linearGradient radialGradient stop pattern clipPath mask marker
    filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix
    feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood
    feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode
    feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile
    feTurbulence style
""".split())
LOCAL_CSS_URL = re.compile(r"url\s*\(\s*(['\"]?)#[\w:.-]+\1\s*\)", re.IGNORECASE)


def validate_svg(data):
    parser = xml.parsers.expat.ParserCreate(namespace_separator=" ")
    depth = 0
    style_text = None

    def reject(*args):
        raise ValueError("SVG contains unsupported or unsafe content")

    def check_css(value):
        if "\\" in value or "/*" in value or "@" in value:
            reject()
        if re.search(r"(?:url|image|image-set|src)\s*\(", LOCAL_CSS_URL.sub("", value), re.IGNORECASE):
            reject()

    def start(name, attrs):
        nonlocal depth, style_text
        if style_text is not None:
            reject()
        parts = name.split(" ")
        namespace, tag = (parts[0], parts[1]) if len(parts) == 2 else ("", parts[0])
        if namespace not in ("", SVG_NAMESPACE) or tag not in SVG_ELEMENTS or (depth == 0 and tag != "svg"):
            reject()
        depth += 1
        if tag == "style":
            style_text = []
        for name, value in attrs.items():
            parts = name.split(" ")
            attr = parts[-1]
            if len(parts) == 2 and parts[0] not in (
                "http://www.w3.org/1999/xlink", "http://www.w3.org/XML/1998/namespace"
            ):
                reject()
            if len(parts) == 2 and parts[0] == "http://www.w3.org/XML/1998/namespace" and attr == "base":
                reject()
            if attr.lower().startswith("on"):
                reject()
            if attr == "href" and not value.startswith("#"):
                reject()
            check_css(value)

    def end(name):
        nonlocal depth, style_text
        depth -= 1
        if name.split(" ")[-1] == "style":
            check_css("".join(style_text))
            style_text = None

    def text(value):
        if style_text is not None:
            style_text.append(value)

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = text
    parser.StartDoctypeDeclHandler = reject
    parser.ProcessingInstructionHandler = reject
    try:
        parser.Parse(data, True)
    except xml.parsers.expat.ExpatError as error:
        raise ValueError("Invalid SVG image") from error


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


def image_extension(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return ".webp"
    validate_svg(data)
    return ".svg"


def archive_image(url, base_url):
    if not isinstance(url, str) or not url:
        return url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError(f"Image must be an absolute HTTP(S) URL: {url}")
    key = hashlib.sha256(url.encode()).hexdigest()
    existing = sorted(ARCHIVE.glob(key + ".*"))
    if existing:
        image = existing[0]
    else:
        data = fetch(url, 10 * 1024 * 1024, image=True)
        image = ARCHIVE / (key + image_extension(data))
        image.write_bytes(data)
    return f"{base_url}/image-archive/{image.name}"


def archive_script_images(script, base_url):
    for item in script:
        if not isinstance(item, dict):
            continue
        fields = ("logo", "background") if item.get("id") == "_meta" else ("image",)
        for field in fields:
            if field in item:
                value = item[field]
                item[field] = ([archive_image(url, base_url) for url in value]
                               if isinstance(value, list) else archive_image(value, base_url))


def build():
    base_url = os.environ.get("SITE_URL", "http://localhost:8000").rstrip("/")
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.query or parsed.fragment:
        raise ValueError("SITE_URL must be an absolute HTTP(S) URL without a query or fragment")
    ARCHIVE.mkdir(exist_ok=True)
    shutil.rmtree(DIST, ignore_errors=True)
    DIST.mkdir()
    for name in ("index.html", "script.html", "app.js", "style.css"):
        shutil.copy(ROOT / "site" / name, DIST / name)

    paths = sorted(SCRIPTS.rglob("*.json")) if SCRIPTS.exists() else []
    roles = {}
    if paths:
        roles = {role["id"]: role for role in json.loads(fetch(ROLES_URL, 5 * 1024 * 1024))}
    catalogue = []
    for path in paths:
        try:
            script = json.loads(path.read_text(encoding="utf-8-sig"))
            if not isinstance(script, list):
                raise ValueError("Expected a JSON array")
            archive_script_images(script, base_url)
            meta = next((item for item in script if isinstance(item, dict) and item.get("id") == "_meta"), {})
            difficulty = str(meta.get("difficulty", ""))
            if not difficulty:
                difficulty = next((part for part in path.relative_to(SCRIPTS).parts[:-1]
                                   if part.casefold() in {d.casefold() for d in DIFFICULTIES}), "")
            difficulty = next((d for d in DIFFICULTIES if d.casefold() == difficulty.casefold()), "Uncategorized")
            characters = []
            for item in script:
                if isinstance(item, str):
                    role = roles.get(item, {"id": item, "name": item})
                elif isinstance(item, dict) and item.get("id") != "_meta":
                    role = {**roles.get(item.get("id"), {}), **item}
                else:
                    continue
                role = dict(role)
                if not role.get("image") and role.get("edition") and role.get("id") in roles:
                    alignment = "e" if role.get("team") in ("minion", "demon") else "g"
                    role["image"] = ("https://raw.githubusercontent.com/ThePandemoniumInstitute/"
                                     f"botc-release/main/resources/characters/{quote(role['edition'])}/{quote(role['id'])}_{alignment}.webp")
                characters.append(role)
            key = hashlib.sha256(path.relative_to(SCRIPTS).as_posix().encode()).hexdigest()[:20]
            catalogue.append({
                "id": key, "name": meta.get("name") or path.stem,
                "author": meta.get("author") or "Unknown",
                "version": str(meta.get("version") or "—"), "difficulty": difficulty,
                "characters": characters, "meta": meta, "json": script,
            })
        except Exception as error:
            raise ValueError(f"{path.relative_to(ROOT)}: {error}") from error
    catalogue.sort(key=lambda item: str(item["name"]).casefold())
    (DIST / "catalogue.json").write_text(json.dumps(catalogue, ensure_ascii=False), encoding="utf-8")
    shutil.copytree(ARCHIVE, DIST / "image-archive")
    print(f"Built {len(catalogue)} scripts in {DIST}")


if __name__ == "__main__":
    try:
        build()
    except Exception as error:
        print(f"Build failed: {error}", file=sys.stderr)
        sys.exit(1)
