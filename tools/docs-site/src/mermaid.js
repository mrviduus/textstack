// Draws ```mermaid blocks as diagrams, in the colors of theme.css. The library loads only on pages that have one.
const blocks = document.querySelectorAll('pre[data-language="mermaid"]')
if (blocks.length) {
  const { default: mermaid } = await import('mermaid')
  const diagrams = [...blocks].map((pre) => {
    const figure = pre.closest('.expressive-code') ?? pre
    // The copy button carries the source, with DEL (\x7f) between lines.
    const source = figure.querySelector('[data-code]')?.dataset.code.replaceAll('\u007f', '\n') ?? pre.innerText
    return { box: figure, source }
  })

  const draw = async () => {
    const css = getComputedStyle(document.documentElement)
    const color = (name) => css.getPropertyValue(`--sl-color-${name}`).trim()
    const [page, ink, line, soft, accent, accentSoft] = ['black', 'white', 'gray-4', 'gray-6', 'accent', 'accent-low'].map(color)
    mermaid.initialize({
      startOnLoad: false,
      look: 'classic',
      theme: 'base',
      themeVariables: {
        darkMode: document.documentElement.dataset.theme === 'dark',
        fontFamily: css.getPropertyValue('--__sl-font'), fontSize: '15px',
        background: page, textColor: ink, lineColor: line, titleColor: ink,
        primaryColor: soft, primaryTextColor: ink, primaryBorderColor: line,
        secondaryColor: accentSoft, secondaryTextColor: ink, secondaryBorderColor: accent,
        tertiaryColor: page, tertiaryTextColor: ink, tertiaryBorderColor: line,
        edgeLabelBackground: page, clusterBkg: page, clusterBorder: line,
        noteBkgColor: accentSoft, noteTextColor: ink, noteBorderColor: accent,
      },
    })
    for (const [i, d] of diagrams.entries()) {
      try {
        const { svg } = await mermaid.render(`diagram-${i}`, d.source)
        const box = document.createElement('div')
        box.className = 'diagram'
        box.tabIndex = 0 // a wide diagram scrolls, also with the keyboard
        box.innerHTML = svg
        // On a phone a wide diagram scrolls; it does not shrink until nobody can read it.
        const drawn = box.querySelector('svg')
        drawn.style.minWidth = `${Math.min(drawn.viewBox.baseVal.width, 560)}px`
        d.box.replaceWith(box)
        d.box = box
      } catch {
        // A diagram that does not parse stays visible as its source.
      }
    }
  }
  await draw()
  // The theme menu changes data-theme: draw again, one drawing at a time.
  let last = Promise.resolve()
  new MutationObserver(() => { last = last.then(draw) }).observe(document.documentElement, { attributeFilter: ['data-theme'] })
}
