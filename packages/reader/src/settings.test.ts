import { describe, expect, it } from 'vitest'
import { ALIGNS, DEFAULTS, FAMILIES, FONT_MAX, FONT_MIN, LINE_HEIGHTS, THEMES, choose, parseChosen, readChosen, readSettings, settingsCss } from './settings.mjs'

const BLOB = 'blob:https://appassets.androidplatform.net/3f2c1a9e-0000-4000-8000-1234567890ab'

describe('v2 reader settings', () => {
  it('readSettings_Nothing_Defaults', () => {
    for (const raw of [null, undefined, 'dark', 7, [], {}]) expect(readSettings(raw)).toEqual(DEFAULTS)
  })

  it('readSettings_ValidChoices_Kept', () => {
    const s = { fontSize: 24, lineHeight: 1.8, fontFamily: 'dyslexic', textAlign: 'justify', theme: 'dark' }
    expect(readSettings(s)).toEqual(s)
  })

  it.each([[13, FONT_MIN], [-5, FONT_MIN], [29, FONT_MAX], [1e9, FONT_MAX], [17.6, 18], [FONT_MIN, FONT_MIN], [FONT_MAX, FONT_MAX]])('readSettings_FontSize%s_ClampedWhole', (given, want) => {
    expect(readSettings({ fontSize: given }).fontSize).toBe(want)
  })

  it.each([['20'], [NaN], [Infinity], [null], [[20]], [{}], [true]])('readChosen_FontSize%s_Dropped', (fontSize) => {
    expect(readChosen({ fontSize })).toEqual({})
  })

  it('readChosen_LineHeight_OnlyTheFourSteps', () => {
    expect(LINE_HEIGHTS).toHaveLength(4)
    for (const lh of LINE_HEIGHTS) expect(readChosen({ lineHeight: lh })).toEqual({ lineHeight: lh })
    for (const lh of [1.7, 0, 99, '1.8', null]) expect(readChosen({ lineHeight: lh })).toEqual({})
  })

  it('readChosen_ClosedLists_OnlyTheirMembers', () => {
    for (const v of FAMILIES) expect(readChosen({ fontFamily: v })).toEqual({ fontFamily: v })
    for (const v of ALIGNS) expect(readChosen({ textAlign: v })).toEqual({ textAlign: v })
    for (const v of Object.keys(THEMES)) expect(readChosen({ theme: v })).toEqual({ theme: v })
    // 'system' was the legacy reader's sans; `toString`/`__proto__` are on every object.
    for (const v of ['system', 'Serif', '', 'toString', '__proto__', 'constructor', ['serif'], { toString: () => 'serif' }, 0, null]) {
      expect(readChosen({ fontFamily: v, textAlign: v, theme: v })).toEqual({})
    }
    // A real member wrapped in an array: `includes`/`hasOwn` would coerce it (#1260 review: ['dark'] passed).
    for (const [k, v] of [['fontFamily', FAMILIES[1]], ['textAlign', ALIGNS[1]], ['theme', 'dark']] as const) {
      expect(readChosen({ [k]: [v] })).toEqual({})
      expect(readSettings({ [k]: [v] })[k]).toBe(DEFAULTS[k])
    }
  })

  it('readChosen_OlderOrForeignShape_OnlyKnownValidKeysSurvive', () => {
    // The legacy reader's stored settings: other keys, a family this reader does not know.
    const legacy = { fontSize: 22, lineHeight: 1.65, fontFamily: 'system', textAlign: 'left', theme: 'sepia', ttsSpeed: 1.5, ttsVoiceEn: 'en-US-AriaNeural', autoLookup: true }
    expect(readChosen(legacy)).toEqual({ fontSize: 22, lineHeight: 1.65, textAlign: 'left', theme: 'sepia' })
  })

  it('readChosen_InheritedKeys_NotRead', () => {
    expect(readChosen(Object.create({ theme: 'dark', fontSize: 24 }))).toEqual({})
  })

  it('parseChosen_Malformed_None', () => {
    for (const json of [null, undefined, '', '{', 'null', '"dark"', '[1,2]', '{"theme":"neon"}']) expect(parseChosen(json)).toEqual({})
  })

  it('parseChosen_Stored_RoundTrips', () => {
    const chosen = choose({}, { theme: 'dark', fontSize: 24 })
    expect(parseChosen(JSON.stringify(chosen))).toEqual({ theme: 'dark', fontSize: 24 })
  })

  it('choose_OnlyWhatTheReaderChose_DefaultsNotStored', () => {
    // A default that changes later still reaches a reader who never chose that setting.
    const chosen = choose({}, { fontSize: 22 })
    expect(chosen).toEqual({ fontSize: 22 })
    expect(readSettings(chosen)).toEqual({ ...DEFAULTS, fontSize: 22 })
  })

  it('choose_PatchOverEarlierChoices_InvalidPatchChangesNothing', () => {
    const chosen = choose({ theme: 'sepia', fontSize: 22 }, { fontSize: 99 })
    expect(chosen).toEqual({ theme: 'sepia', fontSize: FONT_MAX })
    expect(choose(chosen, { theme: 'neon' } as never)).toEqual(chosen)
  })
})

describe('v2 reader settings stylesheet', () => {
  it('settingsCss_Defaults_SizeLineFamilyAlignColours', () => {
    const css = settingsCss(DEFAULTS)
    expect(css).toContain('font-size: 20px !important')
    expect(css).toContain('line-height: 1.6 !important')
    expect(css).toContain('Georgia')
    // The book's own alignment by default: no text-align of ours at all (owner 2026-11-13).
    expect(DEFAULTS.textAlign).toBe('book')
    expect(css).not.toContain('text-align')
    expect(css).toContain('p, li, blockquote, dd { line-height: inherit !important; }')
    expect(css).toContain(`color: ${THEMES.light.fg} !important; background: ${THEMES.light.bg} !important`)
    expect(css).not.toContain('@font-face')
    expect(css).not.toContain('body *')
  })

  it('settingsCss_TranslationsShown_LinesMakeRoomForTheLabelAboveEachWord', () => {
    // A reader with inline translations on gets room for the label over the line height they chose, which still counts.
    expect(settingsCss(DEFAULTS, null, true)).toContain('line-height: 2 !important')
    expect(settingsCss({ lineHeight: 1.65 }, null, true)).toContain('line-height: 2.05 !important')
    expect(settingsCss({ lineHeight: 1.8 }, null, true)).toContain('line-height: 2.2 !important')
    expect(settingsCss(DEFAULTS, null, false)).toContain('line-height: 1.6 !important')
  })

  it.each([[true], [false]])('settingsCss_Glosses%s_EachPageColumnHasRoomForALabelOverItsFirstLine', (glosses) => {
    // The engine clips a page at the top of its text: with no room, the label over a first-line word was cut in half.
    // A tap shows a label too, with the saved words' glosses off: so always.
    expect(settingsCss(DEFAULTS, null, glosses)).toMatch(/body \{ padding-top: 0\.6em !important; box-decoration-break: clone !important;/)
  })

  it.each([['left'], ['center'], ['justify']])('settingsCss_%s_LeavesAlignmentToSectionOverrides', (textAlign) => {
    expect(settingsCss({ textAlign })).not.toContain('text-align')
  })

  it('aligns_BookFirst', () => {
    expect(ALIGNS[0]).toBe('book')
  })

  it('settingsCss_Dark_RecoloursEverything', () => {
    const css = settingsCss({ theme: 'dark' })
    expect(css).toContain(`background: ${THEMES.dark.bg} !important`)
    expect(css).toContain('body * { color: inherit !important')
    expect(settingsCss({ theme: 'sepia' })).not.toContain('color: inherit')
  })

  it('settingsCss_Dark_ImagesAndSvgOnALightPlate_AfterTheTransparentRule', () => {
    // Black line art and inline SVG's default black fill would vanish on the dark page.
    const css = settingsCss({ theme: 'dark' })
    const plate = css.indexOf('img, svg { background-color: #f0f0f0 !important; }')
    expect(plate).toBeGreaterThan(css.indexOf('background-color: transparent'))
    for (const theme of ['light', 'sepia']) expect(settingsCss({ theme })).not.toContain('img, svg')
  })

  it('settingsCss_Dyslexic_FaceFromTheBlobUrlAndEveryElement', () => {
    const css = settingsCss({ fontFamily: 'dyslexic' }, BLOB)
    expect(css).toContain(`@font-face { font-family: "TextStack OpenDyslexic"; src: url(${BLOB}) format("woff2"); font-weight: 400; font-style: normal; }`)
    expect(css).toContain('body * { font-family: inherit !important; }')
  })

  it('settingsCss_BrandFamilies_HaveRegularBoldItalicAndBoldItalicFaces', () => {
    for (const [fontFamily, name] of [['serif', 'Literata'], ['sans', 'TextStack Source Sans 3']]) {
      const css = settingsCss({ fontFamily }, { regular: BLOB, bold: BLOB, italic: BLOB, boldItalic: BLOB })
      expect(css.match(/@font-face/g)).toHaveLength(4)
      expect(css).toContain(`font-family: "${name}"`)
      expect(css).toContain('font-weight: 700; font-style: italic;')
    }
  })

  it('settingsCss_LiterataAndTheBooksFont_LiterataAloneOrNoFontOfOurs', () => {
    // Owner 2026-12-17: Literata alone, from TextStack's chunk without its brand faces; the book's own font: no rule of ours.
    const faces = { regular: BLOB, bold: BLOB, italic: BLOB, boldItalic: BLOB, brand_regular: BLOB, brand_bold: BLOB, brand_italic: BLOB, brand_boldItalic: BLOB }
    const literata = settingsCss({ fontFamily: 'literata' }, faces)
    expect(literata).not.toContain('"TextStack"')
    expect(literata.match(/font-family: "Literata";/g)).toHaveLength(4)
    expect(literata).toContain('font-family: "Literata", Georgia')
    const original = settingsCss({ fontFamily: 'original' }, faces)
    expect(original).not.toContain('@font-face')
    expect(original).not.toMatch(/html, body \{[^}]*font-family/)
  })

  it('settingsCss_Serif_EnglishInTheBrandFaceCyrillicFromLiterata', () => {
    // TextStack has Latin only: listed first, Literata behind it fills every letter it lacks.
    const faces = { regular: BLOB, bold: BLOB, italic: BLOB, boldItalic: BLOB, brand_regular: BLOB, brand_bold: BLOB, brand_italic: BLOB, brand_boldItalic: BLOB }
    const css = settingsCss({ fontFamily: 'serif' }, faces)
    expect(css.match(/font-family: "TextStack";/g)).toHaveLength(4)
    expect(css.match(/font-family: "Literata";/g)).toHaveLength(4)
    expect(css).toContain('font-family: "TextStack", "Literata", Georgia')
    // Sans takes no brand face, even offered one.
    expect(settingsCss({ fontFamily: 'sans' }, faces)).not.toContain('"TextStack";')
  })

  it.each([['https://evil.tst/f.woff2'], ['data:font/woff2;base64,AAAA'], ['blob:x) } body { display: none } @font-face { src: url(blob:y'], [`${BLOB}"`], [null], [undefined], [{}]])('settingsCss_FontUrl%s_NotABlobUrl_NoFace', (url) => {
    const css = settingsCss({ fontFamily: 'dyslexic' }, url as never)
    expect(css).not.toContain('@font-face')
    expect(css).not.toContain('display')
    // The family still falls back to sans.
    expect(css).toContain('"TextStack OpenDyslexic", sans-serif')
  })

  it('settingsCss_HostileValues_SameSheetAsTheDefaults', () => {
    const hostile = { fontSize: '20px } * { display: none', lineHeight: '1; } body { color: red', fontFamily: 'x; } body { display: none', textAlign: 'left; } * { color: red', theme: '} html { display: none', extra: 'url(https://evil.tst)' }
    expect(settingsCss(hostile)).toBe(settingsCss(DEFAULTS))
  })

  it('settingsCss_EveryValidCombination_OnlyKnownText', () => {
    // Whatever is chosen, the sheet is built from the module's own constants and two numbers.
    for (const fontFamily of FAMILIES) for (const textAlign of ALIGNS) for (const theme of Object.keys(THEMES)) for (const lineHeight of LINE_HEIGHTS) {
      const css = settingsCss({ fontSize: 18, lineHeight, fontFamily, textAlign, theme }, BLOB)
      expect(css).toMatch(/^[\w\s.,:;{}()#"*!@/-]+$/)
      // The book's own font loads no face of ours.
      expect(css.match(/url\(/g)?.length ?? 0).toBe(fontFamily === 'original' ? 0 : 1)
    }
  })
})
