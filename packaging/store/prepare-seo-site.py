"""Prepare and check the public site without advertising an unreleased desktop build."""
from pathlib import Path
import json
import re
import shutil
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[2]
site = root / 'website'
base = 'https://smaran-ai-os.vercel.app/'
pages = ['index.html', 'about.html', 'join.html', 'docs.html', 'showcase.html', 'terms.html', 'privacy.html']
for name in pages:
    path = site / name
    raw = path.read_text(encoding='utf-8')
    url = base if name == 'index.html' else base + name
    if not re.search(r'<link[^>]+rel="canonical"', raw):
        raw = raw.replace('</title>', '</title>\n  <link rel="canonical" href="' + url + '" />', 1)
    if name == 'index.html':
        raw = raw.replace('<a class="fl" href="#privacy">Privacy</a>', '<a class="fl" href="privacy.html">Privacy policy</a>')
    if name == 'terms.html':
        raw = raw.replace('Production-grade Terms of Service and End-User Agreement for SMARAN.AI sovereign private artificial intelligence platform.', 'Terms of Service for SMARAN.AI, including use of local and cloud AI features, third-party services and user responsibilities.')
    path.write_text(raw, encoding='utf-8')

# No guessed modification dates or ranking priorities.
sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
for name in pages:
    url = base if name == 'index.html' else base + name
    sitemap += '  <url><loc>' + url + '</loc></url>\n'
sitemap += '</urlset>\n'
(site / 'sitemap.xml').write_text(sitemap, encoding='utf-8')

target = root / 'build/privacy-site'
shutil.copytree(site, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns('.netlify', 'node_modules', '.git'))
for path in target.glob('*.html'):
    path.write_text(path.read_text(encoding='utf-8').replace('1.1.16', '1.1.15'), encoding='utf-8')

for name in pages:
    raw = (target / name).read_text(encoding='utf-8')
    assert len(re.findall(r'<link[^>]+rel="canonical"', raw)) == 1, name
    assert '<title>' in raw and 'name="description"' in raw, name
    assert 'noindex' not in raw.lower(), name
    for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', raw, re.S):
        json.loads(block)
tree = ET.parse(target / 'sitemap.xml')
assert len(tree.getroot()) == len(pages)
assert (target / 'googlece413039aa9eb5cf.html').read_text().strip() == 'google-site-verification: googlece413039aa9eb5cf.html'
print('SEO checks passed: 7 canonical pages, valid JSON-LD/XML, crawlable pages, existing verification file preserved.')
