/* ========================================
   MUSCLE TIMER — Progress Charts
   Using Chart.js for exercise progression
   ======================================== */

const ProgressManager = (function () {
    'use strict';

    const escapeHtml = SessionManager.escapeHtml;
    let dom = {};
    let chartInstance = null;
    let metric = 'weight'; // what the curve shows: weight, reps or volume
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
            exerciseCard: document.getElementById('exercise-progress'),
            metrics: document.getElementById('metric-grid'),
            metricValue: document.getElementById('metric-value'),
            metricDiff: document.getElementById('metric-diff'),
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
        const sets = new Map(); // per zone of the body
        week.forEach(s => s.exercises.forEach(ex => ExercisesDB.zones(ex).forEach(z => sets.set(z, (sets.get(z) || 0) + ex.sets.length))));
        const zones = [...sets].sort((a, b) => b[1] - a[1]);
        const item = (value, label) => `<div class="wk-item"><span class="wk-value">${value}</span><span class="wk-label">${label}</span></div>`;
        return `
            <h2 class="card-title">Cette semaine</h2>
            <div class="weekly-grid">${item(week.length, week.length > 1 ? 'Séances' : 'Séance')}${item(total('totalSets'), 'Séries')}${item(formatVolumeShort(total('totalVolume')), 'Volume')}</div>
            ${zones.length ? `<div class="weekly-body"><div class="figures">${Icons.figures(zones.map(([z]) => z))}</div>
                <ul class="weekly-zones"><li>Séries par zone</li>${zones.slice(0, 6).map(([z, n]) => `<li>${escapeHtml(z)}<b>${n}</b></li>`).join('')}</ul></div>` : ''}
        `;
    }

    function populateExerciseSelect() {
        const found = new Map(); // id: name, and in how many sessions
        for (const session of shownSessions()) {
            for (const { id, name } of session.exercises) {
                if (!found.has(id)) found.set(id, { name, times: 0 });
                found.get(id).times++;
            }
        }
        const select = dom.progressExerciseSelect;
        const current = select.value;
        select.innerHTML = '';
        for (const [id, { name }] of [...found].sort((a, b) => String(a[1].name).localeCompare(b[1].name, 'fr'))) {
            const opt = document.createElement('option');
            opt.value = id;
            opt.textContent = name;
            select.appendChild(opt);
        }
        const usual = [...found].sort((a, b) => b[1].times - a[1].times)[0];
        if (usual) select.value = found.has(current) ? current : usual[0]; // nothing chosen yet: the exercise done most often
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
        select.innerHTML = '<option value="all">Toutes les charges</option>';

        const sortedWeights = [...weights].sort((a, b) => a - b);
        for (const w of sortedWeights) {
            const opt = document.createElement('option');
            opt.value = w;
            opt.textContent = `Séries à ${number(w)} kg`;
            select.appendChild(opt);
        }

        select.value = weights.has(Number(currentValue)) ? currentValue : 'all';
        select.parentElement.style.display = sortedWeights.length > 1 ? '' : 'none';
    }

    // One point per session, oldest first
    function series(sessions, exerciseId, weightFilter) {
        return sessions.flatMap(session => {
            const sets = session.exercises.filter(ex => ex.id === exerciseId).flatMap(ex => ex.sets)
                .filter(s => weightFilter === 'all' || s.weight === parseFloat(weightFilter));
            return sets.length ? [{
                date: session.date,
                weight: Math.max(...sets.map(s => s.weight)),
                reps: Math.max(...sets.map(s => s.reps)),
                volume: sets.reduce((sum, s) => sum + s.weight * s.reps, 0)
            }] : [];
        }).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    }

    const number = n => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
    const FORMATS = { weight: v => `${number(v)} kg`, reps: v => `${number(v)} reps`, volume: v => `${number(Math.round(v))} kg` };

    function renderChart(exerciseId, weightFilter) {
        const points = series(shownSessions(), exerciseId, weightFilter);
        dom.chartContainer.style.display = points.length ? '' : 'none';
        dom.noDataMsg.style.display = points.length ? 'none' : '';
        dom.noDataMsg.textContent = 'Aucune série enregistrée pour cet exercice';
        if (!points.length) return;

        const format = FORMATS[metric], first = points[0], last = points[points.length - 1];
        const gap = last[metric] - first[metric];
        dom.metricValue.textContent = format(last[metric]);
        dom.metricDiff.textContent = points.length < 2 ? 'La courbe apparaît à la deuxième séance'
            : (gap ? (gap > 0 ? '+' : '−') + format(Math.abs(gap)) : 'Stable') + ` depuis le ${formatDate(first.date)}`;
        chartInstance = WeightCard.plot(dom.chartCanvas, points.map(p => ({ day: WeightCard.dayOf(new Date(p.date)), value: p[metric] })), format);
    }

    // ---- Session history ----
    function renderHistory() {
        const sessions = shownSessions();
        const list = dom.historyList;

        if (sessions.length === 0) {
            list.innerHTML = `<p class="no-history">${viewed ? 'Aucune séance enregistrée' : 'Ta première séance terminée apparaîtra ici'}</p>`;
            dom.clearHistoryBtn.style.display = 'none';
            return;
        }

        dom.clearHistoryBtn.style.display = viewed ? 'none' : '';

        list.innerHTML = historyHtml(sessions);
    }

    function historyHtml(sessions) {
        const count = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
        return sessions.map(s => `
        <article class="history-card">
          <div class="history-header">
            <h3 class="history-date">${formatDay(s.date)}</h3>
            <span class="history-duration">${Number(s.duration) ? formatDuration(Number(s.duration)) : ''}</span>
          </div>
          <p class="history-stats">${count(s.exercises.length, 'exercice')} · ${count(Number(s.totalSets) || 0, 'série')} · ${formatVolumeShort(Number(s.totalVolume) || 0)}</p>
          <div class="history-exercises">
            ${s.exercises.map(e => `<span class="history-exo-tag">${escapeHtml(e.name)}</span>`).join('')}
          </div>
          ${s.notes ? `<p class="history-notes">${escapeHtml(s.notes)}</p>` : ''}
        </article>
      `).join('');
    }

    function formatDate(isoStr) {
        const d = new Date(isoStr);
        return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    }

    // "mardi 30 décembre", with the year when it is another one
    function formatDay(isoStr) {
        const d = new Date(isoStr);
        return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
    }

    function formatDuration(minutes) {
        if (minutes < 60) return `${minutes} min`;
        const hours = Math.floor(minutes / 60);
        const rem = minutes % 60;
        return `${hours} h ${rem.toString().padStart(2, '0')}`;
    }

    function formatVolumeShort(kg) {
        if (kg >= 1000) return `${(kg / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t`;
        return `${Math.round(kg)} kg`;
    }

    // ---- Events ----
    function bindEvents() {
        dom.progressExerciseSelect.addEventListener('change', () => {
            dom.progressWeightSelect.value = 'all';
            showExercise();
        });

        dom.progressWeightSelect.addEventListener('change', showExercise);

        dom.metrics.addEventListener('click', e => {
            const btn = e.target.closest('.pos-btn');
            if (!btn) return;
            metric = btn.dataset.metric;
            dom.metrics.querySelectorAll('.pos-btn').forEach(b => {
                b.classList.toggle('active', b === btn);
                b.setAttribute('aria-pressed', b === btn);
            });
            showExercise();
        });

        dom.clearHistoryBtn.addEventListener('click', () => {
            const everywhere = Store.get(Sync.OWNER_KEY) ? '\nLa suppression vaut pour tous tes appareils et pour les personnes qui te suivent.' : '';
            if (confirm('Supprimer tout l\'historique des séances ?' + everywhere)) {
                SessionManager.clearSessions();
                render();
            }
        });
    }

    function showExercise() {
        if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
        const exoId = dom.progressExerciseSelect.value;
        dom.exerciseCard.hidden = !exoId; // no session yet: the history says so
        if (!exoId) return;
        populateWeightSelect(exoId);
        renderChart(exoId, dom.progressWeightSelect.value);
    }

    return { init, onTabActivated, refresh, redraw: render, setPeople, historyHtml, weeklyHtml, series };
})();
