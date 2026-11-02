"""Store screenshots in the style of the existing ones: 1920x1080, a purple
glow top left and a blue one bottom right, a bold title and a subtitle, and
the 1440x810 app capture in a rounded frame with a 2 px purple border."""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

raw_dir, out_dir = sys.argv[1], sys.argv[2]
os.makedirs(out_dir, exist_ok=True)
W, H = 1920, 1080
FRAME = (238, 226)            # top-left of the border, as measured on the old ones
BORDER = (120, 100, 230)
FONTS = r"C:\Windows\Fonts"

SHOTS = [
    ("01-meeting-notes", "meeting", "Meeting notes, with no bot in the call",
     "SMARAN listens on your PC, then writes the summary, decisions and action items."),
    ("03-dictation", "dictation", "Dictation that writes well, in any app",
     "Tidy or polished text, your own words and snippets, and voice commands for selected text."),
    ("04-sheets", "sheet", "Spreadsheets with formulas and charts",
     "Open and save Excel and CSV files. No Office needed."),
    ("05-slides", "slides", "Every page is also a slide deck",
     "Present it full screen, or export to PowerPoint and PDF."),
    ("06-dots", "dots", "Dots: AI helpers that keep working",
     "On a schedule, with only the tools you allow. They ask before they act."),
]


def background() -> Image.Image:
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.array([6, 6, 18], np.float32)

    def glow(cx, cy, radius, colour, strength):
        d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / radius
        return np.clip(1 - d, 0, 1)[..., None] ** 1.6 * (np.array(colour, np.float32) - base) * strength

    img = base + glow(0, 0, 1500, (56, 27, 122), 1.0) + glow(W, H, 1150, (30, 42, 118), 1.0)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def rounded(size, radius) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius, fill=255)
    return mask


def compose(name, raw, title, subtitle):
    img = background()
    draw = ImageDraw.Draw(img)
    title_font = ImageFont.truetype(os.path.join(FONTS, "segoeuib.ttf"), 70)
    sub_font = ImageFont.truetype(os.path.join(FONTS, "segoeui.ttf"), 31)
    draw.text((W / 2, 97), title, font=title_font, fill=(255, 255, 255), anchor="mm")
    draw.text((W / 2, 171), subtitle, font=sub_font, fill=(206, 196, 240), anchor="mm")

    app = Image.open(os.path.join(raw_dir, raw + ".png")).convert("RGB")
    assert app.size == (1440, 810), app.size
    outer = (app.width + 4, app.height + 4)
    # A soft shadow under the frame.
    shadow = Image.new("L", (outer[0] + 80, outer[1] + 80), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((40, 50, 40 + outer[0], 50 + outer[1]), 18, fill=150)
    shadow = shadow.filter(ImageFilter.GaussianBlur(24))
    img.paste((0, 0, 0), (FRAME[0] - 40, FRAME[1] - 40), shadow)
    # The border, then the app inside it.
    img.paste(BORDER, FRAME, rounded(outer, 18))
    img.paste(app, (FRAME[0] + 2, FRAME[1] + 2), rounded(app.size, 16))
    path = os.path.join(out_dir, name + ".png")
    img.save(path, optimize=True)
    print(path, img.size, os.path.getsize(path) // 1024, "KB")


for spec in SHOTS:
    compose(*spec)
