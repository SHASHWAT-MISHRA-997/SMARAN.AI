# Microsoft Store listing — 1.1.37

Paste into Partner Center → SMARAN.AI → the new submission (What's new).

```
Fixes from a full test of every feature:
- Images and Video are made in the free cloud only: the "This PC" option and its 3 GB download are gone (Windows' Smart App Control blocked them). Pictures: FLUX with a free NVIDIA key or Pollinations with no key. Video: Hugging Face, no key.
- Music now works for free: MusicGen on Hugging Face when Google's Lyria needs a paid plan.
- Pictures attached in chat are now read and described (your Gemini key or a local vision model); before, every attached picture failed.
- Videos you attach are described frame by frame the same way.
- Web research no longer waits up to 5 minutes when one cloud model stalls: a stalled helper is skipped after 45 seconds.
- Find & download picks the right file: "7-Zip installer" now gives the installer for your PC (x64), not an old zip or an ARM build.
- Updates: with Windows' Smart App Control on, the app points to this Store version instead of an installer Windows would block.
- Sign-up works when someone else on the PC already uses the same name.
```
