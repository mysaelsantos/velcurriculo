import { dictationChange, dictationWordDelay } from '../../shared/voiceReveal';

/**
 * Espelho visual efêmero. O textarea mantém o valor completo, seleção, acessibilidade e envio
 * nativos; só a pintura das palavras usa o mesmo `vword` do chat. Nunca simula digitação.
 * O pai do textarea deve ter position: relative.
 */
export class DictationTextPresentation {
  private overlay: HTMLDivElement | null = null;
  private textarea: HTMLTextAreaElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private observer: ResizeObserver | null = null;
  private words = new Map<string, HTMLSpanElement>();
  private spaces = new Map<string, Text>();
  private originalFill = '';
  private originalFillPriority = '';
  private media: MediaQueryList | null = null;

  reveal(textarea: HTMLTextAreaElement, previous: string, next: string) {
    if (!next || previous === next) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { this.clear(); return; }
    const change = dictationChange(previous, next);
    if (change.start === change.end) { this.clear(); return; }
    if (this.textarea !== textarea) this.clear();
    if (!this.overlay) {
      const parent = textarea.parentElement;
      if (!parent || getComputedStyle(parent).position === 'static') return;
      this.textarea = textarea;
      this.originalFill = textarea.style.getPropertyValue('-webkit-text-fill-color');
      this.originalFillPriority = textarea.style.getPropertyPriority('-webkit-text-fill-color');
      this.overlay = document.createElement('div');
      this.overlay.className = 'vel-voice-transcript';
      this.overlay.setAttribute('aria-hidden', 'true');
      parent.appendChild(this.overlay);
      textarea.style.setProperty('-webkit-text-fill-color', 'transparent');
      textarea.addEventListener('scroll', this.sync);
      // Uma ação manual devolve a pintura nativa imediatamente, sem esperar a animação.
      for (const type of ['beforeinput', 'pointerdown', 'keydown', 'compositionstart']) textarea.addEventListener(type, this.clear);
      this.media = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.media.addEventListener('change', this.clear);
      this.observer = new ResizeObserver(this.sync);
      this.observer.observe(textarea);
    }

    const tokens = next.match(/\s+|\S+/gu) ?? [];
    let offset = 0;
    const changedWords = tokens.filter(token => {
      const start = offset;
      offset += token.length;
      return /\S/u.test(token) && start < change.end && offset > change.start;
    }).length;
    offset = 0;
    let index = 0;
    const kept = new Map<string, HTMLSpanElement>();
    const keptSpaces = new Map<string, Text>();
    const nodes: Node[] = [];
    for (const token of tokens) {
      const start = offset;
      offset += token.length;
      const key = `${start}:${token}`;
      if (/^\s+$/u.test(token)) {
        const space = this.spaces.get(key) ?? document.createTextNode(token);
        keptSpaces.set(key, space);
        nodes.push(space);
        continue;
      }
      const word = this.words.get(key) ?? document.createElement('span');
      word.textContent = token;
      if (!this.words.has(key) && start < change.end && offset > change.start) {
        word.className = 'vel-voice-word';
        word.style.animation = `vword .6s cubic-bezier(.23,1,.32,1) ${dictationWordDelay(index++, changedWords)}s both`;
      }
      kept.set(key, word);
      nodes.push(word);
    }
    this.words = kept;
    this.spaces = keptSpaces;
    // Textarea mantém uma linha vazia depois do último Enter; um div precisa de um marcador.
    if (next.endsWith('\n')) nodes.push(document.createTextNode('\u200b'));
    // Não destaca as palavras existentes do DOM: isso reiniciaria suas animações CSS.
    nodes.forEach((node, i) => {
      const current = this.overlay!.childNodes[i];
      if (current !== node) this.overlay!.insertBefore(node, current ?? null);
    });
    while (this.overlay.childNodes.length > nodes.length) this.overlay.lastChild?.remove();
    this.sync();
    clearTimeout(this.timer);
    this.timer = setTimeout(this.clear, 1650);
  }

  private sync = () => {
    const textarea = this.textarea;
    const overlay = this.overlay;
    if (!textarea || !overlay) return;
    const css = getComputedStyle(textarea);
    for (const name of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'line-height', 'letter-spacing',
      'word-spacing', 'text-align', 'text-indent', 'text-transform', 'direction', 'tab-size', 'padding', 'border-width', 'border-style', 'color', 'opacity']) {
      overlay.style.setProperty(name, css.getPropertyValue(name));
    }
    Object.assign(overlay.style, {
      position: 'absolute', left: `${textarea.offsetLeft}px`, top: `${textarea.offsetTop}px`,
      width: `${textarea.clientWidth + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth)}px`, height: `${textarea.offsetHeight}px`, boxSizing: 'border-box',
      pointerEvents: 'none', overflow: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: css.overflowWrap === 'anywhere' ? 'anywhere' : 'break-word',
      borderColor: 'transparent', zIndex: css.zIndex === 'auto' ? '1' : css.zIndex,
    });
    overlay.scrollTop = textarea.scrollTop;
    overlay.scrollLeft = textarea.scrollLeft;
  };

  clear = () => {
    clearTimeout(this.timer);
    this.observer?.disconnect();
    this.observer = null;
    this.media?.removeEventListener('change', this.clear);
    this.media = null;
    if (this.textarea) {
      if (this.originalFill) this.textarea.style.setProperty('-webkit-text-fill-color', this.originalFill, this.originalFillPriority);
      else this.textarea.style.removeProperty('-webkit-text-fill-color');
      this.textarea.removeEventListener('scroll', this.sync);
      for (const type of ['beforeinput', 'pointerdown', 'keydown', 'compositionstart']) this.textarea.removeEventListener(type, this.clear);
    }
    this.overlay?.remove();
    this.overlay = null;
    this.textarea = null;
    this.words.clear();
    this.spaces.clear();
  };
}
