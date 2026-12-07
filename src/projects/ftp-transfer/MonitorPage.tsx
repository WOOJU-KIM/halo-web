import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';

import { useFtpStore } from './data/store';
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  doneChunks,
  etaSeconds,
  formatBytes,
  formatClock,
  formatEta,
  progressRatio,
  type TransferJob,
} from './data/types';
import { ChunkGrid, ChunkLegend } from './components/ChunkGrid';
import { ThroughputChart } from './components/ThroughputChart';
import {
  EVENT_DOT,
  JobControls,
  STATUS_DOT,
  StatCard,
  StatusBadge,
} from './components/shared';

type JobRow = TransferJob & Record<string, unknown>;

export function MonitorPage() {
  const snapshot = useFtpStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const jobs = useMemo(() => snapshot?.jobs ?? [], [snapshot]);
  const selected =
    jobs.find((j) => j.id === selectedId) ??
    jobs.find((j) => j.status === 'transferring') ??
    jobs[0];

  const activeCount = jobs.filter(
    (j) => j.status === 'transferring' || j.status === 'resuming',
  ).length;
  const totalChunks = jobs.reduce((sum, j) => sum + j.chunks.length, 0);
  const doneTotal = jobs.reduce((sum, j) => sum + doneChunks(j), 0);
  const totalRetries = jobs.reduce((sum, j) => sum + j.retries, 0);
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const failedCount = jobs.filter((j) => j.status === 'failed').length;

  const columns = [
    {
      key: 'fileName',
      header: '파일',
      width: proportional(3, { minWidth: 240 }),
      renderCell: (job: JobRow) => (
        <VStack gap={0.5}>
          <Button
            label={job.fileName}
            variant={selected?.id === job.id ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setSelectedId(job.id)}
          >
            {job.fileName}
          </Button>
          <Text type="supporting" color="secondary" maxLines={2} wordBreak="break-all">
            {job.source} → {job.target}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'size',
      header: '크기',
      width: pixel(84),
      align: 'end' as const,
      renderCell: (job: JobRow) => (
        <Text hasTabularNumbers>{formatBytes(job.sizeBytes)}</Text>
      ),
    },
    {
      key: 'progress',
      header: '진행률',
      width: proportional(1.4, { minWidth: 130 }),
      renderCell: (job: JobRow) => (
        <VStack gap={0.5}>
          <ProgressBar
            label={`${job.fileName} 진행률`}
            isLabelHidden
            value={Math.round(progressRatio(job) * 100)}
            variant={
              job.status === 'completed'
                ? 'success'
                : job.status === 'failed'
                  ? 'error'
                  : job.status === 'resuming'
                    ? 'warning'
                    : 'accent'
            }
          />
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {(progressRatio(job) * 100).toFixed(1)}% · {doneChunks(job)}/
            {job.chunks.length} 청크
          </Text>
        </VStack>
      ),
    },
    {
      key: 'speed',
      header: '속도 / ETA',
      width: pixel(120),
      align: 'end' as const,
      renderCell: (job: JobRow) => (
        <VStack gap={0.5}>
          <Text hasTabularNumbers>
            {job.speedMBps > 0 ? `${job.speedMBps.toFixed(0)} MB/s` : '—'}
          </Text>
          <Text type="supporting" color="secondary" hasTabularNumbers>
            ETA {formatEta(etaSeconds(job))}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: '상태',
      width: pixel(96),
      renderCell: (job: JobRow) => <StatusBadge status={job.status} />,
    },
    {
      key: 'controls',
      header: '컨트롤',
      width: pixel(250),
      renderCell: (job: JobRow) => <JobControls job={job} />,
    },
  ];

  const selectedEvents = (snapshot?.events ?? []).filter(
    (e) => !selected || e.jobId === selected.id,
  );

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={0.5}>
          <Heading level={1}>FTP 청크 전송 모니터</Heading>
          <Text color="secondary">
            연결이 끊겨도 마지막 완료 청크부터 재개합니다. 전체 {jobs.length}건 중{' '}
            {activeCount}건 진행 중, {completedCount}건 완료
            {failedCount > 0 ? `, ${failedCount}건 실패` : ''}
            {snapshot?.isSimulated ? ' · 시뮬레이션 데이터' : ''}
          </Text>
        </VStack>
        <HStack gap={3} vAlign="center">
          <HStack gap={2} vAlign="center">
            <StatusDot
              variant={activeCount > 0 ? 'accent' : 'neutral'}
              label="실시간 갱신 중"
              isPulsing={activeCount > 0}
            />
            <Text type="supporting" color="secondary">
              {snapshot ? `${formatClock(snapshot.updatedAt)} 갱신` : '연결 중…'}
            </Text>
          </HStack>
          <Button
            label="새 전송"
            variant="primary"
            href="#/ftp-transfer/new"
          >
            새 전송
          </Button>
        </HStack>
      </HStack>

      <Grid columns={{ minWidth: 200, repeat: 'fit' }} gap={3}>
        <StatCard
          label="진행 중 전송"
          value={`${activeCount}건`}
          sub={`전체 ${jobs.length}건 · 완료 ${completedCount}건 · 실패 ${failedCount}건`}
        />
        <StatCard
          label="전체 처리량"
          value={`${(snapshot?.totalThroughputMBps ?? 0).toFixed(0)} MB/s`}
          sub="전송 중인 작업 합계"
        />
        <StatCard
          label="완료된 청크"
          value={`${doneTotal} / ${totalChunks}`}
          sub={
            totalChunks > 0
              ? `전체 청크의 ${((doneTotal / totalChunks) * 100).toFixed(1)}%`
              : '—'
          }
        />
        <StatCard
          label="재시도 / 재개"
          value={`${totalRetries}회`}
          sub="끊긴 지점부터 이어받음"
        />
      </Grid>

      <Card padding={4}>
        <VStack gap={3}>
          <Heading level={2}>전송 작업</Heading>
          <Table
            data={jobs as JobRow[]}
            columns={columns}
            idKey="id"
            hasHover
            density="balanced"
          />
          <Text type="supporting" color="secondary">
            파일명을 누르면 아래에 청크 단위 상세가 표시됩니다. 일시정지·재개·취소·재전송은
            바로 적용됩니다.
          </Text>
        </VStack>
      </Card>

      {selected && (
        <Card padding={4}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center" wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={2}>{selected.fileName}</Heading>
                <Text type="supporting" color="secondary">
                  {selected.source} → {selected.target}
                </Text>
              </VStack>
              <HStack gap={3} vAlign="center" wrap="wrap">
                <HStack gap={2} vAlign="center">
                  <StatusDot
                    variant={STATUS_DOT[selected.status]}
                    label={STATUS_LABEL[selected.status]}
                    isPulsing={selected.status === 'transferring'}
                  />
                  <StatusBadge status={selected.status} />
                </HStack>
                <JobControls job={selected} />
              </HStack>
            </HStack>

            <Grid columns={{ minWidth: 140, repeat: 'fit' }} gap={3}>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">파일 크기</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {formatBytes(selected.sizeBytes)}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">청크 크기</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {formatBytes(selected.chunkSizeBytes)} × {selected.chunks.length}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">진행</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {doneChunks(selected)} / {selected.chunks.length} 청크 (
                  {(progressRatio(selected) * 100).toFixed(1)}%)
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">속도 / ETA</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {selected.speedMBps > 0
                    ? `${selected.speedMBps.toFixed(0)} MB/s`
                    : '—'}{' '}
                  · {formatEta(etaSeconds(selected))}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">재개 횟수</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {selected.retries} / {selected.maxRetries}회
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">우선순위 · 동시 청크</Text>
                <Text weight="semibold">
                  {PRIORITY_LABEL[selected.priority]} · {selected.parallelChunks}개
                </Text>
              </VStack>
            </Grid>

            <Divider />

            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={3}>청크 맵</Heading>
                <ChunkLegend />
              </HStack>
              <ChunkGrid chunks={selected.chunks} />
            </VStack>

            <VStack gap={2}>
              <Heading level={3}>처리량 (최근 60초)</Heading>
              <ThroughputChart history={selected.throughputHistory} />
            </VStack>

            <Divider />

            <VStack gap={2}>
              <Heading level={3}>이벤트 로그</Heading>
              {selectedEvents.length === 0 ? (
                <Text color="secondary">아직 이벤트가 없습니다.</Text>
              ) : (
                <VStack gap={1.5}>
                  {selectedEvents.slice(0, 12).map((event) => (
                    <HStack key={event.id} gap={2} vAlign="center">
                      <StatusDot variant={EVENT_DOT[event.kind]} label={event.kind} />
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {formatClock(event.time)}
                      </Text>
                      <Text>{event.message}</Text>
                    </HStack>
                  ))}
                </VStack>
              )}
            </VStack>
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
