# StatLens Core

Explore a table, compare groups and turn the results into a report. StatLens Core runs in your browser and keeps your data on your device. It needs no account, API key or database server.

![StatLens Core showing the distribution of 590 valid study session durations](Docs/StudySessions.png)

## Run locally

Install Node.js 24 with npm, then run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). The Node server serves the static files in `out/`. Use `npm run dev` for development, or set `PORT` to run the production build on another port.

For offline use, visit the production build on localhost or a dedicated HTTPS origin. Wait for **Help and shortcuts** to show **Ready for offline use** before disconnecting. The first visit downloads the app, fonts and export tools. Development mode does not install the offline cache.

## Explore the example

1. Open **Study sessions** and select **Box plot**. Five potential outliers remain in the calculations. The table button below the chart shows the values behind it.
2. Open **Duration by topic** under **Saved lenses**. Compare the five groups and use **Filters** to narrow the selection. **Save lens** captures your choices.
3. Select **Add to report** to include the chart and summary. Reorder the blocks, add a note and export a PDF or Markdown archive. The methods appendix records the source identity, counts, filters and statistical conventions.
4. Choose **Projects → Export project** to download a portable `.statlens` file. Use **Open .statlens** to reopen it as an independent copy.

Two other synthetic datasets cover daily café operations and measurement quality. For your own data, select **Import data** for CSV or TSV, or **Paste data** for a table or single column. Review headers, separators, types, invalid values and missing entries before accepting. The source records remain read-only.

## Statistics and files

- Analyze numeric distributions with histograms, box plots and empirical cumulative distributions. Compare groups on a shared scale, inspect category frequencies and calculate Pearson correlation using complete pairs.
- Export summary or frequency tables as CSV, individual charts as PNG or PDF, and full reports as PDF or Markdown with companion SVGs.
- Browser storage belongs to the current browser profile and origin. It can be cleared or evicted. Keep a separate project file for important work. Project files are unencrypted and include the complete original source, even when filters hide records.
- Import limits are 48 MiB, 500,000 rows, 1,000 columns and four million cells. Calculation and display limits are described in the [statistical methods](Docs/StatisticalMethods.md) and [project format](Docs/ProjectFormat.md).

## Verify a change

```sh
npm run typecheck
npm test
npm run build
```

For the browser suite, start the production server and run the following in a separate terminal with Python, Playwright, PyMuPDF and Chromium installed.

```sh
python3 Scripts/browser.py --url http://localhost:3000
```

The browser suite uses a disposable profile. Pass `--chromium` to specify a Chromium executable. See [third-party notices](Docs/ThirdPartyNotices.txt) and the [font licenses](public/fonts/).
