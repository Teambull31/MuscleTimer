/* ========================================
   MUSCLE TIMER — Motion
   Colour of the recovery, and windows that can be pulled down.
   ======================================== */

const Motion = (function () {
    'use strict';

    // The scale is written once, in style.css: "#1fe97c 0%, … #fe456b 100%"
    function readScale(text) {
        return [...text.matchAll(/#([0-9a-f]{6})\s+(\d+)%/g)].map(([, hex, at]) => ({ at: at / 100, rgb: [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) }));
    }

    // part: 0 when recovered, 1 with five minutes left or more
    function colorAt(scale, part) {
        const p = Math.min(1, Math.max(0, part));
        const i = Math.max(1, scale.findIndex(s => s.at >= p));
        const from = scale[i - 1], to = scale[i], k = (p - from.at) / (to.at - from.at);
        return `rgb(${from.rgb.map((v, c) => Math.round(v + (to.rgb[c] - v) * k)).join(' ')})`;
    }

    // distance and height in px, speed in px/ms, both downwards
    function closes(distance, height, speed) {
        if (distance <= 0 || speed < -0.1) return false;
        return speed > 0.4 || distance > height * 0.25;
    }

    // The window follows the finger from its top; its content keeps scrolling normally
    function pullable(overlay, close) {
        const sheet = overlay.firstElementChild;
        let finger = null, from = 0, y = 0, last = 0, lastAt = 0, speed = 0;

        function release(e) {
            if (e.pointerId !== finger) return;
            finger = null;
            if (e.timeStamp - lastAt > 50) speed = 0; // held still before letting go
            overlay.classList.remove('pulled');
            sheet.style.translate = overlay.style.backgroundColor = '';
            if (e.type === 'pointerup' && closes(y, sheet.offsetHeight, speed)) close();
        }

        sheet.addEventListener('pointerdown', e => {
            if (finger !== null || !e.isPrimary || e.target.closest('button') || !e.target.closest('.modal-handle, .modal-header')) return;
            finger = e.pointerId;
            from = last = e.clientY;
            lastAt = e.timeStamp;
            y = speed = 0;
            sheet.setPointerCapture(finger);
            overlay.classList.add('pulled'); // no transition while it is held
        });
        sheet.addEventListener('pointermove', e => {
            if (e.pointerId !== finger) return;
            y = e.clientY - from;
            if (e.timeStamp > lastAt) speed = (e.clientY - last) / (e.timeStamp - lastAt);
            last = e.clientY;
            lastAt = e.timeStamp;
            sheet.style.translate = `0 ${y > 0 ? y : y / 8}px`; // upwards it resists
            overlay.style.backgroundColor = `rgb(0 0 0 / ${0.6 * (1 - Math.max(0, y) / sheet.offsetHeight)})`;
        });
        sheet.addEventListener('pointerup', release);
        sheet.addEventListener('pointercancel', release);
    }

    return { readScale, colorAt, closes, pullable };
})();
