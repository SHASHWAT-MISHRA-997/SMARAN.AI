# Third-party material

SMARAN.AI's own code is MIT licensed — see LICENSE. That file is the MIT text
and nothing else: a note appended to it, even a true one, stopped GitHub
recognising the licence and it showed as "Other" instead of MIT. Anything that
checks for an OSI-approved licence reads that detection, so the qualification
lives here instead.

The MIT licence covers the code in this repository. It does not cover
third-party material distributed alongside it, or models downloaded at
runtime, each of which keeps its own licence. This file records what those
are, because a licence claiming to cover everything in the repository would be
claiming more than is true.

## Bundled in the repository and the installer

| What | Where | Licence |
|---|---|---|
| Inter | `backend/frontend_dist/assets/inter-*` | SIL Open Font License 1.1 |
| JetBrains Mono | website | SIL Open Font License 1.1 |
| React, Vite, Tailwind, lucide-react, three.js, @pixiv/three-vrm, Capacitor | `frontend/package.json` | MIT / Apache-2.0, each its own |
| FastAPI, uvicorn, SQLAlchemy, ChromaDB, faster-whisper, PyInstaller and the rest | `backend/requirements.txt` | MIT / BSD / Apache-2.0, each its own |

## The Amarya character model — embedded redistribution restrictions

`backend/frontend_dist/characters/evelyn/` is an MMD model in PMX format,
shipped in the installer and shown as the character in voice mode.

On 13 October 2026, reading the PMX text fields correctly as UTF-16LE found
Chinese usage terms embedded in the model. The model is named Evelyn; its
creator is credited as 观海子 (BiliBili), with miHoYo named as the underlying
rights holder. The terms prohibit redistribution, commercial use and use in
adult works. A separate permission to redistribute has not been established.

The Microsoft Store edition excludes this model. Do not restore it to a
distributed package without appropriate permission. The ordinary desktop
distribution still needs a rights-cleared replacement or permission; this
notice does not grant rights to the asset.

Myra's avatar-video clips have no documented redistribution license in this
repository and are also excluded from the Store edition.

## Speak backgrounds

`frontend/public/scenes/*.jpg` (the worlds Myra and Amarya stand in) were
generated for SMARAN.AI on 2026-11-09 with the FLUX model through
Pollinations.ai, from text prompts; no photograph or artwork of anyone else
was used. The Pollinations mark in the corner was cropped off.

## Not bundled — installed by the user, and not covered by this repository

These are separate projects that SMARAN.AI can drive when you install them.
None of their code is here.

| Project | Licence | Reached by |
|---|---|---|
| [Ollama](https://ollama.com) and the models you pull | MIT (Ollama); models vary — check each | Local HTTP API |
| [HyperFrames](https://github.com/heygen-com/hyperframes) | Apache-2.0 | Its command line |
| [Meetily](https://github.com/Zackriya-Solutions/meetily) | MIT | Files it exports |
| [Paperclip](https://github.com/paperclipai/paperclip) | MIT | Its command line |
| [google/agents-cli](https://github.com/google/agents-cli) | Apache-2.0 | Its command line |
| MCP servers you add | Each its own | Model Context Protocol |
| Skill repositories you install | Each its own | Cloned to `~/.smaran/skills` |

Skills and MCP servers installed this way live outside the repository and
outside the installer, so their licences apply to them and not to SMARAN.AI.
That includes copyleft ones: OpenMontage, for instance, is AGPL-3.0, and
cloning it into your own skills folder does not put SMARAN.AI under the AGPL,
because none of it is distributed here.

## Models downloaded at runtime

Local models are fetched by you, from Ollama or Hugging Face, and are not part
of this repository or its installer. Some carry restrictions that MIT does not
— Ideogram 4, for example, publishes its inference code under Apache-2.0 but
its weights under a non-commercial agreement. Check the licence of any model
before relying on it commercially.

## Optional local SDXL images

The optional local image worker uses separately installed PyTorch (BSD-style),
Hugging Face Diffusers/Transformers/Accelerate (Apache-2.0), and Pillow (HPND).
These runtimes and model weights are not embedded in the Store installer.
The original stabilityai/stable-diffusion-xl-base-1.0 model is governed by the
CreativeML Open RAIL++-M license; its original LICENSE.md accompanies the local
model download. Model source: https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0
The local worker retains AI-generated metadata and does not add a visible logo.
