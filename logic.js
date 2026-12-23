// Pure scheduling/date logic: no DOM, no global state (tasks are passed in), so node can test it.
// Loaded as a plain script in the browser (window.TimeboxLogic) and via require() in tests.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TimeboxLogic = factory();
})(this, function () {

const toDateStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const getTodayDateString = () => toDateStr(new Date());
const getTomorrowDateString = () => { const d = new Date(); d.setDate(d.getDate() + 1); return toDateStr(d); };

// Full task shape; old saved tasks get missing fields filled in on load
const TASK_DEFAULTS = {
    description: "", notes: "", urls: "",
    status: "To Do",          // Inbox | To Do | In Progress | Completed
    priority: "Medium",       // Urgent | High | Medium | Low
    startDate: "", dueDate: "",
    duration: 1,              // estimated hours (calendar block height)
    subtasks: [],             // [{id, text, done}]
    tags: [], project: "", category: "",
    moves: 0                  // times pushed later (rot meter); also optional actualHours, estimate
};

function normalizeTask(t) {
    const n = { ...structuredClone(TASK_DEFAULTS), ...t };
    if (t.duration === undefined) n.duration = t.hoursSpent || 1;
    if (t.status === undefined) n.status = t.completed ? "Completed" : "To Do";
    return n;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toMin = hhmm => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const toHHMM = m => (m = Math.round(m) % 1440, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); // round: durations like 85/60 h give float minutes; % 1440 shows midnight as 00:00
const fmtH = h => (Math.round(h * 10) / 10) + 'h';

// 'overdue' | 'today' | '' for an open task
function dueStatus(task, today = getTodayDateString()) {
    if (!task.dueDate || task.completed) return '';
    return task.dueDate < today ? 'overdue' : task.dueDate === today ? 'today' : '';
}

// "Audit, 1.5h" / "Audit 2h" -> { title: "Audit", hours: 1.5 }; default 1h
function parseTitleDuration(raw) {
    const hourRegex = /(?:,\s*([\d.]+)(?:h|hrs)?$)|(?:\s+([\d.]+)(?:h|hrs)$)/i;
    const m = raw.match(hourRegex);
    return m ? { title: raw.replace(hourRegex, '').trim(), hours: parseFloat(m[1] || m[2]) } : { title: raw, hours: 1 };
}

// ---------- day overview numbers ----------
const DAY_WINDOW_H = 18; // 06:00-24:00, the window the auto-scheduler fills

function dayMetrics(tasks, dateStr, now = new Date()) {
    const day = tasks.filter(t => t.date === dateStr);
    const dur = t => +(t.duration || t.hoursSpent || 1);
    const done = day.filter(t => t.completed);
    const hoursDone = done.reduce((h, t) => h + dur(t), 0);
    const hoursPlanned = day.filter(t => !t.completed && t.time).reduce((h, t) => h + dur(t), 0);
    const today = toDateStr(now);
    const open = tasks.filter(t => !t.completed && !(t.seriesId && t.date < today)); // a past day's routine copy is just skipped
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const timed = day.filter(t => !t.completed && t.time).sort((a, b) => a.time.localeCompare(b.time));
    // today: the task running now or the next one; other days: the first one
    const next = dateStr === today ? timed.find(t => toMin(t.time) + dur(t) * 60 > nowMin) : timed[0];
    const week = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(now); d.setDate(d.getDate() - 6 + i);
        const ds = toDateStr(d);
        return { date: ds, hours: tasks.filter(t => t.date === ds && t.completed).reduce((h, t) => h + dur(t), 0) };
    });
    return {
        total: day.length, done: done.length, hoursDone, hoursPlanned,
        hoursFree: Math.max(0, DAY_WINDOW_H - hoursDone - hoursPlanned),
        overdue: open.filter(t => dueStatus(t, today) === 'overdue').length,
        dueToday: open.filter(t => dueStatus(t, today) === 'today').length,
        unscheduled: open.filter(t => !t.time).length,
        next, nextMinutes: next && dateStr === today ? toMin(next.time) - nowMin : null, week,
    };
}

// ---------- free-slot search ----------
const busyRanges = (tasks, dateStr, ignoreId) => tasks
    .filter(t => t.date === dateStr && t.time && t.id !== ignoreId)
    .map(t => [toMin(t.time), toMin(t.time) + (t.duration || t.hoursSpent || 1) * 60]);
// 06:00, or the next half hour from now when dateStr is today
const dayStart = (dateStr, now) => dateStr === toDateStr(now)
    ? Math.max(6 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30) : 6 * 60;

// Scan 06:00-24:00 in 30-min steps for the first gap that fits `hours`
function findFreeSlot(tasks, dateStr, hours, ignoreId, now = new Date()) {
    const need = Math.ceil(hours * 2) * 30;
    const busy = busyRanges(tasks, dateStr, ignoreId);
    for (let s = dayStart(dateStr, now); s + need <= 24 * 60; s += 30) {
        if (busy.every(([b, e]) => s + need <= b || s >= e)) return toHHMM(s);
    }
    return null;
}

// Free hours left in the day (from now, if today), in 30-min steps
function freeHoursLeft(tasks, dateStr, now = new Date()) {
    const busy = busyRanges(tasks, dateStr);
    let h = 0;
    for (let s = dayStart(dateStr, now); s < 24 * 60; s += 30) if (busy.every(([b, e]) => s + 30 <= b || s >= e)) h += 0.5;
    return h;
}

// First free slot from today onward, rolling to the next day when a day is full
function findNextFreeSlot(tasks, hours, ignoreId, now = new Date()) {
    for (let i = 0; i < 30; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        const date = toDateStr(d), time = findFreeSlot(tasks, date, hours, ignoreId, now);
        if (time) return { date, time };
    }
    return null;
}

// "today" / "tomorrow" / "Mon, Dec 21"
function dayName(dateStr, now = new Date()) {
    const t = new Date(now); t.setDate(t.getDate() + 1);
    return dateStr === toDateStr(now) ? 'today' : dateStr === toDateStr(t) ? 'tomorrow'
        : new Date(dateStr + 'T00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

// ---------- rot meter ----------
const ROT_AT = 3;
function moveTask(task, date, time) {
    if (task.time && !task.completed && `${date} ${time || '99'}` > `${task.date} ${task.time}`) task.moves = (task.moves || 0) + 1;
    Object.assign(task, { date, time });
}

// ---------- carry over ----------
// Open task whose time block has already ended (an earlier day, or today and over)
const isMissed = (t, now = new Date()) => !t.completed && !!t.time && !t.seriesId // a routine just comes back tomorrow
    && new Date(`${t.date}T${t.time}`).getTime() + (t.duration || 1) * 3600000 <= now.getTime();

// Move tasks to `date`: same time if free and not before `fromMin`, else the first free slot from `from` on.
// Mutates tasks; returns the ones moved.
function rollTo(tasks, list, date, from, fromMin) {
    list.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    return list.filter(t => {
        const s = toMin(t.time), e = s + (t.duration || 1) * 60;
        const sameFree = s >= fromMin && e <= 24 * 60 && busyRanges(tasks, date, t.id).every(([b, x]) => e <= b || s >= x);
        const slot = sameFree ? { date, time: t.time } : findNextFreeSlot(tasks, t.duration || 1, t.id, from);
        if (slot) moveTask(t, slot.date, slot.time);
        return !!slot;
    });
}

// The "Move to tomorrow" button: every missed task
function rollMissedToTomorrow(tasks, now = new Date()) {
    const tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return rollTo(tasks, tasks.filter(t => isMissed(t, now)), toDateStr(tom), tom, 0);
}

// Automatic, from the next day on: unfinished tasks from earlier days come to today.
// Timed ones get a slot (rollTo); unscheduled ones just move to today's all-day row.
function carryOverPastDays(tasks, now = new Date()) {
    const today = toDateStr(now);
    const untimed = tasks.filter(t => !t.completed && !t.time && !t.seriesId && t.date < today);
    untimed.forEach(t => { t.date = today; });
    return [...untimed, ...rollTo(tasks, tasks.filter(t => isMissed(t, now) && t.date < today), today, now, now.getHours() * 60 + now.getMinutes())];
}

// ---------- repeating tasks ----------
// A routine is ordinary tasks sharing a seriesId; `repeat` is 'daily' | 'weekdays' | 'weekly' (old saves: true = daily),
// `repeatUntil` an optional last date. Copies are kept for the next REPEAT_AHEAD days, copied from the series' latest day.
// Turning repeat off clears `repeat`, so nothing new spawns. Returns the new copies.
const REPEAT_AHEAD = 7;
const REPEAT_LABELS = { daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' };
const dow = dateStr => new Date(dateStr + 'T00:00').getDay();
const repeatsOn = (rule, srcDate, date) => rule === 'weekdays' ? dow(date) % 6 !== 0 : rule === 'weekly' ? dow(date) === dow(srcDate) : true;

function spawnRepeats(tasks, now = new Date()) {
    const latest = {};
    for (const t of tasks) if (t.seriesId && (!latest[t.seriesId] || t.date > latest[t.seriesId].date)) latest[t.seriesId] = t;
    const added = [];
    for (const src of Object.values(latest)) {
        const rule = src.repeat === true ? 'daily' : src.repeat;
        if (!REPEAT_LABELS[rule]) continue;
        for (let i = 0; i < REPEAT_AHEAD; i++) {
            const date = toDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
            if (date <= src.date || (src.repeatUntil && date > src.repeatUntil) || !repeatsOn(rule, src.date, date)) continue;
            const copy = { ...structuredClone(src), id: `rp-${src.seriesId}-${date}`, date, completed: false, status: 'To Do', moves: 0 };
            delete copy.actualHours;
            if (src.dueDate) { // keep the same gap between day and due date
                const due = new Date(src.dueDate + 'T00:00');
                due.setDate(due.getDate() + Math.round((new Date(date + 'T00:00') - new Date(src.date + 'T00:00')) / 864e5));
                copy.dueDate = toDateStr(due);
            }
            added.push(copy);
        }
    }
    tasks.push(...added);
    return added;
}

// ---------- honest hours ----------
// Your real pace: actual / estimated hours over the last 20 rated tasks; null until HONEST_MIN ratings
const HONEST_MIN = 3;
function honestFactor(tasks) {
    const rated = tasks.filter(t => t.actualHours > 0).slice(-20);
    if (rated.length < HONEST_MIN) return null;
    return rated.reduce((s, t) => s + t.actualHours, 0) / rated.reduce((s, t) => s + (t.estimate || t.duration || 1), 0);
}
// Pad to your real pace (rounded up to 30 min); only when you run >10% over
const padHours = (h, f) => f && f > 1.1 ? Math.ceil(h * f * 2) / 2 : h;

// Before you add: where it would land and what it eats from today
function costOfYes(tasks, hours, auto, now = new Date()) {
    const f = honestFactor(tasks), real = padHours(hours, f), today = toDateStr(now);
    const free = freeHoursLeft(tasks, today, now);
    const pad = real !== hours ? `Realistically ${fmtH(real)} (you run ${f.toFixed(1)}× your plan). ` : '';
    if (!auto) return `${pad}Goes to your unscheduled list. Today has ${fmtH(free)} free.`;
    const slot = findNextFreeSlot(tasks, real, null, now);
    if (!slot) return `${pad}No free ${fmtH(real)} slot in the next 30 days.`;
    const end = toHHMM(Math.min(toMin(slot.time) + real * 60, 24 * 60));
    return slot.date === today
        ? `${pad}Lands today ${slot.time}–${end}. Leaves ${fmtH(free - real)} free today.`
        : `${pad}No room today (${fmtH(free)} left) → lands ${dayName(slot.date, now)} ${slot.time}.`;
}

// ---------- ordering + focus ----------
const PRIORITY_ORDER = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

// Open first, then soonest due (no due date last), then priority, then scheduled slot
function compareTasks(a, b) {
    return (!!a.completed - !!b.completed)
        || (a.dueDate || '9999').localeCompare(b.dueDate || '9999')
        || (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2)
        || a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99');
}

// What to work on right now: the running block, the next one, and open tasks that fit the gap before it
function focusSnapshot(tasks, now = new Date()) {
    const today = toDateStr(now), nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const dur = t => (t.duration || 1) * 60;
    const timed = tasks.filter(t => t.date === today && t.time && !t.completed).sort((a, b) => a.time.localeCompare(b.time));
    const current = timed.find(t => toMin(t.time) <= nowMin && nowMin < toMin(t.time) + dur(t));
    const next = timed.find(t => toMin(t.time) > nowMin);
    const gap = (next ? toMin(next.time) : 24 * 60) - nowMin;
    // unscheduled, or missed (an earlier day, or today and already over) — and short enough for the gap
    const canDo = current ? [] : tasks.filter(t => !t.completed && dur(t) <= gap && !(t.seriesId && t.date < today)
        && (!t.time || t.date < today || (t.date === today && toMin(t.time) + dur(t) <= nowMin))).sort(compareTasks).slice(0, 3);
    return {
        current, next, canDo, gapMins: Math.floor(gap),
        secsLeft: current ? Math.round((toMin(current.time) + dur(current) - nowMin) * 60) : 0,
        minsToNext: next ? Math.round(toMin(next.time) - nowMin) : null,
    };
}

// ---------- block all ----------
const blockTimes = t => { const start = new Date(`${t.date}T${t.time}`); return { start, end: new Date(start.getTime() + (t.duration || 1) * 3600000) }; };
const utcStamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261221T083000Z

// Open tasks with a time that haven't ended yet, soonest first
const tasksToBlock = (tasks, now = new Date()) => tasks
    .filter(t => !t.completed && t.time && blockTimes(t).end > now)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

// Same task -> same event, so blocking again updates it. Hex, as Google ids only allow a-v and 0-9.
const blockId = t => 'tb' + [...new TextEncoder().encode(String(t.id))].map(b => b.toString(16).padStart(2, '0')).join('');

// One calendar file holding every task
function toIcs(tasks, now = new Date()) {
    const text = s => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');
    // lines are capped at 75 bytes; 18 characters is safe even when each takes 4
    const fold = line => line.length <= 75 && /^[\x20-\x7e]*$/.test(line) ? line : line.match(/.{1,18}/gu).join('\r\n ');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Timebox//EN',
        ...tasks.flatMap(t => {
            const { start, end } = blockTimes(t);
            return ['BEGIN:VEVENT', `UID:${blockId(t)}@timebox`, `DTSTAMP:${utcStamp(now)}`, `DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(end)}`,
                `SUMMARY:${text('Focus: ' + t.title)}`, ...(t.description ? [`DESCRIPTION:${text(t.description)}`] : []),
                'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT'];
        }),
        'END:VCALENDAR', ''].map(l => l && fold(l)).join('\r\n');
}

return {
    blockTimes, tasksToBlock, blockId, toIcs,
    toDateStr, getTodayDateString, getTomorrowDateString, TASK_DEFAULTS, normalizeTask,
    esc, toMin, toHHMM, fmtH, dueStatus, parseTitleDuration, DAY_WINDOW_H, dayMetrics,
    busyRanges, findFreeSlot, isMissed, rollMissedToTomorrow, carryOverPastDays, spawnRepeats, REPEAT_LABELS, freeHoursLeft, findNextFreeSlot, dayName, ROT_AT, moveTask,
    HONEST_MIN, honestFactor, padHours, costOfYes, PRIORITY_ORDER, compareTasks, focusSnapshot,
};
});
