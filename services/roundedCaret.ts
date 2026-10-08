type TextField = HTMLInputElement | HTMLTextAreaElement;
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'password']);

export function supportsRoundedCaret(element: Element | null): element is TextField {
  return element instanceof HTMLTextAreaElement
    || element instanceof HTMLInputElement && TEXT_TYPES.has(element.type);
}

/** Desenha somente o cursor; o campo nativo continua responsável por texto, seleção e teclado. */
export function installRoundedCaret(field: TextField, caret: HTMLSpanElement) {
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.dataset.roundedCaretUi = 'true';
  const text = document.createTextNode('');
  mirror.append(text);
  Object.assign(mirror.style, { position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden', pointerEvents: 'none', overflow: 'hidden', boxSizing: 'border-box' });
  document.body.append(mirror);
  const originalColor = field.style.getPropertyValue('caret-color');
  const originalPriority = field.style.getPropertyPriority('caret-color');
  const forcedColors = window.matchMedia('(forced-colors: active)');
  let composing = false;
  let frame = 0;
  let motionUntil = 0;
  let lastPosition = '';
  let disposed = false;

  const hide = () => {
    delete caret.dataset.visible;
    const currentColor = field.style.getPropertyValue('caret-color');
    if (currentColor === 'transparent') {
      if (originalColor) field.style.setProperty('caret-color', originalColor, originalPriority);
      else field.style.removeProperty('caret-color');
    }
    lastPosition = '';
  };
  const update = () => {
    if (disposed) return;
    if (!field.isConnected || document.activeElement !== field || document.hidden || composing || forcedColors.matches
      || field.selectionStart === null || field.selectionStart !== field.selectionEnd || field.disabled || field.readOnly) { hide(); return; }
    const css = getComputedStyle(field);
    const multiline = field instanceof HTMLTextAreaElement;
    for (const property of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-feature-settings', 'font-variation-settings', 'line-height', 'letter-spacing',
      'word-spacing', 'text-align', 'text-indent', 'text-transform', 'direction', 'tab-size', 'padding', 'border-width', 'border-style', 'word-break', 'overflow-wrap', '-webkit-text-security']) {
      mirror.style.setProperty(property, css.getPropertyValue(property));
    }
    const borderLeft = parseFloat(css.borderLeftWidth) || 0;
    const borderRight = parseFloat(css.borderRightWidth) || 0;
    mirror.style.width = `${field.clientWidth + borderLeft + borderRight}px`;
    mirror.style.whiteSpace = multiline ? 'pre-wrap' : 'pre';
    if (multiline && css.overflowWrap === 'normal') mirror.style.overflowWrap = 'break-word';
    // Nunca duplica o valor de senhas no espelho, nem por um frame.
    const password = field instanceof HTMLInputElement && field.type === 'password';
    text.data = password && field.value.length ? '•'.repeat(field.value.length) : field.value + '\u200b';
    if (password && !field.value.length) mirror.style.setProperty('-webkit-text-security', 'none');
    const range = document.createRange();
    range.setStart(text, Math.min(field.selectionStart, field.value.length));
    range.collapse(true);
    const rect = range.getClientRects()[0];
    const box = field.getBoundingClientRect();
    if (!rect || !rect.height || !field.clientWidth || !box.width || !box.height) { hide(); return; }
    const bounds = mirror.getBoundingClientRect();
    const height = Math.min(parseFloat(css.lineHeight) || rect.height, rect.height);
    const x = rect.left - bounds.left - field.scrollLeft;
    const paddingTop = parseFloat(css.paddingTop) || 0;
    const paddingBottom = parseFloat(css.paddingBottom) || 0;
    const y = multiline ? rect.top - bounds.top - field.scrollTop + (rect.height - height) / 2
      : field.clientTop + paddingTop + (field.clientHeight - paddingTop - paddingBottom - height) / 2;
    const scaleX = box.width / field.offsetWidth;
    const scaleY = box.height / field.offsetHeight;
    const left = box.left + x * scaleX;
    const top = box.top + y * scaleY;
    const drawnHeight = height * scaleY;
    let visibleLeft = Math.max(0, box.left + field.clientLeft * scaleX);
    let visibleRight = Math.min(window.innerWidth, box.left + (field.clientLeft + field.clientWidth) * scaleX);
    let visibleTop = Math.max(0, box.top + field.clientTop * scaleY);
    let visibleBottom = Math.min(window.innerHeight, box.top + (field.clientTop + field.clientHeight) * scaleY);
    // Recorta o cursor nos cards e contêineres que rolam ou ocultam seu conteúdo.
    for (let parent = field.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clipX = /hidden|clip|auto|scroll/.test(style.overflowX);
      const clipY = /hidden|clip|auto|scroll/.test(style.overflowY);
      if (!clipX && !clipY) continue;
      const boundary = parent.getBoundingClientRect();
      if (clipX) { visibleLeft = Math.max(visibleLeft, boundary.left); visibleRight = Math.min(visibleRight, boundary.right); }
      if (clipY) { visibleTop = Math.max(visibleTop, boundary.top); visibleBottom = Math.min(visibleBottom, boundary.bottom); }
    }
    if (left < visibleLeft - 1 || left > visibleRight || top + drawnHeight <= visibleTop || top >= visibleBottom) { hide(); return; }
    // Um modal sobreposto não pode deixar o cursor do campo atrás dele aparecendo por cima.
    const hit = document.elementFromPoint(Math.min(visibleRight - 1, Math.max(visibleLeft + 1, left + 1)), Math.min(visibleBottom - 1, Math.max(visibleTop + 1, top + drawnHeight / 2)));
    if (hit !== field) { hide(); return; }
    Object.assign(caret.style, {
      left: `${left}px`, top: `${top}px`, height: `${drawnHeight}px`,
      clipPath: `inset(${Math.max(0, visibleTop - top)}px 0 ${Math.max(0, top + drawnHeight - visibleBottom)}px 0)`,
    });
    caret.dataset.visible = 'true';
    if (field.style.getPropertyValue('caret-color') !== 'transparent') field.style.setProperty('caret-color', 'transparent');
    const position = `${field.selectionStart}:${text.data}:${x}:${y}`;
    if (position !== lastPosition) {
      for (const animation of caret.getAnimations()) animation.currentTime = 0;
      lastPosition = position;
    }
  };
  const schedule = () => {
    if (frame || disposed) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
      if (performance.now() < motionUntil) schedule();
    });
  };
  const motion = (event: Event) => {
    if (event.target instanceof Element && event.target.contains(field)) {
      motionUntil = performance.now() + 1600;
      schedule();
    }
  };
  const compositionStart = () => { composing = true; hide(); };
  const compositionEnd = () => { composing = false; schedule(); };
  const observer = new ResizeObserver(schedule);
  observer.observe(field);
  for (const event of ['focus', 'input', 'keyup', 'click', 'select', 'pointerup', 'change']) field.addEventListener(event, schedule);
  field.addEventListener('blur', hide);
  field.addEventListener('compositionstart', compositionStart);
  field.addEventListener('compositionend', compositionEnd);
  document.addEventListener('selectionchange', schedule);
  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('scroll', schedule, true);
  document.addEventListener('transitionrun', motion, true);
  document.addEventListener('animationstart', motion, true);
  window.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);
  document.fonts.addEventListener('loadingdone', schedule);
  forcedColors.addEventListener('change', schedule);
  for (let parent: Element | null = field; parent; parent = parent.parentElement) {
    if (parent.getAnimations().some(animation => animation.playState === 'running')) {
      motionUntil = performance.now() + 1600;
      break;
    }
  }
  update();
  if (motionUntil) schedule();
  return {
    update: schedule,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const event of ['focus', 'input', 'keyup', 'click', 'select', 'pointerup', 'change']) field.removeEventListener(event, schedule);
      field.removeEventListener('blur', hide);
      field.removeEventListener('compositionstart', compositionStart);
      field.removeEventListener('compositionend', compositionEnd);
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('visibilitychange', schedule);
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('transitionrun', motion, true);
      document.removeEventListener('animationstart', motion, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      forcedColors.removeEventListener('change', schedule);
      hide();
      mirror.remove();
    },
  };
}

/** Uma única instância global atende também campos inseridos depois, em cards e portais. */
export function installRoundedCarets() {
  if (document.documentElement.dataset.roundedCarets) return;
  document.documentElement.dataset.roundedCarets = 'true';
  let active: TextField | null = null;
  let caret: HTMLSpanElement | null = null;
  let binding: ReturnType<typeof installRoundedCaret> | null = null;
  const release = () => {
    binding?.dispose();
    binding = null;
    caret?.remove();
    caret = null;
    active = null;
  };
  const focus = () => {
    const next = document.activeElement;
    if (next === active) { binding?.update(); return; }
    release();
    if (!supportsRoundedCaret(next) || next.disabled || next.readOnly) return;
    active = next;
    caret = document.createElement('span');
    caret.className = 'app-text-caret';
    caret.dataset.roundedCaretUi = 'true';
    caret.setAttribute('aria-hidden', 'true');
    document.body.append(caret);
    binding = installRoundedCaret(next, caret);
  };
  document.addEventListener('focusin', focus);
  document.addEventListener('focusout', release);
  const observer = new MutationObserver(records => {
    if (!active) { focus(); return; }
    if (!active.isConnected || active.disabled || active.readOnly || !supportsRoundedCaret(active)) { release(); return; }
    if (records.some(record => !(record.target instanceof Element && record.target.closest('[data-rounded-caret-ui]')))) binding?.update();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['value', 'type', 'style', 'class', 'disabled', 'readonly', 'open'] });
  focus();
}
