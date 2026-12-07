# 인포그래픽 텍스트 스튜디오 — 계획(plan) 파일 규격

92개 틀 스킬(`~/.claude/skills/infotext-*`)이 공통으로 따르는 문서. 스킬은 **글(제목·훅·자막·강조·카드 자리·마무리·캡션)만 쓴다.**
위치·색·서체·크기는 `styles/gen.js`가 `gen/<id>.json` 값으로 그린다. 같은 영상을 여러 틀로 나란히 보고 고르는 게 목적이다.

## 폴더

```
infotext-studio-92/
  studio/
    index.html  styles.js  core.js   페이지 (묶음 한눈에 / 한 틀 크게 보고 고치기 / 영상으로 저장)
    styles/gen.js                    공용 틀: 값만 다른 92개를 그린다
    styles/gen_configs.js            틀 92개의 값 묶음 (gen/<id>.json 과 같음, 직접 고치지 않음)
    gen/<id>.json                    틀마다 위치·색·크기 값 · gen/check_plan.py 계획 검사
    project.py                       new · face · build · serve
    shot.py · export_style.py        화면 사진 / 틀 하나를 mp4로 (선택: playwright 필요)
    media/<이름>.mp4                 내 영상 연결
    plans/<이름>/project.json        영상 경로 + 대본(단어 시각)
    plans/<이름>/<틀id>.json          틀별 계획 ← 스킬이 쓰는 파일
    plans.js                         build가 만든 묶음 (직접 고치지 않음)
  skills/infotext-<틀id>/SKILL.md     92개 스킬 → ~/.claude/skills/ 로 복사
```

틀 id (92개, 머리줄 '묶음'으로 나눠 본다 — 주소 `&g=beauty|skin|hair|living|couple|aimkt|fashion|edit`):

| 묶음 | 화면 이름 → id (모양) |
|---|---|
| `beauty` 뷰티 24 | 뷰티01 `beauty01` (하단 얇은 흰 자막) · 뷰티02 `beauty02` (글자 거의 없는 원테이크) · 뷰티03 `beauty03` (윗자리 자막+일러스트 카드) · 뷰티04 `beauty04` (검정 줄 상자 고정 제목) · 뷰티05 `beauty05` (이마 위 형광 자막) · 뷰티06 `beauty06` (정중앙 시계 + 동작 라벨) · 뷰티07 `beauty07` (맨 위 2줄 고정 제목) · 뷰티08 `beauty08` (윗줄 제품 라벨 + 한 줄 자막) · 뷰티09 `beauty09` (스티커풍 첫 제목 + 하단 얇은 자막) · 뷰티10 `beauty10` (윗 제목 + 아래 색 박스 목록) · 뷰티11 `beauty11` (셀프캠 가슴 높이 한 줄) · 뷰티12 `beauty12` (분홍 윤곽 큰 손글씨 제목) · 뷰티13 `beauty13` (셀카 가슴높이 굵은 자막) · 뷰티14 `beauty14` (분홍 2줄 제목 + 말풍선 끝) · 뷰티15 `beauty15` (58% 가는 자막 + 검정 밈 박스) · 뷰티16 `beauty16` (위 검정 띠 형광 초록 자막) · 뷰티17 `beauty17` (위쪽 25% 흰 자막 손 클로즈업) · 뷰티18 `beauty18` (색 상자 강조 + 가슴 높이 자막) · 뷰티19 `beauty19` (영상마다 바뀌는 강조색 2배) · 뷰티20 `beauty20` (진빨강·노랑·초록 네온 강조) · 뷰티21 `beauty21` (빨간 2줄 제목 교체 점토 3D) · 뷰티22 `beauty22` (검정 상자 상단 자막) · 뷰티23 `beauty23` (한가운데 손글씨 자막) · 뷰티24 `beauty24` (아래 흰 2줄 + Pov 박스) |
| `skin` 피부 12 | 피부01 `skin01` (가운데 흰 자막 + 빨강 포인트) · 피부02 `skin02` (Pov 검정 띠 + 연두 단어) · 피부03 `skin03` (굵은 흰 글씨 + 형광 연두) · 피부04 `skin04` (빨강 점수 N/10 판정) · 피부05 `skin05` (단어마다 색 바꾸는 자막) · 피부06 `skin06` (윗줄 흐린 아랫줄 색 제목) · 피부07 `skin07` (머리 위 반투명 검정 상자) · 피부08 `skin08` (연두 글자 초록 테두리) · 피부09 `skin09` (검정 상자 자막 노랑 2줄 제목) · 피부10 `skin10` (흰 상자 검정 글씨 자막) · 피부11 `skin11` (노랑+흰 2줄 제목) · 피부12 `skin12` (하단 외곽선 자막 연두 낱말) |
| `hair` 미용 16 | 미용01 `hair01` (장식 없는 흰 한 줄 자막) · 미용02 `hair02` (가슴 높이 가는 흰 자막) · 미용03 `hair03` (큰 흰 제목 한일 병기) · 미용04 `hair04` (흰 상자 제목 한영 두 줄) · 미용05 `hair05` (검정 둥근 상자 고정 라벨) · 미용06 `hair06` (글자 없는 뒷모습 영상) · 미용07 `hair07` (영문 소원문 시안 카드) · 미용08 `hair08` (가벼운 흰 가운데 자막) · 미용09 `hair09` (가슴 높이 흰 한 줄 자막) · 미용10 `hair10` (흰 명조 중앙 자막) · 미용11 `hair11` (하단 얇은 흰 팔로우 자막) · 미용12 `hair12` (가슴 높이 굵은 흰 자막) · 미용13 `hair13` (분홍 태그 흰 2줄 훅) · 미용14 `hair14` (분홍 빛번짐 손글씨) · 미용15 `hair15` (가는 흰 자막 색칩 훅) · 미용16 `hair16` (pov 윗제목 흰 자막) |
| `living` 살림 15 | 살림01 `living01` (화면 한가운데 흰 자막) · 살림02 `living02` (위쪽 얇은 손글씨 자막) · 살림03 `living03` (상단 자막 노랑 단어) · 살림04 `living04` (시계 숫자와 상단 자막) · 살림05 `living05` (위쪽 자막 + 빨강 칩) · 살림06 `living06` (한 줄 흰 자막 + 커버 제목) · 살림07 `living07` (연두 상자 위쪽 자막) · 살림08 `living08` (둥근 마커 자막 + 상황극) · 살림09 `living09` (가는 손글씨 흰 자막) · 살림10 `living10` (검정 상자 상단 문장) · 살림11 `living11` (가운데 흰 자막 + 이모지) · 살림12 `living12` (연핑크 강조 + 손그림 스티커) · 살림13 `living13` (상시 제목 2줄 + 가운데 자막) · 살림14 `living14` (분홍·연두·노랑 + 번호 소제목) · 살림15 `living15` (첫 프레임 표지 + 손글씨 자막) |
| `couple` 부부 14 | 부부01 `couple01` (노랑 대사 흰 설명 정중앙) · 부부02 `couple02` (분홍 라벨 박스 둥근 자막) · 부부03 `couple03` (검정 띠 제목 노랑 큰 줄) · 부부04 `couple04` (하단 흰 자막 웃음 ㅋ 쌓기) · 부부05 `couple05` (빨강 테두리 따옴표 제목) · 부부06 `couple06` (검정 위아래 띠 주황 한 단어) · 부부07 `couple07` (위쪽 손글씨 흰 2줄 자막) · 부부08 `couple08` (번호 제목 노래방 화면) · 부부09 `couple09` (노랑 괄호 행동 자막) · 부부10 `couple10` (분홍 네온 한 줄 제목) · 부부11 `couple11` (검은 바탕 중앙 영상) · 부부12 `couple12` (밤색 제목 큰 감정글자) · 부부13 `couple13` (색으로 말한 사람 구분) · 부부14 `couple14` (현장 영상 큰 첫 글자) |
| `aimkt` AI·마케팅 5 | AI마케팅01 `aimkt01` (얼굴 위 카드 댓글 링크) · AI마케팅02 `aimkt02` (노랑 2줄 제목 목록 카드) · AI마케팅03 `aimkt03` (위아래 검정띠 제목 영상) · AI마케팅04 `aimkt04` (검정 바탕 화면녹화 띠) · AI마케팅05 `aimkt05` (초록 고정 제목 광고 띠) |
| `fashion` 패션 4 | 패션01 `fashion01` (검정 상자 POV 직캠) · 패션02 `fashion02` (글자 거의 없는 한 줄) · 패션03 `fashion03` (가운데 흰 2줄 자막) · 패션04 `fashion04` (얇은 흰 자막 금색 속말) |
| `edit` 편집 2 | 편집01 `edit01` (초대형 제목 후 왼쪽 위로) · 편집02 `edit02` (노랑 크게 3단 위계) |

## 순서

```bash
cd ~/infotext-studio-92/studio          # 윈도우: cd $HOME\infotext-studio-92\studio , python3 → python
# 1) 프로젝트 (영상마다 한 번). 영상은 자막이 박히지 않은 것이어야 한다(캡컷이면 자막 트랙을 끄고 내보내기).
python3 project.py new <이름> <영상.mp4>                          # 받아쓰기 자동
python3 project.py new <이름> <영상.mp4> --transcript <자막.srt>   # 대본 파일이 있을 때
# 2) plans/<이름>/<틀id>.json 작성 (스킬이 한다. 아래 형식) → python3 gen/check_plan.py <이름> <틀id>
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

## 페이지에서 사용자가 하는 일

- 위쪽 `영상`에서 프로젝트를 고르면 6개 계정 화면이 같은 시각으로 재생된다. `인스타 가림 영역`을 켜면 좋아요·캡션이 덮는 자리가 빨갛게 보인다.
- `크게 보고 고치기`: 제목·훅·자막·카드·마무리를 그 자리에서 고치면 바로 반영된다(브라우저에만 저장). 캡처 이미지를 끌어다 놓으면 그 시각 카드에 들어간다.
- `설정 저장(JSON)` → 다운로드 폴더에 `<이름>.<계정>.json`. **Claude가 고친 내용을 보려면 이 파일을 받아 `plans/<이름>/`에 넣어야 한다.**
- `영상으로 저장`: 처음부터 끝까지 재생하며 1080×1920으로 녹화(실시간). http 주소로 열었을 때만 된다.
- 정확한 mp4(장면마다 그림): `uv run --no-project --with playwright python -I export_style.py <이름> <틀id> <결과.mp4>`.
  **틀 섞기**: 틀 id 자리에 `"a-neon-title@0,i-paper-reaction@3.5,m-yellow-pop@30.5"` → 적힌 초부터 그 틀의 계획으로 그린다(2026-11-24).
- 말 없는 영상(시연)은 기획안 문구를 `{"segments":[{start,end,text}]}` JSON으로 만들어 `project.py new … --transcript` 로 넣고, 계획마다 `subs`를 직접 적는다.
- 구글 한글 웹 서체(Black Han Sans 등)는 글자 묶음별로 늦게 받아져 캔버스에 다른 서체로 섞여 그려졌다 → 페이지가 계획에 쓰인 글자를 미리 받는다(`warmFonts`, 저장은 `S.fontsReady` 뒤).
