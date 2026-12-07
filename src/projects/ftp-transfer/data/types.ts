/**
 * FTP 청크 전송 모니터 데이터 모델.
 *
 * 실제 백엔드 API가 붙으면 이 타입 형태로 응답을 매핑하면 됩니다.
 * (src/data/adapter.ts의 ADAPTER_CONFIG.endpoint 참고)
 */

export type JobStatus =
  | 'transferring' // 전송 중
  | 'resuming' // 재개 대기 (연결 끊김 후 재연결 중)
  | 'completed' // 완료
  | 'failed' // 실패
  | 'paused'; // 일시정지

export type ChunkState =
  | 'done' // 전송 완료 + 검증됨
  | 'active' // 지금 전송 중
  | 'pending' // 대기
  | 'failed'; // 실패 (재전송 예정)

export interface TransferJob {
  id: string;
  fileName: string;
  /** source 경로 (예: ftp://nas-01/backup/db.dump) */
  source: string;
  /** target 경로 (예: ftp://dr-02/incoming/db.dump) */
  target: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  /** 청크별 상태. 길이가 전체 청크 수와 같습니다. */
  chunks: ChunkState[];
  status: JobStatus;
  /** 현재 속도 (MB/s). 전송 중이 아니면 0. */
  speedMBps: number;
  /** 연결 끊김 후 재개한 횟수 */
  retries: number;
  startedAt: number;
  /** 최근 처리량 히스토리 (MB/s, 1초 간격, 오래된 것부터) */
  throughputHistory: number[];
}

export type EventKind =
  | 'started'
  | 'chunk-done'
  | 'disconnected'
  | 'resumed'
  | 'chunk-failed'
  | 'checksum'
  | 'completed'
  | 'failed'
  | 'paused';

export interface TransferEvent {
  id: string;
  jobId: string;
  time: number;
  kind: EventKind;
  message: string;
}

export interface MonitorSnapshot {
  jobs: TransferJob[];
  events: TransferEvent[];
  /** 전체 처리량 합계 (MB/s) */
  totalThroughputMBps: number;
  updatedAt: number;
  /** mock 시뮬레이션 데이터인지 여부 */
  isSimulated: boolean;
}

export const STATUS_LABEL: Record<JobStatus, string> = {
  transferring: '전송 중',
  resuming: '재개 대기',
  completed: '완료',
  failed: '실패',
  paused: '일시정지',
};

export function doneChunks(job: TransferJob): number {
  return job.chunks.filter((c) => c === 'done').length;
}

export function progressRatio(job: TransferJob): number {
  if (job.chunks.length === 0) return 0;
  return doneChunks(job) / job.chunks.length;
}

/** 남은 바이트 / 현재 속도 기준 ETA(초). 계산 불가면 null. */
export function etaSeconds(job: TransferJob): number | null {
  if (job.status === 'completed') return 0;
  if (job.speedMBps <= 0) return null;
  const remainingBytes = job.sizeBytes * (1 - progressRatio(job));
  return remainingBytes / (job.speedMBps * 1024 * 1024);
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds <= 0) return '완료';
  const s = Math.round(seconds);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${s % 60}초`;
  const h = Math.floor(m / 60);
  return `${h}시간 ${m % 60}분`;
}

export function formatClock(time: number): string {
  return new Date(time).toLocaleTimeString('ko-KR', { hour12: false });
}
