(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const buttons = [...document.querySelectorAll('[data-highlight]')];
  let selected, trace;
  const stop = () => { trace?.cancel(); trace = undefined; };
  const select = next => {
    stop();
    if (selected) {
      selected.button.setAttribute('aria-pressed', 'false');
      selected.fact.classList.remove('is-highlighted');
    }
    selected = next;
    if (next) {
      next.button.setAttribute('aria-pressed', 'true');
      next.fact.classList.add('is-highlighted');
    }
  };
  const inside = element => {
    const {left, right, top, bottom} = element.getBoundingClientRect();
    const {offsetLeft, offsetTop, width, height} = window.visualViewport;
    return left >= offsetLeft && right <= offsetLeft + width && top >= offsetTop && bottom <= offsetTop + height;
  };
  for (const button of buttons) {
    const fact = document.getElementById(button.dataset.highlight);
    const mark = fact.nextElementSibling;
    const target = {button, fact};
    button.addEventListener('click', event => {
      if (selected === target) {
        // Repeated pointer clicks do not restart motion. Keyboard always settles it immediately.
        if (!event.pointerType) stop();
        return;
      }
      select(target);
      // A clipped fact still gets the final state without forcing the viewport to move.
      if (event.pointerType && !reduced.matches && window.visualViewport && inside(fact) && inside(mark)) {
        trace = mark.animate([{transform:'scaleX(.32)'}, {transform:'scaleX(1)'}],
          {duration:200, easing:'cubic-bezier(.23,1,.32,1)'});
      }
    });
    button.hidden = false;
  }
  reduced.addEventListener('change', stop);
  document.querySelectorAll('[data-demo]').forEach(button => button.addEventListener('click', () => select(), {capture:true}));
})();
