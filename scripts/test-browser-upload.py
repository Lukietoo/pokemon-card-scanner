"""Run against a local production server with Python Playwright, Chromium and ffmpeg.
SCANNER_TEST_PORT defaults to 3000; optional CHROMIUM_PATH overrides Chromium.
"""
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def fixtures(root):
    for filename, size in (("first.webm", "160x120"), ("next.webm", "192x144")):
        run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
             f"color=c=green:s={size}:r=10", "-t", "5", "-c:v", "libvpx",
             str(root / filename)], check=True)
    run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
         "sine=frequency=440:duration=1", "-c:a", "libopus",
         str(root / "audio.webm")], check=True)


def check(browser, root, port, width, height):
    with browser.new_context(viewport={"width": width, "height": height}) as context:
        # Scope this to media decoding; prevent unrelated fonts and remote OCR
        # dependencies from being required for the blank clip.
        context.route("https://**/*", lambda route: route.abort())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{port}", wait_until="domcontentloaded")

        def upload(payload):
            with page.expect_file_chooser() as chooser:
                page.get_by_role("button", name="Upload", exact=True).click()
            chooser.value.set_files(payload)

        status = page.get_by_test_id("live-status-pill")
        broken_png = {"name": "bad.png", "mimeType": "image/png", "buffer": b"not pixels"}
        broken_webm = {"name": "bad.webm", "mimeType": "video/webm", "buffer": b"not frames"}
        unsupported = {"name": "bad.txt", "mimeType": "text/plain", "buffer": b"not media"}
        upload(broken_png)
        expect(status).to_contain_text("Couldn't open this photo")
        expect(page.get_by_role("heading", name="Point, upload, or run the demo")).to_be_visible()

        upload(root / "first.webm")
        player = page.locator("video.visible")
        page.wait_for_function("document.querySelector('video.visible')?.videoWidth===160")
        page.get_by_role("button", name="Pause", exact=True).click()
        scrub = page.get_by_label("Scrub video")
        scrub.fill("1.25")
        original_src = player.get_attribute("src")
        original_total = page.get_by_test_id("on-screen-total").inner_text()
        for media, kind in ((broken_png, "photo"), (broken_webm, "video"),
                            (root / "audio.webm", "video"), (unsupported, "file")):
            upload(media)
            expect(status).to_contain_text(f"Couldn't open this {kind}", timeout=16000)
            expect(scrub).to_be_enabled()
            expect(page.get_by_role("button", name="Play", exact=True)).to_be_visible()
            expect(player).to_have_attribute("src", original_src)
            assert abs(player.evaluate("(video) => video.currentTime") - 1.25) < 0.15
            assert player.evaluate("(video) => video.paused")
            assert page.get_by_test_id("on-screen-total").inner_text() == original_total

        upload(root / "next.webm")
        page.wait_for_function("document.querySelector('video.visible')?.videoWidth===192")
        expect(status).not_to_contain_text("Couldn't open")
        assert player.get_attribute("src") != original_src
        assert not [error for error in errors if "decode" in error.lower()], errors
        print(f"{width}x{height}: rejected four invalid uploads, kept paused frame, loaded valid replacement")


if __name__ == "__main__":
    with TemporaryDirectory() as temp, sync_playwright() as playwright:
        root = Path(temp)
        fixtures(root)
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        try:
            for width, height in ((1200, 800), (390, 844)):
                check(browser, root, int(os.environ.get("SCANNER_TEST_PORT", "3000")), width, height)
        finally:
            browser.close()
