import { useCallback, useEffect, useRef, useState } from 'react';
import * as tus from 'tus-js-client';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';

import { useFtpStore } from '../data/store';
import { formatBytes, formatEta } from '../data/types';

/**
 * 로컬 파일 업로드 페이지.
 *
 * 브라우저의 파일을 tus 프로토콜로 청크 단위 전송합니다.
 * 백엔드는 backend/ (Express + @tus/server)이며, 주소는
 * VITE_UPLOAD_API_URL 환경변수로 바꿀 수 있습니다 (기본 http://localhost:8080).
 * 연결이 끊기면 tus-js-client가 자동 재시도하고, 일시정지 후 재개하면
 * 서버에 기록된 오프셋부터 이어받습니다.
 */

const MB = 1024 * 1024;
const MAX_UPLOAD_BYTES = 300 * 1024 * MB; // 300GB (백엔드 기본값과 동일)

const API_BASE = (
  import.meta.env.VITE_UPLOAD_API_URL ?? 'http://localhost:8080'
).replace(/\/+$/, '');

type UploadStatus =
  | 'waiting' // 대기
  | 'uploading' // 업로드 중
  | 'paused' // 일시정지
  | 'completed' // 완료
  | 'failed' // 실패
  | 'cancelled'; // 취소됨

const UPLOAD_STATUS_LABEL: Record<UploadStatus, string> = {
  waiting: '대기',
  uploading: '업로드 중',
  paused: '일시정지',
  completed: '완료',
  failed: '실패',
  cancelled: '취소됨',
};

const UPLOAD_STATUS_BADGE: Record<
  UploadStatus,
  'info' | 'warning' | 'success' | 'error' | 'neutral'
> = {
  waiting: 'neutral',
  uploading: 'info',
  paused: 'warning',
  completed: 'success',
  failed: 'error',
  cancelled: 'neutral',
};

interface UploadItem {
  id: string;
  file: File;
  status: UploadStatus;
  bytesSent: number;
  /** 최근 속도 (MB/s) */
  speedMBps: number;
  error?: string;
  /** 시작 시점의 목적지 표시 (서버 이름 + 경로) */
  destinationLabel?: string;
  completedAt?: number;
}

interface ServerCompleted {
  filename: string;
  bytes: number;
  modifiedAt: string;
}

type HealthState = 'checking' | 'ok' | 'down';

let nextId = 1;

export function UploadPage() {
  const snapshot = useFtpStore();
  const toast = useToast();
  const servers = snapshot?.servers ?? [];

  const [health, setHealth] = useState<HealthState>('checking');
  const [items, setItems] = useState<UploadItem[]>([]);
  const [serverCompleted, setServerCompleted] = useState<ServerCompleted[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [destinationServer, setDestinationServer] = useState('dr-02');
  const [remotePath, setRemotePath] = useState('/incoming/');
  const [chunkSizeMB, setChunkSizeMB] = useState('32');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadsRef = useRef(new Map<string, tus.Upload>());
  const speedRef = useRef(new Map<string, { bytes: number; time: number }>());

  const patchItem = useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const refreshServerList = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/uploads`);
      if (!res.ok) return;
      const data = (await res.json()) as { completed?: ServerCompleted[] };
      setServerCompleted(data.completed ?? []);
    } catch {
      /* 목록 조회 실패는 조용히 무시 (상태 배너가 연결 상태를 알림) */
    }
  }, []);

  const pingHealth = useCallback(async () => {
    setHealth('checking');
    try {
      const res = await fetch(`${API_BASE}/health`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHealth('ok');
      void refreshServerList();
    } catch {
      setHealth('down');
    }
  }, [refreshServerList]);

  useEffect(() => {
    void pingHealth();
  }, [pingHealth]);

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const picked = Array.from(files);
      if (picked.length === 0) return;
      const tooBig = picked.filter((f) => f.size > MAX_UPLOAD_BYTES);
      if (tooBig.length > 0) {
        toast({
          body: `300GB를 초과하는 파일은 올릴 수 없습니다: ${tooBig.map((f) => f.name).join(', ')}`,
          type: 'error',
        });
      }
      const accepted = picked.filter((f) => f.size <= MAX_UPLOAD_BYTES);
      setItems((prev) => [
        ...prev,
        ...accepted.map((file) => ({
          id: `up-${nextId++}`,
          file,
          status: 'waiting' as UploadStatus,
          bytesSent: 0,
          speedMBps: 0,
        })),
      ]);
    },
    [toast],
  );

  const startUpload = useCallback(
    async (item: UploadItem) => {
      const destination = remotePath.trim().startsWith('/')
        ? remotePath.trim()
        : `/${remotePath.trim()}`;
      const upload = new tus.Upload(item.file, {
        endpoint: `${API_BASE}/files`,
        chunkSize: Number(chunkSizeMB) * MB,
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
        metadata: {
          filename: item.file.name,
          filetype: item.file.type || 'application/octet-stream',
          destination,
          destinationServer,
        },
        onProgress: (bytesSent) => {
          const now = performance.now();
          const last = speedRef.current.get(item.id);
          let speedMBps = 0;
          if (last && now > last.time) {
            speedMBps =
              Math.max(0, bytesSent - last.bytes) / MB / ((now - last.time) / 1000);
          }
          speedRef.current.set(item.id, { bytes: bytesSent, time: now });
          patchItem(item.id, { bytesSent, speedMBps, status: 'uploading' });
        },
        onSuccess: () => {
          patchItem(item.id, {
            status: 'completed',
            bytesSent: item.file.size,
            speedMBps: 0,
            completedAt: Date.now(),
          });
          toast({ body: `${item.file.name} 업로드 완료` });
          void refreshServerList();
        },
        onError: (error) => {
          patchItem(item.id, {
            status: 'failed',
            speedMBps: 0,
            error: error.message,
          });
          toast({ body: `${item.file.name} 업로드 실패: ${error.message}`, type: 'error' });
        },
      });
      uploadsRef.current.set(item.id, upload);
      speedRef.current.set(item.id, { bytes: item.bytesSent, time: performance.now() });
      patchItem(item.id, {
        status: 'uploading',
        error: undefined,
        destinationLabel: `${destinationServer}${destination}`,
      });

      // 이전에 같은 파일을 올리다 멈춘 기록이 있으면 그 오프셋부터 재개
      try {
        const previous = await upload.findPreviousUploads();
        if (previous.length > 0) {
          upload.resumeFromPreviousUpload(previous[0]);
        }
      } catch {
        /* 이전 기록 조회 실패 시 처음부터 시작 */
      }
      upload.start();
    },
    [chunkSizeMB, destinationServer, remotePath, patchItem, refreshServerList, toast],
  );

  const pauseUpload = useCallback(
    async (item: UploadItem) => {
      const upload = uploadsRef.current.get(item.id);
      if (upload) await upload.abort(false); // terminate 없이 중단 → 재개 가능
      patchItem(item.id, { status: 'paused', speedMBps: 0 });
    },
    [patchItem],
  );

  const cancelUpload = useCallback(
    async (item: UploadItem) => {
      const upload = uploadsRef.current.get(item.id);
      if (upload?.url) {
        // 서버 쪽 업로드까지 종료(DELETE)해 임시 데이터를 지웁니다.
        await upload.abort(true).catch(() => undefined);
      } else if (upload) {
        await upload.abort(false).catch(() => undefined);
      }
      uploadsRef.current.delete(item.id);
      patchItem(item.id, { status: 'cancelled', speedMBps: 0 });
      toast({ body: `${item.file.name} 업로드 취소됨` });
    },
    [patchItem, toast],
  );

  const serverOptions = servers.map((s) => ({
    value: s.name,
    label: s.name,
    description:
      s.status === 'connected'
        ? `${s.host}:${s.port} · 연결됨`
        : s.status === 'disconnected'
          ? `${s.host}:${s.port} · 끊김`
          : `${s.host}:${s.port} · 미확인`,
  }));

  const backendDown = health === 'down';
  const sessionCompleted = items.filter((it) => it.status === 'completed');

  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap">
          <Heading level={1}>로컬 업로드</Heading>
          <HStack gap={2} vAlign="center">
            <StatusDot
              variant={health === 'ok' ? 'success' : health === 'down' ? 'error' : 'warning'}
              label={
                health === 'ok'
                  ? '업로드 백엔드 연결됨'
                  : health === 'down'
                    ? '업로드 백엔드 연결 안 됨'
                    : '업로드 백엔드 확인 중'
              }
            />
            <Text type="supporting" color="secondary">
              {health === 'ok'
                ? `백엔드 연결됨 (${API_BASE})`
                : health === 'down'
                  ? `백엔드 연결 안 됨 (${API_BASE})`
                  : '백엔드 확인 중…'}
            </Text>
            <Button
              label="연결 다시 확인"
              variant="secondary"
              size="sm"
              onClick={() => void pingHealth()}
            >
              연결 다시 확인
            </Button>
          </HStack>
        </HStack>
        <Text color="secondary">
          이 PC의 파일을 청크 단위로 나눠 서버로 올립니다. 연결이 끊기면 자동으로
          재시도하고, 일시정지 후 재개하면 서버에 기록된 지점부터 이어받습니다.
        </Text>
      </VStack>

      {backendDown && (
        <Banner
          status="error"
          title="업로드 백엔드에 연결할 수 없음 — backend 서버 실행 필요"
          description={`${API_BASE} 에서 응답이 없습니다. backend 폴더에서 npm run dev 로 서버를 실행한 뒤 "연결 다시 확인"을 누르세요. (주소는 VITE_UPLOAD_API_URL 환경변수로 바꿀 수 있습니다)`}
        />
      )}

      <Banner
        status="warning"
        title="업로드 중에는 이 브라우저 탭을 닫지 마세요"
        description="탭을 닫으면 전송이 멈춥니다. 같은 파일을 다시 선택하면 이전 지점부터 재개할 수 있습니다. 파일 1개당 최대 300GB까지 올릴 수 있습니다."
      />

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>목적지 · 전송 옵션</Heading>
          <Grid columns={{ minWidth: 240, repeat: 'fit' }} gap={3}>
            <Selector
              label="목적지 서버"
              value={destinationServer}
              onChange={setDestinationServer}
              options={serverOptions}
            />
            <TextInput
              label="목적지 경로"
              value={remotePath}
              onChange={setRemotePath}
              placeholder="/incoming/"
            />
            <Selector
              label="청크 크기"
              value={chunkSizeMB}
              onChange={setChunkSizeMB}
              options={[
                { value: '8', label: '8 MB' },
                { value: '16', label: '16 MB' },
                { value: '32', label: '32 MB (기본)' },
                { value: '64', label: '64 MB' },
              ]}
            />
          </Grid>
          <Text type="supporting" color="secondary">
            목적지 서버·경로는 업로드 메타데이터(destination)로 백엔드에 전달되어,
            FTP 릴레이가 설정된 경우 그 경로로 전송됩니다.
          </Text>
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>파일 선택</Heading>
          <div
            role="button"
            tabIndex={0}
            aria-label="파일을 끌어다 놓거나 클릭해 선택"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(e.dataTransfer.files);
            }}
            style={{
              border: `2px dashed ${dragOver ? 'var(--color-accent)' : 'var(--color-border)'}`,
              borderRadius: 12,
              padding: '36px 16px',
              textAlign: 'center',
              cursor: 'pointer',
              background: dragOver ? 'var(--color-background-muted)' : undefined,
            }}
          >
            <VStack gap={2}>
              <Text weight="semibold">파일을 여기로 끌어다 놓으세요</Text>
              <Text type="supporting" color="secondary">
                여러 파일을 한 번에 선택할 수 있습니다. 최대 300GB, 업로드 중 탭을
                닫지 마세요.
              </Text>
              <HStack hAlign="center">
                <Button
                  label="파일 선택"
                  variant="primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                >
                  파일 선택
                </Button>
              </HStack>
            </VStack>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            data-testid="upload-file-input"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </VStack>
      </Card>

      {items.length > 0 && (
        <Card padding={4}>
          <VStack gap={4}>
            <Heading level={2}>업로드 목록</Heading>
            {items.map((item) => {
              const ratio = item.file.size > 0 ? item.bytesSent / item.file.size : 0;
              const eta =
                item.status === 'uploading' && item.speedMBps > 0
                  ? (item.file.size - item.bytesSent) / MB / item.speedMBps
                  : null;
              return (
                <VStack key={item.id} gap={2}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap">
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">{item.file.name}</Text>
                      <Badge
                        variant={UPLOAD_STATUS_BADGE[item.status]}
                        label={UPLOAD_STATUS_LABEL[item.status]}
                      />
                    </HStack>
                    <HStack gap={1.5} wrap="wrap">
                      {item.status === 'waiting' && (
                        <Button
                          label="시작"
                          variant="primary"
                          size="sm"
                          isDisabled={backendDown}
                          onClick={() => void startUpload(item)}
                        >
                          시작
                        </Button>
                      )}
                      {item.status === 'uploading' && (
                        <Button
                          label="일시정지"
                          variant="secondary"
                          size="sm"
                          onClick={() => void pauseUpload(item)}
                        >
                          일시정지
                        </Button>
                      )}
                      {item.status === 'paused' && (
                        <Button
                          label="재개"
                          variant="primary"
                          size="sm"
                          isDisabled={backendDown}
                          onClick={() => void startUpload(item)}
                        >
                          재개
                        </Button>
                      )}
                      {item.status === 'failed' && (
                        <Button
                          label="다시 시도"
                          variant="primary"
                          size="sm"
                          isDisabled={backendDown}
                          onClick={() => void startUpload(item)}
                        >
                          다시 시도
                        </Button>
                      )}
                      {(item.status === 'waiting' ||
                        item.status === 'uploading' ||
                        item.status === 'paused' ||
                        item.status === 'failed') && (
                        <Button
                          label="취소"
                          variant="destructive"
                          size="sm"
                          onClick={() => void cancelUpload(item)}
                        >
                          취소
                        </Button>
                      )}
                    </HStack>
                  </HStack>
                  <ProgressBar
                    label={`${item.file.name} 업로드 진행률`}
                    isLabelHidden
                    value={Math.round(ratio * 100)}
                    variant={
                      item.status === 'completed'
                        ? 'success'
                        : item.status === 'failed'
                          ? 'error'
                          : item.status === 'paused'
                            ? 'warning'
                            : 'accent'
                    }
                  />
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {(ratio * 100).toFixed(1)}% · {formatBytes(item.bytesSent)} /{' '}
                    {formatBytes(item.file.size)}
                    {item.status === 'uploading' &&
                      ` · ${item.speedMBps.toFixed(1)} MB/s · 남은 시간 ${formatEta(eta)}`}
                    {item.destinationLabel && ` · → ${item.destinationLabel}`}
                  </Text>
                  {item.error && (
                    <Text type="supporting" color="accent">
                      오류: {item.error}
                    </Text>
                  )}
                </VStack>
              );
            })}
          </VStack>
        </Card>
      )}

      {(sessionCompleted.length > 0 || serverCompleted.length > 0) && (
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={2}>완료된 업로드</Heading>
              <Button
                label="서버 목록 새로고침"
                variant="ghost"
                size="sm"
                isDisabled={backendDown}
                onClick={() => void refreshServerList()}
              >
                새로고침
              </Button>
            </HStack>
            {sessionCompleted.map((item) => (
              <HStack key={item.id} hAlign="between" wrap="wrap">
                <Text>{item.file.name}</Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {formatBytes(item.file.size)} · 이번 세션 완료
                  {item.destinationLabel ? ` · → ${item.destinationLabel}` : ''}
                </Text>
              </HStack>
            ))}
            {serverCompleted.map((entry) => (
              <HStack key={`${entry.filename}-${entry.modifiedAt}`} hAlign="between" wrap="wrap">
                <Text>{entry.filename}</Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {formatBytes(entry.bytes)} · 서버 보관 중 ·{' '}
                  {new Date(entry.modifiedAt).toLocaleString('ko-KR', { hour12: false })}
                </Text>
              </HStack>
            ))}
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
