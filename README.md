# AA Translator

일본어 AA(ASCII Art / Shift-JIS Art)에서 그림은 그대로 두고 대사만 골라 한국어로 번역하는 편집기입니다. 가로·세로 대사를 번역하고, 번역문에 마우스를 올려 원문과 비교할 수 있습니다.

**[웹에서 바로 시작](https://clickin.github.io/aa-translate/)** · [최신 실행 파일](https://github.com/Clickin/aa-translate/releases/latest) · [오류 제보](https://github.com/Clickin/aa-translate/issues)

## 어떤 버전을 쓰면 되나요?

| 원하는 작업 | 추천 | 처음 사용할 때 |
| --- | --- | --- |
| 설치나 API 키 없이 번역 | [웹 버전](https://clickin.github.io/aa-translate/) | **hdTrans · 기계번역**을 선택하면 브라우저에서 처리합니다. |
| ChatGPT 구독, AI API, 로컬 LLM 사용 | **Go 경량판** | 실행 파일은 약 9 MiB입니다. hdTrans를 쓸 때만 엔진과 사전을 추가로 받습니다. |
| 첫 번역부터 인터넷 없이 사용 | **Node SEA 내장판** | hdTrans 엔진과 사전이 들어 있습니다. 업데이트 조회도 끄려면 `AA_TRANSLATOR_UPDATES=0`을 설정하세요. |

| 운영체제 | Go 경량판 | Node SEA 내장판 |
| --- | --- | --- |
| Windows x64 | [EXE 다운로드](https://github.com/Clickin/aa-translate/releases/latest/download/aa-translator-go-windows-x64.exe) | [EXE 다운로드](https://github.com/Clickin/aa-translate/releases/latest/download/aa-translator-windows-x64.exe) |
| Linux x64 | [실행 파일 다운로드](https://github.com/Clickin/aa-translate/releases/latest/download/aa-translator-go-linux-x64) | [실행 파일 다운로드](https://github.com/Clickin/aa-translate/releases/latest/download/aa-translator-linux-x64) |

두 실행판 모두 Go나 Node.js를 별도로 설치할 필요가 없습니다. Windows에서는 받은 파일을 실행하고, Linux에서는 `chmod +x 파일명`으로 실행 권한을 준 뒤 `./파일명`을 실행하세요. 브라우저가 자동으로 열리지 않으면 [127.0.0.1:3000](http://127.0.0.1:3000/)으로 접속하세요. 사용하는 동안 서버 창을 열어 두고, 작업을 저장한 뒤 `Ctrl+C`로 종료합니다.

## 첫 번역

1. `.txt`, `.mlt`, `.ast` 파일을 끌어 놓거나 **빈 문서로 시작**을 눌러 AA를 붙여 넣습니다. 글자가 깨지면 파일을 UTF-8로 변환해 다시 여세요.
2. 상단 번역 엔진에서 **hdTrans · 기계번역**을 선택합니다. AI를 쓰려면 먼저 [프로필을 설정](#ai-번역-설정)하세요.
3. **스마트** 모드에서 `0`을 눌러 대사를 자동 선택합니다. 그림을 잘못 번역하지 않도록 애매한 부분은 선택하지 않을 수 있습니다.
4. 선택을 확인하고 빠진 대사는 `1` 또는 `2`로 추가한 뒤 **일괄 번역**을 누릅니다. 한 구절만 번역하려면 **편집** 모드에서 글자를 선택하고 **번역**을 누르세요.
5. 번역문에 마우스를 올려 원문을 확인하고 **파일 → TXT 다운로드**로 저장합니다. 서식이 필요한 경우 **파일 → 이미지 ZIP**에서 PNG나 JPG를 선택하세요.

### 스마트 모드 단축키

| 조작 | 결과 |
| --- | --- |
| `0` | 일본어 대사 자동 선택 |
| 대사 클릭 | 번역 대상에 추가하거나 제외 |
| `1` → 드래그 | 가로 대사 추가 |
| `2` → 드래그 | 세로 대사를 위에서 아래로 한 열씩 추가 |
| `3` → 드래그 | 잘못 선택된 글자만 제외 |
| `Esc` 또는 활성화한 `1`~`3` 다시 누르기 | 현재 번역 대상은 유지하고 일반 조작으로 복귀 |
| 일반 상태에서 드래그 → `Ctrl+C` / `⌘C` | 자동 감지에서 빠진 문자도 번역 대상을 바꾸지 않고 복사 |

반복되는 오인식은 **설정 → 선택 규칙**에 저장하세요. 다음 자동 선택부터 원문 전체가 일치할 때 적용됩니다. 일괄 번역에서 응답 형식이 맞지 않으면 요청을 나눠 재시도할 수 있으며, 추가 요청은 공급자 한도를 사용합니다.

### 원문 검수와 복사

- **스마트·뷰어**에서는 번역문에 마우스를 올리거나 `Tab`으로 이동하세요. **편집**에서는 번역한 단어를 선택하세요. 해당 단어가 속한 대사의 원문과 번역문을 표시합니다. `Esc`로 닫습니다.
- **번역문 복사**는 미번역 부분을 포함한 현재 문서 전체를, **원문 복사**는 번역한 대사를 원문으로 되돌린 문서 전체를 복사합니다. 수동 편집 전 파일을 복원하는 기능은 아닙니다.
- **파일 → Claude 내보내기**는 선택한 대사와 프롬프트·공용 사전을 `.claude-job.json`으로 저장합니다. API 키는 포함하지 않습니다. 외부에서 각 항목의 `translation`만 채우고, 같은 탭에서 선택을 유지한 채 **파일 → 가져오기**를 누르세요. 새로고침하거나 다른 작업을 내보내면 이전 작업을 가져올 수 없습니다.

## hdTrans와 사용자 사전

hdTrans는 브라우저의 Web Worker에서 실행됩니다. **원문과 사전을 번역 서버로 보내지 않으며**, 실패해도 AI로 자동 전환하지 않습니다.

Go 경량판은 hdTrans를 처음 쓸 때만 [공식 npm 패키지](https://www.npmjs.com/package/hdtrans/v/0.9.10)(약 20.6 MiB)를 받아 `pnpm-lock.yaml`에 고정된 SHA-512와 대조합니다. OS 사용자 캐시의 `aa-translator` 폴더에 저장하므로 이후에는 오프라인에서도 사용할 수 있습니다. 캐시를 삭제하면 다시 받아야 합니다.

**설정 → 사전 → hdTrans 전용 사전**에서 탭으로 구분한 TXT·TSV 또는 Ehnd `UserDict*.txt`를 여러 개 불러올 수 있습니다. UTF-8이나 BOM이 있는 UTF-16을 사용하세요. 예를 들어 다음 행은 `学生`을 `학우`로 번역합니다.

```text
学生	학우	n
```

동일한 원문은 사용자 사전이 우선합니다. 같은 이름의 파일은 교체되며 목록에서 제거하면 저장본도 삭제됩니다. **hdTrans 전용 사전은 AI와 외부 번역 작업에 포함되지 않습니다.** 공용 JSON 사전은 hdTrans와 AI가 함께 사용합니다.

## AI 번역 설정

### ChatGPT 구독

[공식 구독 연동](https://developers.openai.com/siwc/token-sharing-open-source)을 지원하는 계정과 `127.0.0.1`에서 실행한 로컬 서버가 필요합니다. 공개 웹 버전에서는 사용할 수 없습니다.

1. **설정 → 프로필 → 새 프로필 → Provider → ChatGPT 구독**을 선택하고 저장합니다.
2. **Continue with ChatGPT**를 누르고 새 탭에서 로그인과 권한 승인을 마칩니다.
3. 번역기로 돌아와 계정에 표시되는 모델을 선택한 뒤 저장하고, 번역 엔진을 **AI · ChatGPT 구독**으로 바꿉니다.

빠른 번역을 원하면 모델이 지원하는 **추론 강도** 중 `none` 또는 `low`부터 시도하세요. **병렬 요청 수**는 일괄 번역에만 적용됩니다. 기본값은 3이고, 1이면 순차 처리합니다. 요청당 최대 32개 대사를 보내며 긴 문장은 더 작은 묶음으로 나눕니다.

번역 텍스트·프롬프트·공용 사전을 OpenAI로 전송합니다. 연결 테스트도 [구독 사용량](https://chatgpt.com/settings/usage)을 소비하며 별도 API 키 과금으로 전환하지 않습니다. 로그인은 재시작 후에도 유지됩니다. 다른 계정은 새 프로필로 등록하세요.

### Gemini · OpenAI 호환 API · 로컬 LLM

**설정 → 프로필**에서 공급자, 주소, 모델과 필요한 API 키를 입력하세요. Ollama, LM Studio, vLLM, LocalAI는 **OpenAI-compatible**로 연결합니다.

웹 버전은 브라우저에서 공급자로 직접 요청하므로 CORS 정책과 HTTPS에서 HTTP로의 접속 제한을 받습니다. 로컬 LLM에는 실행판을 권장합니다. Docker에서는 컨테이너에서 접근할 수 있는 주소를 사용하세요.

## 저장 위치와 문제 해결

| 항목 | 저장 위치와 주의점 |
| --- | --- |
| 작업 중인 문서 한 개 | 브라우저 `localStorage`. 변경 후 1초 또는 탭을 떠날 때 저장합니다. **파일 → 닫기**를 확인하면 삭제됩니다. |
| hdTrans 전용 사전 | 브라우저 IndexedDB. 문서를 닫아도 유지되지만 사이트 데이터를 지우면 삭제됩니다. |
| AI 프로필·API 키 | 웹은 브라우저 `localStorage`, 실행판·서버는 작업 폴더의 `data/profiles.json`입니다. 공유하지 마세요. |
| ChatGPT 로그인 | 사용자 홈의 `.aa-translator`. Windows는 현재 사용자의 DPAPI, macOS·Linux는 소유자 전용 파일 권한을 사용합니다. 로그아웃하면 세션은 삭제되며 재로그인용 등록 정보는 남습니다. |
| 진단 로그 | 현재 탭 메모리에 최근 200건만 보관합니다. 새로고침 전에 **로그 → 전체 복사**로 오류를 제보하세요. |

실행판과 서버는 프로필 저장 중 `profiles.json.lock` 디렉터리로 동시 변경을 막고, 기존 파일이 있으면 직전 정상본 한 개를 `profiles.json.bak`에 보관합니다. **백업에도 이전 API 키가 평문으로 남을 수 있습니다.** 파일이 손상되면 저장을 중단합니다. 복구하려면 서버를 모두 종료하고 손상된 파일을 다른 이름으로 옮긴 뒤 백업을 `profiles.json`으로 복사하세요. 공급자나 서버 출처(프로토콜·호스트·포트)를 바꾸면 API 키를 다시 입력하세요.

**임시 저장은 백업이 아닙니다.** 여러 탭이 같은 저장 공간을 사용합니다. 저장 공간이 부족하면 본문만 남거나 저장에 실패할 수 있습니다. 내려받은 TXT에는 검수용 원문이 없으므로 원본 파일도 보관하세요. 실행 취소 기록과 진행 중이던 요청은 복원되지 않습니다.

실행판을 바꿀 때는 기존 서버를 종료하고 같은 작업 폴더·브라우저·주소·포트를 사용하세요. `localhost`와 `127.0.0.1`은 브라우저 저장 공간이 다릅니다. 앱 로그에는 파일명·본문·사전 내용·키·외부 오류 원문을 기록하지 않습니다. 브라우저가 열리기 전에 종료되면 터미널에서 실행해 메시지를 확인하세요.

### 실행 파일 업데이트

기본 주소에서 첫 접속 시 서버가 GitHub의 최신 정식 릴리스를 확인합니다. 문서·사전·계정 정보는 보내지 않습니다. Windows·Linux x64에서 **업데이트 설치**를 승인하면 같은 종류의 실행 파일을 받고 크기와 SHA-256을 대조한 뒤 교체합니다. 체크섬 확인은 배포자 서명 검증과 다릅니다.

작업을 저장한 뒤 실행 파일을 다시 시작하면 적용됩니다. Windows의 `.previous` 백업은 정상 동작을 확인한 다음 삭제해도 됩니다. 자동 설치가 안 되면 [릴리스 페이지](https://github.com/Clickin/aa-translate/releases/latest)에서 직접 받으세요. 웹·일반 서버·Docker는 이 기능을 사용하지 않습니다.

## 개발 및 배포

<details>
<summary>로컬 개발과 실행 파일 빌드</summary>

프론트엔드는 SolidJS 2, TypeScript 7.1, Vite+를 사용합니다. Node.js 26과 pnpm 12.31.0을 권장합니다. Go 빌드에는 Go 1.26 이상도 필요합니다.

```bash
pnpm install --frozen-lockfile
pnpm dev:pages       # 정적 웹: http://localhost:3001
pnpm dev             # Hono 서버와 프론트엔드 개발
```

| 명령 | 결과 (Windows는 `.exe` 추가) |
| --- | --- |
| `pnpm run package:go` | `dist/aa-translator-go` 경량판 |
| `pnpm run package:go:offline` | `dist/aa-translator-go-offline` hdTrans 내장판 (직접 빌드용) |
| `pnpm run package:sfx` | `dist/aa-translator` Node.js 26 SEA |

Go 명령은 먼저 `backend/client`를 생성하고 `go:embed`로 포함합니다. 같은 폴더를 쓰므로 두 빌드를 동시에 실행하지 마세요. Bash에서는 `GOOS=windows GOARCH=amd64 pnpm run package:go`처럼 교차 빌드할 수 있습니다. Go 의존성 라이선스는 실행 중 `/go-licenses.txt`에서 확인할 수 있습니다.

```bash
pnpm run check
pnpm run lint
pnpm test
pnpm run package:go
go test ./backend
pnpm run build:pages
pnpm run test:pages  # Google Chrome 필요
```

[Release 워크플로](https://github.com/Clickin/aa-translate/actions/workflows/release.yml)는 `master` 푸시 또는 수동 실행 시 Windows·Linux x64용 Go 경량판과 Node SEA를 빌드하고 기동 검사를 합니다. **Artifacts**는 14일간 보관합니다. `v*` 태그 푸시 시에만 정식 릴리스와 GHCR Docker 이미지를 게시합니다. 자동 업데이트는 `v1.2.3` 형식의 태그를 비교하며 태그 없이 빌드한 실행 파일은 빌드 시각 이후의 정식 릴리스만 안내합니다.

</details>

<details>
<summary>자체 서버 · Docker · 환경 변수</summary>

**서버 자체에는 사용자 인증이 없습니다.** 인터넷에 그대로 공개하지 마세요. 일반 서버는 VPN이나 인증 프록시 등으로 접근을 제한하고, ChatGPT 구독을 사용하는 로컬 실행판은 프록시로 공유하지 마세요.

```bash
pnpm build
pnpm start:server
```

또는 Docker로 실행합니다.

```bash
docker build -t aa-translator .
docker run --rm -p 127.0.0.1:3000:3000 -v aa-translator-data:/app/data aa-translator
```

| 환경 변수 | 설명 |
| --- | --- |
| `AA_TRANSLATOR_HOST` | 실행판 기본 `127.0.0.1`, 일반 Node 서버 기본 `0.0.0.0`. Go는 `127.0.0.1` 또는 `localhost`만 허용하며 ChatGPT에는 `127.0.0.1`이 필요합니다. |
| `AA_TRANSLATOR_PORT` | 기본 `3000` |
| `AA_TRANSLATOR_DATA_DIR` | 프로필 저장 폴더. 기본 `./data` |
| `AA_TRANSLATOR_OPEN_BROWSER=0` | 실행판의 브라우저 자동 열기 해제 |
| `AA_TRANSLATOR_UPDATES=0` | 실행판의 GitHub 업데이트 조회 해제 |
| `GEMINI_API_KEY` 또는 `API_KEY` | 서버 기본 Gemini 프로필의 API 키 |

</details>

<details>
<summary>GitHub Pages · Cloudflare Pages</summary>

`pnpm run build:pages` 후 `pnpm run preview:pages`로 확인합니다. `dist/client`를 도메인 루트나 저장소 하위 경로에 배포할 수 있습니다. 운영자 API 키를 빌드 환경이나 정적 파일에 넣지 마세요.

- **GitHub Pages**: `master` 푸시 시 Chrome에서 실제 WASM 번역을 검사한 뒤 배포합니다. 화면 하단 **소스** 링크는 해당 빌드의 커밋을 가리킵니다.
- **Cloudflare Pages**: 브랜치 `master`, 프레임워크 `None`, 명령 `pnpm run build:pages`, 출력 `dist/client`, 환경 `NODE_VERSION=24`, `PNPM_VERSION=12.31.0`. 별도 Workers나 서버는 필요하지 않습니다.

</details>

## 출처와 라이선스

[Google AI Studio의 AA Translator 원형](https://aistudio.google.com/apps/640cb8e4-43ab-4833-839a-2204c25d265f?fullscreenApplet=true&showPreview=true&showAssistant=true)을 바탕으로 정적 웹, 로컬 실행 파일, 번역 프로필과 검수 기능을 추가한 후속 프로젝트입니다.

[Fangal AA Translator](https://github.com/dbdnjsduf-netizen/fangal-aa-translator)는 스마트 대사 선택과 세로쓰기 처리 방식을 개선할 때 동작을 비교하고 참고한 프로젝트입니다.

[AA Translator 소스](https://github.com/Clickin/aa-translate)는 [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`)로 제공합니다. 이 선언은 프로젝트 작성자가 권리를 보유하거나 해당 조건으로 배포할 권한이 있는 코드에 적용됩니다. 제3자 코드와 자료에는 각 권리자의 조건이 유지되며 별도 이용 허락을 부여하지 않습니다.

[hdTrans 0.9.10](https://github.com/sokcuri/hdtrans/tree/v0.9.10)은 `AGPL-3.0-only`입니다. 재배포 전 [상위 프로젝트 라이선스 안내](https://github.com/sokcuri/hdtrans/tree/v0.9.10#라이선스)를 확인하고, 각 저작권·라이선스 고지와 배포본에 대응하는 전체 소스를 제공하세요.
