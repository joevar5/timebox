// All UI events are wired through data-* attributes and one dispatcher (see ACTIONS at the bottom),
// so nothing here needs to be global. Pure logic lives in logic.js.
(() => {
const { toDateStr, getTodayDateString, getTomorrowDateString, normalizeTask, TASK_DEFAULTS, esc, toMin, toHHMM, fmtH,
    dueStatus, parseTitleDuration, DAY_WINDOW_H, dayMetrics, busyRanges, findFreeSlot, findNextFreeSlot, isMissed, rollMissedToTomorrow, carryOverPastDays, spawnRepeats, REPEAT_LABELS, dayName,
    ROT_AT, moveTask, HONEST_MIN, honestFactor, padHours, costOfYes, compareTasks, focusSnapshot,
    blockTimes, tasksToBlock, blockId, toIcs } = TimeboxLogic;

// Google Cloud OAuth client ID (public, not a secret). While empty, "Block all" gives Google a calendar file instead.
const GOOGLE_CLIENT_ID = '';

// MOCK INITIAL TASK DATA
const DEFAULT_TASKS = [
    {
        id: "pt-01",
        title: "Sample task: click to edit, tick to complete, or delete me",
        date: getTodayDateString(),
        time: "09:00",
        hoursSpent: 1,
        completed: false
    }
];

// STATE OBJECT
let state = {
    tasks: [],
    currentDate: new Date(), // Selected date used to identify focused day view
};

// HOURLY ROW DEFINITIONS
// Grid runs 06:00-24:00, or from 00:00 when "Early hours" is on or the day has a task before 06:00 (never hide a task)
let earlyHours = false;
try { earlyHours = localStorage.getItem('cf_early') === '1'; } catch (e) {}
const gridStartHour = () => earlyHours || state.tasks.some(t => t.date === toDateStr(state.currentDate) && t.time && t.time < '06:00') ? 0 : 6;
const hourlySlots = () => Array.from({ length: 24 - gridStartHour() }, (_, i) => toHHMM((gridStartHour() + i) * 60));
function toggleEarlyHours() {
    earlyHours = !earlyHours;
    try { localStorage.setItem('cf_early', earlyHours ? '1' : '0'); } catch (e) {}
    renderApp();
}

// APPLICATION INITS
window.addEventListener('DOMContentLoaded', () => {
    loadState();
    initializeTheme();
    renderApp();
    showView(localStorage.getItem('cf_view') || 'timetable');

    // Set dynamic current time indicator running interval
    // live clock-driven parts: time line + "Next up · in N min"/stats; also on returning to the tab (background timers are throttled)
    const liveRedraw = () => { if (autoPlan()) renderApp(); updateTimeIndicator(); renderProductivitySidePanel(); renderMissedBanner(); lucide.createIcons(); };
    (function onMinute() { liveRedraw(); setTimeout(onMinute, 60000 - Date.now() % 60000 + 50); })(); // wake just after each :00
    document.addEventListener('visibilitychange', () => { if (!document.hidden) liveRedraw(); });
    checkDueReminders();
    setInterval(checkDueReminders, 60000); // catches the date rolling over while open
    setInterval(focusTick, 1000); // tab title countdown + floating timer
    if (window.documentPictureInPicture) {
        // opening the window uses up the click's permission, so leave clicks on Install (and its pop-up) to the install dialog
        const auto = ev => { if (ev.target.closest?.('.install-btn, #toast-stack')) return; document.removeEventListener('click', auto, true); document.removeEventListener('keydown', auto, true); openFocusWindow(true); };
        document.addEventListener('click', auto, true); document.addEventListener('keydown', auto, true);
    }
    // close an open "Block" menu when clicking anywhere else, or on Escape
    document.addEventListener('click', e => document.querySelectorAll('details.block-menu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('details.block-menu[open]').forEach(d => d.open = false); });
});

// STORAGE ACTIONS
function loadState() {
    try {
        const storedTasks = localStorage.getItem('cf_plain_tasks');
        state.tasks = (storedTasks ? JSON.parse(storedTasks) : DEFAULT_TASKS).map(normalizeTask);
    } catch (err) {
        console.error("Local storage load fail, using mock entries:", err);
        // keep the unreadable data so the next save doesn't destroy it
        try { localStorage.setItem('cf_plain_tasks_corrupt', localStorage.getItem('cf_plain_tasks')); } catch (e) {}
        state.tasks = DEFAULT_TASKS.map(normalizeTask);
    }
}

function saveState() {
    // `completed` is the source of truth; keep status in sync with it
    state.tasks.forEach(t => {
        if (t.completed) t.status = "Completed";
        else if (t.status === "Completed") t.status = "To Do";
    });
    try {
        localStorage.setItem('cf_plain_tasks', JSON.stringify(state.tasks));
    } catch (err) {
        console.error("Local storage save fail:", err);
        showToast('Could not save: browser storage is full or blocked. Use Export to back up your tasks.');
    }
}

// VIEW SWITCHING
function showView(view) {
    document.getElementById('view-timetable').hidden = view !== 'timetable';
    document.getElementById('view-tasks').hidden = view !== 'tasks';
    document.getElementById('day-nav-wrap').hidden = view !== 'timetable';
    document.getElementById('tab-timetable').classList.toggle('active', view === 'timetable');
    document.getElementById('tab-tasks').classList.toggle('active', view === 'tasks');
    for (const v of ['timetable', 'tasks']) document.getElementById('mtab-' + v).setAttribute('aria-current', view === v ? 'page' : 'false');
    try { localStorage.setItem('cf_view', view); } catch (e) {}
}

// DESIGN SYSTEM THEME IMPLEMENTATION
function initializeTheme() {
    const storedTheme = localStorage.getItem('cf_plain_theme') || 'light';
    applyTheme(storedTheme);

    document.getElementById('theme-toggle').addEventListener('click', (e) => {
        const next = document.body.classList.contains('dark') ? 'light' : 'dark';
        if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return applyTheme(next);
        // Percentages, not px: html has CSS zoom, which would skew pixel radii on the transition layer
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX || r.left + r.width / 2) / innerWidth) * 100;
        const y = ((e.clientY || r.top + r.height / 2) / innerHeight) * 100;
        document.startViewTransition(() => applyTheme(next)).ready.then(() => {
            document.documentElement.animate(
                { clipPath: [`circle(0% at ${x}% ${y}%)`, `circle(150% at ${x}% ${y}%)`] },
                { duration: 650, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' }
            );
        });
    });
}

function applyTheme(theme) {
    const body = document.body;
    const html = document.documentElement;
    const toggle = document.getElementById('theme-toggle');
    const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    toggle.title = label;
    toggle.setAttribute('aria-label', label);

    if (theme === 'dark') {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark', 'dark');
        html.classList.add('dark');
        localStorage.setItem('cf_plain_theme', 'dark');
    } else {
        body.classList.remove('theme-dark', 'dark');
        body.classList.add('theme-light');
        html.classList.remove('dark');
        localStorage.setItem('cf_plain_theme', 'light');
    }
    lucide.createIcons();
}

// DATE NAVIGATION HANDLERS
function navigateDay(direction) {
    const newDate = new Date(state.currentDate);
    newDate.setDate(state.currentDate.getDate() + direction);
    state.currentDate = newDate;
    renderApp();
}

function jumpToToday() {
    state.currentDate = new Date();
    renderApp();
}

// IS TODAY INDICATOR MATH
function isTodayActive(d) {
    const today = new Date();
    return d.getDate() === today.getDate() &&
           d.getMonth() === today.getMonth() &&
           d.getFullYear() === today.getFullYear();
}

// GLOBAL RENDERING COORDINATOR
function renderApp() {
    autoPlan();
    // 1. Update calendar navigation labels
    updateCalendarLabels();

    // 2. Draw schedule table hourly rows
    renderCalendarBodyRows();

    // 3. Inject scheduled items into corresponding cells
    populateTasksIntoCalendarSlots();

    // 4. Update stats and achievements timeline ledger
    renderProductivitySidePanel();

    // 5. Instantly align current time indicators
    updateTimeIndicator();
    document.getElementById('early-toggle').setAttribute('aria-pressed', earlyHours);

    renderTaskBoard();
    renderMissedBanner();
    focusTick();

    // Hydrate Lucide SVG icons
    lucide.createIcons();
}

// UPDATE LABELS FOR ACTIVE DAY
function updateCalendarLabels() {
    const d = state.currentDate;
    
    // Generate formatted strings
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dayText = d.toLocaleDateString('en-US', options);
    
    // Set header label
    document.getElementById('current-day-label').innerText = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    document.getElementById('calendar-day-header').innerText = dayText;
}

// DRAW SLOTS STRUCTURE
function renderCalendarBodyRows() {
    const container = document.getElementById('calendar-body-rows');
    let html = "";

    hourlySlots().forEach(hour => {
        const hourId = hour.replace(':', '');
        html += `
            <div class="grid grid-cols-8 border-b border-plain-border dark:border-plain-dark-border min-h-[58px]">
                <!-- Hour Label Column -->
                <div class="p-2 font-medium text-xs text-plain-text-light dark:text-plain-dark-text-light text-center flex items-start justify-center font-mono border-r border-plain-border dark:border-plain-dark-border bg-gray-50 dark:bg-plain-dark-card select-none col-span-1">
                    ${hour}
                </div>
                
                <!-- Single wide Daily Column cell for this hour -->
                <div id="slot-${hourId}" class="calendar-cell p-1.5 flex flex-row flex-wrap gap-2 items-center col-span-7 relative min-h-[54px]" data-click="cellClick" data-args="${hour}"></div>
            </div>
        `;
    });
    container.innerHTML = html;
}

// POPULATE TASKS INTO SLOT CELLS
function populateTasksIntoCalendarSlots() {
    // Clear cells first
    document.getElementById('slot-allday').innerHTML = "";
    hourlySlots().forEach(hour => {
        const hVal = hour.replace(':', '');
        document.getElementById(`slot-${hVal}`).innerHTML = "";
    });

    const activeDateStr = toDateStr(state.currentDate);

    state.tasks.forEach(task => {
        // If scheduled date matches active focused day view, populate card block
        if (task.date === activeDateStr) {
            let cellId = "";
            if (!task.time) {
                cellId = "slot-allday";
            } else {
                cellId = `slot-${task.time.slice(0, 2)}00`;
            }

            const targetCell = document.getElementById(cellId);
            if (targetCell) {
                const done = task.completed;
                const dur = task.duration || task.hoursSpent || 1;
                const timed = !!task.time;
                const pos = timed
                    ? `position:absolute; top:${2 + task.time.slice(3, 5) / 60 * 58}px; left:6px; right:6px; height:${dur * 58 - 4}px; z-index:10;`
                    : 'min-width:200px;';
                const when = timed ? `${task.time} – ${toHHMM(toMin(task.time) + dur * 60)}` : fmtH(dur);

                // Teams-style event block; 30-min blocks put title and time on one line
                targetCell.innerHTML += `
                    <div data-task-id="${task.id}" class="tt-event ${done ? 'tt-done' : ''} ${!done && task.moves >= ROT_AT ? 'rot' : ''} group flex gap-2 px-2 py-1 overflow-hidden ${dur < 1 ? 'items-center' : 'items-start'}"
                         style="${pos}" draggable="true" data-dragstart="startDragTask" data-args="${task.id}" data-dragend="clearDrag">
                        <input type="checkbox" ${done ? 'checked' : ''} data-change="toggleTaskCompletedStatus" data-args="${task.id}"
                               class="w-3.5 h-3.5 mt-0.5 cursor-pointer flex-shrink-0" aria-label="Complete ${esc(task.title)}">
                        <div class="min-w-0 flex-1 cursor-pointer ${dur < 1 ? 'flex items-baseline gap-2' : ''}" data-click="openModalForEdit" data-args="${task.id}">
                            <div class="text-xs font-semibold truncate ${done ? 'line-through' : ''}">${!done && task.moves >= ROT_AT ? `<span title="Pushed ${task.moves}× — decide on the Tasks board">🥀</span> ` : ''}${esc(task.title)}</div>
                            <div class="text-[10px] opacity-75 whitespace-nowrap flex items-center gap-1">${when} · <span class="inline-block w-2 h-2 rounded-full border border-black/40" style="background:${PRIORITY_COLORS[task.priority]}"></span>${esc(task.priority)}</div>
                            ${dur >= 1.5 && task.notes ? `<p class="text-[10px] opacity-75 mt-1 line-clamp-2">${esc(task.notes)}</p>` : ''}
                        </div>
                        <button data-click="deleteTaskRecord" data-args="${task.id}" class="opacity-0 group-hover:opacity-100 hover:text-red-500 flex-shrink-0" title="Remove" aria-label="Delete ${esc(task.title)}">
                            <i data-lucide="trash" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>`;
            }
        }
    });
}

// ==================== INLINE DIRECT CREATION WORKFLOWS ====================

function activateCellInput(cell, hour) {
    // Check if cell already contains active inline inputs
    if (cell.querySelector('.inline-cell-input')) {
        return;
    }

    const dateStr = toDateStr(state.currentDate);
    
    const inputHTML = `
        <input type="text" class="inline-cell-input bg-transparent text-xs outline-none border-none text-plain-text-main dark:text-plain-dark-text-main font-sans w-full"
               placeholder="Schedule task slot (e.g. Audit, 1.5h)..." 
               data-keydown="cellKey" data-args="${dateStr}|${hour}" data-focusout="cancelInlineInput">
    `;
    cell.innerHTML = inputHTML;
    const input = cell.querySelector('.inline-cell-input');
    input.focus();
}

function handleInlineInputKeydown(e, input, date, time) {
    if (e.key === 'Escape') {
        cancelInlineInput(input);
        return;
    }
    if (e.key === 'Enter') {
        e.preventDefault();
        const rawText = input.value.trim();
        if (!rawText) {
            cancelInlineInput(input);
            return;
        }

        const { title, hours: hoursSpent } = parseTitleDuration(rawText);

        // Insert into state list
        const newTask = {
            id: "pt-" + Date.now(),
            ...structuredClone(TASK_DEFAULTS),
            title: title,
            date: date,
            duration: hoursSpent,
            time: time === 'allday' ? '' : time, 
            hoursSpent: hoursSpent,
            completed: false
        };

        state.tasks.push(newTask);
        saveState();
        renderApp();
    }
}

function cancelInlineInput(input) {
    renderApp();
}

// DYNAMIC CURRENT-TIME RED INDICATOR BAR
function updateTimeIndicator() {
    const indicator = document.getElementById('time-indicator');
    const indText = document.getElementById('time-indicator-text');
    if (!indicator) return;

    const activeDate = state.currentDate;
    
    // Re-align and show only if viewing the actual "Today" calendar
    if (!isTodayActive(activeDate)) {
        indicator.classList.add('hidden');
        return;
    }

    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();

    const startHour = gridStartHour();
    const endHour = 24;

    if (hours < startHour || hours >= endHour) {
        indicator.classList.add('hidden');
        return;
    }

    // Percent, not px: offsetTop is unreliable under the page's CSS zoom
    const percentage = ((hours - startHour) * 60 + minutes) / ((endHour - startHour) * 60) * 100;

    indText.innerText = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    indicator.classList.remove('hidden');
    indicator.style.top = `${percentage}%`;
}

// CHECKBOX COMPLETED HANDLER
function toggleTaskCompletedStatus(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (task) {
        task.completed = !task.completed;
        if (!task.completed) delete task.actualHours;

        saveState();
        renderApp();
        if (task.completed) { playSfx('done'); askActualHours(task); }
    }
}

function deleteTaskRecord(taskId) {
    const t = state.tasks.find(x => x.id === taskId);
    if (t?.seriesId && t.repeat && t.date >= getTodayDateString()) { // a past day's copy is just history: plain delete
        if (!confirm(`"${t.title}" repeats (${REPEAT_LABELS[ruleOf(t)]}). Stop the routine and remove it from ${t.date} on? Past days stay in your history.`)) return;
        state.tasks = state.tasks.filter(x => x.seriesId !== t.seriesId || x.date < t.date);
        state.tasks.forEach(x => { if (x.seriesId === t.seriesId) x.repeat = false; });
        saveState();
        renderApp();
    } else if (confirm("Permanently delete this task record?")) {
        state.tasks = state.tasks.filter(t => t.id !== taskId);
        saveState();
        renderApp();
    }
}

// DAY OVERVIEW PANEL
const fmtIn = m => m <= 0 ? 'Now' : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`;

function renderProductivitySidePanel() {
    const activeDateStr = toDateStr(state.currentDate);
    const m = dayMetrics(state.tasks, activeDateStr);
    const set = (id, text) => document.getElementById(id).textContent = text;
    const isToday = activeDateStr === getTodayDateString();

    set('m-day-label', isToday ? 'Today' : state.currentDate.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
    set('m-done', m.done); set('m-total', m.total);
    const pct = m.total ? Math.round(m.done / m.total * 100) : 0;
    set('m-pct', m.total ? pct + '%' : 'No tasks');
    document.getElementById('m-done-bar').style.width = pct + '%';

    const pctOf = h => Math.min(100, h / DAY_WINDOW_H * 100) + '%';
    document.getElementById('m-bar-done').style.width = pctOf(m.hoursDone);
    document.getElementById('m-bar-plan').style.width = pctOf(m.hoursPlanned);
    set('m-booked-text', `${fmtH(m.hoursDone + m.hoursPlanned)} of ${DAY_WINDOW_H}h`);
    set('m-h-done', fmtH(m.hoursDone)); set('m-h-plan', fmtH(m.hoursPlanned)); set('m-h-free', fmtH(m.hoursFree));
    document.getElementById('m-budget').setAttribute('aria-label', `Done ${fmtH(m.hoursDone)}, planned ${fmtH(m.hoursPlanned)}, free ${fmtH(m.hoursFree)} of ${DAY_WINDOW_H} hours`);

    set('m-overdue', m.overdue); set('m-due-today', m.dueToday); set('m-unscheduled', m.unscheduled);

    if (m.next) {
        const end = toHHMM(Math.min(toMin(m.next.time) + (m.next.duration || 1) * 60, 24 * 60));
        set('m-next', m.next.title);
        set('m-next-when', (m.nextMinutes !== null ? fmtIn(m.nextMinutes) + ' · ' : '') + `${m.next.time}–${end}`);
    } else {
        set('m-next', 'Nothing left on the schedule');
        set('m-next-when', m.total ? 'Nice work.' : 'Add a task to get started.');
    }

    // 7-day bars: one series, so no legend; hover/focus shows the exact value
    const max = Math.max(1, ...m.week.map(d => d.hours));
    const today = getTodayDateString();
    set('m-week-total', fmtH(m.week.reduce((h, d) => h + d.hours, 0)) + ' total');
    document.getElementById('m-week').innerHTML = m.week.map(d => {
        const date = new Date(d.date + 'T00:00');
        const label = `${date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}: ${fmtH(d.hours)} done`;
        const isT = d.date === today;
        return `<div class="flex-1 h-full flex flex-col items-center justify-end gap-1" title="${label}" aria-label="${label}" role="img" tabindex="0">
            <span class="text-[9px] font-mono text-plain-text-muted dark:text-plain-dark-text-muted ${d.hours && isT ? '' : 'invisible'}">${fmtH(d.hours)}</span>
            <div class="w-full max-w-[22px] rounded-t-[4px] ${d.hours ? (isT ? 'bg-plain-accent dark:bg-blue-400' : 'bg-blue-300 dark:bg-blue-800') : 'bg-gray-100 dark:bg-[#2d2d2d]'}" style="height:${d.hours ? Math.max(4, d.hours / max * 64) : 2}px"></div>
            <span class="text-[10px] font-mono ${isT ? 'font-bold text-plain-text-main dark:text-plain-dark-text-main' : 'text-plain-text-light dark:text-plain-dark-text-light'}">${date.toLocaleDateString([], { weekday: 'narrow' })}</span>
        </div>`;
    }).join('');

    const f = honestFactor(state.tasks), rated = state.tasks.filter(t => t.actualHours > 0).length;
    set('m-honest', f === null ? `Rate ${HONEST_MIN - rated} more finished task${HONEST_MIN - rated === 1 ? '' : 's'} to learn your real pace.`
        : f > 1.1 ? `Tasks take you ${f.toFixed(1)}× what you plan (last ${Math.min(rated, 20)}). Auto-schedule pads new tasks to match.`
        : `Your estimates are spot on (${f.toFixed(1)}×). No padding needed.`);

    const completedTasks = state.tasks.filter(t => t.completed);
    const countDone = completedTasks.length;
    document.getElementById('stats-achievements-count').innerText = `${countDone} item` + (countDone === 1 ? "" : "s");

    // Renders logs lists
    const ledgerContainer = document.getElementById('achievements-ledger-container');
    
    if (countDone === 0) {
        ledgerContainer.innerHTML = `
            <div class="text-center py-10 px-4 border border-dashed border-plain-border dark:border-plain-dark-border text-xs text-plain-text-light dark:text-plain-dark-text-light italic bg-gray-50 dark:bg-plain-dark-card rounded-none select-none">
                No completed task records archived. Tick checkboxes on calendar slots to see them here.
            </div>
        `;
        return;
    }

    let html = "";
    completedTasks.forEach(task => {
        html += `
            <div class="p-3 bg-white dark:bg-[#1a1a1a] border border-plain-border dark:border-plain-dark-border shadow-sm flex flex-col justify-between gap-1.5 rounded-none relative">
                <div class="flex items-start justify-between gap-2">
                    <span class="text-xs font-semibold text-plain-text-main dark:text-plain-dark-text-main flex items-center gap-1.5 leading-snug">
                        <i data-lucide="check" class="w-3.5 h-3.5 text-green-500 flex-shrink-0"></i>
                        ${esc(task.title)}
                    </span>
                    <span class="text-[10px] font-mono text-plain-text-muted dark:text-plain-dark-text-muted font-bold select-none whitespace-nowrap bg-gray-100 dark:bg-plain-dark-border px-1">
                        ${fmtH(task.duration || task.hoursSpent)}
                    </span>
                </div>
                
                <!-- Notes display -->
                <div class="text-xs text-plain-text-muted dark:text-plain-dark-text-muted leading-relaxed pl-3 border-l-2 border-green-400">
                    <span class="text-[8px] font-bold uppercase tracking-wider text-green-600 dark:text-green-400 block mb-0.5 select-none">Notes:</span>
                    <span>${task.notes ? esc(task.notes) : '<span class="italic text-plain-text-light select-none">No notes.</span>'}</span>
                </div>

                <!-- Allocation times -->
                <span class="block text-[8px] font-mono text-plain-text-light dark:text-plain-dark-text-light self-end select-none">Allocated: ${task.date} ${task.time ? `@ ${task.time}` : '(All Day)'}</span>
            </div>
        `;
    });
    ledgerContainer.innerHTML = html;
}


// ==================== EDIT DIALOG WORKFLOWS ====================

const FORM_FIELDS = { title: 'form-title', description: 'form-description', priority: 'form-priority', status: 'form-status',
    date: 'form-date', time: 'form-time', dueDate: 'form-due', notes: 'form-notes' };

// "New task": same drawer, empty form, prefilled with the viewed day, its first free slot, and due today
function openModalForNew() {
    const date = toDateStr(state.currentDate);
    openModalForEdit(null, normalizeTask({ id: '', title: '', date, time: findFreeSlot(state.tasks, date, 1) || '', duration: 1, completed: false, dueDate: getTodayDateString() }));
}

function openModalForEdit(taskId, draft) {
    const task = draft || state.tasks.find(t => t.id === taskId);
    if (!task) return;
    document.getElementById('modal-heading').textContent = draft ? 'New task' : 'Edit task';
    document.getElementById('modal-delete-btn').hidden = !!draft;
    document.getElementById('modal-task-id').value = task.id;
    for (const [key, id] of Object.entries(FORM_FIELDS)) document.getElementById(id).value = task[key] ?? '';
    const due = task.dueDate;
    showDue(!due ? '' : due === getTodayDateString() ? 'today' : due === getTomorrowDateString() ? 'tomorrow' : 'custom');
    document.getElementById('form-repeat').value = task.seriesId && ruleOf(task) || '';
    document.getElementById('form-until').value = task.seriesId && task.repeatUntil || '';
    document.getElementById('form-end').value = task.time ? toHHMM(Math.min(toMin(task.time) + (task.duration || 1) * 60, 24 * 60)) : ''; // 24:00 shows as 00:00, which submit reads as midnight
    slotMin = (task.duration || 1) * 60;
    document.getElementById('modal-delete-btn').onclick = () => { deleteTaskRecord(task.id); closeModal(); };

    document.getElementById('edit-modal-backdrop').classList.remove('pointer-events-none', 'opacity-0');
    document.getElementById('edit-modal').classList.remove('translate-x-full');
    setTimeout(() => document.getElementById('form-title').focus(), 100);
    lucide.createIcons();
}

// Due date buttons; the date field itself only shows for a custom date
function showDue(kind) {
    document.querySelectorAll('#due-chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.args === kind));
    document.getElementById('form-due').hidden = kind !== 'custom';
}

function setDue(kind, btn) {
    const input = document.getElementById('form-due');
    if (kind !== 'custom' && btn.getAttribute('aria-pressed') === 'true') kind = ''; // tap again to clear
    if (kind !== 'custom') input.value = kind === 'today' ? getTodayDateString() : kind === 'tomorrow' ? getTomorrowDateString() : '';
    showDue(kind);
    if (kind === 'custom') {
        input.focus();
        try { input.showPicker(); } catch { /* old browser: the field is there to use */ }
    }
}

function closeModal() {
    document.getElementById('edit-modal-backdrop').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('edit-modal').classList.add('translate-x-full');
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
// the end-time error is set on submit; clear it on edit, or the browser blocks every later submit
['form-time', 'form-end'].forEach(id => document.getElementById(id).addEventListener('input', () => document.getElementById('form-end').setCustomValidity('')));
// Setting the start fills in the end: 1h for a new task, else the slot's current length
let slotMin = 60;
document.getElementById('form-time').addEventListener('input', e => {
    if (e.target.value && e.target.validity.valid) document.getElementById('form-end').value = toHHMM(Math.min(toMin(e.target.value) + slotMin, 24 * 60));
});
document.getElementById('form-end').addEventListener('input', e => {
    const start = document.getElementById('form-time');
    if (!start.value || !start.validity.valid || !e.target.value || !e.target.validity.valid) return;
    const len = (toMin(e.target.value) || 24 * 60) - toMin(start.value); // 00:00 = midnight
    if (len > 0) slotMin = len;
});

function handleModalSubmit(e) {
    e.preventDefault();
    const taskId = document.getElementById('modal-task-id').value;
    let task = state.tasks.find(t => t.id === taskId);
    if (!task && taskId) return; // edited task was deleted meanwhile
    const v = id => document.getElementById(id).value.trim();
    if (!v('form-title')) return;
    // Time slot: end must be after start; an end of 00:00 means midnight
    const endInput = document.getElementById('form-end');
    const start = v('form-time'), end = v('form-end');
    const endMin = end === '00:00' ? 24 * 60 : end && toMin(end);
    endInput.setCustomValidity(start && end && endMin <= toMin(start) ? 'End time must be after start time' : '');
    if (!endInput.reportValidity()) return;
    // manual scheduling may overlap; ask first (the auto-scheduler never does)
    if (start) {
        const s0 = toMin(start), s1 = end ? endMin : s0 + (task?.duration || 1) * 60;
        if (busyRanges(state.tasks, v('form-date'), taskId).some(([b0, b1]) => s0 < b1 && b0 < s1) && !confirm('This overlaps another task. Save anyway?')) return;
    }
    if (!task) state.tasks.push(task = normalizeTask({ id: 'pt-' + Date.now(), hoursSpent: 0, completed: false }));
    moveTask(task, v('form-date'), v('form-time'));
    for (const [key, id] of Object.entries(FORM_FIELDS)) task[key] = v(id);
    if (start) task.duration = end ? (endMin - toMin(start)) / 60 : task.duration || 1;
    task.completed = task.status === 'Completed';
    setRepeat(task, v('form-repeat'), v('form-until'));
    saveState();
    closeModal();
    renderApp();
    // ask on a click (browsers block asking otherwise); denied/unsupported falls back to in-page toasts
    if (task.dueDate && window.Notification?.permission === 'default') Notification.requestPermission().then(checkDueReminders);
    else checkDueReminders();
}


// ==================== DUE DATES + REMINDERS ====================
// actions: [{ label, fn }] shown as buttons; clicking one runs it and closes the toast
function showToast(text, actions = []) {
    if ([...document.querySelectorAll('#toast-stack > div')].some(t => t.dataset.text === text)) return; // same message already showing
    const el = document.createElement('div');
    el.dataset.text = text;
    el.className = 'nb-card px-4 py-3 text-sm font-bold flex items-start gap-3';
    el.style.fontFamily = 'Fredoka, system-ui, sans-serif';
    el.innerHTML = `<div class="flex-1"><span>${esc(text)}</span>${actions.length ? '<div class="flex flex-wrap gap-1.5 mt-2"></div>' : ''}</div><button aria-label="Dismiss" class="font-bold">✕</button>`;
    el.querySelector(':scope > button').onclick = () => el.remove();
    actions.forEach(a => {
        const b = document.createElement('button');
        b.className = 'nb-btn text-xs !px-2 !py-0.5';
        b.textContent = a.label;
        b.onclick = () => { el.remove(); a.fn(); };
        el.querySelector('.flex-wrap').append(b);
    });
    document.getElementById('toast-stack').append(el);
    setTimeout(() => el.remove(), 15000);
}

// Sound FX made with Web Audio, no sound files needed. Each note: [startSec, fromHz, toHz, lengthSec].
// Browsers keep audio muted until the first click on the page, so a sound on page load may be silent.
const SFX = {
    funny:  ['triangle', [[0, 180, 720, 0.25], [0.22, 520, 1400, 0.12], [0.36, 900, 1800, 0.12]]],          // cartoon boing-bloop
    start:  ['triangle', [[0, 523, 523, 0.12], [0.12, 659, 659, 0.12], [0.24, 784, 784, 0.12], [0.36, 1047, 1047, 0.3]]], // rising "let's go" arpeggio
    warn:   ['square',   [[0, 880, 880, 0.12], [0.2, 880, 880, 0.12], [0.4, 880, 880, 0.12]]],                // beep-beep-beep: 5 min left
    tick:   ['sine',     [[0, 1200, 1200, 0.05]]],                                                              // last-seconds countdown
    finish: ['sawtooth', [[0, 988, 740, 0.3], [0.35, 988, 740, 0.3], [0.7, 988, 740, 0.3], [1.05, 988, 740, 0.5]]], // alarm: time's up
    done:   ['triangle', [[0, 784, 784, 0.1], [0.1, 1047, 1047, 0.1], [0.2, 1319, 1319, 0.1], [0.3, 1568, 1568, 0.4]]], // victory ding
};
let audioCtx;
function playSfx(name) {
    try {
        const [type, notes] = SFX[name];
        audioCtx ||= new AudioContext();
        audioCtx.resume();
        const now = audioCtx.currentTime;
        notes.forEach(([at, from, to, len]) => {
            const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(from, now + at);
            osc.frequency.exponentialRampToValueAtTime(to, now + at + len);
            gain.gain.setValueAtTime(type === 'triangle' || type === 'sine' ? 0.25 : 0.08, now + at); // square/saw are harsh, keep them quieter
            gain.gain.exponentialRampToValueAtTime(0.001, now + at + len);
            osc.connect(gain).connect(audioCtx.destination);
            osc.start(now + at);
            osc.stop(now + at + len);
        });
    } catch (e) {} // no audio support: everything else still works
}
const playFunnySound = () => playSfx('funny');

// Android Chrome only shows notifications through a service worker (new Notification() throws there)
const swReady = navigator.serviceWorker?.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);

// "Install app": a button whenever installing is possible (top bar on web, bottom tab on phones), plus a one-time pop-up per device.
// Chrome/Edge/Android fire beforeinstallprompt and get the browser's install dialog. Safari has no dialog, so the button explains the steps.
// Firefox can't install sites, so it gets no button.
const UA = navigator.userAgent;
// navigator.standalone exists only in iOS WebKit, so a desktop browser faking an iPhone user agent (phone-frame tools) doesn't count.
// iPads report a Mac user agent, hence the touch check.
const isIOS = typeof navigator.standalone === 'boolean' && (/iPhone|iPad/.test(UA) || navigator.maxTouchPoints > 1);
const isMacSafari = !isIOS && /Macintosh/.test(UA) && /Version\/[\d.]+ Safari/.test(UA) && !/Chrome|Chromium|Edg|Firefox/.test(UA);
const INSTALL_STEPS = isIOS ? 'To install Timebox: tap Share, then "Add to Home Screen". It also turns on reminders.'
    : isMacSafari ? 'To install Timebox: in Safari, choose File → Add to Dock.' : '';
let installEvent = null;
const showInstallButton = on => document.querySelectorAll('.install-btn').forEach(b => b.hidden = !on);
function offerInstallOnce(text, actions) {
    try { if (localStorage.getItem('cf_install_offered')) return; localStorage.setItem('cf_install_offered', '1'); } catch (e) { return; }
    showToast(text, actions);
}
async function installApp() {
    const e = installEvent;
    if (!e) return showToast(INSTALL_STEPS || "Use your browser's menu to install Timebox (look for Install or Add to Home screen).");
    try { await e.prompt(); }
    catch (err) {
        // InvalidStateError: this event already showed its dialog. Otherwise (e.g. no click permission) the same event can try again.
        if (err.name === 'InvalidStateError') { installEvent = null; showInstallButton(false); }
        return showToast("Couldn't open the install window. Click Install app again, or use the install icon in the address bar.");
    }
    installEvent = null; // each event shows its dialog once
    showInstallButton(false); // if they say no, Chrome fires a fresh event (and the button returns) on a later visit
}
window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // show our own offer instead of the browser's mini-bar
    installEvent = e;
    showInstallButton(true);
    offerInstallOnce('Install Timebox as an app: it opens from your home screen like any other app.', [{ label: 'Install', fn: installApp }]);
});
window.addEventListener('appinstalled', () => { installEvent = null; showInstallButton(false); });
window.addEventListener('DOMContentLoaded', () => {
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (installed || !INSTALL_STEPS) return;
    showInstallButton(true);
    offerInstallOnce(INSTALL_STEPS);
});
async function notify(body) {
    const reg = await swReady;
    if (reg) return reg.showNotification('Timebox', { body, icon: 'favicon.svg', tag: body });
    new Notification('Timebox', { body });
}

// Bell button: asks permission, then sends a test so you can see it land in the phone's or Mac's notification center
async function enableNotifications() {
    // iPhone/iPad only expose notifications once the site is added to the Home Screen
    if (!window.Notification) return showToast(/iPhone|iPad/.test(navigator.userAgent) ? 'On iPhone, add Timebox to your Home Screen first (Share → Add to Home Screen), open it from there, then tap the bell.' : "This browser doesn't support notifications.");
    playFunnySound();
    const perm = await Notification.requestPermission();
    if (perm === 'granted') notify("Notifications are on. You'll get due-date reminders here.");
    else showToast('Notifications are blocked. Allow them for this site in your browser settings (on a Mac, also in System Settings → Notifications).');
}

// Reminds once per task per day while the page is open.
// ponytail: no reminders when the tab is closed; that needs a server + service worker push.
function checkDueReminders() {
    const today = getTodayDateString();
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem('cf_due_seen')) || {}; } catch (e) {}
    const before = Object.values(seen).filter(d => d === today).length;
    for (const t of state.tasks) {
        const st = dueStatus(t, today);
        if (!st || seen[t.id] === today || (t.seriesId && t.date < today)) continue; // a past day's routine copy is just skipped
        const text = st === 'overdue' ? `Overdue: "${t.title}" was due ${t.dueDate}` : `Due today: "${t.title}"`;
        if (window.Notification?.permission === 'granted') notify(text);
        else showToast(text);
        seen[t.id] = today;
    }
    if (Object.values(seen).filter(d => d === today).length > before) playFunnySound(); // one sound per batch
    try { localStorage.setItem('cf_due_seen', JSON.stringify(seen)); } catch (e) {}
}


// ==================== TASK BOARD + AUTO-SCHEDULER ====================
function autoSchedule(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return false;
    applyHonestPad(task);
    const slot = findNextFreeSlot(state.tasks, task.duration || 1, task.id);
    if (!slot) { alert(`No free ${fmtH(task.duration)} slot in the next 30 days.`); return false; }
    moveTask(task, slot.date, slot.time);
    saveState();
    renderApp();
    return true;
}

// ==================== REPEATING TASKS ====================
// On: the task (re)starts its series; later not-done copies are dropped and respawned from it, so edits carry forward.
// Off: the series stops, its later copies go, and this one becomes a normal task.
const ruleOf = t => t.repeat === true ? 'daily' : t.repeat; // old saves stored true
function setRepeat(task, rule, until) {
    if (!rule && !task.seriesId) return;
    const later = task.seriesId ? state.tasks.filter(x => x.seriesId === task.seriesId && x.date > task.date && !x.completed) : [];
    state.tasks = state.tasks.filter(x => !later.includes(x));
    if (!task.seriesId) task.seriesId = task.id;
    state.tasks.forEach(x => { if (x.seriesId === task.seriesId) Object.assign(x, { repeat: rule || false, repeatUntil: until || '' }); });
    if (!rule) delete task.seriesId;
}

// ==================== CARRY OVER ====================
// Runs on every render and each minute: fill in routines, carry unfinished work from earlier days to today. True if anything changed.
function autoPlan() {
    const moved = carryOverPastDays(state.tasks);
    const spawned = spawnRepeats(state.tasks);
    if (moved.length) showToast(`Carried over unfinished: ${moved.map(t => `${t.title} → ${dayName(t.date)} ${t.time || '(all day)'}`).join(', ')}`);
    if (moved.length || spawned.length) saveState();
    return moved.length + spawned.length > 0;
}

function moveMissedToTomorrow() {
    const moved = rollMissedToTomorrow(state.tasks);
    saveState();
    renderApp();
    showToast(moved.length ? `Moved ${moved.length} unfinished task${moved.length > 1 ? 's' : ''} to tomorrow.` : 'No free slot found for your missed tasks.');
}

function renderMissedBanner() {
    const missed = state.tasks.filter(t => isMissed(t)), n = missed.length;
    const html = n ? `<div class="nb-card p-3 flex flex-wrap items-center gap-3" style="background:#ffd6a5;color:#111">
        <span class="font-bold flex-1 flex items-center gap-2"><i data-lucide="calendar-clock" class="w-4 h-4 shrink-0"></i><span>${n} unfinished task${n > 1 ? 's' : ''} from earlier <span class="font-normal">· ${missed.map(t => esc(t.title)).join(', ')}</span>
            <span class="block text-xs font-normal opacity-75">Still yours today. Anything you don't finish moves to tomorrow automatically at midnight.</span></span></span>
        <button class="nb-btn text-xs" style="background:#caffbf" data-click="moveMissedToTomorrow"><i data-lucide="arrow-right" class="w-3.5 h-3.5 inline -mt-0.5"></i> Move to tomorrow now</button>
    </div>` : '';
    document.querySelectorAll('.missed-banner').forEach(el => { el.innerHTML = html; el.hidden = !n; });
}

// ==================== ROT METER ====================
// Counts how often an already-scheduled task gets pushed later; at ROT_AT it wilts and asks for a decision
function rotAction(taskId, kind) {
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) return;
    if (kind === 'drop') return deleteTaskRecord(taskId);
    const half = Math.max(0.5, Math.round((t.duration || 1) * 2) / 4); // half, snapped to 15 min
    if (kind === 'split') {
        state.tasks.push(normalizeTask({ ...structuredClone(t), id: 'pt-' + Date.now(), title: t.title + ' (part 2)', time: '', duration: half, moves: 0, estimate: undefined }));
        t.title += ' (part 1)';
    }
    Object.assign(t, { duration: half, moves: 0, estimate: undefined });
    saveState();
    renderApp();
    showToast(kind === 'split' ? `Split into two ${half}h parts. Part 2 is in your unscheduled list.` : `Shrunk to ${half}h. Smaller is easier to start.`);
}

// ==================== HONEST HOURS ====================
// Pads once; the original guess stays in `estimate` so the factor keeps measuring your guesses
function applyHonestPad(task) {
    if (task.estimate) return;
    const h = padHours(task.duration || 1, honestFactor(state.tasks));
    if (h !== task.duration) { task.estimate = task.duration; task.duration = h; }
}

function askActualHours(task) {
    const est = task.estimate || task.duration || 1;
    showToast(`How long did "${task.title}" really take? (planned ${fmtH(est)})`,
        [0.5, 1, 1.5, 2, 3].map(x => ({ label: fmtH(est * x) + (x === 1 ? ' ✓' : ''), fn: () => setActualHours(task.id, est * x) })));
}

function setActualHours(taskId, h) {
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) return;
    t.actualHours = h;
    saveState();
    renderApp();
}

// ==================== COST OF YES ====================
// Before you add: where it would land and what it eats from today
function renderCostOfYes() {
    const el = document.getElementById('qa-cost');
    el.textContent = document.getElementById('qa-title').value.trim()
        ? costOfYes(state.tasks, parseFloat(document.getElementById('qa-duration').value), document.getElementById('qa-auto').checked) : '';
}

function addQuickTask(e) {
    e.preventDefault();
    const title = document.getElementById('qa-title').value.trim();
    if (!title) return;
    const task = normalizeTask({
        id: "pt-" + Date.now(), title,
        date: getTodayDateString(),
        time: "", duration: parseFloat(document.getElementById('qa-duration').value),
        priority: document.getElementById('qa-priority').value,
        hoursSpent: 0, completed: false
    });
    state.tasks.push(task);
    const msg = document.getElementById('qa-msg');
    const auto = document.getElementById('qa-auto').checked;
    if (auto) applyHonestPad(task);
    const slot = auto && findNextFreeSlot(state.tasks, task.duration);
    if (slot) Object.assign(task, slot);
    setRepeat(task, document.getElementById('qa-repeat').value);
    document.getElementById('qa-repeat').value = ''; // one-off by default
    const padded = task.estimate ? ` (padded ${fmtH(task.estimate)} → ${fmtH(task.duration)} to your real pace)` : '';
    msg.textContent = (slot ? `Booked "${title}" ${dayName(task.date)} at ${task.time}${padded}` : `Added "${title}" (unscheduled)`) + (task.repeat ? `, repeating ${REPEAT_LABELS[task.repeat].toLowerCase()}` : '');
    saveState();
    renderApp();
    document.getElementById('qa-title').value = '';
    renderCostOfYes();
    document.getElementById('qa-title').focus();
}

function openInCalendar(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    state.currentDate = new Date(task.date + 'T00:00');
    showView('timetable');
    renderApp();
    // scroll to the task's block and flash it so it's easy to spot
    const el = document.querySelector(`.tt-event[data-task-id="${taskId}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('tt-highlight');
    void el.offsetWidth; // restart the animation if View is clicked again
    el.classList.add('tt-highlight');
    setTimeout(() => el.classList.remove('tt-highlight'), 2600);
}

// Teams deep link: opens a prefilled "New meeting" draft; user just hits Save. No sign-in needed.
function teamsBlockUrl(task) {
    const start = new Date(`${task.date}T${task.time}`);
    const end = new Date(start.getTime() + (task.duration || 1) * 3600000);
    const q = new URLSearchParams({ subject: `Focus: ${task.title}`, startTime: start.toISOString(), endTime: end.toISOString(), content: task.description || '' });
    return `https://teams.microsoft.com/l/meeting/new?${q}`;
}

// Google Calendar "new event" link: prefilled draft, user hits Save; the phone app then reminds before it starts.
function googleBlockUrl(task) {
    const start = new Date(`${task.date}T${task.time}`);
    const end = new Date(start.getTime() + (task.duration || 1) * 3600000);
    const g = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261221T083000Z
    const q = new URLSearchParams({ action: 'TEMPLATE', text: `Focus: ${task.title}`, dates: `${g(start)}/${g(end)}`, details: task.description || '' });
    return `https://calendar.google.com/calendar/render?${q}`;
}
const BLOCK_URLS = { teams: teamsBlockUrl, google: googleBlockUrl };

// Google-Calendar-style tile icon (simple lookalike, not the official logo)
const GCAL_ICON = '<svg viewBox="0 0 24 24" class="w-4 h-4 inline -mt-0.5" aria-hidden="true"><rect x="2.5" y="3.5" width="19" height="18" rx="3" fill="#fff" stroke="#4285f4" stroke-width="1.5"/><path d="M2.5 6.5a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3v2h-19z" fill="#4285f4"/><text x="12" y="18.5" text-anchor="middle" font-size="9" font-weight="700" font-family="Arial, sans-serif" fill="#1a73e8">31</text></svg>';

// Teams-style tile icon (simple lookalike, not the official logo)
const TEAMS_ICON = '<svg viewBox="0 0 24 24" class="w-4 h-4 inline -mt-0.5" aria-hidden="true"><circle cx="18" cy="6.5" r="3" fill="#7b83eb"/><rect x="14" y="10.5" width="8.5" height="8" rx="2.5" fill="#7b83eb"/><rect x="1.5" y="4" width="14" height="15" rx="2.5" fill="#5059c9"/><path d="M5 8h7M8.5 8v8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';

// Edit form: block using what's typed in the form, saved or not
function blockFromForm(kind) {
    const v = id => document.getElementById(id).value.trim();
    if (!v('form-time')) return showToast('Set a start time first, then block it in your calendar.');
    const end = v('form-end'), endMin = end === '00:00' ? 24 * 60 : end && toMin(end);
    const duration = end && endMin > toMin(v('form-time')) ? (endMin - toMin(v('form-time'))) / 60 : 1;
    window.open(BLOCK_URLS[kind]({ title: v('form-title'), date: v('form-date'), time: v('form-time'), duration, description: v('form-description') }), '_blank', 'noopener');
}

function blockTask(taskId, kind) {
    document.querySelectorAll('details.block-menu[open]').forEach(d => d.open = false);
    window.open(BLOCK_URLS[kind](state.tasks.find(t => t.id === taskId)), '_blank', 'noopener');
}

// ---------- block all ----------
function blockAll(kind) {
    document.querySelectorAll('details.block-menu[open]').forEach(d => d.open = false);
    const tasks = tasksToBlock(state.tasks);
    if (!tasks.length) return showToast('Nothing to block: no upcoming tasks with a time.');
    if (kind === 'google' && GOOGLE_CLIENT_ID) return postAllToGoogle(tasks);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toIcs(tasks)], { type: 'text/calendar' }));
    a.download = kind === 'google' ? 'Timebox Google.ics' : 'Timebox Outlook.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    showToast(kind === 'google'
        ? `File with ${tasks.length} block(s) downloaded. In Google Calendar: Settings → Import & export → choose the file.`
        : `File with ${tasks.length} block(s) downloaded. In Outlook's calendar: Add calendar → Upload from file. Teams shows the same calendar.`);
}

// Loaded up front: the sign-in popup must open straight from the click
if (GOOGLE_CLIENT_ID) document.head.append(Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true }));
let googleToken = null; // { value, expires }: memory only, lasts about an hour
let googlePosting = false;

function postAllToGoogle(tasks) {
    if (googleToken?.expires > Date.now()) return sendToGoogle(tasks);
    if (!window.google?.accounts?.oauth2) return showToast('Google sign-in has not loaded. Check your connection and try again.');
    google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/calendar.events',
        callback: r => {
            if (!r.access_token) return showToast('Google sign-in did not finish. Nothing was added.');
            googleToken = { value: r.access_token, expires: Date.now() + (r.expires_in - 60) * 1000 };
            sendToGoogle(tasks);
        },
        error_callback: () => showToast('Google sign-in was closed or blocked. Nothing was added.'),
    }).requestAccessToken();
}

async function sendToGoogle(tasks) {
    if (googlePosting) return;
    googlePosting = true;
    const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const call = (method, path, body) => fetch(url + path, { method, body: JSON.stringify(body),
        headers: { Authorization: `Bearer ${googleToken.value}`, 'Content-Type': 'application/json' } });
    let done = 0, status = 0;
    try {
        for (const t of tasks) {
            const { start, end } = blockTimes(t), id = blockId(t);
            const event = { summary: `Focus: ${t.title}`, description: t.description || '', start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() } };
            let r = await call('POST', '', { id, ...event });
            if (r.status === 409) r = await call('PATCH', `/${id}`, { ...event, status: 'confirmed' }); // already there (or deleted there): update it
            if (!r.ok) { status = r.status; break; }
            done++;
        }
    } catch { status = 'no connection'; }
    googlePosting = false;
    if (status === 401) googleToken = null; // sign in again next time
    showToast(status ? `Google Calendar: ${done} of ${tasks.length} blocked, then it stopped (${status}). Try again; nothing gets added twice.`
        : `${done} block(s) are in your Google Calendar.`);
}

const PRIORITY_COLORS = { Urgent: '#ffadad', High: '#ffd6a5', Medium: '#fdffb6', Low: '#caffbf' };

// Board sections, in display order; compareTasks already sorts tasks into this order
const SECTIONS = [
    { key: 'overdue', label: 'Overdue', color: '#ff8a8a' },
    { key: 'today', label: 'Due today', color: '#ffd6a5' },
    { key: 'upcoming', label: 'Upcoming', color: '#a0c4ff' },
    { key: 'none', label: 'No due date', color: '#fff' },
    { key: 'done', label: 'Done', color: '#caffbf' },
];
const sectionOf = t => t.completed ? 'done' : dueStatus(t) || (t.dueDate ? 'upcoming' : 'none');

function renderTaskBoard() {
    const today = getTodayDateString();
    // a routine shows once: its copy for today, or its next one
    const next = {};
    for (const t of state.tasks) if (t.seriesId && t.date >= today && !(next[t.seriesId]?.date <= t.date)) next[t.seriesId] = t;
    const list = state.tasks.filter(t => !t.seriesId || next[t.seriesId] === t).sort(compareTasks);
    const blockable = tasksToBlock(state.tasks).length;
    document.getElementById('block-all').hidden = !blockable;
    document.getElementById('block-all-count').textContent = blockable;
    const html = SECTIONS.map(sec => {
        const items = list.filter(t => sectionOf(t) === sec.key);
        return items.length ? `
        <section class="space-y-3" aria-label="${sec.label}">
            <h2 class="flex items-center gap-2 text-lg font-bold pt-2">
                <span class="w-3.5 h-3.5 rounded-full border-2 border-[#111]" style="background:${sec.color}"></span>${sec.label}
                <span class="nb-pill" style="background:${sec.color}">${items.length}</span>
            </h2>
            ${items.map(taskCardHtml).join('')}
        </section>` : '';
    }).join('');
    document.getElementById('task-board-list').innerHTML = html || `<div class="nb-card p-6 text-center font-bold">Nothing here yet. Jot down your first task above.</div>`;
}

function taskCardHtml(t) {
    return `
        <div class="nb-card p-3 flex flex-wrap items-center gap-3 ${t.completed ? 'opacity-60' : ''} ${!t.completed && t.moves >= ROT_AT ? 'rot' : ''}">
            <input type="checkbox" class="nb-check" ${t.completed ? 'checked' : ''} data-change="toggleTaskCompletedStatus" data-args="${t.id}" aria-label="Complete ${esc(t.title)}">
            <div class="flex-1 min-w-0">
                <button class="font-bold block max-w-full text-left break-words hover:underline ${t.completed ? 'line-through' : ''}" data-click="openModalForEdit" data-args="${t.id}">${esc(t.title)}</button>
                <div class="text-xs flex flex-wrap gap-2 mt-1">
                    <span class="nb-pill" style="background:${PRIORITY_COLORS[t.priority] || '#fff'}">${esc(t.priority)}</span>
                    <span class="nb-pill" style="background:${t.time ? '#a0c4ff' : '#fff'}">${t.date} · ${t.time || 'unscheduled'}</span>
                    <span class="nb-pill">${fmtH(t.duration)}</span>
                    ${t.seriesId && t.repeat ? `<span class="nb-pill" style="background:#bdb2ff" title="Repeats${t.repeatUntil ? ' until ' + t.repeatUntil : ''}"><i data-lucide="repeat" class="w-3 h-3 inline -mt-0.5"></i> ${REPEAT_LABELS[ruleOf(t)]}${t.repeatUntil ? ' → ' + t.repeatUntil.slice(5) : ''}</span>` : ''}
                    ${t.dueDate ? `<span class="nb-pill" style="background:${({ overdue: '#ff8a8a', today: '#ffd6a5' })[dueStatus(t)] || '#fff'}">${dueStatus(t) === 'overdue' ? 'Overdue' : 'Due'} ${t.dueDate}</span>` : ''}
                    ${t.actualHours ? `<span class="nb-pill" title="Planned ${fmtH(t.estimate || t.duration)}">took ${fmtH(t.actualHours)}</span>` : ''}
                </div>
                ${!t.completed && t.moves >= ROT_AT ? `<div class="rot-ask text-xs mt-2 flex flex-wrap items-center gap-1.5">
                    <span>🥀 Pushed ${t.moves}×. Time to decide:</span>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#caffbf" data-click="rotAction" data-args="${t.id}|split">Split</button>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#fdffb6" data-click="rotAction" data-args="${t.id}|shrink">Shrink</button>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#ffadad" data-click="rotAction" data-args="${t.id}|drop">Drop</button>
                </div>` : ''}
            </div>
            <div class="w-full sm:w-auto ml-auto grid grid-cols-[1fr_1.7fr_1fr_3rem] sm:grid-cols-[5rem_8.5rem_5rem_3rem] gap-2 [&>button]:w-full [&>button]:text-center [&>button]:whitespace-nowrap [&>button]:px-2">
                ${t.time ? `<button class="nb-btn text-xs" style="background:#bdb2ff" data-click="openInCalendar" data-args="${t.id}"><i data-lucide="calendar" class="w-3.5 h-3.5 inline -mt-0.5"></i> View</button>` : '<span></span>'}
                ${t.completed ? '<span></span>'
                    : t.time ? `<details class="block-menu relative">
                    <summary class="nb-btn text-xs block w-full text-center whitespace-nowrap px-2 cursor-pointer" style="background:#9bf6ff"><i data-lucide="calendar-plus" class="w-3.5 h-3.5 inline -mt-0.5"></i> Block <i data-lucide="chevron-down" class="w-3 h-3 inline -mt-0.5"></i></summary>
                    <div class="nb-card absolute right-0 mt-2 z-30 w-56 p-1.5 flex flex-col gap-0.5">
                        <button class="nb-menu-item" data-click="blockTask" data-args="${t.id}|teams">${TEAMS_ICON} In Teams</button>
                        <button class="nb-menu-item" data-click="blockTask" data-args="${t.id}|google">${GCAL_ICON} In Google Calendar</button>
                        <p class="text-[11px] leading-snug px-2 pt-1 pb-0.5 opacity-70">Your phone reminds you before it starts.</p>
                    </div>
                </details>`
                    : `<button class="nb-btn text-xs" data-click="autoSchedule" data-args="${t.id}"><i data-lucide="zap" class="w-3.5 h-3.5 inline -mt-0.5"></i> Auto-Schedule</button>`}
                <button class="nb-btn text-xs" style="background:#fdffb6" data-click="openModalForEdit" data-args="${t.id}"><i data-lucide="pencil" class="w-3.5 h-3.5 inline -mt-0.5"></i> Edit</button>
                <button class="nb-btn text-xs" style="background:#ffadad" data-click="deleteTaskRecord" data-args="${t.id}" aria-label="Delete ${esc(t.title)}"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </div>
        </div>`;
}


// ==================== DRAG TO MOVE (Timetable) ====================
let drag = null; // { id, offset } offset = where inside the card it was grabbed

function startDragTask(id, el, e) {
    drag = { id, offset: e.clientY - el.getBoundingClientRect().top };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id); // Firefox won't start a drag without data
}

function dropOnGrid(e) {
    e.preventDefault();
    const task = drag && state.tasks.find(t => t.id === drag.id);
    if (!task) return;
    const rows = document.getElementById('calendar-body-rows');
    const box = rows.getBoundingClientRect(); // on-screen size, so it stays right when the page is zoomed
    const rowH = box.height / hourlySlots().length;
    const y = e.clientY - drag.offset - box.top;
    const maxSlot = Math.max(0, Math.floor((hourlySlots().length - (task.duration || 1)) * 2));
    const slot = Math.min(Math.max(Math.round(y / rowH * 2), 0), maxSlot); // snap to 30 min
    moveTask(task, toDateStr(state.currentDate), toHHMM(gridStartHour() * 60 + slot * 30));
    drag = null;
    saveState();
    renderApp();
}

function dropOnAllDay(e) {
    e.preventDefault();
    const task = drag && state.tasks.find(t => t.id === drag.id);
    if (!task) return;
    moveTask(task, toDateStr(state.currentDate), '');
    drag = null;
    saveState();
    renderApp();
}


// ==================== FLOATING FOCUS TIMER ====================
let pip = null, pipKey = '';
let pipMini = false;
try { pipMini = localStorage.getItem('cf_pip_mini') === '1'; } catch (e) {}
const focusStart = {}; // taskId -> ms when started from the timer; otherwise the block's start time counts
const BASE_TITLE = 'Timebox by joevar';
const fmtClock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const fmtMins = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`;

// Timer sound cues: start chime, 5-min warning, last-5-second ticks, alarm when a block runs out.
let sfxPrevId, sfxWarned = {};
function focusSfx(s) {
    const c = s.current, id = c?.id ?? null;
    if (sfxPrevId !== undefined && id !== sfxPrevId) { // skip the first tick so a page load is silent
        const prev = state.tasks.find(t => t.id === sfxPrevId);
        if (prev && !prev.completed) playSfx('finish');
        else if (c) playSfx('start');
    }
    sfxPrevId = id;
    if (!c) return;
    if (s.secsLeft <= 300 && s.secsLeft > 5 && !sfxWarned[id]) { sfxWarned[id] = 1; playSfx('warn'); }
    else if (s.secsLeft <= 5 && s.secsLeft > 0) playSfx('tick');
}

function focusTick() {
    const s = focusSnapshot(state.tasks), c = s.current;
    focusSfx(s);
    const pct = c ? s.secsLeft / ((c.duration || 1) * 3600) : 0;
    const title = c ? `⏱ ${Math.ceil(s.secsLeft / 60)}m · ${c.title}` : BASE_TITLE;
    if (document.title !== title) { document.title = title; setPieFavicon(c ? pct : null); }
    if (!pip) return;
    const key = JSON.stringify([c?.id, c?.title, s.next?.id, s.next?.time, s.minsToNext, s.gapMins, s.canDo.map(t => t.id), document.body.classList.contains('dark'), pipMini]);
    if (key !== pipKey) { pipKey = key; renderPip(s); } // full redraw only on change, so clicks aren't lost mid-press
    // ring + clock tick every second: time left in the block, or time until the next one
    const n = new Date(), secs = c ? s.secsLeft : s.next ? toMin(s.next.time) * 60 - (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) : null;
    const clock = pip.document.getElementById('f-clock');
    if (clock) clock.textContent = secs === null ? '∞' : secs >= 3600 ? fmtMins(Math.ceil(secs / 60)).replace(' ', '\n') : fmtClock(Math.max(0, secs)); // hours stack on two lines to fit the ring
    const ring = pip.document.getElementById('f-ring');
    if (ring) ring.style.strokeDashoffset = RING_C * (1 - (c ? pct : 1));
}
const RING_C = 2 * Math.PI * 30;

function renderPip(s) {
    const d = pip.document, c = s.current;
    d.body.className = (document.body.classList.contains('dark') ? 'dark ' : '') + (c ? 'busy' : 'free') + (pipMini ? ' mini' : '');
    const ring = `<div class="ring"><svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30" class="bg"/><circle id="f-ring" cx="36" cy="36" r="30" class="fg" stroke-dasharray="${RING_C}"/></svg><span id="f-clock"></span></div>`;
    const next = s.next ? `<div class="next">Next · <b>${esc(s.next.title)}</b> at ${s.next.time}</div>` : '<div class="next">Nothing else scheduled today 🎉</div>';
    const toggle = `<button class="tog" data-act="mini" title="${pipMini ? 'Full view' : 'Mini view'}" aria-label="${pipMini ? 'Switch to full view' : 'Switch to mini view'}">${pipMini ? '⤢' : '⤡'}</button>`;
    if (pipMini) { // one line: ring, title, the one button that matters now
        const btn = c ? `<button data-act="done" data-id="${c.id}" class="go">✓ Done</button>`
            : s.canDo[0] ? `<button data-act="start" data-id="${s.canDo[0].id}" class="go" title="Start ${esc(s.canDo[0].title)}">▶ Start</button>`
            : s.next ? `<button data-act="start" data-id="${s.next.id}" class="go" title="Start ${esc(s.next.title)} early">▶ Early</button>` : '';
        const title = c ? c.title : s.canDo[0] ? s.canDo[0].title : 'Take a break ☕';
        const sub = c ? 'Focusing' : s.canDo[0] ? `Can do now · ${fmtH(s.canDo[0].duration || 1)}` : s.next ? `Next: ${s.next.title} ${s.next.time}` : 'Day is open';
        d.getElementById('f').innerHTML = `<div class="top">${ring}<div class="head"><div class="title" title="${esc(title)}">${esc(title)}</div><div class="sub">${esc(sub)}</div></div>${btn}${toggle}</div>`;
        return fitPip();
    }
    let head, body;
    if (c) {
        head = `<div class="lbl">Focusing on</div><div class="title" title="${esc(c.title)}">${esc(c.title)}</div><div class="sub">${c.time}–${toHHMM(Math.min(toMin(c.time) + (c.duration || 1) * 60, 24 * 60))}</div>`;
        body = `<div class="row"><button data-act="done" data-id="${c.id}" class="go">✓ Done</button><button data-act="more" data-id="${c.id}" class="y">+15 min</button></div>`;
    } else {
        head = `<div class="lbl">Free time</div><div class="title">${s.canDo.length ? 'Pick one to do now' : 'Take a break ☕'}</div><div class="sub">${s.next ? `${fmtMins(s.gapMins)} until ${s.next.time}` : 'Rest of the day is open'}</div>`;
        body = s.canDo.length
            ? s.canDo.map(t => `<button class="pick" data-act="start" data-id="${t.id}"><span class="dot" style="background:${PRIORITY_COLORS[t.priority] || '#fff'}"></span><span class="t">${esc(t.title)}</span><span class="h">${fmtH(t.duration || 1)} ▶</span></button>`).join('')
            : s.next ? `<div class="row"><button data-act="start" data-id="${s.next.id}" class="go">▶ Start next early</button></div>` : '';
    }
    d.getElementById('f').innerHTML = `<div class="top">${ring}<div class="head">${head}</div></div>${body}${next}${toggle}`;
    fitPip();
}

// Shrink/grow the window to its content. Chrome only allows this right after a click, so other calls are ignored.
function fitPip() {
    try { pip.resizeTo(pip.outerWidth, pip.document.getElementById('f').offsetHeight + 24 + (pip.outerHeight - pip.innerHeight)); } catch (e) {}
}

const PIP_CSS = `
* { box-sizing: border-box; }
body { margin: 0; padding: 12px; font: 500 13px/1.3 'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif; color: #111;
  background: #fffbea radial-gradient(#e8dfc0 1px, transparent 1px) 0 0 / 16px 16px; }
body.dark { color: #ececf1; background: #0f0f11 radial-gradient(#25252b 1px, transparent 1px) 0 0 / 16px 16px; }
.top { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; }
.ring { position: relative; width: 72px; height: 72px; flex-shrink: 0; }
.ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 7; }
.ring .bg { stroke: #e8dfc0; } .dark .ring .bg { stroke: #2a2a31; }
.ring .fg { stroke: #5b5fc7; stroke-linecap: round; transition: stroke-dashoffset 1s linear; }
.free .ring .fg { stroke: #43d692; }
.ring span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; white-space: pre-line; line-height: 1.05; font: 700 15px/1.05 ui-monospace, monospace; letter-spacing: -.02em; }
.head { min-width: 0; }
.lbl { font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; opacity: .6; }
.title { font-weight: 700; font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { font-size: 12px; opacity: .7; }
.row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
button { font: inherit; font-weight: 700; color: #111; background: #fff; border: 2px solid #111; border-radius: 10px; box-shadow: 2px 2px 0 #111;
  padding: 4px 10px; cursor: pointer; transition: transform .08s, box-shadow .08s; }
button:active { transform: translate(2px,2px); box-shadow: none; }
button:focus-visible { outline: 3px solid #a0c4ff; outline-offset: 2px; }
.dark button { border-color: #000; box-shadow: 2px 2px 0 #000; }
button.go { background: #caffbf; } button.y { background: #fdffb6; } button.p { background: #bdb2ff; }
.pick { display: flex; align-items: center; gap: 8px; width: 100%; margin-bottom: 6px; text-align: left; }
.dark .pick { background: #1a1a1f; color: #ececf1; }
.pick .dot { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid #111; flex-shrink: 0; }
.pick .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pick .h { font-size: 11px; opacity: .7; }
.tog { position: absolute; top: 6px; right: 6px; padding: 0 6px; font-size: 14px; line-height: 20px; box-shadow: none; border-width: 1.5px; background: transparent; color: inherit; opacity: .6; }
.tog:hover { opacity: 1; }
#f { position: relative; }
.head { padding-right: 22px; flex: 1; }
.row { flex-wrap: nowrap; }
.mini .top { margin: 0; gap: 10px; }
.mini .ring { width: 54px; height: 54px; }
.mini .ring circle { stroke-width: 8; }
.mini .ring span { font-size: 11px; }
.mini .title { font-size: 15px; }
.mini .head { padding-right: 0; }
.mini .top > button { flex-shrink: 0; }
.mini .tog { position: static; }
.next { font-size: 12px; opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`;

const FOCUS_ACTS = {
    done(id) {
        const t = state.tasks.find(x => x.id === id);
        if (!t) return;
        const start = focusStart[id] || new Date(`${t.date}T${t.time}`).getTime();
        t.completed = true;
        t.actualHours = Math.max(0.25, Math.round((Date.now() - start) / 900000) / 4); // feeds Honest Hours, no tap needed
        saveState(); renderApp(); playSfx('done');
        showToast(`Done: "${t.title}" in ${fmtH(t.actualHours)}.`);
    },
    more(id) {
        const t = state.tasks.find(x => x.id === id);
        if (t) { t.duration = (t.duration || 1) + 0.25; saveState(); renderApp(); }
    },
    start(id) {
        const t = state.tasks.find(x => x.id === id), now = new Date();
        if (!t) return;
        Object.assign(t, { date: toDateStr(now), time: toHHMM(now.getHours() * 60 + now.getMinutes()) }); // doing it, not pushing it: no rot
        focusStart[id] = now.getTime();
        saveState(); renderApp();
    },
    mini() {
        pipMini = !pipMini;
        try { localStorage.setItem('cf_pip_mini', pipMini ? '1' : '0'); } catch (e) {}
        focusTick();
    },
    open: () => window.focus(),
};

// auto === true: opened by the first click on the page, so stay quiet when it isn't possible
let pipOpening = false;
async function openFocusWindow(auto) {
    if (pip) return pip.focus();
    if (pipOpening) return;
    if (!window.documentPictureInPicture) return auto === true ? undefined : showToast('The floating timer needs Chrome or Edge. In this browser, the tab title still shows your countdown.');
    pipOpening = true;
    try {
        pip = await documentPictureInPicture.requestWindow({ width: 320, height: pipMini ? 110 : 210 });
    } catch (e) { return auto === true ? undefined : showToast("Couldn't open the floating timer: " + e.message); }
    finally { pipOpening = false; }
    pip.document.title = 'Sticky reminder · Timebox';
    pip.document.head.innerHTML = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;700&display=swap"><style>${PIP_CSS}</style>`;
    pip.document.body.innerHTML = '<div id="f" aria-live="polite"></div>';
    pip.document.body.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) FOCUS_ACTS[b.dataset.act](b.dataset.id); });
    pip.addEventListener('pagehide', () => { pip = null; });
    pipKey = '';
    focusTick();
}

// Tab icon becomes a pie of time left in the current block; null restores the default
function setPieFavicon(frac) {
    let link = document.querySelector('link[rel="icon"]');
    if (frac === null) { link?.remove(); return; }
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = '#e0e0e0'; g.beginPath(); g.arc(16, 16, 15, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#0f62fe'; g.beginPath(); g.moveTo(16, 16); g.arc(16, 16, 15, -Math.PI / 2, -Math.PI / 2 + frac * 2 * Math.PI); g.fill();
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.append(link); }
    link.href = c.toDataURL();
}

// ==================== EVENT DISPATCH ====================
// Markup says what to run: data-click="name" data-args="a|b". Also change, submit, input, keydown, focusout, dragstart, dragend, drop.
// Handlers get (...args, element, event).
const ACTIONS = {
    showView, navigateDay, jumpToToday, openFocusWindow, enableNotifications, installApp, openModalForNew,
    toggleTaskCompletedStatus, deleteTaskRecord, rotAction, moveMissedToTomorrow, openInCalendar, blockTask, autoSchedule, closeModal,
    blockFromForm, blockAll, setDue, renderCostOfYes, toggleEarlyHours, cancelInlineInput, startDragTask,
    openModalForEdit: id => openModalForEdit(id), // 2nd param is a draft, not an element
    backdropClose: (el, e) => { if (e.target === el) closeModal(); },
    cellClick: (hour, el, e) => { if (!e.target.closest('.tt-event')) activateCellInput(el, hour); },
    cellKey: (date, time, el, e) => handleInlineInputKeydown(e, el, date, time),
    clearDrag: () => { drag = null; },
    dropOnGrid: (el, e) => dropOnGrid(e),
    dropOnAllDay: (el, e) => dropOnAllDay(e),
    addQuickTask: (el, e) => addQuickTask(e),
    handleModalSubmit: (el, e) => handleModalSubmit(e),
};

['click', 'change', 'submit', 'input', 'keydown', 'focusout', 'dragstart', 'dragend', 'drop'].forEach(type =>
    document.addEventListener(type, e => {
        const el = e.target.closest?.(`[data-${type}]`);
        if (!el) return;
        const args = el.dataset.args ? el.dataset.args.split('|').map(x => x !== '' && !isNaN(x) ? +x : x) : [];
        ACTIONS[el.getAttribute(`data-${type}`)](...args, el, e);
    }));
document.addEventListener('dragover', e => { if (e.target.closest?.('[data-drop]')) e.preventDefault(); });
})();
