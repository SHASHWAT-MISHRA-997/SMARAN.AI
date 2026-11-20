"""Mail over IMAP/SMTP, against stand-in servers: reading, search, opening marks
read, attachments to the Drive, trash (never erase), sending with a copy in
Sent, and drafts that are only drafts."""
import asyncio
import email
from email.message import EmailMessage

import pytest

from app import drive, mail_client, secret_store


def _message(uid, subject, body, sender="Ravi <ravi@example.com>", html=False, attach=False):
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = sender, "me@example.com", subject
    msg["Date"], msg["Message-ID"] = "Sun, 09 Nov 2026 10:00:00 +0530", "<m%s@example.com>" % uid
    if html:
        msg.set_content("<p>Hello <b>there</b></p><img src='https://tracker.example/p.gif'>", subtype="html")
    else:
        msg.set_content(body)
    if attach:
        msg.add_attachment(b"%PDF-1.4 invoice", maintype="application", subtype="pdf", filename="invoice.pdf")
    return msg.as_bytes()


class FakeImap:
    def __init__(self, boxes):
        self.boxes = boxes                     # {"INBOX": {uid: (bytes, flags)}}
        self.selected = None
        self.appended = []

    def login(self, user, password):
        assert password == "app-pass"

    def logout(self):
        pass

    def list(self):
        return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren \\Trash) "/" "Trash"',
                      b'(\\HasNoChildren \\Sent) "/" "Sent"', b'(\\Noselect) "/" "[Gmail]"']

    def select(self, folder, readonly=False):
        name = folder.strip('"')
        if name not in self.boxes:
            return "NO", [b""]
        self.selected = name
        return "OK", [str(len(self.boxes[name])).encode()]

    def uid(self, command, *args):
        box = self.boxes[self.selected]
        if command == "SEARCH":
            if "TEXT" in args:
                word = args[-1].strip('"').lower()
                hits = [u for u, (raw, _) in box.items() if word in raw.decode().lower()]
            else:
                hits = list(box)
            return "OK", [" ".join(str(u) for u in sorted(hits)).encode()]
        if command == "FETCH":
            uid = int(args[0])
            raw, flags = box[uid]
            if "HEADER.FIELDS" in args[1]:
                head = raw.split(b"\n\n")[0] + b"\n\n"
                return "OK", [(("%d (UID %d FLAGS (%s) RFC822.SIZE %d" % (uid, uid, " ".join(flags), len(raw))).encode(), head), b")"]
            return "OK", [(b"1 (UID %d BODY[]" % uid, raw), b")"]
        if command == "STORE":
            box[int(args[0])][1].add(args[2].strip("()"))
            return "OK", []
        if command == "COPY":
            uid = int(args[0])
            target = args[1].strip('"')
            self.boxes[target][max(self.boxes[target] or {0: 0}) + 1] = (box[uid][0], set())
            return "OK", []
        raise AssertionError(command)

    def expunge(self):
        box = self.boxes[self.selected]
        for uid in [u for u, (_, f) in box.items() if "\\Deleted" in f]:
            del box[uid]

    def append(self, folder, flags, when, raw):
        self.appended.append((folder.strip('"'), raw))
        return "OK", []


class FakeSmtp:
    sent = []

    def send_message(self, msg, from_addr, to_addrs):
        FakeSmtp.sent.append((msg, from_addr, to_addrs))

    def quit(self):
        pass


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setattr(mail_client.settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(secret_store, "seal", lambda s: "sealed:" + s)
    monkeypatch.setattr(secret_store, "open_secret", lambda s: s.split(":", 1)[1])
    boxes = {"INBOX": {1: (_message(1, "Lunch?", "Lunch at 1 pm tomorrow?"), set()),
                       2: (_message(2, "Invoice", "See attached.", attach=True), {"\\Seen"}),
                       3: (_message(3, "Newsletter", "", html=True), set())},
             "Trash": {}, "Sent": {}}
    imap = FakeImap(boxes)
    monkeypatch.setattr(mail_client, "_imap", lambda account: imap)
    monkeypatch.setattr(mail_client, "_smtp", lambda account: FakeSmtp())
    FakeSmtp.sent = []
    acc = mail_client.add_account("me@outlook.com", "app-pass", name="Me")
    return imap, acc


def test_a_known_provider_fills_in_its_servers(server):
    _, acc = server
    assert acc["imap_host"] == "outlook.office365.com" and acc["smtp_security"] == "starttls"
    assert "password" not in acc and acc["help"]


def test_inbox_review_links_only_real_messages_without_marking_them_read(server, monkeypatch):
    from app import llm_text

    imap, account = server

    async def answer(system, user):
        assert "Lunch at 1 pm tomorrow?" in user
        return '{"answer":"Lunch is at 1 pm.","uids":["1",999,1]}'

    monkeypatch.setattr(llm_text, "ask", answer)
    result = asyncio.run(mail_client.review_inbox(
        account["id"], mail_client.InboxQuestion(folder="INBOX", question="When is lunch?")
    ))
    assert result["reviewed"] == 3
    assert result["answer"] == "Lunch is at 1 pm."
    assert [message["uid"] for message in result["matches"]] == ["1"]
    assert "\\Seen" not in imap.boxes["INBOX"][1][1]


def test_ai_compose_revises_in_saved_style_and_never_sends(server, monkeypatch):
    from app import llm_text

    _, account = server
    asyncio.run(mail_client.save_draft_style(account["id"], mail_client.DraftStyle(style="Use short sentences.")))

    async def answer(system, user, *, task, local_only):
        assert local_only
        assert task == "Write an email"
        assert "Use short sentences." in system
        assert user.startswith("Make it friendly")
        assert "<data>\nSubject: Site visit" in user
        assert "Please arrive at 9." in user
        return "Hi! Please arrive at 9."

    monkeypatch.setattr(llm_text, "ask", answer)
    result = asyncio.run(mail_client.compose_draft(account["id"], mail_client.ComposeDraft(
        instruction="Make it friendly", subject="Site visit", body="Please arrive at 9."
    )))
    assert result == {"body": "Hi! Please arrive at 9."}
    assert not FakeSmtp.sent


def test_inbox_review_applies_period_on_mail_server(server, monkeypatch):
    import re

    imap, account = server
    original = imap.uid

    def uid(command, *args):
        if command == 'SEARCH':
            assert args[:2] == (None, 'SINCE')
            assert re.fullmatch(r'\d{2}-[A-Za-z]{3}-\d{4}', args[2])
            return 'OK', [b'']
        return original(command, *args)

    monkeypatch.setattr(imap, 'uid', uid)
    result = asyncio.run(mail_client.review_inbox(
        account['id'], mail_client.InboxQuestion(folder='INBOX', since_days=7)
    ))
    assert result['reviewed'] == 0
    assert result['matches'] == []


@pytest.mark.parametrize('address,expected',[
    ('example@gmail.com','abcdefghijklmnop'),
    ('example@outlook.com','abcd efgh ijkl mnop'),
])
def test_grouped_google_app_password_is_normalized_only_for_google(server,address,expected):
    captured=[]
    def imap(account):
        captured.append(secret_store.open_secret(account['password']))
        return FakeImap({})
    mail_client.add_account(address,'abcd efgh ijkl mnop',imap=imap,smtp=lambda account:FakeSmtp())
    assert captured==[expected]


def test_the_newest_come_first_and_search_finds_words(server):
    _, acc = server
    rows = mail_client.messages(acc["id"])
    assert [r["subject"] for r in rows] == ["Newsletter", "Invoice", "Lunch?"]
    assert rows[1]["seen"] and not rows[2]["seen"]
    assert [r["subject"] for r in mail_client.messages(acc["id"], query="lunch")] == ["Lunch?"]


def test_reading_marks_it_read_and_shows_html_as_text_without_loading_images(server):
    imap, acc = server
    msg = mail_client.read(acc["id"], "INBOX", "3")
    assert msg["body"] == "Hello there" and "tracker" not in msg["body"]
    assert "\\Seen" in imap.boxes["INBOX"][3][1]


def test_an_attachment_goes_to_the_drive(server):
    _, acc = server
    assert mail_client.read(acc["id"], "INBOX", "2")["attachments"][0]["name"] == "invoice.pdf"
    item = mail_client.save_attachment(acc["id"], "INBOX", "2", 0)
    with open(drive.path(item), "rb") as fh:
        assert fh.read().startswith(b"%PDF")


def test_delete_moves_to_trash_never_erases(server):
    imap, acc = server
    mail_client.to_trash(acc["id"], "INBOX", "1")
    assert 1 not in imap.boxes["INBOX"] and len(imap.boxes["Trash"]) == 1


def test_sending_threads_the_reply_and_keeps_a_copy_in_sent(server):
    imap, acc = server
    out = mail_client.send(acc["id"], "ravi@example.com", "Re: Lunch?", "Yes, 1 pm works.",
                           in_reply_to="<m1@example.com>")
    msg, sender, to = FakeSmtp.sent[-1]
    assert out["sent"] and to == ["ravi@example.com"] and sender == "me@outlook.com"
    assert msg["In-Reply-To"] == "<m1@example.com>" and out["saved_to_sent"] and imap.appended[0][0] == "Sent"


def test_nothing_is_sent_without_a_recipient(server):
    _, acc = server
    with pytest.raises(mail_client.MailError):
        mail_client.send(acc["id"], "not an address", "x", "y")
    assert FakeSmtp.sent == []


def test_a_draft_is_only_a_draft(server, monkeypatch):
    _, acc = server
    from app import llm_text

    async def ask(system, prompt, task="chat"):
        assert "<data>" in prompt and "Lunch at 1 pm" in prompt
        return "Yes, see you at 1."
    monkeypatch.setattr(llm_text, "ask", ask)
    draft = asyncio.run(mail_client.draft_reply(acc["id"], "INBOX", "1"))
    assert draft == {"to": "ravi@example.com", "subject": "Re: Lunch?", "body": "Yes, see you at 1.",
                     "in_reply_to": "<m1@example.com>", "references": "<m1@example.com>"}
    assert FakeSmtp.sent == []


def test_a_wrong_password_says_app_password(tmp_path, monkeypatch):
    import imaplib
    monkeypatch.setattr(mail_client.settings, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(secret_store, "seal", lambda s: s)

    def refuse(account):
        raise imaplib.IMAP4.error("[AUTHENTICATIONFAILED] Invalid credentials")
    with pytest.raises(mail_client.MailError) as err:
        mail_client.add_account("me@gmail.com", "normal-password", imap=refuse, smtp=lambda a: FakeSmtp())
    assert "app password" in str(err.value)
    assert mail_client.accounts() == []


def test_html_only_mail_and_dot_triggers_share_one_reader():
    from app import dot_triggers
    msg = email.message_from_bytes(_message(9, "x", "", html=True))
    assert mail_client.plain_body(msg) == "Hello there"
    assert dot_triggers._body(msg) == "(no plain text part)"          # a dot still reads plain text only


def test_folder_names_come_without_their_quotes(server):
    _, acc = server
    assert mail_client.folders(acc["id"]) == ["INBOX", "Trash", "Sent"]
    assert mail_client._folder_name(r'(\HasNoChildren) "." INBOX.Archive') == "INBOX.Archive"
