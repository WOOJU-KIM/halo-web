/**
 * FTP 청크 전송 종합 관리 데이터 모델.
 *
 * 실제 백엔드 API가 붙으면 이 타입 형태로 응답을 매핑하면 됩니다.
 * (data/adapter.ts의 ADAPTER_CONFIG.endpoint 참고)
 */

export type JobStatus =
  | 'queued' // 대기 중 (동시 전송 한도 초과)
  | 'transferring' // 전송 중
  | 'resuming' // 재개 대기 (연결 끊김 후 재연결 중)
  | 'completed' // 완료
  | 'failed' // 실패
  | 'paused' // 일시정지
  | 'cancelled'; // 취소됨

export type ChunkState =
  | 'done' // 전송 완료 + 검증됨
  | 'active' // 지금 전송 중
  | 'pending' // 대기
  | 'failed'; // 실패 (재전송 예정)

export type Priority = 'high' | 'normal' | 'low';

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: '높음',
  normal: '보통',
  low: '낮음',
};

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
  priority: Priority;
  /** 동시 전송 청크 수 */
  parallelChunks: number;
  /** 실패 시 자동 재시도 최대 횟수 */
  maxRetries: number;
}

export type EventKind =
  | 'started'
  | 'queued'
  | 'chunk-done'
  | 'disconnected'
  | 'resumed'
  | 'chunk-failed'
  | 'checksum'
  | 'completed'
  | 'failed'
  | 'paused'
  | 'cancelled'
  | 'retry';

export interface TransferEvent {
  id: string;
  jobId: string;
  time: number;
  kind: EventKind;
  message: string;
}

/** 전송 이력 한 건 (종료된 전송 기록) */
export interface HistoryRecord {
  id: string;
  fileName: string;
  source: string;
  target: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  totalChunks: number;
  doneChunks: number;
  result: 'completed' | 'failed' | 'cancelled';
  startedAt: number;
  endedAt: number;
  /** 평균 속도 (MB/s) */
  avgSpeedMBps: number;
  /** 재개(재시도) 횟수 */
  retries: number;
  /** 실패/취소 사유 (완료면 없음) */
  reason?: string;
  /** 상세 타임라인 */
  timeline: { time: number; message: string }[];
}

/** 등록된 FTP 서버 */
export interface FtpServer {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  status: 'connected' | 'disconnected' | 'unknown';
  lastCheckedAt: number | null;
}

/** 전송 정책 설정 */
export interface TransferPolicy {
  defaultChunkSizeMB: number;
  maxConcurrentJobs: number;
  autoRetryCount: number;
  retryIntervalSec: number;
  checksumVerify: boolean;
}

/** 새 전송 생성 입력 (파일 1개 = 작업 1개) */
export interface CreateJobInput {
  fileName: string;
  source: string;
  target: string;
  sizeBytes: number;
  chunkSizeBytes: number;
  parallelChunks: number;
  priority: Priority;
  maxRetries: number;
  /** 재전송 시 이미 완료된 청크 수 (실패한 청크부터 이어받기) */
  resumeDoneChunks?: number;
}

export interface MonitorSnapshot {
  jobs: TransferJob[];
  events: TransferEvent[];
  history: HistoryRecord[];
  servers: FtpServer[];
  policy: TransferPolicy;
  /** 전체 처리량 합계 (MB/s) */
  totalThroughputMBps: number;
  updatedAt: number;
  /** mock 시뮬레이션 데이터인지 여부 */
  isSimulated: boolean;
}

export const STATUS_LABEL: Record<JobStatus, string> = {
  queued: '대기 중',
  transferring: '전송 중',
  resuming: '재개 대기',
  completed: '완료',
  failed: '실패',
  paused: '일시정지',
  cancelled: '취소됨',
};

export const RESULT_LABEL: Record<HistoryRecord['result'], string> = {
  completed: '완료',
  failed: '실패',
  cancelled: '취소',
};

/** target/source 경로(ftp://host/path)에서 호스트 부분만 추출. 파싱 실패 시 경로 원문. */
export function hostOfPath(path: string): string {
  const match = path.match(/^ftp:\/\/([^/:]+)/i);
  return match ? match[1] : path;
}

/**
 * 작업/이력의 목적지(target) 호스트에 해당하는 등록 서버를 찾습니다.
 * target 호스트는 서버 이름(dr-02)이나 실제 호스트(dr-02.internal)일 수 있습니다.
 */
export function destinationServer(
  target: string,
  servers: FtpServer[],
): FtpServer | null {
  const host = hostOfPath(target);
  return (
    servers.find(
      (s) => s.name === host || s.host === host || s.host.startsWith(`${host}.`),
    ) ?? null
  );
}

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

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${s % 60}초`;
  const h = Math.floor(m / 60);
  return `${h}시간 ${m % 60}분`;
}

export function formatClock(time: number): string {
  return new Date(time).toLocaleTimeString('ko-KR', { hour12: false });
}

export function formatDateTime(time: number): string {
  return new Date(time).toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
