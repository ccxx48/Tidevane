import { useId } from 'react';
import { formatSpeed } from '../lib/format';
import { useI18n } from '../lib/i18n';

interface SpeedChartProps {
  speed: number;
  samples: number[];
  active: boolean;
}

const VIEW_WIDTH = 220;
const VIEW_HEIGHT = 34;
const TOP_PADDING = 5;
const BOTTOM_PADDING = 2;

function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return step * base;
}

interface Point {
  x: number;
  y: number;
}

function smoothLine(points: Point[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[Math.min(points.length - 1, index + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(TOP_PADDING, Math.min(VIEW_HEIGHT - BOTTOM_PADDING, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(TOP_PADDING, Math.min(VIEW_HEIGHT - BOTTOM_PADDING, p2.y - (p3.y - p1.y) / 6));
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function SpeedChart({ speed, samples, active }: SpeedChartProps) {
  const { t } = useI18n();
  const gradientId = `speed-gradient-${useId().replace(/:/g, '')}`;
  const safeSamples = samples.length > 1 ? samples : [0, 0];
  const peak = Math.max(...safeSamples, speed, 1);
  const ceiling = niceCeiling(peak);
  const baseline = VIEW_HEIGHT - BOTTOM_PADDING;
  const plotHeight = baseline - TOP_PADDING;
  const points: Point[] = safeSamples.map((value, index) => ({
    x: (index / (safeSamples.length - 1)) * VIEW_WIDTH,
    y: baseline - Math.min(1, Math.max(0, value / ceiling)) * plotHeight,
  }));
  const linePath = smoothLine(points);
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${VIEW_WIDTH.toFixed(2)} ${baseline.toFixed(2)} L 0 ${baseline.toFixed(2)} Z`;
  const live = active || speed > 0;
  const speedText = formatSpeed(speed);

  return (
    <div
      className={`speed-chart${live ? ' is-active' : ''}`}
      role="img"
      aria-label={t('speed.aria', { speed: speedText })}
    >
      <div className="speed-chart-head">
        <span className="speed-chart-label">
          <span className="speed-chart-pulse" aria-hidden="true" />
          {t('speed.label')}
        </span>
        <strong className="speed-chart-value mono">{speedText}</strong>
      </div>
      <svg
        className="speed-chart-canvas"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
            <stop offset="62%" stopColor="var(--accent)" stopOpacity="0.12" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          className="speed-chart-guide"
          x1="0"
          y1={baseline}
          x2={VIEW_WIDTH}
          y2={baseline}
        />
        <path className="speed-chart-area" d={areaPath} fill={`url(#${gradientId})`} />
        <path className="speed-chart-line" d={linePath} />
        <circle className="speed-chart-dot" cx={last.x} cy={last.y} r="2.2" />
      </svg>
    </div>
  );
}
