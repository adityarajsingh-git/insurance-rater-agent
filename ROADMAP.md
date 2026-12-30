# Roadmap

## Shipped
- [x] Upload a motor policy PDF (chunked, resumable), OCR in the browser, deterministic rating for four insurers
- [x] Verdict-first run screen: OD/TP rates, premium bases, expected brokerage, decision trace, facts, PDF tab
- [x] Clarifying questions and inline fact correction with revisions
- [x] History list with search, delete, copy link and printable report
- [x] Sample policies per insurer

## Batch and portfolio
- [x] User can pick or drop several PDFs at once and watch them process one after another in a queue, with per-file status and links to each result
- [x] User can open a Portfolio screen that totals expected brokerage across all analyses, split by insurer, with a per-policy table
- [x] User can export the portfolio as a CSV file (one row per policy: insurer, type, OD/TP rate, base, brokerage, status)
- [x] Portfolio can be filtered by insurer and status, and flags policies that still need an answer

- [x] Portfolio filters by policy type and analysed-on date range, and prints a brokerage statement grouped by insurer with subtotals

## Reliability
- [x] When a policy in a batch fails, it can be retried individually without re-uploading
- [x] Failed or interrupted runs show a clear "Resume all" action in history (failed and awaiting-text runs; cut-short uploads still need the file chosen again)
- [ ] Offline OCR: bundle the tesseract worker and language data instead of loading from a CDN

## Insight
- [x] Rate lookup screen (`#/lookup`): type the risk facts, get the cited verdict from the grid with no PDF, and answer the agent's questions in place
- [x] Grid explorer (`#/grids`): browse and search each insurer's normalised grid tables
- [x] Link each cell a verdict cites to its row in the Grid explorer, highlighted (cited chips are links; `#/grids?i=…` opens the table with the rows highlighted)
- [x] What-if tab on a run: change a fact and preview the rate without saving a revision (Save as answer turns it into a revision)
- [x] Compare two revisions of a run side by side (rates, facts, trace differences); comparing two different runs is still open
- [x] Revision timeline on a run showing which answer changed the rate (Revisions tab)

## Product
- [x] Compare two different runs side by side (`#/compare`: facts that differ, rates, brokerage, cited cells shared or unique; `g c`)
- [ ] Upload-a-grid flow for a new month's workbook `(owner)`
- [ ] Sign-in and per-user history `(owner)`
- [x] Keyboard shortcuts (n new, / search, j/k move through history, g-chords for screens, ? help dialog)
- [x] Portfolio rows can be ticked (two at a time) and opened in Compare; Compare exports a CSV and prints
- [x] Portfolio shows brokerage and effective rate by policy type
- [x] Compare several (3+) policies as columns (`#/compare?ids=a,b,c`, up to six, ticked in Portfolio; only differing facts shown; CSV and print)

## Next up
- [x] Rate lookup compares all four insurers for the same risk (insurer select: "Compare all insurers"), ranked by expected brokerage; Open jumps to that insurer's verdict
- [x] Renewals screen (`#/renewals`, `g e`): policies grouped by expiry (expired, 30, 60, 90 days) from the extracted policy end date, renewed ones detected by registration, iCalendar export of the reminders
- [x] Needs attention screen (`#/attention`, `g a`): every run waiting for an answer, failed, cut short or unsupported, with the question answerable inline
- [x] Run notes: free-text note and tags per run (Notes card on the run screen, `PUT /api/runs/:id/notes`), searchable in history and in the Portfolio CSV
- [x] Portfolio filter by tag, and tag chips in the Portfolio table
- [x] Data-quality report (`#/quality`, `g q`): weak OCR pages and unread or weak-page facts across all runs, each linking to the PDF page (`#<id>?page=N`)
- [ ] Grid change report: given two grid versions of an insurer, list the rates that moved `(owner)`
- [x] Placement check (`#/placement`, `g b`): each settled policy re-rated at the other insurers, best alternative and uplift, CSV export
- [x] Monthly brokerage trend: Portfolio "By month" card, stacked bars by insurer, numbers table and CSV; was: Portfolio chart of expected brokerage by month and insurer, from the analysed-on date
- [x] Backup and restore (`#/backup`, `g k`): download every run (page text, facts, answers, revisions, notes) as one JSON file and restore it with `POST /api/runs/import`; existing runs are skipped, PDF bytes are not included
- [x] Include the PDF files in a backup ("Include PDF files" option, base64 in the same JSON; restore re-attaches them via `PUT .../pdf/:i?restore=1`)
- [ ] Large backups: split PDFs into a zip or per-run files instead of one base64 JSON
- [x] Placement check with premiums typed from another insurer's quote (per run, saved in the browser, marked "from quote", CSV column)
- [x] Placement check summarises where moving business would pay: policies and extra brokerage per better-paying insurer
- [x] Renewal pipeline on the Renewals screen: brokerage up for renewal by policy-end month, 90-day tile, CSV export (Renewals now uses the shared loader)
- [ ] Move Portfolio and Attention onto the shared `useAllRuns` loader (pure refactor, tests unchanged)

## Money in (reconciliation and targets)
- [x] Payout reconciliation (`#/reconcile`, `g y`): upload an insurer's commission statement CSV, map its registration and amount columns, and see per policy whether the paid amount matches, falls short or exceeds the expected brokerage; unmatched statement lines and policies with no payout are listed; CSV export
- [ ] Reconciliation remembers the column mapping per insurer and keeps past statements in the browser so earlier months can be reopened
- [x] Brokerage target tracker: monthly target saved in the browser, progress bar against this month's settled brokerage (on the start screen)
- [ ] Target tracker on the Portfolio too: quarterly targets and the gap per insurer
- [x] Start screen dashboard: totals, policies needing attention, renewals due in 30 days and the latest runs at a glance, each tile linking to its screen

## Workflow
- [ ] Customer quote sheet: from Rate lookup "Compare all insurers", print a one-page comparison for a customer without showing brokerage
- [ ] Bulk answer: one answer (for example the GWP slab) applied to every run that is asking the same question, from Needs attention
- [ ] Saved views on the Portfolio (filter sets with a name, kept in the browser)
- [ ] Settings screen: broker name and default GWP slab used on printed statements and as a pre-filled answer `(owner)`
