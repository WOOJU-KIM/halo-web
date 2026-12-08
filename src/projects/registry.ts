import type { ComponentType } from 'react';
import { MonitorPage } from './ftp-transfer/MonitorPage';
import { HistoryPage } from './ftp-transfer/pages/HistoryPage';
import { NewTransferPage } from './ftp-transfer/pages/NewTransferPage';
import { SettingsPage } from './ftp-transfer/pages/SettingsPage';
import { UploadPage } from './ftp-transfer/pages/UploadPage';

/**
 * 프로젝트 레지스트리 (프로젝트 → 페이지 2단계 구조).
 *
 * 새 프로젝트를 추가하려면:
 *  1. src/projects/<project-id>/ 폴더를 만들고 페이지 컴포넌트를 넣은 뒤
 *  2. 이 배열에 프로젝트 항목을 추가하면 사이드바 그룹, 홈 카드,
 *     해시 라우팅(#/<project-id>/<page-id>)에 자동으로 반영됩니다.
 *
 * 기존 프로젝트에 페이지를 추가하려면 그 프로젝트의 pages 배열에
 * 항목을 추가하면 됩니다.
 */
export interface ProjectPageEntry {
  /** 페이지 id. URL은 #/<project-id>/<page-id> */
  id: string;
  /** 사이드바에 표시할 이름 */
  label: string;
  /** Astryx 내장 아이콘 이름 (예: 'upload', 'search', 'wrench') */
  icon?: string;
  component: ComponentType;
}

export interface ProjectEntry {
  /** 프로젝트 id. URL 첫 세그먼트 */
  id: string;
  /** 프로젝트 이름 (사이드바 그룹 헤더, 홈 카드 제목) */
  name: string;
  /** 홈 카드에 표시할 한 줄 설명 */
  description: string;
  /** Astryx 내장 아이콘 이름 */
  icon?: string;
  pages: ProjectPageEntry[];
}

export const PROJECTS: ProjectEntry[] = [
  {
    id: 'ftp-transfer',
    name: 'FTP 전송',
    description: '청크 단위 대용량 FTP 전송 종합 관리 — 모니터링, 컨트롤, 이력, 서버·정책 설정.',
    icon: 'upload',
    pages: [
      {
        id: 'monitor',
        label: '전송 모니터',
        icon: 'arrowsUpDown',
        component: MonitorPage,
      },
      {
        id: 'history',
        label: '전송 이력',
        icon: 'clock',
        component: HistoryPage,
      },
      {
        id: 'new',
        label: '새 전송',
        icon: 'upload',
        component: NewTransferPage,
      },
      {
        id: 'upload',
        label: '로컬 업로드',
        icon: 'upload',
        component: UploadPage,
      },
      {
        id: 'settings',
        label: '서버·설정',
        icon: 'wrench',
        component: SettingsPage,
      },
    ],
  },
];

export interface Route {
  project: ProjectEntry | null;
  page: ProjectPageEntry | null;
}

/** 해시(#/ 또는 #/<project>/<page>)를 라우트로 변환. 홈이면 둘 다 null. */
export function routeFromHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts.length === 0) return { project: null, page: null };
  const project = PROJECTS.find((p) => p.id === parts[0]) ?? null;
  if (!project) return { project: null, page: null };
  const page =
    project.pages.find((p) => p.id === parts[1]) ?? project.pages[0] ?? null;
  return { project, page };
}

export function projectHref(project: ProjectEntry): string {
  const first = project.pages[0];
  return first ? `#/${project.id}/${first.id}` : '#/';
}

export function pageHref(project: ProjectEntry, page: ProjectPageEntry): string {
  return `#/${project.id}/${page.id}`;
}
