/* eslint-disable node/no-unsupported-features/node-builtins */
(function($, moment, ClipboardJS, config) {
    function createLightGalleryGestures() {
        const isMac = (navigator.userAgentData && navigator.userAgentData.platform)
            ? /macOS|iOS/i.test(navigator.userAgentData.platform)
            : /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

        let isBound = false;
        let lastSwipeTime = 0;
        let gestureBaseScale = 1;
        let swipeOffset = 0;
        let isDragging = false;
        let isSettling = false;
        let isZooming = false;
        let inertiaLockUntil = 0;
        let settleTimer = null;
        let zoomIdleTimer = null;

        function getActiveOuter() {
            const $outer = $('.lg-outer.lg-visible').last();
            return $outer.length ? $outer : null;
        }

        function getActiveLgZoomModule() {
            let zoomMod = null;
            $('.article').each(function() {
                const inst = $(this).data('lightGallery');
                if (inst && inst.lGalleryOn && inst.modules && inst.modules.zoom) {
                    zoomMod = inst.modules.zoom;
                    return false;
                }
            });
            return zoomMod;
        }

        function getCurrentScale($outer) {
            const $img = $outer.find('.lg-item.lg-current .lg-image');
            const attrScale = parseFloat($img.attr('data-scale'));
            if (!isNaN(attrScale) && attrScale > 0) {
                return attrScale;
            }
            const zoomMod = getActiveLgZoomModule();
            if (zoomMod && typeof zoomMod.scale === 'number' && zoomMod.scale > 0) {
                return zoomMod.scale;
            }
            return 1;
        }

        function getWrapTranslation($wrap) {
            if (!$wrap.length) {
                return { x: 0, y: 0 };
            }
            const styleTransform = window.getComputedStyle($wrap[0]).transform;
            if (styleTransform && styleTransform !== 'none') {
                if (typeof DOMMatrix === 'function') {
                    const m = new DOMMatrix(styleTransform);
                    return { x: m.m41 || 0, y: m.m42 || 0 };
                }
                const match = styleTransform.match(/matrix\(([^)]+)\)/);
                if (match) {
                    const parts = match[1].split(',').map(parseFloat);
                    if (parts.length >= 6) {
                        return { x: parts[4] || 0, y: parts[5] || 0 };
                    }
                }
            }
            return { x: 0, y: 0 };
        }

        function applySmoothZoom($outer, targetScale, instant, clientX, clientY) {
            const $current = $outer.find('.lg-item.lg-current');
            const $img = $current.find('.lg-image');
            const $wrap = $current.find('.lg-img-wrap');
            if (!$img.length) {
                return;
            }
            const oldScale = getCurrentScale($outer);
            const clamped = Math.max(1, Math.min(5, targetScale));
            const finalScale = clamped <= 1.015 ? 1 : Number(clamped.toFixed(4));

            isZooming = true;
            if (instant) {
                $outer.addClass('lg-smooth-zooming');
            } else {
                $outer.removeClass('lg-smooth-zooming');
            }

            // Compute cursor-anchored pan adjustment before applying the new scale.
            // LightGallery's .lg-image scales from transform-origin: 0 0 (top-left).
            let nextTx = 0;
            let nextTy = 0;
            if (finalScale > 1 && $wrap.length) {
                const rect = $img[0].getBoundingClientRect();
                const currentT = getWrapTranslation($wrap);
                const focalX = typeof clientX === 'number' ? clientX : window.innerWidth / 2;
                const focalY = typeof clientY === 'number' ? clientY : window.innerHeight / 2;

                const ratio = finalScale / oldScale;
                const dx = focalX - rect.left;
                const dy = focalY - rect.top;

                const baseW = rect.width / oldScale;
                const baseH = rect.height / oldScale;
                const minTx = -(baseW * (finalScale - 1));
                const minTy = -(baseH * (finalScale - 1));

                nextTx = Math.max(minTx, Math.min(0, currentT.x - dx * (ratio - 1)));
                nextTy = Math.max(minTy, Math.min(0, currentT.y - dy * (ratio - 1)));
                nextTx = Number(nextTx.toFixed(2));
                nextTy = Number(nextTy.toFixed(2));
            }

            $img.attr('data-scale', finalScale);
            $img.css('transform', 'scale3d(' + finalScale + ', ' + finalScale + ', 1)');

            if ($wrap.length) {
                $wrap.attr('data-x', nextTx).attr('data-y', nextTy);
                $wrap.css('transform', 'translate3d(' + nextTx + 'px, ' + nextTy + 'px, 0)');
            }

            const zoomMod = getActiveLgZoomModule();
            if (zoomMod) {
                zoomMod.scale = finalScale;
            }

            if (finalScale > 1) {
                $outer.addClass('lg-zoomed');
                $outer.find('#lg-actual-size').removeClass('lg-zoom-in');
            } else {
                $outer.removeClass('lg-zoomed');
                $outer.find('#lg-actual-size').addClass('lg-zoom-in');
            }

            if (zoomIdleTimer) {
                clearTimeout(zoomIdleTimer);
            }
            zoomIdleTimer = setTimeout(() => {
                zoomIdleTimer = null;
                isZooming = false;
                $outer.removeClass('lg-smooth-zooming');
            }, 140);
        }

        function triggerSlide($outer, next) {
            if ($outer.hasClass('lg-zoomed')) {
                return;
            }
            const now = Date.now();
            if (now - lastSwipeTime < 480) {
                return;
            }
            const $btn = $outer.find(next ? '.lg-next' : '.lg-prev');
            if ($btn.length) {
                lastSwipeTime = now;
                $btn.trigger('click');
            }
        }

        function clearPeekClasses($outer) {
            $outer.find('.lg-item').removeClass('lg-trackpad-peek-prev lg-trackpad-peek-next');
        }

        function springBack($outer) {
            isDragging = false;
            isSettling = true;
            const $inner = $outer.find('.lg-inner');
            $inner.css({
                transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                transform: 'translate3d(0, 0, 0)'
            });
            setTimeout(() => {
                $inner.css({ transition: '', transform: '' });
                clearPeekClasses($outer);
                $outer.removeClass('lg-trackpad-dragging');
                swipeOffset = 0;
                isSettling = false;
            }, 245);
        }

        function commitSwipe($outer, goNext) {
            isDragging = false;
            isSettling = true;
            inertiaLockUntil = Date.now() + 520;
            const $inner = $outer.find('.lg-inner');
            const targetX = goNext ? -window.innerWidth : window.innerWidth;
            $inner.css({
                transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                transform: 'translate3d(' + targetX + 'px, 0, 0)'
            });
            setTimeout(() => {
                const prevCurrent = $outer.find('.lg-item.lg-current')[0];
                $outer.addClass('lg-trackpad-snap');

                let finished = false;
                let observer = null;
                let fallbackTimer = null;

                function finishSwap() {
                    if (finished) {
                        return;
                    }
                    finished = true;
                    if (observer) {
                        observer.disconnect();
                        observer = null;
                    }
                    if (fallbackTimer) {
                        clearTimeout(fallbackTimer);
                        fallbackTimer = null;
                    }
                    $inner.css({ transition: '', transform: '' });
                    clearPeekClasses($outer);
                    if ($outer[0]) {
                        void $outer[0].offsetWidth;
                    }
                    window.requestAnimationFrame(() => {
                        $outer.removeClass('lg-trackpad-snap lg-trackpad-dragging');
                        swipeOffset = 0;
                        isSettling = false;
                    });
                }

                // LightGallery 1.6.8 swaps .lg-current inside an internal 50ms timeout;
                // wait for that exact DOM mutation before resetting $inner transform so there is zero flash.
                if ($inner[0] && typeof MutationObserver === 'function') {
                    observer = new MutationObserver(() => {
                        const nowCurrent = $outer.find('.lg-item.lg-current')[0];
                        if (nowCurrent && nowCurrent !== prevCurrent) {
                            finishSwap();
                        }
                    });
                    observer.observe($inner[0], {
                        subtree: true,
                        attributes: true,
                        attributeFilter: ['class']
                    });
                }

                fallbackTimer = setTimeout(finishSwap, 160);

                const $btn = $outer.find(goNext ? '.lg-next' : '.lg-prev');
                if ($btn.length) {
                    $btn.trigger('click');
                } else {
                    finishSwap();
                }
            }, 225);
        }

        function handleTrackpadSwipe($outer, deltaX) {
            if ($outer.hasClass('lg-zoomed') || isSettling || Date.now() < inertiaLockUntil) {
                return;
            }
            const $items = $outer.find('.lg-item');
            const slideCount = $items.length;
            const canSwitch = slideCount > 1;
            const factor = canSwitch ? 1 : 0.25;
            const maxDrag = window.innerWidth * 0.85;

            if (!isDragging) {
                isDragging = true;
                $outer.addClass('lg-trackpad-dragging');
            }

            swipeOffset = Math.max(-maxDrag, Math.min(maxDrag, swipeOffset - deltaX * factor));

            // Explicitly position the target neighbor slide so it always glides in smoothly,
            // including on fresh open and in 2-image galleries.
            const currentIndex = $items.index($items.filter('.lg-current'));
            if (currentIndex >= 0 && slideCount > 1) {
                const nextIdx = (currentIndex + 1) % slideCount;
                const prevIdx = (currentIndex - 1 + slideCount) % slideCount;
                $items.removeClass('lg-trackpad-peek-prev lg-trackpad-peek-next');
                if (swipeOffset < 0) {
                    $items.eq(nextIdx).addClass('lg-trackpad-peek-next');
                } else if (swipeOffset > 0) {
                    $items.eq(prevIdx).addClass('lg-trackpad-peek-prev');
                }
            }

            $outer.find('.lg-inner').css({
                transition: 'none',
                transform: 'translate3d(' + swipeOffset + 'px, 0, 0)'
            });

            if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = null;
            }

            const commitThreshold = Math.min(220, window.innerWidth * 0.24);
            if (canSwitch && Math.abs(swipeOffset) >= commitThreshold) {
                commitSwipe($outer, swipeOffset < 0);
                return;
            }

            settleTimer = setTimeout(() => {
                settleTimer = null;
                const $active = getActiveOuter();
                if (!$active) {
                    swipeOffset = 0;
                    isDragging = false;
                    isSettling = false;
                    return;
                }
                const releaseThreshold = Math.min(72, window.innerWidth * 0.08);
                if (canSwitch && Math.abs(swipeOffset) >= releaseThreshold) {
                    commitSwipe($active, swipeOffset < 0);
                } else {
                    springBack($active);
                }
            }, 110);
        }

        // Unified wheel handler (only attached while LightGallery is open):
        // - macOS Chrome/Edge/Firefox trackpad pinch emits wheel with ctrlKey=true
        // - macOS/Win/Linux trackpad two-finger horizontal swipe smoothly drags slides
        // - Windows/Linux Shift+wheel switches slides; vertical wheel zooms
        function onWheel(e) {
            const $outer = getActiveOuter();
            if (!$outer) {
                return;
            }
            e.preventDefault();

            const absX = Math.abs(e.deltaX);
            const absY = Math.abs(e.deltaY);
            const normY = e.deltaMode === 1 ? e.deltaY * 32 : (e.deltaMode === 2 ? e.deltaY * 200 : e.deltaY);

            // 1. Trackpad pinch-to-zoom (macOS Chromium/Firefox & Win/Linux Ctrl+wheel)
            if (e.ctrlKey) {
                if (absY > 0) {
                    const currentScale = getCurrentScale($outer);
                    const nextScale = currentScale * Math.exp(-normY * 0.012);
                    applySmoothZoom($outer, nextScale, true, e.clientX, e.clientY);
                }
                return;
            }

            // 2. Windows/Linux Shift + wheel -> switch prev/next slide
            if (!isMac && e.shiftKey) {
                const delta = absX >= absY ? e.deltaX : e.deltaY;
                if (Math.abs(delta) >= 15) {
                    triggerSlide($outer, delta > 0);
                }
                return;
            }

            // 3. Horizontal two-finger swipe -> live follow-finger drag & slide switch
            if (!isZooming && ((isDragging && absX > 0) || (absX > absY * 1.2 && absX >= 2))) {
                handleTrackpadSwipe($outer, e.deltaX);
                return;
            }

            // 4. Vertical two-finger scroll / mousewheel -> continuous smooth zoom
            if (isDragging || isSettling) {
                return;
            }
            if ((isZooming && absY > 0) || (absY > absX * 1.25 && absY >= 1)) {
                const currentScale = getCurrentScale($outer);
                const isSteppedMouseWheel = !isMac && Math.abs(normY) >= 80;
                const sensitivity = isSteppedMouseWheel ? 0.0022 : 0.0045;
                const nextScale = currentScale * Math.exp(-normY * sensitivity);
                applySmoothZoom($outer, nextScale, !isSteppedMouseWheel, e.clientX, e.clientY);
            }
        }

        function onGestureStart(e) {
            const $outer = getActiveOuter();
            if (!$outer) {
                return;
            }
            e.preventDefault();
            gestureBaseScale = getCurrentScale($outer);
        }

        function onGestureChange(e) {
            const $outer = getActiveOuter();
            if (!$outer) {
                return;
            }
            e.preventDefault();
            const ratio = e.scale || 1;
            applySmoothZoom($outer, gestureBaseScale * ratio, true, e.clientX, e.clientY);
        }

        function bind() {
            if (isBound) {
                return;
            }
            isBound = true;
            window.addEventListener('wheel', onWheel, { passive: false });
            if (isMac) {
                window.addEventListener('gesturestart', onGestureStart, { passive: false });
                window.addEventListener('gesturechange', onGestureChange, { passive: false });
            }
        }

        function unbind() {
            if (!isBound) {
                return;
            }
            isBound = false;
            window.removeEventListener('wheel', onWheel, { passive: false });
            if (isMac) {
                window.removeEventListener('gesturestart', onGestureStart, { passive: false });
                window.removeEventListener('gesturechange', onGestureChange, { passive: false });
            }
            if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = null;
            }
            if (zoomIdleTimer) {
                clearTimeout(zoomIdleTimer);
                zoomIdleTimer = null;
            }
            swipeOffset = 0;
            isDragging = false;
            isSettling = false;
            isZooming = false;
        }

        return { bind, unbind };
    }

    const lgGestures = createLightGalleryGestures();

    function destroyLightGallery() {
        lgGestures.unbind();
        $('.article').each(function() {
            const instance = $(this).data('lightGallery');
            if (instance && typeof instance.destroy === 'function') {
                instance.destroy(true);
            }
        });
    }

    window.icarusInitPage = function() {
        destroyLightGallery();
        $('#toc-mask').remove();

        $('.article img:not(".not-gallery-item")').each(function() {
            if ($(this).parent('a').length === 0) {
                $(this).wrap('<a class="gallery-item" href="' + $(this).attr('src') + '"></a>');
                if (this.alt) {
                    $(this).after('<p class="has-text-centered is-size-6 caption">' + this.alt + '</p>');
                }
            }
        });

        if (typeof $.fn.lightGallery === 'function') {
            const $articles = $('.article');
            $articles.lightGallery({
                selector: '.gallery-item',
                preload: 2,
                zoom: true,
                scale: 0.5,
                actualSize: true,
                fullScreen: true,
                autoplayControls: false,
                thumbnail: false,
                share: false
            });
            $articles
                .off('onAfterOpen.lg.icarusBar onCloseAfter.lg.icarusBar')
                .on('onAfterOpen.lg.icarusBar', function() {
                    lgGestures.bind();
                    setTimeout(() => {
                        const $lg = $('.lg-outer .lg').last();
                        if (!$lg.length || $lg.find('.lg-bottom-bar').length) return;
                        const $toolbar = $lg.find('.lg-toolbar');
                        const $bar = $('<div class="lg-bottom-bar"></div>');
                        ['#lg-zoom-out', '#lg-actual-size', '#lg-zoom-in', '.lg-fullscreen', '#lg-download'].forEach(sel => {
                            const $el = $toolbar.find(sel);
                            if ($el.length) {
                                $bar.append($el);
                            }
                        });
                        if ($bar.children().length) {
                            $lg.append($bar);
                        }
                    }, 0);
                })
                .on('onCloseAfter.lg.icarusBar', function() {
                    lgGestures.unbind();
                });
        }
        if (typeof $.fn.justifiedGallery === 'function') {
            if ($('.justified-gallery > p > .gallery-item').length) {
                $('.justified-gallery > p > .gallery-item').unwrap();
            }
            $('.justified-gallery').justifiedGallery();
        }

        $('.article > .content > table').each(function() {
            if ($(this).width() > $(this).parent().width()) {
                $(this).wrap('<div class="table-overflow"></div>');
            }
        });

        function toggleFold(codeBlock, isFolded) {
            const $toggle = $(codeBlock).find('.fold i');
            !isFolded ? $(codeBlock).removeClass('folded') : $(codeBlock).addClass('folded');
            !isFolded ? $toggle.removeClass('fa-angle-right') : $toggle.removeClass('fa-angle-down');
            !isFolded ? $toggle.addClass('fa-angle-down') : $toggle.addClass('fa-angle-right');
        }

        function createFoldButton(fold) {
            return '<span class="fold">' + (fold === 'unfolded' ? '<i class="fas fa-angle-down"></i>' : '<i class="fas fa-angle-right"></i>') + '</span>';
        }

        $('figure.highlight table').wrap('<div class="highlight-body">');
        if (typeof config !== 'undefined'
            && typeof config.article !== 'undefined'
            && typeof config.article.highlight !== 'undefined') {

            $('figure.highlight').addClass('hljs');
            $('figure.highlight .code .line span').each(function() {
                const classes = $(this).attr('class').split(/\s+/);
                if (classes.length === 1) {
                    $(this).addClass('hljs-' + classes[0]);
                    $(this).removeClass(classes[0]);
                }
            });

            const clipboard = config.article.highlight.clipboard;
            const fold = config.article.highlight.fold.trim();

            $('figure.highlight').each(function() {
                if ($(this).find('figcaption').length) {
                    $(this).find('figcaption').addClass('level is-mobile');
                    $(this).find('figcaption').append('<div class="level-left">');
                    $(this).find('figcaption').append('<div class="level-right">');
                    $(this).find('figcaption div.level-left').append($(this).find('figcaption').find('span'));
                    $(this).find('figcaption div.level-right').append($(this).find('figcaption').find('a'));
                } else if (clipboard || fold) {
                    $(this).prepend('<figcaption class="level is-mobile"><div class="level-left"></div><div class="level-right"></div></figcaption>');
                }
            });

            if (typeof ClipboardJS !== 'undefined' && clipboard) {
                $('figure.highlight').each(function() {
                    const id = 'code-' + Date.now() + (Math.random() * 1000 | 0);
                    const button = '<a href="javascript:;" class="copy" title="Copy" data-clipboard-target="#' + id + ' .code"><i class="fas fa-copy"></i></a>';
                    $(this).attr('id', id);
                    $(this).find('figcaption div.level-right').append(button);
                });
                new ClipboardJS('.highlight .copy'); // eslint-disable-line no-new
            }

            if (fold) {
                $('figure.highlight').each(function() {
                    if ($(this).find('figcaption').find('span').length > 0) {
                        const span = $(this).find('figcaption').find('span');
                        if (span[0].innerText.indexOf('>folded') > -1) {
                            span[0].innerText = span[0].innerText.replace('>folded', '');
                            $(this).find('figcaption div.level-left').prepend(createFoldButton('folded'));
                            toggleFold(this, true);
                            return;
                        }
                    }
                    $(this).find('figcaption div.level-left').prepend(createFoldButton(fold));
                    toggleFold(this, fold === 'folded');
                });

                $('figure.highlight figcaption .fold').off('click').on('click', function() {
                    const $code = $(this).closest('figure.highlight');
                    toggleFold($code.eq(0), !$code.hasClass('folded'));
                });
            }
        }

        const $toc = $('#toc');
        if ($toc.length > 0) {
            const $mask = $('<div>');
            $mask.attr('id', 'toc-mask');
            $('body').append($mask);

            function toggleToc() {
                $toc.toggleClass('is-active');
                $mask.toggleClass('is-active');
            }

            $toc.off('click').on('click', toggleToc);
            $mask.off('click').on('click', toggleToc);
            $('.navbar-main .catalogue').off('click').on('click', toggleToc);
        }

        initHoloProfile();
        initAboutTerminal();
    };

    function initHoloProfile() {
        if (window.__icarusSnakeCleanup) {
            window.__icarusSnakeCleanup();
            window.__icarusSnakeCleanup = null;
        }
        const $widget = $('.widget-holo-profile');
        if (!$widget.length) {
            return;
        }

        const isTouchOnly = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const $wrap = $widget.find('.holo-pass-wrap');
        const $card = $widget.find('.holo-pass-card');
        const $flipper = $widget.find('.holo-pass-flipper');
        const $glare = $widget.find('.holo-pass-glare');

        // 1. 3D Holographic Tilt & Dynamic Glare (zero rAF, pure mousemove)
        if (!isTouchOnly && $wrap.length && $card.length) {
            $wrap.off('mousemove.holo mouseleave.holo')
                .on('mousemove.holo', function(e) {
                    const rect = this.getBoundingClientRect();
                    const px = (e.clientX - rect.left) / rect.width;
                    const py = (e.clientY - rect.top) / rect.height;
                    const rx = ((0.5 - py) * 24).toFixed(2);
                    const ry = ((px - 0.5) * 24).toFixed(2);
                    $card.css('transform', 'rotateX(' + rx + 'deg) rotateY(' + ry + 'deg) scale(1.03)');
                    $glare.css({
                        opacity: 1,
                        background: 'radial-gradient(circle at ' + (px * 100).toFixed(1) + '% ' + (py * 100).toFixed(1) + '%, rgba(255,255,255,0.34), rgba(56,189,248,0.14) 36%, transparent 66%)'
                    });
                })
                .on('mouseleave.holo', function() {
                    $card.css('transform', 'rotateX(0deg) rotateY(0deg) scale(1)');
                    $glare.css('opacity', 0);
                });
        }

        // 1b. Click or keyboard flip between Front Pass and Back Tech Radar
        if ($wrap.length && $flipper.length) {
            $wrap.off('click.holoFlip keydown.holoFlip')
                .on('click.holoFlip', function() {
                    $flipper.toggleClass('is-flipped');
                })
                .on('keydown.holoFlip', function(e) {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        $flipper.toggleClass('is-flipped');
                    }
                });
        }

        // 2. Interactive Terminal Commands (clickable chips + real keyboard input)
        const $input = $widget.find('.holo-term-input');
        const $output = $widget.find('.holo-term-output');
        const $chips = $widget.find('.holo-cmd-chip');
        if (!$output.length) {
            return;
        }

        const author = $widget.attr('data-author') || 'WONDEROMG';
        const role = $widget.attr('data-title') || 'Developer';
        const loc = $widget.attr('data-location') || 'Earth';
        const posts = $widget.attr('data-posts') || '0';
        const cats = $widget.attr('data-categories') || '0';
        const tags = $widget.attr('data-tags') || '0';
        const gh = $widget.attr('data-github') || 'https://github.com/wonderomg';

        let coffeeCount = 0;
        try {
            coffeeCount = parseInt(window.localStorage.getItem('icarus-coffee-count') || '0', 10) || 0;
        } catch (e) {
            coffeeCount = 0;
        }

        const COMMANDS = {
            whoami: function() {
                return author + ' · ' + role + '\n📍 ' + loc + ' · 专注工程落地与 Agent 架构';
            },
            stack: function() {
                return '▸ Java 17+ / Spring Boot / Reactor\n▸ AgentScope / ReAct / MCP\n▸ ES / MongoDB / SkyWalking';
            },
            stats: function() {
                return '📝 文章 ' + posts + ' 篇  |  🗂 分类 ' + cats + ' 个\n🏷 标签 ' + tags + ' 个  |  ⚡ 持续更新中';
            },
            coffee: function() {
                coffeeCount += 1;
                try {
                    window.localStorage.setItem('icarus-coffee-count', String(coffeeCount));
                } catch (e) {
                    // ignore
                }
                return '☕ 已为 ' + author + ' 续杯美式 (累计 ' + coffeeCount + ' 杯)\n搬砖能量已充满 100% 🚀';
            },
            github: function() {
                return '🔗 ' + gh + '\n欢迎 Star & 留言交流~';
            },
            clear: function() {
                return '';
            },
            help: function() {
                return '可用命令：whoami / stack / stats\ncoffee / github / clear（可点下方或直接输入回车）';
            }
        };

        let typeTimer = null;
        function runTerminalCommand(rawCmd, animate) {
            const cmd = (rawCmd || '').trim().toLowerCase();
            if (typeTimer) {
                clearInterval(typeTimer);
                typeTimer = null;
            }
            $input.val(cmd);
            $chips.removeClass('is-active');
            $chips.filter('[data-cmd="' + cmd + '"]').addClass('is-active');

            if (!cmd) {
                $output.text('');
                return;
            }
            const handler = COMMANDS[cmd];
            const text = handler
                ? handler()
                : 'zsh: command not found: ' + cmd + '\n输入 help 查看支持的命令';

            if (!animate || !text) {
                $output.text(text);
                return;
            }
            let idx = 0;
            $output.text('');
            typeTimer = setInterval(function() {
                idx += 2;
                $output.text(text.slice(0, idx));
                if (idx >= text.length) {
                    clearInterval(typeTimer);
                    typeTimer = null;
                }
            }, 16);
        }

        $chips.off('click.holoTerm').on('click.holoTerm', function() {
            runTerminalCommand($(this).attr('data-cmd'), true);
        });

        $input.off('keydown.holoTerm').on('keydown.holoTerm', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                runTerminalCommand($(this).val(), true);
            }
        });

        // Initial clean render (no flicker, instant display on load)
        runTerminalCommand('whoami', false);
        initHoloSnake();
    }

    function initHoloSnake() {
        if (window.__icarusSnakeCleanup) {
            window.__icarusSnakeCleanup();
            window.__icarusSnakeCleanup = null;
        }
        const canvas = document.getElementById('holo-snake-canvas');
        if (!canvas || !canvas.getContext) {
            return;
        }
        const ctx = canvas.getContext('2d');
        const scoreEl = document.getElementById('holo-snake-score');
        const cols = 22;
        const rows = 5;
        const palette = ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'];

        let W = 0;
        let H = 0;
        let grid = [];
        let snake = [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }];
        let eaten = 0;
        let timerId = null;
        let inView = true;

        function resizeCanvas() {
            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            W = rect.width || 256;
            H = rect.height || 68;
            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function seedGrid() {
            grid = Array.from({ length: rows }, (_, r) =>
                Array.from({ length: cols }, (_, c) =>
                    (Math.sin(r * 13.7 + c * 29.3 + Math.random() * 6) > 0.12
                        ? 1 + Math.floor(Math.random() * 4)
                        : 0)
                )
            );
        }

        function findNearestFood(head) {
            let best = null;
            let bestD = 9999;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (grid[r][c] > 0) {
                        const d = Math.abs(c - head.x) + Math.abs(r - head.y);
                        if (d < bestD) {
                            bestD = d;
                            best = { x: c, y: r };
                        }
                    }
                }
            }
            return best;
        }

        function drawRect(x, y, w, h, radius) {
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
                ctx.roundRect(x, y, w, h, radius);
            } else {
                ctx.rect(x, y, w, h);
            }
            ctx.fill();
        }

        function step() {
            if (document.hidden || !inView) {
                return;
            }
            const head = snake[0];
            let target = findNearestFood(head);
            if (!target) {
                seedGrid();
                target = findNearestFood(head);
            }
            let nx = head.x;
            let ny = head.y;
            if (target) {
                if (nx < target.x) nx++;
                else if (nx > target.x) nx--;
                else if (ny < target.y) ny++;
                else if (ny > target.y) ny--;
            }
            if (grid[ny] && grid[ny][nx] > 0) {
                grid[ny][nx] = 0;
                eaten++;
                if (scoreEl) {
                    scoreEl.textContent = 'Eaten: ' + eaten;
                }
            }
            snake.unshift({ x: nx, y: ny });
            if (snake.length > 6) {
                snake.pop();
            }

            const cellW = W / cols;
            const cellH = H / rows;
            const pad = 1.6;

            ctx.fillStyle = '#0d1117';
            ctx.fillRect(0, 0, W, H);
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    ctx.fillStyle = palette[grid[r][c]];
                    drawRect(c * cellW + pad, r * cellH + pad, cellW - pad * 2, cellH - pad * 2, 2.5);
                }
            }
            for (let i = 0; i < snake.length; i++) {
                const seg = snake[i];
                ctx.fillStyle = i === 0 ? '#a855f7' : 'rgba(168, 85, 247, ' + (0.88 - i * 0.12).toFixed(2) + ')';
                drawRect(seg.x * cellW + pad, seg.y * cellH + pad, cellW - pad * 2, cellH - pad * 2, i === 0 ? 3.5 : 2.5);
            }
        }

        const onClick = function() {
            seedGrid();
            step();
        };
        canvas.addEventListener('click', onClick);

        let observer = null;
        if (typeof IntersectionObserver === 'function') {
            observer = new IntersectionObserver(entries => {
                inView = entries.some(entry => entry.isIntersecting);
            }, { threshold: 0.05 });
            observer.observe(canvas);
        }

        resizeCanvas();
        seedGrid();
        step();
        timerId = window.setInterval(step, 175);

        window.__icarusSnakeCleanup = function() {
            if (timerId) {
                clearInterval(timerId);
                timerId = null;
            }
            if (observer) {
                observer.disconnect();
                observer = null;
            }
            canvas.removeEventListener('click', onClick);
        };
    }

    function initAboutTerminal() {
        const $shell = $('#about-terminal');
        if (!$shell.length) {
            return;
        }

        const $screen = $('#about-term-screen');
        const $history = $('#about-term-history');
        const $input = $('#about-term-input');
        const $btns = $shell.find('.about-cmd-btn');

        const cmdHistory = ['neofetch'];
        let historyIdx = cmdHistory.length;

        const NEOFETCH_TEXT = [
            '  __        _____  _   _ ____  _____ ____   ___  __  __  ____',
            '  \\ \\      / / _ \\| \\ | |  _ \\| ____|  _ \\ / _ \\|  \\/  |/ ___|',
            '   \\ \\ /\\ / / | | |  \\| | | | |  _| | |_) | | | | |\\/| | |  _',
            '    \\ V  V /| |_| | |\\  | |_| | |___|  _ <| |_| | |  | | |_| |',
            '     \\_/\\_/  \\___/|_| \\_|____/|_____|_| \\_\\\\___/|_|  |_|\\____|',
            '',
            '  OS      : Middle-Earth OS (Canton Edition)',
            '  Role    : 非典型码农 · C++ / Java / AI Agent',
            '  Motto   : Less is More.',
            '  Status  : 泛学 ing · 持续折腾新技术'
        ].join('\n');

        const FILES = {
            'about.md': '非典型码农，喜好科技资讯，爱装机。航拍、全景制图萌新。\n坐标：中土世界 · Canton。\n\nPS：没事的时候多看书准没错，学习新技术，多运动锻炼。',
            'traits.txt': '已点属性：\n  [✓] 三流段子手，机评二十年\n  [✓] C++ / Java 程序猿\n  [✓] Less is More.\n  [✓] 泛学 ing\n  […] 待续\n  […] 嗯',
            'stack.yml': 'languages: [Java 17+, C++, SQL, Shell]\nframeworks: [Spring Boot, Project Reactor, AgentScope Java 2.0]\ninfrastructure: [Elasticsearch, MongoDB, ZooKeeper, SkyWalking, CAT]',
            'motto.txt': '「Less is More.」\n没事的时候多看书准没错，学习新技术，多运动锻炼。'
        };

        const COMMANDS = {
            neofetch: () => ({ text: NEOFETCH_TEXT }),
            whoami: () => ({ text: 'wonderomg — 非典型码农 / Brick Mover\n坐标：中土世界 · Canton.' }),
            bio: () => ({ text: FILES['about.md'] }),
            traits: () => ({ text: FILES['traits.txt'] }),
            stack: () => ({ text: FILES['stack.yml'], cls: 'is-accent' }),
            hobbies: () => ({
                text: '🔧 科技资讯控 & DIY 装机爱好者\n🛸 航拍、全景制图萌新\n🎙️ 三流段子手，机评二十年\n🏃 闲暇多看书、学新技术、多运动锻炼'
            }),
            motto: () => ({ text: FILES['motto.txt'], cls: 'is-accent' }),
            contact: () => ({ text: 'GitHub : https://github.com/wonderomg\nBlog   : https://wonderomg.github.io\n评论区 : 文章底部可直接通过 GitHub Discussions 交流' }),
            ls: () => ({ text: Object.keys(FILES).join('    '), cls: 'is-accent' }),
            help: () => ({
                text: [
                    '可用命令列表：',
                    '  neofetch      显示系统与个人名片信息',
                    '  bio           查看完整个人简介',
                    '  traits        查看已点亮的属性点',
                    '  stack         查看常用技术栈',
                    '  hobbies       查看折腾爱好与日常',
                    '  motto         查看个人信条与 PS',
                    '  contact       查看 GitHub 与联系方式',
                    '  ls / cat <f>  查看虚拟目录文件（如 cat about.md）',
                    '  clear         清空屏幕'
                ].join('\n')
            })
        };

        const ALL_CMD_NAMES = Object.keys(COMMANDS).concat(['cat', 'clear']);

        function appendEntry(rawCmd, result) {
            const $entry = $('<div class="about-term-entry"></div>');
            const $cmdLine = $('<div class="about-term-cmd"></div>');
            $cmdLine.html('<span class="ps-user">wonderomg</span><span class="ps-sep">@</span><span class="ps-host">canton</span>:<span class="ps-path">~/about</span>$ ');
            $cmdLine.append(document.createTextNode(rawCmd));
            const $pre = $('<pre class="about-term-pre"></pre>');
            if (result.cls) {
                $pre.addClass(result.cls);
            }
            $pre.text(result.text);
            $entry.append($cmdLine).append($pre);
            $history.append($entry);
            if ($screen[0]) {
                $screen[0].scrollTop = $screen[0].scrollHeight;
            }
        }

        function execute(raw) {
            const trimmed = (raw || '').trim();
            if (!trimmed) {
                return;
            }
            cmdHistory.push(trimmed);
            historyIdx = cmdHistory.length;

            const parts = trimmed.split(/\s+/);
            const cmd = parts[0].toLowerCase();
            const arg = parts.slice(1).join(' ');

            if (cmd === 'clear') {
                $history.empty();
                return;
            }
            if (cmd === 'cat') {
                if (!arg) {
                    appendEntry(trimmed, { text: '用法: cat <filename>  （先输入 ls 查看文件名）', cls: 'is-warn' });
                } else if (Object.prototype.hasOwnProperty.call(FILES, arg)) {
                    appendEntry(trimmed, { text: FILES[arg] });
                } else {
                    appendEntry(trimmed, { text: 'cat: ' + arg + ': No such file or directory', cls: 'is-warn' });
                }
                return;
            }
            if (Object.prototype.hasOwnProperty.call(COMMANDS, cmd)) {
                appendEntry(trimmed, COMMANDS[cmd]());
                return;
            }
            appendEntry(trimmed, {
                text: 'zsh: command not found: ' + cmd + '\n输入 help 查看全部可用命令。',
                cls: 'is-warn'
            });
        }

        $btns.off('click.aboutTerm').on('click.aboutTerm', function() {
            const cmd = $(this).attr('data-cmd');
            execute(cmd);
            $input.val('').focus();
        });

        $screen.off('click.aboutTerm').on('click.aboutTerm', function() {
            const sel = window.getSelection ? window.getSelection().toString() : '';
            if (!sel) {
                $input.focus();
            }
        });

        $input.off('keydown.aboutTerm').on('keydown.aboutTerm', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = $input.val();
                $input.val('');
                execute(val);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (historyIdx > 0) {
                    historyIdx -= 1;
                    $input.val(cmdHistory[historyIdx]);
                }
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (historyIdx < cmdHistory.length - 1) {
                    historyIdx += 1;
                    $input.val(cmdHistory[historyIdx]);
                } else {
                    historyIdx = cmdHistory.length;
                    $input.val('');
                }
            } else if (e.key === 'Tab') {
                e.preventDefault();
                const val = $input.val().trim().toLowerCase();
                if (!val) return;
                const match = ALL_CMD_NAMES.find(name => name.startsWith(val));
                if (match) {
                    $input.val(match);
                }
            }
        });

        // Pre-populate bio + traits once on fresh load so visitors immediately see the story
        if (!$history.attr('data-booted')) {
            $history.attr('data-booted', '1');
            appendEntry('bio', COMMANDS.bio());
            appendEntry('traits', COMMANDS.traits());
        }
    }

    function adjustNavbar() {
        const navbarWidth = $('.navbar-main .navbar-start').outerWidth() + $('.navbar-main .navbar-end').outerWidth();
        if ($(document).outerWidth() < navbarWidth) {
            $('.navbar-main .navbar-menu').addClass('justify-content-start');
        } else {
            $('.navbar-main .navbar-menu').removeClass('justify-content-start');
        }
    }

    function updateThemeToggleIcon(theme) {
        const $btn = $('#theme-toggle');
        if (!$btn.length) return;
        const isDark = theme === 'dark';
        $btn.find('i').attr('class', isDark ? 'fas fa-sun' : 'fas fa-moon');
        const label = isDark ? '切换到浅色模式' : '切换到深色模式';
        $btn.attr('title', label).attr('aria-label', label);
    }

    function syncGiscusTheme(theme) {
        const iframe = document.querySelector('iframe.giscus-frame');
        if (iframe && iframe.contentWindow) {
            iframe.contentWindow.postMessage(
                {
                    giscus: {
                        setConfig: {
                            theme: theme === 'dark' ? 'transparent_dark' : 'noborder_light'
                        }
                    }
                },
                'https://giscus.app'
            );
        }
    }

    function applyTheme(theme, persist) {
        document.documentElement.setAttribute('data-theme', theme);
        updateThemeToggleIcon(theme);
        syncGiscusTheme(theme);
        if (window.icarusBgEffect && typeof window.icarusBgEffect.syncTheme === 'function') {
            window.icarusBgEffect.syncTheme();
        }
        if (persist) {
            try {
                window.localStorage.setItem('icarus-theme', theme);
            } catch (e) {
                // ignore storage errors
            }
        }
    }

    (function initThemeToggle() {
        const initial = document.documentElement.getAttribute('data-theme') || 'light';
        updateThemeToggleIcon(initial);

        $('#theme-toggle').off('click.icarusTheme').on('click.icarusTheme', function(e) {
            e.preventDefault();
            const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
            applyTheme(current === 'dark' ? 'light' : 'dark', true);
        });

        if (window.matchMedia) {
            const media = window.matchMedia('(prefers-color-scheme: dark)');
            const onChange = function(event) {
                try {
                    const saved = window.localStorage.getItem('icarus-theme');
                    if (saved === 'dark' || saved === 'light') return;
                } catch (e) {
                    // ignore
                }
                applyTheme(event.matches ? 'dark' : 'light', false);
            };
            if (typeof media.addEventListener === 'function') {
                media.addEventListener('change', onChange);
            } else if (typeof media.addListener === 'function') {
                media.addListener(onChange);
            }
        }
    }());

    adjustNavbar();
    $(window).off('resize.icarusNavbar').on('resize.icarusNavbar', adjustNavbar);

    window.icarusInitPage();
}(jQuery, window.moment, window.ClipboardJS, window.IcarusThemeSettings));
