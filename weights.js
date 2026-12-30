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
        if (chart) chart.destroy();
        chart = plot(el('chart'), weights.map(w => ({ day: w.day, value: w.kg })), format);
    }

    // One line in the colour of the theme, for the weight and for the exercises. Hidden until there are two days.
    function plot(canvas, points, format) {
        const first = points[0], last = points[points.length - 1];
        canvas.parentElement.hidden = !first || first.day === last.day;
        if (canvas.parentElement.hidden) return null;
        const theme = getComputedStyle(document.body), color = name => theme.getPropertyValue(name).trim();
        const accent = color('--accent');
        const ticks = { color: color('--text-muted'), font: { family: 'Inter', size: 11 }, precision: 0, maxTicksLimit: 5 };
        const from = number(first.day), to = number(last.day);
        // start, middle, end: automatic ticks overlap at the right edge
        const marks = [...new Set([from, Math.round((from + to) / 2), to])].map(value => ({ value }));
        canvas.setAttribute('aria-label', `Courbe : ${format(first.value)} le ${label(from)}, ${format(last.value)} le ${label(to)}`);
        return new Chart(canvas, {
            type: 'line',
            data: {
                datasets: [{
                    data: points.map(p => ({ x: number(p.day), y: p.value })),
                    borderColor: accent, borderWidth: 2.5, cubicInterpolationMode: 'monotone',
                    fill: true,
                    backgroundColor: ({ chart: { ctx, chartArea } }) => {
                        if (!chartArea) return; // not laid out yet
                        const fade = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                        fade.addColorStop(0, accent + '66');
                        fade.addColorStop(1, accent + '00');
                        return fade;
                    },
                    pointBackgroundColor: accent, pointBorderColor: color('--bg-secondary'), pointBorderWidth: 2, pointHoverRadius: 7,
                    pointRadius: ({ dataIndex }) => dataIndex === points.length - 1 ? 6 : points.length > 40 ? 0 : 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 450 },
                layout: { padding: { right: 6 } },
                interaction: { mode: 'nearest', axis: 'x', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: { displayColors: false, padding: 10, cornerRadius: 10, callbacks: { title: items => label(items[0].parsed.x), label: item => format(item.parsed.y) } }
                },
                scales: {
                    x: { type: 'linear', bounds: 'data', border: { display: false }, afterBuildTicks: axis => { axis.ticks = marks; }, ticks: { ...ticks, maxRotation: 0, callback: label }, grid: { display: false } },
                    y: { grace: 1, border: { display: false }, ticks, grid: { color: 'rgba(255,255,255,0.07)' } }
                }
            }
        });
    }

    return { parseKg, dayOf, summary, init, render, plot };
})();
