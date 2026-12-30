/* Session Manager — Exercise logging, sets, volume tracking, recap */
var SessionManager = (function () {
    'use strict';
    var PRESETS_KEY = 'muscle-timer-presets';
    var CURRENT_KEY = 'muscle-timer-current'; // in-progress session, survives the app being killed
    var sessionExercises = [];
    var sessionStart = null;
    var shownCards = new WeakSet(); // the list is redrawn on every change: a card only enters once
    var lastSet = null;      // last set logged, gets the RPE of the rest that follows
    var rest = null;         // the effort keys that start this rest, and how to ask for it (app.js)
    var number = function (n) { return Number(n).toLocaleString('fr-FR'); };

    function init(restKeys) {
        rest = restKeys;
        var current = Store.get(CURRENT_KEY);
        if (current && current.exercises) {
            sessionExercises = current.exercises;
            sessionStart = current.sessionStart || null;
        }
        document.getElementById('add-exercise-btn').addEventListener('click', openExerciseModal);
        document.getElementById('close-exercise-modal').addEventListener('click', closeExerciseModal);
        document.getElementById('exercise-modal').addEventListener('click', function (e) { if (e.target === this) closeExerciseModal(); });
        document.getElementById('exercise-search').addEventListener('input', filterExercises);
        document.getElementById('close-detail-modal').addEventListener('click', closeDetailModal);
        document.getElementById('exercise-detail-modal').addEventListener('click', function (e) { if (e.target === this) closeDetailModal(); });
        document.getElementById('end-session-btn').addEventListener('click', endSession);
        document.getElementById('close-recap-modal').addEventListener('click', function () {
            closeRecapModal();
            document.querySelector('.nav-tab[data-tab="progress"]').click();
        });
        document.getElementById('recap-modal').addEventListener('click', function (e) { if (e.target === this) closeRecapModal(); });
        document.getElementById('new-session-btn').addEventListener('click', function () { closeRecapModal(); resetSession(); });
        buildMuscleFilter();
        filterExercises();
        // Presets
        document.getElementById('load-preset-btn').addEventListener('click', openPresetsModal);
        document.getElementById('close-presets-modal').addEventListener('click', closePresetsModal);
        document.getElementById('presets-modal').addEventListener('click', function (e) { if (e.target === this) closePresetsModal(); });
        document.getElementById('save-preset-btn').addEventListener('click', openSavePresetModal);
        document.getElementById('close-save-preset').addEventListener('click', closeSavePresetModal);
        document.getElementById('save-preset-modal').addEventListener('click', function (e) { if (e.target === this) closeSavePresetModal(); });
        document.getElementById('confirm-save-preset').addEventListener('click', confirmSavePreset);
        document.getElementById('preset-name-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') confirmSavePreset(); });
        // touching a muscle opens the exercises that work it
        document.getElementById('session-figures').addEventListener('click', function (e) {
            var zone = Icons.zoneAt(e);
            if (!zone) return;
            document.querySelector('.muscle-chip[data-muscle="' + zone + '"]').click();
            openExerciseModal();
        });
        // an entrance plays once, not each time the tab is shown again
        document.getElementById('exercise-list').addEventListener('animationend', function (e) { e.target.classList.remove('enter', 'new'); });
        renderSession();
    }

    function buildMuscleFilter() {
        var container = document.getElementById('muscle-filter');
        var chips = ['Tous'].concat(ExercisesDB.muscles);
        container.innerHTML = '';
        chips.forEach(function (m) {
            var btn = document.createElement('button');
            btn.className = 'muscle-chip' + (m === 'Tous' ? ' active' : '');
            btn.innerHTML = (m === 'Tous' ? '' : Icons.muscle([m])) + m;
            btn.dataset.muscle = m;
            btn.addEventListener('click', function () {
                container.querySelectorAll('.muscle-chip').forEach(function (c) { c.classList.remove('active'); });
                btn.classList.add('active');
                btn.scrollIntoView({ inline: 'center', block: 'nearest' });
                filterExercises();
            });
            container.appendChild(btn);
        });
    }

    function filterExercises() {
        var query = document.getElementById('exercise-search').value;
        var activeChip = document.querySelector('.muscle-chip.active');
        var muscleFilter = activeChip ? activeChip.dataset.muscle : 'Tous';
        var results = ExercisesDB.search(query, muscleFilter);
        var container = document.getElementById('exercise-results');
        if (results.length === 0) {
            container.innerHTML = '<div class="no-results">Aucun exercice trouvé</div>';
            return;
        }
        container.innerHTML = '';
        results.forEach(function (ex) {
            var item = document.createElement('button');
            item.className = 'exercise-result-item';
            var zones = ExercisesDB.zones(ex);
            item.innerHTML = Icons.muscle(zones) + '<span class="eri-info"><span class="eri-name">' + ex.name + '</span><span class="eri-muscle">' + zones.join(' · ') + '</span></span><span class="eri-add">' + Icons.icon('plus') + '</span>';
            item.addEventListener('click', function () { addExercise(ex.id); closeExerciseModal(); });
            container.appendChild(item);
        });
    }

    function openExerciseModal() {
        document.getElementById('exercise-search').value = '';
        filterExercises();
        document.getElementById('exercise-modal').classList.add('open');
    }
    function closeExerciseModal() { document.getElementById('exercise-modal').classList.remove('open'); }

    function openDetailModal(exId) {
        var ex = ExercisesDB.getById(exId);
        if (!ex) return;
        document.getElementById('detail-name').textContent = ex.name;
        var zones = ExercisesDB.zones(ex);
        document.getElementById('detail-figures').innerHTML = Icons.figures(zones);
        document.getElementById('detail-muscle').textContent = zones.join(' · ');
        document.getElementById('detail-execution').textContent = ex.execution;
        document.getElementById('detail-tips').textContent = ex.tips;
        document.getElementById('exercise-detail-modal').classList.add('open');
    }
    function closeDetailModal() { document.getElementById('exercise-detail-modal').classList.remove('open'); }
    function closeRecapModal() { document.getElementById('recap-modal').classList.remove('open'); }

    function addExercise(exId) {
        var ex = ExercisesDB.getById(exId);
        if (!ex) return;
        var alreadyIn = sessionExercises.some(function (e) { return e.id === exId; });
        if (alreadyIn && typeof window.showToast === 'function') {
            window.showToast(ex.name + ' est déjà dans la séance', 'warning');
        }
        if (!sessionStart) sessionStart = Date.now();
        var entry = { id: exId, name: ex.name, emoji: ex.emoji, muscle: ex.muscle, sets: [] };
        sessionExercises.push(entry);
        renderSession();
    }

    function removeExercise(index, card) {
        var list = sessionExercises;
        var removed = list.splice(index, 1)[0];
        renderSession();
        if (list.length) Motion.leave(card, document.getElementById('exercise-list'), index);
        offerUndo('Exercice retiré', list, function () { list.splice(index, 0, removed); return removed; });
    }

    // A tap on the wrong cross must not cost what was logged. restore() returns what comes back in the list, if only one thing does
    function offerUndo(message, list, restore) {
        if (typeof window.showToast !== 'function') return;
        window.showToast(message, 'info', {
            label: 'Annuler',
            run: function () {
                if (list !== sessionExercises) return; // that session is over
                var keysThere = rest.keys.isConnected;
                var back = renderSession(restore());
                if (back) Motion.slide(back);
                if (!keysThere && !(back && back.contains(rest.keys))) Motion.slide(rest.keys); // they came back with their set
            }
        });
    }

    // ---- Personal Records ----
    function getHistoricalBest(exId) {
        try {
            var sessions = Store.getSessions();
            var bestWeight = 0, bestVolume = 0;
            sessions.forEach(function (s) {
                s.exercises.forEach(function (ex) {
                    if (ex.id !== exId) return;
                    ex.sets.forEach(function (set) {
                        if (set.weight > bestWeight) bestWeight = set.weight;
                        var vol = set.weight * set.reps;
                        if (vol > bestVolume) bestVolume = vol;
                    });
                });
            });
            return { bestWeight: bestWeight, bestVolume: bestVolume };
        } catch (e) { return { bestWeight: 0, bestVolume: 0 }; }
    }

    function addSet(exIndex, weight, reps) {
        weight = parseFloat(weight) || 0;
        reps = parseInt(reps) || 0;
        if (reps <= 0) {
            if (typeof window.showToast === 'function') window.showToast('Le nombre de reps doit être ≥ 1', 'warning');
            return;
        }
        if (weight === 0 && typeof window.showToast === 'function') {
            window.showToast('Poids à 0 kg — exercice au poids de corps ?', 'info');
        }

        var ex = sessionExercises[exIndex];
        var asked = rest.keys.hidden ? null : exerciseOf(lastSet); // it still shows the effort keys
        var historical = getHistoricalBest(ex.id);
        var isNewWeightPR = weight > historical.bestWeight && historical.bestWeight > 0;
        var isNewVolumePR = (weight * reps) > historical.bestVolume && historical.bestVolume > 0;

        lastSet = { id: Store.uuid(), weight: weight, reps: reps, isPR: isNewWeightPR || isNewVolumePR };
        ex.sets.push(lastSet);

        if ((isNewWeightPR || isNewVolumePR) && typeof window.showToast === 'function') {
            var prMsg = isNewWeightPR ? 'Nouveau record de charge !' : 'Nouveau record de volume !';
            window.showToast(prMsg, 'record');
            navigator.vibrate?.([80, 60, 80]);
        }
        rest.ask();
        Motion.slide(renderSession(lastSet), false, function () { rest.keys.scrollIntoView({ block: 'nearest' }); });
        if (asked === ex) return;
        if (asked) Motion.leave(rest.keys.cloneNode(true), document.getElementById('exercise-list').children[sessionExercises.indexOf(asked)]);
        Motion.slide(rest.keys);
    }

    function exerciseOf(set) {
        return sessionExercises.find(function (ex) { return ex.sets.indexOf(set) !== -1; });
    }

    function removeSet(exIndex, setIndex, row) {
        var sets = sessionExercises[exIndex].sets;
        var removed = sets.splice(setIndex, 1)[0];
        renderSession();
        var card = document.getElementById('exercise-list').children[exIndex];
        Motion.leave(row, card.querySelector('.sets-list'), setIndex);
        if (removed === lastSet && !rest.keys.hidden) Motion.leave(rest.keys.cloneNode(true), card);
        offerUndo('Série retirée', sessionExercises, function () { sets.splice(setIndex, 0, removed); return removed; });
    }

    function persistCurrent() {
        if (sessionExercises.length === 0) Store.remove(CURRENT_KEY);
        else Store.set(CURRENT_KEY, { sessionStart: sessionStart, exercises: sessionExercises });
    }

    // fresh: the set just logged, or what an undo brings back; its element is returned
    function renderSession(fresh) {
        persistCurrent();
        var list = document.getElementById('exercise-list');
        var stats = document.getElementById('session-stats');
        var endBtn = document.getElementById('end-session-btn');

        // the body stays while the session is built: lit, the muscles it already works
        var started = sessionExercises.length > 0;
        document.getElementById('session-figures').innerHTML = Icons.figures(sessionExercises.flatMap(function (ex) { return ExercisesDB.zones(ex); }));
        document.getElementById('session-question').hidden = started;
        document.getElementById('session-hint').textContent = started ? 'Touche un muscle pour l\'ajouter.' : 'Touche un muscle, ou repars d\'un preset.';

        if (!started) {
            list.innerHTML = '';
            stats.style.display = 'none';
            endBtn.style.display = 'none';
            document.getElementById('save-preset-btn').style.display = 'none';
            document.getElementById('session-notes-wrap').style.display = 'none';
            return;
        }
        stats.style.display = '';
        endBtn.style.display = '';
        document.getElementById('save-preset-btn').style.display = '';
        document.getElementById('session-notes-wrap').style.display = '';

        var totalSets = 0, totalVolume = 0, freshElement;
        list.innerHTML = '';

        sessionExercises.forEach(function (entry, exIdx) {
            var card = document.createElement('div');
            card.className = shownCards.has(entry) ? 'exercise-card' : 'exercise-card enter';
            shownCards.add(entry);
            if (entry === fresh) freshElement = card;

            // Header (safe DOM construction)
            var header = document.createElement('div');
            header.className = 'exo-card-header';

            var info = document.createElement('div');
            info.className = 'exo-card-info';
            var zones = ExercisesDB.zones(entry);
            info.innerHTML = Icons.muscle(zones);
            var nameDiv = document.createElement('div');
            var nameSpan = document.createElement('span');
            nameSpan.className = 'exo-card-name';
            nameSpan.textContent = entry.name;
            var muscleSpan = document.createElement('span');
            muscleSpan.className = 'exo-card-muscle';
            muscleSpan.textContent = zones.join(' · ');
            nameDiv.appendChild(nameSpan);
            nameDiv.appendChild(muscleSpan);
            info.appendChild(nameDiv);

            var actions = document.createElement('div');
            actions.className = 'exo-card-actions';
            var infoBtn = document.createElement('button');
            infoBtn.className = 'exo-info-btn';
            infoBtn.dataset.id = entry.id;
            infoBtn.innerHTML = Icons.icon('info');
            infoBtn.setAttribute('aria-label', 'Exécution : ' + entry.name);
            var removeBtn = document.createElement('button');
            removeBtn.className = 'exo-remove-btn';
            removeBtn.dataset.idx = exIdx;
            removeBtn.innerHTML = Icons.icon('x');
            removeBtn.setAttribute('aria-label', 'Retirer : ' + entry.name);
            actions.appendChild(infoBtn);
            actions.appendChild(removeBtn);

            header.appendChild(info);
            header.appendChild(actions);
            card.appendChild(header);

            // Sets list
            var setsList = document.createElement('div');
            setsList.className = 'sets-list';

            entry.sets.forEach(function (s, sIdx) {
                var vol = s.weight * s.reps;
                totalSets++;
                totalVolume += vol;

                var row = document.createElement('div');
                row.className = s === fresh ? 'set-row new' : 'set-row';
                if (s === fresh) freshElement = row;

                var numSpan = document.createElement('span');
                numSpan.className = 'set-number';
                numSpan.textContent = sIdx + 1;

                var detailSpan = document.createElement('span');
                detailSpan.className = 'set-detail';
                detailSpan.textContent = number(s.weight) + ' kg × ' + s.reps;
                if (s.isPR) detailSpan.appendChild(recordBadge());

                var volSpan = document.createElement('span');
                volSpan.className = 'set-volume';
                volSpan.textContent = number(vol) + ' kg';

                var delBtn = document.createElement('button');
                delBtn.className = 'set-remove';
                delBtn.dataset.ex = exIdx;
                delBtn.dataset.set = sIdx;
                delBtn.innerHTML = Icons.icon('x');
                delBtn.setAttribute('aria-label', 'Retirer la série ' + (sIdx + 1));

                row.appendChild(numSpan);
                row.appendChild(detailSpan);
                row.appendChild(volSpan);
                row.appendChild(delBtn);
                setsList.appendChild(row);
            });
            card.appendChild(setsList);

            // Add-set form
            var form = document.createElement('div');
            form.className = 'add-set-form';
            var wInput = document.createElement('input');
            wInput.type = 'number'; wInput.className = 'set-input';
            wInput.placeholder = 'kg'; wInput.min = '0'; wInput.step = '0.5';
            wInput.inputMode = 'decimal'; wInput.enterKeyHint = 'done';
            wInput.setAttribute('aria-label', 'Charge en kg : ' + entry.name);
            if (entry.sets.length) wInput.value = entry.sets[entry.sets.length - 1].weight;
            var sep = document.createElement('span');
            sep.className = 'set-separator'; sep.textContent = '×';
            var rInput = document.createElement('input');
            rInput.type = 'number'; rInput.className = 'set-input';
            rInput.placeholder = 'reps'; rInput.min = '1';
            rInput.inputMode = 'numeric'; rInput.enterKeyHint = 'done';
            rInput.setAttribute('aria-label', 'Répétitions : ' + entry.name);
            var addBtn = document.createElement('button');
            addBtn.className = 'add-set-btn'; addBtn.dataset.ex = exIdx;
            addBtn.innerHTML = Icons.icon('check');
            addBtn.setAttribute('aria-label', 'Enregistrer la série');
            form.appendChild(wInput); form.appendChild(sep);
            form.appendChild(rInput); form.appendChild(addBtn);
            card.appendChild(form);
            if (entry.sets.indexOf(lastSet) !== -1) card.appendChild(rest.keys);

            list.appendChild(card);
        });

        // Event delegation
        list.querySelectorAll('.exo-info-btn').forEach(function (btn) {
            btn.addEventListener('click', function () { openDetailModal(btn.dataset.id); });
        });
        list.querySelectorAll('.exo-remove-btn').forEach(function (btn) {
            btn.addEventListener('click', function () { removeExercise(parseInt(btn.dataset.idx), btn.closest('.exercise-card')); });
        });
        list.querySelectorAll('.set-remove').forEach(function (btn) {
            btn.addEventListener('click', function () { removeSet(parseInt(btn.dataset.ex), parseInt(btn.dataset.set), btn.closest('.set-row')); });
        });
        list.querySelectorAll('.add-set-form').forEach(function (form) {
            var inputs = form.querySelectorAll('.set-input'), btn = form.querySelector('.add-set-btn');
            btn.addEventListener('click', function () { addSet(parseInt(btn.dataset.ex), inputs[0].value, inputs[1].value); });
            // Enter key on inputs
            form.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target !== btn) btn.click(); });
        });

        document.getElementById('stat-exercises').textContent = sessionExercises.length;
        document.getElementById('stat-sets').textContent = totalSets;
        document.getElementById('stat-volume').textContent = number(totalVolume) + ' kg';
        return freshElement;
    }

    function recordBadge() {
        var badge = document.createElement('span');
        badge.className = 'pr-badge';
        badge.innerHTML = Icons.icon('trophy') + 'Record';
        return badge;
    }

    function endSession() {
        if (sessionExercises.length === 0) return;
        var duration = sessionStart ? Math.round((Date.now() - sessionStart) / 60000) : 0;
        var totalSets = 0, totalVolume = 0;
        var notes = (document.getElementById('session-notes').value || '').trim();
        sessionExercises.forEach(function (ex) {
            ex.sets.forEach(function (s) { totalSets++; totalVolume += s.weight * s.reps; });
        });

        // Save session
        var session = {
            id: Store.uuid(),
            date: new Date().toISOString(),
            duration: duration,
            notes: notes,
            exercises: sessionExercises.map(function (ex) {
                return { id: ex.id, name: ex.name, emoji: ex.emoji, muscle: ex.muscle, sets: ex.sets.slice() };
            }),
            totalVolume: totalVolume,
            totalSets: totalSets
        };
        saveSession(session);

        // Show recap stats
        document.getElementById('recap-exercises').textContent = sessionExercises.length;
        document.getElementById('recap-sets').textContent = totalSets;
        document.getElementById('recap-volume').textContent = number(totalVolume) + ' kg';
        document.getElementById('recap-duration').textContent = duration + ' min';

        // Recap details — safe DOM construction (no innerHTML with user data)
        var details = document.getElementById('recap-details');
        details.innerHTML = '';
        sessionExercises.forEach(function (ex) {
            var exVol = 0;
            var card = document.createElement('div');
            card.className = 'recap-exo-card';

            var hdr = document.createElement('div');
            hdr.className = 'recap-exo-header';
            hdr.innerHTML = Icons.muscle(ExercisesDB.zones(ex));
            var nameSpan = document.createElement('span');
            nameSpan.className = 'recap-exo-name';
            nameSpan.textContent = ex.name;
            var volSpan = document.createElement('span');
            volSpan.className = 'recap-exo-volume';

            var setsDiv = document.createElement('div');
            setsDiv.className = 'recap-exo-sets';
            ex.sets.forEach(function (s) {
                exVol += s.weight * s.reps;
                var tag = document.createElement('span');
                tag.className = 'recap-set';
                tag.textContent = number(s.weight) + ' kg × ' + s.reps;
                if (s.isPR) tag.appendChild(recordBadge());
                setsDiv.appendChild(tag);
            });
            volSpan.textContent = number(exVol) + ' kg';
            hdr.appendChild(nameSpan);
            hdr.appendChild(volSpan);
            card.appendChild(hdr);
            card.appendChild(setsDiv);
            details.appendChild(card);
        });

        // Notes dans le récap
        var notesBlock = document.getElementById('recap-notes-block');
        var notesText  = document.getElementById('recap-notes-text');
        if (notes) {
            notesText.textContent = notes;
            notesBlock.style.display = '';
        } else {
            notesBlock.style.display = 'none';
        }

        document.getElementById('recap-modal').classList.add('open');
        resetSession(); // the session is saved: clearing it prevents saving it twice
    }

    function resetSession() {
        sessionExercises = [];
        sessionStart = null;
        lastSet = null;
        var notesEl = document.getElementById('session-notes');
        if (notesEl) notesEl.value = '';
        renderSession();
    }

    function saveSession(session) {
        Store.addSession(session); // failures are reported by Store with a toast
    }

    function getSessions() { return Store.getSessions(); }

    function clearSessions() { Store.clearSessions(); }

    // ---- PRESETS ----
    function getPresets() {
        return Store.get(PRESETS_KEY) || [];
    }
    function savePresets(presets) {
        Store.set(PRESETS_KEY, presets);
    }
    // Adds the presets we do not have, within the same limit of 20. Returns how many were added.
    function importPresets(list) {
        var mine = getPresets();
        var added = (Array.isArray(list) ? list : []).filter(function (p) {
            return p && p.id && Array.isArray(p.exercises) && p.exercises.every(Boolean) && !mine.some(function (m) { return m.id === p.id; });
        }).slice(0, Math.max(0, 20 - mine.length));
        if (added.length) savePresets(mine.concat(added));
        return added.length;
    }
    function openPresetsModal() {
        renderPresetsList();
        document.getElementById('presets-modal').classList.add('open');
    }
    function closePresetsModal() { document.getElementById('presets-modal').classList.remove('open'); }
    function openSavePresetModal() {
        document.getElementById('preset-name-input').value = '';
        document.getElementById('save-preset-modal').classList.add('open');
        setTimeout(function () { document.getElementById('preset-name-input').focus(); }, 200);
    }
    function closeSavePresetModal() { document.getElementById('save-preset-modal').classList.remove('open'); }
    function confirmSavePreset() {
        var name = document.getElementById('preset-name-input').value.trim();
        if (!name) { document.getElementById('preset-name-input').focus(); return; }
        if (sessionExercises.length === 0) return;
        var preset = {
            id: Date.now().toString(36),
            name: name,
            exercises: sessionExercises.map(function (ex) { return { id: ex.id, name: ex.name, emoji: ex.emoji, muscle: ex.muscle }; })
        };
        var presets = getPresets();
        presets.unshift(preset);
        if (presets.length > 20) presets = presets.slice(0, 20);
        savePresets(presets);
        closeSavePresetModal();
        if (typeof window.showToast === 'function') window.showToast('Preset « ' + name + ' » sauvegardé', 'success');
    }
    function loadPreset(presetId) {
        var presets = getPresets();
        var preset = null;
        for (var i = 0; i < presets.length; i++) { if (presets[i].id === presetId) { preset = presets[i]; break; } }
        if (!preset) return;
        var before = sessionExercises, startBefore = sessionStart;
        sessionExercises = [];
        sessionStart = Date.now();
        for (var j = 0; j < preset.exercises.length; j++) {
            var ex = preset.exercises[j];
            sessionExercises.push({ id: ex.id, name: ex.name, emoji: ex.emoji, muscle: ex.muscle, sets: [] });
        }
        renderSession();
        closePresetsModal();
        if (before.some(function (e) { return e.sets.length; })) {
            offerUndo('Séance en cours remplacée', sessionExercises, function () { sessionExercises = before; sessionStart = startBefore; });
        }
    }
    function deletePreset(presetId, card) {
        var presets = getPresets();
        var index = presets.findIndex(function (p) { return p.id === presetId; });
        presets = presets.filter(function (p) { return p.id !== presetId; });
        savePresets(presets);
        renderPresetsList();
        Motion.leave(card, document.getElementById('presets-list'), index);
    }
    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function renderPresetsList() {
        var list = document.getElementById('presets-list');
        var empty = document.getElementById('presets-empty');
        var presets = getPresets();
        if (presets.length === 0) { list.innerHTML = ''; empty.style.display = ''; return; }
        empty.style.display = 'none';
        var html = '';
        for (var i = 0; i < presets.length; i++) {
            var p = presets[i];
            var names = p.exercises.map(function (e) { return escapeHtml(e.name); }).join(', ');
            html += '<div class="preset-card"><button class="preset-card-open" data-preset-id="' + escapeHtml(p.id) + '">';
            html += '<span class="preset-card-name">' + escapeHtml(p.name) + '</span>';
            html += '<span class="preset-card-detail">' + p.exercises.length + (p.exercises.length > 1 ? ' exercices · ' : ' exercice · ') + names + '</span>';
            html += '</button>';
            html += '<button class="preset-card-delete" data-delete-id="' + escapeHtml(p.id) + '" aria-label="Supprimer le preset ' + escapeHtml(p.name) + '">' + Icons.icon('trash') + '</button>';
            html += '</div>';
        }
        list.innerHTML = html;
        list.onclick = function (e) {
            var delBtn = e.target.closest('.preset-card-delete');
            if (delBtn) { e.stopPropagation(); deletePreset(delBtn.dataset.deleteId, delBtn.closest('.preset-card')); return; }
            var card = e.target.closest('.preset-card-open');
            if (card) loadPreset(card.dataset.presetId);
        };
    }

    // Called when a rest timer starts in RPE mode: the RPE describes the set just done.
    // The keys under this set go away with its rest: until then another one corrects it, afterwards the RPE is that of something else.
    function tagLastSetRpe(rpe) {
        if (rest.keys.hidden || !exerciseOf(lastSet)) return;
        lastSet.rpe = rpe;
        persistCurrent();
    }

    return { init: init, getSessions: getSessions, clearSessions: clearSessions, tagLastSetRpe: tagLastSetRpe, importPresets: importPresets, escapeHtml: escapeHtml };
})();
