# Search and AI-answer status — 9 November 2026

## On the site (in git; live after the next Netlify deploy)

- **Structured data** (index.html): `SoftwareApplication` with a full
  description, alternate names (SMARAN AI, Smaran AI), languages, feature
  list, banner screenshot, `installUrl` = Microsoft Store and `sameAs` =
  Microsoft Store, GitHub downloads, VS Code Marketplace; author with
  LinkedIn and GitHub. `FAQPage` gains "What is SMARAN.AI?", "Where do I get
  SMARAN.AI for Windows?" and "Does SMARAN.AI speak Hindi?" - each also shown
  in the page's visible FAQ, as Google requires.
- **llms.txt** rewritten as the plain-text answer sheet for language models:
  what it is, where to get it on each platform, features, privacy, FAQ.
- **robots.txt** names the AI crawlers it welcomes (GPTBot, OAI-SearchBot,
  ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot,
  Google-Extended, Applebot-Extended, Bingbot).
- **Link previews**: og:image / twitter:image use the 1024x500 banner.
- **sitemap.xml** lists the new delete-account page and llms.txt.
- **IndexNow**: key file `<key>.txt` and `indexnow.py`, which announces every
  sitemap page to Bing, Yandex, Seznam and Naver. Bing's index feeds ChatGPT
  search and Copilot.
- Stale claims removed: local picture/video generation (cloud only since
  1.1.39), the .exe download (Windows is Microsoft Store only).

## Elsewhere (live now)

- Public GitHub repo SHASHWAT-MISHRA-997/SMARAN.AI-downloads: new README
  (Store link, features, privacy), description, homepage and topics.

## After the deploy

1. `python indexnow.py` (expects 200 or 202).
2. Google Search Console: verify (google01fd0213beef9829.html is already
   on the site), submit sitemap.xml, request indexing of the home page.
3. Bing Webmaster Tools: sign in, import from Search Console, submit the
   sitemap.

Both need the owner's own sign-in. Rankings, rich results, "trending" and
whether an AI assistant mentions the app cannot be guaranteed by anyone;
these steps make the site easy to find, read and quote. No fake reviews,
ratings or backlinks.
