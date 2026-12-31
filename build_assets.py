#!/usr/bin/env python3
"""Generate pixel-crisp avatars, optimized ITUS logo, animated Sky + Scrapbook
Polaroid + Cake GIFs and members-data.js from members.json.

Usage:
    python build_assets.py               # everyone
    python build_assets.py minhanh       # only redraw these ids
    python build_assets.py --data        # redraw nobody, only refresh members-data.js
"""

from __future__ import annotations

import base64
import io
import json
import math
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
CONFIG_PATH = PUBLIC / "members.json"
ASSETS_DIR = PUBLIC / "assets"
MEMBERS_DATA_JS = PUBLIC / "members-data.js"
LOGO_OUT = ASSETS_DIR / "itus-logo.png"
BGM_OUT = ASSETS_DIR / "bgm.mp3"
SAMPLE_GIF = ASSETS_DIR / "email-dklch-mau.gif"  # khung mẫu để xem trước khi chưa có ảnh
HAT_PNG = ROOT / "art" / "party-hat.png"  # nón cắt từ tranh Xuân Huy
CDCH_GIF = ASSETS_DIR / "email-cdch.gif"  # CDCH dùng chung một ảnh, không có khung

# GIF settings
GIF_W, GIF_H = 600, 440
GIF_FRAMES = 10
GIF_DURATION_MS = 130

# Color palette — sampled directly from ITUS_100 miếng.png (#0874a8 blue + #d82020 crimson + white/cream)
SKY_TOP = (11, 122, 176)        # #0b7ab0
SKY_BOT = (114, 192, 232)       # #72c0e8
CREAM_PAPER = (255, 251, 242)   # #fffbf2
NOTEBOOK_LINE = (203, 226, 242) # #cbe2f2
BORDER_DASH = (159, 204, 230, 255)
INK_BLUE = (10, 61, 98)         # #0a3d62
ITUS_BLUE = (8, 116, 168)       # #0874a8
ITUS_RED = (216, 32, 32)        # #d82020
PASTEL_PINK = (242, 154, 154)
PASTEL_GOLD = (255, 201, 74)
PASTEL_BLUE = (8, 116, 168)
STAR_BLUE = (8, 116, 168)
CANDLE_COLORS = [
    (216, 32, 32),
    (8, 116, 168),
    (255, 201, 74),
    (48, 152, 204),
    (216, 32, 32),
]

# Font tự do đi kèm để ảnh vẽ trên Vercel và trên máy giống nhau
FONT_HAND_CANDIDATES = [
    str(ROOT / "art" / "NotoSans-BoldItalic.ttf"),
    r"C:\Windows\Fonts\segoeuiz.ttf",
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbi.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
]

FONT_STAMP_CANDIDATES = [
    str(ROOT / "art" / "NotoSans-Bold.ttf"),
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    r"C:\Windows\Fonts\tahomabd.ttf",
]


def load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in candidates:
        p = Path(path)
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size)
            except OSError:
                continue
    return ImageFont.load_default()


def strip_emoji_for_pillow(text: str) -> str:
    """Keep Vietnamese & printable Latin/punctuation characters; drop emoji so Pillow never draws tofu boxes."""
    cleaned = []
    for ch in text:
        cp = ord(ch)
        if (
            0x20 <= cp <= 0x024F
            or 0x1E00 <= cp <= 0x1EFF
            or ch in "·•–—'\"(),.!?:-+/&"
        ):
            cleaned.append(ch)
    result = re.sub(r"\s+", " ", "".join(cleaned)).strip()
    return result or text.strip()


def hex_to_rgb(value: str, fallback: tuple[int, int, int] = ITUS_BLUE) -> tuple[int, int, int]:
    s = (value or "").strip().lstrip("#")
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            pass
    return fallback


def tight_crop_alpha(photo_path: Path | io.BytesIO, alpha_threshold: int = 32, pad_x: int = 16, pad_top: int = 18, pad_bottom: int = 0) -> Image.Image:
    im = Image.open(photo_path).convert("RGBA")
    alpha = im.getchannel("A")
    mask = alpha.point(lambda p: 255 if p > alpha_threshold else 0)
    bbox = mask.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    cx0 = max(0, x0 - pad_x)
    cy0 = max(0, y0 - pad_top)
    cx1 = min(im.width, x1 + pad_x)
    cy1 = min(im.height, y1 + pad_bottom)
    return im.crop((cx0, cy0, cx1, cy1))


def is_photo(im: Image.Image) -> bool:
    """Ảnh chụp có nền kín; ảnh pixel của ITUS có nền trong suốt."""
    return im.getchannel("A").getextrema()[0] == 255


def find_face(photo: Image.Image) -> tuple[float, float, float, float] | None:
    """Khuôn mặt to nhất: (x, y, rộng, cao)."""
    import cv2
    import numpy as np

    for size in (640, 320):  # 320: mặt choán gần hết ảnh
        small = ImageOps.contain(photo, (size, size))
        detector = cv2.FaceDetectorYN.create(str(ROOT / "art" / "face.onnx"), "", small.size, 0.6)
        faces = detector.detect(np.asarray(small)[:, :, ::-1].copy())[1]
        if faces is not None:
            x, y, w, h = max(faces, key=lambda f: f[2] * f[3])[:4] * (photo.width / small.width)
            return float(x), float(y), float(w), float(h)
    return None


def cut_out_person(photo: Image.Image) -> Image.Image | None:
    """Tách người khỏi nền. None nếu không thấy ai."""
    import cv2
    import numpy as np

    net = cv2.dnn.readNetFromTFLite(str(ROOT / "art" / "person.tflite"))
    net.setInput(cv2.dnn.blobFromImage(np.asarray(photo), 1 / 255, (256, 256)))
    mask = (cv2.resize(net.forward()[0, 0], photo.size) > 0.5).astype("uint8")
    if mask.mean() < 0.05:
        return None
    # Chỉ giữ mảng lớn nhất, bỏ các đốm nền bị nhận nhầm
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    biggest = labels == 1 + stats[1:, cv2.CC_STAT_AREA].argmax()
    person = photo.copy()
    person.putalpha(Image.fromarray(biggest.astype("uint8") * 255))
    return person


def paint(rgb: Image.Image) -> Image.Image:
    """Gom màu thành mảng phẳng và tô nét đậm, giống tranh vẽ."""
    import cv2
    import numpy as np

    bgr = np.asarray(rgb)[:, :, ::-1].copy()
    gray = cv2.cvtColor(cv2.bilateralFilter(bgr, 7, 40, 5), cv2.COLOR_BGR2GRAY).astype("float32")
    dark = cv2.GaussianBlur(gray, (0, 0), 3.2) - cv2.GaussianBlur(gray, (0, 0), 1.6)
    line = np.clip((dark - 2.5) / 9, 0, 0.8)[..., None]
    lab = cv2.cvtColor(cv2.pyrMeanShiftFiltering(bgr, 8, 14), cv2.COLOR_BGR2LAB).astype("float32")
    lab[..., 0] = 255 * (lab[..., 0] / 255) ** 0.8
    lab[..., 1:] = 128 + (lab[..., 1:] - 128) * 1.3
    flat = cv2.cvtColor(np.clip(lab, 0, 255).astype("uint8"), cv2.COLOR_LAB2BGR).astype("float32")
    return Image.fromarray((flat * (1 - line) + np.array([34, 24, 34]) * line).astype("uint8")[:, :, ::-1])


def place_hat(hat: Image.Image, body: Image.Image, face: tuple[float, float, float, float]) -> tuple[int, int]:
    """Chỗ đội nón: mép phải ở giữa đỉnh đầu, chân nón khuất sau tóc như tranh Xuân Huy."""
    import numpy as np

    fx, fy, fw, fh = face
    solid = np.asarray(body) > 0
    left, right = max(0, int(fx - fw * 0.5)), min(body.width, int(fx + fw * 1.5))
    # Bắt đầu từ mặt đi lên để không nhầm tay hay người phía sau với đỉnh đầu
    middle, row = int(min(body.width - 1, max(0, fx + fw / 2))), int(min(body.height - 1, max(0, fy + fh * 0.2)))
    while row > 0 and solid[row - 1, middle]:
        row -= 1
    level = solid[min(body.height - 1, int(row + fh * 0.2))]
    lo = hi = middle
    while lo > left and level[lo - 1]:
        lo -= 1
    while hi < right - 1 and level[hi + 1]:
        hi += 1
    x = max(0, (lo + hi) // 2 - hat.width + 2)
    shape = np.asarray(hat.getchannel("A")) > 0
    feet = [(x + i, hat.height - 1 - int(shape[::-1, i].argmax())) for i in range(hat.width // 4, hat.width) if shape[:, i].any()]
    top = row - hat.height
    while top < row - hat.height * 0.4 and not all(cx < body.width and top + cy >= 0 and solid[top + cy, cx] for cx, cy in feet):
        top += 1
    return x, top


def draw_person(photo: Image.Image) -> Image.Image | None:
    """Ảnh chụp -> người pixel đội nón, vừa đúng cửa sổ khung (218x242). Làm ngay trên máy, không gửi ảnh đi đâu."""
    photo = photo.convert("RGB")
    face = find_face(photo)
    if face:  # lấy một người, từ đầu tới ngang hông
        x, y, w, h = face
        photo = photo.crop((
            max(0, int(x - w * 1.5)), max(0, int(y - h * 1.2)),
            min(photo.width, int(x + w * 2.5)), min(photo.height, int(y + h * 4)),
        ))
        photo = photo.resize((round(photo.width * 800 / photo.height), 800), Image.Resampling.LANCZOS)
        face = find_face(photo)
    person = cut_out_person(photo)
    if person is None:
        return None
    box = person.getchannel("A").getbbox()
    person = person.crop(box)
    hat = Image.open(HAT_PNG).convert("RGBA")
    hat_scale = face[2] * 0.62 / hat.width if face else 0
    scale = min(216 / person.width, 241 / (person.height + hat.height * hat_scale * 0.75))
    w, h = max(1, round(person.width * scale)), max(1, round(person.height * scale))

    flat = Image.new("RGB", person.size, (128, 128, 128))
    flat.paste(person, mask=person.getchannel("A"))
    art = paint(flat.resize((w * 2, h * 2), Image.Resampling.LANCZOS)).resize((w, h), Image.Resampling.BOX)
    art = art.quantize(colors=48, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGBA")
    alpha = person.getchannel("A").resize((w, h), Image.Resampling.BOX).point(lambda v: 255 if v > 127 else 0)
    art.putalpha(alpha)

    out = Image.new("RGBA", (w + 2, 242), (0, 0, 0, 0))
    at = (1, 242 - h)
    body = Image.new("L", out.size)
    body.paste(alpha, at)
    if face:
        hat = hat.resize((max(4, round(hat.width * hat_scale * scale)), max(4, round(hat.height * hat_scale * scale))), Image.Resampling.BOX)
        hat.putalpha(hat.getchannel("A").point(lambda v: 255 if v > 127 else 0))
        fx, fy, fw, fh = face
        x, y = place_hat(hat, body, ((fx - box[0]) * scale + at[0], (fy - box[1]) * scale + at[1], fw * scale, fh * scale))
        out.paste(hat, (x, y), hat)
    out.paste((38, 30, 48, 255), mask=body.filter(ImageFilter.MaxFilter(3)))
    out.alpha_composite(art, at)
    return out.crop(out.getbbox())


def load_avatar(photo_path: Path | io.BytesIO) -> Image.Image:
    im = tight_crop_alpha(photo_path)
    if not is_photo(im):
        return im
    person = draw_person(im)
    if person is not None:
        return person
    # Không tách được người: cắt vừa cửa sổ khung (232x256, lệch lên trên để không mất mặt) rồi gom thành ô pixel và bớt màu
    grid = ImageOps.fit(im.convert("RGB"), (116, 128), Image.Resampling.BOX, centering=(0.5, 0.3))
    grid = ImageEnhance.Color(ImageOps.autocontrast(grid, cutoff=1)).enhance(1.2)
    grid = grid.quantize(colors=40, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGBA")
    return grid.resize((348, 384), Image.Resampling.NEAREST)


def sample_avatar() -> Image.Image:
    im = Image.new("RGBA", (116, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse((36, 22, 80, 70), fill=(128, 164, 190, 255))
    d.rounded_rectangle((14, 78, 102, 170), radius=34, fill=(128, 164, 190, 255))
    return im


def resize_pixel_crisp(im: Image.Image, target_height: int) -> Image.Image:
    w, h = im.size
    scale = target_height / float(h)
    return im.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.Resampling.NEAREST)


def resize_by_width(im: Image.Image, target_width: int) -> Image.Image:
    w, h = im.size
    scale = target_width / float(w)
    return im.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.Resampling.LANCZOS)


def image_to_data_uri(im: Image.Image) -> str:
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def build_logo(config: dict[str, Any]) -> tuple[Image.Image | None, str, str]:
    logo_rel = (config.get("logo") or "").strip()
    if not logo_rel:
        return None, "", ""
    logo_path = PUBLIC / logo_rel
    if not logo_path.exists():
        print(f"  ! Warning: logo not found at {logo_path}")
        return None, "", ""
    cropped = tight_crop_alpha(logo_path, alpha_threshold=20, pad_x=10, pad_top=10, pad_bottom=10)
    logo_280 = resize_by_width(cropped, 280)
    LOGO_OUT.parent.mkdir(parents=True, exist_ok=True)
    logo_280.save(LOGO_OUT, format="PNG", optimize=True)
    logo_220 = resize_by_width(cropped, 220)
    logo_uri = image_to_data_uri(logo_220)
    print(f"  - [logo] {LOGO_OUT.relative_to(ROOT)}: {LOGO_OUT.stat().st_size / 1024:.1f} KB ({logo_280.size[0]}x{logo_280.size[1]})")
    return cropped, "assets/itus-logo.png", logo_uri


_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
_SR_V1 = [44100, 48000, 32000, 0]


def trim_mp3_leading_seconds(src: Path, dst: Path, start_seconds: float) -> tuple[float, float] | None:
    """Losslessly drop leading MPEG-1 Layer III frames covering start_seconds.
    Drops any leading Xing/Info VBR header frame so players report the true trimmed duration."""
    data = src.read_bytes()
    pos = 0
    if data[:3] == b"ID3" and len(data) >= 10:
        sz = ((data[6] & 0x7F) << 21) | ((data[7] & 0x7F) << 14) | ((data[8] & 0x7F) << 7) | (data[9] & 0x7F)
        pos = 10 + sz

    frames: list[tuple[int, int, int, bool]] = []
    p = pos
    end = len(data)
    while p + 4 <= end:
        b0, b1, b2 = data[p], data[p + 1], data[p + 2]
        if b0 == 0xFF and (b1 & 0xE0) == 0xE0:
            ver = (b1 >> 3) & 3
            layer = (b1 >> 1) & 3
            br_idx = (b2 >> 4) & 0xF
            sr_idx = (b2 >> 2) & 3
            pad = (b2 >> 1) & 1
            if ver == 3 and layer == 1 and 1 <= br_idx <= 14 and sr_idx < 3:
                br = _BITRATES_V1_L3[br_idx] * 1000
                sr = _SR_V1[sr_idx]
                flen = (144 * br) // sr + pad
                if p + flen <= end:
                    chunk = data[p : p + min(64, flen)]
                    is_xing = (b"Xing" in chunk) or (b"Info" in chunk)
                    frames.append((p, flen, sr, is_xing))
                    p += flen
                    continue
        p += 1

    if not frames:
        return None

    sr = frames[0][2]
    orig_audio_count = len(frames) - (1 if frames[0][3] else 0)
    orig_dur = orig_audio_count * 1152.0 / sr

    first_audio_idx = 1 if frames[0][3] else 0
    skip_audio_frames = int(round(max(0.0, start_seconds) * sr / 1152.0))
    cut_idx = min(len(frames) - 1, first_audio_idx + skip_audio_frames)

    cut_offset = frames[cut_idx][0]
    trimmed = data[cut_offset:]
    dst.write_bytes(trimmed)

    new_dur = (len(frames) - cut_idx) * 1152.0 / sr
    return orig_dur, new_dur


def build_music(config: dict[str, Any]) -> dict[str, Any]:
    music = dict(config.get("music") or {})
    file_rel = str(music.get("file") or "").strip()
    if not file_rel:
        return music
    src = PUBLIC / file_rel
    if not src.exists():
        print(f"  ! Warning: music file not found at {src}")
        return music
    BGM_OUT.parent.mkdir(parents=True, exist_ok=True)
    start_sec = float(music.get("startSeconds") or 0)
    if start_sec > 0:
        result = trim_mp3_leading_seconds(src, BGM_OUT, start_sec)
        if result is not None:
            orig_dur, new_dur = result
            music["startSeconds"] = 0
            print(
                f"  - [music] {BGM_OUT.relative_to(ROOT)}: {BGM_OUT.stat().st_size / (1024 * 1024):.2f} MB "
                f"(trimmed first {start_sec:g}s: {int(orig_dur // 60)}:{int(orig_dur % 60):02d} -> "
                f"{int(new_dur // 60)}:{int(new_dur % 60):02d}, {new_dur:.2f}s)"
            )
        else:
            shutil.copy2(src, BGM_OUT)
            print(f"  ! Warning: could not parse MPEG-1 L3 frames, copied untrimmed to {BGM_OUT.relative_to(ROOT)}")
    else:
        need_copy = (
            not BGM_OUT.exists()
            or BGM_OUT.stat().st_size != src.stat().st_size
            or int(BGM_OUT.stat().st_mtime) < int(src.stat().st_mtime)
        )
        if need_copy:
            shutil.copy2(src, BGM_OUT)
        print(f"  - [music] {BGM_OUT.relative_to(ROOT)}: {BGM_OUT.stat().st_size / (1024 * 1024):.2f} MB")
    music["file"] = "assets/bgm.mp3"
    return music


def draw_four_point_star(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    outer_r: float,
    inner_r: float,
    fill: tuple[int, int, int, int],
) -> None:
    pts = []
    for i in range(8):
        ang = i * math.pi / 4.0 - math.pi / 2.0
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    draw.polygon(pts, fill=fill)


def draw_five_point_star(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    outer_r: float,
    inner_r: float,
    fill: tuple[int, int, int, int],
    outline: tuple[int, int, int, int] | None = None,
    angle_deg: float = 0.0,
) -> None:
    pts = []
    offset = math.radians(angle_deg) - math.pi / 2.0
    for i in range(10):
        ang = offset + i * math.pi / 5.0
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    draw.polygon(pts, fill=fill, outline=outline)


def draw_dashed_rounded_rect(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    radius: int,
    outline: tuple[int, int, int, int],
    width: int = 2,
    dash: int = 10,
    gap: int = 7,
) -> None:
    x0, y0, x1, y1 = box
    segments = [
        ((x0 + radius, y0), (x1 - radius, y0)),
        ((x1, y0 + radius), (x1, y1 - radius)),
        ((x1 - radius, y1), (x0 + radius, y1)),
        ((x0, y1 - radius), (x0, y0 + radius)),
    ]
    for (sx, sy), (ex, ey) in segments:
        dx, dy = ex - sx, ey - sy
        length = math.hypot(dx, dy)
        if length <= 0:
            continue
        ux, uy = dx / length, dy / length
        pos = 0.0
        while pos < length:
            end_pos = min(length, pos + dash)
            draw.line(
                (sx + ux * pos, sy + uy * pos, sx + ux * end_pos, sy + uy * end_pos),
                fill=outline,
                width=width,
            )
            pos += dash + gap
    d = radius * 2
    draw.arc((x0, y0, x0 + d, y0 + d), 180, 270, fill=outline, width=width)
    draw.arc((x1 - d, y0, x1, y0 + d), 270, 360, fill=outline, width=width)
    draw.arc((x1 - d, y1 - d, x1, y1), 0, 90, fill=outline, width=width)
    draw.arc((x0, y1 - d, x0 + d, y1), 90, 180, fill=outline, width=width)


def make_washi_tape(w: int, h: int, base_rgb: tuple[int, int, int], angle: float) -> Image.Image:
    tape = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    td = ImageDraw.Draw(tape)
    td.rectangle((0, 0, w, h), fill=(*base_rgb, 212))
    stripe = (255, 252, 246, 128)
    for x in range(-h, w + h, 16):
        td.polygon([(x, h), (x + 6, h), (x + h + 6, 0), (x + h, 0)], fill=stripe)
    for y in range(0, h, 4):
        if (y // 4) % 2 == 0:
            td.rectangle((0, y, 2, y + 3), fill=(0, 0, 0, 0))
            td.rectangle((w - 2, y, w, y + 3), fill=(0, 0, 0, 0))
    return tape.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)


def make_polaroid_card(
    cropped_avatar: Image.Image,
    caption: str,
    accent_rgb: tuple[int, int, int],
) -> Image.Image:
    pw, ph = 264, 342
    pad = 16
    win_w = pw - pad * 2  # 232
    win_h = 256

    card = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle((0, 0, pw - 1, ph - 1), radius=6, fill=(255, 255, 255, 255), outline=(224, 214, 200, 255), width=2)

    # Inner pastel sky-cream backdrop echoing last year's clouds
    win = Image.new("RGBA", (win_w, win_h), (218, 236, 252, 255))
    wd = ImageDraw.Draw(win)
    wd.rectangle((0, int(win_h * 0.62), win_w, win_h), fill=(253, 243, 224, 255))
    for bx, by, br, bc in [
        (36, 44, 26, (255, 255, 255, 165)),
        (68, 52, 20, (255, 255, 255, 150)),
        (196, 40, 22, (255, 255, 255, 155)),
        (170, 52, 16, (255, 255, 255, 130)),
        (208, 128, 13, (255, 216, 150, 115)),
        (26, 138, 14, (176, 216, 250, 120)),
    ]:
        wd.ellipse((bx - br, by - br, bx + br, by + br), fill=bc)

    # Fit pixel avatar inside window with generous top margin so party hat is never clipped
    margin = 0 if is_photo(cropped_avatar) else 14
    max_av_w = win_w - margin
    max_av_h = win_h - margin
    aw, ah = cropped_avatar.size
    scale = min(max_av_w / float(aw), max_av_h / float(ah))
    nw = max(1, int(round(aw * scale)))
    nh = max(1, int(round(ah * scale)))
    av_resized = cropped_avatar.resize((nw, nh), Image.Resampling.NEAREST)
    win.alpha_composite(av_resized, ((win_w - nw) // 2, win_h - nh))

    wd.rectangle((0, 0, win_w - 1, win_h - 1), outline=(204, 216, 228, 255), width=2)
    card.alpha_composite(win, (pad, pad))

    # Handwritten caption in deep ITUS pen blue
    clean_caption = strip_emoji_for_pillow(caption)
    font_size = 24
    font = load_font(FONT_HAND_CANDIDATES, font_size)
    bbox = cd.textbbox((0, 0), clean_caption, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    while tw > win_w - 30 and font_size > 15:
        font_size -= 1
        font = load_font(FONT_HAND_CANDIDATES, font_size)
        bbox = cd.textbbox((0, 0), clean_caption, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]

    chin_top = pad + win_h
    chin_h = ph - chin_top
    tx = (pw - tw) // 2 - bbox[0]
    ty = chin_top + (chin_h - th) // 2 - bbox[1] - 2
    cd.text((tx, ty), clean_caption, fill=(*INK_BLUE, 255), font=font)

    mid_y = chin_top + chin_h // 2 - 2
    if tw + 48 < win_w:
        draw_five_point_star(cd, (pw - tw) // 2 - 18, mid_y, 7.5, 3.3, (*PASTEL_GOLD, 255), angle_deg=-10)
        draw_five_point_star(cd, (pw + tw) // 2 + 18, mid_y - 1, 7, 3.0, (*accent_rgb, 240), angle_deg=12)
        draw_four_point_star(cd, (pw + tw) // 2 + 29, mid_y + 8, 3.5, 1.4, (*ITUS_RED, 220))

    return card


def make_itus_postage_stamp(
    logo_cropped: Image.Image | None,
    postmark: str,
    date_label: str,
    accent_rgb: tuple[int, int, int],
) -> Image.Image:
    sw, sh = 140, 102
    margin = 6
    stamp = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stamp)

    # Scalloped crisp white stamp body so blue house & red heart pop cleanly
    body_fill = (255, 253, 248, 255)
    sd.rectangle((margin, margin, sw - margin, sh - margin), fill=body_fill)
    r = 5
    for x in range(margin, sw - margin + 1, 12):
        sd.ellipse((x - r, margin - r, x + r, margin + r), fill=body_fill)
        sd.ellipse((x - r, sh - margin - r, x + r, sh - margin + r), fill=body_fill)
    for y in range(margin, sh - margin + 1, 12):
        sd.ellipse((margin - r, y - r, margin + r, y + r), fill=body_fill)
        sd.ellipse((sw - margin - r, y - r, sw - margin + r, y + r), fill=body_fill)

    ink = (*accent_rgb, 230)
    sd.rectangle((margin + 4, margin + 4, sw - margin - 4, sh - margin - 4), outline=ink, width=2)
    sd.rectangle((margin + 8, margin + 8, sw - margin - 8, sh - margin - 8), outline=(*accent_rgb, 95), width=1)

    if logo_cropped is not None:
        max_lw, max_lh = sw - 38, 52
        lw, lh = logo_cropped.size
        sc = min(max_lw / float(lw), max_lh / float(lh))
        nlw, nlh = max(1, int(round(lw * sc))), max(1, int(round(lh * sc)))
        lg = logo_cropped.resize((nlw, nlh), Image.Resampling.LANCZOS)
        stamp.alpha_composite(lg, ((sw - nlw) // 2, margin + 12 + (52 - nlh) // 2))
    else:
        f_top = load_font(FONT_STAMP_CANDIDATES, 15)
        top_text = strip_emoji_for_pillow(postmark).upper()[:12]
        bt = sd.textbbox((0, 0), top_text, font=f_top)
        sd.text(((sw - (bt[2] - bt[0])) // 2 - bt[0], 30 - bt[1]), top_text, fill=ink, font=f_top)

    sub_text = strip_emoji_for_pillow(date_label).upper()[:16]
    f_sub = load_font(FONT_STAMP_CANDIDATES, 10)
    bs = sd.textbbox((0, 0), sub_text, font=f_sub)
    sd.text(((sw - (bs[2] - bs[0])) // 2 - bs[0], sh - margin - 20 - bs[1]), sub_text, fill=(*ITUS_RED, 230), font=f_sub)

    return stamp.rotate(-3.2, resample=Image.Resampling.BICUBIC, expand=True)


def draw_berry(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float = 1.0) -> None:
    pts = [
        (cx, cy + 12 * s),
        (cx - 9 * s, cy + 4 * s),
        (cx - 9 * s, cy - 5 * s),
        (cx - 4 * s, cy - 8 * s),
        (cx, cy - 6 * s),
        (cx + 4 * s, cy - 8 * s),
        (cx + 9 * s, cy - 5 * s),
        (cx + 9 * s, cy + 4 * s),
    ]
    draw.polygon(pts, fill=(227, 32, 63, 255))
    shade_pts = [
        (cx, cy + 12 * s),
        (cx + 2 * s, cy - 4 * s),
        (cx + 4 * s, cy - 8 * s),
        (cx + 9 * s, cy - 5 * s),
        (cx + 9 * s, cy + 4 * s),
    ]
    draw.polygon(shade_pts, fill=(176, 20, 52, 255))
    for sx, sy in [(-4, -1), (0, 2), (-2, 6), (4, 0), (3, 5)]:
        draw.ellipse(
            (cx + sx * s - 1, cy + sy * s - 1, cx + sx * s + 1, cy + sy * s + 1),
            fill=(255, 224, 150, 255),
        )
    draw.polygon(
        [(cx - 9 * s, cy - 6 * s), (cx - 3 * s, cy - 5 * s), (cx, cy - 11 * s), (cx + 3 * s, cy - 5 * s), (cx + 9 * s, cy - 6 * s), (cx, cy - 2 * s)],
        fill=(95, 160, 74, 255),
    )


def draw_cylinder_tier(
    canvas: Image.Image,
    cx: float,
    w: float,
    top_y: float,
    bot_y: float,
    bot_ry: float,
    base_rgb: tuple[int, int, int],
    shade_rgb: tuple[int, int, int],
    with_middle_cream: bool = False,
) -> None:
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    left_x = int(cx - w)
    right_x = int(cx + w)
    span = max(1, right_x - left_x)
    for x in range(left_x, right_x + 1):
        frac = (x - left_x) / float(span)
        if frac < 0.3:
            k = (0.3 - frac) / 0.3 * 0.25
            r = int(base_rgb[0] + (255 - base_rgb[0]) * k)
            g = int(base_rgb[1] + (245 - base_rgb[1]) * k)
            b = int(base_rgb[2] + (248 - base_rgb[2]) * k)
        else:
            k = ((frac - 0.3) / 0.7) ** 1.35
            r = int(base_rgb[0] + (shade_rgb[0] - base_rgb[0]) * k)
            g = int(base_rgb[1] + (shade_rgb[1] - base_rgb[1]) * k)
            b = int(base_rgb[2] + (shade_rgb[2] - base_rgb[2]) * k)
        ld.line((x, top_y, x, bot_y + bot_ry), fill=(r, g, b, 255))

    if with_middle_cream:
        mid_y = (top_y + bot_y) / 2.0 + 4
        ld.arc((left_x, mid_y - bot_ry, right_x, mid_y + bot_ry), 0, 180, fill=(255, 246, 236, 235), width=8)

    mask = Image.new("L", canvas.size, 0)
    md = ImageDraw.Draw(mask)
    md.rectangle((left_x, top_y, right_x, bot_y), fill=255)
    md.ellipse((left_x, bot_y - bot_ry, right_x, bot_y + bot_ry), fill=255)
    layer.putalpha(mask)
    canvas.alpha_composite(layer)


def draw_cake_base(
    canvas: Image.Image,
    cx: float,
    plate_y: float,
    num_candles: int = 5,
    logo_cropped: Image.Image | None = None,
) -> list[tuple[float, float, tuple[int, int, int]]]:
    draw = ImageDraw.Draw(canvas)
    draw.ellipse((cx - 114, plate_y + 2, cx + 114, plate_y + 28), fill=(198, 218, 232, 180))
    draw.ellipse((cx - 108, plate_y - 11, cx + 108, plate_y + 21), fill=(201, 138, 58, 255))
    draw.ellipse((cx - 108, plate_y - 16, cx + 108, plate_y + 16), fill=(255, 217, 138, 255))
    draw.ellipse((cx - 94, plate_y - 12, cx + 94, plate_y + 12), fill=(235, 180, 96, 255))

    bt_w, bt_top, bt_bot = 84, plate_y - 62, plate_y - 2
    draw_cylinder_tier(
        canvas, cx, bt_w, bt_top, bt_bot, 14,
        base_rgb=(188, 226, 246),
        shade_rgb=(98, 172, 214),
        with_middle_cream=True,
    )
    draw = ImageDraw.Draw(canvas)
    draw.ellipse((cx - bt_w, bt_top - 15, cx + bt_w, bt_top + 15), fill=(255, 255, 255, 255))
    for i in range(9):
        dx = cx - bt_w + 10 + i * 18.5
        dh = 12 + (i * 11) % 15
        draw.rounded_rectangle((dx - 8, bt_top - 2, dx + 8, bt_top + dh), radius=8, fill=(255, 255, 255, 255))

    # Optional crisp white oval medallion with mini ITUS logo on front of bottom tier
    if logo_cropped is not None:
        med_cx, med_cy = cx, bt_top + 40
        med_rx, med_ry = 30, 19
        draw.ellipse((med_cx - med_rx, med_cy - med_ry, med_cx + med_rx, med_cy + med_ry), fill=(255, 255, 255, 248), outline=(*ITUS_BLUE, 210), width=2)
        lw, lh = logo_cropped.size
        sc = min(44.0 / float(lw), 28.0 / float(lh))
        nlw, nlh = max(1, int(round(lw * sc))), max(1, int(round(lh * sc)))
        lg = logo_cropped.resize((nlw, nlh), Image.Resampling.LANCZOS)
        canvas.alpha_composite(lg, (int(med_cx - nlw / 2), int(med_cy - nlh / 2)))
        draw = ImageDraw.Draw(canvas)

    draw.ellipse((cx - 60, bt_top - 9, cx + 60, bt_top + 9), fill=(176, 212, 232, 255))

    tt_w, tt_top, tt_bot = 55, bt_top - 48, bt_top + 2
    draw_cylinder_tier(
        canvas, cx, tt_w, tt_top, tt_bot, 10,
        base_rgb=(202, 233, 250),
        shade_rgb=(112, 182, 222),
        with_middle_cream=False,
    )
    draw = ImageDraw.Draw(canvas)
    draw.ellipse((cx - tt_w, tt_top - 12, cx + tt_w, tt_top + 12), fill=(255, 255, 255, 255))
    for i in range(6):
        dx = cx - tt_w + 10 + i * 18
        dh = 10 + (i * 9) % 12
        draw.rounded_rectangle((dx - 7, tt_top - 2, dx + 7, tt_top + dh), radius=7, fill=(255, 255, 255, 255))

    draw_berry(draw, cx - 64, bt_top - 8, 0.95)
    draw_berry(draw, cx + 64, bt_top - 8, 0.95)
    draw_berry(draw, cx - 44, bt_top + 2, 0.85)
    draw_berry(draw, cx + 44, bt_top + 2, 0.85)

    c_count = max(3, min(5, num_candles))
    candles: list[tuple[float, float, tuple[int, int, int]]] = []
    span = 76 if c_count >= 4 else 52
    for i in range(c_count):
        frac = i / float(c_count - 1) if c_count > 1 else 0.5
        kx = cx - span / 2 + frac * span
        ky = tt_top + (6 if i % 2 == 1 else -2)
        color = CANDLE_COLORS[i % len(CANDLE_COLORS)]
        ch = 36
        draw.ellipse((kx - 6, ky - 2, kx + 7, ky + 4), fill=(180, 212, 230, 255))
        draw.rounded_rectangle((kx - 4, ky - ch, kx + 4, ky + 1), radius=2, fill=(*color, 255))
        for sy in (ky - 28, ky - 16, ky - 6):
            draw.line((kx - 4, sy + 4, kx + 4, sy - 2), fill=(255, 255, 255, 215), width=2)
        wick_top = ky - ch - 7
        draw.line((kx, ky - ch, kx, wick_top), fill=(10, 61, 98, 255), width=2)
        candles.append((kx, wick_top, color))
    return candles


def build_static_scrapbook(
    config: dict[str, Any],
    member: dict[str, Any],
    cropped_avatar: Image.Image | None,
    logo_cropped: Image.Image | None,
) -> tuple[Image.Image, list[tuple[float, float, tuple[int, int, int]]]]:
    base = Image.new("RGBA", (GIF_W, GIF_H), (*CREAM_PAPER, 255))
    bd = ImageDraw.Draw(base)

    # 1. Warm lined notebook paper below the sky horizon
    for y in range(118, GIF_H - 12, 26):
        bd.line((18, y, GIF_W - 18, y), fill=(*NOTEBOOK_LINE, 255), width=2)
    # Soft vertical margin rule
    if cropped_avatar is not None:
        bd.line((304, 108, 304, GIF_H - 18), fill=(236, 186, 194, 130), width=2)

    # 2. Bright sky-blue header banner echoing last year's birthday card
    sky_h = 104
    for y in range(sky_h):
        k = y / float(sky_h)
        r = int(SKY_TOP[0] + (SKY_BOT[0] - SKY_TOP[0]) * k)
        g = int(SKY_TOP[1] + (SKY_BOT[1] - SKY_TOP[1]) * k)
        b = int(SKY_TOP[2] + (SKY_BOT[2] - SKY_TOP[2]) * k)
        bd.line((0, y, GIF_W, y), fill=(r, g, b, 255))

    # Fluffy white clouds drifting along the sky horizon
    cloud_layer = Image.new("RGBA", (GIF_W, GIF_H), (0, 0, 0, 0))
    cld = ImageDraw.Draw(cloud_layer)
    for cx, cy, cr, ca in [
        (36, 98, 38, 225), (86, 86, 46, 238), (144, 96, 36, 220),
        (208, 92, 42, 235), (272, 98, 34, 215), (334, 88, 44, 238),
        (398, 96, 38, 230), (456, 88, 46, 240), (522, 94, 42, 235),
        (574, 98, 38, 225),
    ]:
        cld.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=(255, 255, 255, ca))
    # Smooth cream horizon wave hiding cloud bottoms cleanly
    cld.rectangle((0, 104, GIF_W, 128), fill=(*CREAM_PAPER, 255))
    for cx, cy, cr in [
        (24, 114, 34), (78, 108, 30), (138, 116, 34), (206, 106, 32),
        (274, 116, 36), (344, 104, 32), (412, 114, 34), (482, 106, 34),
        (554, 114, 38),
    ]:
        cld.ellipse((cx - cr, cy - cr * 0.65, cx + cr, cy + cr * 0.65), fill=(*CREAM_PAPER, 255))
    base.alpha_composite(cloud_layer)

    # Re-draw dashed scrapbook border cleanly around card perimeter
    bd = ImageDraw.Draw(base)
    draw_dashed_rounded_rect(
        bd,
        (11, 11, GIF_W - 12, GIF_H - 12),
        radius=16,
        outline=BORDER_DASH,
        width=2,
        dash=10,
        gap=8,
    )

    accent_rgb = hex_to_rgb(member.get("accent", "#0e6eb8"))

    # Festive "HAPPY BIRTHDAY" sky lettering in center-top
    f_sky = load_font(FONT_STAMP_CANDIDATES, 19)
    sky_txt = "HAPPY BIRTHDAY!"
    bs = bd.textbbox((0, 0), sky_txt, font=f_sky)
    sx = 342 - (bs[2] - bs[0]) // 2 - bs[0]
    bd.text((sx + 2, 26 - bs[1] + 2), sky_txt, fill=(14, 82, 146, 115), font=f_sky)
    bd.text((sx, 26 - bs[1]), sky_txt, fill=(255, 255, 255, 250), font=f_sky)

    # Subtle wavy blue postmark lines beside stamp
    for i in range(3):
        yy = 66 + i * 7
        pts = [(332 + s * 10, yy + (2 if s % 2 == 0 else -2)) for s in range(9)]
        bd.line(pts, fill=(255, 255, 255, 185), width=2)

    # Scrapbook 5-point ITUS blue/red/gold star stickers
    if cropped_avatar is not None:
        draw_five_point_star(bd, 326, 146, 13, 5.5, (*ITUS_BLUE, 215), (*INK_BLUE, 90), angle_deg=-12)
        draw_five_point_star(bd, 352, 166, 8.5, 3.6, (*ITUS_RED, 225), (150, 20, 20, 90), angle_deg=18)
    draw_five_point_star(bd, 558, 174, 11, 4.8, (*PASTEL_GOLD, 235), (198, 140, 26, 90), angle_deg=14)
    draw_five_point_star(bd, 558, 408, 8.5, 3.8, (*ITUS_BLUE, 215), (*INK_BLUE, 80), angle_deg=-8)

    if cropped_avatar is not None:
        # Tilted Polaroid card overlapping sky-to-paper horizon
        polaroid = make_polaroid_card(cropped_avatar, member.get("polaroidCaption") or member["name"], accent_rgb)
        tilted_pol = polaroid.rotate(3.4, resample=Image.Resampling.BICUBIC, expand=True)
        shadow_alpha = tilted_pol.getchannel("A").point(lambda a: int(a * 0.25))
        shadow = Image.new("RGBA", tilted_pol.size, (32, 54, 82, 0))
        shadow.putalpha(shadow_alpha)
        shadow = shadow.filter(ImageFilter.GaussianBlur(radius=6))
        pol_x, pol_y = 20, 44
        base.alpha_composite(shadow, (pol_x + 6, pol_y + 9))
        base.alpha_composite(tilted_pol, (pol_x, pol_y))

        # Blue/coral translucent washi tape holding Polaroid
        tape = make_washi_tape(108, 25, PASTEL_BLUE, -4.2)
        base.alpha_composite(tape, (pol_x + (tilted_pol.width - tape.width) // 2 - 4, pol_y - 2))

    # Top-right Postage Stamp with the REAL ITUS heart+house logo
    stamp = make_itus_postage_stamp(
        logo_cropped,
        config.get("postmark", "ITUS"),
        member.get("dateLabel", "HAPPY BIRTHDAY"),
        accent_rgb,
    )
    stamp_x, stamp_y = 432, 18
    stamp_shadow_a = stamp.getchannel("A").point(lambda a: int(a * 0.18))
    stamp_shadow = Image.new("RGBA", stamp.size, (26, 52, 84, 0))
    stamp_shadow.putalpha(stamp_shadow_a)
    stamp_shadow = stamp_shadow.filter(ImageFilter.GaussianBlur(radius=3))
    base.alpha_composite(stamp_shadow, (stamp_x + 3, stamp_y + 4))
    base.alpha_composite(stamp, (stamp_x, stamp_y))

    # Small handwritten tag above cake in ITUS blue ink
    bd = ImageDraw.Draw(base)
    f_tag = load_font(FONT_HAND_CANDIDATES, 20)
    tag_text = "Ước một điều đi!"
    bt = bd.textbbox((0, 0), tag_text, font=f_tag)
    tag_x, tag_y = (452, 162) if cropped_avatar is not None else (300, 136)
    bd.text((tag_x - (bt[2] - bt[0]) // 2 - bt[0], tag_y - bt[1]), tag_text, fill=(*INK_BLUE, 245), font=f_tag)

    num_candles = int(member.get("candles", 5))
    if cropped_avatar is None:
        # CDCH: chỉ có bánh, đặt giữa và phóng to
        k, cx, plate_y = 1.2, 300, 384
        layer = Image.new("RGBA", (GIF_W, GIF_H), (0, 0, 0, 0))
        candles = draw_cake_base(layer, cx=cx, plate_y=plate_y, num_candles=num_candles, logo_cropped=logo_cropped)
        size = (round(GIF_W * k), round(GIF_H * k))
        off_x, off_y = round(cx * (k - 1)), round(plate_y * (k - 1))
        base.alpha_composite(layer.resize(size, Image.Resampling.LANCZOS).crop((off_x, off_y, off_x + GIF_W, off_y + GIF_H)))
        for x, y, r, color in [(96, 220, 13, ITUS_BLUE), (150, 300, 9, ITUS_RED), (74, 352, 11, PASTEL_GOLD), (478, 262, 9, ITUS_RED), (512, 336, 12, PASTEL_GOLD)]:
            draw_five_point_star(bd, x, y, r, r * 0.43, (*color, 225), (*INK_BLUE, 80), angle_deg=-12)
        return base, [(x * k - off_x, y * k - off_y, color) for x, y, color in candles]

    # Subtle curved arrow toward left candles (clear of flames)
    bd.arc((362, 186, 398, 224), 115, 255, fill=(*accent_rgb, 195), width=2)
    bd.line((374, 223, 366, 217), fill=(*accent_rgb, 195), width=2)
    bd.line((374, 223, 376, 214), fill=(*accent_rgb, 195), width=2)

    # 2-tier ITUS Blue & Cream Cake on bottom-right with mini ITUS medallion
    candles = draw_cake_base(base, cx=450, plate_y=372, num_candles=num_candles, logo_cropped=logo_cropped)
    return base, candles


def generate_animated_gif(
    config: dict[str, Any],
    member: dict[str, Any],
    cropped_avatar: Image.Image | None,
    logo_cropped: Image.Image | None,
    out_path: Path,
) -> None:
    static_bg, candles = build_static_scrapbook(config, member, cropped_avatar, logo_cropped)
    sparkle_spots = [
        (320, 214, 7, PASTEL_GOLD, 0.2),
        (556, 248, 7.5, PASTEL_PINK, 1.5),
        (338, 294, 6.5, ITUS_BLUE, 2.8),
        (560, 326, 7, PASTEL_GOLD, 4.1),
        (46, 128, 6.5, PASTEL_GOLD, 0.9),
        (296, 118, 7, PASTEL_PINK, 3.2),
    ]

    if cropped_avatar is None:
        sparkle_spots = [s for s in sparkle_spots if not 180 < s[0] < 420]

    frames: list[Image.Image] = []
    for f_idx in range(GIF_FRAMES):
        t = (f_idx / float(GIF_FRAMES)) * 2.0 * math.pi
        composed = static_bg.copy()

        # Pass 1: halos on separate layers so adjacent flames are never overwritten
        for ci, (kx, wick_top, _col) in enumerate(candles):
            phase = ci * 1.37
            sway = math.sin(t + phase) * 2.0 + math.sin(t * 2 + phase * 0.7) * 0.7
            pulse = 1.0 + 0.14 * math.sin(t * 2 + phase)
            fy = wick_top - 2
            halo_layer = Image.new("RGBA", (GIF_W, GIF_H), (0, 0, 0, 0))
            hd = ImageDraw.Draw(halo_layer)
            hd.ellipse(
                (kx + sway * 0.4 - 24 * pulse, fy - 10 - 24 * pulse, kx + sway * 0.4 + 24 * pulse, fy - 10 + 24 * pulse),
                fill=(255, 200, 96, 32),
            )
            composed.alpha_composite(halo_layer)

        # Pass 2: crisp candle flames on top
        flame_layer = Image.new("RGBA", (GIF_W, GIF_H), (0, 0, 0, 0))
        fd = ImageDraw.Draw(flame_layer)
        for ci, (kx, wick_top, _col) in enumerate(candles):
            phase = ci * 1.37
            sway = math.sin(t + phase) * 2.2 + math.sin(t * 2 + phase * 0.7) * 0.7
            pulse = 1.0 + 0.14 * math.sin(t * 2 + phase)
            fy = wick_top - 2
            flame_h = 19.0 * pulse
            flame_w = 6.2 * (1.0 - 0.05 * math.sin(t + phase))
            outer_pts = [
                (kx, fy + 2),
                (kx - flame_w + sway * 0.2, fy - flame_h * 0.35),
                (kx - flame_w * 0.55 + sway * 0.55, fy - flame_h * 0.72),
                (kx + sway, fy - flame_h),
                (kx + flame_w * 0.55 + sway * 0.55, fy - flame_h * 0.72),
                (kx + flame_w + sway * 0.2, fy - flame_h * 0.35),
            ]
            fd.polygon(outer_pts, fill=(255, 118, 42, 255))
            mid_pts = [
                (kx, fy + 1),
                (kx - flame_w * 0.65 + sway * 0.2, fy - flame_h * 0.32),
                (kx + sway * 0.75, fy - flame_h * 0.78),
                (kx + flame_w * 0.65 + sway * 0.2, fy - flame_h * 0.32),
            ]
            fd.polygon(mid_pts, fill=(255, 206, 72, 255))
            fd.ellipse(
                (kx - 2.3 + sway * 0.2, fy - 8.5, kx + 2.3 + sway * 0.2, fy - 1.5),
                fill=(255, 249, 210, 255),
            )

        # Pass 3: twinkling 4-point sparkles
        for sx, sy, sr, scol, sp in sparkle_spots:
            tw = 0.35 + 0.65 * (0.5 + 0.5 * math.sin(t + sp))
            draw_four_point_star(fd, sx, sy, sr * tw, sr * 0.33 * tw, (*scol, int(115 + 140 * tw)))

        composed.alpha_composite(flame_layer)
        pal = composed.convert("RGB").quantize(
            colors=128,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
        frames.append(pal)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(
        out_path,
        format="GIF",
        save_all=True,
        append_images=frames[1:],
        optimize=True,
        duration=GIF_DURATION_MS,
        loop=0,
        disposal=2,
    )


def main() -> None:
    if not CONFIG_PATH.exists():
        raise SystemExit(f"Missing {CONFIG_PATH}")

    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    members = config.get("members", [])

    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    only = set(sys.argv[1:])
    logo_cropped, logo_path, logo_data_uri = build_logo(config)
    resolved_music = build_music(config)
    if not only or not CDCH_GIF.exists():
        generate_animated_gif(config, {}, None, logo_cropped, CDCH_GIF)
    if not only or not SAMPLE_GIF.exists():
        generate_animated_gif(config, {"name": "Tên người nhận"}, sample_avatar(), logo_cropped, SAMPLE_GIF)

    enriched_members: list[dict[str, Any]] = []
    for member in members:
        mid = str(member["id"]).strip()
        if not member.get("photo"):
            enriched_members.append({**member, "gifPath": "assets/email-cdch.gif"})
            continue
        photo_path = ROOT / member["photo"]
        avatar_out = ASSETS_DIR / mid / "avatar-pixel.png"
        gif_out = ASSETS_DIR / mid / "email-polaroid.gif"
        if not only or mid in only or not (avatar_out.exists() and gif_out.exists()):
            if not photo_path.exists():
                raise FileNotFoundError(f"Photo not found for '{mid}': {photo_path}")
            cropped = load_avatar(photo_path)
            avatar_out.parent.mkdir(parents=True, exist_ok=True)
            resize_pixel_crisp(cropped, 384 if is_photo(cropped) else 420).save(avatar_out, format="PNG", optimize=True)
            generate_animated_gif(config, member, cropped, logo_cropped, gif_out)
            print(f"  - [{mid}] avatar-pixel.png, email-polaroid.gif: {gif_out.stat().st_size / 1024:.1f} KB")
        with Image.open(avatar_out) as avatar:
            enriched_members.append({
                **member,
                "avatarPath": f"assets/{mid}/avatar-pixel.png",
                "gifPath": f"assets/{mid}/email-polaroid.gif",
                "isPhoto": is_photo(avatar.convert("RGBA")),
            })

    js_payload = {
        "siteUrl": config.get("siteUrl", ""),
        "orgName": config.get("orgName", "ITUS"),
        "logoPath": logo_path,
        "logoDataUri": logo_data_uri,
        "music": resolved_music,
        "defaultSender": config.get("defaultSender", ""),
        "emailTeaserTemplate": config.get("emailTeaserTemplate", ""),
        "letterTemplate": config.get("letterTemplate", ""),
        "members": enriched_members,
    }
    js_content = (
        "// Auto-generated by build_assets.py — do not edit directly.\n"
        "window.ITUS_BIRTHDAY_DATA = "
        + json.dumps(js_payload, ensure_ascii=False, indent=2)
        + ";\n"
    )
    MEMBERS_DATA_JS.write_text(js_content, encoding="utf-8")
    print(f"Wrote {MEMBERS_DATA_JS.relative_to(ROOT)} ({MEMBERS_DATA_JS.stat().st_size / 1024:.1f} KB)")
    print("Done!")


if __name__ == "__main__":
    main()
