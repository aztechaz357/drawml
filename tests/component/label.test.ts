import { describe, expect, it } from 'vitest';
import { textToHtml } from '../../src/core/html';
import { labelToText, replaceLabel } from '../../src/core/label';
import { arrowOf, shapeOf, withArrow, withShape } from '../../src/core/style';
import { random } from '../random';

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

  // @verifies SPEC-PAT-041
  it.each([
    [
      '変えていないところ',
      '<b>重要</b>: 9 時に開始',
      '重要: 10 時に開始',
      '<b>重要</b>: 10 時に開始',
    ],
    ['装飾の途中', 'a <b>big box</b> c', 'a big red box c', 'a <b>big red box</b> c'],
    ['装飾の中身', '<i>Name</i>: x', 'Title: x', '<i>Title</i>: x'],
    ['単語の続き', '<b>Order</b> list', 'Orders list', '<b>Orders</b> list'],
    [
      '境目に足した文字は、装飾の外',
      '在庫 <u>あり</u>',
      '在庫 あり（仮）',
      '在庫 <u>あり</u>（仮）',
    ],
    ['数', '売上 <b>100</b> 円', '売上 1200 円', '売上 <b>1200</b> 円'],
    ['一部だけ太い単語', '<b>Get</b>User', 'GetUsers', '<b>Get</b>Users'],
    ['次の行', '<b>Title</b><br>x', 'Title\nsub\nx', '<b>Title</b><br>sub<br>x'],
    ['前の行', 'x<br><b>y</b>', 'x\nz\ny', 'x<br>z<br><b>y</b>'],
    [
      '離れた 2 か所',
      '<b>one</b> stays <i>two</i>',
      'uno stays dos',
      '<b>uno</b> stays <i>dos</i>',
    ],
    ['行ごと', '<b>a</b><br><i>b</i>', 'x\ny', '<b>x</b><br><i>y</i>'],
    ['消した装飾', 'a<b>x</b>c', 'ac', 'ac'],
    ['消した行', '<b>T</b><br>one<br>two', 'T\ntwo', '<b>T</b><br>two'],
    ['エスケープ', '<b>A</b> &amp; x&nbsp;y', 'A & <x> y', '<b>A</b> &amp; &lt;x&gt;&nbsp;y'],
    ['つないだ行', '<div><b>a</b></div><div>b</div>', 'a b', '<b>a</b> b'],
    [
      '全体にかかる装飾',
      '<font color="red">a<b>b</b><br>c</font>',
      'ab\nc\nd',
      '<font color="red">a<b>b</b><br>c<br>d</font>',
    ],
  ])('UT-LBL-05 %s', (_, old, text, value) => {
    expect(replaceLabel(old, text, true)).toEqual({ value, lostFormat: false });
  });

  // @verifies SPEC-PAT-041
  it('UT-LBL-06 どの装飾を付けるか決められなければ、そこだけ外して知らせる', () => {
    expect(replaceLabel('<i>x</i> <b>ab</b>cd', 'x aZd', true)).toEqual({
      value: '<i>x</i> aZd',
      lostFormat: true,
    });
    // 数の一部だけを、たまたま同じだからと太くしない
    expect(replaceLabel('売上 <b>100</b> 円', '利益 250 円', true)).toEqual({
      value: '利益 250 円',
      lostFormat: true,
    });
    // タグの対応が崩れていれば、すべて外す
    expect(replaceLabel('<b>a<i>b</b>c</i>', 'abd', true)).toEqual({
      value: 'abd',
      lostFormat: true,
    });
  });

  // @verifies SPEC-PAT-041
  it('UT-LBL-07 ラベルの中の区切り線を残す', () => {
    const p = '<p style="margin:0px;">';
    const old = `${p}<b>Order</b></p><hr size="1"/>${p}+ id</p>${p}+ name</p><hr size="1">${p}+ pay()</p>`;
    const edit = (text: string) => replaceLabel(old, text, true);
    expect(edit('Order\n+ id: int\n+ name\n+ pay()')).toEqual({
      value: old.replace('+ id', '+ id: int'),
      lostFormat: false,
    });
    expect(edit('Invoice\n+ id\n+ name\n+ pay()').value).toBe(old.replace('Order', 'Invoice'));
    expect(edit('Order\n+ id\n+ pay()').value).toBe(old.replace(`${p}+ name</p>`, ''));
    expect(edit('Order\n+ id\n+ name\n+ pay()\n+ stop()').value).toBe(
      old.replace('+ pay()', '+ pay()<br>+ stop()'),
    );
    // 線のすぐ下に足した行は、上の欄の続き。名前の下だけは、下の欄に入れる
    expect(edit('Order\n+ id\n+ name\n+ note\n+ pay()').value).toBe(
      old.replace('+ name', '+ name<br>+ note'),
    );
    expect(edit('Order\n+ no\n+ id\n+ name\n+ pay()').value).toBe(
      old.replace('+ id', '+ no<br>+ id'),
    );
    // 線をまたいで書き換えたら、線の場所が決められない
    expect(edit('まったく別の文')).toEqual({ value: 'まったく別の文', lostFormat: true });
  });

  // @verifies SPEC-PAT-041
  it('UT-LBL-08 どう書き換えても、書いたとおりの文字になる', () => {
    const parts = ['<b>', '</b>', '<i>', '</i>', '<br>', '<div>', '</div>', '<hr size="1">'];
    const words = ['a', 'bc', ' ', '名前', '&amp;', '&nbsp;', '\n', '+ x', 'long word'];
    for (let seed = 1; seed <= 3000; seed++) {
      const rnd = random(seed);
      const make = (list: string[]) =>
        Array.from({ length: 1 + rnd(12) }, () => list[rnd(list.length)]).join('');
      const old = make([...parts, ...words, ...words]);
      const before = labelToText(old, true);
      const at = rnd(before.length + 1);
      const next = before.slice(0, at) + make(words) + before.slice(at + rnd(4));
      const text = labelToText(textToHtml(next), true);
      if (text === '') continue;
      expect(labelToText(replaceLabel(old, text, true).value, true), `${seed}`).toBe(text);
    }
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
    const changed = withShape('shape=hexagon;size=0.2;html=1;fillColor=cornsilk;', shape);
    expect(shapeOf(changed)).toBe(shape);
    // text は塗りのない形なので、色を持たない
    if (shape !== 'text') expect(changed).toContain('fillColor=cornsilk;');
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
