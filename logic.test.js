const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./logic.js');

const NOW = new Date(2026, 11, 21, 10, 10); // Mon 21 Dec 2026, 10:10 local
const task = (o) => L.normalizeTask({ id: 'x' + Math.random(), title: 't', date: '2026-12-21', time: '', completed: false, ...o });

test('parseTitleDuration', () => {
    assert.deepEqual(L.parseTitleDuration('Audit, 1.5h'), { title: 'Audit', hours: 1.5 });
    assert.deepEqual(L.parseTitleDuration('Audit 2h'), { title: 'Audit', hours: 2 });
    assert.deepEqual(L.parseTitleDuration('Just a title'), { title: 'Just a title', hours: 1 });
});

test('esc blocks HTML injection', () => {
    assert.equal(L.esc('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
});

test('dueStatus', () => {
    assert.equal(L.dueStatus({ dueDate: '2026-12-20' }, '2026-12-21'), 'overdue');
    assert.equal(L.dueStatus({ dueDate: '2026-12-21' }, '2026-12-21'), 'today');
    assert.equal(L.dueStatus({ dueDate: '2026-12-22' }, '2026-12-21'), '');
    assert.equal(L.dueStatus({ dueDate: '2026-12-20', completed: true }, '2026-12-21'), '');
});

test('findFreeSlot skips busy ranges and past time today', () => {
    // now 10:10 -> day starts 10:30; 10:30-12:00 busy -> first 1h gap is 12:00
    const tasks = [task({ time: '10:30', duration: 1.5 })];
    assert.equal(L.findFreeSlot(tasks, '2026-12-21', 1, null, NOW), '12:00');
    assert.equal(L.findFreeSlot([], '2026-12-22', 1, null, NOW), '06:00'); // other day starts at 06:00
    assert.equal(L.findFreeSlot(tasks, '2026-12-21', 1, tasks[0].id, NOW), '10:30'); // ignoring itself
});

test('findNextFreeSlot rolls to the next day when today is full', () => {
    const tasks = [task({ time: '10:30', duration: 13.5 })]; // 10:30-24:00
    assert.deepEqual(L.findNextFreeSlot(tasks, 1, null, NOW), { date: '2026-12-22', time: '06:00' });
});

test('honest hours pad only after enough ratings and >10% overrun', () => {
    const rated = n => Array.from({ length: n }, () => task({ duration: 1, actualHours: 2 }));
    assert.equal(L.honestFactor(rated(2)), null);
    assert.equal(L.honestFactor(rated(3)), 2);
    assert.equal(L.padHours(1, 2), 2);
    assert.equal(L.padHours(1, 1.05), 1);
    assert.equal(L.padHours(1, null), 1);
});

test('moveTask counts only pushes later', () => {
    const t = task({ date: '2026-12-21', time: '10:00' });
    L.moveTask(t, '2026-12-22', '10:00'); assert.equal(t.moves, 1);
    L.moveTask(t, '2026-12-21', '09:00'); assert.equal(t.moves, 1); // earlier: no rot
    const u = task({ time: '' });
    L.moveTask(u, '2026-12-25', '09:00'); assert.equal(u.moves, 0); // unscheduled -> scheduled isn't a push
});

test('compareTasks: open first, soonest due, then priority', () => {
    const a = task({ dueDate: '2026-12-22', priority: 'Low' }), b = task({ dueDate: '2026-12-22', priority: 'Urgent' });
    const c = task({ completed: true }), d = task({ dueDate: '2026-12-21' });
    assert.deepEqual([c, a, b, d].sort(L.compareTasks), [d, b, a, c]);
});

test('dayMetrics', () => {
    const tasks = [
        task({ time: '09:00', duration: 1, completed: true }),
        task({ time: '11:00', duration: 2 }),
        task({ time: '', dueDate: '2026-12-20' }),
    ];
    const m = L.dayMetrics(tasks, '2026-12-21', NOW);
    assert.equal(m.total, 3); assert.equal(m.done, 1);
    assert.equal(m.hoursDone, 1); assert.equal(m.hoursPlanned, 2); assert.equal(m.hoursFree, 15);
    assert.equal(m.overdue, 1); assert.equal(m.unscheduled, 1);
    assert.equal(m.next.time, '11:00'); assert.equal(m.nextMinutes, 50);
});

test('focusSnapshot: running block, next block, and what fits the gap', () => {
    const now = new Date(2026, 11, 21, 11, 30);
    const run = task({ time: '11:00', duration: 1 }), next = task({ time: '14:00' }), loose = task({ title: 'loose', duration: 1 });
    const s = L.focusSnapshot([run, next, loose], now);
    assert.equal(s.current, run); assert.equal(s.next, next); assert.deepEqual(s.canDo, []);
    assert.equal(s.secsLeft, 30 * 60);
    const idle = L.focusSnapshot([next, loose], new Date(2026, 11, 21, 12, 0));
    assert.deepEqual(idle.canDo, [loose]); assert.equal(idle.gapMins, 120);
});

test('costOfYes says where a task lands', () => {
    assert.match(L.costOfYes([], 1, true, NOW), /^Lands today 10:30–11:30\. Leaves 12\.5h free today\.$/);
    assert.match(L.costOfYes([], 1, false, NOW), /^Goes to your unscheduled list/);
});

test('normalizeTask fills defaults and maps legacy fields', () => {
    const t = L.normalizeTask({ id: 'a', title: 'Old', date: '2026-12-21', hoursSpent: 2, completed: true });
    assert.equal(t.duration, 2); assert.equal(t.status, 'Completed'); assert.equal(t.priority, 'Medium');
});

test('time formatting survives fractional durations (85 min = 1.4166…h)', () => {
    assert.equal(L.toHHMM(L.toMin('11:50') + (85 / 60) * 60), '13:15');
    assert.equal(L.fmtH(85 / 60), '1.4h');
    assert.equal(L.toHHMM(24 * 60), '00:00');
});

test('rollMissedToTomorrow keeps the time when free, else finds a slot', () => {
    const tasks = [
        task({ date: '2026-12-20', time: '16:00' }),               // missed yesterday
        task({ date: '2026-12-21', time: '08:00' }),               // missed today (ended 09:00)
        task({ date: '2026-12-21', time: '10:00' }),               // running now: not missed
        task({ date: '2026-12-21', time: '06:00', completed: true }),
        task({ date: '2026-12-22', time: '08:00' }),               // already on tomorrow, blocks 08:00
    ];
    const moved = L.rollMissedToTomorrow(tasks, NOW);
    assert.equal(moved.length, 2);
    assert.deepEqual([tasks[0].date, tasks[0].time], ['2026-12-22', '16:00']);
    assert.deepEqual([tasks[1].date, tasks[1].time], ['2026-12-22', '06:00']); // 08:00 taken
    assert.equal(tasks[1].moves, 1);
    assert.equal(tasks[2].date, '2026-12-21');
});

test('spawnRepeats fills today and tomorrow from the latest day, and stops when repeat is off', () => {
    const tasks = [task({ id: 'a', seriesId: 'a', repeat: true, date: '2026-12-19', time: '06:00', completed: true, actualHours: 2 })];
    assert.equal(L.spawnRepeats(tasks, NOW).length, 7); // 21..27 Dec
    assert.deepEqual(tasks.slice(0, 3).map(t => t.date), ['2026-12-19', '2026-12-21', '2026-12-22']);
    assert.equal(tasks[2].completed, false);
    assert.equal(tasks[2].actualHours, undefined);
    assert.equal(tasks[2].time, '06:00');
    assert.equal(L.spawnRepeats(tasks, NOW).length, 0); // idempotent
    assert.equal(L.isMissed({ ...tasks[0], completed: false }, NOW), false); // routines never count as missed
    tasks.forEach(t => { t.repeat = false; });
    assert.equal(L.spawnRepeats(tasks, new Date(2026, 11, 30)).length, 0);
});

test('spawnRepeats: weekdays, weekly, until', () => {
    const mk = o => [task({ id: 's', seriesId: 's', date: '2026-12-18', time: '09:00', ...o })]; // Fri 18 Dec
    const dates = ts => (L.spawnRepeats(ts, NOW), ts.slice(1).map(t => t.date)); // NOW = Mon 21 Dec
    assert.deepEqual(dates(mk({ repeat: 'weekdays' })), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
    assert.deepEqual(dates(mk({ repeat: 'weekly' })), ['2026-12-25']);
    assert.deepEqual(dates(mk({ repeat: 'daily', repeatUntil: '2026-12-22' })), ['2026-12-21', '2026-12-22']);
});

test('carryOverPastDays brings earlier days to today, leaves today alone', () => {
    const tasks = [
        task({ date: '2026-12-20', time: '16:00' }),  // yesterday, 16:00 still ahead today -> same time
        task({ date: '2026-12-20', time: '07:00' }),  // yesterday, 07:00 already past -> next free slot (10:30)
        task({ date: '2026-12-21', time: '08:00' }),  // missed today: not auto-moved
    ];
    assert.equal(L.carryOverPastDays(tasks, NOW).length, 2);
    assert.deepEqual(tasks.map(t => `${t.date} ${t.time}`), ['2026-12-21 16:00', '2026-12-21 10:30', '2026-12-21 08:00']);
});

// ---------- edge cases: carry over ----------
test('no double jump: "Move to tomorrow now" tonight, then midnight carry-over leaves it alone', () => {
    const tasks = [task({ date: '2026-12-21', time: '08:00' })];
    L.rollMissedToTomorrow(tasks, NOW);
    assert.equal(tasks[0].date, '2026-12-22');
    const nextMorning = new Date(2026, 11, 22, 0, 5);
    assert.equal(L.carryOverPastDays(tasks, nextMorning).length, 0);
    assert.equal(tasks[0].date, '2026-12-22');
    assert.equal(tasks[0].moves, 1);
});

test('carry over: several days old lands today, not on a past day', () => {
    const tasks = [task({ date: '2026-12-15', time: '18:00' })];
    L.carryOverPastDays(tasks, NOW);
    assert.deepEqual([tasks[0].date, tasks[0].time], ['2026-12-21', '18:00']);
});

test('carry over: unscheduled tasks from earlier days move to today, still unscheduled', () => {
    const tasks = [task({ date: '2026-12-19', time: '' }), task({ date: '2026-12-21', time: '' })];
    assert.equal(L.carryOverPastDays(tasks, NOW).length, 1);
    assert.deepEqual(tasks.map(t => t.date + '|' + t.time), ['2026-12-21|', '2026-12-21|']);
});

test('carry over: done tasks, routines and still-running tasks never move', () => {
    const tasks = [
        task({ date: '2026-12-20', time: '09:00', completed: true }),
        task({ date: '2026-12-20', time: '09:00', seriesId: 's', repeat: 'daily' }),
        task({ date: '2026-12-21', time: '10:00' }), // running at 10:10
    ];
    assert.equal(L.carryOverPastDays(tasks, NOW).length, 0);
    assert.equal(L.rollMissedToTomorrow(tasks, NOW).length, 0);
});

test('carry over: two missed tasks at the same time do not land on top of each other', () => {
    const tasks = [task({ date: '2026-12-20', time: '16:00' }), task({ date: '2026-12-20', time: '16:00' })];
    L.carryOverPastDays(tasks, NOW);
    assert.deepEqual(tasks.map(t => t.time).sort(), ['10:30', '16:00']);
});

test('carry over: a task crossing midnight gets a slot that fits in the day', () => {
    const tasks = [task({ date: '2026-12-20', time: '23:30', duration: 1 })];
    L.carryOverPastDays(tasks, NOW);
    assert.deepEqual([tasks[0].date, tasks[0].time], ['2026-12-21', '10:30']);
});

test('carry over: no room in 30 days leaves the task where it is', () => {
    const tasks = [task({ date: '2026-12-20', time: '09:00', duration: 20 })];
    assert.equal(L.carryOverPastDays(tasks, NOW).length, 0);
    assert.equal(tasks[0].date, '2026-12-20');
});

// ---------- edge cases: repeating ----------
test('repeat: old saves with repeat:true behave as daily', () => {
    const tasks = [task({ seriesId: 's', repeat: true, date: '2026-12-20', time: '07:00' })];
    assert.equal(L.spawnRepeats(tasks, NOW).length, 7);
});

test('repeat: weekdays started on a Saturday still skips weekends', () => {
    const tasks = [task({ seriesId: 's', repeat: 'weekdays', date: '2026-12-19', time: '07:00' })]; // Sat
    L.spawnRepeats(tasks, NOW);
    assert.ok(tasks.slice(1).every(t => ![0, 6].includes(new Date(t.date + 'T00:00').getDay())));
    assert.equal(tasks.length - 1, 5);
});

test('repeat: until is inclusive, and an until in the past spawns nothing', () => {
    const a = [task({ seriesId: 's', repeat: 'daily', date: '2026-12-20', repeatUntil: '2026-12-21' })];
    assert.deepEqual(L.spawnRepeats(a, NOW).map(t => t.date), ['2026-12-21']);
    const b = [task({ seriesId: 's', repeat: 'daily', date: '2026-12-10', repeatUntil: '2026-12-15' })];
    assert.equal(L.spawnRepeats(b, NOW).length, 0);
});

test('repeat: copies are fresh (not done, no rot, no actual hours) and keep time/length/priority', () => {
    const tasks = [task({ seriesId: 's', repeat: 'daily', date: '2026-12-20', time: '07:30', duration: 1.5, priority: 'High', completed: true, moves: 4, actualHours: 2 })];
    const [c] = L.spawnRepeats(tasks, NOW);
    assert.deepEqual([c.completed, c.moves, c.actualHours, c.status, c.time, c.duration, c.priority], [false, 0, undefined, 'To Do', '07:30', 1.5, 'High']);
    assert.notEqual(c.id, tasks[0].id);
});

test('repeat: the due date moves along with each copy', () => {
    const due = dueDate => L.spawnRepeats([task({ seriesId: 's', repeat: 'daily', date: '2026-12-20', dueDate })], NOW).slice(0, 2).map(t => t.dueDate);
    assert.deepEqual(due('2026-12-20'), ['2026-12-21', '2026-12-22']);
    assert.deepEqual(due('2026-12-22'), ['2026-12-23', '2026-12-24']);
    assert.deepEqual(due(''), ['', '']);
});

test('repeat: a past routine copy is not counted as overdue/unscheduled or offered as "can do now"', () => {
    const tasks = [task({ seriesId: 's', repeat: 'daily', date: '2026-12-20', time: '' })];
    assert.equal(L.dayMetrics(tasks, '2026-12-21', NOW).unscheduled, 0);
    assert.equal(L.focusSnapshot(tasks, NOW).canDo.length, 0);
});

test('block all: open, timed, not yet over, soonest first', () => {
    const tasks = [task({ id: 'later', date: '2026-12-22', time: '09:00' }), task({ id: 'running', time: '10:00' }), task({ id: 'over', time: '08:00' }),
        task({ id: 'done', time: '12:00', completed: true }), task({ id: 'untimed' })];
    assert.deepEqual(L.tasksToBlock(tasks, NOW).map(t => t.id), ['running', 'later']);
});

test('toIcs: one event per task, text escaped, lines within 75 bytes, stable Google-safe id', () => {
    const t = task({ id: 'pt-1', title: 'A, b; c\\d ' + '🥀'.repeat(40), description: 'x\ny', time: '23:30', duration: 1.5 });
    const ics = L.toIcs([t, task({ id: 'pt-2', time: '12:00' })], NOW), flat = ics.replace(/\r\n /g, '');
    assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
    assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
    assert.ok(flat.includes('SUMMARY:Focus: A\\, b\\; c\\\\d 🥀') && flat.includes('DESCRIPTION:x\\ny'));
    assert.equal(L.blockTimes(t).end.getTime(), new Date(2026, 11, 22, 1, 0).getTime());
    assert.match(L.blockId(t), /^[a-v0-9]{5,}$/);
    assert.notEqual(L.blockId(t), L.blockId({ id: 'pt-2' }));
});
