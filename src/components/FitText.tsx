import { useLayoutEffect, useRef, type ReactNode } from 'react';

/**
 * Text on one line (or up to `lines`, wrapping first), its font shrunk until it
 * fits (down to `min` px).
 */
export function FitText({
  children,
  max,
  min = 7,
  lines = 1,
  className = '',
}: {
  children: ReactNode;
  /** Largest size in px; left out, the size the classes give (so sm: sizes work). */
  max?: number;
  min?: number;
  /** Lines it may wrap onto before it shrinks (a long team name on a card). */
  lines?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = max === undefined ? '' : `${max}px`;
      let size = parseFloat(getComputedStyle(el).fontSize) || 11;
      const tooBig = () => {
        if (el.scrollWidth > el.clientWidth + 0.5) return true;
        if (lines < 2) return false;
        const lh = parseFloat(getComputedStyle(el).lineHeight) || size * 1.2;
        return el.scrollHeight > lh * lines + 1;
      };
      while (tooBig() && size > min) {
        size -= 0.5;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [children, max, min, lines]);
  return (
    <span
      ref={ref}
      className={`block w-full overflow-hidden ${lines > 1 ? 'whitespace-normal' : 'whitespace-nowrap'} ${className}`}
      style={max === undefined ? undefined : { fontSize: max }}
    >
      {children}
    </span>
  );
}
