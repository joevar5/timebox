// Timezone-safe Date String Generators
const getTodayDateString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const getTomorrowDateString = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const toDateStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// MOCK INITIAL TASK DATA
const DEFAULT_TASKS = [
    {
        id: "pt-01",
        title: "Incorporate minimalist design principles",
        date: getTodayDateString(),
        time: "09:00",
        hoursSpent: 1.5,
        completed: true,
        notes: "Learned that removing unnecessary boxes, cards, and metadata drastically improves layout clarity and loading speeds."
    },
    {
        id: "pt-02",
        title: "Build inline fast-adding for calendar cells",
        date: getTodayDateString(),
        time: "11:00",
        hoursSpent: 2,
        completed: true,
        notes: "Wired direct input rendering. Pressing enter parses durations like 'Audit, 1.5h' directly into scheduler states."
    },
    {
        id: "pt-03",
        title: "Integrate achievements ledger logging",
        date: getTodayDateString(),
        time: "14:00",
        hoursSpent: 3.5,
        completed: false
    },
    {
        id: "pt-04",
        title: "Verify monochrome styling constraints",
        date: getTomorrowDateString(),
        time: "10:00",
        hoursSpent: 1,
        completed: false
    }
];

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

// STATE OBJECT
let state = {
    tasks: [],
    currentDate: new Date(), // Selected date used to identify focused day view
};

// HOURLY ROW DEFINITIONS
const HOURLY_SLOTS = [
    "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00",
    "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00",
    "20:00", "21:00", "22:00", "23:00"
];

// APPLICATION INITS
window.addEventListener('DOMContentLoaded', () => {
    loadState();
    initializeTheme();
    renderApp();
    showView(localStorage.getItem('cf_view') || 'timetable');

    // Set dynamic current time indicator running interval
    updateTimeIndicator();
    setInterval(updateTimeIndicator, 30000); // Trigger check every 30 seconds
    checkDueReminders();
    setInterval(checkDueReminders, 60000); // catches the date rolling over while open
    setInterval(focusTick, 1000); // tab title countdown + floating timer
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

// BACKUP: tasks <-> JSON file
function exportTasks() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state.tasks, null, 2)], { type: 'application/json' }));
    a.download = `timebox-${getTodayDateString()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
}

async function importTasks(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
        const data = JSON.parse(await file.text());
        const ok = Array.isArray(data) && data.every(t => t && typeof t.id === 'string' && typeof t.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date));
        if (!ok) throw new Error('not a Timebox export');
        if (!confirm(`Replace your ${state.tasks.length} tasks with ${data.length} from this file?`)) return;
        state.tasks = data.map(normalizeTask);
        saveState();
        renderApp();
    } catch (e) { showToast("Couldn't import: " + e.message); }
}

// VIEW SWITCHING
function showView(view) {
    document.getElementById('view-timetable').hidden = view !== 'timetable';
    document.getElementById('view-tasks').hidden = view !== 'tasks';
    document.getElementById('day-nav-wrap').hidden = view !== 'timetable';
    document.getElementById('tab-timetable').classList.toggle('active', view === 'timetable');
    document.getElementById('tab-tasks').classList.toggle('active', view === 'tasks');
    try { localStorage.setItem('cf_view', view); } catch (e) {}
}

// DESIGN SYSTEM THEME IMPLEMENTATION
function initializeTheme() {
    const storedTheme = localStorage.getItem('cf_plain_theme') || 'light';
    applyTheme(storedTheme);

    document.getElementById('theme-toggle').addEventListener('click', () => {
        const isDark = document.body.classList.contains('dark');
        applyTheme(isDark ? 'light' : 'dark');
    });
}

function applyTheme(theme) {
    const body = document.body;
    const html = document.documentElement;
    const icon = document.getElementById('theme-toggle-icon');
    
    if (theme === 'dark') {
        body.classList.remove('theme-light');
        body.classList.add('theme-dark', 'dark');
        html.classList.add('dark');
        icon.setAttribute('data-lucide', 'sun');
        localStorage.setItem('cf_plain_theme', 'dark');
    } else {
        body.classList.remove('theme-dark', 'dark');
        body.classList.add('theme-light');
        html.classList.remove('dark');
        icon.setAttribute('data-lucide', 'moon');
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

    renderTaskBoard();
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

    HOURLY_SLOTS.forEach(hour => {
        const hourId = hour.replace(':', '');
        html += `
            <div class="grid grid-cols-8 border-b border-plain-border dark:border-plain-dark-border min-h-[58px]">
                <!-- Hour Label Column -->
                <div class="p-2 font-medium text-xs text-plain-text-light dark:text-plain-dark-text-light text-center flex items-center justify-center font-mono border-r border-plain-border dark:border-plain-dark-border bg-gray-50 dark:bg-plain-dark-card select-none col-span-1">
                    ${hour}
                </div>
                
                <!-- Single wide Daily Column cell for this hour -->
                <div id="slot-${hourId}" class="calendar-cell p-1.5 flex flex-row flex-wrap gap-2 items-center col-span-7 relative min-h-[54px]" onclick="activateCellInput(this, '${hour}')"></div>
            </div>
        `;
    });
    container.innerHTML = html;
}

// POPULATE TASKS INTO SLOT CELLS
function populateTasksIntoCalendarSlots() {
    // Clear cells first
    document.getElementById('slot-allday').innerHTML = "";
    HOURLY_SLOTS.forEach(hour => {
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
                const when = timed ? `${task.time} – ${toHHMM(toMin(task.time) + dur * 60)}` : `${dur}h`;

                // Teams-style event block; 30-min blocks put title and time on one line
                targetCell.innerHTML += `
                    <div data-task-id="${task.id}" class="tt-event ${done ? 'tt-done' : ''} ${!done && task.moves >= ROT_AT ? 'rot' : ''} group flex gap-2 px-2 py-1 overflow-hidden ${dur < 1 ? 'items-center' : 'items-start'}"
                         style="${pos}" draggable="true" ondragstart="startDragTask(event, '${task.id}')" ondragend="drag = null"
                         onclick="event.stopPropagation()">
                        <input type="checkbox" ${done ? 'checked' : ''} onchange="toggleTaskCompletedStatus('${task.id}')"
                               class="w-3.5 h-3.5 mt-0.5 cursor-pointer flex-shrink-0" aria-label="Complete ${esc(task.title)}">
                        <div class="min-w-0 flex-1 cursor-pointer ${dur < 1 ? 'flex items-baseline gap-2' : ''}" onclick="openModalForEdit('${task.id}')">
                            <div class="text-xs font-semibold truncate ${done ? 'line-through' : ''}">${!done && task.moves >= ROT_AT ? `<span title="Pushed ${task.moves}× — decide on the Tasks board">🥀</span> ` : ''}${esc(task.title)}</div>
                            <div class="text-[10px] opacity-75 whitespace-nowrap flex items-center gap-1">${when} · <span class="inline-block w-2 h-2 rounded-full border border-black/40" style="background:${PRIORITY_COLORS[task.priority]}"></span>${esc(task.priority)}</div>
                            ${dur >= 1.5 && task.notes ? `<p class="text-[10px] opacity-75 mt-1 line-clamp-2">${esc(task.notes)}</p>` : ''}
                        </div>
                        <button onclick="deleteTaskRecord('${task.id}')" class="opacity-0 group-hover:opacity-100 hover:text-red-500 flex-shrink-0" title="Remove" aria-label="Delete ${esc(task.title)}">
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
               onkeydown="handleInlineInputKeydown(event, this, '${dateStr}', '${hour}')"
               onblur="cancelInlineInput(this)">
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

// "Audit, 1.5h" / "Audit 2h" -> { title: "Audit", hours: 1.5 }; default 1h
function parseTitleDuration(raw) {
    const hourRegex = /(?:,\s*([\d.]+)(?:h|hrs)?$)|(?:\s+([\d.]+)(?:h|hrs)$)/i;
    const m = raw.match(hourRegex);
    return m ? { title: raw.replace(hourRegex, '').trim(), hours: parseFloat(m[1] || m[2]) } : { title: raw, hours: 1 };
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

    // Teams hourly grid boundary (06:00 AM to 11:00 PM slot -> spans to 12:00 AM) -> 18 hours total
    const startHour = 6;
    const endHour = 24;

    if (hours < startHour || hours >= endHour) {
        indicator.classList.add('hidden');
        return;
    }

    // Calculate percentage vertical offsets
    const totalMinutes = (endHour - startHour) * 60; // 720 mins
    const elapsedMinutes = (hours - startHour) * 60 + minutes;
    const percentage = (elapsedMinutes / totalMinutes) * 100;

    // Formats indicator text display marker
    const timeStr = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    indText.innerText = timeStr;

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
        if (task.completed) askActualHours(task);
    }
}

function deleteTaskRecord(taskId) {
    if (confirm("Permanently delete this task record?")) {
        state.tasks = state.tasks.filter(t => t.id !== taskId);
        saveState();
        renderApp();
    }
}

// DAY OVERVIEW PANEL
const DAY_WINDOW_H = 18; // 06:00-24:00, the window the auto-scheduler fills

// Pure numbers for the panel, so they can be tested
function dayMetrics(tasks, dateStr, now = new Date()) {
    const day = tasks.filter(t => t.date === dateStr);
    const dur = t => +(t.duration || t.hoursSpent || 1);
    const done = day.filter(t => t.completed);
    const hoursDone = done.reduce((h, t) => h + dur(t), 0);
    const hoursPlanned = day.filter(t => !t.completed && t.time).reduce((h, t) => h + dur(t), 0);
    const today = toDateStr(now);
    const open = tasks.filter(t => !t.completed);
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

const fmtH = h => (Math.round(h * 10) / 10) + 'h';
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
        const end = toHHMM(Math.min(toMin(m.next.time) + (m.next.duration || 1) * 60, 23 * 60 + 59));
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
                        ${task.duration || task.hoursSpent}h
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

// "New task": same drawer, empty form, prefilled with the viewed day and its first free slot
function openModalForNew() {
    const date = toDateStr(state.currentDate);
    openModalForEdit(null, normalizeTask({ id: '', title: '', date, time: findFreeSlot(date, 1) || '', duration: 1, completed: false }));
}

function openModalForEdit(taskId, draft) {
    const task = draft || state.tasks.find(t => t.id === taskId);
    if (!task) return;
    document.getElementById('modal-heading').textContent = draft ? 'New task' : 'Edit task';
    document.getElementById('modal-delete-btn').hidden = !!draft;
    document.getElementById('modal-task-id').value = task.id;
    for (const [key, id] of Object.entries(FORM_FIELDS)) document.getElementById(id).value = task[key] ?? '';
    document.getElementById('form-end').value = task.time ? toHHMM(Math.min(toMin(task.time) + (task.duration || 1) * 60, 23 * 60 + 59)) : '';
    document.getElementById('modal-delete-btn').onclick = () => { deleteTaskRecord(task.id); closeModal(); };

    document.getElementById('edit-modal-backdrop').classList.remove('pointer-events-none', 'opacity-0');
    document.getElementById('edit-modal').classList.remove('translate-x-full');
    setTimeout(() => document.getElementById('form-title').focus(), 100);
    lucide.createIcons();
}

function closeModal() {
    document.getElementById('edit-modal-backdrop').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('edit-modal').classList.add('translate-x-full');
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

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
        if (busyRanges(v('form-date'), taskId).some(([b0, b1]) => s0 < b1 && b0 < s1) && !confirm('This overlaps another task. Save anyway?')) return;
    }
    if (!task) state.tasks.push(task = normalizeTask({ id: 'pt-' + Date.now(), hoursSpent: 0, completed: false }));
    moveTask(task, v('form-date'), v('form-time'));
    for (const [key, id] of Object.entries(FORM_FIELDS)) task[key] = v(id);
    if (start) task.duration = end ? (endMin - toMin(start)) / 60 : task.duration || 1;
    task.completed = task.status === 'Completed';
    saveState();
    closeModal();
    renderApp();
    // ask on a click (browsers block asking otherwise); denied/unsupported falls back to in-page toasts
    if (task.dueDate && window.Notification?.permission === 'default') Notification.requestPermission().then(checkDueReminders);
    else checkDueReminders();
}


// ==================== DUE DATES + REMINDERS ====================
// 'overdue' | 'today' | '' for an open task
function dueStatus(task, today = getTodayDateString()) {
    if (!task.dueDate || task.completed) return '';
    return task.dueDate < today ? 'overdue' : task.dueDate === today ? 'today' : '';
}

// actions: [{ label, fn }] shown as buttons; clicking one runs it and closes the toast
function showToast(text, actions = []) {
    const el = document.createElement('div');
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

// Cartoon "boing-bloop" made with Web Audio, no sound file needed.
// Browsers keep audio muted until the first click on the page, so a reminder on page load may be silent.
let audioCtx;
function playFunnySound() {
    try {
        audioCtx ||= new AudioContext();
        audioCtx.resume();
        const now = audioCtx.currentTime;
        [[0, 180, 720, 0.25], [0.22, 520, 1400, 0.12], [0.36, 900, 1800, 0.12]].forEach(([at, from, to, len]) => {
            const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(from, now + at);
            osc.frequency.exponentialRampToValueAtTime(to, now + at + len);
            gain.gain.setValueAtTime(0.25, now + at);
            gain.gain.exponentialRampToValueAtTime(0.001, now + at + len);
            osc.connect(gain).connect(audioCtx.destination);
            osc.start(now + at);
            osc.stop(now + at + len);
        });
    } catch (e) {} // no audio support: reminders still show
}

// Bell button: asks permission, then sends a test so you can see it land in macOS Notification Center
async function enableNotifications() {
    if (!window.Notification) return showToast("This browser doesn't support notifications.");
    playFunnySound();
    const perm = await Notification.requestPermission();
    if (perm === 'granted') new Notification('Timebox', { body: "Notifications are on. You'll get due-date reminders here." });
    else showToast('Notifications are blocked. Allow them for this page in your browser settings, and for your browser in macOS System Settings → Notifications.');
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
        if (!st || seen[t.id] === today) continue;
        const text = st === 'overdue' ? `Overdue: "${t.title}" was due ${t.dueDate}` : `Due today: "${t.title}"`;
        if (window.Notification?.permission === 'granted') new Notification('Timebox', { body: text });
        else showToast(text);
        seen[t.id] = today;
    }
    if (Object.values(seen).filter(d => d === today).length > before) playFunnySound(); // one sound per batch
    try { localStorage.setItem('cf_due_seen', JSON.stringify(seen)); } catch (e) {}
}


// ==================== TASK BOARD + AUTO-SCHEDULER ====================
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toMin = hhmm => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const toHHMM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const busyRanges = (dateStr, ignoreId) => state.tasks
    .filter(t => t.date === dateStr && t.time && t.id !== ignoreId)
    .map(t => [toMin(t.time), toMin(t.time) + (t.duration || t.hoursSpent || 1) * 60]);
// 06:00, or the next half hour from now when dateStr is today
const dayStart = (dateStr, now) => dateStr === toDateStr(now)
    ? Math.max(6 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30) : 6 * 60;

// Scan 06:00-24:00 in 30-min steps for the first gap that fits `hours`
function findFreeSlot(dateStr, hours, ignoreId, now = new Date()) {
    const need = Math.ceil(hours * 2) * 30;
    const busy = busyRanges(dateStr, ignoreId);
    for (let s = dayStart(dateStr, now); s + need <= 24 * 60; s += 30) {
        if (busy.every(([b, e]) => s + need <= b || s >= e)) return toHHMM(s);
    }
    return null;
}

// Free hours left in the day (from now, if today), in 30-min steps
function freeHoursLeft(dateStr, now = new Date()) {
    const busy = busyRanges(dateStr);
    let h = 0;
    for (let s = dayStart(dateStr, now); s < 24 * 60; s += 30) if (busy.every(([b, e]) => s + 30 <= b || s >= e)) h += 0.5;
    return h;
}

// First free slot from today onward, rolling to the next day when a day is full
function findNextFreeSlot(hours, ignoreId, now = new Date()) {
    for (let i = 0; i < 30; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        const date = toDateStr(d), time = findFreeSlot(date, hours, ignoreId, now);
        if (time) return { date, time };
    }
    return null;
}

function autoSchedule(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return false;
    applyHonestPad(task);
    const slot = findNextFreeSlot(task.duration || 1, task.id);
    if (!slot) { alert(`No free ${task.duration}h slot in the next 30 days.`); return false; }
    moveTask(task, slot.date, slot.time);
    saveState();
    renderApp();
    return true;
}

// "today" / "tomorrow" / "Mon, Dec 21"
function dayName(dateStr, now = new Date()) {
    const t = new Date(now); t.setDate(t.getDate() + 1);
    return dateStr === toDateStr(now) ? 'today' : dateStr === toDateStr(t) ? 'tomorrow'
        : new Date(dateStr + 'T00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

// ==================== ROT METER ====================
// Counts how often an already-scheduled task gets pushed later; at ROT_AT it wilts and asks for a decision
const ROT_AT = 3;
function moveTask(task, date, time) {
    if (task.time && !task.completed && `${date} ${time || '99'}` > `${task.date} ${task.time}`) task.moves = (task.moves || 0) + 1;
    Object.assign(task, { date, time });
}

function rotAction(taskId, kind) {
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) return;
    if (kind === 'drop') return deleteTaskRecord(taskId);
    const half = Math.max(0.5, Math.round(t.duration || 1) / 2);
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
// Your real pace: actual / estimated hours over the last 20 rated tasks; null until HONEST_MIN ratings
const HONEST_MIN = 3;
function honestFactor(tasks) {
    const rated = tasks.filter(t => t.actualHours > 0).slice(-20);
    if (rated.length < HONEST_MIN) return null;
    return rated.reduce((s, t) => s + t.actualHours, 0) / rated.reduce((s, t) => s + (t.estimate || t.duration || 1), 0);
}
// Pad to your real pace (rounded up to 30 min); only when you run >10% over
const padHours = (h, f) => f && f > 1.1 ? Math.ceil(h * f * 2) / 2 : h;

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
function costOfYes(hours, auto, now = new Date()) {
    const f = honestFactor(state.tasks), real = padHours(hours, f), today = toDateStr(now);
    const free = freeHoursLeft(today, now);
    const pad = real !== hours ? `Realistically ${fmtH(real)} (you run ${f.toFixed(1)}× your plan). ` : '';
    if (!auto) return `${pad}Goes to your unscheduled list. Today has ${fmtH(free)} free.`;
    const slot = findNextFreeSlot(real, null, now);
    if (!slot) return `${pad}No free ${fmtH(real)} slot in the next 30 days.`;
    const end = toHHMM(Math.min(toMin(slot.time) + real * 60, 24 * 60));
    return slot.date === today
        ? `${pad}Lands today ${slot.time}–${end}. Leaves ${fmtH(free - real)} free today.`
        : `${pad}No room today (${fmtH(free)} left) → lands ${dayName(slot.date, now)} ${slot.time}.`;
}

function renderCostOfYes() {
    const el = document.getElementById('qa-cost');
    el.textContent = document.getElementById('qa-title').value.trim()
        ? costOfYes(parseFloat(document.getElementById('qa-duration').value), document.getElementById('qa-auto').checked) : '';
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
    const slot = auto && findNextFreeSlot(task.duration);
    if (slot) Object.assign(task, slot);
    const padded = task.estimate ? ` (padded ${fmtH(task.estimate)} → ${fmtH(task.duration)} to your real pace)` : '';
    msg.textContent = slot ? `Booked "${title}" ${dayName(task.date)} at ${task.time}${padded}` : `Added "${title}" (unscheduled)`;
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

const PRIORITY_COLORS = { Urgent: '#ffadad', High: '#ffd6a5', Medium: '#fdffb6', Low: '#caffbf' };

const PRIORITY_ORDER = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

// Open first, then soonest due (no due date last), then priority, then scheduled slot
function compareTasks(a, b) {
    return (!!a.completed - !!b.completed)
        || (a.dueDate || '9999').localeCompare(b.dueDate || '9999')
        || (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2)
        || a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99');
}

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
    const list = [...state.tasks].sort(compareTasks);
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
            <input type="checkbox" class="nb-check" ${t.completed ? 'checked' : ''} onchange="toggleTaskCompletedStatus('${t.id}')" aria-label="Complete ${esc(t.title)}">
            <div class="flex-1 min-w-0">
                <button class="font-bold block max-w-full text-left break-words hover:underline ${t.completed ? 'line-through' : ''}" onclick="openModalForEdit('${t.id}')">${esc(t.title)}</button>
                <div class="text-xs flex flex-wrap gap-2 mt-1">
                    <span class="nb-pill" style="background:${PRIORITY_COLORS[t.priority] || '#fff'}">${esc(t.priority)}</span>
                    <span class="nb-pill" style="background:${t.time ? '#a0c4ff' : '#fff'}">${t.date} · ${t.time || 'unscheduled'}</span>
                    <span class="nb-pill">${t.duration}h</span>
                    ${t.dueDate ? `<span class="nb-pill" style="background:${({ overdue: '#ff8a8a', today: '#ffd6a5' })[dueStatus(t)] || '#fff'}">${dueStatus(t) === 'overdue' ? 'Overdue' : 'Due'} ${t.dueDate}</span>` : ''}
                    ${t.actualHours ? `<span class="nb-pill" title="Planned ${fmtH(t.estimate || t.duration)}">took ${fmtH(t.actualHours)}</span>` : ''}
                </div>
                ${!t.completed && t.moves >= ROT_AT ? `<div class="rot-ask text-xs mt-2 flex flex-wrap items-center gap-1.5">
                    <span>🥀 Pushed ${t.moves}×. Time to decide:</span>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#caffbf" onclick="rotAction('${t.id}', 'split')">Split</button>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#fdffb6" onclick="rotAction('${t.id}', 'shrink')">Shrink</button>
                    <button class="nb-btn text-xs !px-2 !py-0.5" style="background:#ffadad" onclick="rotAction('${t.id}', 'drop')">Drop</button>
                </div>` : ''}
            </div>
            <div class="ml-auto grid grid-cols-[5rem_8.5rem_5rem_3rem] gap-2 [&>button]:w-full [&>button]:text-center [&>button]:whitespace-nowrap [&>button]:px-2">
                ${t.time ? `<button class="nb-btn text-xs" style="background:#bdb2ff" onclick="openInCalendar('${t.id}')"><i data-lucide="calendar" class="w-3.5 h-3.5 inline -mt-0.5"></i> View</button>` : '<span></span>'}
                ${t.completed ? '<span></span>'
                    : t.time ? `<details class="block-menu relative">
                    <summary class="nb-btn text-xs block w-full text-center whitespace-nowrap px-2 cursor-pointer" style="background:#9bf6ff"><i data-lucide="calendar-plus" class="w-3.5 h-3.5 inline -mt-0.5"></i> Block <i data-lucide="chevron-down" class="w-3 h-3 inline -mt-0.5"></i></summary>
                    <div class="nb-card absolute right-0 mt-2 z-30 w-56 p-1.5 flex flex-col gap-0.5">
                        <button class="nb-menu-item" onclick="blockTask('${t.id}', 'teams')">${TEAMS_ICON} In Teams</button>
                        <button class="nb-menu-item" onclick="blockTask('${t.id}', 'google')">${GCAL_ICON} In Google Calendar</button>
                        <p class="text-[11px] leading-snug px-2 pt-1 pb-0.5 opacity-70">Your phone reminds you before it starts.</p>
                    </div>
                </details>`
                    : `<button class="nb-btn text-xs" onclick="autoSchedule('${t.id}')"><i data-lucide="zap" class="w-3.5 h-3.5 inline -mt-0.5"></i> Auto-Schedule</button>`}
                <button class="nb-btn text-xs" style="background:#fdffb6" onclick="openModalForEdit('${t.id}')"><i data-lucide="pencil" class="w-3.5 h-3.5 inline -mt-0.5"></i> Edit</button>
                <button class="nb-btn text-xs" style="background:#ffadad" onclick="deleteTaskRecord('${t.id}')" aria-label="Delete ${esc(t.title)}"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </div>
        </div>`;
}


// ==================== DRAG TO MOVE (Timetable) ====================
let drag = null; // { id, offset } offset = where inside the card it was grabbed

function startDragTask(e, id) {
    drag = { id, offset: e.clientY - e.currentTarget.getBoundingClientRect().top };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id); // Firefox won't start a drag without data
}

function dropOnGrid(e) {
    e.preventDefault();
    const task = drag && state.tasks.find(t => t.id === drag.id);
    if (!task) return;
    const rows = document.getElementById('calendar-body-rows');
    const rowH = rows.offsetHeight / HOURLY_SLOTS.length;
    const y = e.clientY - drag.offset - rows.getBoundingClientRect().top;
    const maxSlot = Math.max(0, Math.floor((HOURLY_SLOTS.length - (task.duration || 1)) * 2));
    const slot = Math.min(Math.max(Math.round(y / rowH * 2), 0), maxSlot); // snap to 30 min
    moveTask(task, toDateStr(state.currentDate), toHHMM(6 * 60 + slot * 30));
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
// What to work on right now: the running block, the next one, and open tasks that fit the gap before it
function focusSnapshot(tasks, now = new Date()) {
    const today = toDateStr(now), nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const dur = t => (t.duration || 1) * 60;
    const timed = tasks.filter(t => t.date === today && t.time && !t.completed).sort((a, b) => a.time.localeCompare(b.time));
    const current = timed.find(t => toMin(t.time) <= nowMin && nowMin < toMin(t.time) + dur(t));
    const next = timed.find(t => toMin(t.time) > nowMin);
    const gap = (next ? toMin(next.time) : 24 * 60) - nowMin;
    // unscheduled, or missed (an earlier day, or today and already over) — and short enough for the gap
    const canDo = current ? [] : tasks.filter(t => !t.completed && dur(t) <= gap
        && (!t.time || t.date < today || (t.date === today && toMin(t.time) + dur(t) <= nowMin))).sort(compareTasks).slice(0, 3);
    return {
        current, next, canDo, gapMins: Math.floor(gap),
        secsLeft: current ? Math.round((toMin(current.time) + dur(current) - nowMin) * 60) : 0,
        minsToNext: next ? Math.round(toMin(next.time) - nowMin) : null,
    };
}

let pip = null, pipKey = '';
let pipMini = false;
try { pipMini = localStorage.getItem('cf_pip_mini') === '1'; } catch (e) {}
const focusStart = {}; // taskId -> ms when started from the timer; otherwise the block's start time counts
const BASE_TITLE = 'Timebox by joevar';
const fmtClock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const fmtMins = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`;

function focusTick() {
    if (typeof document.querySelector !== 'function') return; // tests
    const s = focusSnapshot(state.tasks), c = s.current;
    const pct = c ? s.secsLeft / ((c.duration || 1) * 3600) : 0;
    const title = c ? `⏱ ${Math.ceil(s.secsLeft / 60)}m · ${c.title}` : BASE_TITLE;
    if (document.title !== title) { document.title = title; setPieFavicon(c ? pct : null); }
    if (!pip) return;
    const key = JSON.stringify([c?.id, c?.title, s.next?.id, s.next?.time, s.minsToNext, s.gapMins, s.canDo.map(t => t.id), document.body.classList.contains('dark'), pipMini]);
    if (key !== pipKey) { pipKey = key; renderPip(s); } // full redraw only on change, so clicks aren't lost mid-press
    // ring + clock tick every second: time left in the block, or time until the next one
    const n = new Date(), secs = c ? s.secsLeft : s.next ? toMin(s.next.time) * 60 - (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) : null;
    const clock = pip.document.getElementById('f-clock');
    if (clock) clock.textContent = secs === null ? '∞' : secs >= 3600 ? fmtMins(Math.ceil(secs / 60)) : fmtClock(Math.max(0, secs));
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
        head = `<div class="lbl">Focusing on</div><div class="title" title="${esc(c.title)}">${esc(c.title)}</div><div class="sub">${c.time}–${toHHMM(Math.min(toMin(c.time) + (c.duration || 1) * 60, 1439))}</div>`;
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
.ring span { position: absolute; inset: 0; display: grid; place-items: center; font: 700 15px ui-monospace, monospace; }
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
.mini .ring { width: 46px; height: 46px; }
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
        saveState(); renderApp();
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

async function openFocusWindow() {
    if (pip) return pip.focus();
    if (!window.documentPictureInPicture) return showToast('The floating timer needs Chrome or Edge. In this browser, the tab title still shows your countdown.');
    try {
        pip = await documentPictureInPicture.requestWindow({ width: 320, height: pipMini ? 110 : 210 });
    } catch (e) { return showToast("Couldn't open the floating timer: " + e.message); }
    pip.document.title = 'Focus · Timebox';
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
