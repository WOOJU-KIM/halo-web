import type {
  ChunkState,
  EventKind,
  MonitorSnapshot,
  TransferEvent,
  TransferJob,
} from './types';

/**
 * ────────────────────────────────────────────────────────────────
 *  데이터 어댑터 (실제 백엔드 연결 지점)
 * ────────────────────────────────────────────────────────────────
 *  실제 전송 시스템 API가 준비되면 endpoint에 URL을 넣으세요.
 *  endpoint가 null이면 아래 시뮬레이션(mock) 데이터가 1초마다
 *  갱신되며 화면에 표시됩니다.
 *
 *  API 응답은 MonitorSnapshot 형태(JSON)를 기대합니다.
 *  형태가 다르면 fetchSnapshot() 안에서 매핑하세요.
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

/* ────────────────────────────────────────────────────────────────
 *  시뮬레이션 (mock)
 *  청크 단위 전송 + 연결 끊김 → 마지막 완료 청크부터 재개하는
 *  동작이 화면에서 보이도록 만든 가짜 데이터 생성기입니다.
 * ──────────────────────────────────────────────────────────────── */

const MB = 1024 * 1024;
const HISTORY_LEN = 60;

interface SimJob extends TransferJob {
  /** 현재 전송 중인 청크의 진행 바이트 */
  activeChunkBytes: number;
  /** 목표 속도 (MB/s) — 실제 속도는 이 값 주변에서 흔들림 */
  baseSpeedMBps: number;
  /** 재개 대기 남은 틱 수 */
  resumeTicksLeft: number;
}

let eventSeq = 0;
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
    'chunks' | 'throughputHistory' | 'activeChunkBytes' | 'resumeTicksLeft' | 'startedAt'
  > & { totalChunks: number; doneChunks: number },
): SimJob {
  const { totalChunks, doneChunks: done, ...rest } = partial;
  const chunks = seedChunks(totalChunks, done);
  if (rest.status === 'transferring' && done < totalChunks) {
    chunks[done] = 'active';
  }
  return {
    ...rest,
    chunks,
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

class Simulation {
  private jobs: SimJob[] = [
    seedJob({
      id: 'job-1',
      fileName: 'prod-db-full-backup-20261208.dump',
      source: 'ftp://nas-01/backup/prod-db-full-backup-20261208.dump',
      target: 'ftp://dr-02/incoming/prod-db-full-backup-20261208.dump',
      sizeBytes: 48 * 1024 * MB,
      chunkSizeBytes: 256 * MB,
      totalChunks: 192,
      doneChunks: 121,
      status: 'transferring',
      speedMBps: 118,
      baseSpeedMBps: 118,
      retries: 2,
    }),
    seedJob({
      id: 'job-2',
      fileName: 'media-archive-2026-q4.tar',
      source: 'ftp://media-01/archive/media-archive-2026-q4.tar',
      target: 'ftp://cold-03/vault/media-archive-2026-q4.tar',
      sizeBytes: 126 * 1024 * MB,
      chunkSizeBytes: 512 * MB,
      totalChunks: 252,
      doneChunks: 64,
      status: 'transferring',
      speedMBps: 86,
      baseSpeedMBps: 86,
      retries: 0,
    }),
    seedJob({
      id: 'job-3',
      fileName: 'vm-image-golden-v42.qcow2',
      source: 'ftp://build-01/images/vm-image-golden-v42.qcow2',
      target: 'ftp://edge-07/images/vm-image-golden-v42.qcow2',
      sizeBytes: 18 * 1024 * MB,
      chunkSizeBytes: 128 * MB,
      totalChunks: 144,
      doneChunks: 139,
      status: 'transferring',
      speedMBps: 142,
      baseSpeedMBps: 142,
      retries: 1,
    }),
    seedJob({
      id: 'job-4',
      fileName: 'logs-2026-11-bundle.zip',
      source: 'ftp://log-01/export/logs-2026-11-bundle.zip',
      target: 'ftp://dr-02/incoming/logs-2026-11-bundle.zip',
      sizeBytes: 6 * 1024 * MB,
      chunkSizeBytes: 64 * MB,
      totalChunks: 96,
      doneChunks: 96,
      status: 'completed',
      speedMBps: 0,
      baseSpeedMBps: 95,
      retries: 1,
    }),
    seedJob({
      id: 'job-5',
      fileName: 'dataset-shard-017.parquet',
      source: 'ftp://data-02/shards/dataset-shard-017.parquet',
      target: 'ftp://ml-01/datasets/dataset-shard-017.parquet',
      sizeBytes: 9 * 1024 * MB,
      chunkSizeBytes: 128 * MB,
      totalChunks: 72,
      doneChunks: 23,
      status: 'paused',
      speedMBps: 0,
      baseSpeedMBps: 74,
      retries: 0,
    }),
  ];

  private events: TransferEvent[] = [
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
      totalThroughputMBps: jobs.reduce((sum, j) => sum + j.speedMBps, 0),
      updatedAt: Date.now(),
      isSimulated: true,
    };
  }

  private log(jobId: string, kind: EventKind, message: string) {
    this.events = [makeEvent(jobId, kind, message), ...this.events].slice(0, 120);
  }

  private tick() {
    for (const job of this.jobs) {
      this.tickJob(job);
      job.throughputHistory = [...job.throughputHistory.slice(1), job.speedMBps];
    }
    const snap = this.snapshot();
    for (const listener of this.listeners) listener(snap);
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

    // 가끔 연결이 끊긴다 → 재개 대기로 전환 (청크 상태는 그대로 보존)
    if (Math.random() < 0.012) {
      const active = job.chunks.indexOf('active');
      if (active >= 0) job.chunks[active] = 'pending';
      job.activeChunkBytes = 0;
      job.status = 'resuming';
      job.resumeTicksLeft = 2 + Math.floor(Math.random() * 3);
      job.retries += 1;
      job.speedMBps = 0;
      this.log(
        job.id,
        'disconnected',
        `연결 끊김 — 청크 #${active + 1} 전송 중단, 완료 청크는 그대로 유지`,
      );
      return;
    }

    // 속도 흔들림
    job.speedMBps = Math.max(
      8,
      job.baseSpeedMBps * (0.82 + Math.random() * 0.36),
    );

    // 이번 틱에 보낸 바이트만큼 청크 진행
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

      // 드물게 청크 검증 실패 → 해당 청크만 재전송
      if (Math.random() < 0.01) {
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
        this.log(job.id, 'checksum', '전체 파일 체크섬 검증 통과 (SHA-256 일치)');
        this.log(job.id, 'completed', `전송 완료 — ${job.chunks.length}/${job.chunks.length} 청크`);
        break;
      }
      job.chunks[next] = 'active';
    }
  }
}

const simulation = new Simulation();
