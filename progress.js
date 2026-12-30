/* ========================================
   MUSCLE TIMER — Progress Charts
   Using Chart.js for exercise progression
   ======================================== */

const ProgressManager = (function () {
    'use strict';

    const escapeHtml = SessionManager.escapeHtml;
    let dom = {};
    let chartInstance = null;
    let people = [], reloadPeople = null; // the people I follow, and how to read that list again
    let viewed = null;                    // who is on screen: null for me, else { id, name, sessions, weights }, in memory only

    function init() {
        dom = {
            progressTab: document.getElementById('tab-progress'),
            progressExerciseSelect: document.getElementById('progress-exercise-select'),
            progressWeightSelect: document.getElementById('progress-weight-select'),
            chartContainer: document.getElementById('chart-container'),
            chartCanvas: document.getElementById('progress-chart'),
            noDataMsg: document.getElementById('no-data-msg'),
            historyList: document.getElementById('history-list'),
            clearHistoryBtn: document.getElementById('clear-history-btn'),
            people: document.getElementById('people-chips'),
            message: document.getElementById('people-msg'),
            content: document.getElementById('progress-content')
        };

        bindEvents();
    }

    function onTabActivated() {
        if (viewed) show(viewed); else render(); // someone else is read again each time: the server decides
    }

    // My own data changed, by a sync for instance
    function refresh() { if (!viewed) render(); }

    function shownSessions() { return viewed ? viewed.sessions : SessionManager.getSessions(); }

    function render() {
        WeightCard.render(viewed ? viewed.weights : Store.getWeights(), !viewed);
        populateExerciseSelect();
        showExercise();
        renderWeeklyStats();
        renderHistory();
    }

    // ---- Whose progress: me, or someone I follow ----
    function setPeople(list, reload) {
        people = list;
        reloadPeople = reload;
        if (viewed && !people.some(p => p.id === viewed.id)) sharingEnded(); else renderPeople();
    }

    function sharingEnded() {
        window.showToast(`Le partage avec ${viewed.name} est arrêté`, 'info');
        show(null);
    }

    function renderPeople() {
        dom.people.hidden = !people.length;
        dom.people.replaceChildren(...[null, ...people].map(person => {
            const btn = document.createElement('button');
            const active = (person && person.id) === (viewed && viewed.id);
            btn.className = active ? 'pos-btn active' : 'pos-btn';
            btn.setAttribute('aria-pressed', active);
            btn.textContent = person ? person.name : 'Moi';
            btn.addEventListener('click', () => show(person));
            return btn;
        }));
    }

    async function show(person) {
        const current = viewed = person && { id: person.id, name: person.name, sessions: [], weights: [] };
        renderPeople();
        dom.progressExerciseSelect.value = '';
        render(); // for someone else: empties the screen, so that nothing of the previous person stays
        say(person ? 'Chargement…' : '');
        if (!person) return;
        try {
            const data = await Cloud.readPerson(person.id);
            if (viewed !== current) return; // someone else was chosen in the meantime
            if (!data) {
                sharingEnded();
                reloadPeople();
                return;
            }
            Object.assign(current, data);
            render();
            say('');
        } catch (e) {
            if (viewed !== current) return;
            say(e.code === 'reconnect' ? 'Reconnecte-toi dans les réglages pour voir cette personne.' : 'Pas de réseau : les données de la personne suivie se lisent en ligne.');
        }
    }

    // A message takes the place of the whole screen
    function say(text) {
        dom.message.textContent = text;
        dom.message.hidden = !text;
        dom.content.hidden = !!text;
    }

    function renderWeeklyStats() {
        const card = document.getElementById('weekly-stats-card');
        const html = weeklyHtml(shownSessions(), Date.now());
        card.innerHTML = html;
        card.style.display = html ? '' : 'none';
    }

    function weeklyHtml(sessions, now) {
        const week = sessions.filter(s => now - Date.parse(s.date) <= 7 * 24 * 60 * 60 * 1000);
        if (!week.length) return '';
        const total = field => week.reduce((sum, s) => sum + (Number(s[field]) || 0), 0);
        const muscles = {};
        week.forEach(s => s.exercises.forEach(ex => { muscles[ex.muscle] = (muscles[ex.muscle] || 0) + 1; }));
        const top = Object.entries(muscles).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const item = (value, label) => `<div class="wk-item"><span class="wk-value">${value}</span><span class="wk-label">${label}</span></div>`;
        return `
            <div class="weekly-card-title">📅 Cette semaine</div>
            <div class="weekly-grid">${item(week.length, 'Séances')}${item(total('totalSets'), 'Séries')}${item(formatVolumeShort(total('totalVolume')), 'Volume')}</div>
            ${top.length ? `<div class="weekly-muscles">${top.map(([m]) => `<span class="wk-muscle-chip">${escapeHtml(m)}</span>`).join('')}</div>` : ''}
        `;
    }

    function populateExerciseSelect() {
        const sessions = shownSessions();
        const exerciseSet = new Map();

        for (const session of sessions) {
            for (const exo of session.exercises) {
                if (!exerciseSet.has(exo.id)) {
                    exerciseSet.set(exo.id, { id: exo.id, name: exo.name, emoji: exo.emoji });
                }
            }
        }

        const select = dom.progressExerciseSelect;
        const currentValue = select.value;
        select.innerHTML = '<option value="">— Choisir un exercice —</option>';

        for (const [id, exo] of exerciseSet) {
            const opt = document.createElement('option');
            opt.value = id;
            opt.textContent = `${exo.emoji} ${exo.name}`;
            select.appendChild(opt);
        }

        if (currentValue && exerciseSet.has(currentValue)) {
            select.value = currentValue;
        }
    }

    function populateWeightSelect(exerciseId) {
        const sessions = shownSessions();
        const weights = new Set();

        for (const session of sessions) {
            for (const exo of session.exercises) {
                if (exo.id === exerciseId) {
                    for (const set of exo.sets) {
                        weights.add(set.weight);
                    }
                }
            }
        }

        const select = dom.progressWeightSelect;
        const currentValue = select.value;
        select.innerHTML = '<option value="all">Tous les poids</option>';

        const sortedWeights = [...weights].sort((a, b) => a - b);
        for (const w of sortedWeights) {
            const opt = document.createElement('option');
            opt.value = w;
            opt.textContent = `${w} kg`;
            select.appendChild(opt);
        }

        select.value = weights.has(Number(currentValue)) ? currentValue : 'all';
        select.parentElement.style.display = sortedWeights.length > 0 ? 'flex' : 'none';
    }

    function renderChart(exerciseId, weightFilter) {
        const sessions = shownSessions();

        // Collect data points: { date, maxReps, weight, volume }
        const dataPoints = [];

        for (const session of sessions) {
            for (const exo of session.exercises) {
                if (exo.id !== exerciseId) continue;

                const filteredSets = weightFilter === 'all'
                    ? exo.sets
                    : exo.sets.filter(s => s.weight === parseFloat(weightFilter));

                if (filteredSets.length === 0) continue;

                const maxReps = Math.max(...filteredSets.map(s => s.reps));
                const bestSet = filteredSets.reduce((best, s) =>
                    (s.weight * s.reps > best.weight * best.reps) ? s : best
                    , filteredSets[0]);
                const totalVolume = filteredSets.reduce((sum, s) => sum + s.weight * s.reps, 0);

                dataPoints.push({
                    date: new Date(session.date),
                    dateLabel: formatDate(session.date),
                    maxReps,
                    bestWeight: bestSet.weight,
                    bestSetReps: bestSet.reps,
                    totalVolume
                });
            }
        }

        if (dataPoints.length === 0) {
            dom.chartContainer.style.display = 'none';
            dom.noDataMsg.style.display = 'block';
            dom.noDataMsg.textContent = 'Aucune donnée pour cet exercice';
            return;
        }

        dom.chartContainer.style.display = 'block';
        dom.noDataMsg.style.display = 'none';

        // Sort by date
        dataPoints.sort((a, b) => a.date - b.date);

        const labels = dataPoints.map(d => d.dateLabel);
        const repsData = dataPoints.map(d => d.maxReps);
        const volumeData = dataPoints.map(d => d.totalVolume);

        // Destroy old chart
        if (chartInstance) {
            chartInstance.destroy();
        }

        const ctx = dom.chartCanvas.getContext('2d');
        const accentColor = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7c5cfc';
        const secondaryColor = getComputedStyle(document.documentElement).getPropertyValue('--accent-secondary').trim() || '#ff6b6b';

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Reps max',
                        data: repsData,
                        borderColor: accentColor,
                        backgroundColor: accentColor + '33',
                        fill: true,
                        tension: 0.4,
                        pointRadius: 5,
                        pointHoverRadius: 8,
                        pointBackgroundColor: accentColor,
                        borderWidth: 2,
                        yAxisID: 'y'
                    },
                    {
                        label: 'Volume (kg)',
                        data: volumeData,
                        borderColor: secondaryColor,
                        backgroundColor: secondaryColor + '22',
                        fill: false,
                        tension: 0.4,
                        pointRadius: 4,
                        pointHoverRadius: 7,
                        pointBackgroundColor: secondaryColor,
                        borderWidth: 2,
                        borderDash: [5, 5],
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            color: '#f0f0f5',
                            font: { family: 'Inter', size: 11 },
                            usePointStyle: true,
                            padding: 16
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(16, 16, 40, 0.9)',
                        titleColor: '#f0f0f5',
                        bodyColor: '#f0f0f5',
                        borderColor: 'rgba(255,255,255,0.1)',
                        borderWidth: 1,
                        cornerRadius: 8,
                        padding: 10,
                        titleFont: { family: 'Inter', weight: '600' },
                        bodyFont: { family: 'Inter' }
                    }
                },
                scales: {
                    x: {
                        ticks: { color: 'rgba(240,240,245,0.5)', font: { family: 'Inter', size: 10 } },
                        grid: { color: 'rgba(255,255,255,0.05)' }
                    },
                    y: {
                        type: 'linear',
                        display: true,
                        position: 'left',
                        title: {
                            display: true,
                            text: 'Reps',
                            color: 'rgba(240,240,245,0.5)',
                            font: { family: 'Inter', size: 11 }
                        },
                        ticks: {
                            color: 'rgba(240,240,245,0.5)',
                            font: { family: 'Inter', size: 10 },
                            stepSize: 1
                        },
                        grid: { color: 'rgba(255,255,255,0.05)' },
                        beginAtZero: true
                    },
                    y1: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        title: {
                            display: true,
                            text: 'Volume (kg)',
                            color: 'rgba(240,240,245,0.5)',
                            font: { family: 'Inter', size: 11 }
                        },
                        ticks: {
                            color: 'rgba(240,240,245,0.5)',
                            font: { family: 'Inter', size: 10 }
                        },
                        grid: { drawOnChartArea: false },
                        beginAtZero: true
                    }
                }
            }
        });
    }

    // ---- Session history ----
    function renderHistory() {
        const sessions = shownSessions();
        const list = dom.historyList;

        if (sessions.length === 0) {
            list.innerHTML = '<p class="no-history">Aucune séance enregistrée</p>';
            dom.clearHistoryBtn.style.display = 'none';
            return;
        }

        dom.clearHistoryBtn.style.display = viewed ? 'none' : 'block';

        list.innerHTML = historyHtml(sessions);
    }

    function historyHtml(sessions) {
        return sessions.map(s => `
        <div class="history-card">
          <div class="history-header">
            <span class="history-date">📅 ${formatDate(s.date)}</span>
            <span class="history-duration">⏱️ ${Number(s.duration) ? formatDuration(Number(s.duration)) : '—'}</span>
          </div>
          <div class="history-stats">
            <span>🏋️ ${s.exercises.length} exo</span>
            <span>📊 ${Number(s.totalSets) || 0} séries</span>
            <span>💪 ${formatVolumeShort(Number(s.totalVolume) || 0)}</span>
          </div>
          <div class="history-exercises">
            ${s.exercises.map(e => `<span class="history-exo-tag">${escapeHtml(e.emoji)} ${escapeHtml(e.name)}</span>`).join('')}
          </div>
          ${s.notes ? `<div class="history-notes">📝 ${escapeHtml(s.notes)}</div>` : ''}
        </div>
      `).join('');
    }

    function formatDate(isoStr) {
        const d = new Date(isoStr);
        return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    }

    function formatDuration(minutes) {
        if (minutes < 60) return `${minutes}min`;
        const hours = Math.floor(minutes / 60);
        const rem = minutes % 60;
        return `${hours}h${rem.toString().padStart(2, '0')}`;
    }

    function formatVolumeShort(kg) {
        if (kg >= 1000) return `${(kg / 1000).toFixed(1)}T`;
        return `${Math.round(kg)}kg`;
    }

    // ---- Events ----
    function bindEvents() {
        dom.progressExerciseSelect.addEventListener('change', () => {
            dom.progressWeightSelect.value = 'all';
            showExercise();
        });

        dom.progressWeightSelect.addEventListener('change', showExercise);

        dom.clearHistoryBtn.addEventListener('click', () => {
            const everywhere = Store.get(Sync.OWNER_KEY) ? '\nLa suppression vaut pour tous tes appareils et pour les personnes qui te suivent.' : '';
            if (confirm('Supprimer tout l\'historique des séances ?' + everywhere)) {
                SessionManager.clearSessions();
                render();
            }
        });
    }

    function showExercise() {
        const exoId = dom.progressExerciseSelect.value;
        if (exoId) {
            populateWeightSelect(exoId);
            renderChart(exoId, dom.progressWeightSelect.value);
            return;
        }
        if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
        dom.chartContainer.style.display = 'none';
        dom.progressWeightSelect.parentElement.style.display = 'none';
        dom.noDataMsg.style.display = 'block';
        dom.noDataMsg.textContent = shownSessions().length ? 'Sélectionne un exercice pour voir la progression' : 'Aucune donnée disponible';
    }

    return { init, onTabActivated, refresh, setPeople, historyHtml, weeklyHtml };
})();
