# Aspire release notes

## 28 December 2026

### Trying Aspire

- A blank planner now offers a worked example for Fundamental Rights. You can preview the five revision dates and edit the target before you save it.
- The Revision screen distinguishes between reviews due now, upcoming reviews and completed reviews.
- Use **Share Aspire** to copy a clean link. The standalone file links to the public project so you can share Aspire without sending your own copy.
- A short [mobile walkthrough](docs/aspire-demo.mp4) and two GitHub issue templates are available.

### Offline use

- Fixed a Recycle Bin error when deleting a note or another record in a new standalone file with browser storage blocked. In this mode, changes still require a fresh download.
- The offline cache now recognises links to the planner with query parameters. It still only serves the files on its list.
- The offline file reuses its built-in landscape illustration, which reduces its size.

### Verification

Ten automated checks cover scheduling, storage fallback, session duration, backups, merging, offline packaging, cached links and the first-use experience. Run them with `node --test tests/planner.test.cjs`.

## 22 December 2026

The initial public version included daily study targets, automatic revision scheduling, notes, mock tests, a study log, backup and restore, and the standalone offline file.
