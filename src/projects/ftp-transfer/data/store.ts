import { useEffect, useState } from 'react';
import { subscribeMonitor } from './adapter';
import type { MonitorSnapshot } from './types';

/**
 * FTP 프로젝트 공유 스토어 훅.
 * 상태 자체는 adapter의 모듈 싱글턴(mock) 또는 원격 API 폴링이 들고 있어
 * 페이지를 오가도 작업/이력/서버/정책이 그대로 유지됩니다.
 * 컨트롤은 adapter의 pauseJob/resumeJob/cancelJob/retryJob/createJobs 등을
 * 호출하면 모든 페이지에 즉시 반영됩니다.
 */
export function useFtpStore(): MonitorSnapshot | null {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  useEffect(() => subscribeMonitor(setSnapshot), []);
  return snapshot;
}
