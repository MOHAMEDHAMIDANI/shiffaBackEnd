import {
  decodeEntities,
  hasRichContent,
  htmlToPlainText,
  parseHtml,
  stripAutoVisitSummary,
  textContent,
} from './rich-text';

describe('rich-text', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('EXAMEN &amp; OBS &lt;b&gt; &#233;t&#xE9; &nbsp;x &eacute;')).toBe(
      'EXAMEN & OBS <b> été  x é',
    );
  });

  it('parses TipTap tables and tolerates unclosed tags', () => {
    const nodes = parseHtml('<table><tbody><tr><th><p>A</p></th><td><p>B<br>C</p></td></tr></tbody></table><p>open');
    expect(textContent(nodes)).toBe('AB\nCopen');
  });

  it('removes the auto-inserted motif / diagnoses block but keeps the observation', () => {
    const html =
      '<p><strong>MOTIF DE CONSULTATION :</strong></p><p>Toux</p>' +
      '<p><strong>ANTÉCÉDENTS & AFFECTIONS CHRONIQUES :</strong></p><ul><li>HTA</li></ul>' +
      '<p><strong>DIAGNOSTIC(S) RETENU(S) :</strong></p><ul><li><strong>J06</strong></li></ul>' +
      '<p><strong>EXAMEN CLINIQUE &amp; OBSERVATIONS :</strong></p><p>Gorge rouge</p>';
    const kept = stripAutoVisitSummary(parseHtml(html));
    expect(textContent(kept)).toBe('Gorge rouge');
  });

  it('keeps a bold paragraph the doctor wrote themselves', () => {
    const kept = stripAutoVisitSummary(parseHtml('<p><strong>Conclusion :</strong></p><p>RAS</p>'));
    expect(textContent(kept)).toBe('Conclusion :RAS');
  });

  it('a note that only contains the auto block has no content for the report', () => {
    const html = '<p><strong>MOTIF DE CONSULTATION :</strong></p><p>Toux</p><p><strong>EXAMEN CLINIQUE &amp; OBSERVATIONS :</strong></p><p></p>';
    expect(hasRichContent(html, true)).toBe(false);
    expect(hasRichContent(html, false)).toBe(true);
    expect(hasRichContent('<p></p>')).toBe(false);
  });

  it('produces readable plain text', () => {
    expect(htmlToPlainText('<h2>Titre</h2><ul><li><p>un</p></li><li><p>deux</p></li></ul><p>a &amp; b</p>'))
      .toBe('Titre\n\n- un\n- deux\n\na & b');
  });
});
