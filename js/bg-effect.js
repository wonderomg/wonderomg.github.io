/* eslint-disable node/no-unsupported-features/node-builtins */
(function() {
    const STORAGE_KEY = 'icarus-bg-effect';
    const MODES = ['letter', 'evervault', 'off'];
    const MODE_META = {
        letter: {
            icon: 'fas fa-font',
            title: '背景：字母磁吸点阵（点击切换 Evervault 探照码）'
        },
        evervault: {
            icon: 'fas fa-magic',
            title: '背景：Evervault 探照码（点击关闭背景）'
        },
        off: {
            icon: 'fas fa-eye-slash',
            title: '背景：已关闭（点击开启字母磁吸点阵）'
        }
    };

    const LETTER_CHARS = 'WONDEROMG01{}[]<>/+-*=.:AI'.split('');
    const HEX_CHARS = '0123456789abcdefABCDEF{}<>/:_'.split('');

    const canvas = document.getElementById('bg-effect-canvas');
    if (!canvas || !canvas.getContext) {
        return;
    }

    const isTouchOnly = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = canvas.getContext('2d', { alpha: true });
    const offCanvas = document.createElement('canvas');
    const offCtx = offCanvas.getContext('2d', { alpha: true });

    let W = 0;
    let H = 0;
    let dpr = 1;
    let mode = 'off';
    let rafId = 0;
    let frameTick = 0;
    let resizeTimer = null;

    // Shared mouse state
    let mouseX = -9999;
    let mouseY = -9999;
    let mouseActive = false;
    let lastMoveTime = 0;

    // Evervault state (dirty-rect + spotlight fade)
    const EV_GX = 18;
    const EV_GY = 20;
    const EV_RADIUS = 165;
    let evCols = 0;
    let evRows = 0;
    let evChars = [];
    let evAlpha = 0;
    let prevSpot = null;

    // Letter Matrix state (indexed activeSet + offscreen base)
    const LT_GAP = 30;
    const LT_RADIUS = 135;
    let ltCols = 0;
    let ltRows = 0;
    let ltCells = [];
    let ltActive = new Set();
    let ltWaves = [];

    function isDark() {
        return document.documentElement.getAttribute('data-theme') === 'dark';
    }

    function getBaseBgColor() {
        return isDark() ? '#0f1117' : '#f7f7f7';
    }

    function getConfiguredDefault() {
        const cfg = window.IcarusThemeSettings && window.IcarusThemeSettings.backgroundEffect;
        return MODES.indexOf(cfg) !== -1 ? cfg : 'letter';
    }

    function resolveInitialMode() {
        if (isTouchOnly) {
            return 'off';
        }
        try {
            const saved = window.localStorage.getItem(STORAGE_KEY);
            if (MODES.indexOf(saved) !== -1) {
                return saved;
            }
        } catch (e) {
            // ignore storage error
        }
        if (prefersReduced) {
            return 'off';
        }
        return getConfiguredDefault();
    }

    function updateToggleButton() {
        const btn = document.getElementById('bg-effect-toggle');
        if (!btn) {
            return;
        }
        if (isTouchOnly) {
            btn.style.display = 'none';
            return;
        }
        const meta = MODE_META[mode] || MODE_META.off;
        const icon = btn.querySelector('i');
        if (icon) {
            icon.className = meta.icon;
        }
        btn.setAttribute('title', meta.title);
        btn.setAttribute('aria-label', meta.title);
        btn.classList.toggle('is-bg-active', mode !== 'off');
    }

    function stopLoop() {
        if (rafId) {
            window.cancelAnimationFrame(rafId);
            rafId = 0;
        }
    }

    function startLoop() {
        if (!rafId && mode !== 'off' && !document.hidden) {
            rafId = window.requestAnimationFrame(tick);
        }
    }

    function buildEvervaultBase() {
        evCols = Math.ceil(W / EV_GX) + 1;
        evRows = Math.ceil(H / EV_GY) + 1;
        const total = evCols * evRows;
        if (evChars.length !== total) {
            evChars = new Array(total);
            for (let i = 0; i < total; i++) {
                evChars[i] = HEX_CHARS[(i * 7 + (i % 13)) % HEX_CHARS.length];
            }
        }
        offCtx.clearRect(0, 0, W, H);
        offCtx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        offCtx.textAlign = 'center';
        offCtx.textBaseline = 'middle';
        offCtx.fillStyle = isDark() ? 'rgba(148, 163, 184, 0.055)' : 'rgba(100, 116, 139, 0.065)';
        for (let r = 0; r < evRows; r++) {
            const y = r * EV_GY + EV_GY * 0.5;
            for (let c = 0; c < evCols; c++) {
                const x = c * EV_GX + EV_GX * 0.5;
                offCtx.fillText(evChars[r * evCols + c], x, y);
            }
        }
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(offCanvas, 0, 0, W, H);
        prevSpot = null;
    }

    function buildLetterBase() {
        ltCols = Math.ceil(W / LT_GAP) + 1;
        ltRows = Math.ceil(H / LT_GAP) + 1;
        const total = ltCols * ltRows;
        ltCells = new Array(total);
        ltActive.clear();
        ltWaves = [];

        offCtx.clearRect(0, 0, W, H);
        offCtx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        offCtx.textAlign = 'center';
        offCtx.textBaseline = 'middle';
        offCtx.fillStyle = isDark() ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.18)';

        for (let r = 0; r < ltRows; r++) {
            const y = r * LT_GAP + LT_GAP * 0.5;
            for (let c = 0; c < ltCols; c++) {
                const x = c * LT_GAP + LT_GAP * 0.5;
                const ch = LETTER_CHARS[(r * 7 + c * 3) % LETTER_CHARS.length];
                ltCells[r * ltCols + c] = { x, y, ox: 0, oy: 0, glow: 0, ch, baseCh: ch };
                offCtx.fillText(ch, x, y);
            }
        }
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(offCanvas, 0, 0, W, H);
    }

    function resizeAndRebuild() {
        if (mode === 'off') {
            stopLoop();
            ctx.clearRect(0, 0, W, H);
            return;
        }
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        W = window.innerWidth;
        H = window.innerHeight;
        const pw = Math.round(W * dpr);
        const ph = Math.round(H * dpr);
        canvas.width = pw;
        canvas.height = ph;
        offCanvas.width = pw;
        offCanvas.height = ph;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        if (mode === 'evervault') {
            buildEvervaultBase();
        } else if (mode === 'letter') {
            buildLetterBase();
        }
    }

    function restoreRect(rx, ry, rw, rh) {
        const x0 = Math.max(0, Math.floor(rx));
        const y0 = Math.max(0, Math.floor(ry));
        const x1 = Math.min(W, Math.ceil(rx + rw));
        const y1 = Math.min(H, Math.ceil(ry + rh));
        const w = x1 - x0;
        const h = y1 - y0;
        if (w <= 0 || h <= 0) {
            return;
        }
        ctx.clearRect(x0, y0, w, h);
        ctx.drawImage(offCanvas, x0 * dpr, y0 * dpr, w * dpr, h * dpr, x0, y0, w, h);
    }

    function stepEvervault(now) {
        const idleMs = now - lastMoveTime;
        const targetAlpha = (mouseActive && idleMs < 650) ? 1 : 0;
        evAlpha += (targetAlpha - evAlpha) * (targetAlpha > evAlpha ? 0.25 : 0.12);

        // Restore previous dirty spotlight region from cached offscreen base (O(1) GPU blit)
        if (prevSpot) {
            restoreRect(prevSpot.x - prevSpot.r, prevSpot.y - prevSpot.r, prevSpot.r * 2, prevSpot.r * 2);
            prevSpot = null;
        }

        if (evAlpha < 0.015) {
            evAlpha = 0;
            return false; // Go to 0% CPU idle sleep
        }

        const r = EV_RADIUS;
        const pad = 12;
        const dark = isDark();

        ctx.save();
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, r, 0, Math.PI * 2);
        ctx.clip();

        // Soft radial spotlight aura
        const grad = ctx.createRadialGradient(mouseX, mouseY, 6, mouseX, mouseY, r);
        if (dark) {
            grad.addColorStop(0, `rgba(56, 189, 248, ${(0.22 * evAlpha).toFixed(3)})`);
            grad.addColorStop(0.55, `rgba(139, 92, 246, ${(0.10 * evAlpha).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
            grad.addColorStop(0, `rgba(37, 99, 235, ${(0.15 * evAlpha).toFixed(3)})`);
            grad.addColorStop(0.55, `rgba(14, 165, 233, ${(0.07 * evAlpha).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(mouseX - r, mouseY - r, r * 2, r * 2);

        // Draw ONLY characters inside the spotlight bounding box (O(spotlight), ~90 cells)
        const cMin = Math.max(0, Math.floor((mouseX - r) / EV_GX));
        const cMax = Math.min(evCols - 1, Math.ceil((mouseX + r) / EV_GX));
        const rMin = Math.max(0, Math.floor((mouseY - r) / EV_GY));
        const rMax = Math.min(evRows - 1, Math.ceil((mouseY + r) / EV_GY));

        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const scrambleTick = (frameTick % 4 === 0) && (idleMs < 180);
        for (let row = rMin; row <= rMax; row++) {
            const cy = row * EV_GY + EV_GY * 0.5;
            const dy = cy - mouseY;
            for (let col = cMin; col <= cMax; col++) {
                const cx = col * EV_GX + EV_GX * 0.5;
                const dx = cx - mouseX;
                const dist = Math.hypot(dx, dy);
                if (dist >= r) {
                    continue;
                }
                const k = Math.pow(1 - dist / r, 1.35) * evAlpha;
                const idx = row * evCols + col;
                if (scrambleTick && Math.random() < k * 0.28) {
                    evChars[idx] = HEX_CHARS[Math.floor(Math.random() * HEX_CHARS.length)];
                }
                ctx.fillStyle = dark
                    ? `rgba(125, 211, 252, ${(k * 0.85).toFixed(3)})`
                    : `rgba(37, 99, 235, ${(k * 0.72).toFixed(3)})`;
                ctx.fillText(evChars[idx], cx, cy);
            }
        }
        ctx.restore();

        prevSpot = { x: mouseX, y: mouseY, r: r + pad };
        // Keep running while actively moving or fading out; sleep once steady/idle
        return true;
    }

    function activateLetterNeighbors(cx, cy, rad) {
        const cMin = Math.max(0, Math.floor((cx - rad) / LT_GAP));
        const cMax = Math.min(ltCols - 1, Math.ceil((cx + rad) / LT_GAP));
        const rMin = Math.max(0, Math.floor((cy - rad) / LT_GAP));
        const rMax = Math.min(ltRows - 1, Math.ceil((cy + rad) / LT_GAP));
        for (let row = rMin; row <= rMax; row++) {
            for (let col = cMin; col <= cMax; col++) {
                ltActive.add(row * ltCols + col);
            }
        }
    }

    function stepLetterMatrix() {
        if (mouseActive) {
            activateLetterNeighbors(mouseX, mouseY, LT_RADIUS);
        }
        for (let i = ltWaves.length - 1; i >= 0; i--) {
            const w = ltWaves[i];
            w.r += 7;
            if (w.r > w.maxR) {
                ltWaves.splice(i, 1);
            } else {
                activateLetterNeighbors(w.x, w.y, w.r + 32);
            }
        }

        // Single GPU copy of static base canvas
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(offCanvas, 0, 0, W, H);

        if (ltActive.size === 0 && ltWaves.length === 0) {
            return false; // 0% CPU sleep!
        }

        const dark = isDark();
        const bgColor = getBaseBgColor();
        const stillActive = [];

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ltActive.forEach(idx => {
            const cell = ltCells[idx];
            if (!cell) {
                return;
            }
            let targetOx = 0;
            let targetOy = 0;
            let targetGlow = 0;

            if (mouseActive) {
                const dx = cell.x - mouseX;
                const dy = cell.y - mouseY;
                const dist = Math.hypot(dx, dy);
                if (dist < LT_RADIUS && dist > 0.1) {
                    const k = 1 - dist / LT_RADIUS;
                    const pull = k < 0.62 ? -k * 10 : (k - 0.62) * 14;
                    targetOx = (dx / dist) * pull;
                    targetOy = (dy / dist) * pull;
                    targetGlow = k;
                    if (frameTick % 3 === 0 && Math.random() < k * 0.2) {
                        cell.ch = LETTER_CHARS[Math.floor(Math.random() * LETTER_CHARS.length)];
                    }
                } else if (cell.ch !== cell.baseCh && Math.random() < 0.15) {
                    cell.ch = cell.baseCh;
                }
            } else if (cell.ch !== cell.baseCh && Math.random() < 0.2) {
                cell.ch = cell.baseCh;
            }

            for (let wi = 0; wi < ltWaves.length; wi++) {
                const sw = ltWaves[wi];
                const d = Math.hypot(cell.x - sw.x, cell.y - sw.y);
                const diff = Math.abs(d - sw.r);
                if (diff < 28) {
                    const wk = 1 - diff / 28;
                    targetGlow = Math.max(targetGlow, wk * 0.88);
                    if (d > 1) {
                        targetOx += ((cell.x - sw.x) / d) * wk * 10;
                        targetOy += ((cell.y - sw.y) / d) * wk * 10;
                    }
                    if (Math.random() < 0.3) {
                        cell.ch = LETTER_CHARS[Math.floor(Math.random() * LETTER_CHARS.length)];
                    }
                }
            }

            cell.ox += (targetOx - cell.ox) * 0.22;
            cell.oy += (targetOy - cell.oy) * 0.22;
            cell.glow += (targetGlow - cell.glow) * 0.20;

            const settled = Math.abs(cell.ox) < 0.08 && Math.abs(cell.oy) < 0.08 && cell.glow < 0.015;
            if (settled) {
                cell.ox = 0;
                cell.oy = 0;
                cell.glow = 0;
                cell.ch = cell.baseCh;
                ltActive.delete(idx);
                return;
            }

            stillActive.push(cell);
        });

        // Erase resting glyphs for active cells, then draw them at their displaced glowing positions
        ctx.fillStyle = bgColor;
        for (let i = 0; i < stillActive.length; i++) {
            const c = stillActive[i];
            ctx.fillRect(c.x - 9, c.y - 9, 18, 18);
        }
        for (let i = 0; i < stillActive.length; i++) {
            const c = stillActive[i];
            const size = 11 + c.glow * 4.2;
            ctx.font = (c.glow > 0.3 ? '700 ' : '500 ') + size.toFixed(1) + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
            ctx.fillStyle = dark
                ? `rgba(56, 189, 248, ${(0.22 + c.glow * 0.76).toFixed(3)})`
                : `rgba(37, 99, 235, ${(0.22 + c.glow * 0.68).toFixed(3)})`;
            ctx.fillText(c.ch, c.x + c.ox, c.y + c.oy);
        }

        return ltActive.size > 0 || ltWaves.length > 0;
    }

    function tick(now) {
        rafId = 0;
        if (mode === 'off' || document.hidden) {
            return;
        }
        frameTick++;
        let keepRunning = false;
        if (mode === 'evervault') {
            keepRunning = stepEvervault(now);
        } else if (mode === 'letter') {
            keepRunning = stepLetterMatrix();
        }
        if (keepRunning) {
            rafId = window.requestAnimationFrame(tick);
        }
    }

    function setMode(nextMode, persist) {
        if (MODES.indexOf(nextMode) === -1) {
            return;
        }
        mode = nextMode;
        document.documentElement.setAttribute('data-bg-effect', mode);
        canvas.style.opacity = mode === 'off' ? '0' : '1';
        updateToggleButton();

        if (persist) {
            try {
                window.localStorage.setItem(STORAGE_KEY, mode);
            } catch (e) {
                // ignore storage error
            }
        }

        stopLoop();
        evAlpha = 0;
        prevSpot = null;
        if (mode !== 'off') {
            resizeAndRebuild();
            if (mouseActive) {
                lastMoveTime = performance.now();
                startLoop();
            }
        } else {
            ctx.clearRect(0, 0, W, H);
        }
    }

    function bindEvents() {
        window.addEventListener('mousemove', function(e) {
            if (mode === 'off' || document.hidden) {
                return;
            }
            mouseX = e.clientX;
            mouseY = e.clientY;
            mouseActive = true;
            lastMoveTime = performance.now();
            startLoop();
        }, { passive: true });

        window.addEventListener('mouseout', function(e) {
            if (!e.relatedTarget && !e.toElement) {
                mouseActive = false;
                if (mode !== 'off') {
                    startLoop(); // let spotlight/cells smoothly settle then sleep
                }
            }
        }, { passive: true });

        window.addEventListener('click', function(e) {
            if (mode !== 'letter' || document.hidden) {
                return;
            }
            // Skip wave when clicking interactive links/buttons to keep focus clean
            if (e.target && e.target.closest && e.target.closest('a, button, input, textarea, .lg-outer')) {
                return;
            }
            ltWaves.push({ x: e.clientX, y: e.clientY, r: 8, maxR: 230 });
            startLoop();
        }, { passive: true });

        window.addEventListener('resize', function() {
            if (mode === 'off') {
                return;
            }
            if (resizeTimer) {
                clearTimeout(resizeTimer);
            }
            resizeTimer = setTimeout(resizeAndRebuild, 180);
        }, { passive: true });

        document.addEventListener('visibilitychange', function() {
            if (document.hidden) {
                stopLoop();
            } else if (mode !== 'off' && (evAlpha > 0 || ltActive.size > 0 || ltWaves.length > 0)) {
                startLoop();
            }
        });

        const toggleBtn = document.getElementById('bg-effect-toggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', function(e) {
                e.preventDefault();
                const idx = MODES.indexOf(mode);
                const next = MODES[(idx + 1) % MODES.length];
                setMode(next, true);
            });
        }
    }

    window.icarusBgEffect = {
        getMode: function() { return mode; },
        setMode: setMode,
        syncTheme: function() {
            if (mode !== 'off') {
                resizeAndRebuild();
                if (mouseActive) {
                    lastMoveTime = performance.now();
                    startLoop();
                }
            }
        }
    };

    bindEvents();
    setMode(resolveInitialMode(), false);
}());
