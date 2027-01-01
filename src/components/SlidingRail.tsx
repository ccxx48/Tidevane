import { type CSSProperties, useCallback, useLayoutEffect, useState } from 'react';

interface RailMetrics {
  top: number;
  left: number;
  height: number;
}

/**
 * Tracks the active item inside a vertical button group and returns the position
 * of a single shared rail. The rail keeps the exact height of half the active
 * button and is animated by CSS transitions whenever the active item changes.
 */
export function useSlidingRail<T extends HTMLElement>(activeKey: string, inset: number) {
  const [container, setContainer] = useState<T | null>(null);
  const [metrics, setMetrics] = useState<RailMetrics | null>(null);

  const measure = useCallback(() => {
    if (!container) return;
    const active = container.querySelector<HTMLElement>('.is-active');
    if (!active) return;
    if (active.offsetWidth === 0 || active.offsetHeight === 0) return;
    /* offset* ignores transforms used by entrance animations, so the rail
       never gets measured mid-slide and lands exactly inside the button. */
    const height = active.offsetHeight * 0.5;
    const top = active.offsetTop + (active.offsetHeight - height) / 2;
    const left = active.offsetLeft + inset;
    setMetrics((prev) => {
      if (
        prev &&
        Math.abs(prev.top - top) < 0.25 &&
        Math.abs(prev.left - left) < 0.25 &&
        Math.abs(prev.height - height) < 0.25
      ) {
        return prev;
      }
      return { top, left, height };
    });
  }, [container, inset]);

  useLayoutEffect(() => {
    measure();
  }, [measure, activeKey]);

  useLayoutEffect(() => {
    if (!container) return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const active = container.querySelector<HTMLElement>('.is-active');
    if (active) observer.observe(active);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [container, measure, activeKey]);

  const railStyle: CSSProperties | undefined = metrics
    ? {
        transform: `translate3d(0, ${metrics.top}px, 0)`,
        left: `${metrics.left}px`,
        height: `${metrics.height}px`,
      }
    : undefined;

  return { groupRef: setContainer, railStyle };
}

export function SlidingRail({ style }: { style?: CSSProperties }) {
  if (!style) return null;
  return <span className="sliding-rail" aria-hidden="true" style={style} />;
}
