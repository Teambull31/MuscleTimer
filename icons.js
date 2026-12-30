/* ========================================
   MUSCLE TIMER — Drawings
   Interface icons (Lucide, see vendor/lucide.LICENSE) and the body (our own).
   The shapes are in index.html; here they are only called by name.
   ======================================== */

const Icons = (function () {
    'use strict';

    // zone: shape to light up, side of the body, top and size of the part shown in a small tile
    const ZONES = {
        'Pectoraux': ['chest', 'front', 3],
        'Dos': ['lats', 'back', 3],
        'Lombaires': ['lumbar', 'back', 16],
        'Épaules': ['delts', 'front', 3],
        'Biceps': ['arms', 'front', 9],
        'Triceps': ['arms', 'back', 9],
        'Avant-bras': ['forearms', 'front', 21],
        'Abdos': ['abs', 'front', 12],
        'Quadriceps': ['quads', 'front', 35],
        'Fessiers': ['glutes', 'back', 25],
        'Ischio-jambiers': ['hams', 'back', 35],
        'Mollets': ['calves', 'back', 53, 27],
        'Chevilles': ['ankles', 'front', 61, 20],
        'Jambes': ['quads', 'front', 35] // name used in the history before the legs were split
    };
    const known = zones => zones.filter(z => Object.hasOwn(ZONES, z));
    const body = (zones, side, box, kind) => `<svg class="${kind}" viewBox="${box}" style="${known(zones).map(z => `--${ZONES[z][0]}:var(--lit)`).join(';')}" aria-hidden="true"><use href="#body-${side}" x="-20" width="40" height="80"/></svg>`;

    const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

    // Small tile, framed on the first zone
    function muscle(zones) {
        const first = known(zones)[0];
        if (!first) return `<span class="muscle">${icon('dumbbell')}</span>`;
        const [, side, top, size = 34] = ZONES[first];
        return body(zones, side, `${-size / 2} ${top} ${size} ${size}`, 'muscle');
    }

    // The whole body, front then back
    const figures = zones => ['front', 'back'].map(side => body(zones, side, '-20 0 40 80', 'figure')).join('');

    // Shoulders, forearms and ankles are on both sides; the arm is the biceps in front, the triceps behind
    const zoneOf = (part, side) => {
        const zones = Object.keys(ZONES).filter(z => ZONES[z][0] === part);
        return zones.find(z => ZONES[z][1] === side) || zones[0];
    };

    // Zone under the finger on figures(), or else the nearest one: some are smaller than a fingertip
    function zoneAt({ target, clientX, clientY }) {
        const figure = target.closest('.figure');
        if (!figure) return null;
        const side = figure.querySelector('use').getAttribute('href').replace('#body-', '');
        const shapes = [...document.querySelectorAll(`#half-${side} [class]:not([class="line"])`)];
        const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(figure.getScreenCTM().inverse());
        for (const far of [0, 1.5, 3, 4.5]) {
            for (let turn = 0; turn < 8; turn++) {
                const angle = turn * Math.PI / 4;
                // half of the body is drawn, the other half is its mirror
                const at = new DOMPoint(Math.abs(x + far * Math.cos(angle)), y + far * Math.sin(angle));
                const shape = shapes.find(s => s.isPointInFill(at));
                if (shape) return zoneOf(shape.classList[0], side);
            }
        }
        return null;
    }

    return { icon, muscle, figures, zoneOf, zoneAt };
})();
