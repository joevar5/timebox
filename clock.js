// 24-hour clock-face time picker (two rings, one dial) for <input data-clock> (value HH:MM): pick the hour, then the minutes (5-min steps; type for exact minutes).
(() => {
const pad = n => String(n).padStart(2, '0');
const ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2.2"/></svg>';
const R = 84, RI = 54, C = 110; // outer ring (00-11, minutes), inner ring (12-23), face center; face is 220px

const dlg = document.createElement('dialog');
dlg.className = 'clk';
dlg.setAttribute('aria-label', 'Pick a time');
dlg.innerHTML = `<div class="clk-box">
    <div class="clk-head">
        <button type="button" class="clk-seg" data-seg="h" aria-label="Hours"></button><span class="clk-colon">:</span><button type="button" class="clk-seg" data-seg="m" aria-label="Minutes"></button>
    </div>
    <div class="clk-face"><div class="clk-hand"><span></span></div><div class="clk-pin"></div>
        ${Array.from({ length: 24 }, (_, i) => { const r = i < 12 ? R : RI; return `<button type="button" class="clk-num${i < 12 ? '' : ' in'}" style="left:${C + r * Math.sin(i * Math.PI / 6)}px;top:${C - r * Math.cos(i * Math.PI / 6)}px"></button>`; }).join('')}
    </div>
    <div class="clk-foot"><button type="button" data-act="clear">Clear</button><span></span><button type="button" data-act="cancel">Cancel</button><button type="button" data-act="ok" class="clk-ok">Set time</button></div>
</div>`;
document.body.append(dlg);

const $ = s => dlg.querySelector(s);
const nums = [...dlg.querySelectorAll('.clk-num')];
let input, h = 9, m = 0, mode = 'h';

function render() {
    $('[data-seg="h"]').textContent = pad(h);
    $('[data-seg="m"]').textContent = pad(m);
    dlg.querySelectorAll('.clk-seg').forEach(b => b.classList.toggle('on', b.dataset.seg === mode));
    // hours: button i is hour i (outer 00-11, inner 12-23); minutes: outer ring only, button i is i*5 min
    const sel = mode === 'h' ? h : m / 5; // minutes may sit between marks
    nums.forEach((b, i) => {
        b.hidden = mode === 'm' && i >= 12;
        b.textContent = pad(mode === 'h' ? i : i * 5);
        b.classList.toggle('on', i === sel);
        b.setAttribute('aria-label', mode === 'h' ? `${i} hours` : `${i * 5} minutes`);
    });
    const len = mode === 'h' && h >= 12 ? RI : R;
    Object.assign($('.clk-hand').style, { top: `${C - len}px`, height: `${len}px`, transform: `rotate(${(sel % 12) * 30}deg)` });
}

// i = dial position 0..11; inner = the 12-23 ring (hours only)
function pick(i, inner) {
    if (mode === 'h') h = (i % 12) + (inner ? 12 : 0);
    else m = (i % 12) * 5;
    render();
}

function fromPointer(e) {
    const r = $('.clk-face').getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) * 220 / r.width, dy = ((r.top + r.height / 2) - e.clientY) * 220 / r.height; // in face px, zoom-safe
    const deg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
    pick(Math.round(deg / 30), Math.hypot(dx, dy) < (R + RI) / 2);
}

let dragging = false;
$('.clk-face').addEventListener('pointerdown', e => { dragging = true; e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); e.preventDefault(); });
$('.clk-face').addEventListener('pointermove', e => { if (dragging) fromPointer(e); });
$('.clk-face').addEventListener('pointerup', () => { if (dragging && mode === 'h') { mode = 'm'; render(); } dragging = false; });
// Keyboard: Enter/Space on a number (pointer clicks are already handled above)
nums.forEach((b, i) => b.addEventListener('click', e => { if (e.detail === 0) { pick(i, i >= 12); if (mode === 'h') { mode = 'm'; render(); nums[0].focus(); } } }));

function close(value) {
    if (value !== undefined && input) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    dlg.close();
    input?.focus();
}

dlg.addEventListener('click', e => {
    if (e.target === dlg) return close(); // backdrop
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.seg) { mode = b.dataset.seg; render(); }
    if (b.dataset.act === 'ok') close(`${pad(h)}:${pad(m)}`);
    if (b.dataset.act === 'clear') close('');
    if (b.dataset.act === 'cancel') close();
});

function open(inp) {
    input = inp;
    let v = inp.value;
    const after = inp.dataset.clockAfter && document.getElementById(inp.dataset.clockAfter).value;
    if (!v && after) v = pad((+after.slice(0, 2) + 1) % 24) + after.slice(2); // empty end: start + 1h
    if (!v) { const n = new Date(), t = Math.ceil((n.getHours() * 60 + n.getMinutes()) / 5) * 5 % 1440; v = `${pad(t / 60 | 0)}:${pad(t % 60)}`; }
    h = +v.slice(0, 2); m = +v.slice(3, 5); mode = 'h';
    render();
    dlg.showModal();
}

document.querySelectorAll('input[data-clock]').forEach(inp => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'clk-btn';
    b.innerHTML = ICON;
    b.setAttribute('aria-label', 'Pick time on a clock');
    b.title = 'Pick on a clock';
    inp.parentElement.classList.add('clk-field');
    inp.after(b);
    b.addEventListener('click', () => open(inp));
});
})();
