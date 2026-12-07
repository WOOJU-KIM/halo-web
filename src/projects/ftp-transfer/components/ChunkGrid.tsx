import type { ChunkState } from '../data/types';

const STATE_LABEL: Record<ChunkState, string> = {
  done: '완료',
  active: '전송 중',
  pending: '대기',
  failed: '실패',
};

/**
 * 청크 그리드: 청크 하나가 셀 하나.
 * 색상은 Astryx 테마 토큰(var(--color-*))을 사용해 라이트/다크 모두 대응합니다.
 */
export function ChunkGrid({ chunks }: { chunks: ChunkState[] }) {
  return (
    <div className="chunk-grid" role="img" aria-label={`전체 ${chunks.length}개 청크 상태`}>
      {chunks.map((state, i) => (
        <span
          key={i}
          className={`chunk-cell chunk-cell--${state}`}
          title={`청크 #${i + 1} · ${STATE_LABEL[state]}`}
        />
      ))}
    </div>
  );
}

export function ChunkLegend() {
  const states: ChunkState[] = ['done', 'active', 'pending', 'failed'];
  return (
    <div className="chunk-legend">
      {states.map((state) => (
        <span key={state} className="chunk-legend-item">
          <span className={`chunk-cell chunk-cell--${state}`} />
          {STATE_LABEL[state]}
        </span>
      ))}
    </div>
  );
}
