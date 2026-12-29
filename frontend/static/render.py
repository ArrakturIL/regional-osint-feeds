"""Рисует иконки и картинки превью ссылок (icon-*.png, og-*.png, favicon.ico).

Запуск только при смене знака или текста, результат хранится в git:
    python frontend/static/render.py [путь к chromium]
Нужны playwright и Pillow. Сборка сайта берёт готовые файлы.
"""

import base64
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
FONTS = HERE.parent / "vendor" / "fonts"
BG, MINT, TEXT, SOFT, LINE = "#07110d", "#9ff5c6", "#e9fbf1", "#c4e0d0", "#16302a"
MARK = (
    '<path d="M15 2 L28 9.5 L28 20.5 L15 28 L2 20.5 L2 9.5 Z" fill="none" stroke="{c}" stroke-width="{w}"/>'
    '<circle cx="15" cy="15" r="{r}" fill="{c}"/>'
)
CARDS = {
    "ru": ("ltr", "Обстановка в Израиле<br>и на Ближнем Востоке", "Кто сообщил и что подтверждено"),
    "he": ("rtl", "תמונת מצב: ישראל<br>והמזרח התיכון", "מי דיווח ומה אומת"),
}


def face(family, name):
    data = base64.b64encode((FONTS / f"{name}.woff2").read_bytes()).decode()
    return f"@font-face{{font-family:{family};font-weight:200 900;src:url(data:font/woff2;base64,{data})}}"


def icon_html(size):
    mark = MARK.format(c=MINT, w=2, r=4)
    inner = round(size * 0.7)
    return (
        f'<body style="margin:0;background:{BG};width:{size}px;height:{size}px;display:grid;place-items:center">'
        f'<svg width="{inner}" height="{inner}" viewBox="0 0 30 30">{mark}</svg>'
    )


def card_html(lang):
    direction, title, line = CARDS[lang]
    fonts = "".join(
        [
            face("LatinD", "unbounded-latin"),
            face("CyrD", "unbounded-cyrillic"),
            face("CyrT", "manrope-cyrillic"),
            face("Heb", "rubik-hebrew"),
            face("HebL", "rubik-latin"),
        ]
    )
    display = "CyrD,LatinD" if lang == "ru" else "Heb,HebL"
    body = "CyrT" if lang == "ru" else "Heb,HebL"
    side = "left:40px" if lang == "he" else "right:40px"
    big = MARK.format(c=MINT, w=0.35, r=1.6)
    return f"""<!DOCTYPE html><style>{fonts}
html{{overflow:hidden}}
body{{margin:0;width:1200px;height:630px;box-sizing:border-box;padding:72px 80px;position:relative;overflow:hidden;
display:flex;flex-direction:column;justify-content:space-between;background-color:{BG};color:{TEXT};
background-image:linear-gradient({LINE} 1px,transparent 1px),linear-gradient(90deg,{LINE} 1px,transparent 1px);background-size:60px 60px}}
.big{{position:absolute;top:35px;{side};width:560px;height:560px;opacity:.2}}
.brand{{display:flex;align-items:center;gap:22px;font:500 34px LatinD;letter-spacing:.12em;color:{TEXT};direction:ltr;justify-content:{'flex-end' if lang == 'he' else 'flex-start'}}}
h1{{margin:0;font:500 {58 if lang == 'ru' else 76}px/1.25 {display}}}
p{{margin:0;font:500 34px {body};color:{SOFT};border-inline-start:4px solid {MINT};padding-inline-start:22px}}
</style><body dir="{direction}"><svg class="big" viewBox="0 0 30 30">{big}</svg>
<div class="brand"><svg width="56" height="56" viewBox="0 0 30 30">{MARK.format(c=MINT, w=1.6, r=3.4)}</svg>REGIONAL WATCH</div>
<h1>{title}</h1><p>{line}</p>"""


def main():
    executable = sys.argv[1] if len(sys.argv) > 1 else None
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=executable)

        def shot(html, width, height, name):
            page = browser.new_page(viewport={"width": width, "height": height})
            page.set_content(html)
            page.evaluate("document.fonts.ready")
            page.screenshot(path=str(HERE / name))
            page.close()

        for size in (180, 192, 512):
            shot(icon_html(size), size, size, f"icon-{size}.png")
        for lang in CARDS:
            shot(card_html(lang), 1200, 630, f"og-{lang}.png")
        browser.close()
    for name in [f"icon-{s}.png" for s in (180, 192, 512)] + ["og-ru.png", "og-he.png"]:
        path = HERE / name
        Image.open(path).convert("RGB").quantize(128).save(path, optimize=True)
    Image.open(HERE / "icon-192.png").convert("RGB").save(HERE / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])


if __name__ == "__main__":
    main()
