# AA Translator

AA(ASCII Art / Shift-JIS Art) 안의 일본어 대사를 한국어로 번역하는 로컬 우선 번역기입니다.

## Source Lineage

이 프로젝트의 근간이 되는 원본은 Google AI Studio applet
`https://aistudio.google.com/apps/640cb8e4-43ab-4833-839a-2204c25d265f?fullscreenApplet=true&showPreview=true&showAssistant=true`
에서 발췌한 AA translator입니다. 현재 저장소는 해당 원형을 pnpm/TypeScript/Hono 기반으로 정리하고, SFX/server/static pages 배포와 provider profile을 추가한 후속 구현입니다.

## 스마트 번역

- **자동 선택**으로 게시물 머리줄과 그림을 제외하고 일본어 대사를 고릅니다. 세로로 정렬된 대사는 한 열씩 묶어 번역하고 원래 칸에 배치합니다. 감지 결과는 번역 전에 확인하세요.
- **가로 / 세로**를 켜고 글자 영역을 드래그하면 방향을 직접 지정합니다. 세로쓰기는 한 열씩 선택하세요. **해제**를 켜고 잘못 잡힌 글자만 드래그하면 나머지 선택은 유지됩니다. **선택 규칙**에서 선택한 원문을 항상 선택하거나 제외하도록 이 브라우저에 저장할 수 있습니다.
- **일괄 번역**에서 결과 형식이 맞지 않으면 브라우저가 요청을 나눠 재시도합니다. 추가 요청은 공급자 한도를 사용합니다. 번역되지 않은 대사는 원문과 선택을 유지합니다.
- **Claude 내보내기**로 선택한 대사와 프롬프트·사전을 `.claude-job.json`으로 저장합니다. 외부 도구에서 각 항목의 `translation`만 채우고, 같은 탭의 스마트 모드에서 선택을 바꾸지 않은 채 **가져오기**를 누르세요. 새로고침하거나 다른 작업을 내보내면 이전 작업을 가져올 수 없습니다. API 키는 내보내지 않습니다.
- **이미지 ZIP 내보내기**로 현재 문서를 PNG 또는 JPG로 나눠 저장합니다. 이미지에는 브라우저에서 사용할 수 있는 AA 글꼴이 적용됩니다.

## Runtime Modes

공식 지원 모드는 세 가지입니다.

- **SFX mode**: Bun `build --compile`로 만든 단일 실행 파일입니다. 실행 파일 안에 backend와 client assets가 함께 포함됩니다.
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

Windows에서는 `dist/aa-translator.exe`가 생성됩니다. Bun은 dependency 설치에 사용하지 않고 SFX compile에만 사용합니다.

기본값:

- Host: `127.0.0.1`
- Port: `3000`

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

`master` branch에 push하면 GitHub Actions가 `pnpm run build:pages` 결과를 GitHub Pages에 배포합니다. 정적 Pages 빌드는 Browser BYOK mode이므로 local LLM은 CORS/mixed-content 제약을 받을 수 있고, local LLM 사용자는 SFX 또는 Docker/server mode를 권장합니다.

## Release Artifacts

`v*` tag를 push하면 GitHub Actions가 다음 산출물을 만듭니다.

- Windows SFX binary
- Linux SFX binary
- GHCR Docker image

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
