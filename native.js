/* ========================================
   MUSCLE TIMER — Native bridges
   Thin wrappers around the local Capacitor plugins. On the web every call is a no-op,
   so the PWA keeps working unchanged.
   ======================================== */

/**
 * @typedef {'rest' | 'free'} TimerTag
 * @typedef {{ endAt?: number, total?: number, label?: string }} TimerState  empty object = no timer running
 *
 * RestTimer plugin (android/app/src/main/java/com/teambull/muscletimer/timer/RestTimerPlugin.java)
 * @typedef {Object} RestTimerPlugin
 * @property {(o: { tag: TimerTag, endAt: number, total: number, label: string }) => Promise<void>} start
 * @property {(o: { tag: TimerTag }) => Promise<void>} stop
 * @property {(o: { tag: TimerTag, deltaSec: number }) => Promise<TimerState>} adjust
 * @property {(o: { tag: TimerTag }) => Promise<TimerState>} getState
 * @property {(event: 'changed', cb: (e: { tag: TimerTag }) => void) => Promise<{ remove: () => Promise<void> }>} addListener
 */

var NativeTimer = (function () {
    'use strict';

    /** @type {RestTimerPlugin | null} */
    var plugin = Store.isNative() ? Capacitor.registerPlugin('RestTimer') : null;

    function log(e) {
        console.error('[RestTimer]', e);
        // a failed start means no alarm at all: say so instead of failing silently
        if (typeof window.showToast === 'function') window.showToast('Timer natif : ' + (e && e.message || e), 'error');
    }

    return {
        available: !!plugin,
        /** @param {TimerTag} tag @param {number} endAt epoch ms @param {number} total seconds @param {string} label */
        start: function (tag, endAt, total, label) {
            if (plugin) plugin.start({ tag: tag, endAt: endAt, total: total, label: label }).catch(log);
        },
        /** @param {TimerTag} tag */
        stop: function (tag) {
            if (plugin) plugin.stop({ tag: tag }).catch(log);
        },
        /** @param {TimerTag} tag @param {number} deltaSec @returns {Promise<TimerState>} */
        adjust: function (tag, deltaSec) {
            return plugin ? plugin.adjust({ tag: tag, deltaSec: deltaSec }) : Promise.resolve({});
        },
        /** @param {TimerTag} tag @returns {Promise<TimerState>} */
        getState: function (tag) {
            return plugin ? plugin.getState({ tag: tag }) : Promise.resolve({});
        },
        /** @param {(e: { tag: TimerTag }) => void} cb */
        onChange: function (cb) {
            if (plugin) plugin.addListener('changed', cb);
        }
    };
})();
