"""Browser test: serves the site and drives Chrome through the sample and a file upload.
Run: python3 tests/e2e.py  (needs Playwright)"""
import threading, http.server, functools, os
from playwright.sync_api import sync_playwright
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8081), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()

problems = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
    page.on("console", lambda m: m.type in ("error", "warning") and problems.append(m.text))
    page.on("pageerror", lambda e: problems.append(str(e)))
    page.goto("http://localhost:8081/")
    page.screenshot(path="/tmp/shc-start.png")

    page.click("#sample")
    page.wait_for_selector("#results:not([hidden])")
    assert page.text_content("#score-num") == "5", page.text_content("#score-num")
    assert page.text_content("#score-of") == "of 13"
    assert page.locator(".check").count() == 14
    assert page.locator(".check.fail").count() == 8
    # first failed check is selected and shows its activities
    assert "1. Logic" in page.text_content("#detail h3")
    assert page.locator("#detail tbody tr").count() == 4
    page.screenshot(path="/tmp/shc-results.png", full_page=True)

    page.locator(".check").nth(11).click()  # critical path test
    assert "12. Critical path test" in page.text_content("#detail h3")
    assert "Activity tested" in page.text_content("#detail")
    page.locator(".check").nth(4).click()  # hard constraints
    assert "Finish on or before" in page.text_content("#detail")

    # optional AI summary: opening it looks for LM Studio and explains what to do when it isn't running
    page.click("#narrative summary")
    page.wait_for_selector("#nar-msg.err")
    assert "Can't find LM Studio" in page.text_content("#nar-msg"), page.text_content("#nar-msg")

    with page.expect_download() as d:
        page.click("#xlsx")
    d.value.save_as("/tmp/shc.xlsx")

    # upload path
    page.click("#again")
    page.set_input_files("#file", os.path.join(ROOT, "samples/riverside-community-center.xer"))
    page.wait_for_selector("#results:not([hidden])")
    assert page.text_content("#score-num") == "5"

    # a bad file shows an error instead of breaking
    page.click("#again")
    page.set_input_files("#file", files=[{"name": "notes.xer", "mimeType": "text/plain", "buffer": b"hello there"}])
    page.wait_for_selector("#load-msg.err")

    m = b.new_page(viewport={"width": 390, "height": 844})
    m.goto("http://localhost:8081/")
    m.click("#sample")
    m.wait_for_selector("#results:not([hidden])")
    m.screenshot(path="/tmp/shc-mobile.png", full_page=True)
    sw = m.evaluate("document.documentElement.scrollWidth")
    assert sw <= 390, f"page is {sw}px wide on a 390px phone"
    b.close()

wb = openpyxl.load_workbook("/tmp/shc.xlsx")
assert wb.sheetnames == ["Summary", "Findings", "Project"], wb.sheetnames
assert wb["Summary"].max_row == 15
assert wb["Findings"].max_row > 20
problems = [x for x in problems if "ERR_CONNECTION_REFUSED" not in x and "ERR_FAILED" not in x]  # expected: nothing on localhost
print("console problems:", problems or "none")
print("E2E PASSED")
