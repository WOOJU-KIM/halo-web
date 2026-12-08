import { useEffect, useState } from 'react';
import { AppShell } from '@astryxdesign/core/AppShell';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@astryxdesign/core/SegmentedControl';

import type { ThemeModeChoice } from './theme-mode';

import { HomePage } from './projects/home/HomePage';
import {
  PROJECTS,
  pageHref,
  routeFromHash,
  type Route,
} from './projects/registry';

/** Astryx 내장 아이콘에 'home'이 없어 직접 그린 홈 아이콘. */
function HomeIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
    </svg>
  );
}

/**
 * 앱 셸: 왼쪽 사이드바(홈 + 프로젝트 그룹) + 오른쪽 콘텐츠.
 * 라우팅은 해시만 사용합니다: #/ (홈), #/<project>/<page>.
 * 메뉴 구성은 src/projects/registry.ts가 결정합니다.
 */
export default function App({
  themeMode,
  onThemeModeChange,
}: {
  themeMode: ThemeModeChoice;
  onThemeModeChange: (mode: ThemeModeChoice) => void;
}) {
  const [route, setRoute] = useState<Route>(() =>
    routeFromHash(window.location.hash),
  );

  useEffect(() => {
    const onHashChange = () => setRoute(routeFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const PageComponent = route.page?.component;

  return (
    <AppShell
      contentPadding={6}
      sideNav={
        <SideNav
          header={
            <SideNavHeading heading="Halo Web" subheading="프로젝트 허브" />
          }
          footer={
            <SegmentedControl
              label="테마 모드"
              value={themeMode}
              onChange={(v) => onThemeModeChange(v as ThemeModeChoice)}
            >
              <SegmentedControlItem value="light" label="라이트" />
              <SegmentedControlItem value="dark" label="다크" />
              <SegmentedControlItem value="system" label="시스템" />
            </SegmentedControl>
          }
        >
          <SideNavSection title="메뉴" isHeaderHidden>
            <SideNavItem
              label="홈"
              icon={HomeIcon}
              href="#/"
              isSelected={route.project === null}
            />
          </SideNavSection>

          {PROJECTS.map((project) => (
            <SideNavSection key={project.id} title={project.name}>
              {project.pages.map((page) => (
                <SideNavItem
                  key={page.id}
                  label={page.label}
                  icon={page.icon ?? project.icon}
                  href={pageHref(project, page)}
                  isSelected={
                    route.project?.id === project.id &&
                    route.page?.id === page.id
                  }
                />
              ))}
            </SideNavSection>
          ))}
        </SideNav>
      }
    >
      {PageComponent ? <PageComponent /> : <HomePage />}
    </AppShell>
  );
}
