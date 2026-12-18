# -*- coding: utf-8 -*-
"""Lecture des e-mails capturés par MailHog (BE-NOTIF-02), partagée par e2e_full.py et seed/seed_demo.py.

docker compose démarre MailHog (interface et API sur http://localhost:8025) : les services y envoient les liens
de vérification d'adresse, de réinitialisation du mot de passe et d'invitation.
"""
import base64
import email.header
import os
import quopri
import re
import time

import httpx

MAILHOG = os.environ.get("MAILHOG_URL", "http://localhost:8025")
_http = httpx.Client(timeout=10)


def available():
    try:
        return _http.get(f"{MAILHOG}/api/v2/messages", params={"limit": 1}).status_code == 200
    except httpx.HTTPError:
        return False


def _header(message, name):
    values = message["Content"]["Headers"].get(name) or [""]
    return str(email.header.make_header(email.header.decode_header(values[0])))


def _body(message):
    raw = message["Content"]["Body"]
    encoding = _header(message, "Content-Transfer-Encoding").strip().lower()
    if encoding == "quoted-printable":
        return quopri.decodestring(raw.encode("ascii", "replace")).decode("utf-8", "replace")
    if encoding == "base64":
        return base64.b64decode(raw).decode("utf-8", "replace")
    return raw


def messages_to(address):
    """E-mails reçus par `address`, du plus récent au plus ancien : [{"subject", "body", "created"}]."""
    response = _http.get(f"{MAILHOG}/api/v2/search", params={"kind": "to", "query": address, "limit": 50})
    response.raise_for_status()
    wanted = address.strip().lower()
    items = [{"subject": _header(m, "Subject"), "body": _body(m), "created": m.get("Created", "")}
             for m in response.json().get("items", [])
             if wanted in (to.strip().lower() for to in (m.get("Raw") or {}).get("To") or [])]
    return sorted(items, key=lambda m: m["created"], reverse=True)


def wait_for(address, subject_part, newer_than=0, timeout=30):
    """Attend un e-mail de `address` dont le sujet contient `subject_part` ; `newer_than` = nombre déjà reçu."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        found = [m for m in messages_to(address) if subject_part.lower() in m["subject"].lower()]
        if len(found) > newer_than:
            return found[0]
        time.sleep(0.5)
    return None


def count(address, subject_part):
    return len([m for m in messages_to(address) if subject_part.lower() in m["subject"].lower()])


def token_in(message, page):
    """Jeton du lien `<frontend>/<page>?token=...` contenu dans l'e-mail."""
    if not message:
        return None
    match = re.search(rf"/{re.escape(page)}\?token=([A-Za-z0-9_\-]+)", message["body"])
    return match.group(1) if match else None


VERIFY_SUBJECT = "Confirmez votre adresse"
RESET_SUBJECT = "Réinitialisation de votre mot de passe"
INVITATION_SUBJECT = "Invitation à rejoindre"
STATUS_SUBJECT = "Votre candidature SmartRecruit"
