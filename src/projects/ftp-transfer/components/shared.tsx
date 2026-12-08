import { useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';

import { cancelJob, pauseJob, resumeJob, retryJob } from '../data/adapter';
import {
  STATUS_LABEL,
  type EventKind,
  type HistoryRecord,
  type JobStatus,
  type TransferJob,
} from '../data/types';

export const STATUS_BADGE: Record<
  JobStatus,
  'info' | 'warning' | 'success' | 'error' | 'neutral'
> = {
  queued: 'neutral',
  transferring: 'info',
  resuming: 'warning',
  completed: 'success',
  failed: 'error',
  paused: 'neutral',
  cancelled: 'neutral',
};

export const STATUS_DOT: Record<
  JobStatus,
  'accent' | 'warning' | 'success' | 'error' | 'neutral'
> = {
  queued: 'neutral',
  transferring: 'accent',
  resuming: 'warning',
  completed: 'success',
  failed: 'error',
  paused: 'neutral',
  cancelled: 'neutral',
};

export const EVENT_DOT: Record<
  EventKind,
  'accent' | 'warning' | 'success' | 'error' | 'neutral'
> = {
  started: 'accent',
  queued: 'neutral',
  'chunk-done': 'neutral',
  disconnected: 'error',
  resumed: 'warning',
  'chunk-failed': 'error',
  checksum: 'success',
  completed: 'success',
  failed: 'error',
  paused: 'neutral',
  cancelled: 'neutral',
  retry: 'warning',
};

export const RESULT_BADGE: Record<
  HistoryRecord['result'],
  'success' | 'error' | 'neutral'
> = {
  completed: 'success',
  failed: 'error',
  cancelled: 'neutral',
};

export function StatusBadge({ status }: { status: JobStatus }) {
  return <Badge variant={STATUS_BADGE[status]} label={STATUS_LABEL[status]} />;
}

export function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <Card padding={4}>
      <VStack gap={1}>
        <Text type="label" color="secondary">
          {label}
        </Text>
        <Text type="display-3" weight="semibold" hasTabularNumbers>
          {value}
        </Text>
        <Text type="supporting" color="secondary">
          {sub}
        </Text>
      </VStack>
    </Card>
  );
}

/**
 * 작업 컨트롤 버튼 묶음. 상태에 따라 보여주는 버튼이 달라집니다.
 * 취소는 확인 다이얼로그를 거칩니다.
 */
export function JobControls({ job }: { job: TransferJob }) {
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = useState(false);
  const done = job.chunks.filter((c) => c === 'done').length;

  return (
    <>
      <HStack gap={1.5} wrap="wrap">
        {(job.status === 'transferring' ||
          job.status === 'resuming' ||
          job.status === 'queued') && (
          <Button
            label="일시정지"
            variant="secondary"
            size="sm"
            onClick={() => {
              pauseJob(job.id);
              toast({ body: `${job.fileName} 일시정지됨 — 완료 청크 ${done}개 유지` });
            }}
          >
            일시정지
          </Button>
        )}
        {job.status === 'paused' && (
          <Button
            label="재개"
            variant="primary"
            size="sm"
            onClick={() => {
              resumeJob(job.id);
              toast({ body: `${job.fileName} 재개 — 청크 #${done + 1}부터 이어받음` });
            }}
          >
            재개
          </Button>
        )}
        {(job.status === 'failed' || job.status === 'cancelled') && (
          <Button
            label="실패한 청크부터 재전송"
            variant="primary"
            size="sm"
            onClick={() => {
              retryJob(job.id);
              toast({
                body: `${job.fileName} 재전송 시작 — 실패한 청크 #${done + 1}부터`,
              });
            }}
          >
            실패한 청크부터 재전송
          </Button>
        )}
        {job.status === 'completed' && (
          <Button
            label="처음부터 재전송"
            variant="secondary"
            size="sm"
            onClick={() => {
              retryJob(job.id);
              toast({ body: `${job.fileName} 처음부터 재전송 시작` });
            }}
          >
            처음부터 재전송
          </Button>
        )}
        {['transferring', 'resuming', 'queued', 'paused'].includes(job.status) && (
          <Button
            label="취소"
            variant="destructive"
            size="sm"
            onClick={() => setCancelOpen(true)}
          >
            취소
          </Button>
        )}
      </HStack>

      <AlertDialog
        isOpen={cancelOpen}
        onOpenChange={setCancelOpen}
        title="전송을 취소할까요?"
        description={`${job.fileName} 전송을 취소합니다. 완료된 청크 ${done}/${job.chunks.length}개는 target에 남아 있고, 나중에 실패한 청크부터 재전송할 수 있습니다.`}
        cancelLabel="계속 전송"
        actionLabel="전송 취소"
        onAction={() => {
          cancelJob(job.id);
          setCancelOpen(false);
          toast({ body: `${job.fileName} 취소됨` });
        }}
      />
    </>
  );
}
