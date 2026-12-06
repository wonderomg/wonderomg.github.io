/* eslint-disable node/no-unsupported-features/node-builtins */
(function($, moment, ClipboardJS, config) {
    function destroyLightGallery() {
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
                zoom: true,
                scale: 0.5,
                actualSize: true,
                fullScreen: true,
                autoplayControls: false,
                thumbnail: false,
                share: false
            });
            $articles.off('onAfterOpen.lg.icarusBar').on('onAfterOpen.lg.icarusBar', function() {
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

    function applyTheme(theme, persist) {
        document.documentElement.setAttribute('data-theme', theme);
        updateThemeToggleIcon(theme);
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
