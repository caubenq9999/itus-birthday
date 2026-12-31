"""python -m unittest discover test"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from PIL import Image

import build_assets as b


class Avatar(unittest.TestCase):
    def test_photo_background_is_removed(self):
        avatar = b.load_avatar(ROOT / "public/assets/xuanhuy/wall/IMG_6216.jpg")
        self.assertFalse(b.is_photo(avatar))
        self.assertEqual(avatar.getpixel((0, 0))[3], 0)
        self.assertEqual(avatar.getpixel((avatar.width // 2, avatar.height // 2))[3], 255)
        colours = {p[:3] for p in avatar.crop((0, 0, avatar.width, 60)).getdata() if p[3]}
        self.assertTrue(any(r > 200 and g < 100 for r, g, _ in colours), "thiếu nón")
        self.assertTrue(avatar.width <= 218 and avatar.height <= 242)

    def test_no_person_is_not_cut(self):
        self.assertIsNone(b.cut_out_person(Image.new("RGB", (300, 300), "white")))


if __name__ == "__main__":
    unittest.main()
