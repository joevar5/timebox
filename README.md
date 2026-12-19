# Timebox

A day-planner that puts your tasks on an hourly timetable and tells you honestly whether they fit.
Plain HTML, CSS and JavaScript. No backend, no account. Your tasks live in your browser.

**Live:** https://joevar5.github.io/timebox/

## Features

- **Timetable** for 06:00–24:00. Click an empty hour and type `Audit, 1.5h` to add a task. Drag blocks to move them.
- **Tasks board** grouped by Overdue, Due today, Upcoming, No due date and Done.
- **Auto-schedule** drops a task into the first free 30-minute gap, rolling to the next day when today is full.
- **Cost of yes**: before you add a task, it shows where it will land and how much of today it uses.
- **Honest hours**: rate finished tasks and Timebox learns how long things really take, then pads new estimates to match.
- **Rot meter**: a task you keep pushing back wilts and asks you to split, shrink or drop it.
- **Focus timer**: a floating always-on-top window (Chrome/Edge) with a countdown for the current block. The tab title and icon show it too.
- **Reminders** for due dates while the page is open (browser notifications, with an in-page fallback).
- **Block in Teams or Google Calendar** with one click, so your phone reminds you.
- **Export / import** your tasks as a JSON file (header icons).
- Light and dark themes.

## Run it

Open `index.html` in a browser. Nothing else is needed: Tailwind CSS, icons and fonts are all included in the repo.

## Develop

```sh
npm install      # dev tools only (Tailwind CLI, plus the sources of the vendored fonts/icons)
npm run build    # rebuild tailwind.css after changing classes in index.html or app.js
npm test         # unit tests for the scheduling logic
```

| File | What it is |
| --- | --- |
| `index.html` | Page markup. Events are wired with `data-click`, `data-change`, `data-submit`, … attributes, not inline handlers. |
| `app.js` | UI: rendering, the event dispatcher (`ACTIONS`), storage, focus timer. |
| `logic.js` | Pure logic (dates, free-slot search, honest hours, ordering). No DOM, so it is tested directly. |
| `logic.test.js` | Tests, run with Node's built-in test runner. |
| `styles.css` | Hand-written styles. `tailwind.css` is generated; do not edit it. |
| `vendor/` | Lucide icons and IBM Plex fonts, copied from npm. |

## Data and privacy

Tasks are stored in `localStorage` in the browser you use, so they do not sync between devices.
Use Export/Import to back up or move them. If the saved data ever cannot be read, a copy is kept
under the `cf_plain_tasks_corrupt` key instead of being overwritten.

## Limits

- Reminders only fire while the tab is open.
- The auto-scheduler looks 30 days ahead.
- Manual scheduling can overlap tasks (the edit drawer asks first).
