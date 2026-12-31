# Aspire Study Planner

[**Open Aspire**](https://aspire-study-planner.wholepeace64.chatgpt.site/) · [Watch the 20-second guide](https://aspire-study-planner.wholepeace64.chatgpt.site/docs/aspire-demo.mp4) · [Report a problem](https://github.com/samiulsana2023-crypto/Samiul-/issues/new/choose) · [Release notes](CHANGELOG.md)

Aspire helps UPSC aspirants decide what to study today and when to revise it. Add a topic once and it appears on five review dates. You can also compare planned study time with the hours you actually spent.

[![Aspire dashboard with the weekly calendar, study targets, notes and study log](docs/dashboard.jpg)](https://aspire-study-planner.wholepeace64.chatgpt.site/)

## Try one topic

1. On a blank dashboard, select **See example**, then **Try this target**. Or choose **Add target** to enter your own topic.
2. Choose a subject, date and duration. Check the proposed dates, then select **Save**.
3. Open **Revision** to see your five reviews. Tick each one as you complete it. **Due** lists unfinished tasks through today.

For example, if you study **Fundamental Rights** on 1 April, Aspire schedules the following reviews.

| First review | Second | Third | Fourth | Fifth |
| --- | --- | --- | --- | --- |
| 2 April | 4 April | 7 April | 15 April | 30 April |
| +1 day | +3 days | +6 days | +14 days | +29 days |

Use **Log session** to record your actual start and end times. Ticking a target updates planned progress. Logged sessions determine your study hours and streak. You can also keep notes, add one-day tasks and schedule mock tests.

## Study offline

Open [the web app](https://aspire-study-planner.wholepeace64.chatgpt.site/) while online. In **Backups**, wait for **Ready offline in this browser** before disconnecting. You can install it where the browser offers that option.

For a standalone copy, [download the blank offline file](https://github.com/samiulsana2023-crypto/Samiul-/raw/refs/heads/main/offline.html) and open it in a browser. When your browser blocks file storage, download an updated copy after each change.

## Keep your records safe

Aspire stores your plan in the current browser. Other devices, browser profiles, web addresses and downloaded copies have separate records. Clearing site data can erase the plan and local recovery points.

- Use **Backups** and **Full Data Backup** regularly and before changing devices. Keep the file somewhere private.
- To move your plan, open **Backups**, choose **Restore** and check the preview before choosing **Merge** or **Replace**.
- To recover deleted items, open **Backups** and **Recycle Bin**.
- To recommend Aspire, use **Share Aspire**. A personal offline copy includes your records, so keep it and your backup files private.

## Help improve Aspire

[Report a bug or suggest an improvement](https://github.com/samiulsana2023-crypto/Samiul-/issues/new/choose). A short example with the browser, device, steps and expected result is especially useful. Use fictional data for public reports.

## Run locally and contribute

From the project folder, run the following command with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local planner](http://127.0.0.1:8000/). For GitHub Pages, serve the repository root over HTTPS. The app has no build dependencies, backend or API key.

Edit `index.html`, `app.js` or `install.js`. If cached assets change, update the cache version in both `sw.js` and `app.js`. Rebuild the standalone copy and run the checks with Python 3 and Node.js 22 or later.

```sh
python3 offline.py
node --test tests/planner.test.cjs
```

Before sending a pull request, test in a fresh browser profile with fictional data. Check a target after a reload, its five revision dates, offline reopening and backup restoration.

## Copyright and licence

Copyright © 2026 Aspire Study Planner contributors, including Samiul Sana for his original contributions.

The [MIT License](LICENSE) covers this edition. You may copy, modify, distribute and sell it. Include the copyright and permission notices from LICENSE in all copies or substantial portions of the software.

### Separate commercial editions

Samiul Sana reserves all rights in his original additions developed separately for a proprietary edition, unless expressly licensed otherwise. Permission to use those additions must come from their rights holder or applicable law. This reservation does not limit anyone’s rights in the MIT-licensed code or change the terms of earlier releases.
