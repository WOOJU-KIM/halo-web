import { useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';

import { retransmitFromHistory } from '../data/adapter';
import { useFtpStore } from '../data/store';
import {
  RESULT_LABEL,
  destinationServer,
  formatBytes,
  formatDateTime,
  formatDuration,
  hostOfPath,
  type ChunkState,
  type HistoryRecord,
} from '../data/types';
import { ChunkGrid, ChunkLegend } from '../components/ChunkGrid';
import { RESULT_BADGE, StatCard } from '../components/shared';

type HistoryRow = HistoryRecord & Record<string, unknown>;
type Period = 'today' | '7d' | '30d' | 'all';

const PERIOD_MS: Record<Period, number | null> = {
  today: null, // 오늘 0시부터 (아래에서 계산)
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  all: null,
};

export function HistoryPage() {
  const snapshot = useFtpStore();
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('30d');
  const [resultFilter, setResultFilter] = useState('all');
  const [destinationFilter, setDestinationFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const history = useMemo(() => snapshot?.history ?? [], [snapshot]);

  // 이력에 등장하는 목적지 서버 목록 (target 호스트 기준, 등록 서버면 이름 표시)
  const destinationOptions = useMemo(() => {
    const servers = snapshot?.servers ?? [];
    const byHost = new Map<string, string>();
    for (const r of history) {
      const host = hostOfPath(r.target);
      if (!byHost.has(host)) {
        byHost.set(host, destinationServer(r.target, servers)?.name ?? host);
      }
    }
    return [...byHost.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([host, name]) => ({ value: host, label: name }));
  }, [history, snapshot]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const from =
      period === 'today'
        ? startOfToday.getTime()
        : PERIOD_MS[period] !== null
          ? now - (PERIOD_MS[period] as number)
          : 0;
    return history.filter(
      (r) =>
        r.endedAt >= from &&
        (resultFilter === 'all' || r.result === resultFilter) &&
        (destinationFilter === 'all' ||
          hostOfPath(r.target) === destinationFilter) &&
        (query.trim() === '' ||
          r.fileName.toLowerCase().includes(query.trim().toLowerCase())),
    );
  }, [history, period, resultFilter, destinationFilter, query]);

  const selected = filtered.find((r) => r.id === selectedId) ?? null;

  const completed = filtered.filter((r) => r.result === 'completed');
  const failed = filtered.filter((r) => r.result === 'failed');
  const totalBytes = filtered.reduce(
    (sum, r) => sum + r.doneChunks * r.chunkSizeBytes,
    0,
  );
  const avgSpeed =
    completed.length > 0
      ? completed.reduce((sum, r) => sum + r.avgSpeedMBps, 0) / completed.length
      : 0;

  const columns = [
    {
      key: 'fileName',
      header: '파일',
      width: proportional(3, { minWidth: 230 }),
      renderCell: (r: HistoryRow) => (
        <VStack gap={0.5}>
          <Text weight="semibold" maxLines={1}>{r.fileName}</Text>
          <Text type="supporting" color="secondary" maxLines={1} wordBreak="break-all">
            {r.source} → {r.target}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'endedAt',
      header: '종료 시각',
      width: pixel(110),
      renderCell: (r: HistoryRow) => (
        <Text hasTabularNumbers>{formatDateTime(r.endedAt)}</Text>
      ),
    },
    {
      key: 'size',
      header: '크기',
      width: pixel(84),
      align: 'end' as const,
      renderCell: (r: HistoryRow) => (
        <Text hasTabularNumbers>{formatBytes(r.sizeBytes)}</Text>
      ),
    },
    {
      key: 'duration',
      header: '소요 시간',
      width: pixel(100),
      align: 'end' as const,
      renderCell: (r: HistoryRow) => (
        <Text hasTabularNumbers>
          {formatDuration((r.endedAt - r.startedAt) / 1000)}
        </Text>
      ),
    },
    {
      key: 'avgSpeed',
      header: '평균 속도',
      width: pixel(104),
      align: 'end' as const,
      renderCell: (r: HistoryRow) => (
        <Text hasTabularNumbers>
          {r.avgSpeedMBps > 0 ? `${r.avgSpeedMBps.toFixed(0)} MB/s` : '—'}
        </Text>
      ),
    },
    {
      key: 'retries',
      header: '재개',
      width: pixel(64),
      align: 'end' as const,
      renderCell: (r: HistoryRow) => (
        <Text hasTabularNumbers>{r.retries}회</Text>
      ),
    },
    {
      key: 'result',
      header: '결과',
      width: pixel(84),
      renderCell: (r: HistoryRow) => (
        <Badge variant={RESULT_BADGE[r.result]} label={RESULT_LABEL[r.result]} />
      ),
    },
    {
      key: 'actions',
      header: '작업',
      width: pixel(210),
      renderCell: (r: HistoryRow) => (
        <HStack gap={1.5} wrap="wrap">
          <Button
            label="상세 보기"
            variant={selectedId === r.id ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setSelectedId(selectedId === r.id ? null : r.id)}
          >
            상세 보기
          </Button>
          <Button
            label={
              r.result === 'completed' ? '처음부터 재전송' : '실패한 청크부터 재전송'
            }
            variant="ghost"
            size="sm"
            onClick={() => {
              retransmitFromHistory(r);
              toast({
                body:
                  r.result === 'completed'
                    ? `${r.fileName} 재전송 등록 — 모니터에서 확인하세요`
                    : `${r.fileName} 재전송 등록 — 청크 #${r.doneChunks + 1}부터 이어받음`,
              });
              window.location.hash = '#/ftp-transfer/monitor';
            }}
          >
            재전송
          </Button>
        </HStack>
      ),
    },
  ];

  const selectedChunks: ChunkState[] = selected
    ? Array.from({ length: selected.totalChunks }, (_, i) =>
        i < selected.doneChunks
          ? 'done'
          : selected.result === 'failed' && i === selected.doneChunks
            ? 'failed'
            : 'pending',
      )
    : [];

  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <Heading level={1}>전송 이력</Heading>
        <Text color="secondary">
          종료된 전송 기록입니다. 실패·취소 건은 실패한 청크부터 재전송할 수 있습니다.
          {snapshot?.isSimulated ? ' · 시뮬레이션 데이터' : ''}
        </Text>
      </VStack>

      <Grid columns={{ minWidth: 200, repeat: 'fit' }} gap={3}>
        <StatCard
          label="기간 내 완료"
          value={`${completed.length}건`}
          sub={`전체 ${filtered.length}건 중`}
        />
        <StatCard
          label="기간 내 실패"
          value={`${failed.length}건`}
          sub="재전송으로 이어받을 수 있음"
        />
        <StatCard
          label="총 전송량"
          value={formatBytes(totalBytes)}
          sub="완료된 청크 기준"
        />
        <StatCard
          label="평균 속도"
          value={avgSpeed > 0 ? `${avgSpeed.toFixed(0)} MB/s` : '—'}
          sub="완료 건 평균"
        />
      </Grid>

      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={3} vAlign="end" wrap="wrap">
            <SegmentedControl
              label="기간"
              value={period}
              onChange={(v) => setPeriod(v as Period)}
            >
              <SegmentedControlItem value="today" label="오늘" />
              <SegmentedControlItem value="7d" label="7일" />
              <SegmentedControlItem value="30d" label="30일" />
              <SegmentedControlItem value="all" label="전체" />
            </SegmentedControl>
            <Selector
              label="상태"
              value={resultFilter}
              onChange={setResultFilter}
              options={[
                { value: 'all', label: '전체 상태' },
                { value: 'completed', label: '완료' },
                { value: 'failed', label: '실패' },
                { value: 'cancelled', label: '취소' },
              ]}
              width={160}
            />
            <Selector
              label="목적지 서버"
              value={destinationFilter}
              onChange={setDestinationFilter}
              options={[
                { value: 'all', label: '전체 목적지' },
                ...destinationOptions,
              ]}
              width={180}
            />
            <TextInput
              label="파일명 검색"
              isLabelHidden
              placeholder="파일명 검색"
              value={query}
              onChange={setQuery}
              hasClear
              width={240}
            />
          </HStack>

          {filtered.length === 0 ? (
            <Text color="secondary">조건에 맞는 이력이 없습니다.</Text>
          ) : (
            <Table
              data={filtered as HistoryRow[]}
              columns={columns}
              idKey="id"
              hasHover
              density="balanced"
            />
          )}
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
              <Badge
                variant={RESULT_BADGE[selected.result]}
                label={RESULT_LABEL[selected.result]}
              />
            </HStack>

            <Grid columns={{ minWidth: 140, repeat: 'fit' }} gap={3}>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">크기 / 청크</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {formatBytes(selected.sizeBytes)} ·{' '}
                  {formatBytes(selected.chunkSizeBytes)} × {selected.totalChunks}
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">완료 청크</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {selected.doneChunks} / {selected.totalChunks} (
                  {((selected.doneChunks / selected.totalChunks) * 100).toFixed(1)}%)
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">소요 시간 · 평균 속도</Text>
                <Text weight="semibold" hasTabularNumbers>
                  {formatDuration((selected.endedAt - selected.startedAt) / 1000)} ·{' '}
                  {selected.avgSpeedMBps.toFixed(0)} MB/s
                </Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="label" color="secondary">재개 횟수</Text>
                <Text weight="semibold" hasTabularNumbers>{selected.retries}회</Text>
              </VStack>
              {selected.reason && (
                <VStack gap={0.5}>
                  <Text type="label" color="secondary">사유</Text>
                  <Text weight="semibold">{selected.reason}</Text>
                </VStack>
              )}
            </Grid>

            <Divider />

            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={3}>청크 요약</Heading>
                <ChunkLegend />
              </HStack>
              <ChunkGrid chunks={selectedChunks} />
            </VStack>

            <VStack gap={2}>
              <Heading level={3}>타임라인</Heading>
              <VStack gap={1.5}>
                {selected.timeline.map((item, i) => (
                  <HStack key={i} gap={2} vAlign="center">
                    <StatusDot
                      variant={
                        i === selected.timeline.length - 1
                          ? selected.result === 'completed'
                            ? 'success'
                            : selected.result === 'failed'
                              ? 'error'
                              : 'neutral'
                          : 'neutral'
                      }
                      label="이벤트"
                    />
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {formatDateTime(item.time)}
                    </Text>
                    <Text>{item.message}</Text>
                  </HStack>
                ))}
              </VStack>
            </VStack>
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
