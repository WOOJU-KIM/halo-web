import type {
  ChunkState,
  CreateJobInput,
  EventKind,
  FtpServer,
  HistoryRecord,
  MonitorSnapshot,
  TransferEvent,
  TransferJob,
  TransferPolicy,
} from './types';

/**
 * ────────────────────────────────────────────────────────────────
 *  데이터 어댑터 (실제 백엔드 연결 지점)
 * ────────────────────────────────────────────────────────────────
 *  실제 전송 시스템 API가 준비되면 endpoint에 URL을 넣으세요.
 *  endpoint가 null이면 아래 시뮬레이션(mock) 상태가 공유 스토어로
 *  동작합니다. 모든 FTP 페이지(모니터/이력/새 전송/설정)가 같은
 *  상태를 보고, 컨트롤 버튼이 실제로 상태를 바꿉니다.
 *
 *  endpoint가 있으면:
 *   - 조회: GET  {endpoint}            → MonitorSnapshot JSON
 *   - 컨트롤: POST {endpoint}/jobs/{id}/pause|resume|cancel|retry
 *   - 생성: POST {endpoint}/jobs       (CreateJobInput)
 *   - 서버: POST {endpoint}/servers, POST {endpoint}/servers/{id}/test
 *   - 정책: PUT  {endpoint}/policy     (TransferPolicy)
 *  응답 형태가 다르면 fetchSnapshot() 안에서 매핑하세요.
 */
export const ADAPTER_CONFIG: {
  endpoint: string | null;
  pollIntervalMs: number;
} = {
  endpoint: null, // 예: 'https://monitor.example.com/api/transfers'
  pollIntervalMs: 1000,
};

type Listener = (snapshot: MonitorSnapshot) => void;

/** 스냅샷 구독. 해제 함수를 반환합니다. */
export function subscribeMonitor(listener: Listener): () => void {
  if (ADAPTER_CONFIG.endpoint) {
    return subscribeRemote(ADAPTER_CONFIG.endpoint, listener);
  }
  return simulation.subscribe(listener);
}

async function fetchSnapshot(endpoint: string): Promise<MonitorSnapshot> {
  const res = await fetch(endpoint);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as MonitorSnapshot;
  return { ...data, isSimulated: false };
}

function subscribeRemote(endpoint: string, listener: Listener): () => void {
  let stopped = false;
  const poll = async () => {
    try {
      const snapshot = await fetchSnapshot(endpoint);
      if (!stopped) listener(snapshot);
    } catch {
      // 연결 실패 시 마지막 화면 유지. 필요하면 여기에 에러 표시를 연결하세요.
    }
  };
  void poll();
  const timer = setInterval(poll, ADAPTER_CONFIG.pollIntervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/** endpoint가 있으면 API로, 없으면 mock 상태를 직접 바꿉니다. */
function control(path: string, body?: unknown, method = 'POST'): boolean {
  const endpoint = ADAPTER_CONFIG.endpoint;
  if (!endpoint) return false;
  void fetch(`${endpoint}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {});
  return true;
}

export function pauseJob(jobId: string): void {
  if (!control(`/jobs/${jobId}/pause`)) simulation.pauseJob(jobId);
}

export function resumeJob(jobId: string): void {
  if (!control(`/jobs/${jobId}/resume`)) simulation.resumeJob(jobId);
}

export function cancelJob(jobId: string): void {
  if (!control(`/jobs/${jobId}/cancel`)) simulation.cancelJob(jobId);
}

/** 실패/취소: 실패한 청크부터 이어받기. 완료: 처음부터 다시 전송. */
export function retryJob(jobId: string): void {
  if (!control(`/jobs/${jobId}/retry`)) simulation.retryJob(jobId);
}

/** 새 전송 작업 생성. 생성된 작업 id 목록을 반환합니다 (mock 기준). */
export function createJobs(inputs: CreateJobInput[]): string[] {
  if (control('/jobs', inputs)) return [];
  return simulation.createJobs(inputs);
}

/** 이력에서 재전송: 실패/취소 기록은 완료 청크를 이어받는 새 작업을 만듭니다. */
export function retransmitFromHistory(record: HistoryRecord): string[] {
  return createJobs([
    {
      fileName: record.fileName,
      source: record.source,
      target: record.target,
      sizeBytes: record.sizeBytes,
      chunkSizeBytes: record.chunkSizeBytes,
      parallelChunks: 4,
      priority: 'normal',
      maxRetries: simulation.policy.autoRetryCount,
      resumeDoneChunks:
        record.result === 'completed' ? 0 : record.doneChunks,
    },
  ]);
}

export function addServer(input: {
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
}): void {
  // 비밀번호는 실제 API 연결 시 서버로만 보내고 화면 상태에는 보관하지 않습니다.
  const { password: _password, ...rest } = input;
  if (!control('/servers', input)) simulation.addServer(rest);
}

/** 연결 테스트. 성공 여부를 반환합니다. */
export async function testServer(serverId: string): Promise<boolean> {
  const endpoint = ADAPTER_CONFIG.endpoint;
  if (endpoint) {
    try {
      const res = await fetch(`${endpoint}/servers/${serverId}/test`, {
        method: 'POST',
      });
      return res.ok;
    } catch {
      return false;
    }
  }
  return simulation.testServer(serverId);
}

export function savePolicy(policy: TransferPolicy): void {
  if (!control('/policy', policy, 'PUT')) simulation.savePolicy(policy);
}

/* ────────────────────────────────────────────────────────────────
 *  시뮬레이션 (mock 공유 스토어)
 *  청크 단위 전송 + 연결 끊김 → 마지막 완료 청크부터 재개,
 *  일시정지/재개/취소/재전송 컨트롤, 이력, 서버, 정책까지
 *  한 상태로 관리합니다. 페이지가 바뀌어도 상태는 유지됩니다.
 * ──────────────────────────────────────────────────────────────── */

const MB = 1024 * 1024;
const GB = 1024 * MB;
const HISTORY_LEN = 60;

interface SimJob extends TransferJob {
  activeChunkBytes: number;
  baseSpeedMBps: number;
  resumeTicksLeft: number;
}

let eventSeq = 0;
let jobSeq = 100;
let historySeq = 0;
let serverSeq = 100;

function makeEvent(jobId: string, kind: EventKind, message: string): TransferEvent {
  eventSeq += 1;
  return { id: `ev-${eventSeq}`, jobId, time: Date.now(), kind, message };
}

function seedChunks(total: number, done: number): ChunkState[] {
  return Array.from({ length: total }, (_, i) => (i < done ? 'done' : 'pending'));
}

function seedJob(
  partial: Omit<
    SimJob,
    'chunks' | 'throughputHistory' | 'activeChunkBytes' | 'resumeTicksLeft' | 'startedAt' | 'priority' | 'parallelChunks' | 'maxRetries'
  > & { totalChunks: number; doneChunks: number },
): SimJob {
  const { totalChunks, doneChunks: done, ...rest } = partial;
  const chunks = seedChunks(totalChunks, done);
  if (rest.status === 'transferring' && done < totalChunks) {
    chunks[done] = 'active';
  }
  if (rest.status === 'failed' && done < totalChunks) {
    chunks[done] = 'failed';
  }
  return {
    ...rest,
    chunks,
    priority: 'normal',
    parallelChunks: 4,
    maxRetries: 5,
    throughputHistory: Array.from({ length: HISTORY_LEN }, () =>
      rest.status === 'transferring'
        ? Math.max(0, rest.baseSpeedMBps * (0.75 + Math.random() * 0.5))
        : 0,
    ),
    activeChunkBytes: 0,
    resumeTicksLeft: 0,
    startedAt: Date.now() - Math.floor(Math.random() * 30 + 5) * 60_000,
  };
}

function seedHistory(
  daysAgo: number,
  hour: number,
  fileName: string,
  sourceHost: string,
  targetHost: string,
  sizeGB: number,
  chunkMB: number,
  result: HistoryRecord['result'],
  doneRatio: number,
  durationMin: number,
  retries: number,
  reason?: string,
): HistoryRecord {
  historySeq += 1;
  const totalChunks = Math.max(1, Math.ceil((sizeGB * 1024) / chunkMB));
  const done = result === 'completed' ? totalChunks : Math.floor(totalChunks * doneRatio);
  const ended = new Date();
  ended.setDate(ended.getDate() - daysAgo);
  ended.setHours(hour, Math.floor(Math.random() * 50), 0, 0);
  const endedAt = ended.getTime();
  const startedAt = endedAt - durationMin * 60_000;
  const avgSpeedMBps =
    durationMin > 0 ? (done * chunkMB) / (durationMin * 60) : 0;
  const timeline = [
    { time: startedAt, message: `전송 시작 — ${totalChunks}개 청크 (청크 ${chunkMB} MB)` },
  ];
  if (retries > 0) {
    timeline.push({
      time: startedAt + durationMin * 20_000,
      message: `연결 끊김 ${retries}회 — 매번 마지막 완료 청크부터 재개`,
    });
  }
  timeline.push({
    time: endedAt,
    message:
      result === 'completed'
        ? `전송 완료 — ${totalChunks}/${totalChunks} 청크, 체크섬 검증 통과`
        : result === 'failed'
          ? `전송 실패 — ${reason ?? '알 수 없는 오류'} (${done}/${totalChunks} 청크 완료)`
          : `사용자 취소 — ${done}/${totalChunks} 청크까지 전송됨`,
  });
  return {
    id: `hist-${historySeq}`,
    fileName,
    source: `ftp://${sourceHost}/${fileName}`,
    target: `ftp://${targetHost}/incoming/${fileName}`,
    sizeBytes: sizeGB * GB,
    chunkSizeBytes: chunkMB * MB,
    totalChunks,
    doneChunks: done,
    result,
    startedAt,
    endedAt,
    avgSpeedMBps,
    retries,
    reason,
    timeline,
  };
}

class Simulation {
  policy: TransferPolicy = {
    defaultChunkSizeMB: 256,
    maxConcurrentJobs: 4,
    autoRetryCount: 5,
    retryIntervalSec: 10,
    checksumVerify: true,
  };

  private jobs: SimJob[] = [
    seedJob({
      id: 'job-1', fileName: 'prod-db-full-backup-20261208.dump',
      source: 'ftp://nas-01/backup/prod-db-full-backup-20261208.dump',
      target: 'ftp://dr-02/incoming/prod-db-full-backup-20261208.dump',
      sizeBytes: 48 * GB, chunkSizeBytes: 256 * MB,
      totalChunks: 192, doneChunks: 121, status: 'transferring',
      speedMBps: 118, baseSpeedMBps: 118, retries: 2,
    }),
    seedJob({
      id: 'job-2', fileName: 'media-archive-2026-q4.tar',
      source: 'ftp://media-01/archive/media-archive-2026-q4.tar',
      target: 'ftp://cold-03/vault/media-archive-2026-q4.tar',
      sizeBytes: 126 * GB, chunkSizeBytes: 512 * MB,
      totalChunks: 252, doneChunks: 64, status: 'transferring',
      speedMBps: 86, baseSpeedMBps: 86, retries: 0,
    }),
    seedJob({
      id: 'job-3', fileName: 'vm-image-golden-v42.qcow2',
      source: 'ftp://build-01/images/vm-image-golden-v42.qcow2',
      target: 'ftp://edge-07/images/vm-image-golden-v42.qcow2',
      sizeBytes: 18 * GB, chunkSizeBytes: 128 * MB,
      totalChunks: 144, doneChunks: 139, status: 'transferring',
      speedMBps: 142, baseSpeedMBps: 142, retries: 1,
    }),
    seedJob({
      id: 'job-4', fileName: 'logs-2026-11-bundle.zip',
      source: 'ftp://log-01/export/logs-2026-11-bundle.zip',
      target: 'ftp://dr-02/incoming/logs-2026-11-bundle.zip',
      sizeBytes: 6 * GB, chunkSizeBytes: 64 * MB,
      totalChunks: 96, doneChunks: 96, status: 'completed',
      speedMBps: 0, baseSpeedMBps: 95, retries: 1,
    }),
    seedJob({
      id: 'job-5', fileName: 'dataset-shard-017.parquet',
      source: 'ftp://data-02/shards/dataset-shard-017.parquet',
      target: 'ftp://ml-01/datasets/dataset-shard-017.parquet',
      sizeBytes: 9 * GB, chunkSizeBytes: 128 * MB,
      totalChunks: 72, doneChunks: 23, status: 'paused',
      speedMBps: 0, baseSpeedMBps: 74, retries: 0,
    }),
    seedJob({
      id: 'job-6', fileName: 'archive-2025-full.tar.zst',
      source: 'ftp://cold-03/archive/archive-2025-full.tar.zst',
      target: 'ftp://nas-01/restore/archive-2025-full.tar.zst',
      sizeBytes: 84 * GB, chunkSizeBytes: 512 * MB,
      totalChunks: 168, doneChunks: 57, status: 'failed',
      speedMBps: 0, baseSpeedMBps: 68, retries: 5,
    }),
  ];

  private history: HistoryRecord[] = [
    seedHistory(0, 3, 'prod-db-full-backup-20261207.dump', 'nas-01', 'dr-02', 47.6, 256, 'completed', 1, 8, 1),
    seedHistory(0, 6, 'edge-config-snapshot-20261208.tar', 'build-01', 'edge-07', 2.4, 64, 'completed', 1, 1, 0),
    seedHistory(1, 3, 'prod-db-full-backup-20261206.dump', 'nas-01', 'dr-02', 47.2, 256, 'completed', 1, 9, 3),
    seedHistory(1, 14, 'media-archive-2026-q3.tar', 'media-01', 'cold-03', 118, 512, 'failed', 0.62, 24, 5, '자동 재시도 5회 초과 (연결 반복 끊김)'),
    seedHistory(2, 3, 'prod-db-full-backup-20261205.dump', 'nas-01', 'dr-02', 46.9, 256, 'completed', 1, 8, 0),
    seedHistory(2, 22, 'vm-image-golden-v41.qcow2', 'build-01', 'edge-07', 17.8, 128, 'completed', 1, 3, 1),
    seedHistory(3, 11, 'dataset-shard-016.parquet', 'data-02', 'ml-01', 9.1, 128, 'cancelled', 0.34, 4, 0, '사용자 취소'),
    seedHistory(4, 3, 'prod-db-full-backup-20261203.dump', 'nas-01', 'dr-02', 46.1, 256, 'completed', 1, 10, 2),
    seedHistory(5, 9, 'logs-2026-10-bundle.zip', 'log-01', 'dr-02', 5.7, 64, 'completed', 1, 2, 0),
    seedHistory(6, 18, 'archive-2024-full.tar.zst', 'cold-03', 'nas-01', 79, 512, 'failed', 0.21, 15, 5, 'target 디스크 공간 부족 (550 응답)'),
    seedHistory(8, 3, 'prod-db-weekly-20261129.dump', 'nas-01', 'cold-03', 45.8, 256, 'completed', 1, 11, 4),
    seedHistory(10, 13, 'media-archive-2026-q2.tar', 'media-01', 'cold-03', 112, 512, 'completed', 1, 26, 2),
    seedHistory(12, 7, 'dataset-shard-015.parquet', 'data-02', 'ml-01', 8.8, 128, 'completed', 1, 3, 1),
    seedHistory(15, 3, 'prod-db-weekly-20261122.dump', 'nas-01', 'cold-03', 45.2, 256, 'completed', 1, 9, 1),
    seedHistory(19, 16, 'vm-image-golden-v40.qcow2', 'build-01', 'edge-07', 17.5, 128, 'cancelled', 0.78, 2, 1, '사용자 취소 (신버전으로 교체)'),
    seedHistory(24, 4, 'archive-2023-full.tar.zst', 'cold-03', 'nas-01', 71, 512, 'completed', 1, 21, 3),
  ].sort((a, b) => b.endedAt - a.endedAt);

  private servers: FtpServer[] = [
    { id: 'srv-nas-01', name: 'nas-01', host: 'nas-01.internal', port: 21, username: 'backup', status: 'connected', lastCheckedAt: Date.now() - 4 * 60_000 },
    { id: 'srv-dr-02', name: 'dr-02', host: 'dr-02.internal', port: 21, username: 'backup', status: 'connected', lastCheckedAt: Date.now() - 4 * 60_000 },
    { id: 'srv-media-01', name: 'media-01', host: 'media-01.internal', port: 2121, username: 'media', status: 'connected', lastCheckedAt: Date.now() - 12 * 60_000 },
    { id: 'srv-cold-03', name: 'cold-03', host: 'cold-03.internal', port: 21, username: 'archive', status: 'connected', lastCheckedAt: Date.now() - 12 * 60_000 },
    { id: 'srv-build-01', name: 'build-01', host: 'build-01.internal', port: 21, username: 'ci', status: 'connected', lastCheckedAt: Date.now() - 26 * 60_000 },
    { id: 'srv-edge-07', name: 'edge-07', host: 'edge-07.internal', port: 21, username: 'deploy', status: 'disconnected', lastCheckedAt: Date.now() - 38 * 60_000 },
    { id: 'srv-data-02', name: 'data-02', host: 'data-02.internal', port: 21, username: 'etl', status: 'connected', lastCheckedAt: Date.now() - 9 * 60_000 },
    { id: 'srv-ml-01', name: 'ml-01', host: 'ml-01.internal', port: 2121, username: 'mlops', status: 'unknown', lastCheckedAt: null },
  ];

  private events: TransferEvent[] = [
    makeEvent('job-6', 'failed', '자동 재시도 5회 초과 — 청크 #58에서 실패 (실패한 청크부터 재전송 가능)'),
    makeEvent('job-4', 'checksum', '체크섬 검증 통과 (SHA-256 일치)'),
    makeEvent('job-4', 'completed', '전송 완료 — 96/96 청크'),
    makeEvent('job-1', 'resumed', '청크 #118부터 재개 (처음부터 다시 받지 않음)'),
    makeEvent('job-1', 'disconnected', '연결 끊김 감지 — 마지막 완료 청크 #117까지 보존'),
    makeEvent('job-3', 'resumed', '청크 #96부터 재개'),
    makeEvent('job-5', 'paused', '사용자 일시정지'),
  ];

  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    if (!this.timer) {
      this.timer = setInterval(() => this.tick(), 1000);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
  }

  private snapshot(): MonitorSnapshot {
    const jobs: TransferJob[] = this.jobs.map(
      ({ activeChunkBytes: _a, baseSpeedMBps: _b, resumeTicksLeft: _c, ...job }) => ({
        ...job,
        chunks: [...job.chunks],
        throughputHistory: [...job.throughputHistory],
      }),
    );
    return {
      jobs,
      events: [...this.events].slice(0, 80),
      history: [...this.history],
      servers: this.servers.map((s) => ({ ...s })),
      policy: { ...this.policy },
      totalThroughputMBps: jobs.reduce((sum, j) => sum + j.speedMBps, 0),
      updatedAt: Date.now(),
      isSimulated: true,
    };
  }

  private emit() {
    const snap = this.snapshot();
    for (const listener of this.listeners) listener(snap);
  }

  private log(jobId: string, kind: EventKind, message: string) {
    this.events = [makeEvent(jobId, kind, message), ...this.events].slice(0, 160);
  }

  private activeCount(): number {
    return this.jobs.filter(
      (j) => j.status === 'transferring' || j.status === 'resuming',
    ).length;
  }

  /** 동시 전송 한도 안에서 대기 작업을 우선순위 순으로 시작 */
  private promoteQueued() {
    const order = { high: 0, normal: 1, low: 2 } as const;
    const queued = this.jobs
      .filter((j) => j.status === 'queued')
      .sort((a, b) => order[a.priority] - order[b.priority] || a.startedAt - b.startedAt);
    for (const job of queued) {
      if (this.activeCount() >= this.policy.maxConcurrentJobs) break;
      const next = job.chunks.findIndex((c) => c !== 'done');
      if (next >= 0) job.chunks[next] = 'active';
      job.status = 'transferring';
      this.log(job.id, 'started', `전송 시작 — 청크 #${next + 1}부터 (완료 청크 ${next}개 보존)`);
    }
  }

  private recordHistory(job: SimJob, result: HistoryRecord['result'], reason?: string) {
    historySeq += 1;
    const done = job.chunks.filter((c) => c === 'done').length;
    const durationSec = Math.max(1, (Date.now() - job.startedAt) / 1000);
    this.history = [
      {
        id: `hist-${historySeq}`,
        fileName: job.fileName,
        source: job.source,
        target: job.target,
        sizeBytes: job.sizeBytes,
        chunkSizeBytes: job.chunkSizeBytes,
        totalChunks: job.chunks.length,
        doneChunks: done,
        result,
        startedAt: job.startedAt,
        endedAt: Date.now(),
        avgSpeedMBps: (done * job.chunkSizeBytes) / MB / durationSec,
        retries: job.retries,
        reason,
        timeline: this.events
          .filter((e) => e.jobId === job.id)
          .slice(0, 8)
          .reverse()
          .map((e) => ({ time: e.time, message: e.message })),
      },
      ...this.history,
    ];
  }

  /* ── 컨트롤 ─────────────────────────────────────────────── */

  pauseJob(jobId: string) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || !['transferring', 'resuming', 'queued'].includes(job.status)) return;
    const active = job.chunks.indexOf('active');
    if (active >= 0) job.chunks[active] = 'pending';
    job.activeChunkBytes = 0;
    job.speedMBps = 0;
    job.status = 'paused';
    this.log(job.id, 'paused', '사용자 일시정지 — 완료 청크는 그대로 유지');
    this.promoteQueued();
    this.emit();
  }

  resumeJob(jobId: string) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || job.status !== 'paused') return;
    job.status = 'queued';
    this.log(job.id, 'resumed', '재개 요청 — 마지막 완료 청크부터 이어받음');
    this.promoteQueued();
    this.emit();
  }

  cancelJob(jobId: string) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || ['completed', 'failed', 'cancelled'].includes(job.status)) return;
    const active = job.chunks.indexOf('active');
    if (active >= 0) job.chunks[active] = 'pending';
    job.activeChunkBytes = 0;
    job.speedMBps = 0;
    job.status = 'cancelled';
    const done = job.chunks.filter((c) => c === 'done').length;
    this.log(job.id, 'cancelled', `사용자 취소 — ${done}/${job.chunks.length} 청크까지 전송됨`);
    this.recordHistory(job, 'cancelled', '사용자 취소');
    this.promoteQueued();
    this.emit();
  }

  retryJob(jobId: string) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || !['failed', 'cancelled', 'completed'].includes(job.status)) return;
    if (job.status === 'completed') {
      job.chunks = job.chunks.map(() => 'pending');
      job.retries = 0;
      job.startedAt = Date.now();
      this.log(job.id, 'retry', '재전송 — 처음부터 다시 전송');
    } else {
      job.chunks = job.chunks.map((c) => (c === 'failed' ? 'pending' : c));
      const next = job.chunks.findIndex((c) => c !== 'done');
      job.retries = 0;
      this.log(
        job.id,
        'retry',
        `재전송 — 실패한 청크 #${next + 1}부터 이어받음 (완료 청크 ${next}개 보존)`,
      );
    }
    job.activeChunkBytes = 0;
    job.status = 'queued';
    this.promoteQueued();
    this.emit();
  }

  createJobs(inputs: CreateJobInput[]): string[] {
    const ids: string[] = [];
    for (const input of inputs) {
      jobSeq += 1;
      const totalChunks = Math.max(1, Math.ceil(input.sizeBytes / input.chunkSizeBytes));
      const done = Math.min(input.resumeDoneChunks ?? 0, totalChunks - 1);
      const job: SimJob = {
        id: `job-${jobSeq}`,
        fileName: input.fileName,
        source: input.source,
        target: input.target,
        sizeBytes: input.sizeBytes,
        chunkSizeBytes: input.chunkSizeBytes,
        chunks: seedChunks(totalChunks, Math.max(0, done)),
        status: 'queued',
        speedMBps: 0,
        retries: 0,
        startedAt: Date.now(),
        throughputHistory: Array.from({ length: HISTORY_LEN }, () => 0),
        priority: input.priority,
        parallelChunks: input.parallelChunks,
        maxRetries: input.maxRetries,
        activeChunkBytes: 0,
        baseSpeedMBps: (60 + Math.random() * 70) * (0.7 + input.parallelChunks * 0.12),
        resumeTicksLeft: 0,
      };
      this.jobs = [job, ...this.jobs];
      ids.push(job.id);
      this.log(
        job.id,
        'queued',
        done > 0
          ? `재전송 등록 — 완료 청크 ${done}개 이어받음, 청크 #${done + 1}부터`
          : `전송 등록 — ${totalChunks}개 청크, 동시 청크 ${input.parallelChunks}개`,
      );
    }
    this.promoteQueued();
    this.emit();
    return ids;
  }

  addServer(input: { name: string; host: string; port: number; username: string }) {
    serverSeq += 1;
    this.servers = [
      ...this.servers,
      { id: `srv-${serverSeq}`, ...input, status: 'unknown', lastCheckedAt: null },
    ];
    this.emit();
  }

  async testServer(serverId: string): Promise<boolean> {
    await new Promise((resolve) => setTimeout(resolve, 900));
    const server = this.servers.find((s) => s.id === serverId);
    if (!server) return false;
    const ok = Math.random() < 0.85;
    server.status = ok ? 'connected' : 'disconnected';
    server.lastCheckedAt = Date.now();
    this.emit();
    return ok;
  }

  savePolicy(policy: TransferPolicy) {
    this.policy = { ...policy };
    this.promoteQueued();
    this.emit();
  }

  /* ── 틱 ─────────────────────────────────────────────────── */

  private tick() {
    this.promoteQueued();
    for (const job of this.jobs) {
      this.tickJob(job);
      job.throughputHistory = [...job.throughputHistory.slice(1), job.speedMBps];
    }
    this.emit();
  }

  private tickJob(job: SimJob) {
    if (job.status === 'resuming') {
      job.speedMBps = 0;
      job.resumeTicksLeft -= 1;
      if (job.resumeTicksLeft <= 0) {
        const next = job.chunks.findIndex((c) => c !== 'done');
        if (next >= 0) job.chunks[next] = 'active';
        job.status = 'transferring';
        this.log(
          job.id,
          'resumed',
          `재연결 성공 — 청크 #${next + 1}부터 재개 (완료 청크 ${next}개 보존)`,
        );
      }
      return;
    }

    if (job.status !== 'transferring') {
      job.speedMBps = 0;
      return;
    }

    // 가끔 연결이 끊긴다 → 재개 대기. 자동 재시도 한도를 넘으면 실패.
    if (Math.random() < 0.012) {
      const active = job.chunks.indexOf('active');
      if (active >= 0) job.chunks[active] = 'pending';
      job.activeChunkBytes = 0;
      job.speedMBps = 0;
      job.retries += 1;
      if (job.retries > job.maxRetries) {
        if (active >= 0) job.chunks[active] = 'failed';
        job.status = 'failed';
        this.log(
          job.id,
          'failed',
          `자동 재시도 ${job.maxRetries}회 초과 — 청크 #${active + 1}에서 실패 (실패한 청크부터 재전송 가능)`,
        );
        this.recordHistory(job, 'failed', `자동 재시도 ${job.maxRetries}회 초과`);
        this.promoteQueued();
        return;
      }
      job.status = 'resuming';
      job.resumeTicksLeft = 2 + Math.floor(Math.random() * 3);
      this.log(
        job.id,
        'disconnected',
        `연결 끊김 — 청크 #${active + 1} 전송 중단, 완료 청크는 그대로 유지 (재시도 ${job.retries}/${job.maxRetries})`,
      );
      return;
    }

    job.speedMBps = Math.max(8, job.baseSpeedMBps * (0.82 + Math.random() * 0.36));

    let budget = job.speedMBps * MB;
    while (budget > 0) {
      const active = job.chunks.indexOf('active');
      if (active < 0) break;
      const remaining = job.chunkSizeBytes - job.activeChunkBytes;
      if (budget < remaining) {
        job.activeChunkBytes += budget;
        budget = 0;
        break;
      }
      budget -= remaining;
      job.activeChunkBytes = 0;

      if (this.policy.checksumVerify && Math.random() < 0.01) {
        job.chunks[active] = 'failed';
        this.log(job.id, 'chunk-failed', `청크 #${active + 1} 체크섬 불일치 — 이 청크만 재전송`);
        job.chunks[active] = 'active';
        break;
      }

      job.chunks[active] = 'done';
      if (active % 16 === 15) {
        this.log(job.id, 'chunk-done', `청크 #${active + 1} 완료 (${active + 1}/${job.chunks.length})`);
      }
      const next = job.chunks.findIndex((c) => c === 'pending');
      if (next < 0) {
        job.status = 'completed';
        job.speedMBps = 0;
        if (this.policy.checksumVerify) {
          this.log(job.id, 'checksum', '전체 파일 체크섬 검증 통과 (SHA-256 일치)');
        }
        this.log(job.id, 'completed', `전송 완료 — ${job.chunks.length}/${job.chunks.length} 청크`);
        this.recordHistory(job, 'completed');
        this.promoteQueued();
        break;
      }
      job.chunks[next] = 'active';
    }
  }
}

const simulation = new Simulation();
