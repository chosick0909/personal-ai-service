# 인포그래픽 텍스트 스튜디오 — 계획(plan) 파일 규격

16개 틀 스킬(`~/.claude/skills/infotext-*`)이 공통으로 따르는 문서. 스킬은 **글(제목·훅·자막·강조·카드 자리·마무리·캡션)만 쓴다.**
위치·색·서체·크기는 `styles.js`가 틀마다 그린다. 같은 영상을 16개 틀 틀로 나란히 보고 고르는 게 목적이다.

## 폴더

```
infotext-studio-kit/
  studio/
    index.html  styles.js  core.js   페이지 (16개 한눈에 / 한 틀 크게 보고 고치기 / 영상으로 저장)
    styles/<id>.js                   틀 G~P
    project.py                       new · face · build · serve
    shot.py · export_style.py        화면 사진 / 틀 하나를 mp4로 (선택: playwright 필요)
    media/<이름>.mp4                 내 영상 연결
    plans/<이름>/project.json        영상 경로 + 대본(단어 시각)
    plans/<이름>/<틀id>.json          틀별 계획 ← 스킬이 쓰는 파일
    plans.js                         build가 만든 묶음 (직접 고치지 않음)
  skills/infotext-<틀id>/SKILL.md     16개 스킬 → ~/.claude/skills/ 로 복사
```

틀 id (16개, 머리줄 '묶음'으로 6개 이하씩도 본다 — 주소 `&g=base|ai|mkt|all`):

| 묶음 | 화면 이름 → id |
|---|---|
| `base` | A `a-neon-title` (형광 2단 제목) · B `b-keyword-color` (핵심어 컬러 자막) · C `c-brush-warning` (붓펜 경고어) · D `d-ui-card-split` (UI 카드 분할) · E `e-serif-italic` (명조 기울임) · F `f-black-box` (검정 박스) |
| `ai` | G `g-white-graphic` (흰 그래픽 분할) · H `h-grid-highlighter` (모눈 형광펜) · I `i-paper-reaction` (구김 종이 리액션) · J `j-black-curation` (검정 큐레이션 판) · K `k-box-label` (상자 라벨) |
| `mkt` | L `l-waist-caption` (허리 자막) · M `m-yellow-pop` (노랑 팝 자막) · N `n-black-3tier` (검정 3단) · O `o-condensed-caption` (장체 말자막) · P `p-dark-panel` (어두운 패널) |

## 순서

```bash
cd ~/infotext-studio-kit/studio          # 윈도우: cd $HOME\infotext-studio-kit\studio , python3 → python
# 1) 프로젝트 (영상마다 한 번). 영상은 자막이 박히지 않은 것이어야 한다(캡컷이면 자막 트랙을 끄고 내보내기).
python3 project.py new <이름> <영상.mp4>                          # 받아쓰기 자동
python3 project.py new <이름> <영상.mp4> --transcript <자막.srt>   # 대본 파일이 있을 때
# 2) plans/<이름>/<틀id>.json 작성 (스킬이 한다. 아래 형식)
# 3) 묶고 띄우기
python3 project.py build && python3 project.py serve      # → http://localhost:8770/studio/?p=<이름>&s=<틀id>
# 4) (선택) 눈으로 확인 — playwright가 있을 때만. 없으면 브라우저에서 직접 본다
python3 shot.py <이름> <틀id> 1,5,12,30 check.png
```

## 대본 (project.json → transcript)

`[{start, end, text, words:[{w, s, e}]}]` — 시각은 **결과 영상 기준 초**. text는 이전 편집 자막 봇이 고친 글자, words는 어절별 시작 시각.
자막을 쓸 때 시각은 이 words의 s를 가져다 쓴다(말과 자막이 맞는다). 글자는 사용자가 실제로 한 말만 쓴다. 오타·고유명사만 고친다.

## 계획 파일 형식 (`plans/<이름>/<계정id>.json`)

모든 시각은 초(소수 둘째 자리까지). 없는 칸은 빼면 된다.

```json
{
  "style": "a-neon-title",
  "subY": 0.66,
  "title":    {"top": "윗줄(작게)", "main": "아랫줄(크게)", "tag": "꼬리표", "s": 0, "e": 5},
  "sections": [{"s": 6, "e": 20, "t": "#1. 소제목"}],
  "hook":     {"text": "큰 글자|두 줄", "sub": "둘째 글자(경고어)", "kind": "reply", "user": "my_account", "s": 0, "e": 1.5},
  "mode":     "A1",
  "labels":   ["원본 영상", "결과"],
  "theme":    "dark",
  "subs":     [{"s": 0.0, "e": 1.1, "t": "AI에게 [인스타를]", "note": "(광고X)"}],
  "cards":    [{"s": 3.0, "e": 6.0, "kind": "shot", "layout": "split", "big": "305만", "text": "조회수 잘 나온 릴스",
                "need": "넣을 화면 설명", "img": "media/파일.png", "label": "INSIGHTS", "status": "분석 중", "theme": "pastel"}],
  "cta":      {"kind": "comment", "keyword": "가이드", "handle": "my_account", "s": 46.5},
  "caption":  "게시글 캡션 전문 (줄바꿈 \n)"
}
```

| 칸 | 뜻 |
|---|---|
| `title` | 화면 위 고정 제목. s~e 동안만 보인다(e 없으면 끝까지). `main` 안에서도 강조 표시를 쓸 수 있다 |
| `sections` | a-neon-title 전용: 제목이 빠진 자리에 뜨는 연두 소제목 |
| `hook` | 첫 몇 초 큰 글자·박스. `kind:"reply"`는 b-keyword-color의 댓글 답글 스티커(`text`=받은 질문) |
| `mode` `labels` | f-black-box 전용: `A1`(검정 템플릿·위아래 두 칸, labels는 각 칸 왼쪽 위 라벨) / `B`(내 영상 전체 + 검정 박스) |
| `theme` | d-ui-card-split 전용 배경: `dark` `pastel` `paper` (카드마다 `theme`으로 바꿀 수 있음) |
| `subs` | 말자막. 강조 표시 `[ ]` `{ }` `< >` (색은 틀마다 다름 — 아래 표), 줄바꿈 `\|`, `note`는 작은 보조 글자 |
| `cards` | 인포그래픽 자리. `img`가 있으면 그 이미지, 없으면 `big`+`text`(숫자는 0부터 올라감), 둘 다 없으면 `need`를 점선 칸으로 보여 준다 |
| `cards[].layout` | 없으면 계정 기본 자리. `split`(위 카드+아래 얼굴: c-brush-warning·d-ui-card-split·e-serif-italic) · `full`(카드만: d-ui-card-split·e-serif-italic) · `side`(가슴 옆: b-keyword-color) |
| `cards[].kind` | `logo`(a-neon-title: 작은 흰 정사각 로고 카드) · `icon`(b-keyword-color: 틀 없이) · `shot` · `number` |
| `cta` | 마무리 화면. `kind`: `comment`(댓글 키워드) / `follow`(팔로우 카드). s 없으면 끝 4초 전 |
| `caption` | 게시글 캡션 (화면엔 안 나옴, 페이지에서 복사) |
| `subY` | 말자막 세로 위치 덮어쓰기(0 위 ~ 1 아래). 비우면 계정 기본값인데, 그 자리가 내 영상의 얼굴(project.json `face`) 안이면 페이지가 턱 바로 아래로 자동으로 내린다. 분할 화면의 경계 자막엔 안 먹는다 |
| `hook.y` `cta.y` `cta.text` | f-black-box 박스 높이·마무리 박스 문장 (없으면 얼굴 피한 기본 자리, 기본 문장 "상세 프롬프트 + 가이드는\|아무 댓글이나 남겨 주세요!") |
| `cards[].box` | 이 카드만 자리 덮어쓰기 `{"x":.22,"y":.1,"w":.56,"h":.18}` (가로 비율 x·w, 세로 비율 y·h) — 카드가 머리·얼굴을 덮을 때 |
| `title.s2` `title.e2` | 제목을 끝에 한 번 더 띄우기 (a-neon-title 정리형) |
| `subs[].tail` | a-neon-title: 큰 연두 `{핵심어}` 오른쪽 아래 작은 흰 꼬리말("꼭 알아야 해요") |
| `cards[].kind` 추가 | `pair`(a-neon-title: 로고+로고, 둘째는 `img2`·`need2`·`big2`) · `doc`(a-neon-title: 연두 테두리 흰 카드, `blur:true`면 이미지를 흐리게 — 댓글 유도 자료) |
| c-brush-warning `hook.sub` | 큰 단어와 같이가 아니라 1초 늦게 말자막 자리에 뜬다(OCR 실측). 그동안 말자막은 숨는다 |
| `cards[].left` `cards[].right` | 두 칸 비교 카드: 왼쪽 빨강(옛것·유료) / 오른쪽 초록(새것·무료). 줄바꿈 `\|`, `[ ]`는 검정 |

### 계정별 강조 표시 색

| 계정 | `[ ]` | `{ }` | `< >` | 그 밖 |
|---|---|---|---|---|
| a-neon-title | 연두 | 큰 연두(약 1.9배, 핵심어를 크게 바꿔 띄움) | 큰 연두 | 제목 main의 `[ ]`는 흰색 |
| b-keyword-color | 노랑 | 빨강(경고·부정) | 노랑 빛번짐 + 넓은 자간(튜토리얼) | `note` = 자막 위 작은 노랑 괄호 |
| c-brush-warning | 노랑 빛번짐(해결·이름·숫자) | 주황 그라데이션 기울임(경고) | 노랑 기울임 세리프(영문 명령어) | `note` = 자막 아래 작은 흰 `※` |
| d-ui-card-split | 노랑(결과·혜택) | 산호(지시·CTA) | 진한 빨강(첫 1초 경고) | `팔로우`는 자동 파랑. `첫 줄\|둘째 줄`은 둘째 줄이 1초 늦게 뜸 |
| e-serif-italic | 주황 그라데이션 크게(핵심 개념) | 파랑(3기 한 단어) | 명조 기울임 | 카드만(`full`) 화면에선 자막 전체가 명조 기울임 |
| f-black-box | 노랑 #F2C400 | 연두 #DAF700(브랜드) | — | B형 자막·훅·CTA는 검정 박스 |

## 페이지에서 사용자가 하는 일

- 위쪽 `영상`에서 프로젝트를 고르면 16개 틀 화면이 같은 시각으로 재생된다. `인스타 가림 영역`을 켜면 좋아요·캡션이 덮는 자리가 빨갛게 보인다.
- `크게 보고 고치기`: 제목·훅·자막·카드·마무리를 그 자리에서 고치면 바로 반영된다(브라우저에만 저장). 캡처 이미지를 끌어다 놓으면 그 시각 카드에 들어간다.
- `설정 저장(JSON)` → 다운로드 폴더에 `<이름>.<계정>.json`. **Claude가 고친 내용을 보려면 이 파일을 받아 `plans/<이름>/`에 넣어야 한다.**
- `영상으로 저장`: 처음부터 끝까지 재생하며 1080×1920으로 녹화(실시간). http 주소로 열었을 때만 된다.
- 정확한 mp4(장면마다 그림): `uv run --no-project --with playwright python -I export_style.py <이름> <틀id> <결과.mp4>`.
  **틀 섞기**: 틀 id 자리에 `"a-neon-title@0,i-paper-reaction@3.5,m-yellow-pop@30.5"` → 적힌 초부터 그 틀의 계획으로 그린다(2026-11-24).
- 말 없는 영상(시연)은 기획안 문구를 `{"segments":[{start,end,text}]}` JSON으로 만들어 `project.py new … --transcript` 로 넣고, 계획마다 `subs`를 직접 적는다.
- 구글 한글 웹 서체(Black Han Sans 등)는 글자 묶음별로 늦게 받아져 캔버스에 다른 서체로 섞여 그려졌다 → 페이지가 계획에 쓰인 글자를 미리 받는다(`warmFonts`, 저장은 `S.fontsReady` 뒤).
