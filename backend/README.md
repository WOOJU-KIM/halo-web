# Halo Web 업로드 백엔드 (tus)

브라우저에서 로컬 대용량 파일(최대 300GB)을 청크 단위로 올리고, 연결이
끊겨도 이어서 재개할 수 있는 백엔드입니다. 표준 프로토콜인
[tus](https://tus.io) (resumable upload protocol)를 사용합니다.

## 아키텍처

```
브라우저 (tus-js-client)
  │  POST /files            업로드 생성 (Upload-Length + 메타데이터)
  │  PATCH /files/:id       청크 전송 (Upload-Offset 기준)
  │  HEAD  /files/:id       끊긴 뒤 재개 지점 확인
  ▼
이 백엔드 (Express + @tus/server + @tus/file-store)
  │  청크를 메모리에 쌓지 않고 디스크(UPLOAD_DIR)에 스트리밍 기록
  │  완료 시 COMPLETED_DIR로 원본 파일명 이동 (충돌 시 자동 번호 부여)
  ▼
(선택) FTP 릴레이 (basic-ftp) — FTP_* 환경변수가 있을 때만 목적지로 전송
```

서버 부담은 네트워크 대역폭과 디스크 쓰기 속도가 전부입니다. 청크를
메모리에 버퍼링하지 않으므로 CPU·메모리 사용량은 파일 크기와 무관하게
낮게 유지됩니다.

## 실행

```bash
cd backend
npm install
npm run dev     # 개발 (tsx watch)
npm run build   # 타입 체크 + 빌드
npm start       # 빌드 결과 실행 (dist/index.js)
```

기본 포트 8080, tus 엔드포인트는 `http://localhost:8080/files` 입니다.

## 환경변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `8080` | 리슨 포트 |
| `UPLOAD_DIR` | `./uploads` | 청크 수신·조립 디렉터리 |
| `COMPLETED_DIR` | `./completed` | 완료 파일 이동 디렉터리 |
| `MAX_UPLOAD_BYTES` | `322122547200` (300GiB) | 업로드 최대 크기 |
| `CORS_ORIGINS` | `http://localhost:5173` | 허용 오리진 (쉼표 구분) |
| `UPLOAD_TOKEN` | (없음) | 설정 시 `Authorization: Bearer <토큰>` 필수 |
| `FTP_HOST` | (없음) | FTP 릴레이 대상 호스트 (없으면 릴레이 생략) |
| `FTP_PORT` | `21` | FTP 포트 |
| `FTP_USER` / `FTP_PASSWORD` | (없음) | FTP 계정 (비밀번호는 환경변수로만) |
| `FTP_REMOTE_DIR` | `/` | FTP 목적지 기본 디렉터리 |
| `FTP_SECURE` | `false` | `true`면 FTPS(explicit TLS) |

업로드 메타데이터에 `destination` (예: `/incoming`)을 넣으면 릴레이
목적지 디렉터리를 업로드별로 지정할 수 있습니다. `filename`, `filetype`도
메타데이터로 받습니다.

> **디스크 공간**: 300GB 파일을 받으려면 `UPLOAD_DIR`와 `COMPLETED_DIR`가
> 있는 볼륨에 그만큼의 여유 공간이 필요합니다. 두 디렉터리를 같은
> 볼륨에 두면 완료 시 복사가 아닌 이름 변경(rename)으로 끝나 빠릅니다.
> 다른 볼륨이면 완료 시점에 파일 전체를 한 번 복사합니다.

> **인증**: 기본값은 인증 없음(로컬 개발용)입니다. 실제 배포 전에는
> `UPLOAD_TOKEN`을 설정하거나, `src/index.ts`의 `requireToken`
> 미들웨어를 세션/JWT 인증으로 교체하세요. 이 미들웨어가 `/files`와
> `/uploads` 앞에 이미 걸려 있습니다.

## 엔드포인트

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/files` | tus 업로드 생성 |
| HEAD | `/files/:id` | 재개 지점(Upload-Offset) 확인 |
| PATCH | `/files/:id` | 청크 전송 |
| DELETE | `/files/:id` | 업로드 취소·삭제 |
| GET | `/health` | 상태 확인 |
| GET | `/uploads` | 진행 중/완료 업로드 목록 (JSON) |

## curl 예시 (생성 → 청크 → 재개 확인 → 완료)

```bash
# 1) 업로드 생성 (메타데이터는 base64)
curl -i -X POST http://localhost:8080/files \
  -H "Tus-Resumable: 1.0.0" \
  -H "Upload-Length: 3000000" \
  -H "Upload-Metadata: filename $(echo -n 'big.bin' | base64),destination $(echo -n '/incoming' | base64)"
# -> 201, Location: /files/<id>

# 2) 첫 청크 전송
curl -i -X PATCH http://localhost:8080/files/<id> \
  -H "Tus-Resumable: 1.0.0" \
  -H "Upload-Offset: 0" \
  -H "Content-Type: application/offset+octet-stream" \
  --data-binary @chunk-1
# -> 204, Upload-Offset: <받은 바이트 수>

# 3) 끊긴 뒤 재개 지점 확인
curl -I http://localhost:8080/files/<id> -H "Tus-Resumable: 1.0.0"
# -> Upload-Offset 헤더가 이어받을 위치

# 4) 그 오프셋부터 나머지 청크를 PATCH하면 완료 후
#    completed/big.bin 으로 이동하고, FTP 설정이 있으면 릴레이됩니다.
```

## 프론트엔드 연결 (tus-js-client)

Halo Web의 "로컬 업로드" 페이지(`#/ftp-transfer/upload`,
`src/projects/ftp-transfer/pages/UploadPage.tsx`)가 이미 연결돼 있습니다.
백엔드 주소는 프론트 환경변수 `VITE_UPLOAD_API_URL`로 지정합니다
(기본값 `http://localhost:8080`, 엔드포인트는 `<주소>/files`).
페이지는 `GET /health`로 연결 상태를 표시하고, 목적지 서버·경로를
메타데이터 `destinationServer`/`destination`으로 전달합니다.
아래는 직접 붙일 때의 최소 예시입니다.

```ts
import * as tus from 'tus-js-client';

const upload = new tus.Upload(file, {
  endpoint: 'http://localhost:8080/files',
  chunkSize: 32 * 1024 * 1024, // 16~64MB 권장
  retryDelays: [0, 1000, 3000, 5000, 10000],
  metadata: { filename: file.name, filetype: file.type, destination: '/incoming' },
  onProgress: (sent, total) => { /* 진행률 표시 */ },
  onSuccess: () => { /* 완료 */ },
});
upload.start();
```

- `chunkSize`는 16~64MB를 권장합니다. 너무 작으면 요청 오버헤드가,
  너무 크면 재전송 손실이 커집니다.
- `parallelUploads`는 파일을 쪼개 병렬로 올리는 옵션인데, 서버 디스크와
  네트워크를 더 쓰므로 기본값(1)으로 시작하고 필요할 때만 올리세요.
- 브라우저 탭을 닫으면 전송이 멈춥니다. 같은 파일을 다시 선택하면
  tus-js-client의 fingerprint로 이전 업로드를 찾아 재개할 수 있습니다.

## nginx 리버스 프록시 주의사항 (대용량)

```nginx
location /files {
    proxy_pass http://127.0.0.1:8080;
    client_max_body_size 0;            # 청크 크기 제한 해제
    proxy_request_buffering off;       # 청크를 버퍼링하지 않고 스트리밍
    proxy_http_version 1.1;
    proxy_read_timeout 3600s;          # 긴 전송 대비
    proxy_send_timeout 3600s;
}
```

`proxy_request_buffering`을 끄지 않으면 nginx가 청크를 임시 파일에 다
받은 뒤에야 백엔드로 넘겨서, 재개 지점이 실제 수신량과 어긋날 수
있습니다.
