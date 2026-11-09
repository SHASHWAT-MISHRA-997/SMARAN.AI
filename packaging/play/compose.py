"""Google Play graphics from real captures (raw/, made by a 360x640 @3x browser).

Phone screenshots: 1080x1920, a caption over the capture scaled into a rounded
frame - the same look as the Microsoft Store set (packaging/store/screenshots).
Feature graphic: 1024x500. Icon: 512x512 from frontend/public/icon-512.png.

    python compose.py
"""
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
RAW, OUT = os.path.join(HERE, "raw"), os.path.join(HERE, "graphics")
ROOT = os.path.dirname(os.path.dirname(HERE))
FONTS = r"C:\Windows\Fonts"
BG, PURPLE, BLUE, RED = (11, 10, 20), (124, 58, 237), (37, 99, 235), (220, 38, 38)

SHOTS = [
    ("phone-1-chat", "raw-01-chat.png", "Ask in Hindi, Hinglish or English",
     "It answers in the language you use."),
    ("phone-2-web", "raw-02-chat.png", "Answers you can check",
     "Paired with your PC, it cites the web for every line."),
    ("phone-3-voice", "raw-50-speak.png", "Talk to it, hands-free",
     "Tap Speak. It listens, thinks and answers out loud."),
]


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


def glow_background(w, h):
    img = Image.new("RGB", (w, h), BG)
    layer = Image.new("RGB", (w, h), BG)
    d = ImageDraw.Draw(layer)
    d.ellipse((-w * 0.4, -h * 0.15, w * 0.7, h * 0.35), fill=PURPLE)
    d.ellipse((w * 0.35, h * 0.65, w * 1.4, h * 1.2), fill=BLUE)
    layer = layer.filter(ImageFilter.GaussianBlur(min(w, h) // 4))
    return Image.blend(img, layer, 0.55)


def centered(d, y, text, f, fill, w):
    box = d.textbbox((0, 0), text, font=f)
    d.text(((w - (box[2] - box[0])) / 2, y), text, font=f, fill=fill)


def phone(name, raw, title, sub):
    W, H = 1080, 1920
    img = glow_background(W, H)
    d = ImageDraw.Draw(img)
    centered(d, 120, title, font("segoeuib.ttf", 66), (255, 255, 255), W)
    centered(d, 215, sub, font("segoeui.ttf", 40), (200, 200, 220), W)
    shot = Image.open(os.path.join(RAW, raw)).convert("RGB")
    fw = 800
    fh = round(shot.height * fw / shot.width)
    shot = shot.resize((fw, fh), Image.LANCZOS)
    x, y = (W - fw) // 2, 330
    mask = Image.new("L", (fw, fh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, fw - 1, fh - 1), 48, fill=255)
    d.rounded_rectangle((x - 6, y - 6, x + fw + 5, y + fh + 5), 54, outline=(120, 100, 230), width=6)
    img.paste(shot, (x, y), mask)
    img.crop((0, 0, W, H)).save(os.path.join(OUT, name + ".png"), optimize=True)


def feature():
    W, H = 1024, 500
    img = glow_background(W, H)
    icon = Image.open(os.path.join(ROOT, "frontend", "public", "icon-512.png")).convert("RGBA").resize((260, 260), Image.LANCZOS)
    img.paste(icon, (90, (H - 260) // 2), icon)
    d = ImageDraw.Draw(img)
    d.text((400, 130), "SMARAN.AI", font=font("segoeuib.ttf", 92), fill=(255, 255, 255))
    d.text((404, 250), "Your private AI assistant", font=font("segoeui.ttf", 44), fill=(220, 220, 235))
    d.text((404, 312), "Chat · Voice · Hindi & Hinglish", font=font("segoeui.ttf", 36), fill=(170, 160, 240))
    img.save(os.path.join(OUT, "feature-1024x500.png"), optimize=True)


def icon():
    src = Image.open(os.path.join(ROOT, "frontend", "public", "icon-512.png")).convert("RGBA")
    if src.size != (512, 512):
        src = src.resize((512, 512), Image.LANCZOS)
    src.save(os.path.join(OUT, "icon-512.png"), optimize=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for args in SHOTS:
        phone(*args)
    feature()
    icon()
    print(sorted(os.listdir(OUT)))
