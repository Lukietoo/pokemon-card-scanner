"""With the built app running locally: python scripts/test-browser-prices.py

Requires Python Playwright and Chromium. Set CHROMIUM_PATH to override the binary
or SCANNER_TEST_PORT to override the local production server's port.
"""
import os
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright


def check(browser, card, number, sample, width, height, port, price):
    with browser.new_context(viewport={"width": width, "height": height}) as context:
        lookups, local_paths, blocked, errors = [], set(), [], []

        def intercept(route):
            url = urlparse(route.request.url)
            if url.hostname != "127.0.0.1" or url.port != port:
                blocked.append(url)
                return route.abort()
            local_paths.add(url.path)
            if url.path == "/api/overlay":
                query = parse_qs(url.query)
                lookups.append(query)
                if query == {"name": [card], "number": [number]}:
                    return route.fulfill(json={
                        "displayName": card, "setName": "Base Set", "number": number,
                        "cardId": f"base1-{number.split('/')[0]}", "marketPrice": price,
                        "variant": "normal", "source": "fallback",
                    })
                return route.fulfill(status=404, json={})
            if url.path == "/api/lookup":
                return route.fulfill(json={"matches": []})
            return route.continue_()

        context.route("**/*", intercept)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{port}", wait_until="domcontentloaded")
        with page.expect_file_chooser() as chooser:
            page.get_by_role("button", name="Upload", exact=True).click()
        assert not any(path.startswith("/ocr/") for path in local_paths), "Idle loaded OCR"
        chooser.value.set_files(Path(__file__).resolve().parents[1] / "public/samples" / sample)
        expect(page.get_by_alt_text("Uploaded card photo")).to_be_visible()
        status = page.get_by_test_id("live-status-pill")
        total = page.get_by_test_id("on-screen-total")
        badge = page.get_by_test_id("price-badge")
        if price is None:
            expect(status).to_have_text("Card identified · price unavailable", timeout=180000)
            expect(total).to_contain_text("Known total")
            expect(total).to_contain_text("0 priced · 1 unpriced")
            expect(total).not_to_contain_text("$0.00")
            expect(badge).to_contain_text("Price unavailable")
        else:
            expect(status).to_have_text("Card locked", timeout=180000)
            expect(total).to_contain_text("$12.34")
            expect(badge).to_contain_text("Fallback")
        assert {"name": [card], "number": [number]} in lookups, lookups
        assert {"/ocr/eng.traineddata.gz", "/ocr/worker.min.js"} <= local_paths, local_paths
        assert any(path.endswith("-lstm.wasm.js") for path in local_paths), local_paths
        assert not errors, errors
        # The UI may request an optional Google Fonts stylesheet; it is blocked too.
        assert all(url.hostname == "fonts.googleapis.com" for url in blocked), blocked
        print(f"{width}x{height}: identified {card} {number}; price fixture {price!r} correctly shown; no OCR CDN")


if __name__ == "__main__":
    port = int(os.environ.get("SCANNER_TEST_PORT", "3000"))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        try:
            check(browser, "Charizard", "4/102", "charizard-base.png", 390, 844, port, None)
            check(browser, "Pikachu", "58/102", "pikachu-base.png", 1200, 800, port, 12.34)
        finally:
            browser.close()
