"""Run against an already running StatLens Core build, with a disposable browser profile.

python3 -m pip install playwright pymupdf
python3 Scripts/browser.py --url http://localhost:3000
python3 Scripts/browser.py --dev --url http://127.0.0.1:3012
Use --output /tmp/check to retain downloads and screenshots for inspection.
"""
import argparse
import csv
from io import BytesIO, StringIO
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import fitz
from playwright.sync_api import expect, sync_playwright

SOURCE = b'X,Y,Group,Comment\r\n1,2,A,"quoted, text"\r\n2,4,B,"two\r\nlines"\r\n3,6,A,\r\n4,8,B,\r\n5,10,A,\r\n,12,B,\r\nbad,14,A,\r\n'
LENS = "Values above two"


def button(root, name):
    return root.get_by_role("button", name=name, exact=isinstance(name, str))


def run(browser, args, out):
    context = browser.new_context(viewport={"width": 1440, "height": 960},
                                  accept_downloads=True, color_scheme="light")
    page = context.new_page()
    page.set_default_timeout(30000)
    expect.set_options(timeout=30000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    dialog = page.get_by_role("dialog")
    counts = page.locator(".counts")

    def heading(name):
        expect(page.locator("h1")).to_have_text(name)

    def click(name):
        button(page, name).click()

    def nav(name):
        toggle = button(page, "Toggle navigation")
        if toggle.is_visible() and toggle.get_attribute("aria-expanded") == "false":
            toggle.click()
        button(page.get_by_role("navigation", name="Workspace"), name).click()
        heading("Report builder" if name == "Report" else name)

    def summary(label, value):
        item = page.locator(".summary dl div").filter(has=page.get_by_text(label, exact=True))
        expect(item.locator("dd")).to_have_text(value)

    def saved():
        expect(page.locator(".save-status")).to_have_attribute("title", "Saved locally")

    def project(name):
        expect(dialog).to_have_count(0)
        expect(button(page, "Project library, " + name)).to_be_visible()
        saved()

    def download(name, filename):
        with page.expect_download(timeout=60000) as event:
            click(name)
        file = event.value
        assert file.suggested_filename.lower().endswith(Path(filename).suffix)
        file.save_as(out / filename)
        return (out / filename).read_bytes()

    def open_copy(data):
        with page.expect_file_chooser() as chooser:
            button(dialog, "Open .statlens").click()
        chooser.value.set_files({"name": "copy.statlens", "mimeType": "application/octet-stream",
                                 "buffer": data})

    try:
        page.goto(args.url, wait_until="domcontentloaded", timeout=90000)
        project("Study sessions")
        heading("Distribution")
        summary("Valid count", "590")
        expect(page.locator(".drawing svg")).to_be_visible()
        page.screenshot(path=out / "first-launch.png")
        for example, expected in [("Café operations", "1,095 valid"), ("Measurement quality", "3 invalid")]:
            click("Open example")
            button(dialog, re.compile("^" + example)).click()
            project(example)
            expect(counts).to_contain_text(expected)
        print("PASS first launch and three synthetic examples", flush=True)

        click("Paste data")
        dialog.locator("textarea").fill("1\n2\n\nbad\n3")
        button(dialog, "Review data").click()
        expect(dialog.get_by_text("Column types and quality")).to_be_visible()
        button(dialog, "Import data").click()
        project("Pasted data")
        summary("Mean", "2.00")
        for detail in ["3 valid", "1 missing", "1 invalid"]:
            expect(counts).to_contain_text(detail)

        click("Import data")
        dialog.locator('input[type="file"]').set_input_files({
            "name": "Observations.csv", "mimeType": "text/csv", "buffer": SOURCE})
        expect(dialog.get_by_text("Column types and quality")).to_be_visible()
        expect(dialog.get_by_label("Type of X", exact=True)).to_have_value("numeric")
        button(dialog, "Import data").click()
        project("Observations")
        summary("Mean", "3.00")
        click("Box plot")
        expect(button(page, "Box plot")).to_have_attribute("aria-pressed", "true")
        click("ECDF")
        expect(button(page, "ECDF")).to_have_attribute("aria-pressed", "true")
        click("Histogram")
        summary("Median", "3.00")
        print("PASS worker import, multiline CSV, missing and invalid values, charts", flush=True)

        nav("Overview")
        expect(page.get_by_role("region", name="Quality by column")).to_be_visible()
        click("Prepare data")
        heading("Data table")
        page.get_by_label("Search all source columns").fill("quoted")
        expect(page.locator(".dv-table tbody tr")).to_have_count(1)
        page.get_by_label("Search all source columns").fill("")
        page.get_by_label("Exclude row 2", exact=True).check()
        expect(page.get_by_text("Restore all manually excluded rows")).to_be_visible()
        expect(counts).to_contain_text("1 excluded")
        click("Restore all manually excluded rows")
        expect(page.get_by_label("Exclude row 2", exact=True)).not_to_be_checked()
        click("Column settings")
        page.get_by_label("Display name").fill("Observed")
        page.get_by_label("Missing tokens for all columns").fill("bad")
        click("Apply changes")
        expect(button(page, "Observed")).to_be_visible()
        nav("Distribution")
        expect(counts).to_contain_text("2 missing")
        click("Undo change")
        nav("Distribution")
        expect(counts).to_contain_text("1 invalid")

        nav("Categories")
        summary("Distinct categories", "2")
        expect(page.locator(".below tbody tr")).to_have_count(2)
        nav("Groups")
        expect(page.get_by_label("Group by", exact=True)).to_have_value("2")
        expect(page.get_by_text("Group statistics", exact=True)).to_be_visible()
        nav("Relationship")
        summary("Complete pairs", "5")
        summary("Pearson r", "1.000")
        nav("Distribution")
        summary("Mean", "3.00")
        click("Filters")
        dialog.get_by_label("Condition").select_option(">")
        dialog.get_by_label("Filter value").fill("2")
        button(dialog, "Apply filters").click()
        summary("Mean", "4.00")
        expect(counts).to_contain_text("4 excluded")
        click("Save lens")
        dialog.get_by_label("Name").fill(LENS)
        button(dialog, "Save lens").click()
        click("Filters (1)")
        button(dialog, "Clear filters").click()
        summary("Mean", "3.00")
        click(LENS)
        summary("Mean", "4.00")
        print("PASS preparation, exclusions, undo, groups, pairs, filters and lens restoration", flush=True)

        click("Export analysis")
        table = download("Summary table as CSV", "summary.csv")
        rows = list(csv.reader(StringIO(table.decode("utf-8-sig"))))
        assert float(next(row[1] for row in rows if row[0] == "Mean")) == 4
        click("Export analysis")
        png = download(re.compile("^Chart as PNG"), "chart.png")
        assert png.startswith(b"\x89PNG") and int.from_bytes(png[16:20], "big") == 3200
        click("Export analysis")
        chart = download("Chart as PDF", "chart.pdf")
        with fitz.open(stream=chart, filetype="pdf") as pdf:
            assert len(pdf) == 1
        click("Add to report")
        button(dialog, "Add and review").click()
        heading("Report builder")
        page.get_by_label("Title", exact=True).fill("Observed sample")
        click("Add note")
        page.get_by_role("textbox", name=re.compile("^User note")).fill("Verified note")
        expect(page.get_by_role("article", name="Report preview")).to_contain_text("Verified note")
        bundle = download("Markdown", "report.zip")
        with ZipFile(BytesIO(bundle)) as archive:
            assert sum(n.endswith(".svg") for n in archive.namelist()) == 2
            assert "Verified note" in archive.read("report.md").decode()
        report = download("Export PDF", "report.pdf")
        with fitz.open(stream=report, filetype="pdf") as pdf:
            text = " ".join(p.get_text() for p in pdf)
            assert all(s in text for s in ["Observed sample", "Verified note", "Mean"])
        print("PASS CSV, PNG, chart PDF, Markdown archive and report PDF", flush=True)

        saved()
        click("Projects")
        assert download("Download original source", "original.csv") == SOURCE
        raw = download("Export project", "saved.statlens")
        assert raw.startswith(b"STATLENS") and raw.endswith(SOURCE)
        click("Projects")
        open_copy(raw[:-1])
        expect(dialog.get_by_role("alert")).to_contain_text("truncated")
        open_copy(raw[:-1] + bytes([raw[-1] ^ 1]))
        expect(dialog.get_by_role("alert")).to_contain_text("checksum")
        open_copy(raw)
        project("Observations")
        summary("Mean", "4.00")
        nav("Report")
        expect(page.get_by_role("article", name="Report preview")).to_contain_text("Verified note")
        click(LENS)
        summary("Mean", "4.00")
        saved()
        print("PASS lossless original, corrupt/truncated file rejection, portable project reopen", flush=True)

        # Two independent editors open the same revision in a disposable profile.
        # Only the first save should succeed. A stale writer must show recovery UI.
        stale = context.new_page()
        stale.goto(args.url, wait_until="domcontentloaded")
        expect(stale.locator("h1")).to_have_text("Distribution")
        expect(stale.locator(".summary")).to_be_visible()
        nav("Relationship")
        summary("Complete pairs", "3")
        saved()
        button(stale.get_by_role("navigation", name="Workspace"), "Categories").click()
        expect(stale.locator("main").get_by_role("alert")).to_contain_text("another window")
        stale.close()
        page.reload(wait_until="domcontentloaded")
        heading("Relationship")
        summary("Complete pairs", "3")
        click("Projects")
        button(dialog, "Recover previous save").first.click()
        project("Observations (recovered)")
        heading("Distribution")
        summary("Mean", "4.00")
        print("PASS concurrent editor conflict, reload and previous revision recovery", flush=True)

        if not args.dev:
            page.wait_for_function("() => !!navigator.serviceWorker.controller", timeout=60000)
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded")
            summary("Mean", "4.00")
            nav("Categories")
            summary("Distinct categories", "2")
            nav("Overview")
            expect(page.get_by_role("region", name="Quality by column")).to_be_visible()
            nav("Distribution")
            summary("Mean", "4.00")
            click("Export analysis")
            assert download("Chart as PDF", "offline.pdf").startswith(b"%PDF")
            print("PASS offline reload, worker analysis, quality overview and chart export", flush=True)

        click("Use dark theme")
        for width, height in [(820, 1180), (390, 844)]:
            page.set_viewport_size({"width": width, "height": height})
            nav("Data table")
            expect(page.get_by_label("Selected column")).to_be_visible()
            page.screenshot(path=out / f"data-{width}.png")
            nav("Distribution")
            summary("Mean", "4.00")
            page.screenshot(path=out / f"chart-{width}.png")
        assert not errors, errors
        print("PASS dark theme, tablet and phone navigation", flush=True)
    except Exception:
        print("Browser errors:", errors, flush=True)
        print(page.locator("body").inner_text()[:3500], flush=True)
        page.screenshot(path=out / "failure.png")
        raise
    finally:
        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://localhost:3000")
    parser.add_argument("--dev", action="store_true", help="Skip production service worker checks")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    options = parser.parse_args()
    with TemporaryDirectory() as temporary, sync_playwright() as playwright:
        folder = options.output or Path(temporary)
        folder.mkdir(parents=True, exist_ok=True)
        chromium = playwright.chromium.launch(executable_path=options.chromium)
        try:
            run(chromium, options, folder)
        finally:
            chromium.close()
