# Aspire Study Planner

Plan each day, schedule revision and compare planned study with time actually spent. Aspire runs in the browser without a backend or API key.

## Try it

Open the bundled **offline.html** for a standalone copy. For the installable version, run `python3 -m http.server 8000 --bind 127.0.0.1` from this folder and open http://127.0.0.1:8000/ in a modern browser. For GitHub Pages, serve the repository root over HTTPS. Open the published address online once and check offline readiness in Backups before disconnecting.

1. Add a topic under Today's targets. A topic added on 1 April is scheduled for revision on 2, 4, 7, 15 and 30 April.
2. Use daily tasks for one-day reminders. Record mock tests and keep notes alongside your plan.
3. Log start and end times to track study hours on the calendar. Review unfinished work in the due list.

## Protect your records

Records stay in the current browser. A new device, browser profile or web address may have separate storage. Clearing site data can erase records and local recovery history. Export a full backup regularly and before moving to another address. Restore it privately in the destination browser.

Never publish personal backups or downloaded copies containing your records. The bundled offline.html is generated from the blank app.

## Contributing

Edit index.html, app.js or install.js and run `python3 offline.py` to rebuild the standalone file. Update the cache version in sw.js and app.js together when changing cached assets. Test a fresh profile, a saved target after reload, the five revision dates, offline reopening and backup restoration with dummy data. Include reproduction steps and browser details with bug reports.

## Licence

MIT. See LICENSE.
