# SEO status — 12 October 2026

Production deploy: `6acc9e8e0d7be4b0a9d3a863`.

Completed: homepage title with brand and platforms; WebSite structured data for SMARAN.AI / SMARAN AI; seven canonical pages; seven-page XML sitemap (home, about, community, docs, feature guide, terms, privacy); homepage footer link to privacy policy; privacy FAQ structured data corrected to acknowledge enabled cloud services. Removed the filename mistakenly used as a Google verification meta token; the existing HTML verification file remains available.

Checks: all seven pages, robots.txt, sitemap.xml and existing Google verification file returned HTTP 200 without an X-Robots-Tag noindex header. Local JSON-LD and XML parsing passed. Desktop 1.1.17 was published on 27 October 2026 and the site deployed from website/ directly. The Microsoft Store copy (1.1.16.0) is live, and the Windows download card links to it. No Store listing edits or duplicate submissions made.

Pending: Google account sign-in in the connected browser, Search Console ownership verification/status, sitemap submission and URL inspection/indexing request. These actions have NOT been completed. Actual Google indexing, positions, rich results and trending status are not guaranteed. No fake ratings, backlinks or reviews added.

Source changes are local and uncommitted. A future production Git deployment can replace the manually published snapshot; include these source changes when committing the next website update. Prepare the same snapshot using `python packaging/store/prepare-seo-site.py` while desktop 1.1.16 remains unpublished; update that preparation script when the public release changes.
