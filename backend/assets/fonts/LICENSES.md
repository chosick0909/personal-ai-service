# Fonts in this folder

Every face here may be embedded in a video and shipped with the app. The full text of the SIL Open Font License is in `OFL.txt`.

| File | Family as registered | License | Source |
| --- | --- | --- | --- |
| `Pretendard-Bold.ttf`, `PretendardVariable.ttf` | Pretendard | SIL OFL 1.1 | github.com/orioncactus/pretendard |
| `BlackHanSans-Regular.ttf` | Black Han Sans | SIL OFL 1.1 | Google Fonts |
| `NanumBrushScript-Regular.ttf` | Nanum Brush Script | SIL OFL 1.1 | Google Fonts (NAVER) |
| `NanumMyeongjo-ExtraBold.ttf` | Nanum Myeongjo | SIL OFL 1.1 | Google Fonts (NAVER) |
| `InstrumentSerif-Regular.ttf`, `InstrumentSerif-Italic.ttf` | Instrument Serif | SIL OFL 1.1 | Google Fonts |
| `GmarketSansBold.otf` | GmarketSansBold | Gmarket Sans free font license: free for commercial use including video and web; the font file itself may not be sold or modified | Gmarket (corp.gmarket.com/fonts) |
| `HookEmoji.ttf` | Hook Emoji | Twemoji Mozilla: artwork CC-BY 4.0 (Twitter, Inc and other contributors), font build Apache 2.0 | github.com/mozilla/twemoji-colr v0.7.0 |

`HookEmoji.ttf` is Twemoji Mozilla under another file name, unmodified. CC-BY asks for credit: "Emoji artwork by Twemoji (Twitter, Inc and other contributors), CC-BY 4.0".

The 편집 틀 render (`src/creator-tools/frame-render.js`) registers all of these; the page loads `GmarketSansBold.otf` and `HookEmoji.ttf` from here too, so a preview and its finished video use the same faces.
