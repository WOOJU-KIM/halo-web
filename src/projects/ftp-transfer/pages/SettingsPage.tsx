import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Table, pixel, proportional } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';

import { addServer, savePolicy, testServer } from '../data/adapter';
import { useFtpStore } from '../data/store';
import {
  formatClock,
  formatDateTime,
  type FtpServer,
  type TransferPolicy,
} from '../data/types';

type ServerRow = FtpServer & Record<string, unknown>;

const SERVER_STATUS = {
  connected: { badge: 'success' as const, dot: 'success' as const, label: '연결됨' },
  disconnected: { badge: 'error' as const, dot: 'error' as const, label: '끊김' },
  unknown: { badge: 'neutral' as const, dot: 'neutral' as const, label: '미확인' },
};

export function SettingsPage() {
  const snapshot = useFtpStore();
  const toast = useToast();
  const servers = snapshot?.servers ?? [];

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testLog, setTestLog] = useState<string[]>([]);

  // 서버 추가 폼
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState<number | null>(21);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [addSubmitted, setAddSubmitted] = useState(false);

  // 정책 폼 (스토어 정책으로 초기화, 저장 시 반영)
  const [policy, setPolicy] = useState<TransferPolicy | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    if (snapshot && policy === null) setPolicy(snapshot.policy);
  }, [snapshot, policy]);

  const handleTest = async (server: FtpServer) => {
    setTestingId(server.id);
    const ok = await testServer(server.id);
    setTestingId(null);
    const line = `${formatClock(Date.now())} ${server.name} (${server.host}:${server.port}) 연결 테스트 ${ok ? '성공' : '실패'}`;
    setTestLog((prev) => [line, ...prev].slice(0, 6));
    toast({
      body: ok
        ? `${server.name} 연결 성공`
        : `${server.name} 연결 실패 — 호스트/포트를 확인하세요`,
      type: ok ? 'info' : 'error',
    });
  };

  const addErrors = {
    name: name.trim() === '' ? '서버 이름을 입력하세요.' : null,
    host:
      host.trim() === ''
        ? '호스트를 입력하세요.'
        : /\s/.test(host)
          ? '호스트에 공백을 넣을 수 없습니다.'
          : null,
    port:
      port === null || port < 1 || port > 65535
        ? '포트는 1~65535 사이여야 합니다.'
        : null,
    username: username.trim() === '' ? '사용자명을 입력하세요.' : null,
  };
  const err = (message: string | null) =>
    addSubmitted && message ? { type: 'error' as const, message } : undefined;

  const handleAddServer = () => {
    setAddSubmitted(true);
    if (Object.values(addErrors).some((e) => e !== null)) return;
    addServer({
      name: name.trim(),
      host: host.trim(),
      port: port ?? 21,
      username: username.trim(),
      password,
    });
    toast({ body: `서버 ${name.trim()} 추가됨 — 연결 테스트로 확인하세요` });
    setName('');
    setHost('');
    setPort(21);
    setUsername('');
    setPassword('');
    setAddSubmitted(false);
  };

  const columns = [
    {
      key: 'name',
      header: '이름',
      width: proportional(1.2, { minWidth: 130 }),
      renderCell: (s: ServerRow) => <Text weight="semibold">{s.name}</Text>,
    },
    {
      key: 'host',
      header: '호스트',
      width: proportional(2, { minWidth: 180 }),
      renderCell: (s: ServerRow) => (
        <Text hasTabularNumbers>
          {s.host}:{s.port}
        </Text>
      ),
    },
    {
      key: 'username',
      header: '사용자',
      width: pixel(120),
      renderCell: (s: ServerRow) => <Text>{s.username}</Text>,
    },
    {
      key: 'status',
      header: '상태',
      width: pixel(130),
      renderCell: (s: ServerRow) => (
        <HStack gap={2} vAlign="center">
          <StatusDot variant={SERVER_STATUS[s.status].dot} label={SERVER_STATUS[s.status].label} />
          <Badge variant={SERVER_STATUS[s.status].badge} label={SERVER_STATUS[s.status].label} />
        </HStack>
      ),
    },
    {
      key: 'lastCheckedAt',
      header: '마지막 확인',
      width: pixel(130),
      renderCell: (s: ServerRow) => (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {s.lastCheckedAt ? formatDateTime(s.lastCheckedAt) : '—'}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: '작업',
      width: pixel(140),
      renderCell: (s: ServerRow) => (
        <Button
          label={`${s.name} 연결 테스트`}
          variant="secondary"
          size="sm"
          isLoading={testingId === s.id}
          isDisabled={testingId !== null}
          onClick={() => void handleTest(s)}
        >
          연결 테스트
        </Button>
      ),
    },
  ];

  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <Heading level={1}>서버·설정</Heading>
        <Text color="secondary">
          FTP 서버 등록과 전송 정책을 관리합니다.
          {snapshot?.isSimulated ? ' · 시뮬레이션 데이터 (비밀번호는 저장되지 않음)' : ''}
        </Text>
      </VStack>

      <Card padding={4}>
        <VStack gap={3}>
          <Heading level={2}>FTP 서버 목록</Heading>
          <Table
            data={servers as ServerRow[]}
            columns={columns}
            idKey="id"
            hasHover
            density="balanced"
          />
          {testLog.length > 0 && (
            <VStack gap={1}>
              <Text type="label" color="secondary">연결 테스트 로그</Text>
              {testLog.map((line, i) => (
                <Text key={i} type="supporting" color="secondary" hasTabularNumbers>
                  {line}
                </Text>
              ))}
            </VStack>
          )}
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>서버 추가</Heading>
          <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
            <TextInput
              label="이름"
              value={name}
              onChange={setName}
              placeholder="nas-02"
              isRequired
              status={err(addErrors.name)}
            />
            <TextInput
              label="호스트"
              value={host}
              onChange={setHost}
              placeholder="nas-02.internal"
              isRequired
              status={err(addErrors.host)}
            />
            <NumberInput
              label="포트"
              value={port}
              onChange={setPort}
              min={1}
              max={65535}
              isIntegerOnly
              isRequired
              status={err(addErrors.port)}
            />
            <TextInput
              label="사용자"
              value={username}
              onChange={setUsername}
              placeholder="backup"
              isRequired
              status={err(addErrors.username)}
            />
            <TextInput
              label="비밀번호"
              type="password"
              value={password}
              onChange={setPassword}
              placeholder="••••••••"
              autoComplete="new-password"
            />
          </Grid>
          <HStack>
            <Button label="서버 추가" variant="primary" onClick={handleAddServer}>
              서버 추가
            </Button>
          </HStack>
        </VStack>
      </Card>

      <Card padding={4}>
        <VStack gap={4}>
          <Heading level={2}>전송 정책</Heading>
          {policy && (
            <>
              <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
                <Selector
                  label="기본 청크 크기"
                  value={String(policy.defaultChunkSizeMB)}
                  onChange={(v) =>
                    setPolicy({ ...policy, defaultChunkSizeMB: Number(v) })
                  }
                  options={[
                    { value: '64', label: '64 MB' },
                    { value: '128', label: '128 MB' },
                    { value: '256', label: '256 MB' },
                    { value: '512', label: '512 MB' },
                  ]}
                />
                <NumberInput
                  label="최대 동시 전송"
                  value={policy.maxConcurrentJobs}
                  onChange={(v) => setPolicy({ ...policy, maxConcurrentJobs: v })}
                  min={1}
                  max={16}
                  isIntegerOnly
                  description="초과한 작업은 대기 중 상태로 기다립니다."
                />
                <NumberInput
                  label="자동 재시도 횟수"
                  value={policy.autoRetryCount}
                  onChange={(v) => setPolicy({ ...policy, autoRetryCount: v })}
                  min={0}
                  max={20}
                  isIntegerOnly
                />
                <NumberInput
                  label="재시도 간격 (초)"
                  value={policy.retryIntervalSec}
                  onChange={(v) => setPolicy({ ...policy, retryIntervalSec: v })}
                  min={1}
                  max={300}
                  isIntegerOnly
                />
              </Grid>
              <Switch
                label="청크 체크섬 검증"
                description="청크마다 SHA-256을 검증하고, 불일치 청크만 재전송합니다."
                value={policy.checksumVerify}
                onChange={(checked) =>
                  setPolicy({ ...policy, checksumVerify: checked })
                }
              />
              <HStack gap={3} vAlign="center">
                <Button
                  label="정책 저장"
                  variant="primary"
                  onClick={() => {
                    savePolicy(policy);
                    setSavedAt(Date.now());
                    toast({ body: '전송 정책이 저장됐습니다.' });
                  }}
                >
                  정책 저장
                </Button>
                {savedAt && (
                  <Text type="supporting" color="secondary" hasTabularNumbers>
                    {formatClock(savedAt)} 저장됨 · 최대 동시 전송{' '}
                    {policy.maxConcurrentJobs}건, 기본 청크 {policy.defaultChunkSizeMB} MB
                  </Text>
                )}
              </HStack>
            </>
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
