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

  // What each RPE means, shown in the dial
  const RPE_TEXT = {
    '6': '4 reps ou plus en réserve', '7': '3 reps en réserve', '7.5': '2 à 3 reps en réserve', '8': '2 reps en réserve',
    '8.5': '1 à 2 reps en réserve', '9': '1 rep en réserve', '9.5': '0 à 1 rep en réserve', '10': 'Aucune rep en réserve'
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
  let effortText = '';     // what was chosen, in words

  // Free timer state
  let freeTimerInterval = null;
  let freeTimerRemaining = 0;
  let freeTimerTotal = 0;
  let freeTimerEndAt = 0;
  let freeTimerRunning = false;

  // ---- DOM refs ----
  const app = document.getElementById('app');
  const scene = document.getElementById('scene');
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
  const timeAdjuster = document.getElementById('time-adjuster');
  const adjMinus = document.getElementById('adj-minus');
  const adjPlus = document.getElementById('adj-plus');
  const startBtn = document.getElementById('start-btn');
  const startText = document.getElementById('start-text');

  // Free timer DOM refs
  const freeRingProgress = document.getElementById('free-ring-progress');
  const freeTimerDisplay = document.getElementById('free-timer-display');
  const freeTimerCard = document.getElementById('free-timer-card');
  const freeStartBtn = document.getElementById('free-start-btn');
  const freeMinInput = document.getElementById('free-min');
  const freeSecInput = document.getElementById('free-sec');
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
  const timerTab = document.querySelector('.nav-tab[data-tab="timer"]');
  const navTime = document.getElementById('nav-time');

  // ---- Utility ----
  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  // ---- Recovery: one colour for the dial, the keys, the navigation and the light of the gym ----
  const DIAL = 300; // seconds in a full turn
  const scale = Motion.readScale(getComputedStyle(document.documentElement).getPropertyValue('--scale'));
  const light = Motion.readScale(getComputedStyle(document.documentElement).getPropertyValue('--light'));
  const recoveryColor = seconds => Motion.colorAt(scale, seconds / DIAL);
  let litAt = 0;

  function showRecovery(seconds) {
    const color = seconds > 0 ? recoveryColor(seconds) : ''; // empty: back to the colour of the theme
    timerContainer.classList.toggle('set', seconds > 0);
    timerContainer.style.setProperty('--t', Math.min(1, seconds / DIAL));
    app.style.setProperty('--effort', color);
    timerTab.style.setProperty('--effort', color);
    // the light fills the screen: repainting it four times a second would drain the battery
    if (isRunning && Date.now() - litAt < 5000) return;
    litAt = Date.now();
    document.body.style.setProperty('--glow', color && Motion.colorAt(light, seconds / DIAL));
  }

  // 'ready' at the end of a rest, 'record' for a personal record
  function flashScene(kind) { scene.className = 'scene ' + kind; }
  scene.addEventListener('animationend', () => { scene.className = 'scene'; });

  // Each key shows the rest it gives, and the colour it starts with
  [...rpeBtns, ...feelingBtns].forEach(btn => {
    const seconds = RPE_MAP[btn.dataset.rpe] || FEELING_MAP[btn.dataset.feeling];
    const time = document.createElement('small');
    time.textContent = formatTime(seconds);
    btn.append(time);
    btn.style.setProperty('--c', recoveryColor(seconds));
  });

  // ---- The same keys under the last set logged: one tap says how hard it was and starts its rest ----
  const restKeys = document.createElement('div');
  let restAsked = false; // the last set has not had its rest yet
  let restFolding;
  restKeys.className = 'rest-keys';
  restKeys.hidden = true;
  restKeys.setAttribute('role', 'group');
  restKeys.setAttribute('aria-label', 'Effort de la dernière série');
  restKeys.append(document.createElement('p'), rpeSelector.cloneNode(true), feelingSelector.cloneNode(true));
  restKeys.querySelectorAll('[id]').forEach(grid => grid.removeAttribute('id'));

  function drawRestKeys() {
    const keys = [...rpeBtns, ...feelingBtns], [hint, rpe, feeling] = restKeys.children;
    hint.textContent = restAsked ? 'Choisis ton effort, le repos démarre' : 'Repos en cours';
    rpe.classList.toggle('visible', currentMode === 'rpe');
    feeling.classList.toggle('visible', currentMode === 'feeling');
    restKeys.querySelectorAll('button').forEach((btn, i) => btn.classList.toggle('selected', !restAsked && keys[i].classList.contains('selected')));
  }

  function askEffort() {
    restFolding?.cancel(); // the rest before has just ended
    restAsked = true;
    restKeys.hidden = false;
    drawRestKeys();
  }

  restKeys.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    isRunning = false; // another key during the rest: it starts again with this one
    if (btn.dataset.rpe) selectRPE(btn.dataset.rpe); else selectFeeling(btn.dataset.feeling);
    startTimer();
  });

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
  const scrolls = {}; // where each tab was left
  function switchTab(tabName) {
    const from = document.querySelector('.nav-tab.active').dataset.tab;
    if (from === tabName) { window.scrollTo(0, 0); return; }
    scrolls[from] = window.scrollY;
    navTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    tabContents.forEach(tc => tc.classList.toggle('active', tc.id === `tab-${tabName}`));

    if (tabName === 'session') {
      document.getElementById('session-day').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    }
    // Notify progress tab when activated
    if (tabName === 'progress') {
      ProgressManager.onTabActivated();
    }
    window.scrollTo({ top: scrolls[tabName] || 0, behavior: 'instant' });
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
    drawRestKeys();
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
    effortText = RPE_TEXT[rpe];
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
    effortText = feelingLabel ? feelingLabel.textContent : feeling;
    restLabel = 'Repos · ' + effortText;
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
    timerDisplay.textContent = formatTime(selectedRestTime);
    timerLabel.textContent = selectedRestTime > 0 ? effortText : 'Choisis ton effort';
    showRecovery(selectedRestTime);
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
    restAsked = false;
    drawRestKeys();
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
    timerLabel.textContent = 'Repos en cours';
    timerTab.classList.add('running');
    startText.textContent = 'Annuler';
    startBtn.classList.add('cancel');
    disableSelectors(true);
    clearInterval(timerInterval);
    timerInterval = setInterval(tickTimer, 250);
    tickTimer();
  }

  function tickTimer() {
    const left = Math.max(0, timerEndAt - Date.now()) / 1000;
    timerRemaining = Math.ceil(left);
    if (timerRemaining <= 0) { finishTimer(); return; }
    timerDisplay.textContent = navTime.textContent = formatTime(timerRemaining);
    timerContainer.classList.toggle('last', timerRemaining <= 3);
    showRecovery(left);
  }

  function showStopped() {
    timerContainer.classList.remove('running', 'last');
    timerTab.classList.remove('running');
    navTime.textContent = 'Timer'; // it showed the time left
    startText.textContent = 'Démarrer';
    startBtn.classList.remove('cancel');
    disableSelectors(false);
    if (!restAsked && !restKeys.hidden) restFolding = Motion.slide(restKeys, true, () => { restKeys.hidden = true; });
  }

  function cancelTimer() {
    NativeTimer.stop('rest');
    clearInterval(timerInterval);
    timerInterval = null;
    isRunning = false;
    releaseScreen();
    showStopped();
    updateTimerDisplay();
  }

  async function finishTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    isRunning = false;
    releaseScreen();
    showStopped();
    timerContainer.classList.add('finished');
    timerLabel.textContent = 'C\'est reparti !';
    timerDisplay.textContent = '0:00';
    showRecovery(0);
    flashScene('ready');
    if (!timerTab.classList.contains('active')) showToast('C\'est reparti !', 'success'); // in its own tab the dial says it
    if (!NativeTimer.available) { // on Android the alarm notification rings and vibrates
      navigator.vibrate?.([200, 100, 200]); // not on iOS: Safari has no vibration
      await playDoubleBeep();
    }
    setTimeout(() => {
      if (isRunning) return; // the next rest has already started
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
    // the bar of the phone, above the app
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.body).getPropertyValue('--bg-primary').trim();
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
    if (!swatch) return;
    applyTheme(swatch.dataset.theme);
    ProgressManager.redraw(); // the curves are painted in the colour of the theme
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
    freeTimerCard.classList.add('running');
    freeTimerCard.classList.remove('finished');
    freeStartBtn.textContent = 'Arrêter';
    freeStartBtn.classList.add('cancel');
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
    freeTimerCard.classList.remove('running');
    freeStartBtn.textContent = 'Lancer';
    freeStartBtn.classList.remove('cancel');
    setFreeRingProgress(0);
  }

  async function finishFreeTimer() {
    clearInterval(freeTimerInterval);
    freeTimerInterval = null;
    freeTimerRunning = false;
    releaseScreen();
    freeTimerCard.classList.remove('running');
    freeTimerCard.classList.add('finished');
    freeStartBtn.textContent = 'Lancer';
    freeStartBtn.classList.remove('cancel');
    freeTimerDisplay.textContent = '0:00';
    setFreeRingProgress(0);
    if (!NativeTimer.available) {
      navigator.vibrate?.([200, 100, 200]);
      await playDoubleBeep();
    }
    setTimeout(() => {
      if (freeTimerRunning) return;
      freeTimerCard.classList.remove('finished');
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

  // ---- Windows: pulled down, closed by Escape, and the page behind cannot be reached ----
  const appWrapper = document.getElementById('app-wrapper');
  const sheets = [...document.querySelectorAll('.modal-overlay')];
  const closeSheets = () => sheets.forEach(s => s.classList.remove('open'));
  sheets.forEach(s => {
    s.firstElementChild.tabIndex = -1; // receives the focus when it opens
    Motion.pullable(s, () => s.classList.remove('open'));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });
  let opener = null;
  function holdPage() {
    const open = sheets.find(s => s.classList.contains('open'));
    if (!!open === appWrapper.inert) return;
    if (open) opener = document.activeElement;
    appWrapper.inert = !!open;
    (open ? open.firstElementChild : opener).focus({ preventScroll: true });
  }

  // ---- The phone's "back" closes the open window instead of leaving the app ----
  const anySheetOpen = () => sheets.some(s => s.classList.contains('open'));
  let sheetEntry = false, leavingEntry = false;
  function addSheetEntry() {
    history.pushState({ sheet: true }, '');
    sheetEntry = true;
  }
  const sheetWatcher = new MutationObserver(() => {
    holdPage();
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
    closeSheets();
  });

  // ---- Toast notifications ----
  const toasts = document.getElementById('toasts'); // there from the start: a screen reader reads what enters it
  const TOAST_ICONS = { success: 'check', error: 'error', info: 'info', warning: 'warning', record: 'trophy' };
  function showToast(message, type, action) {
    type = type || 'info';
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    toast.innerHTML = Icons.icon(TOAST_ICONS[type]);
    toast.append(message);
    if (type === 'record') flashScene('record');
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { toast.remove(); action.run(); });
      toast.appendChild(btn);
    }
    toasts.replaceChildren(toast);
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
    updateTimerDisplay();
    setFreeRingProgress(0);
    SessionManager.init({ keys: restKeys, ask: askEffort });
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
