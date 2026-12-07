import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';

import { createJobs } from '../data/adapter';
import { useFtpStore } from '../data/store';
import { formatBytes, type Priority } from '../data/types';

const MB = 1024 * 1024;
const GB = 1024 * MB;

interface FileRow {
  name: string;
  sizeGB: number | null;
}

function pathError(path: string): string | null {
  if (path.trim() === '') return '경로를 입력하세요.';
  if (!path.startsWith('/')) return '경로는 / 로 시작해야 합니다. (예: /backup/)';
  if (/\s/.test(path)) return '경로에 공백을 넣을 수 없습니다.';
  return null;
}

export function NewTransferPage() {
  const snapshot = useFtpStore();
  const toast = useToast();
  const servers = snapshot?.servers ?? [];
  const policy = snapshot?.policy;

  const [sourceServer, setSourceServer] = useState('nas-01');
  const [sourcePath, setSourcePath] = useState('/backup/');
  const [targetServer, setTargetServer] = useState('dr-02');
  const [targetPath, setTargetPath] = useState('/incoming/');
  const [files, setFiles] = useState<FileRow[]>([
    { name: 'prod-db-full-backup-20261209.dump', sizeGB: 48 },
  ]);
  const [chunkSizeMB, setChunkSizeMB] = useState(
    String(policy?.defaultChunkSizeMB ?? 256),
  );
  const [parallelChunks, setParallelChunks] = useState<number | null>(4);
  const [priority, setPriority] = useState<Priority>('normal');
  const [maxRetries, setMaxRetries] = useState<number | null>(
    policy?.autoRetryCount ?? 5,
  );
  const [submitted, setSubmitted] = useState(false);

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

  const errors = useMemo(() => {
    const fileErrors = files.map((f) => ({
      name:
        f.name.trim() === ''
          ? '파일명을 입력하세요.'
          : /[/\s]/.test(f.name)
            ? '파일명에 / 나 공백을 넣을 수 없습니다.'
            : null,
      size:
        f.sizeGB === null || f.sizeGB <= 0
          ? '파일 크기를 0보다 크게 입력하세요.'
          : null,
    }));
    return {
      sourcePath: pathError(sourcePath),
      targetPath: pathError(targetPath),
      sameServer:
        sourceServer === targetServer
          ? 'source와 target 서버가 같습니다. 다른 서버를 선택하세요.'
          : null,
      files: fileErrors,
      parallel:
        parallelChunks === null || parallelChunks < 1 || parallelChunks > 16
          ? '동시 청크 수는 1~16 사이여야 합니다.'
          : null,
      retries:
        maxRetries === null || maxRetries < 0 || maxRetries > 20
          ? '자동 재시도 횟수는 0~20 사이여야 합니다.'
          : null,
    };
  }, [sourcePath, targetPath, sourceServer, targetServer, files, parallelChunks, maxRetries]);

  const hasError =
    errors.sourcePath !== null ||
    errors.targetPath !== null ||
    errors.sameServer !== null ||
    errors.parallel !== null ||
    errors.retries !== null ||
    errors.files.some((e) => e.name !== null || e.size !== null);

  const totalBytes = files.reduce((sum, f) => sum + (f.sizeGB ?? 0) * GB, 0);
  const totalChunks = files.reduce(
    (sum, f) =>
      sum + Math.max(1, Math.ceil(((f.sizeGB ?? 0) * 1024) / Number(chunkSizeMB))),
    0,
  );

  const err = (message: string | null) =>
    submitted && message ? { type: 'error' as const, message } : undefined;

  const handleSubmit = () => {
    setSubmitted(true);
    if (hasError) {
      toast({ body: '입력값을 확인하세요. 오류가 있는 항목이 있습니다.', type: 'error' });
      return;
    }
    const join = (base: string, name: string) =>
      `${base.endsWith('/') ? base : `${base}/`}${name}`;
    createJobs(
      files.map((f) => ({
        fileName: f.name.trim(),
        source: `ftp://${sourceServer}${join(sourcePath.trim(), f.name.trim())}`,
        target: `ftp://${targetServer}${join(targetPath.trim(), f.name.trim())}`,
        sizeBytes: (f.sizeGB ?? 0) * GB,
        chunkSizeBytes: Number(chunkSizeMB) * MB,
        parallelChunks: parallelChunks ?? 4,
        priority,
        maxRetries: maxRetries ?? 5,
      })),
    );
    toast({
      body: `전송 ${files.length}건 등록됨 — ${sourceServer} → ${targetServer}, 청크 ${totalChunks}개`,
    });
    window.location.hash = '#/ftp-transfer/monitor';
  };

  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <Heading level={1}>새 전송</Heading>
        <Text color="secondary">
          파일을 청크 단위로 나눠 전송합니다. 연결이 끊기면 마지막 완료 청크부터
          자동으로 이어받습니다.
        </Text>
      </VStack>

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>source → target</Heading>
          <Grid columns={{ minWidth: 260, repeat: 'fit' }} gap={3}>
            <Selector
              label="source 서버"
              value={sourceServer}
              onChange={setSourceServer}
              options={serverOptions}
              isRequired
            />
            <TextInput
              label="source 경로"
              value={sourcePath}
              onChange={setSourcePath}
              placeholder="/backup/"
              isRequired
              status={err(errors.sourcePath)}
            />
            <Selector
              label="target 서버"
              value={targetServer}
              onChange={setTargetServer}
              options={serverOptions}
              isRequired
              status={err(errors.sameServer)}
            />
            <TextInput
              label="target 경로"
              value={targetPath}
              onChange={setTargetPath}
              placeholder="/incoming/"
              isRequired
              status={err(errors.targetPath)}
            />
          </Grid>
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center">
            <Heading level={2}>파일 목록</Heading>
            <Button
              label="파일 추가"
              variant="secondary"
              size="sm"
              onClick={() => setFiles([...files, { name: '', sizeGB: null }])}
            >
              파일 추가
            </Button>
          </HStack>
          {files.map((file, i) => (
            <HStack key={i} gap={3} vAlign="end" wrap="wrap">
              <TextInput
                label={`파일명 ${i + 1}`}
                value={file.name}
                onChange={(v) =>
                  setFiles(files.map((f, j) => (j === i ? { ...f, name: v } : f)))
                }
                placeholder="backup-20261209.dump"
                isRequired
                status={err(errors.files[i]?.name ?? null)}
                width={380}
              />
              <NumberInput
                label="파일 크기 (GB)"
                value={file.sizeGB}
                onChange={(v) =>
                  setFiles(files.map((f, j) => (j === i ? { ...f, sizeGB: v } : f)))
                }
                min={0}
                step={0.1}
                isRequired
                status={err(errors.files[i]?.size ?? null)}
                width={180}
              />
              <Text type="supporting" color="secondary" hasTabularNumbers>
                청크{' '}
                {file.sizeGB
                  ? Math.max(1, Math.ceil((file.sizeGB * 1024) / Number(chunkSizeMB)))
                  : 0}
                개
              </Text>
              {files.length > 1 && (
                <Button
                  label={`파일 ${i + 1} 제거`}
                  variant="ghost"
                  size="sm"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                >
                  제거
                </Button>
              )}
            </HStack>
          ))}
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>전송 옵션</Heading>
          <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
            <Selector
              label="청크 크기"
              value={chunkSizeMB}
              onChange={setChunkSizeMB}
              options={[
                { value: '64', label: '64 MB' },
                { value: '128', label: '128 MB' },
                { value: '256', label: '256 MB (기본)' },
                { value: '512', label: '512 MB' },
              ]}
            />
            <NumberInput
              label="동시 청크 수"
              value={parallelChunks}
              onChange={setParallelChunks}
              min={1}
              max={16}
              isIntegerOnly
              status={err(errors.parallel)}
            />
            <Selector
              label="우선순위"
              value={priority}
              onChange={(v) => setPriority(v as Priority)}
              options={[
                { value: 'high', label: '높음' },
                { value: 'normal', label: '보통' },
                { value: 'low', label: '낮음' },
              ]}
            />
            <NumberInput
              label="실패 시 자동 재시도 횟수"
              value={maxRetries}
              onChange={setMaxRetries}
              min={0}
              max={20}
              isIntegerOnly
              status={err(errors.retries)}
            />
          </Grid>
          <Text color="secondary" hasTabularNumbers>
            요약: 파일 {files.length}개 · 총 {formatBytes(totalBytes)} · 청크{' '}
            {totalChunks}개 ({chunkSizeMB} MB) · {sourceServer}
            {sourcePath} → {targetServer}
            {targetPath}
          </Text>
          <HStack gap={2}>
            <Button label="전송 시작" variant="primary" onClick={handleSubmit}>
              전송 시작
            </Button>
            <Button label="취소" variant="ghost" href="#/ftp-transfer/monitor">
              취소
            </Button>
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
