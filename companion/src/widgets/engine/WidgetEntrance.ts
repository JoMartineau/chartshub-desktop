import type { WidgetEntranceAnimation } from '../../core/types/Widget.js';

const motions: Record<Exclude<WidgetEntranceAnimation, 'none' | 'letter-wave'>, {
  entrance: Keyframe[];
  continuous?: Keyframe[];
  duration?: number;
}> = {
  fade: {
    entrance: [{ opacity: 0 }, { opacity: 1 }],
    continuous: [{ opacity: 1 }, { opacity: 0.84 }, { opacity: 1 }],
  },
  'slide-up': {
    entrance: [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'translateY(0)' }],
    continuous: [{ transform: 'translateY(0)' }, { transform: 'translateY(0.12em)' }, { transform: 'translateY(-0.14em)' }, { transform: 'translateY(0)' }],
  },
  'zoom-in': {
    entrance: [{ opacity: 0, transform: 'scale(0.88)' }, { opacity: 1, transform: 'scale(1)' }],
    continuous: [{ transform: 'scale(1)' }, { transform: 'scale(0.96)' }, { transform: 'scale(1.04)' }, { transform: 'scale(1)' }],
  },
  pulse: {
    entrance: [{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }],
    duration: 640,
  },
  sway: {
    entrance: [{ transform: 'translateX(0)' }, { transform: 'translateX(-0.16em)' }, { transform: 'translateX(0.16em)' }, { transform: 'translateX(0)' }],
    duration: 740,
  },
  bounce: {
    entrance: [{ transform: 'translateY(0)' }, { transform: 'translateY(-0.24em)', offset: 0.28 },
      { transform: 'translateY(0)', offset: 0.58 }, { transform: 'translateY(-0.08em)', offset: 0.71 }, { transform: 'translateY(0)', offset: 0.86 },
      { transform: 'translateY(0)' }],
    duration: 650,
  },
};

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const WAVE_LIMIT = 48;
const WAVE_DURATION = 390;
const WAVE_STEP = 21;
const waveFrames = [
  { transform: 'translateY(0)' },
  { transform: 'translateY(-0.24em)', offset: 0.42 },
  { transform: 'translateY(0)' },
];

/** Letter positions include whitespace and use graphemes, not UTF-16 units. */
export function splitWidgetLetters(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), part => part.segment);
  const letters: string[] = [];
  for (const codePoint of text) {
    const previous = letters.at(-1);
    const continues = previous && (/[\p{Grapheme_Extend}\p{Emoji_Modifier}\u200d]/u.test(codePoint) || previous.endsWith('\u200d')
      || codePoint === '\n' && previous === '\r' || /^\p{Regional_Indicator}$/u.test(previous) && /^\p{Regional_Indicator}$/u.test(codePoint));
    if (continues) letters[letters.length - 1] = previous + codePoint;
    else letters.push(codePoint);
  }
  return letters;
}

export function playWidgetEntrance(element: HTMLElement, mode: WidgetEntranceAnimation,
  { loop = false, speed = 1 }: { loop?: boolean; speed?: number } = {}): Pick<Animation, 'cancel'> | undefined {
  if (mode === 'none' || typeof element.animate !== 'function'
    || element.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
  const rate = Number.isFinite(speed) ? Math.min(2, Math.max(0.5, speed)) : 1;
  if (mode === 'letter-wave') {
    const letters = Array.from(element.querySelectorAll<HTMLElement>('[data-widget-letter]')).slice(0, WAVE_LIMIT);
    if (!letters.length) return undefined;
    const cycle = Math.max(1200, (letters.length - 1) * WAVE_STEP + WAVE_DURATION + 400);
    const animations = letters.map((letter, index) => {
      letter.style.display = 'inline-block';
      const start = index * WAVE_STEP;
      if (!loop) return letter.animate(waveFrames, {
        id: 'widget-letter-wave', duration: WAVE_DURATION / rate, delay: Math.min(start, 360) / rate, easing: 'ease-in-out',
      });
      // Each letter rises and rests at a different point in the same repeating cycle.
      return letter.animate([
        { transform: 'translateY(0)', offset: 0 },
        { transform: 'translateY(0)', offset: start / cycle, easing: 'ease-in-out' },
        { transform: 'translateY(-0.24em)', offset: (start + WAVE_DURATION * 0.42) / cycle, easing: 'ease-in-out' },
        { transform: 'translateY(0)', offset: (start + WAVE_DURATION) / cycle },
        { transform: 'translateY(0)', offset: 1 },
      ], { id: 'widget-letter-wave', duration: cycle / rate, iterations: Infinity });
    });
    return { cancel: () => { for (const animation of animations) animation.cancel(); } };
  }
  const { entrance, continuous, duration = 320 } = motions[mode];
  if (loop) return element.animate(continuous ?? entrance, {
    id: 'widget-text-loop', duration: 1500 / rate, iterations: Infinity, easing: 'ease-in-out',
  });
  return element.animate(entrance, { id: 'widget-entrance', duration: duration / rate, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
