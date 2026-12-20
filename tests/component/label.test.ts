import { describe, expect, it } from 'vitest';
import { labelToText, replaceLabel } from '../../src/core/label';
import { arrowOf, shapeOf, withArrow, withShape } from '../../src/core/style';

describe('HTML のラベル', () => {
  // @verifies SPEC-EXT-002
  it.each([
    ['Line1<br>Line2', 'Line1\nLine2'],
    ['Line1<div>Line2</div>', 'Line1\nLine2'],
    ['<div>a</div><div><br></div><div>b</div>', 'a\n\nb'],
    ['<div>a<br></div>', 'a'],
    ['<b>太字</b>と<font color="#f00">赤</font>', '太字と赤'],
    ['a&nbsp;&lt;b&gt; &amp;amp; &#39;x&#x27;', "a <b> &amp; 'x'"],
    ['1 < 2', '1 < 2'],
  ])('UT-LBL-01 %s', (html, text) => {
    expect(labelToText(html, true)).toBe(text);
  });

  // @verifies SPEC-EXT-002
  it('UT-LBL-02 HTML でないラベルは、そのまま読む', () => {
    expect(labelToText('<b>\nx', false)).toBe('<b>\nx');
  });

  // @verifies SPEC-PAT-001
  it('UT-LBL-03 書き換えは、HTML として正しくエスケープする', () => {
    expect(replaceLabel('old', 'a<b>\n&', true)).toEqual({
      value: 'a&lt;b&gt;<br>&amp;',
      lostFormat: false,
    });
    expect(replaceLabel('old', 'a<b>\n&', false).value).toBe('a<b>\n&');
  });

  // @verifies SPEC-PAT-017
  it('UT-LBL-04 全体にかかる装飾は残し、一部だけの装飾は失ったと知らせる', () => {
    expect(replaceLabel('<b><font color="red">x</font></b>', 'y', true)).toEqual({
      value: '<b><font color="red">y</font></b>',
      lostFormat: false,
    });
    expect(replaceLabel('a<b>x</b>', 'y', true)).toEqual({ value: 'y', lostFormat: true });
    expect(replaceLabel('a<br>b', 'y', true).lostFormat).toBe(false);
  });
});

describe('スタイル', () => {
  // @verifies SPEC-PAT-004
  it.each([
    ['rounded=0;whiteSpace=wrap;html=1;', undefined],
    ['rounded=1;html=1;', 'rounded'],
    ['ellipse;html=1;', 'ellipse'],
    ['rhombus;html=1;', 'diamond'],
    ['shape=cylinder3;html=1;', 'cylinder'],
    ['shape=datastore;html=1;', 'cylinder'],
    ['ellipse;shape=cloud;html=1;', 'cloud'],
    ['text;html=1;', 'text'],
    ['shape=mxgraph.aws4.lambda;', undefined],
  ])('UT-STY-01 %s の形', (style, shape) => {
    expect(shapeOf(style)).toBe(shape);
  });

  // @verifies SPEC-PAT-004
  it.each([
    'rounded',
    'ellipse',
    'diamond',
    'hexagon',
    'cylinder',
    'cloud',
    'actor',
    'document',
    'note',
    'text',
  ] as const)('UT-STY-02 %s に変えると、その形と読める。色は残る', (shape) => {
    const changed = withShape('shape=hexagon;size=0.2;html=1;fillColor=#fff2cc;', shape);
    expect(shapeOf(changed)).toBe(shape);
    // text は塗りのない形なので、色を持たない
    if (shape !== 'text') expect(changed).toContain('fillColor=#fff2cc;');
    expect(shapeOf(withShape(changed, 'rect'))).toBeUndefined();
  });

  // @verifies SPEC-PAT-004
  it.each(['->', '<-', '<->', '--', '-->', '<--', '<-->', '---'] as const)(
    'UT-STY-03 矢印 %s をスタイルにして読み戻す',
    (arrow) => {
      const s = withArrow('html=1;strokeColor=#FF0000;dashed=1;startArrow=block;', arrow);
      expect(arrowOf(s)).toBe(arrow);
      expect(s).toContain('strokeColor=#FF0000;');
    },
  );

  // @verifies SPEC-PAT-004
  it('UT-STY-04 矢じりの種類は、向きが同じなら残す', () => {
    expect(withArrow('endArrow=block;endFill=1;', '-->')).toBe(
      'endArrow=block;endFill=1;dashed=1;',
    );
  });
});
