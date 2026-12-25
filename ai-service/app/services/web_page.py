"""Lecture d'une page web publique dont un candidat donne l'adresse (AI-TRACK-01).

Le serveur ne doit jamais atteindre le réseau interne pour le compte d'un utilisateur (SSRF) : le nom est résolu ici, chaque
adresse doit être publique, et la connexion part vers l'adresse vérifiée, pas vers le nom. Chaque redirection repasse par là.
Une seule page est lue, à la demande du candidat, sous un nom de client franc et sans contourner une page de connexion.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import re
import socket
from dataclasses import dataclass, field
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

log = logging.getLogger(__name__)

TIMEOUT_SECONDS = 10.0
MAX_BYTES = 3_000_000
MAX_REDIRECTS = 4
USER_AGENT = "SmartRecruit/1.0 (lecture d'une offre a la demande d'un candidat)"

_PORTS = {"http": 80, "https": 443}


class PageError(Exception):
    """Page illisible ; le message s'adresse au candidat."""


@dataclass
class WebPage:
    url: str
    title: str = ""
    site_name: str = ""
    text: str = ""
    # Données structurées de la page (schema.org), telles quelles.
    json_ld: list = field(default_factory=list)


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address) and (ip not in ipaddress.ip_network("2000::/3") or ip.sixtofour):
        # Hors de 2000::/3, ou 2002::/16 : une adresse IPv4 peut s'y cacher.
        return False
    return ip.is_global and not ip.is_multicast


async def resolve(host: str, port: int) -> list[str]:
    found = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [info[4][0] for info in found]


async def _public_address(url: str) -> tuple[str, str]:
    """(adresse IP vérifiée, nom d'hôte) ; PageError si le serveur ne doit pas l'appeler."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as exc:
        raise PageError("Cette adresse n'est pas valide.") from exc
    if parts.scheme not in _PORTS or not parts.hostname or parts.username is not None or port not in (None, _PORTS[parts.scheme]):
        raise PageError("Cette adresse n'est pas valide.")
    try:
        addresses = await resolve(parts.hostname, _PORTS[parts.scheme])
    except (OSError, UnicodeError) as exc:
        raise PageError("Ce site est introuvable : vérifiez l'adresse.") from exc
    if not addresses or not all(is_public(address) for address in addresses):
        raise PageError("Cette adresse n'est pas valide.")
    return addresses[0], parts.hostname


async def _get(client: httpx.AsyncClient, url: str) -> tuple[httpx.Response, bytes]:
    address, host = await _public_address(url)
    target = httpx.URL(url).copy_with(host=address)
    headers = {"Host": host, "User-Agent": USER_AGENT, "Accept": "text/html", "Accept-Language": "fr,en;q=0.8"}
    # Le certificat est vérifié pour le nom demandé, pas pour l'adresse IP.
    request = client.build_request("GET", target, headers=headers, extensions={"sni_hostname": host})
    response = await client.send(request, stream=True)
    body = bytearray()
    try:
        if response.is_success:
            async for chunk in response.aiter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    raise PageError("Cette page est trop lourde pour être lue.")
    finally:
        await response.aclose()
    return response, bytes(body)


async def fetch_page(url: str, transport: httpx.AsyncBaseTransport | None = None) -> WebPage:
    # trust_env : un proxy referait la résolution du nom, donc sans la vérification.
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS), httpx.AsyncClient(
                transport=transport, timeout=TIMEOUT_SECONDS, follow_redirects=False, trust_env=False) as client:
            for _ in range(MAX_REDIRECTS + 1):
                response, body = await _get(client, url)
                if not response.is_redirect:
                    break
                url = urljoin(url, response.headers["location"])
            else:
                raise PageError("Ce site renvoie sans fin vers d'autres pages.")
    except (httpx.HTTPError, TimeoutError) as exc:
        log.info("Offre externe : page illisible (%s)", type(exc).__name__)
        raise PageError("Ce site ne répond pas.") from exc
    if not response.is_success:
        raise PageError("Ce site refuse la lecture automatique de cette page.")
    if "html" not in response.headers.get("content-type", "text/html"):
        raise PageError("Cette adresse ne mène pas à une page web.")
    return read_html(body.decode(response.charset_encoding or "utf-8", errors="replace"), url)


# ───── HTML ─────

_SKIPPED = {"script", "style", "noscript", "template", "svg", "nav", "header", "footer", "form", "button", "select", "iframe"}
_BLOCKS = {"p", "div", "br", "li", "ul", "ol", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "table", "dt", "dd",
           "main", "aside", "blockquote", "hr"}
_VOID = {"br", "hr", "img", "input", "meta", "link", "source", "area", "base", "col", "embed", "track", "wbr"}


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.meta: dict[str, str] = {}
        self.title = ""
        self.scripts: list[str] = []
        self._skipping: list[str] = []
        self._capture: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {name: value or "" for name, value in attrs}
        if tag == "meta":
            self.meta.setdefault(values.get("property") or values.get("name", ""), values.get("content", ""))
        elif tag == "title" and not self.title:
            self._capture = "title"
        elif tag == "script" and values.get("type", "").lower() == "application/ld+json":
            self._capture = "json"
            self.scripts.append("")
        if tag in _SKIPPED:
            self._skipping.append(tag)
        elif tag in _BLOCKS:
            self.parts.append("\n- " if tag == "li" else "\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("title", "script"):
            self._capture = None
        if tag in self._skipping:
            # Une balise mal fermée à l'intérieur ne doit pas masquer le reste de la page.
            del self._skipping[self._skipping.index(tag):]
        elif tag in _BLOCKS and tag not in _VOID:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._capture == "title":
            self.title += data
        elif self._capture == "json":
            self.scripts[-1] += data
        elif not self._skipping:
            self.parts.append(re.sub(r"\s+", " ", data))


def tidy(text: str) -> str:
    """Lignes sans espaces inutiles, une ligne vide au plus entre deux paragraphes."""
    lines = [re.sub(r"[ \t\xa0\u202f]+", " ", line).strip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    lines = [line for line in lines if line not in ("-", "•", "·")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def html_to_text(html: str) -> str:
    reader = _Reader()
    # Certains sites échappent le HTML de leurs données structurées une deuxième fois.
    reader.feed(unescape(html) if "<" not in html else html)
    reader.close()
    return tidy("".join(reader.parts))


def read_html(html: str, url: str) -> WebPage:
    reader = _Reader()
    reader.feed(html)
    reader.close()
    data = []
    for script in reader.scripts:
        try:
            data.append(json.loads(script, strict=False))
        except (ValueError, RecursionError):
            continue
    return WebPage(url=url, title=tidy(reader.meta.get("og:title") or reader.title), site_name=tidy(reader.meta.get("og:site_name", "")),
                   text=tidy("".join(reader.parts)), json_ld=data)
