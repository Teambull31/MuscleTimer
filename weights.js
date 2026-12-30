/* ========================================
   MUSCLE TIMER — Weight card
   Weigh-ins of this phone, or of the person the coach is looking at (read-only).
   ======================================== */

const WeightCard = (function () {
    'use strict';

    const MINUS = '−', DAY = 86400000;
    const format = kg => kg.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' kg';

    function parseKg(text) {
        const kg = Math.round(Number(String(text).trim().replace(/\s*kg$/i, '').replace(',', '.')) * 10) / 10;
        return kg >= 20 && kg <= 400 ? kg : null;
    }

    // Day of the phone, not the UTC day
    function dayOf(date) {
        return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    }

    function summary(weights, today) {
        const recent = weights.filter(w => Date.parse(today) - Date.parse(w.day) <= 30 * DAY);
        const last = weights[weights.length - 1];
        const diff = recent.length > 1 ? last.kg - recent[0].kg : null;
        return {
            value: last ? format(last.kg) : '',
            diff: diff === null ? '' : `${diff < -0.04 ? MINUS : diff > 0.04 ? '+' : ''}${format(Math.abs(diff))} en 30 jours`
        };
    }

    // ---- Card ----
    const el = id => document.getElementById('weight-' + id);
    let shown = [], chart = null;

    function init() {
        el('edit').addEventListener('toggle', () => {
            if (!el('edit').open) return;
            el('day').value = el('day').max = dayOf(new Date());
            fill();
        });
        el('day').addEventListener('change', fill);
        el('form').addEventListener('submit', save);
        el('delete').addEventListener('click', () => { Store.removeWeight(el('day').value); done(); });
    }

    // One weigh-in per day: choosing a day brings back what it holds
    function fill() {
        const known = shown.find(w => w.day === el('day').value);
        el('kg').value = known ? String(known.kg).replace('.', ',') : '';
        el('delete').hidden = !known;
    }

    function save(e) {
        e.preventDefault();
        const day = el('day').value, kg = parseKg(el('kg').value);
        if (!day || day > dayOf(new Date())) { window.showToast('Choisis un jour jusqu\'à aujourd\'hui', 'warning'); return; } // iPhone ignores "max"
        if (kg === null) { window.showToast('Poids entre 20 et 400 kg, par exemple 82,4', 'warning'); return; }
        Store.setWeight(day, kg);
        done();
    }

    function done() {
        el('edit').open = false;
        render(Store.getWeights(), true);
    }

    function render(weights, editable) {
        shown = weights;
        const { value, diff } = summary(weights, dayOf(new Date()));
        el('value').textContent = value || 'Aucune pesée';
        el('diff').textContent = diff;
        el('edit').hidden = !editable;
        draw(weights);
    }

    // Days are plotted as numbers, so that gaps between weigh-ins are to scale
    const number = day => Date.parse(day) / DAY;
    const label = n => new Date(n * DAY).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit' });

    function draw(weights) {
        if (chart) { chart.destroy(); chart = null; }
        el('plot').hidden = weights.length < 2;
        if (weights.length < 2) return;
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
        const ticks = { color: 'rgba(240,240,245,0.5)', font: { family: 'Inter', size: 10 }, precision: 0, maxTicksLimit: 5 };
        const first = weights[0], last = weights[weights.length - 1];
        const from = number(first.day), to = number(last.day);
        // start, middle, end: automatic ticks overlap at the right edge
        const marks = [...new Set([from, Math.round((from + to) / 2), to])].map(value => ({ value }));
        el('chart').setAttribute('aria-label', `Courbe de poids : ${format(first.kg)} le ${label(from)}, ${format(last.kg)} le ${label(to)}`);
        chart = new Chart(el('chart'), {
            type: 'line',
            data: {
                datasets: [{
                    data: weights.map(w => ({ x: number(w.day), y: w.kg })),
                    borderColor: accent, backgroundColor: accent, borderWidth: 2,
                    pointRadius: weights.length > 40 ? 0 : 4, pointHoverRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'nearest', axis: 'x', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: { displayColors: false, callbacks: { title: items => label(items[0].parsed.x), label: item => format(item.parsed.y) } }
                },
                scales: {
                    x: { type: 'linear', bounds: 'data', afterBuildTicks: axis => { axis.ticks = marks; }, ticks: { ...ticks, maxRotation: 0, callback: label }, grid: { display: false } },
                    y: { grace: 1, ticks, grid: { color: 'rgba(255,255,255,0.05)' } }
                }
            }
        });
    }

    return { parseKg, dayOf, summary, init, render };
})();
