# Caption Prototype - 개발 노트

## 프로젝트 구조
- `src/App.jsx` — 메인 앱, 오디오/STT/토큰 상태 관리
- `src/components/AudioMeter.jsx` — RAF 기반 RMS 계산, loudNorm/arousal emit
- `src/components/audioMeterMath.js` — 윈도우 샘플링, meanRms, normalizedDelta
- `src/components/CaptionStage.jsx` — 토큰 렌더링 (per-token inline style)
- `src/components/AnalysisTracks.jsx` — 캔버스 기반 시계열 그래프 (Loudness/Arousal/Valence/Tempo)
- `src/components/SpeechToText.jsx` — Web Speech API 래퍼
- `src/utils/mapper.js` — valenceToColor, loudnessToFontSizePx, mapScoresToStyle
- `src/utils/analyzeValence.js` — Claude API 호출로 감정 분석 (-1~1)
- `.env.local` — VITE_ANTHROPIC_API_KEY (gitignore됨)

## 4가지 시각화 요소 (스펙)
| 요소 | 입력 | 시각화 | 범위 |
|------|------|--------|------|
| Loudness | RMS 250ms 평균 | fontSize | 28~64px |
| Arousal | RMS 700ms 변동성 | fontWeight | 400~900 |
| Rhythm | words/sec (final만) | letterSpacing | 0~0.10em |
| Valence | Claude API (final만) | color | #FF2B3A(부정)↔white↔#BFFF00(긍정) |

## AnalysisTracks 그래프 구현
- 캔버스 기반 시계열 rolling bar chart (15초 히스토리, 50ms 샘플링)
- **렌더링 방향**: `x = W - (slice.length - i) * (BW+GAP)` → 최신 데이터 우측 고정, 좌측 스크롤
- histRef를 빈 배열로 시작 (zero pre-fill 금지 — 중간부터 그래프 시작하는 버그 방지)
- **Loudness** (white), **Arousal** (blue-ish), **Valence** (color-coded bidirectional)
- **Tempo 트랙** (Rhythm 대체): word-onset pulse 시각화
  - interim transcript에 새 단어 등장 시 spike, 350ms decay, 80px/sec 스크롤
  - App.jsx → `wordCount={tokens.length}` prop 전달
  - WPM readout (5초 rolling window)

## Claude API 설정
- 모델: `claude-haiku-4-5-20251001` (이 계정은 Claude 4.5 계열만 지원)
- `anthropic-dangerous-direct-browser-access: 'true'` 헤더 필요
- Final transcript마다 호출 → setValence + setTokens(색 소급 업데이트)

## 핵심 구현 패턴
### 토큰 생성
- `applyChunk({ text, isFinal })` — interim/final 구분해서 토큰 업데이트
- 기존 토큰(`prev.text === word`): 스타일 그대로, letterSpacing만 업데이트
- 새 토큰: `loudNormRef.current`, `arousalRef.current`로 즉시 스타일 결정
- **refs 직접 사용** (liveStyleRef는 useEffect 딜레이 있음)

### Valence 색 소급 업데이트
- Final transcript → analyzeValence(text) → setValence(v) + setTokens(prev.map(t => ({...t, color: valenceToColor(v)})))

### STT 타이밍 이슈 — 해결책
**증상**: 단어별 loudNorm이 실제 발화 크기와 불일치
**원인**: STT가 단어를 발화 후 ~200ms 뒤에 전달 → 그 시점에 이미 침묵 → loudNorm=0

**현재 구현 (timestamp-keyed history)**:
- `loudNormHistoryRef`: rolling 2초 버퍼 `[{t, v}]` — RAF마다 push, 2초 이상 항목 제거
- `wordFirstSeenRef`: `{wordIndex: timestamp}` — 단어가 interim에 첫 등장한 시각
- 토큰 생성 시: `wordFirstSeenRef[i]` 기준 400ms 윈도우 평균 loudNorm 사용
- 이 400ms 윈도우는 해당 단어가 실제로 발화된 순간을 포착

**이전에 시도한 방법 (효과 없음)**:
1. `loudNormRef.current` 직접 사용 — STT 지연으로 침묵 포착
2. 800ms 최대값 버퍼 — 노이즈 스파이크 문제
3. 비대칭 smoothing (attack=0.6, release=0.06) — 체감 효과 없음

## App.jsx 주요 Refs
- `loudNormRef` — 현재 loudNorm (RAF에서 동기 업데이트)
- `arousalRef` — 현재 arousal (RAF에서 동기 업데이트)
- `loudNormHistoryRef` — rolling 2초 `[{t,v}]` 버퍼 (per-word 타이밍 lookup용)
- `wordFirstSeenRef` — `{wordIndex: timestamp}` 단어 위치별 첫 등장 시각
- `valenceAbortRef` — 진행 중인 valence API 요청 취소용
- `liveStyleRef` — 현재 스타일 스냅샷 (useEffect 딜레이 있어서 color용으로만 신뢰)
- `utteranceStartRef` — 발화 시작 시간 (rhythm 계산용)

## 색상 매핑
- 부정(-1): `#FF2B3A` (rgb 255,43,58)
- 긍정(+1): `#BFFF00` (rgb 191,255,0)
- 중립(0): `#FFFFFF`
- 선형 보간 (HSL 스펙트럼 없음)
