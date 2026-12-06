// Where the drawing code runs decides how a canvas is made and how an image is found: the page sets these to the
// browser's, the server to its own canvas library. image(src) returns a loaded image (naturalWidth/naturalHeight) or null.
export const env = {
  canvas: () => { throw new Error('infotext: no canvas factory set') },
  image: () => null,
  // The families after the kit's own: a serif falls back to a Korean serif, everything to Pretendard, emoji to the one
  // emoji face both the page and the server load ('Hook Emoji'), so a preview and its finished video match.
  font: f => /Emoji/.test(f) ? f.replace(/px .*$/, 'px "Hook Emoji", sans-serif')
    : /Instrument Serif|Nanum Myeongjo/.test(f) ? `${f}, "Nanum Myeongjo", Pretendard, "Hook Emoji"` : `${f}, Pretendard, "Hook Emoji"`,
}
// The faces the frames draw with, as the server registers them and the page loads them.
export const FONT_FAMILIES = ['Pretendard', 'GmarketSansBold', 'Black Han Sans', 'Nanum Brush Script', 'Nanum Myeongjo', 'Instrument Serif', 'Hook Emoji']
