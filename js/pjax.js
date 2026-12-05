/* eslint-disable node/no-unsupported-features/node-builtins */
(function($) {
    if (typeof Pjax === 'undefined') {
        return;
    }

    function sanitizePath(url) {
        const paths = url.replace(/(^\w+:|^)\/\//, '').split('#')[0].split('/').filter(p => p.trim() !== '');
        const normalized = paths.length > 0 && paths[paths.length - 1] === 'index.html'
            ? paths.slice(0, paths.length - 1)
            : paths;
        return normalized.join('/');
    }

    function isSamePath(a, b) {
        return sanitizePath(a) === sanitizePath(b);
    }

    function updateNavbarActive() {
        const current = sanitizePath(window.location.href);
        $('.navbar-main .navbar-start .navbar-item').each(function() {
            const href = $(this).attr('href');
            $(this).toggleClass('is-active', isSamePath(href, current));
        });
    }

    function syncBodyClass() {
        const container = document.getElementById('pjax-container');
        if (container && container.dataset.bodyClass) {
            document.body.className = container.dataset.bodyClass;
        }
    }

    function syncTocButton() {
        const $navEnd = $('.navbar-main .navbar-end');
        if (!$navEnd.length) return;
        const hasToc = document.querySelector('#pjax-container #toc') !== null;
        const $btn = $navEnd.find('.catalogue');
        if (hasToc && !$btn.length) {
            $navEnd.prepend('<a class="navbar-item catalogue" title="目录" href="javascript:;"><i class="fas fa-list-ul"></i></a>');
        } else if (!hasToc && $btn.length) {
            $btn.remove();
        }
    }

    function runContainerScripts() {
        const scripts = Array.from(document.querySelectorAll('#pjax-container script'));
        return scripts.reduce((chain, item) => chain.then(() => new Promise(resolve => {
            const src = item.getAttribute('src');
            if (src && /gitalk(\.min)?\.js(\?|$)/.test(src) && typeof window.Gitalk !== 'undefined') {
                item.parentNode.removeChild(item);
                resolve();
                return;
            }
            const content = item.text || item.textContent || item.innerHTML || '';
            if (!src && content.indexOf('new Gitalk') !== -1) {
                const container = document.getElementById('comment-container');
                if (container && container.children.length > 0) {
                    item.parentNode.removeChild(item);
                    resolve();
                    return;
                }
            }
            const script = document.createElement('script');
            Array.from(item.attributes).forEach(attr => script.setAttribute(attr.name, attr.value));
            if (src) {
                script.async = false;
                script.onload = resolve;
                script.onerror = resolve;
                item.parentNode.replaceChild(script, item);
            } else {
                if (content) {
                    script.appendChild(document.createTextNode(content));
                }
                item.parentNode.replaceChild(script, item);
                resolve();
            }
        })), Promise.resolve());
    }

    function refreshPage() {
        document.documentElement.classList.add('icarus-animated');
        syncBodyClass();
        updateNavbarActive();
        syncTocButton();
        if (typeof window.icarusInitPage === 'function') {
            window.icarusInitPage();
        }
        if (typeof window.icarusInitBackToTop === 'function') {
            window.icarusInitBackToTop();
        }
        runContainerScripts();
        window.scrollTo(0, 0);
    }

    document.addEventListener('pjax:complete', refreshPage);

    document.addEventListener('pjax:error', function(e) {
        if (e.request && e.request.status === 404) {
            window.pjax.loadUrl('/404.html');
        }
    });

    window.pjax = new Pjax({
        elements: 'a[href]:not([target="_blank"]):not([href^="#"]):not([href^="javascript:"]):not([href^="mailto:"]):not([href$=".xml"])',
        selectors: ['title', '#pjax-container'],
        cacheBust: false,
        scrollRestoration: false
    });
}(jQuery));
