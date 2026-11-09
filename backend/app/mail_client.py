"""Mail: your inbox in SMARAN, over IMAP and SMTP, with any provider.

Gmail, Outlook, Yahoo, Zoho, iCloud - or any server - signed in with an app
password (the provider's own setting for apps like this one). The password
is sealed with Windows DPAPI (app/secret_store.py) and only ever sent to that
provider. Nothing is sent anywhere else.

What it does: folders, the newest messages, search, reading (as text - remote
images and HTML are not loaded, so a sender cannot tell you opened it), saving
an attachment to the Drive, a reply drafted by the model, sending, and moving
to the trash.

What it will not do on its own: send. Sending is one request that only the
Send button makes, after you have read the message you are sending; no agent,
dot or model can call it. "Delete" moves to the trash, never erases.
"""
from __future__ import annotations

import email
import email.policy
import email.utils
import html as html_lib
import imaplib
import json
import os
import re
import secrets
import smtplib
import socket
import ssl
import threading
import time
from email.header import decode_header, make_header
from email.message import EmailMessage
from typing import Callable, Dict, List, Optional

from app.config import settings

TIMEOUT = 25
MAX_LIST = 100
_lock = threading.Lock()

#: Where the common providers keep their servers. Anything else is typed in.
PRESETS = {
    "gmail.com": ("imap.gmail.com", 993, "smtp.gmail.com", 465, "ssl"),
    "googlemail.com": ("imap.gmail.com", 993, "smtp.gmail.com", 465, "ssl"),
    "outlook.com": ("outlook.office365.com", 993, "smtp.office365.com", 587, "starttls"),
    "hotmail.com": ("outlook.office365.com", 993, "smtp.office365.com", 587, "starttls"),
    "live.com": ("outlook.office365.com", 993, "smtp.office365.com", 587, "starttls"),
    "msn.com": ("outlook.office365.com", 993, "smtp.office365.com", 587, "starttls"),
    "yahoo.com": ("imap.mail.yahoo.com", 993, "smtp.mail.yahoo.com", 465, "ssl"),
    "yahoo.co.in": ("imap.mail.yahoo.com", 993, "smtp.mail.yahoo.com", 465, "ssl"),
    "zoho.com": ("imap.zoho.com", 993, "smtp.zoho.com", 465, "ssl"),
    "zoho.in": ("imap.zoho.in", 993, "smtp.zoho.in", 465, "ssl"),
    "icloud.com": ("imap.mail.me.com", 993, "smtp.mail.me.com", 587, "starttls"),
    "me.com": ("imap.mail.me.com", 993, "smtp.mail.me.com", 587, "starttls"),
}
#: Where each provider explains its app passwords.
APP_PASSWORD_HELP = {
    "imap.gmail.com": "https://myaccount.google.com/apppasswords",
    "outlook.office365.com": "https://account.microsoft.com/security",
    "imap.mail.yahoo.com": "https://login.yahoo.com/account/security",
    "imap.mail.me.com": "https://appleid.apple.com/account/manage",
}


class MailError(RuntimeError):
    """A message written to be shown to the person."""


# --- decoding, shared with dot_triggers.py ---------------------------------------

def header_text(value) -> str:
    try:
        return str(make_header(decode_header(value or "")))
    except Exception:  # noqa: BLE001 - a broken header is still shown
        return str(value or "")


def html_to_text(markup: str) -> str:
    markup = re.sub(r"(?is)<(script|style|head)\b.*?</\1>", " ", markup or "")
    markup = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", markup)
    text = html_lib.unescape(re.sub(r"<[^>]+>", " ", markup))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n\s*\n+", "\n\n", text)).strip()


def plain_body(message, html_fallback: bool = True) -> str:
    """The message as text: its plain part, else its HTML made into text."""
    plain = html_part = None
    for part in (message.walk() if message.is_multipart() else [message]):
        if part.get_filename() or part.get_content_maintype() == "multipart":
            continue
        kind = part.get_content_type()
        if kind == "text/plain" and plain is None:
            plain = part
        elif kind == "text/html" and html_part is None:
            html_part = part
    chosen = plain or (html_part if html_fallback else None)
    if chosen is None:
        return "(no plain text part)"
    payload = chosen.get_payload(decode=True) or b""
    text = payload.decode(chosen.get_content_charset() or "utf-8", errors="replace")
    if chosen is html_part:
        text = html_to_text(text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# --- accounts ---------------------------------------------------------------------

def _path() -> str:
    return os.path.join(settings.DATA_DIR, "mail_accounts.json")


def _load() -> Dict[str, Dict]:
    try:
        with open(_path(), encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(accounts: Dict[str, Dict]) -> None:
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    tmp = _path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(accounts, fh, indent=1)
    os.replace(tmp, _path())


def public(account: Dict) -> Dict:
    out = {k: v for k, v in account.items() if k != "password"}
    out["help"] = APP_PASSWORD_HELP.get(account.get("imap_host", ""))
    return out


def preset_for(address: str) -> Optional[Dict]:
    domain = address.rsplit("@", 1)[-1].lower().strip()
    found = PRESETS.get(domain)
    if not found:
        return None
    return dict(zip(("imap_host", "imap_port", "smtp_host", "smtp_port", "smtp_security"), found))


Connect = Callable[[Dict], object]


def _imap(account: Dict):
    box = imaplib.IMAP4_SSL(account["imap_host"], int(account["imap_port"]), timeout=TIMEOUT,
                            ssl_context=ssl.create_default_context())
    from app import secret_store
    box.login(account["user"], secret_store.open_secret(account["password"]))
    return box


def _smtp(account: Dict):
    from app import secret_store
    context = ssl.create_default_context()
    if account.get("smtp_security") == "starttls":
        server = smtplib.SMTP(account["smtp_host"], int(account["smtp_port"]), timeout=TIMEOUT)
        server.starttls(context=context)
    else:
        server = smtplib.SMTP_SSL(account["smtp_host"], int(account["smtp_port"]), timeout=TIMEOUT, context=context)
    server.login(account["user"], secret_store.open_secret(account["password"]))
    return server


def _friendly(exc: Exception, what: str) -> MailError:
    text = str(exc)
    if isinstance(exc, (imaplib.IMAP4.error, smtplib.SMTPAuthenticationError)) and \
            re.search(r"auth|login|credential|password|invalid", text, re.I):
        return MailError("%s refused the sign-in. Use an app password (the provider's setting for apps), not "
                         "your normal password." % what)
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return MailError("%s did not answer in time." % what)
    if isinstance(exc, OSError):
        return MailError("%s could not be reached (%s)." % (what, text[:120]))
    return MailError("%s: %s" % (what, text[:200]))


def add_account(address: str, password: str, name: str = "", imap_host: str = "", imap_port: int = 993,
                smtp_host: str = "", smtp_port: int = 465, smtp_security: str = "ssl", user: str = "",
                imap=None, smtp=None) -> Dict:
    """Signs in to both servers first, so a wrong setting fails here, not later."""
    from app import secret_store
    address = address.strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address):
        raise MailError("That is not an email address.")
    if not password:
        raise MailError("Enter the app password.")
    preset = preset_for(address) or {}
    account = {
        "id": secrets.token_hex(5), "address": address, "name": name.strip()[:80],
        "imap_host": (imap_host or preset.get("imap_host", "")).strip(),
        "imap_port": int(imap_port if imap_host else preset.get("imap_port", imap_port)),
        "smtp_host": (smtp_host or preset.get("smtp_host", "")).strip(),
        "smtp_port": int(smtp_port if smtp_host else preset.get("smtp_port", smtp_port)),
        "smtp_security": (smtp_security if smtp_host else preset.get("smtp_security", smtp_security)),
        "user": (user or address).strip(), "password": secret_store.seal(password), "added": time.time(),
    }
    if not account["imap_host"] or not account["smtp_host"]:
        raise MailError("Enter the IMAP and SMTP server names for this provider.")
    if account["smtp_security"] not in ("ssl", "starttls"):
        raise MailError("Sending must be encrypted: SSL or STARTTLS.")
    try:
        (imap or _imap)(account).logout()
    except MailError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc, "The incoming server (IMAP)") from exc
    try:
        (smtp or _smtp)(account).quit()
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc, "The outgoing server (SMTP)") from exc
    with _lock:
        accounts = _load()
        accounts[account["id"]] = account
        _save(accounts)
    return public(account)


def accounts() -> List[Dict]:
    return [public(a) for a in sorted(_load().values(), key=lambda a: a["added"])]


def account(account_id: str) -> Dict:
    found = _load().get(account_id or "")
    if not found:
        raise MailError("There is no such mail account.")
    return found


def remove_account(account_id: str) -> None:
    with _lock:
        accounts_ = _load()
        if accounts_.pop(account_id, None) is None:
            raise MailError("There is no such mail account.")
        _save(accounts_)


# --- reading ----------------------------------------------------------------------

def _quote(folder: str) -> str:
    return '"%s"' % folder.replace("\\", "\\\\").replace('"', '\\"')


def _session(account_id: str, imap=None):
    acc = account(account_id)
    try:
        return acc, (imap or _imap)(acc)
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc, "The incoming server (IMAP)") from exc


def _folder_name(line: str) -> Optional[str]:
    """The name at the end of a LIST line: (\\HasNoChildren \\Trash) "/" "Trash".
    Quoted first - tried the other way, ' "Trash"' matched as a bare word and
    the quotes became part of the name, so moving to the trash failed."""
    m = re.search(r'"([^"]*)"\s*$', line) or re.search(r'\s(\S+)\s*$', line)
    return m.group(1) if m else None


def _special(box, flag: str) -> Optional[str]:
    status, rows = box.list()
    for row in rows or []:
        line = row.decode("utf-8", "replace") if isinstance(row, bytes) else str(row)
        if re.search(r"(^|[\s(])%s([\s)]|$)" % re.escape(flag), line, re.I):
            return _folder_name(line)
    return None


def folders(account_id: str, imap=None) -> List[str]:
    _, box = _session(account_id, imap)
    try:
        status, rows = box.list()
        names = []
        for row in rows or []:
            line = row.decode("utf-8", "replace") if isinstance(row, bytes) else str(row)
            if "\\Noselect" in line:
                continue
            name = _folder_name(line)
            if name:
                names.append(name)
        return names
    finally:
        box.logout()


def messages(account_id: str, folder: str = "INBOX", query: str = "", limit: int = 40, imap=None) -> List[Dict]:
    """Newest first: uid, from, subject, date, seen, size."""
    _, box = _session(account_id, imap)
    try:
        status, _ = box.select(_quote(folder), readonly=True)
        if status != "OK":
            raise MailError("There is no folder called %s." % folder)
        query = " ".join(str(query or "").split())[:200]
        if query:
            status, data = box.uid("SEARCH", "CHARSET", "UTF-8", "TEXT", _quote(query))
        else:
            status, data = box.uid("SEARCH", None, "ALL")
        uids = (data[0] or b"").split() if data else []
        uids = uids[-max(1, min(limit, MAX_LIST)):][::-1]
        out = []
        for uid in uids:
            status, parts = box.uid("FETCH", uid, "(FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE)])")
            head = next((p[1] for p in parts or [] if isinstance(p, tuple)), b"")
            meta = next((p[0] for p in parts or [] if isinstance(p, tuple)), b"")
            msg = email.message_from_bytes(head)
            flags = meta.decode("utf-8", "replace") if isinstance(meta, bytes) else str(meta)
            size = re.search(r"RFC822\.SIZE (\d+)", flags)
            out.append({"uid": uid.decode() if isinstance(uid, bytes) else str(uid),
                        "from": header_text(msg.get("From")), "to": header_text(msg.get("To")),
                        "subject": header_text(msg.get("Subject")) or "(no subject)",
                        "date": msg.get("Date", ""), "seen": "\\Seen" in flags,
                        "size": int(size.group(1)) if size else 0})
        return out
    finally:
        box.logout()


def _fetch_full(box, folder: str, uid: str, mark_seen: bool):
    status, _ = box.select(_quote(folder), readonly=not mark_seen)
    if status != "OK":
        raise MailError("There is no folder called %s." % folder)
    status, parts = box.uid("FETCH", str(uid), "(BODY.PEEK[])")
    raw = next((p[1] for p in parts or [] if isinstance(p, tuple)), None)
    if not raw:
        raise MailError("That message is not there any more.")
    if mark_seen:
        box.uid("STORE", str(uid), "+FLAGS", "(\\Seen)")
    return email.message_from_bytes(raw, policy=email.policy.default)


def read(account_id: str, folder: str, uid: str, imap=None) -> Dict:
    """The message as text, with its attachments listed. Marks it read."""
    _, box = _session(account_id, imap)
    try:
        msg = _fetch_full(box, folder, uid, mark_seen=True)
    finally:
        box.logout()
    attachments = [{"index": i, "name": part.get_filename() or "attachment",
                    "size": len(part.get_payload(decode=True) or b""), "type": part.get_content_type()}
                   for i, part in enumerate(p for p in msg.walk() if p.get_filename())]
    return {"uid": str(uid), "folder": folder, "from": header_text(msg.get("From")),
            "to": header_text(msg.get("To")), "cc": header_text(msg.get("Cc")),
            "subject": header_text(msg.get("Subject")) or "(no subject)", "date": msg.get("Date", ""),
            "message_id": msg.get("Message-ID", ""), "references": msg.get("References", ""),
            "body": plain_body(msg)[:200000], "attachments": attachments}


def save_attachment(account_id: str, folder: str, uid: str, index: int, imap=None) -> Dict:
    from app import drive
    _, box = _session(account_id, imap)
    try:
        msg = _fetch_full(box, folder, uid, mark_seen=False)
    finally:
        box.logout()
    files = [p for p in msg.walk() if p.get_filename()]
    if not 0 <= index < len(files):
        raise MailError("That attachment is not in the message.")
    part = files[index]
    return drive.add(part.get_payload(decode=True) or b"", name=part.get_filename() or "attachment",
                     kind="file", source="Email: %s" % header_text(msg.get("Subject")),
                     meta={"from": header_text(msg.get("From"))})


def to_trash(account_id: str, folder: str, uid: str, imap=None) -> None:
    """Move to the trash - the provider's Trash folder - never erase."""
    _, box = _session(account_id, imap)
    try:
        trash = _special(box, "\\Trash")
        if not trash:
            raise MailError("This mailbox has no Trash folder, so nothing was deleted.")
        box.select(_quote(folder))
        status, _ = box.uid("COPY", str(uid), _quote(trash))
        if status != "OK":
            raise MailError("The message could not be moved to the trash.")
        box.uid("STORE", str(uid), "+FLAGS", "(\\Deleted)")
        box.expunge()
    finally:
        box.logout()


# --- writing ------------------------------------------------------------------------

async def draft_reply(account_id: str, folder: str, uid: str, instruction: str = "", imap=None) -> Dict:
    """A reply written by the model. Only a draft: it is shown, never sent."""
    import asyncio

    from app import llm_text
    original = await asyncio.to_thread(read, account_id, folder, uid, imap)
    acc = account(account_id)
    system = ("You draft email replies for %s. Write only the reply body - no subject line, no headers, no "
              "placeholders like [Name]. Match the sender's language and tone; be concise." % (acc.get("name") or acc["address"]))
    prompt = ("%sThe email to reply to:\n%s"
              % ("What the reply should say: %s\n\n" % instruction.strip() if instruction.strip() else "",
                 llm_text.data("From: %s\nSubject: %s\n\n%s" % (original["from"], original["subject"],
                                                               original["body"][:12000]))))
    text = (await llm_text.ask(system, prompt)).strip()
    subject = original["subject"] if original["subject"].lower().startswith("re:") else "Re: " + original["subject"]
    return {"to": email.utils.parseaddr(original["from"])[1], "subject": subject, "body": text,
            "in_reply_to": original["message_id"],
            "references": (original["references"] + " " + original["message_id"]).strip()}


def send(account_id: str, to: str, subject: str, body: str, cc: str = "", in_reply_to: str = "",
         references: str = "", smtp=None, imap=None) -> Dict:
    """Send one message. Only the Send button calls this."""
    acc = account(account_id)
    recipients = [a for _, a in email.utils.getaddresses([to, cc]) if "@" in a]
    if not recipients:
        raise MailError("Add at least one recipient.")
    if len(recipients) > 50:
        raise MailError("That is more than 50 recipients - send it from your mail app.")
    msg = EmailMessage()
    msg["From"] = email.utils.formataddr((acc.get("name") or "", acc["address"]))
    msg["To"] = to
    if cc:
        msg["Cc"] = cc
    msg["Subject"] = subject or "(no subject)"
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain=acc["address"].rsplit("@", 1)[-1])
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
        msg["References"] = references or in_reply_to
    msg.set_content(body or "")
    try:
        server = (smtp or _smtp)(acc)
        try:
            server.send_message(msg, from_addr=acc["address"], to_addrs=recipients)
        finally:
            server.quit()
    except Exception as exc:  # noqa: BLE001
        raise _friendly(exc, "The outgoing server (SMTP)") from exc
    saved = False
    if "gmail" not in acc["smtp_host"]:
        # Gmail files what it sends by itself; the others need it put in Sent.
        try:
            _, box = _session(account_id, imap)
            try:
                sent = _special(box, "\\Sent")
                if sent:
                    box.append(_quote(sent), "(\\Seen)", imaplib.Time2Internaldate(time.time()), msg.as_bytes())
                    saved = True
            finally:
                box.logout()
        except Exception:  # noqa: BLE001 - it was sent; a missing copy is not a failure to send
            pass
    return {"sent": True, "to": recipients, "message_id": msg["Message-ID"], "saved_to_sent": saved}


# --- API -------------------------------------------------------------------------

from fastapi import APIRouter, Depends, HTTPException  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

router = APIRouter(prefix="/api/mail", tags=["mail"])

from app.companion import get_current_user_dep as _user  # noqa: E402


class NewAccount(BaseModel):
    address: str = Field(..., max_length=254)
    password: str = Field(..., min_length=1, max_length=200)
    name: str = Field("", max_length=80)
    imap_host: str = Field("", max_length=253)
    imap_port: int = Field(993, ge=1, le=65535)
    smtp_host: str = Field("", max_length=253)
    smtp_port: int = Field(465, ge=1, le=65535)
    smtp_security: str = Field("ssl", pattern=r"^(ssl|starttls)$")
    user: str = Field("", max_length=254)


class Where(BaseModel):
    folder: str = Field("INBOX", max_length=200)
    uid: str = Field(..., pattern=r"^\d{1,12}$")


class Draft(Where):
    instruction: str = Field("", max_length=1000)


class Attachment(Where):
    index: int = Field(..., ge=0, le=500)


class Outgoing(BaseModel):
    to: str = Field(..., min_length=3, max_length=4000)
    cc: str = Field("", max_length=4000)
    subject: str = Field("", max_length=500)
    body: str = Field("", max_length=200000)
    in_reply_to: str = Field("", max_length=1000)
    references: str = Field("", max_length=4000)


async def _call(fn, *args, **kwargs):
    import asyncio
    try:
        return await asyncio.to_thread(fn, *args, **kwargs)
    except MailError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/accounts")
async def list_accounts(_u=Depends(_user)):
    return {"accounts": accounts(), "presets": sorted(PRESETS)}


@router.get("/preset")
async def get_preset(address: str, _u=Depends(_user)):
    return {"preset": preset_for(address), "help": APP_PASSWORD_HELP.get((preset_for(address) or {}).get("imap_host", ""))}


@router.post("/accounts")
async def create_account(body: NewAccount, _u=Depends(_user)):
    return await _call(add_account, **body.model_dump())


@router.delete("/accounts/{account_id}")
async def delete_account(account_id: str, _u=Depends(_user)):
    await _call(remove_account, account_id)
    return {"removed": True}


@router.get("/{account_id}/folders")
async def list_folders(account_id: str, _u=Depends(_user)):
    return {"folders": await _call(folders, account_id)}


@router.get("/{account_id}/messages")
async def list_messages(account_id: str, folder: str = "INBOX", q: str = "", limit: int = 40, _u=Depends(_user)):
    return {"messages": await _call(messages, account_id, folder, q, limit)}


@router.get("/{account_id}/message")
async def read_message(account_id: str, folder: str, uid: str, _u=Depends(_user)):
    if not re.fullmatch(r"\d{1,12}", uid or ""):
        raise HTTPException(status_code=422, detail="Bad message id.")
    return await _call(read, account_id, folder, uid)


@router.post("/{account_id}/attachment")
async def attachment_to_drive(account_id: str, body: Attachment, _u=Depends(_user)):
    return await _call(save_attachment, account_id, body.folder, body.uid, body.index)


@router.post("/{account_id}/trash")
async def move_to_trash(account_id: str, body: Where, _u=Depends(_user)):
    await _call(to_trash, account_id, body.folder, body.uid)
    return {"moved": True}


@router.post("/{account_id}/draft")
async def draft(account_id: str, body: Draft, _u=Depends(_user)):
    try:
        return await draft_reply(account_id, body.folder, body.uid, body.instruction)
    except MailError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{account_id}/send")
async def send_message(account_id: str, body: Outgoing, _u=Depends(_user)):
    """Only the Send button, after the person has read what goes."""
    return await _call(send, account_id, body.to, body.subject, body.body, body.cc, body.in_reply_to, body.references)
