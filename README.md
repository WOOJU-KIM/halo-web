# Halo Web

여러 프로젝트의 모니터링/도구 페이지를 모아두는 웹앱입니다.
Meta의 오픈소스 디자인 시스템 [Astryx](https://github.com/meta/astryx)
(`@astryxdesign/core` + `@astryxdesign/theme-neutral`) 기반으로 만들었습니다.

## 실행

```bash
npm install
npm run dev      # 개발 서버
npm run build    # 타입 체크 + 프로덕션 빌드
npm run preview  # 빌드 결과 미리보기
```

## 구조: 프로젝트 → 페이지

```
src/
  App.tsx                  앱 셸 (사이드바 + 콘텐츠, 해시 라우팅)
  projects/
    registry.ts            프로젝트/페이지 레지스트리 ← 메뉴의 기준
    home/HomePage.tsx      홈 (프로젝트 카드 목록)
    ftp-transfer/          FTP 전송 프로젝트
      MonitorPage.tsx      전송 모니터 페이지
      data/                데이터 모델 + 어댑터 (mock/API 연결 지점)
      components/          청크 그리드, 처리량 차트
```

- 라우팅: `#/` 홈, `#/<project>/<page>` (예: `#/ftp-transfer/monitor`)
- 새 프로젝트 추가: `src/projects/<id>/` 폴더를 만들고
  `src/projects/registry.ts`의 `PROJECTS` 배열에 항목을 추가하면
  사이드바 그룹, 홈 카드, 라우팅에 자동 반영됩니다.
- 기존 프로젝트에 페이지 추가: 그 프로젝트의 `pages` 배열에 항목 추가.

## FTP 전송 모니터 데이터 연결

지금은 시뮬레이션(mock) 데이터가 1초마다 갱신됩니다.
실제 전송 시스템 API를 붙이려면
`src/projects/ftp-transfer/data/adapter.ts`의
`ADAPTER_CONFIG.endpoint`에 API URL을 넣으세요.
응답 형태는 `data/types.ts`의 `MonitorSnapshot`을 참고하세요.
