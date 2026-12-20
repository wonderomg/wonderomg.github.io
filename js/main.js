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

        if (typeof moment === 'function') {
            $('.article-meta time').each(function() {
                $(this).text(moment($(this).attr('datetime')).fromNow());
            });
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
    };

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
