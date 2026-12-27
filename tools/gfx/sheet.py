# sheet.py: labelled side-by-side sheets
import sys, json
from PIL import Image, ImageDraw, ImageFont
def font(size):
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'):
        try: return ImageFont.truetype(f, size)
        except OSError: pass
    return ImageFont.load_default(size)
def label(im, text, size=26):
    d = ImageDraw.Draw(im)
    f = font(size)
    box = d.textbbox((0, 0), text, font=f)
    d.rectangle((0, 0, box[2] + 24, box[3] + 18), fill=(0, 0, 0))
    d.text((12, 7), text, fill=(255, 255, 255), font=f)
def pair(a, b, la, lb, title=None, gap=8):
    ia, ib = Image.open(a).convert('RGB'), Image.open(b).convert('RGB')
    label(ia, la); label(ib, lb)
    top = 44 if title else 0
    out = Image.new('RGB', (ia.width + ib.width + gap, ia.height + top), (24, 24, 24))
    out.paste(ia, (0, top)); out.paste(ib, (ia.width + gap, top))
    if title:
        ImageDraw.Draw(out).text((12, 8), title, fill=(255, 255, 255), font=font(26))
    return out
