# Halo Web

여러 프로젝트의 모니터링/도구 페이지를 모아두는 웹앱입니다.
Meta의 오픈소스 디자인 시스템 [Astryx](https://github.com/meta/astryx)
(`@astryxdesign/core` + `@astryxdesign/theme-neutral`) 기반으로 만들었습니다.
사이드바 하단에서 라이트/다크/시스템 테마 모드를 전환할 수 있고, 선택은 브라우저에 저장됩니다.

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
    ftp-transfer/          FTP 전송 프로젝트 (종합 관리 UI)
      MonitorPage.tsx      전송 모니터 (작업별/목적지 서버별 보기) + 컨트롤 (일시정지/재개/취소/재전송)
      pages/
        HistoryPage.tsx    전송 이력 (기간/상태/목적지 서버 필터·검색/상세/재전송)
        NewTransferPage.tsx 새 전송 등록 폼
        UploadPage.tsx     로컬 파일 업로드 (tus 청크 전송, 일시정지/재개/취소)
        SettingsPage.tsx   서버 목록·연결 테스트·전송 정책
      data/                데이터 모델 + 어댑터 + 공유 스토어 (mock/API 연결 지점)
      components/          청크 그리드, 처리량 차트, 공통 UI
```

- 라우팅: `#/` 홈, `#/<project>/<page>` (예: `#/ftp-transfer/monitor`)
- 새 프로젝트 추가: `src/projects/<id>/` 폴더를 만들고
  `src/projects/registry.ts`의 `PROJECTS` 배열에 항목을 추가하면
  사이드바 그룹, 홈 카드, 라우팅에 자동 반영됩니다.
- 기존 프로젝트에 페이지 추가: 그 프로젝트의 `pages` 배열에 항목 추가.

## FTP 전송 데이터 연결

지금은 시뮬레이션(mock) 공유 스토어가 1초마다 갱신되고, 모든 FTP 페이지가
같은 상태를 봅니다. 일시정지/재개/취소/재전송, 새 전송 등록, 서버 추가,
정책 저장이 실제로 mock 상태에 반영됩니다.

실제 전송 시스템 API를 붙이려면
`src/projects/ftp-transfer/data/adapter.ts`의
`ADAPTER_CONFIG.endpoint`에 API URL을 넣으세요. 조회는 GET으로
`MonitorSnapshot` 형태를 받고, 컨트롤은 POST로 나갑니다
(엔드포인트 규약은 adapter.ts 상단 주석 참고).
응답 형태는 `data/types.ts`의 `MonitorSnapshot`을 참고하세요.

## 업로드 백엔드

로컬 대용량 파일(최대 300GB) 청크 업로드·재개(tus 프로토콜)와 선택적
FTP 릴레이를 담당하는 백엔드는 [`backend/`](backend/README.md)에 있습니다.
프론트 "로컬 업로드" 페이지(`#/ftp-transfer/upload`)가 이 백엔드에
연결되며, 백엔드 주소는 `VITE_UPLOAD_API_URL` 환경변수로 바꿀 수 있습니다
(기본값 `http://localhost:8080`). 백엔드가 꺼져 있으면 페이지에 연결
불가 배너가 표시되고 시작 버튼이 비활성화됩니다.
