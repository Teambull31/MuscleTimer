/* ========================================
   MUSCLE TIMER — Application Logic v2
   Timer + Tab navigation + Module init
   ======================================== */

(function () {
  'use strict';

  // ---- RPE / Feeling → rest time mapping (in seconds) ----
  const RPE_MAP = {
    '6': 60, '7': 90, '7.5': 120, '8': 150,
    '8.5': 180, '9': 210, '9.5': 240, '10': 300
  };

  const FEELING_MAP = {
    'easy': 60, 'moderate': 120, 'hard': 180, 'exhausting': 270
  };

  // ---- State ----
  let currentMode = 'rpe';
  let selectedRestTime = 0;
  let baseRestTime = 0;
  let timerInterval = null;
  let timerRemaining = 0;
  let timerTotal = 0;
  let timerEndAt = 0;      // epoch ms: remaining time is always derived from it, so a frozen WebView never drifts
  let isRunning = false;
  let restLabel = 'Repos'; // shown in the Android notification
  let selectedRpe = null;  // tagged on the last logged set when the rest starts

  // Free timer state
  let freeTimerInterval = null;
  let freeTimerRemaining = 0;
  let freeTimerTotal = 0;
  let freeTimerEndAt = 0;
  let freeTimerRunning = false;

  // ---- DOM refs ----
  const app = document.getElementById('app');
  const bgLayer = document.getElementById('bg-layer');
  const modeBtns = document.querySelectorAll('.mode-btn');
  const modeIndicator = document.querySelector('.mode-indicator');
  const rpeSelector = document.getElementById('rpe-selector');
  const feelingSelector = document.getElementById('feeling-selector');
  const rpeBtns = document.querySelectorAll('.rpe-btn');
  const feelingBtns = document.querySelectorAll('.feeling-btn');
  const timerDisplay = document.getElementById('timer-display');
  const timerLabel = document.getElementById('timer-label');
  const timerContainer = document.getElementById('timer-container');
  const ringProgress = document.getElementById('ring-progress');
  const timeAdjuster = document.getElementById('time-adjuster');
  const adjMinus = document.getElementById('adj-minus');
  const adjPlus = document.getElementById('adj-plus');
  const startBtn = document.getElementById('start-btn');
  const startText = document.getElementById('start-text');

  // Free timer DOM refs
  const freeRingProgress = document.getElementById('free-ring-progress');
  const freeTimerDisplay = document.getElementById('free-timer-display');
  const freeTimerRingWrap = document.getElementById('free-timer-ring-wrap');
  const freeStartBtn = document.getElementById('free-start-btn');
  const freeMinInput = document.getElementById('free-min');
  const freeSecInput = document.getElementById('free-sec');
  const freeTimerInputs = document.getElementById('free-timer-inputs');
  const FREE_CIRCUMFERENCE = 2 * Math.PI * 52;

  // Settings
  const settingsPanel = document.getElementById('settings-panel');
  const openSettings = document.getElementById('open-settings');
  const closeSettings = document.getElementById('close-settings');
  const themeGrid = document.getElementById('theme-grid');
  const bgUpload = document.getElementById('bg-upload');
  const removeBg = document.getElementById('remove-bg');
  const positionGrid = document.getElementById('position-grid');

  // Tab navigation
  const bottomNav = document.getElementById('bottom-nav');
  const navTabs = document.querySelectorAll('.nav-tab');
  const tabContents = document.querySelectorAll('.tab-content');

  const CIRCUMFERENCE = 2 * Math.PI * 90;

  // ---- Utility ----
  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function setRingProgress(fraction) {
    const offset = CIRCUMFERENCE * (1 - fraction);
    ringProgress.style.strokeDashoffset = offset;
  }

  // ---- Audio (Web Audio API) ----
  let audioCtx = null;

  function getAudioContext() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function playBeep(frequency, duration) {
    return new Promise(resolve => {
      const ctx = getAudioContext();
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
      gainNode.gain.setValueAtTime(0.6, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration / 1000);
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      oscillator.start(ctx.currentTime);
      oscillator.stop(ctx.currentTime + duration / 1000);
      setTimeout(resolve, duration);
    });
  }

  async function playDoubleBeep() {
    await playBeep(880, 200);
    await new Promise(r => setTimeout(r, 200));
    await playBeep(880, 200);
  }

  // ---- Tab Navigation ----
  function switchTab(tabName) {
    navTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    tabContents.forEach(tc => tc.classList.toggle('active', tc.id === `tab-${tabName}`));

    // Notify progress tab when activated
    if (tabName === 'progress') {
      ProgressManager.onTabActivated();
    }
  }

  // ---- Mode switching ----
  function switchMode(mode) {
    currentMode = mode;
    modeBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.mode === mode));
    if (mode === 'rpe') {
      modeIndicator.classList.remove('right');
      rpeSelector.classList.add('visible');
      feelingSelector.classList.remove('visible');
    } else {
      modeIndicator.classList.add('right');
      rpeSelector.classList.remove('visible');
      feelingSelector.classList.add('visible');
    }
    clearSelection();
  }

  function clearSelection() {
    rpeBtns.forEach(b => b.classList.remove('selected'));
    feelingBtns.forEach(b => b.classList.remove('selected'));
    selectedRestTime = 0;
    baseRestTime = 0;
    updateTimerDisplay();
    startBtn.disabled = true;
    timeAdjuster.classList.remove('visible');
  }

  function selectRPE(rpe) {
    rpeBtns.forEach(b => b.classList.toggle('selected', b.dataset.rpe === rpe));
    baseRestTime = RPE_MAP[rpe] || 0;
    selectedRestTime = baseRestTime;
    selectedRpe = parseFloat(rpe);
    restLabel = 'Repos · RPE ' + rpe;
    updateTimerDisplay();
    startBtn.disabled = false;
    timeAdjuster.classList.add('visible');
  }

  function selectFeeling(feeling) {
    feelingBtns.forEach(b => b.classList.toggle('selected', b.dataset.feeling === feeling));
    baseRestTime = FEELING_MAP[feeling] || 0;
    selectedRestTime = baseRestTime;
    selectedRpe = null;
    const feelingLabel = document.querySelector('.feeling-btn[data-feeling="' + feeling + '"] .feeling-label');
    restLabel = 'Repos · ' + (feelingLabel ? feelingLabel.textContent : feeling);
    updateTimerDisplay();
    startBtn.disabled = false;
    timeAdjuster.classList.add('visible');
  }

  function adjustTime(delta) {
    if (isRunning) {
      // apply locally at once, then take the native value (it clamps the same way)
      timerEndAt = Math.max(Date.now() + 1000, timerEndAt + delta * 1000);
      timerTotal = Math.max(1, timerTotal + delta);
      tickTimer();
      NativeTimer.adjust('rest', delta).then(st => {
        if (st.endAt) { timerEndAt = st.endAt; timerTotal = st.total; }
      }).catch(() => { });
      return;
    }
    selectedRestTime = Math.max(15, Math.min(600, selectedRestTime + delta));
    updateTimerDisplay();
  }

  function updateTimerDisplay() {
    if (selectedRestTime > 0) {
      timerDisplay.textContent = formatTime(selectedRestTime);
      timerLabel.textContent = 'Temps de repos';
      setRingProgress(1);
    } else {
      timerDisplay.textContent = '--:--';
      timerLabel.textContent = 'Sélectionne un niveau';
      setRingProgress(0);
    }
  }

  // ---- Timer ----
  function startTimer() {
    if (isRunning) { cancelTimer(); return; }
    getAudioContext();
    timerTotal = selectedRestTime;
    timerEndAt = Date.now() + selectedRestTime * 1000;
    enterRunning();
    NativeTimer.start('rest', timerEndAt, timerTotal, restLabel);
    if (selectedRpe !== null) SessionManager.tagLastSetRpe(selectedRpe);
  }

  // The screen stays on while either timer runs, where the browser allows it
  let screenLock = null;
  async function keepScreenOn() {
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (!lock) return;
      if (!(isRunning || freeTimerRunning) || (screenLock && !screenLock.released)) lock.release();
      else screenLock = lock;
    } catch { } // refused (low battery, page hidden): the rest goes on without it
  }
  function releaseScreen() {
    if (isRunning || freeTimerRunning) return; // the other timer still needs it
    screenLock?.release();
    screenLock = null;
  }

  function enterRunning() {
    isRunning = true;
    keepScreenOn();
    timerContainer.classList.add('running');
    timerContainer.classList.remove('finished');
    startText.textContent = 'ANNULER';
    startBtn.classList.add('cancel');
    disableSelectors(true);
    clearInterval(timerInterval);
    timerInterval = setInterval(tickTimer, 250);
    tickTimer();
  }

  function tickTimer() {
    timerRemaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
    if (timerRemaining <= 0) { finishTimer(); return; }
    timerDisplay.textContent = formatTime(timerRemaining);
    timerLabel.textContent = 'Repos en cours';
    setRingProgress(timerRemaining / timerTotal);
  }

  function cancelTimer() {
    NativeTimer.stop('rest');
    clearInterval(timerInterval);
    timerInterval = null;
    isRunning = false;
    releaseScreen();
    timerContainer.classList.remove('running', 'finished');
    startText.textContent = 'DÉMARRER';
    startBtn.classList.remove('cancel');
    disableSelectors(false);
    updateTimerDisplay();
  }

  async function finishTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    isRunning = false;
    releaseScreen();
    timerContainer.classList.remove('running');
    timerContainer.classList.add('finished');
    startText.textContent = 'DÉMARRER';
    startBtn.classList.remove('cancel');
    timerLabel.textContent = 'Repos terminé !';
    timerDisplay.textContent = '0:00';
    setRingProgress(0);
    disableSelectors(false);
    if (!NativeTimer.available) { // on Android the alarm notification rings and vibrates
      navigator.vibrate?.([200, 100, 200]); // not on iOS: Safari has no vibration
      await playDoubleBeep();
    }
    setTimeout(() => {
      timerContainer.classList.remove('finished');
      updateTimerDisplay();
    }, 3000);
  }

  function disableSelectors(disabled) {
    rpeBtns.forEach(b => b.disabled = disabled);
    feelingBtns.forEach(b => b.disabled = disabled);
    // ±15 s stays usable during the rest: it then moves the end of the running timer
    timeAdjuster.classList.toggle('visible', selectedRestTime > 0 || isRunning);
  }

  // ---- Settings / Personalization ----
  function openSettingsPanel() { settingsPanel.classList.add('open'); }
  function closeSettingsPanel() { settingsPanel.classList.remove('open'); }

  function applyTheme(theme) {
    document.body.setAttribute('data-theme', theme);
    themeGrid.querySelectorAll('.theme-swatch').forEach(s =>
      s.classList.toggle('active', s.dataset.theme === theme)
    );
    savePrefs();
  }

  function applyPosition(pos) {
    app.className = 'app';
    app.classList.add(`align-${pos}`);
    positionGrid.querySelectorAll('.pos-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.pos === pos)
    );
    savePrefs();
  }

  function applyBgImage(dataUrl) {
    if (dataUrl) {
      bgLayer.style.backgroundImage = `url(${dataUrl})`;
      document.body.classList.add('has-bg-image');
      removeBg.classList.add('visible');
    } else {
      bgLayer.style.backgroundImage = '';
      document.body.classList.remove('has-bg-image');
      removeBg.classList.remove('visible');
    }
  }

  function handleBgUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      applyBgImage(ev.target.result);
      saveBgImage(ev.target.result);
    };
    reader.readAsDataURL(file);
  }

  function removeBgImage() {
    applyBgImage(null);
    saveBgImage(null);
    bgUpload.value = '';
  }

  // ---- Persistence ----
  const PREFS_KEY = 'muscle-timer-prefs';
  const BG_KEY = 'muscle-timer-bg';

  function savePrefs() {
    const prefs = {
      theme: document.body.getAttribute('data-theme') || 'night',
      position: getCurrentPosition()
    };
    Store.set(PREFS_KEY, prefs);
  }

  function saveBgImage(dataUrl) {
    if (dataUrl) Store.set(BG_KEY, dataUrl);
    else Store.remove(BG_KEY);
  }

  function loadPrefs() {
    try {
      const prefs = Store.get(PREFS_KEY);
      if (prefs) {
        if (prefs.theme) applyTheme(prefs.theme);
        if (prefs.position) applyPosition(prefs.position);
      }
      const bgData = Store.get(BG_KEY);
      if (bgData) applyBgImage(bgData);
    } catch (e) { }
  }

  function getCurrentPosition() {
    if (app.classList.contains('align-top')) return 'top';
    if (app.classList.contains('align-bottom')) return 'bottom';
    return 'center';
  }

  // ---- Event bindings ----
  // Tab nav
  bottomNav.addEventListener('click', (e) => {
    const tab = e.target.closest('.nav-tab');
    if (tab) switchTab(tab.dataset.tab);
  });

  // Timer
  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => { if (!isRunning) switchMode(btn.dataset.mode); });
  });
  rpeBtns.forEach(btn => {
    btn.addEventListener('click', () => { if (!isRunning) selectRPE(btn.dataset.rpe); });
  });
  feelingBtns.forEach(btn => {
    btn.addEventListener('click', () => { if (!isRunning) selectFeeling(btn.dataset.feeling); });
  });
  adjMinus.addEventListener('click', () => adjustTime(-15));
  adjPlus.addEventListener('click', () => adjustTime(15));
  startBtn.addEventListener('click', startTimer);

  // Settings
  openSettings.addEventListener('click', openSettingsPanel);
  closeSettings.addEventListener('click', closeSettingsPanel);
  settingsPanel.addEventListener('click', (e) => { if (e.target === settingsPanel) closeSettingsPanel(); });
  themeGrid.addEventListener('click', (e) => {
    const swatch = e.target.closest('.theme-swatch');
    if (swatch) applyTheme(swatch.dataset.theme);
  });
  positionGrid.addEventListener('click', (e) => {
    const posBtn = e.target.closest('.pos-btn');
    if (posBtn) applyPosition(posBtn.dataset.pos);
  });
  bgUpload.addEventListener('change', handleBgUpload);
  removeBg.addEventListener('click', removeBgImage);

  // ---- Free Timer ----
  function setFreeRingProgress(fraction) {
    const offset = FREE_CIRCUMFERENCE * (1 - fraction);
    freeRingProgress.style.strokeDashoffset = offset;
  }

  function startFreeTimer() {
    if (freeTimerRunning) { cancelFreeTimer(); return; }
    const mins = Math.max(0, parseInt(freeMinInput.value) || 0);
    const secs = Math.max(0, Math.min(59, parseInt(freeSecInput.value) || 0));
    const total = mins * 60 + secs;
    if (total <= 0) { freeMinInput.focus(); return; }
    getAudioContext();
    freeTimerTotal = total;
    freeTimerEndAt = Date.now() + total * 1000;
    enterFreeRunning();
    NativeTimer.start('free', freeTimerEndAt, total, 'Timer libre');
  }

  function enterFreeRunning() {
    freeTimerRunning = true;
    keepScreenOn();
    freeTimerRingWrap.classList.add('running');
    freeTimerRingWrap.classList.remove('finished');
    freeStartBtn.textContent = '■ STOP';
    freeStartBtn.classList.add('cancel');
    freeTimerInputs.style.opacity = '0.4';
    freeTimerInputs.style.pointerEvents = 'none';
    clearInterval(freeTimerInterval);
    freeTimerInterval = setInterval(tickFreeTimer, 250);
    tickFreeTimer();
  }

  function tickFreeTimer() {
    freeTimerRemaining = Math.max(0, Math.ceil((freeTimerEndAt - Date.now()) / 1000));
    if (freeTimerRemaining <= 0) { finishFreeTimer(); return; }
    freeTimerDisplay.textContent = formatTime(freeTimerRemaining);
    setFreeRingProgress(freeTimerRemaining / freeTimerTotal);
  }

  function cancelFreeTimer() {
    NativeTimer.stop('free');
    clearInterval(freeTimerInterval);
    freeTimerInterval = null;
    freeTimerRunning = false;
    releaseScreen();
    freeTimerRingWrap.classList.remove('running', 'finished');
    freeStartBtn.textContent = '▶ START';
    freeStartBtn.classList.remove('cancel');
    freeTimerInputs.style.opacity = '';
    freeTimerInputs.style.pointerEvents = '';
    freeTimerDisplay.textContent = '--:--';
    setFreeRingProgress(0);
  }

  async function finishFreeTimer() {
    clearInterval(freeTimerInterval);
    freeTimerInterval = null;
    freeTimerRunning = false;
    releaseScreen();
    freeTimerRingWrap.classList.remove('running');
    freeTimerRingWrap.classList.add('finished');
    freeStartBtn.textContent = '▶ START';
    freeStartBtn.classList.remove('cancel');
    freeTimerInputs.style.opacity = '';
    freeTimerInputs.style.pointerEvents = '';
    freeTimerDisplay.textContent = '0:00';
    setFreeRingProgress(0);
    if (!NativeTimer.available) {
      navigator.vibrate?.([200, 100, 200]);
      await playDoubleBeep();
    }
    setTimeout(() => {
      freeTimerRingWrap.classList.remove('finished');
      freeTimerDisplay.textContent = '--:--';
    }, 3000);
  }

  freeStartBtn.addEventListener('click', startFreeTimer);

  // ---- Native timer sync ----
  // The native side is the truth while the app is in the background: the alarm may have rung, or the
  // notification buttons may have stopped / moved the timer. Re-read it whenever we may be out of date.
  async function syncTimers() {
    if (!NativeTimer.available) return;
    const [rest, free] = await Promise.all([NativeTimer.getState('rest'), NativeTimer.getState('free')]);
    if (rest.endAt) {
      timerEndAt = rest.endAt;
      timerTotal = rest.total;
      if (!isRunning) enterRunning(); // app was killed during the rest: pick it up again
    } else if (isRunning) {
      if (Date.now() >= timerEndAt - 1000) finishTimer(); else cancelTimer();
    }
    if (free.endAt) {
      freeTimerEndAt = free.endAt;
      freeTimerTotal = free.total;
      if (!freeTimerRunning) enterFreeRunning();
    } else if (freeTimerRunning) {
      if (Date.now() >= freeTimerEndAt - 1000) finishFreeTimer(); else cancelFreeTimer();
    }
  }
  NativeTimer.onChange(() => syncTimers().catch(e => console.error('[RestTimer] sync', e)));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (isRunning || freeTimerRunning) keepScreenOn(); // the browser drops the lock when the page is hidden
    syncTimers().catch(e => console.error('[RestTimer] sync', e));
  });

  // ---- The phone's "back" closes the open window instead of leaving the app ----
  const sheets = [...document.querySelectorAll('.modal-overlay, .settings-panel')];
  const anySheetOpen = () => sheets.some(s => s.classList.contains('open'));
  let sheetEntry = false, leavingEntry = false;
  function addSheetEntry() {
    history.pushState({ sheet: true }, '');
    sheetEntry = true;
  }
  const sheetWatcher = new MutationObserver(() => {
    if (leavingEntry || anySheetOpen() === sheetEntry) return;
    if (!sheetEntry) { addSheetEntry(); return; }
    sheetEntry = false; // closed by its button: take our history entry back
    leavingEntry = true;
    history.back();
  });
  sheets.forEach(s => sheetWatcher.observe(s, { attributes: true, attributeFilter: ['class'] }));
  window.addEventListener('popstate', () => {
    if (leavingEntry) {
      leavingEntry = false;
      if (anySheetOpen()) addSheetEntry(); // another one opened meanwhile
      return;
    }
    sheetEntry = false;
    sheets.forEach(s => s.classList.remove('open'));
  });

  // ---- Toast notifications ----
  function showToast(message, type, action) {
    type = type || 'info';
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    toast.textContent = message;
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { toast.remove(); action.run(); });
      toast.appendChild(btn);
    }
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add('show'));
    });
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, action ? 6000 : 3500);
  }
  // Expose globally so session.js and progress.js can use it
  window.showToast = showToast;

  // ---- Export / Import data ----
  const STORAGE_KEY_PRESETS  = 'muscle-timer-presets';

  async function exportData() {
    try {
      const data = {
        version: '3.2',
        exportedAt: new Date().toISOString(),
        sessions: Store.getSessions(),
        weights:  Store.getWeights(),
        presets:  Store.get(STORAGE_KEY_PRESETS) || [],
        prefs:    Store.get(PREFS_KEY)           || {}
      };
      const json = JSON.stringify(data, null, 2);
      const fileName = 'muscletimer-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      if (Store.isNative()) {
        // <a download> does nothing in the Android WebView: write a file and open the share sheet
        const Filesystem = Capacitor.registerPlugin('Filesystem');
        const Share = Capacitor.registerPlugin('Share');
        const res = await Filesystem.writeFile({ path: fileName, data: json, directory: 'CACHE', encoding: 'utf8' });
        await Share.share({ title: fileName, url: res.uri });
        return;
      }
      const blob = new Blob([json], { type: 'application/json' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Données exportées !', 'success');
    } catch (e) {
      if (/cancel/i.test(String(e && e.message))) return; // user closed the share sheet
      console.error('[Export]', e);
      showToast('Erreur lors de l\'export : ' + (e && e.message || e), 'error');
    }
  }

  // "12 séances ajoutées, 30 déjà présentes", then only what is not zero
  function importMessage(docs, presets) {
    const s = n => n > 1 ? 's' : '';
    return `${docs.added} séance${s(docs.added)} ajoutée${s(docs.added)}, ${docs.present} déjà présente${s(docs.present)}`
      + (docs.unreadable ? `, ${docs.unreadable} illisible${s(docs.unreadable)}` : '')
      + (docs.weights ? `, ${docs.weights} pesée${s(docs.weights)} ajoutée${s(docs.weights)}` : '')
      + (presets ? `, ${presets} preset${s(presets)} ajouté${s(presets)}` : '');
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (ev) {
      try {
        const data = JSON.parse(ev.target.result);
        const docs = Store.importDocs(data.sessions, data.weights);
        const presets = SessionManager.importPresets(data.presets);
        if (data.prefs && typeof data.prefs === 'object') {
          Store.set(PREFS_KEY, data.prefs);
        }
        showToast(importMessage(docs, presets), 'success');
        // reload only once every write is on disk
        Store.flush().then(() => setTimeout(() => location.reload(), 3000));
      } catch (err) {
        showToast('Fichier invalide ou corrompu', 'error');
      }
    };
    reader.readAsText(file);
  }

  const exportBtn       = document.getElementById('export-data-btn');
  const importFileInput = document.getElementById('import-data-input');
  if (exportBtn)       exportBtn.addEventListener('click', exportData);
  if (importFileInput) importFileInput.addEventListener('change', function (e) {
    importData(e.target.files[0]);
    e.target.value = '';
  });

  // ---- Init (after the store has loaded) ----
  Store.ready().then(() => {
    loadPrefs();
    setRingProgress(0);
    setFreeRingProgress(0);
    SessionManager.init();
    ProgressManager.init();
    WeightCard.init();
    return syncTimers();
  }).catch((e) => {
    console.error('[Store] load failed', e);
    showToast('Impossible de charger les données : ' + (e && e.message || e), 'error');
  });
  // The account comes last: the app never waits for it. Its scripts are loaded after this one.
  document.addEventListener('DOMContentLoaded', () => Store.ready().then(() => { Follow.init(); Account.init(); }, () => { })); // failure already shown above
})();
