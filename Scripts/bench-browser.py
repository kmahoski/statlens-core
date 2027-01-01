"""Time one synthetic 100k by 20 import, cancellation, analysis and PDF export.
Run with python3 Scripts/bench-browser.py http://localhost:3000
"""
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    csv = Path(folder) / 'benchmark.csv'
    with csv.open('w') as stream:
        print(','.join(f'{kind} {i}' for i in range(10) for kind in ('Measure', 'Label')), file=stream)
        for row in range(100_000):
            print(','.join(f'{(row + i) % 1000},Class {row % 12}' for i in range(10)), file=stream)
    print('CSV bytes', csv.stat().st_size)
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium')
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(180_000)
    expect.set_options(timeout=180_000)
    page.goto(sys.argv[1], wait_until='domcontentloaded')
    page.wait_for_selector('.drawing svg')
    page.get_by_role('button', name='Import data', exact=True).click()
    dialog = page.get_by_role('dialog')
    start = time.perf_counter()
    dialog.locator('input[type=file]').set_input_files(csv)
    expect(dialog.get_by_text('Column types and quality')).to_be_visible()
    print('File to full review (s)', round(time.perf_counter() - start, 3))
    start = time.perf_counter()
    dialog.get_by_role('button', name='Import data', exact=True).click()
    expect(dialog).to_have_count(0)
    expect(page.locator('.counts')).to_contain_text('100,000 valid')
    expect(page.locator('.summary')).to_contain_text('499.50')
    print('Accept to histogram (s)', round(time.perf_counter() - start, 3))
    expect(page.locator('.save-status')).to_have_attribute('title','Saved locally')
    page.get_by_role('button', name='Groups', exact=True).click()
    cancel = page.get_by_role('button', name='Cancel', exact=True)
    expect(cancel).to_be_visible()
    start = time.perf_counter()
    cancel.click()
    expect(page.get_by_text('Analysis cancelled.')).to_be_visible()
    print('Cancel to acknowledgement incl. automation (s)',round(time.perf_counter()-start,3))
    # Change views before the previous job has a chance to finish.
    for name in ['Relationship', 'Distribution', 'Categories']:
        page.get_by_role('button',name=name,exact=True).click()
    expect(page.locator('.summary')).to_contain_text('Distinct categories')
    expect(page.locator('.below tbody tr')).to_have_count(12)
    print('Fresh analysis confirmed')
    page.get_by_role('button',name='Report',exact=True).click()
    page.wait_for_selector('.rep-paper')
    start = time.perf_counter()
    with page.expect_download() as result:
        page.get_by_role('button', name='Export PDF',exact=True).click()
    path = result.value.path()
    print('Export PDF (s)',round(time.perf_counter()-start,3),'bytes',path.stat().st_size)
    print('Chromium',browser.version)
    browser.close()
