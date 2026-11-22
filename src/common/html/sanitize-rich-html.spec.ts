import { sanitizeRichHtml } from './sanitize-rich-html';

describe('sanitizeRichHtml', () => {
  it('keeps TipTap formatting, lists, tables and alignment', () => {
    const html =
      '<h2>Technique</h2><p style="text-align: center">Coupes <strong>axiales</strong> <em>sans</em> injection</p>' +
      '<ul><li>Foie normal</li></ul><table><tbody><tr><th colspan="2">Mesure</th></tr><tr><td>Rate</td><td>11 cm</td></tr></tbody></table>';
    expect(sanitizeRichHtml(html)).toBe(html);
  });

  it('drops scripts, handlers, links, images and dangerous styles', () => {
    const out = sanitizeRichHtml(
      '<p onclick="steal()">a<script>alert(1)</script><img src=x onerror=alert(1)>' +
        '<a href="javascript:alert(1)">lien</a><span style="color: red; background-image: url(x)">b</span></p>' +
        '<iframe src="https://evil"></iframe><style>p{}</style>',
    );
    expect(out).toBe('<p>alien<span style="color: red">b</span></p>');
  });

  it('escapes text so stored HTML cannot break out', () => {
    expect(sanitizeRichHtml('<p>a &lt;b&gt; &amp; c</p>')).toBe('<p>a &lt;b&gt; &amp; c</p>');
    expect(sanitizeRichHtml('<p title="x">1 < 2</p>')).toBe('<p>1 &lt; 2</p>');
  });

  it('keeps only checkbox inputs, disabled', () => {
    expect(sanitizeRichHtml('<label><input type="checkbox" checked></label><input type="text" value="x">'))
      .toBe('<label><input type="checkbox" checked disabled></label>');
  });

  it('rejects absurdly large input', () => {
    expect(() => sanitizeRichHtml('<p>' + 'a'.repeat(300_000) + '</p>')).toThrow(/too long/);
  });
});
