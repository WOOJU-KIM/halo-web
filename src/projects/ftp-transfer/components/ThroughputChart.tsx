/**
 * 처리량 스파크라인 (최근 60초, MB/s).
 * 외부 차트 라이브러리 없이 SVG로 그립니다. 색상은 Astryx 토큰 사용.
 */
export function ThroughputChart({
  history,
  height = 72,
}: {
  history: number[];
  height?: number;
}) {
  const width = 560;
  const max = Math.max(10, ...history) * 1.15;
  const stepX = width / Math.max(1, history.length - 1);
  const points = history.map((v, i) => {
    const x = i * stepX;
    const y = height - 4 - (v / max) * (height - 12);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `0,${height} ${line} ${width},${height}`;
  const last = points[points.length - 1];

  return (
    <svg
      className="throughput-chart"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="최근 60초 처리량 그래프"
    >
      <polygon points={area} className="throughput-chart-area" />
      <polyline points={line} className="throughput-chart-line" />
      {last && <circle cx={last[0]} cy={last[1]} r={3} className="throughput-chart-dot" />}
    </svg>
  );
}
