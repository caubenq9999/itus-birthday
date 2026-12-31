"""Vẽ ảnh pixel và GIF cho một người. Vercel gọi qua POST /api/draw, trên máy thì đọc stdin (xem lib/draw.js)."""
import base64
import binascii
import hmac
import io
import json
import os
import sys
import tempfile
import traceback
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_assets as art  # noqa: E402
from PIL import Image  # noqa: E402

b64 = lambda data: base64.b64encode(data).decode("ascii")


def draw(job: dict) -> dict:
    name = str(job["name"])
    if job.get("photo"):
        person = art.load_avatar(io.BytesIO(base64.b64decode(job["photo"])))
        avatar = art.resize_pixel_crisp(person, 384 if art.is_photo(person) else 420)
    else:  # chỉ đổi tên: giữ người đã vẽ
        person = avatar = Image.open(io.BytesIO(base64.b64decode(job["avatar"]))).convert("RGBA")
    # Vercel không đưa public/ vào hàm Python nên logo có một bản trong art/
    logo = Image.open(art.ROOT / "art" / "itus-logo.png").convert("RGBA")
    png = io.BytesIO()
    avatar.save(png, format="PNG", optimize=True)
    with tempfile.TemporaryDirectory() as folder:
        gif = Path(folder) / "card.gif"
        art.generate_animated_gif({}, {"name": name}, person, logo, gif)
        return {"avatar": b64(png.getvalue()), "gif": b64(gif.read_bytes()), "isPhoto": art.is_photo(avatar)}


def allowed(header: str | None) -> bool:
    password = os.environ.get("ADMIN_PASSWORD", "")
    try:
        given = base64.b64decode((header or "").removeprefix("Basic ")).partition(b":")[2]
    except (binascii.Error, ValueError):
        return False
    return bool(password) and hmac.compare_digest(given, password.encode("utf-8"))


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if not allowed(self.headers.get("Authorization")):
            return self.reply(401, {"error": "Unauthorized"})
        try:
            job = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            result = draw(job)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return self.reply(500, {"error": "draw failed"})
        self.reply(200, result)

    def reply(self, status: int, data: dict):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    result = draw(json.loads(sys.stdin.buffer.read()))
    print(json.dumps(result))
