"""Installs the app on a running emulator, uses it by tapping, and takes screenshots.

python3 android/try.py android/build/unmark.apk SCREENSHOT_FOLDER
"""

import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
apk, shots = sys.argv[1], Path(sys.argv[2])
shots.mkdir(parents=True, exist_ok=True)
PHOTO = ROOT / "testdata/demo/photo.jpg"
SAVED = "/sdcard/Pictures/unmark/photo-clean.jpg"
HEIGHT = 2400  # Of the Pixel 7 the workflow starts.


def adb(*args: str) -> bytes:
    return subprocess.run(["adb", *args], check=True, stdout=subprocess.PIPE, timeout=90).stdout


def screenshot(name: str) -> None:
    time.sleep(1)
    (shots / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def on_screen() -> list[tuple[str, tuple[int, int]]]:
    """Every visible text with the middle of its box."""
    xml = adb("exec-out", "uiautomator", "dump", "/dev/tty").decode("utf-8", "replace")
    if "</hierarchy>" not in xml:
        return []
    items = []
    for node in ET.fromstring(xml[xml.index("<?xml") : xml.index("</hierarchy>") + 12]).iter("node"):
        left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "0 0 0 0")))
        for text in (node.get("text"), node.get("content-desc")):
            if text and right > left and bottom > top:
                items.append((text, ((left + right) // 2, (top + bottom) // 2)))
    return items


def find(text: str, scroll: bool = False, seconds: int = 60) -> tuple[int, int]:
    """Wait for a text to stand still, scrolling down for it if asked. The start of a longer text counts too."""
    deadline = time.time() + seconds
    seen: list = []
    before = None
    while time.time() < deadline:
        seen = on_screen()
        # The bottom edge belongs to the system's gesture bar, so a tap there is lost.
        places = [middle for label, middle in seen if label == text] + [middle for label, middle in seen if label.startswith(text)]
        place = next((p for p in places if p[1] < HEIGHT * 0.94), None)
        if place and place == before:
            return place
        before = place
        if place:
            time.sleep(0.5)
            continue
        if scroll:
            adb("shell", "input", "swipe", "40", "1500", "40", "900", "300")
        time.sleep(1)
    screenshot("failed")
    raise SystemExit(f"never saw {text!r}. On screen: {[label for label, _ in seen]}")


def wait_for_file(path: str, expected: bytes, seconds: int = 20) -> bool:
    for _ in range(seconds):
        if subprocess.run(["adb", "exec-out", "cat", path], capture_output=True).stdout == expected:
            return True
        time.sleep(1)
    return False


def tap(text: str, **options) -> None:
    x, y = find(text, **options)
    adb("shell", "input", "tap", str(x), str(y))


def wait_for_storage(seconds: int = 120) -> None:
    """A phone reports that it has started a little before its storage can be written to."""
    deadline = time.time() + seconds
    while subprocess.run(["adb", "shell", "touch /sdcard/Download/.ready && rm /sdcard/Download/.ready"], capture_output=True).returncode:
        if time.time() > deadline:
            raise SystemExit("the phone's storage never became ready")
        time.sleep(2)


def wait_until_indexed(name: str, seconds: int = 120) -> None:
    """The file picker lists only what the phone's media index knows, and that starts up late."""
    deadline = time.time() + seconds
    query = "content query --uri content://media/external/images/media --projection _display_name"
    while name not in subprocess.run(["adb", "shell", query], capture_output=True, text=True).stdout:
        if time.time() > deadline:
            raise SystemExit(f"the phone never indexed {name}")
        subprocess.run(["adb", "shell", "content call --uri content://media --method scan_volume --arg external_primary"], capture_output=True)
        time.sleep(2)


adb("install", "-r", apk)
wait_for_storage()
adb("push", str(PHOTO), "/sdcard/Download/photo.jpg")
wait_until_indexed("photo.jpg")
adb("shell", "am", "start", "-W", "-n", "io.github.srakim.unmark/.MainActivity")

find("Try an example", seconds=120)
screenshot("app-1-start")
tap("Try an example")
find("Invisible characters", scroll=True)
print("apk: example text cleaned and listed")
screenshot("app-2-detected")
for _ in range(4):
    tap("Copy clean text", scroll=True)
    # The button says so for two seconds only, so one look is all there is time for.
    if any(label == "Copied" for label, _ in on_screen()):
        break
else:
    screenshot("failed")
    raise SystemExit("the copy button never said that it copied")
print("apk: clean text copied")
screenshot("app-3-output")

adb("shell", "am", "force-stop", "io.github.srakim.unmark")
adb("shell", "am", "start", "-W", "-n", "io.github.srakim.unmark/.MainActivity")
tap("Images")
for attempt in range(6):
    tap("Choose images")
    try:
        tap("photo.jpg", seconds=15)
        break
    except SystemExit:
        # On a slow phone the picker gives up on its list of recent files. Opening it again helps.
        if attempt == 5:
            raise
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
find("EXIF", scroll=True)
screenshot("app-4-photo")
tap("Save photo.jpg", scroll=True)
time.sleep(1)
screenshot("app-5-saved")

expected = subprocess.run(["node", str(ROOT / "typescript/dist/cli.js")], input=PHOTO.read_bytes(), stdout=subprocess.PIPE, check=True).stdout
assert wait_for_file(SAVED, expected), "the saved photo is not the clean photo"
print("apk: clean photo saved to Pictures/unmark, byte for byte as expected")
print("apk: all checks pass")
