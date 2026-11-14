"""Tell Bing (and through it ChatGPT search and Copilot), Yandex, Seznam and
Naver that the site's pages changed, with IndexNow. Run after each deploy:

    python indexnow.py

The key is public by design: IndexNow checks it at /<key>.txt on this site,
which proves the request comes from the site's owner. Pages come from
sitemap.xml, so a new page is announced once it is listed there.
"""
import json
import re
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
HOST = "shashwat-mishra-997.github.io"


def main() -> None:
    key = next(p.stem for p in HERE.glob("*.txt") if re.fullmatch(r"[0-9a-f]{32}", p.stem))
    urls = re.findall(r"<loc>(.*?)</loc>", (HERE / "sitemap.xml").read_text(encoding="utf-8"))
    body = json.dumps({"host": HOST, "key": key, "keyLocation": f"https://{HOST}/{key}.txt",
                       "urlList": urls}).encode()
    request = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                                     headers={"Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(request, timeout=30) as response:
        # 200 accepted, 202 accepted and the key is still being checked.
        print(response.status, len(urls), "pages announced")


if __name__ == "__main__":
    main()
