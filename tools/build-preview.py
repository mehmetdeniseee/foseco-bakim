#!/usr/bin/env python3
"""Tüm CSS/JS/görselleri index.html içine gömerek tek dosyalık önizleme üretir.
Kullanım: python3 tools/build-preview.py [çıktı.html]"""
import base64, re, sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "onizleme-tek-dosya.html"
html = (root / "index.html").read_text(encoding="utf-8")
def css(m): return "<style>\n" + (root / m.group(1)).read_text(encoding="utf-8") + "\n</style>"
def js(m): return "<script>\n" + (root / m.group(1)).read_text(encoding="utf-8").replace("</script", "<\\/script") + "\n</script>"
html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
html = re.sub(r'<script src="([^"]+)"></script>', js, html)
logo = "data:image/png;base64," + base64.b64encode((root / "img/foseco-logo.png").read_bytes()).decode()
html = html.replace('"img/foseco-logo.png"', '"' + logo + '"')
out.write_text(html, encoding="utf-8")
print(out, f"{out.stat().st_size/1024:.0f} KB")
