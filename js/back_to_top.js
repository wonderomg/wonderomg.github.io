(function($, window) {
  function initBackToTop() {
    if (window.__icarusBackToTopCleanup) {
      window.__icarusBackToTopCleanup();
      window.__icarusBackToTopCleanup = null;
    }

    const $button = $('#back-to-top');
    if (!$button.length) return;

    const footerEl = document.querySelector('footer.footer');
    const rightMargin = 20;
    const bottomMargin = 20;
    const showOffset = 240;
    let lastState = null;
    let footerTop = Number.POSITIVE_INFINITY;
    let winHeight = window.innerHeight || 0;
    let rafId = 0;

    const state = {
      base: {
        classname: 'card has-text-centered',
        right: rightMargin,
        width: 44,
        bottom: bottomMargin
      }
    };
    state.hidden = Object.assign({}, state.base, {
      classname: state.base.classname + ' rise-up'
    });
    state.visible = Object.assign({}, state.hidden, {
      classname: state.hidden.classname + ' fade-in is-rounded'
    });

    function isStateEquals(prev, next) {
      return ![].concat(Object.keys(prev), Object.keys(next)).some(key => {
        return !Object.prototype.hasOwnProperty.call(prev, key)
          || !Object.prototype.hasOwnProperty.call(next, key)
          || next[key] !== prev[key];
      });
    }

    function applyState(nextState) {
      if (lastState !== null && isStateEquals(lastState, nextState)) {
        return;
      }
      $button.attr('class', nextState.classname);
      for (const prop in nextState) {
        if (prop === 'classname') {
          continue;
        }
        $button.css(prop, nextState[prop]);
      }
      lastState = nextState;
    }

    function measureLayout() {
      winHeight = window.innerHeight || document.documentElement.clientHeight || 0;
      if (footerEl) {
        const rect = footerEl.getBoundingClientRect();
        footerTop = rect.top + (window.pageYOffset || document.documentElement.scrollTop || 0);
      } else {
        footerTop = Number.POSITIVE_INFINITY;
      }
    }

    function update() {
      rafId = 0;
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop || 0;
      if (scrollTop < showOffset) {
        applyState(state.hidden);
        return;
      }

      const scrollBottom = scrollTop + winHeight;
      const overlap = Math.max(0, Math.round(scrollBottom + bottomMargin - footerTop));
      applyState(Object.assign({}, state.visible, {
        bottom: bottomMargin + overlap
      }));
    }

    function scheduleUpdate() {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update);
      }
    }

    function onResizeOrLoad() {
      measureLayout();
      scheduleUpdate();
    }

    measureLayout();
    update();

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', onResizeOrLoad, { passive: true });
    window.addEventListener('load', onResizeOrLoad, { passive: true });

    let resizeObserver = null;
    if (typeof window.ResizeObserver === 'function' && document.body) {
      resizeObserver = new window.ResizeObserver(onResizeOrLoad);
      resizeObserver.observe(document.body);
    }

    window.__icarusBackToTopCleanup = function() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      window.removeEventListener('scroll', scheduleUpdate, { passive: true });
      window.removeEventListener('resize', onResizeOrLoad, { passive: true });
      window.removeEventListener('load', onResizeOrLoad, { passive: true });
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    };

    $button.off('click.icarusBackToTop').on('click.icarusBackToTop', () => {
      if (CSS && CSS.supports && CSS.supports('(scroll-behavior: smooth)')) {
        window.scroll({ top: 0, behavior: 'smooth' });
      } else {
        $('body, html').animate({ scrollTop: 0 }, 400);
      }
    });
  }

  window.icarusInitBackToTop = initBackToTop;
  $(document).ready(initBackToTop);
}(jQuery, window));
