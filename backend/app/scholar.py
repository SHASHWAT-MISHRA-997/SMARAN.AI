"""Scholar: the research assistant's few computer-side helpers.

The research work itself (paper search on OpenAlex and Semantic Scholar, the
consensus meter, supporting / contrasting citations, literature-review tables,
chat with a paper) is in frontend/src/utils/scholar.js so the phone, which has
no backend, runs the same code. The PC adds two things here: the model call,
through the same models the rest of SMARAN uses, and the text of a PDF.
"""
from __future__ import annotations

import io
import os
import re
import urllib.error
import urllib.request
from typing import Dict, List

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.companion import get_current_user_dep as _user

router = APIRouter(prefix="/api/scholar", tags=["scholar"])

MAX_PDF = 40 * 1024 * 1024


class Complete(BaseModel):
    messages: List[Dict] = Field(..., min_length=1, max_length=40)
    quick: bool = True


@router.post("/complete")
async def complete(body: Complete, user=Depends(_user)):
    from app.agent.loop import _ANSWERED_BY, _ask_best_cloud, _ask_model
    messages = [{"role": m.get("role", "user"), "content": str(m.get("content", ""))[:60000]} for m in body.messages]
    reply = await _ask_best_cloud(messages, task="writing", wait=5, tries=2)
    if not reply:
        reply = await _ask_model(messages, quick=body.quick)
    if not reply:
        raise HTTPException(503, "No AI answered. Choose one in Settings → AI Provider.")
    return {"text": reply.strip(), "model": _ANSWERED_BY.get("")}


def pdf_pages(data: bytes) -> List[str]:
    """The text of each page of a PDF."""
    from pypdf import PdfReader
    try:
        reader = PdfReader(io.BytesIO(data))
        return [re.sub(r"[ \t]+", " ", (p.extract_text() or "")).strip() for p in reader.pages[:400]]
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(422, "This PDF could not be read (%s)." % type(exc).__name__)


@router.post("/pdf")
async def pdf_upload(file: UploadFile = File(...), user=Depends(_user)):
    data = await file.read(MAX_PDF + 1)
    if len(data) > MAX_PDF:
        raise HTTPException(413, "PDFs up to 40 MB.")
    return {"name": file.filename, "pages": pdf_pages(data)}


class PdfUrl(BaseModel):
    url: str = Field(..., max_length=2000)


@router.post("/pdf-url")
async def pdf_from_url(body: PdfUrl, user=Depends(_user)):
    if not re.match(r"^https://", body.url):
        raise HTTPException(400, "Only https links.")
    req = urllib.request.Request(body.url, headers={"User-Agent": "SMARAN-Scholar/1.0", "Accept": "application/pdf"})
    try:
        with urllib.request.urlopen(req, timeout=40) as res:  # noqa: S310 - https only
            data = res.read(MAX_PDF + 1)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, "The open-access PDF could not be downloaded (%s)." % type(exc).__name__)
    if not data.startswith(b"%PDF"):
        raise HTTPException(422, "That link gives a web page, not a PDF.")
    return {"pages": pdf_pages(data[:MAX_PDF])}


@router.get("/s2")
async def semantic_scholar(path: str, user=Depends(_user)):
    """Semantic Scholar's graph API for the page, which it will not let a
    browser call directly; retried when it says it is busy."""
    import asyncio
    import json
    if not re.match(r"^paper/[A-Za-z0-9:./_%-]+(/citations|/references)?\?[\w=&%,.:+-]*$", path):
        raise HTTPException(400, "Not a paper request.")
    url = "https://api.semanticscholar.org/graph/v1/" + path
    for wait in (0, 2, 5, 10):
        await asyncio.sleep(wait)
        try:
            def get():
                req = urllib.request.Request(url, headers={"User-Agent": "SMARAN-Scholar/1.0"})
                with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310 - fixed host
                    return json.loads(res.read())
            return await asyncio.to_thread(get)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                raise HTTPException(404, "No citing sentences are known for this paper yet.")
            if exc.code != 429:
                raise HTTPException(502, "The citation service failed (%s)." % exc.code)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(502, "The citation service could not be reached (%s)." % type(exc).__name__)
    raise HTTPException(503, "The citation service is busy. Try again in a minute.")


class VisionAsk(BaseModel):
    image: str = Field(..., max_length=20_000_000)     # base64
    prompt: str = Field(..., max_length=2000)


def _vision_model() -> str:
    """An installed local model that says it can see images (Ollama capabilities)."""
    import json as _json
    base = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
    try:
        with urllib.request.urlopen(base + "/api/tags", timeout=5) as r:     # noqa: S310 - local
            names = [m["name"] for m in _json.loads(r.read()).get("models", [])]
    except Exception:  # noqa: BLE001
        return ""
    for name in names:
        try:
            req = urllib.request.Request(base + "/api/show", _json.dumps({"model": name}).encode(), {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=10) as r:                  # noqa: S310 - local
                if "vision" in (_json.loads(r.read()).get("capabilities") or []):
                    return name
        except Exception:  # noqa: BLE001
            continue
    return ""


@router.post("/vision")
async def vision(body: VisionAsk, user=Depends(_user)):
    """A question about one picture, answered by a local vision model - here the
    equation in a photo, written as LaTeX. Nothing leaves this computer."""
    import asyncio
    import json as _json
    model = await asyncio.to_thread(_vision_model)
    if not model:
        raise HTTPException(503, "No model on this computer can read pictures. Install one from the Model Hub (gemma3, gemma4, llava or qwen2.5vl).")
    base = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
    payload = {"model": model, "stream": False, "think": False,
               "messages": [{"role": "user", "content": body.prompt, "images": [body.image]}]}

    def call():
        req = urllib.request.Request(base + "/api/chat", _json.dumps(payload).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=300) as r:                        # noqa: S310 - local
            return _json.loads(r.read())
    try:
        data = await asyncio.to_thread(call)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, "The vision model did not answer (%s)." % type(exc).__name__)
    return {"text": (data.get("message") or {}).get("content", "").strip(), "model": model}
