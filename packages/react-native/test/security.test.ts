import { describe, expect, test } from 'bun:test'
import { buildHtml } from '../src/html'

describe('react-native security regressions', () => {
  test('buildHtml escapes </script> and $ replacement patterns in initial props', () => {
    const html = buildHtml({
      runtime: { source: 'inline', bundledSource: 'window.tsMap = {}' },
      initial: { search: { query: '</script><script>alert("$&$$")</script>' } },
    })
    expect(html).not.toContain('</script><script>')
    expect(html).toContain('\\u003c/script\\u003e')
    expect(html).toContain('$\\u0026$$')
  })

  test('bridge script blocks __proto__, constructor, and prototype method traversal', () => {
    const html = buildHtml({
      runtime: { source: 'inline', bundledSource: 'window.tsMap = {}' },
    })
    expect(html).toContain('BLOCKED_KEYS')
    expect(html).toContain('disallowed method')
  })
})
