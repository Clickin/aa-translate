# AA Translator

AA(ASCII Art / Shift-JIS Art) 안의 일본어 대사를 한국어로 번역하는 로컬 우선 번역기입니다.

## 라이선스

AA Translator는 [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`)로 제공합니다.
이 라이선스는 프로젝트 작성자가 권리를 보유하거나 해당 조건으로 배포할 권한이 있는 코드에 적용됩니다.
기존 제3자 코드와 자료에는 각 권리자의 조건이 유지되며, 이 선언으로 별도 이용 허락이 부여되지는 않습니다.

[소스 코드](https://github.com/Clickin/aa-translate)와 아래 빌드 방법을 참고하세요.
GitHub Pages 배포본은 화면 상단의 **소스** 링크에서 해당 빌드의 커밋을 확인할 수 있습니다.

## Source Lineage

이 프로젝트의 근간이 되는 원본은 Google AI Studio applet
`https://aistudio.google.com/apps/640cb8e4-43ab-4833-839a-2204c25d265f?fullscreenApplet=true&showPreview=true&showAssistant=true`
에서 발췌한 AA translator입니다. 현재 저장소는 해당 원형을 pnpm/TypeScript/Hono 기반으로 정리하고, SFX/server/static pages 배포와 provider profile을 추가한 후속 구현입니다.

## hdTrans 로컬 기계번역

상단 **번역 엔진 → hdTrans · 기계번역**을 선택합니다. 스마트 모드의 일괄 번역과 편집 모드의 선택 번역 모두 지원합니다. 첫 요청에서만 같은 사이트에서 WASM 엔진과 압축 사전(합계 약 26 MiB)을 불러와 Web Worker에서 처리합니다. 기본 사전과 사용자 사전을 적용하며 동일한 원문에는 사용자 사전이 우선합니다. AI 프롬프트와 API 키는 사용하지 않고, 실패해도 원문을 외부 API로 재전송하지 않습니다.

**설정 → 사전 → hdTrans 전용 사전**에서는 탭으로 구분된 TXT·TSV 및 Ehnd `UserDict*.txt`를 여러 개 선택할 수 있습니다. UTF-8 또는 BOM이 있는 UTF-16 파일을 사용하세요. 예: `学生<탭>학우<탭>n` (실제 탭 문자). 품사와 옵션을 포함한 원본 행을 엔진에 전달합니다. 사전 이름·형식·내용은 현재 브라우저의 IndexedDB에 자동 저장하고 다음 접속 시 다시 적용합니다. 같은 이름의 파일은 교체되며, 목록에서 제거하면 저장본도 삭제됩니다. 문서를 닫아도 사전은 남습니다. 브라우저 사이트 데이터를 삭제하면 사전도 지워지므로 원본 파일은 따로 보관하세요. AI 프롬프트와 외부 번역 작업 파일에는 포함하지 않습니다. 기존 공용 JSON 사전은 AI 번역에도 사용됩니다.

빌드가 [hdTrans 0.9.10](https://github.com/sokcuri/hdtrans/tree/v0.9.10)의 엔진·사전과 저작권 및 라이선스 고지를 `dist/client/hdtrans/`에 포함합니다. hdTrans는 **AGPL-3.0-only**입니다. 배포 전에 [상위 프로젝트 라이선스 안내](https://github.com/sokcuri/hdtrans/tree/v0.9.10#라이선스)를 확인하고, 결합 프로그램의 라이선스 호환성과 해당 배포본의 전체 대응 소스 제공을 확인하세요.

## 작업 임시 저장

문서 편집, 번역, 스마트 선택 또는 보기 모드 변경 후 1초 동안 추가 변경이 없으면 현재 문서 한 개를 브라우저의 `localStorage`에 저장합니다. 탭을 숨기거나 떠날 때도 대기 중인 변경을 저장합니다. 같은 브라우저·사이트로 돌아오면 자동 복원되며, 앱의 **파일 → 닫기**를 확인하면 저장본도 삭제됩니다.

여러 탭은 한 저장 공간을 공유하므로 한 번에 한 문서만 작업하세요. 저장 공간이 부족하면 본문만 저장하거나 실패를 표시합니다. 임시 저장은 파일 백업을 대신하지 않습니다. 공용 기기에서는 작업 후 다운로드하고 문서를 닫으세요. 실행 취소 내역과 진행 중인 요청은 복원하지 않습니다.

## 진단 로그

상단 **로그**를 펼치면 편집 중에도 번역 시작·완료 건수와 소요 시간, 서버 작업 접수, 재시도 및 오류를 확인할 수 있습니다. 오류가 발생하면 버튼에 누적 오류 수가 표시되며, 번역 실패 시 패널이 자동으로 열립니다. **전체 복사**로 문의에 첨부하거나 **비우기**로 삭제하세요.

Pages와 서버·SEA 모두 현재 탭의 최신 200건만 메모리에 보관합니다. 새로고침 전에 복사하세요. 파일명·원문·번역문·사전 내용·API 키·외부 오류 메시지 원문은 기록하지 않습니다. 실행 파일이 웹 화면을 열기 전에 종료되는 문제는 이 패널에서 확인할 수 없습니다.

## 스마트 번역

- **자동 선택**으로 게시물 머리줄과 그림을 제외하고 일본어 대사를 고릅니다. 세로로 정렬된 대사는 한 열씩 묶어 번역하고 원래 칸에 배치합니다. 감지 결과는 번역 전에 확인하세요.
- **클립보드 복사**: 상단 **본문 복사**는 현재 문서 전체를 복사합니다. 번역 후에는 **번역문 복사**(미번역 부분 포함)와 **원문 복사**(번역한 대사를 원문으로 복원)를 선택할 수 있습니다. 공백과 줄바꿈은 유지하며, 수동 편집 전의 파일 전체를 백업하는 기능은 아닙니다.
- **번역 검수**: 스마트·뷰어 모드에서 번역문에 마우스를 올리거나 Tab으로 초점을 옮기세요. 편집 모드는 번역문 안의 단어를 선택하면 됩니다. 단어의 사전적 뜻이 아닌 해당 대사의 원문과 번역문을 함께 표시합니다. Esc로 숨깁니다. 원문은 문서 임시 저장본에만 보존되며 본문만 저장되는 경우나 번역된 TXT를 새로 불러오는 경우에는 복원할 수 없습니다.
- **스마트 모드에서 일부 복사**: 일반 모드에서 글자를 드래그하고 `Ctrl+C`(macOS `⌘C`)로 복사하세요. 자동 감지에서 빠진 글자도 복사할 수 있으며 번역 대상은 바뀌지 않습니다. 가로·세로·해제 도구가 켜져 있다면 먼저 `Esc`를 누르세요.
- **스마트 모드 단축키**: `0` 자동 선택, `1` 가로, `2` 세로, `3` 해제. `1`~`3` 중 활성화한 키를 다시 누르거나 `Esc`를 누르면 기존 선택을 유지한 채 일반 클릭 모드로 돌아갑니다.
- **가로 / 세로**를 켜고 글자 영역을 드래그하면 방향을 직접 지정합니다. 세로쓰기는 한 열씩 선택하세요. **해제**를 켜고 잘못 잡힌 글자만 드래그하면 나머지 선택은 유지됩니다. **설정 → 선택 규칙**에서 선택한 원문을 항상 선택하거나 제외하도록 이 브라우저에 저장할 수 있습니다.
- **일괄 번역**에서 결과 형식이 맞지 않으면 브라우저가 요청을 나눠 재시도합니다. 추가 요청은 공급자 한도를 사용합니다. 번역되지 않은 대사는 원문과 선택을 유지합니다.
- **파일 → Claude 내보내기**로 선택한 대사와 프롬프트·사전을 `.claude-job.json`으로 저장합니다. 외부 도구에서 각 항목의 `translation`만 채우고, 같은 탭의 스마트 모드에서 선택을 바꾸지 않은 채 **가져오기**를 누르세요. 새로고침하거나 다른 작업을 내보내면 이전 작업을 가져올 수 없습니다. API 키는 내보내지 않습니다.
- **파일 → 이미지 ZIP**에서 현재 문서를 PNG 또는 JPG로 나눠 저장합니다. 이미지에는 브라우저에서 사용할 수 있는 AA 글꼴이 적용됩니다.

## Runtime Modes

공식 지원 모드는 세 가지입니다.

- **SFX mode**: Node.js 26의 `--build-sea`로 만든 단일 실행 파일입니다. 실행 파일 안에 backend와 client assets가 함께 포함됩니다.
- **Server mode**: Node.js에서 Hono backend를 실행합니다. homelab, 자체 VPC, reverse proxy 환경을 위한 모드입니다.
- **Browser BYOK mode**: GitHub Pages 같은 정적 호스팅에 올리는 SPA입니다. backend 없이 브라우저가 provider를 직접 호출하고, API key는 해당 브라우저의 localStorage에만 저장됩니다.

## Development

SolidJS 2와 `@solidjs/web` 기반입니다. Node.js 24와 pnpm 12.31.0을 권장합니다.
Vite+로 개발 서버·빌드·Oxlint·Oxfmt를 실행하며 타입 검사는 TypeScript 7.1을 사용합니다.

```bash
pnpm install --frozen-lockfile
pnpm dev:pages
```

공개용 정적 웹은 http://localhost:3001 에서 실행합니다 (Hono 미사용).
기존 서버 모드를 개발할 때만 `pnpm dev`로 Hono와 클라이언트를 함께 실행합니다.

## Server Mode

```bash
pnpm build
pnpm start:server
```

기본값:

- Host: `0.0.0.0`
- Port: `3000`
- Data dir: `./data`

환경 변수:

- `AA_TRANSLATOR_HOST`
- `AA_TRANSLATOR_PORT`
- `AA_TRANSLATOR_DATA_DIR`
- `GEMINI_API_KEY` 또는 `API_KEY`

Server mode에는 app-layer auth가 없습니다. 네트워크 경계, VPN, reverse proxy에서 접근 제어를 처리해야 합니다.

## SFX Mode

```bash
pnpm package:sfx
```

단일 실행 파일 빌드에는 Node.js 26을 사용합니다. Windows는 `dist/aa-translator.exe`, Linux는 `dist/aa-translator`가 생성됩니다.

기본값:

- Host: `127.0.0.1`
- Port: `3000`

Node SEA와 Bun AOT 실행 파일은 로컬 서버(`127.0.0.1` 또는 `localhost`)가 준비되면 실행할 때마다 기본 브라우저에서 번역기를 한 번 엽니다. 자동 열기를 끄려면 `AA_TRANSLATOR_OPEN_BROWSER=0`을 설정하세요. 브라우저가 열리지 않으면 터미널에 표시된 주소로 직접 접속하세요.

### 실행 파일 업데이트

기본 주소(`127.0.0.1`)에서 실행 파일을 열면 서버가 시작 후 첫 접속 시 GitHub의 최신 정식 릴리스를 한 번 확인합니다. 문서·사전·계정 정보는 보내지 않습니다. 오프라인 사용 시 `AA_TRANSLATOR_UPDATES=0`으로 확인을 끌 수 있습니다. Pages, 일반 Node 서버와 Docker에서는 확인하지 않습니다.

- 정식 버전은 `v1.2.3` 형식의 태그를 비교하며, 태그 없이 빌드한 파일은 빌드 시각 이후에 게시된 정식 릴리스를 안내합니다. `master`의 CI 아티팩트는 업데이트 대상이 아닙니다.
- Windows/Linux x64에서 **업데이트 설치**를 승인하면 같은 종류(SEA 또는 Bun AOT)의 파일을 다운로드하고 GitHub가 제공하는 크기·SHA-256을 대조한 뒤 교체합니다. 작업 중에는 종료하지 않습니다. 저장 후 서버를 종료하고 실행 파일을 다시 열면 적용됩니다. Windows의 기존 파일(`.previous`)은 새 버전이 정상 동작하면 삭제해도 됩니다.
- 쓰기 권한이 없거나 자동 설치가 불가능하면 [정식 릴리스](https://github.com/Clickin/aa-translate/releases/latest)에서 직접 받으세요. 체크섬 검증은 별도의 배포자 서명 검증이 아닙니다.

### ChatGPT 구독으로 번역하기 (로컬 전용)

1. Node SEA 또는 Bun AOT 실행 파일을 실행하면 기본 주소 **http://127.0.0.1:3000/** 가 열립니다. 일반 Node 서버는 `AA_TRANSLATOR_HOST=127.0.0.1`로 시작해야 합니다. GitHub Pages나 외부 공개 서버에서는 지원하지 않습니다.
2. **설정 → 프로필 → 새 프로필 → Provider → ChatGPT 구독**을 선택하고 저장한 뒤 **Continue with ChatGPT**를 누릅니다. 새 탭에서 OpenAI에 로그인하고 구독 사용 권한을 승인합니다. 다른 계정은 새 프로필로 등록하세요.
3. 완료 탭을 닫고 돌아와 계정에 표시되는 모델을 선택한 뒤 저장합니다. 번역 엔진에서 **AI · ChatGPT 구독**을 선택합니다. 연결 테스트도 구독 사용량을 소비합니다.
4. **추론 강도**는 자동이면 모델 기본값을 사용합니다. 빠른 번역을 원하면 지원 모델에서 `none` 또는 `low`를 선택하세요. **병렬 요청 수**는 스마트 일괄 번역에만 적용됩니다. 기본 3개, 1개는 순차 처리입니다. 한 요청당 최대 32개 대사를 처리하며, 여러 요청이 필요한 경우에만 병렬로 실행합니다. 설정 변경 후 **저장**을 누르세요.
5. 프로필에서 로그아웃하거나 [ChatGPT 사용량 설정](https://chatgpt.com/settings/usage)에서 앱 권한과 한도를 관리합니다.

[공식 ChatGPT 구독 연동](https://developers.openai.com/siwc/token-sharing-open-source)을 지원하는 계정이 필요합니다. 번역 텍스트·프롬프트·공용 사전을 OpenAI로 전송하며 구독 한도나 크레딧이 적용됩니다. API 키 과금으로 자동 전환하지 않습니다. 로그인 상태는 실행 파일을 다시 시작해도 유지되며, 만료가 가까운 토큰은 다음 요청 때 자동으로 갱신됩니다. 사용자 홈의 `.aa-translator`에 호스트 ID와 계정 등록 정보, 프로필별 세션을 저장합니다. Windows는 현재 사용자 DPAPI로 세션을 암호화하며 macOS·Linux는 소유자 전용 파일(0600)에 저장합니다. 이 폴더는 공유하지 마세요. 로그아웃하면 세션은 삭제되고 계정 등록 정보만 남습니다. 권한이 취소되거나 갱신 토큰이 만료되면 다시 로그인하세요. 전용 로컬 서버를 외부에 프록시하거나 다른 사용자와 공유하지 마세요.

### Windows에서 Bun AOT 비교 빌드

Node.js 26과 pnpm 외에 Bun 1.5.0이 필요합니다. `bun compile`은 교차 컴파일을 지원하지 않으므로 Windows x64 실행 파일은 Windows x64에서 빌드하세요. 기본 Node SEA 빌드와 별개이며 두 파일을 함께 보관할 수 있습니다.

```powershell
pnpm install --frozen-lockfile
pnpm run package:bun-aot
.\dist\aa-translator-bun-aot.exe
```

Node SEA와 비교하려면 실행 중인 서버를 Ctrl+C로 종료한 뒤 `pnpm run package:sfx`로 빌드하고 `.\dist\aa-translator.exe`를 실행하세요.

## Browser BYOK Mode

```bash
pnpm run build:pages
```

`dist/client`를 GitHub Pages, Cloudflare Pages 같은 정적 호스팅에 배포합니다.

제약:

- Gemini는 브라우저에서 직접 호출하는 기본 대상입니다.
- OpenAI-compatible profile도 만들 수 있지만 provider의 CORS 정책과 HTTPS page -> HTTP localhost mixed content 제한을 그대로 받습니다.
- Local LLM server는 Server/SFX mode에서 사용하는 것을 기본으로 합니다.
- Browser BYOK mode에는 backend secret 저장소가 없습니다. key는 사용자 본인 브라우저에만 저장됩니다.

## Docker

Server mode 이미지를 빌드합니다.

```bash
docker build -t aa-translator .
docker run --rm -p 3000:3000 -v aa-translator-data:/app/data aa-translator
```

Local LLM은 Docker container에서 접근 가능한 host 또는 같은 Docker network의 OpenAI-compatible endpoint를 profile로 등록합니다.

## 정적 웹 배포

`pnpm run build:pages` 후 `pnpm preview:pages`로 결과물을 확인합니다.
상대 경로를 사용하므로 도메인 루트와 GitHub 프로젝트 하위 경로에 같은 `dist/client`를 배포할 수 있습니다.
브라우저가 AI 공급자에 직접 요청하므로 호스팅을 바꿔도 공급자의 CORS 제한은 그대로입니다.
운영자 API 키를 빌드 환경 변수나 정적 파일에 넣지 마세요. 도메인을 바꾸면 브라우저에 저장한 설정은 자동 이전되지 않습니다.

### Cloudflare Pages

Git 저장소를 연결한 뒤 다음과 같이 설정합니다. Workers, Pages Functions, 홈랩 서버는 필요 없습니다.

- Production branch: `master`
- Framework preset: None
- Build command: `pnpm run build:pages`
- Build output directory: `dist/client`
- Build environment: `NODE_VERSION=24`, `PNPM_VERSION=12.31.0`

배포 후 Pages 프로젝트의 Custom domains에서 사용할 도메인을 연결합니다.

### GitHub Pages

현재 공개 주소: https://clickin.github.io/aa-translate/

`pnpm run build:pages` 이후 `pnpm run test:pages`로 Chrome에서 실제 WASM 번역을 확인합니다. 로컬에는 Google Chrome이 필요합니다. Pages 워크플로는 저장소 하위 경로에서 이 검사를 통과한 산출물만 배포합니다.

`master` branch에 push하면 GitHub Actions가 `pnpm run build:pages` 결과를 GitHub Pages에 배포합니다. hdTrans 외에 API를 사용하는 경우 정적 Pages 빌드는 Browser BYOK mode이므로 local LLM은 CORS/mixed-content 제약을 받을 수 있고, local LLM 사용자는 SFX 또는 Docker/server mode를 권장합니다.

## Release Artifacts

`master`에 push하거나 수동 실행하면 [GitHub Actions → Release](https://github.com/Clickin/aa-translate/actions/workflows/release.yml)에서 네이티브 실행 파일 4개를 빌드합니다. 해당 실행의 **Artifacts**에서 14일간 다운로드할 수 있습니다. ZIP을 풀고 실행하세요. Linux에서는 먼저 `chmod +x 파일명`으로 실행 권한을 부여하세요.

| OS | Node SEA | Bun 1.5.0 AOT |
| --- | --- | --- |
| Windows x64 | `aa-translator-windows-x64.exe` | `aa-translator-bun-aot-windows-x64.exe` |
| Linux x64 | `aa-translator-linux-x64` | `aa-translator-bun-aot-linux-x64` |

각 파일을 독립 실행해 서버와 내장 웹 자산을 확인한 뒤 업로드합니다. `v*` 태그를 push할 때만 GitHub Release에 실행 파일을 첨부하고 GHCR에 Docker 이미지를 게시합니다.

## Provider Profiles

정적 웹은 브라우저에, Server/SFX는 백엔드에 프로필을 저장합니다.

- `gemini`
- `openai-compatible`

Ollama, LM Studio, vLLM, LocalAI는 OpenAI-compatible profile로 연결합니다.

## Quality Gates

```bash
pnpm test
pnpm run check
pnpm run lint
pnpm run build
pnpm run package:sfx
```
