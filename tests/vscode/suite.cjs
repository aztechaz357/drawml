const assert = require('node:assert/strict');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { crc32, deflateRawSync } = require('node:zlib');
const vscode = require('vscode');

const folder = () => vscode.workspace.workspaceFolders[0].uri.fsPath;
const path = (name) => join(folder(), name);
const read = (name) => readFileSync(path(name), 'utf8');

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`時間切れ: ${what}`);
}
async function open(name) {
  const doc = await vscode.workspace.openTextDocument(path(name));
  await vscode.window.showTextDocument(doc);
  return doc;
}
async function replace(doc, from, to) {
  const at = doc.getText().indexOf(from);
  assert.ok(at >= 0, from);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(at), doc.positionAt(at + from.length)), to);
  await vscode.workspace.applyEdit(edit);
}

/** 検証用のポート（run.mjs が開ける）で、VS Code の画面に操作を送る。 */
async function connect(isWanted) {
  const targets = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT}/json`)).json();
  const socket = new WebSocket(targets.find(isWanted).webSocketDebuggerUrl);
  await new Promise((r) => socket.addEventListener('open', r, { once: true }));
  let count = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++count;
      const receive = ({ data }) => {
        const answer = JSON.parse(data);
        if (answer.id !== id) return;
        socket.removeEventListener('message', receive);
        resolve(answer.result);
      };
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, close: () => socket.close() };
}

/** SCREENSHOT_DIR があれば、VS Code の窓を撮る。 */
async function screenshot(name) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  const page = await connect((t) => t.type === 'page' && t.url.includes('workbench'));
  const { data } = await page.send('Page.captureScreenshot');
  writeFileSync(join(dir, name), Buffer.from(data, 'base64'));
  page.close();
}

/** 開いている Draw.io の画面。 */
async function openedDrawio() {
  const { send, close } = await connect(
    (t) => t.type === 'iframe' && t.url.startsWith('vscode-webview:'),
  );
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  /** 図の中の文字の中心。画面に出ていなければ null。 */
  const find = async (label, selector = 'svg div, svg text') => {
    const search = (w, text, selector) => {
      for (const e of w.document.querySelectorAll(selector)) {
        if (e.children.length > 0 || e.textContent.trim() !== text) continue;
        const r = e.getBoundingClientRect();
        if (r.width > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      for (let i = 0; i < w.frames.length; i++) {
        const found = search(w.frames[i], text, selector);
        if (found) return found;
      }
      return null;
    };
    const expression = `(() => { const search = ${search}; return search(window, ${JSON.stringify(label)}, ${JSON.stringify(selector)}); })()`;
    return (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  };
  /** 図の中で、その色の線で描かれているものの数。 */
  const count = async (color) => {
    const search = (w, stroke) => {
      // 矢印は、線と矢じりで 1 つ
      const drawn = [...w.document.querySelectorAll(`svg [stroke="${stroke}"]`)];
      let n = new Set(drawn.map((e) => e.parentNode)).size;
      for (let i = 0; i < w.frames.length; i++) n += search(w.frames[i], stroke);
      return n;
    };
    const expression = `(() => { const search = ${search}; return search(window, ${JSON.stringify(color)}); })()`;
    return (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  };
  /** 図の中で、その色の線の道筋。 */
  const pathsOf = async (color) => {
    const search = (w, stroke) => {
      const found = [...w.document.querySelectorAll(`svg path[stroke="${stroke}"][fill="none"]`)];
      const list = found.map((e) => e.getAttribute('d'));
      for (let i = 0; i < w.frames.length; i++) list.push(...search(w.frames[i], stroke));
      return list;
    };
    const expression = `(() => { const search = ${search}; return search(window, ${JSON.stringify(color)}).join('|'); })()`;
    return (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  };
  const click = async (at, times = 1) => {
    // Draw.io は、マウスの下にあるものを動いたときに調べる
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount });
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  };
  const key = async (name, code) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      const params = { type, key: name, code: name, windowsVirtualKeyCode: code };
      await send('Input.dispatchKeyEvent', params);
    }
  };
  const type = (text) => send('Input.insertText', { text });
  return { find, count, pathsOf, click, key, type, close };
}

const FIGURE = `<mxfile><diagram name="Page-1" id="p1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="web" value="Web" style="html=1;" parent="1" vertex="1"><mxGeometry width="120" height="60" as="geometry"/></mxCell>
<mxCell id="db" value="DB" style="html=1;" parent="1" vertex="1"><mxGeometry x="300" width="120" height="60" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

/** 図のデータを中に持つ SVG。 */
const svgOf = (xml) => {
  const names = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;' };
  const content = xml.replace(/[&<>"\n]/g, (c) => names[c]);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="420px" height="60px" content="${content}"><g><text>old</text></g></svg>`;
};
/** 図のデータを中に持つ、1 x 1 の PNG。 */
const pngOf = (xml) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const packed = deflateRawSync(encodeURIComponent(xml));
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
    chunk('zTXt', Buffer.concat([Buffer.from('mxfile\0\0'), packed])),
    chunk('IDAT', Buffer.from('789c63f8ffff3f0005fe02fe', 'hex')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
const setApp = (path) =>
  vscode.workspace
    .getConfiguration('drawml')
    .update('drawioPath', path, vscode.ConfigurationTarget.Global);

const tests = {
  // @verifies SPEC-VSC-002
  async 'SIT-01 保存すると .drawio がなければ作り、あれば変えたところだけ反映する'() {
    writeFileSync(path('new.drawml'), 'a [A]\n');
    const doc = await open('new.drawml');
    await replace(doc, 'a [A]', 'a [A]\nb [B]\na -> b');
    await doc.save();
    await until(
      () => existsSync(path('new.drawio')) && read('new.drawio').includes('</mxfile>'),
      '.drawio ができる',
    );
    const first = read('new.drawio');
    assert.match(first, /id="b" value="B"/);
    await replace(doc, '[B]', '[B2]');
    await doc.save();
    await until(() => read('new.drawio').includes('value="B2"'), 'ラベルの反映');
    assert.equal(read('new.drawio'), first.replace('value="B"', 'value="B2"'));
    await replace(doc, '\nb [B2]\na -> b', '');
    await doc.save();
    // 書き込みの途中の空のファイルを、消えたとみなさない
    await until(() => /^(?![\s\S]*id="b")[\s\S]*<\/mxfile>/.test(read('new.drawio')), '削除の反映');
  },

  // @verifies SPEC-VSC-003
  async 'SIT-02 書き間違いを波線で示し、直るまで反映しない'() {
    const doc = await open('new.drawml');
    const before = read('new.drawio');
    await replace(doc, 'a [A]', 'a [A9]\na -> zzz');
    await until(() => vscode.languages.getDiagnostics(doc.uri).length === 1, '波線');
    const [d] = vscode.languages.getDiagnostics(doc.uri);
    assert.equal(doc.getText(d.range), 'zzz');
    // この VS Code は英語で起動している
    assert.equal(d.message, '"zzz" is not defined');
    const { packageJSON } = vscode.extensions.getExtension('aztechaz357.drawml');
    assert.equal(packageJSON.contributes.commands[1].title, 'Open Diagram to the Side');
    await doc.save();
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(read('new.drawio'), before);
    await replace(doc, '\na -> zzz', '');
    await until(() => vscode.languages.getDiagnostics(doc.uri).length === 0, '波線が消える');
    await doc.save();
    await until(() => read('new.drawio').includes('value="A9"'), '直した後の反映');
  },

  // @verifies SPEC-VSC-001
  async 'SIT-03 .drawio から同じ名前の .drawml を作って開く'() {
    writeFileSync(path('gui.drawio'), read('web-service.drawio').replaceAll('"client"', '"2"'));
    await vscode.commands.executeCommand('drawml.extract', vscode.Uri.file(path('gui.drawio')));
    await until(
      () => vscode.window.activeTextEditor?.document.uri.fsPath.endsWith('gui.drawml'),
      '.drawml が開く',
    );
    assert.match(read('gui.drawml'), /web_browser -> api : HTTPS/);
    assert.match(read('gui.drawio'), /source="web_browser"/);
    assert.equal(vscode.window.activeTextEditor.document.languageId, 'drawml');
  },

  // @verifies SPEC-VSC-004
  async 'SIT-04 図が保存前でも、その内容の上に反映する'() {
    const text = await vscode.workspace.openTextDocument(path('gui.drawml'));
    const figure = await vscode.workspace.openTextDocument(path('gui.drawio'));
    await replace(figure, 'value="PostgreSQL"', 'value="Aurora"');
    assert.ok(figure.isDirty);
    await replace(text, '[API Gateway]', '[API v2]');
    await text.save();
    await until(() => read('gui.drawio').includes('value="API v2"'), '反映');
    assert.match(read('gui.drawio'), /value="Aurora"/);
    await until(() => !figure.isDirty, '図の保存');
  },

  // @verifies SPEC-EXT-008 SPEC-PAT-028 SPEC-PAT-029 SPEC-VSC-013
  async 'SIT-17 複数ページの図を取り出し、1 ページだけを変えても、ほかのページは変わらない'() {
    writeFileSync(path('pages.drawml'), '=== First\na [Alpha]\n\n=== Second\na [Beta]\nb [Bee]\n');
    const made = await open('pages.drawml');
    await replace(made, '[Bee]', '[Bravo]');
    await made.save();
    await until(
      () => existsSync(path('pages.drawio')) && read('pages.drawio').includes('</mxfile>'),
      '2 ページの図ができる',
    );
    writeFileSync(path('book.drawio'), read('pages.drawio'));
    await vscode.commands.executeCommand('drawml.extract', vscode.Uri.file(path('book.drawio')));
    const doc = await open('book.drawml');
    assert.equal(doc.getText(), '=== First\na [Alpha]\n\n=== Second\na [Beta]\nb [Bravo]\n');

    const pageOf = (n) => read('book.drawio').match(/<diagram[\s\S]*?<\/diagram>/g)[n];
    const first = pageOf(0);
    await replace(doc, '=== Second\na [Beta]', '=== Renamed\na [Gamma]');
    await doc.save();
    await until(() => read('book.drawio').includes('Gamma'), '2 ページ目への反映');
    assert.match(pageOf(1), /name="Renamed"/);
    assert.equal(pageOf(0), first);

    // F2 は、同じページの id だけを変える
    const command = 'vscode.executeDocumentRenameProvider';
    const at = new vscode.Position(4, 0);
    const edit = await vscode.commands.executeCommand(command, doc.uri, at, 'z');
    assert.equal(edit.entries()[0][1].length, 1);
  },

  // @verifies SPEC-VSC-014
  async 'SIT-18 ページ・グループ・図形が、VS Code のアウトラインに出る'() {
    const text = '=== First\ngroup g [Cloud] {\n  a [Alpha]\n}\n??\n=== Second\nb [Bee]\n';
    writeFileSync(path('outline.drawml'), text);
    const doc = await open('outline.drawml');
    const command = 'vscode.executeDocumentSymbolProvider';
    let symbols;
    await until(async () => {
      symbols = await vscode.commands.executeCommand(command, doc.uri);
      return symbols?.length > 0;
    }, 'アウトラインの用意');
    const show = (list) => list.map((s) => [s.name, s.detail, show(s.children)]);
    assert.deepEqual(show(symbols), [
      ['First', '', [['Cloud', 'g', [['Alpha', 'a', []]]]]],
      ['Second', '', [['Bee', 'b', []]]],
    ]);
    const alpha = symbols[0].children[0].children[0];
    assert.equal(doc.getText(alpha.selectionRange), 'a');
    assert.equal(alpha.selectionRange.start.line, 2);
  },

  // @verifies SPEC-VSC-015
  async 'SIT-19 id から、同じページの定義と、使っている場所が分かる'() {
    const text = '=== First\na [Alpha]\nb [Bee]\na -> b\n=== Second\na [Other]\na -> a\n';
    writeFileSync(path('definition.drawml'), text);
    const doc = await open('definition.drawml');
    const ask = async (what, line, column) => {
      const at = new vscode.Position(line, column);
      const found = await vscode.commands.executeCommand(
        `vscode.execute${what}Provider`,
        doc.uri,
        at,
      );
      return found.map(({ range }) => `${range.start.line}:${range.start.character}`);
    };
    await until(async () => (await ask('Definition', 3, 0)).length > 0, '定義の用意');
    assert.deepEqual(await ask('Definition', 3, 0), ['1:0']);
    assert.deepEqual(await ask('Definition', 3, 5), ['2:0']);
    assert.deepEqual(await ask('Definition', 6, 0), ['5:0']);
    assert.deepEqual(await ask('Definition', 1, 4), []);
    assert.deepEqual(await ask('Reference', 3, 0), ['1:0', '3:0']);

    // F12 で、カーソルが定義に移る
    const editor = vscode.window.activeTextEditor;
    editor.selection = new vscode.Selection(3, 5, 3, 5);
    await vscode.commands.executeCommand('editor.action.revealDefinition');
    await until(() => editor.selection.active.line === 2, '定義への移動');
  },

  // @verifies SPEC-VSC-016
  async 'SIT-20 形と関係の書き間違いを、クイックフィックスで直せる'() {
    writeFileSync(path('fix.drawml'), 'a [A]  @cylindr\nb [B] @xyzxyzxyz\na -satisfi-> b\n');
    const doc = await open('fix.drawml');
    const editor = vscode.window.activeTextEditor;
    const fixesAt = async (line, column) => {
      const at = new vscode.Range(line, column, line, column);
      const command = 'vscode.executeCodeActionProvider';
      const found = await vscode.commands.executeCommand(command, doc.uri, at);
      return found.filter((f) => f.title.startsWith('Change to')).map((f) => f.title);
    };
    await until(async () => (await fixesAt(0, 9)).length > 0, '直し方の用意');
    assert.deepEqual(await fixesAt(0, 9), ['Change to @cylinder']);
    assert.deepEqual(await fixesAt(0, 0), []);
    assert.deepEqual(await fixesAt(1, 8), []);
    // 優先の直し方として、キー 1 つで直せる
    for (const [line, column, fixed] of [
      [0, 9, 'a [A]  @cylinder'],
      [2, 4, 'a -satisfy-> b'],
    ]) {
      editor.selection = new vscode.Selection(line, column, line, column);
      await vscode.commands.executeCommand('editor.action.autoFix');
      await until(() => doc.lineAt(line).text === fixed, fixed);
    }
    assert.equal(doc.getText(), 'a [A]  @cylinder\nb [B] @xyzxyzxyz\na -satisfy-> b\n');
  },

  // @verifies SPEC-VSC-027
  async 'SIT-41 「ドキュメントのフォーマット」で桁がそろい、保存しても図は変わらない'() {
    writeFileSync(path('format.drawml'), 'x [X]\n');
    const doc = await open('format.drawml');
    const messy = '# memo\na[Alpha]@cylinder\n\n  longer   [L]\n b [B]\n\na->b\n';
    await replace(doc, 'x [X]\n', messy);
    await doc.save();
    await until(() => existsSync(path('format.drawio')), '図ができる');
    const before = read('format.drawio');
    const tidy = '# memo\na [Alpha]  @cylinder\n\nlonger [L]\nb      [B]\n\na -> b\n';
    await vscode.commands.executeCommand('editor.action.formatDocument');
    await until(() => doc.getText() === tidy, '桁がそろう');
    await doc.save();
    await new Promise((r) => setTimeout(r, 1000));
    assert.equal(read('format.drawio'), before);
    assert.equal(doc.getText(), tidy);

    // 保存時に整えるかどうかは、VS Code の設定に任せる
    const settings = vscode.workspace.getConfiguration('editor');
    await settings.update('formatOnSave', true, vscode.ConfigurationTarget.Global);
    try {
      await replace(doc, 'a -> b\n', 'a   ->  longer\n');
      await doc.save();
      const saved = tidy.replace('a -> b', 'a -> longer');
      await until(() => read('format.drawml') === saved, '整えて保存する');
      await until(() => read('format.drawio').includes('target="longer"'), '図に入る');
      assert.equal(doc.getText(), saved);
    } finally {
      await settings.update('formatOnSave', undefined, vscode.ConfigurationTarget.Global);
    }
  },

  // @verifies SPEC-PIC-001 SPEC-PIC-002 SPEC-PIC-004 SPEC-PIC-005
  async 'SIT-46 .drawio.svg と .drawio.png からテキストを作れ、アプリがなければ書き換えない'() {
    await setApp(path('no-app.exe'));
    try {
      const files = {
        'pic1.drawio.svg': Buffer.from(svgOf(FIGURE)),
        'pic2.drawio.png': pngOf(FIGURE),
      };
      for (const [name, raw] of Object.entries(files)) {
        const text = name.replace('.drawio.svg', '.drawml').replace('.drawio.png', '.drawml');
        writeFileSync(path(name), raw);
        await vscode.commands.executeCommand('drawml.extract', vscode.Uri.file(path(name)));
        const doc = await open(text);
        assert.match(doc.getText(), /^web \[Web\]\r?\ndb {2}\[DB\]/);
        await replace(doc, '[DB]', '[Aurora]');
        await doc.save();
        await new Promise((r) => setTimeout(r, 1000));
        assert.ok(readFileSync(path(name)).equals(raw), name);
        assert.ok(!existsSync(path(text.replace('.drawml', '.drawio'))), '別の図を作らない');
        await screenshot(`picture-${name}.png`);
      }
    } finally {
      await setApp(undefined);
      await vscode.commands.executeCommand('notifications.clearAll');
    }
  },

  // @verifies SPEC-VSC-005
  async 'SIT-06 図を保存すると、コメントを残したまま .drawml に入る'() {
    const doc = await open('web-service.drawml');
    const figure = await vscode.workspace.openTextDocument(path('web-service.drawio'));
    const before = doc.getText();
    const id = 'sXNEuXzzyyvOhFIzrWbD-9';
    await replace(
      figure,
      '      </root>',
      `<mxCell id="${id}" value="Queue" style="html=1;" parent="backend" vertex="1"><mxGeometry x="30" y="60" width="80" height="40" as="geometry"/></mxCell></root>`,
    );
    await replace(figure, 'value="PostgreSQL"', 'value="Aurora"');
    await figure.save();
    const expected = before
      .replace('[PostgreSQL]', '[Aurora]')
      .replace('@cylinder\n', '@cylinder\n  queue [Queue]\n');
    const start = Date.now();
    await until(() => read('web-service.drawml') === expected, '取り込み').catch((e) => {
      const state = { saved: read('web-service.drawml'), open: doc.getText(), dirty: doc.isDirty };
      throw new Error(`${e.message}\n${JSON.stringify(state, null, 1)}`);
    });
    console.log(`    図の保存から取り込みまで ${Date.now() - start} ms`);
    await until(() => !doc.isDirty && !figure.isDirty, '保存');
    assert.match(read('web-service.drawio'), /id="queue"/);
    // 続けて図を変えても、取り込みの書き込みで消えない
    await replace(figure, 'value="Queue"', 'value="Queue2"');
    await figure.save();
    await replace(figure, 'value="API Gateway"', 'value="Gateway"');
    await figure.save();
    await until(() => read('web-service.drawml').includes('[Gateway]'), '続けて取り込み');
    assert.ok(read('web-service.drawml').includes('[Queue2]'));
    await replace(figure, 'value="Gateway"', 'value="API Gateway"');
    await figure.save();
    await until(() => read('web-service.drawml').includes('[API Gateway]'), '元に戻す');
    assert.ok(!read('web-service.drawio').includes(id));
  },

  // @verifies SPEC-VSC-005
  async 'SIT-07 保存前のテキストには、取り込むだけで保存しない'() {
    const doc = await open('web-service.drawml');
    const figure = await vscode.workspace.openTextDocument(path('web-service.drawio'));
    const saved = read('web-service.drawml');
    await replace(doc, '[Web Browser]', '[書きかけ]');
    await replace(figure, 'value="Aurora"', 'value="MySQL"');
    await figure.save();
    await until(() => doc.getText().includes('[MySQL]'), '取り込み');
    assert.ok(doc.getText().includes('[書きかけ]'));
    await new Promise((r) => setTimeout(r, 400));
    // isDirty は実際とずれることがあるので、ディスクの内容で確かめる（SIT-10）
    assert.equal(read('web-service.drawml'), saved);
    assert.ok(!read('web-service.drawio').includes('書きかけ'));
    await doc.save();
    await until(() => read('web-service.drawio').includes('書きかけ'), '保存後の反映');
    assert.match(read('web-service.drawio'), /value="MySQL"/);
  },

  // @verifies SPEC-VSC-005
  async 'SIT-08 VS Code の外での保存も取り込む'() {
    const doc = await open('web-service.drawml');
    writeFileSync(
      path('web-service.drawio'),
      read('web-service.drawio').replace('value="MySQL"', 'value="外から"'),
    );
    await until(() => doc.getText().includes('[外から]'), '取り込み');
    await until(() => !doc.isDirty, '保存');
  },

  // @verifies SPEC-VSC-006
  async 'SIT-09 自分の保存の直後に外で保存されても、その変更を失わない'() {
    const doc = await open('web-service.drawml');
    const figure = path('web-service.drawio');
    for (let i = 0; i < 4; i++) {
      await replace(doc, /^client \[.*\]/m.exec(doc.getText())[0], `client [T${i}]`);
      await doc.save();
      // VS Code が保存の後始末を終える前に割り込めるよう、間を空けずに見張る
      const limit = Date.now() + 5000;
      while (!read('web-service.drawio').includes(`value="T${i}"`)) {
        assert.ok(Date.now() < limit, '時間切れ: 反映');
        await new Promise((r) => setImmediate(r));
      }
      const now = read('web-service.drawio');
      writeFileSync(figure, now.replace(/(id="db" value=)"[^"]*"/, `$1"X${i}"`));
      await until(() => read('web-service.drawml').includes(`[X${i}]`), `取り込み ${i}`);
      assert.ok(read('web-service.drawio').includes(`value="X${i}"`));
      await until(() => !doc.isDirty, '保存');
    }
    await replace(doc, '[T3]', '[書きかけ]');
    await doc.save();
    await until(() => read('web-service.drawio').includes('value="書きかけ"'), '反映');
    assert.ok(read('web-service.drawio').includes('value="X3"'));
  },

  // @verifies SPEC-VSC-005
  async 'SIT-10 保存が終わる瞬間に書き始めた内容を、勝手に保存しない'() {
    const doc = await open('web-service.drawml');
    const figure = await vscode.workspace.openTextDocument(path('web-service.drawio'));
    for (let i = 0; i < 6; i++) {
      await replace(doc, /^client \[.*\]/m.exec(doc.getText())[0], `client [S${i}]`);
      const saving = doc.save();
      while (!read('web-service.drawml').includes(`[S${i}]`)) {
        await new Promise((r) => setImmediate(r));
      }
      await replace(doc, `[S${i}]`, `[書きかけ${i}]`);
      await saving;
      await new Promise((r) => setTimeout(r, 300));
      console.log(`    ${i} 回目の isDirty: ${doc.isDirty}`);
      await replace(
        figure,
        /id="db" value="[^"]*"/.exec(figure.getText())[0],
        `id="db" value="D${i}"`,
      );
      await figure.save();
      await until(() => doc.getText().includes(`[D${i}]`), '取り込み');
      await new Promise((r) => setTimeout(r, 400));
      assert.ok(!read('web-service.drawml').includes(`書きかけ${i}`), `${i} 回目で保存された`);
      assert.ok(!read('web-service.drawio').includes(`書きかけ${i}`));
      await doc.save();
      await until(() => read('web-service.drawio').includes(`書きかけ${i}`), '保存後の反映');
    }
  },

  // @verifies SPEC-VSC-011 SPEC-PAT-022
  async 'SIT-13 名前の変更で、参照もまとめて変わり、図の見た目が残る'() {
    writeFileSync(path('rename.drawml'), 'a [Alpha]\nb [Beta]\ngroup g [G] {\n  a\n}\n');
    const doc = await open('rename.drawml');
    await replace(doc, '}\n', '}\na -> b : a\n');
    await doc.save();
    await until(() => existsSync(path('rename.drawio')), '図ができる');
    const before = read('rename.drawio');
    const rename = (line, column, name) =>
      vscode.commands.executeCommand(
        'vscode.executeDocumentRenameProvider',
        doc.uri,
        new vscode.Position(line, column),
        name,
      );
    await assert.rejects(rename(0, 0, 'b'));
    await assert.rejects(rename(0, 0, 'x y'));
    await vscode.workspace.applyEdit(await rename(5, 0, '入口'));
    assert.equal(
      doc.getText(),
      '入口 [Alpha]\nb [Beta]\ngroup g [G] {\n  入口\n}\n入口 -> b : a\n',
    );
    await doc.save();
    const after = before.replaceAll('="a"', '="入口"').replace('value="入口"', 'value="a"');
    await until(() => read('rename.drawio') === after, '図の id だけが変わる');
  },

  // @verifies SPEC-VSC-009
  async 'SIT-11 @ を打つと、形とアイコンの候補が出る'() {
    const content = 'fn [Fn] @aws.la\nfn -- fn';
    const doc = await vscode.workspace.openTextDocument({ language: 'drawml', content });
    const list = async (line, column) => {
      const at = new vscode.Position(line, column);
      const command = 'vscode.executeCompletionItemProvider';
      const { items } = await vscode.commands.executeCommand(command, doc.uri, at);
      return items.filter((i) => String(i.label).startsWith('@'));
    };
    const items = await list(0, 15);
    const names = items.map((i) => i.label);
    for (const name of ['@cylinder', '@aws.lambda', '@azure.cosmos_db', '@electrical.nand']) {
      assert.ok(names.includes(name), name);
    }
    const lambda = items.find((i) => i.label === '@aws.lambda');
    assert.equal(lambda.detail, 'AWS Lambda');
    const aks = items.find((i) => i.label === '@azure.aks');
    assert.equal(aks.insertText, '@azure.kubernetes_services');
    const requirement = items.find((i) => i.label === '@requirement');
    assert.match(requirement.insertText.value, /^@requirement \{\n\tid: .*\n\ttext: .*\n\}$/);
    const uml = items.find((i) => i.label === '@class');
    assert.match(uml.insertText.value, /^@class \{\n\t.*\n\t--\n\t.*\n\}$/);
    const table = items.find((i) => i.label === '@table');
    assert.match(table.insertText.value, /^@table \{\n\tPK .*\n\t.*\n\}$/);
    const range = lambda.range.replacing ?? lambda.range;
    assert.equal(doc.getText(range), '@aws.la');
    const like = items.find((i) => i.label === '@like');
    assert.equal(like.insertText.value, '@like($1)');
    assert.deepEqual(await list(1, 8), []);
  },

  // @verifies SPEC-VSC-012
  async 'SIT-15 矢印を書くとき、定義済みの id がラベル付きで出て、ラベルでも選べる'() {
    const content = 'web [Web]\ntext_2 [認証\\nサービス]\nweb -> te : x\n  ';
    const doc = await vscode.workspace.openTextDocument({ language: 'drawml', content });
    const list = async (line, column, typed) => {
      const at = new vscode.Position(line, column);
      const command = 'vscode.executeCompletionItemProvider';
      const { items } = await vscode.commands.executeCommand(command, doc.uri, at, typed);
      return items.filter((i) => i.label.description !== undefined);
    };
    const items = await list(2, 9);
    assert.deepEqual(
      items.map((i) => [i.label.label, i.label.description, i.insertText, i.filterText]),
      [
        ['web', 'Web', 'web', 'web Web'],
        ['text_2', '認証 サービス', 'text_2', 'text_2 認証 サービス'],
      ],
    );
    assert.equal(doc.getText(items[1].range.replacing ?? items[1].range), 'te');
    // 空白を打つと、矢印の後では出て、字下げでは出ない
    assert.equal((await list(2, 7, ' ')).length, 2);
    assert.equal((await list(3, 2, ' ')).length, 0);
    assert.equal((await list(3, 2)).length, 2);
  },
};

async function pluginsOf(uri) {
  const { drawioExtensionV1 } = await vscode.extensions
    .getExtension('aztechaz357.drawml')
    .activate();
  return drawioExtensionV1.getDrawioPlugins({ uri });
}

/** 画面の代わりに、渡されたプログラムのアドレスへ直接つなぐ。 */
async function connectAsScreen(uri) {
  const [{ jsCode }] = await pluginsOf(uri);
  const { marks, picked } = JSON.parse(/\((\{"marks".*\})\);$/.exec(jsCode)[1]);
  const abort = new AbortController();
  const stream = await fetch(marks, { signal: abort.signal });
  let last;
  (async () => {
    for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
      for (const [, data] of chunk.matchAll(/^data: (.*)$/gm)) last = data;
    }
  })().catch(() => {});
  const isShown = (ids) => last === JSON.stringify(ids.length > 0 ? [{ page: 0, ids }] : []);
  return {
    marks,
    isShown,
    shows: (ids) => until(() => isShown(ids), `印: ${ids}`),
    pick: (body) => fetch(picked, { method: 'POST', body: JSON.stringify(body) }),
    close: () => abort.abort(),
  };
}

// @verifies SPEC-VSC-017 SPEC-VSC-018
tests['SIT-21 テキストの選択が図の画面に届き、画面での選択でテキストの行まで動く'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  const filler = Array.from({ length: 200 }, (_, i) => `# ${i}`).join('\n');
  const text = `a [A]\nb [B]\na -> b\n${filler}\nfar [Far]`;
  writeFileSync(path('link.drawml'), text);
  const doc = await open('link.drawml');
  await replace(doc, 'far [Far]', 'far [Far]\n');
  await doc.save();
  await until(() => existsSync(path('link.drawio')), '図ができる');
  const figure = await vscode.workspace.openTextDocument(path('link.drawio'));
  const saved = read('link.drawio');

  assert.deepEqual(await pluginsOf(vscode.Uri.file(path('x.svg'))), []);
  assert.equal((await pluginsOf(vscode.Uri.file(path('x.drawio.svg')))).length, 1);
  const { marks, shows, pick, close } = await connectAsScreen(figure.uri);
  // 合言葉がなければ断る
  assert.equal((await fetch(marks.replace(/token=[^&]*/, 'token=x'))).status, 403);

  const editor = vscode.window.activeTextEditor;
  const select = (...range) => {
    editor.selection = new vscode.Selection(...range);
  };
  select(1, 0, 1, 0);
  await shows(['b']);
  select(0, 0, 2, 0); // 行の頭までなので、矢印は含まない
  await shows(['a', 'b']);
  select(3, 0, 3, 0);
  await shows([]);
  select(0, 0, 0, 0);
  await shows(['a']);

  const line = doc.getText().split('\n').indexOf('far [Far]');
  const isInView = (n) => editor.visibleRanges.some((r) => r.start.line <= n && n <= r.end.line);
  assert.ok(!isInView(line));
  assert.equal((await pick({ page: 0, ids: ['far'] })).status, 200);
  await until(() => isInView(line), '選んだ図形の行まで動く');
  await shows([]);
  assert.equal(editor.selection.active.line, 0);
  assert.equal((await pick('?')).status, 400);
  // テキストに戻ると、また図に印が付く
  select(1, 0, 1, 0);
  await shows(['b']);
  assert.ok(!doc.isDirty && !figure.isDirty);
  assert.equal(read('link.drawio'), saved);
  close();
};

// @verifies SPEC-VSC-019
tests['SIT-23 設定で選択の連動を切ると止まり、入れるとまた動く'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  const filler = Array.from({ length: 200 }, (_, i) => `# ${i}`).join('\n');
  writeFileSync(path('switch.drawml'), `a [A]\nb [B]\n${filler}\nfar [Far]`);
  const doc = await open('switch.drawml');
  await replace(doc, 'far [Far]', 'far [Far]\n');
  await doc.save();
  await until(() => existsSync(path('switch.drawio')), '図ができる');
  const { uri } = await vscode.workspace.openTextDocument(path('switch.drawio'));
  const { isShown, shows, pick, close } = await connectAsScreen(uri);
  const editor = vscode.window.activeTextEditor;
  const select = (line) => {
    editor.selection = new vscode.Selection(line, 0, line, 0);
  };
  const turn = (value) =>
    vscode.workspace
      .getConfiguration()
      .update('drawml.linkSelection', value, vscode.ConfigurationTarget.Global);
  const pause = () => new Promise((r) => setTimeout(r, 300));
  const line = doc.getText().split('\n').indexOf('far [Far]');
  const isInView = () =>
    editor.visibleRanges.some((r) => r.start.line <= line && line <= r.end.line);
  select(0);
  await shows(['a']);
  try {
    await turn(false);
    await shows([]);
    select(1);
    assert.equal((await pick({ page: 0, ids: ['far'] })).status, 200);
    await pause();
    assert.ok(isShown([]) && !isInView());
    assert.deepEqual(await pluginsOf(uri), []);
    await turn(true);
    await shows(['b']);
    await pick({ page: 0, ids: ['far'] });
    await until(isInView, '選んだ図形の行まで動く');
  } finally {
    await turn(undefined);
    close();
  }
};

const CROSSING = `<mxfile>
  <diagram name="P" id="p">
    <mxGraphModel>
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
${[
  ['a', 0, 100, 120, 60],
  ['b', 400, 100, 120, 60],
  ['wall', 200, 40, 120, 180],
]
  .map(
    ([id, x, y, w, h]) =>
      `        <mxCell id="${id}" value="${id}" style="html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" /></mxCell>`,
  )
  .join('\n')}
        <mxCell id="e" style="edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#FF00AA;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry" /></mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;
/** 出ている通知の、最初のボタンを押す。 */
const untilAsync = async (check, what) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`待っても起きなかった: ${what}`);
};
const pressButton = async () => {
  await new Promise((r) => setTimeout(r, 500));
  await vscode.commands.executeCommand('notification.acceptPrimaryAction');
};
/** ボタンで元に戻し、保存が終わるまで待つ。ディスクに書かれた直後は保存の途中で、編集すると保存が失敗する。 */
const undoByButton = async (name, before) => {
  let isSaved = false;
  const saving = vscode.workspace.onDidSaveTextDocument((doc) => {
    if (doc.uri.path.endsWith(`/${name}`)) isSaved = true;
  });
  try {
    await pressButton();
    await until(() => isSaved && read(name) === before, '元に戻る');
  } finally {
    saving.dispose();
  }
};

// @verifies SPEC-VSC-021
tests['SIT-28 図がなければ作って横に開き、書き間違いがあれば理由を知らせる'] = async () => {
  const shown = [];
  const original = vscode.window.showErrorMessage;
  vscode.window.showErrorMessage = async (message) => void shown.push(message);
  try {
    // この拡張機能が動く前に保存されたのと同じ、図のないテキスト
    writeFileSync(path('late.drawml'), 'a [A]\nb [B]\n\na "1" -> b\n');
    const doc = await open('late.drawml');
    await vscode.commands.executeCommand('drawml.openDiagram');
    assert.match(read('late.drawio'), /value="1"/);
    const isOpen = () =>
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .some((tab) => tab.input?.uri?.fsPath.endsWith('late.drawio'));
    await until(isOpen, '図が開く');
    assert.equal(doc.getText(), 'a [A]\nb [B]\n\na "1" -> b\n');
    assert.deepEqual(shown, []);

    writeFileSync(path('wrong.drawml'), 'a [A]\na -> zzz\n');
    await open('wrong.drawml');
    await vscode.commands.executeCommand('drawml.openDiagram');
    await until(() => shown.length === 1, '理由の表示');
    assert.match(shown[0], /because the text has errors/);
    assert.ok(!existsSync(path('wrong.drawio')));
  } finally {
    vscode.window.showErrorMessage = original;
  }
};

// @verifies SPEC-VSC-022
tests['SIT-31 クラスの行を足すと下の図形がよけ、ボタンで戻せて、設定で切れる'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await vscode.commands.executeCommand('notifications.clearAll');
  const turn = (value) =>
    vscode.workspace
      .getConfiguration()
      .update('drawml.makeRoom', value, vscode.ConfigurationTarget.Global);
  const text = 'c [C] @class {\n  + a\n}\nn [N]\n';
  writeFileSync(path('room.drawml'), 'c [C]\n');
  const doc = await open('room.drawml');
  await replace(doc, 'c [C]\n', text);
  await doc.save();
  await until(() => existsSync(path('room.drawio')), '図ができる');
  const figure = await vscode.workspace.openTextDocument(path('room.drawio'));
  const place = () => /id="n"[\s\S]*?<mxGeometry[^>]*? x="(\d+)" y="(\d+)"/.exec(figure.getText());
  // クラスのすぐ下に置く
  const [found, x] = place();
  await replace(figure, found, found.replace(`x="${x}"`, 'x="40"').replace(/y="\d+"$/, 'y="110"'));
  await figure.save();
  const y = () => Number(place()[2]);
  assert.equal(y(), 110);
  try {
    await replace(doc, '  + a\n', '  + a\n  + b\n  + c\n');
    await doc.save();
    await until(() => y() > 110 && !figure.isDirty, '下によける');
    await pressButton();
    await until(() => y() === 110 && !figure.isDirty, '元に戻る');
    assert.match(figure.getText(), /value="\+ c"/);
    assert.match(doc.getText(), /\+ c/);

    await turn(false);
    await replace(figure, 'y="110"', 'y="140"');
    await figure.save();
    await replace(doc, '  + c\n', '  + c\n  + d\n  + e\n');
    await doc.save();
    await until(() => figure.getText().includes('value="+ e"') && !figure.isDirty, '行が増える');
    assert.equal(y(), 140);
  } finally {
    await turn(undefined);
    await vscode.commands.executeCommand('notifications.clearAll');
  }
};

/** 2 ページとも、同じところに図形を重ねた図とテキスト。 */
async function untidy(name) {
  const text = '=== First\na [Ant]\nb [Bee]\na -> b\n=== Second\nc [Cat]\nd [Dog]\nc -> d\n';
  writeFileSync(path(`${name}.drawml`), '=== First\n');
  const doc = await open(`${name}.drawml`);
  await replace(doc, '=== First\n', text);
  await doc.save();
  await until(() => existsSync(path(`${name}.drawio`)), '図ができる');
  const figure = await vscode.workspace.openTextDocument(path(`${name}.drawio`));
  const source = figure.getText();
  // 右の図形を、左の図形の下に動かす
  const messy = source.replace(/x="260" y="40"/g, 'x="80" y="240"');
  assert.notEqual(messy, source);
  await replace(figure, source, messy);
  await figure.save();
  const pages = () => figure.getText().match(/<diagram[\s\S]*?<\/diagram>/g);
  return { doc, figure, messy, pages, old: pages() };
}

// @verifies SPEC-VSC-023 SPEC-PAT-040
tests['SIT-33 カーソルのあるページか選んだページを並べ直し、ボタンで元に戻せる'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await vscode.commands.executeCommand('notifications.clearAll');
  const { doc, figure, messy, pages, old } = await untidy('tidy');
  const editor = await vscode.window.showTextDocument(doc);
  editor.selection = new vscode.Selection(5, 0, 5, 0);
  await vscode.commands.executeCommand('drawml.rearrange');
  assert.equal(pages()[0], old[0]);
  assert.match(pages()[1], /x="260" y="40"/);
  assert.ok(!figure.isDirty && !doc.isDirty);
  await undoByButton('tidy.drawio', messy);
  await vscode.commands.executeCommand('notifications.clearAll');

  // 図を文字で開いていると、どのページか分からないので、選んでもらう
  await vscode.window.showTextDocument(figure);
  const done = vscode.commands.executeCommand('drawml.rearrange');
  await new Promise((r) => setTimeout(r, 800));
  await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  await done;
  assert.match(pages()[0], /x="260" y="40"/);
  assert.equal(pages()[1], old[1]);
  await vscode.commands.executeCommand('notifications.clearAll');
};

/** F2 で名前を変える。 */
async function renameAt(doc, line, column, name) {
  const at = new vscode.Position(line, column);
  const command = 'vscode.executeDocumentRenameProvider';
  await vscode.workspace.applyEdit(
    await vscode.commands.executeCommand(command, doc.uri, at, name),
  );
}

// @verifies SPEC-VSC-024 SPEC-PAT-042
tests['SIT-36 F2 の後にラベルも変えて保存でき、取り消した名前は反映しない'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  writeFileSync(path('f2.drawml'), 'b [B]\n');
  const doc = await open('f2.drawml');
  await replace(doc, 'b [B]\n', 'api [API]\nb [B]\napi -> b\n');
  await doc.save();
  await until(() => existsSync(path('f2.drawio')), '図ができる');
  const figure = await vscode.workspace.openTextDocument(path('f2.drawio'));
  await replace(figure, 'x="40" y="40"', 'x="70" y="310"');
  await figure.save();
  const before = read('f2.drawio');

  // 元に戻してから、ラベルだけを変える
  await vscode.window.showTextDocument(doc);
  await renameAt(doc, 0, 0, 'gone');
  await vscode.commands.executeCommand('undo');
  assert.match(doc.getText(), /^api \[API\]/);
  await replace(doc, '[API]', '[API2]');
  await doc.save();
  await until(() => read('f2.drawio') === before.replace('"API"', '"API2"'), 'ラベルだけが変わる');

  // 変えたことを捨てて、開いたときの内容に戻す
  await renameAt(doc, 0, 0, 'gone');
  await vscode.commands.executeCommand('workbench.action.files.revert');
  await until(() => !doc.isDirty && doc.getText().startsWith('api '), '捨てる');

  // 続けて変えて、ラベルも変えてから、1 度だけ保存する
  await renameAt(doc, 0, 0, 'service');
  await renameAt(doc, 2, 0, 'orders');
  await replace(doc, '[API2]', '[注文 API]');
  await doc.save();
  const after = before.replace('value="API"', 'value="注文 API"').replaceAll('="api"', '="orders"');
  await until(() => read('f2.drawio') === after, 'id とラベルだけが変わる');
  assert.equal(doc.getText(), 'orders [注文 API]\nb [B]\norders -> b\n');

  // 保存した後で元に戻しても、位置が残る
  for (let i = 0; i < 3; i++) await vscode.commands.executeCommand('undo');
  assert.match(doc.getText(), /^api \[API2\]/);
  await doc.save();
  await until(() => read('f2.drawio') === before.replace('"API"', '"API2"'), '元に戻る');
};

/** 開いている、要求の一覧のタブ。 */
const requirementTabs = () =>
  vscode.window.tabGroups.all
    .flatMap((g) => g.tabs)
    .filter(({ input }) => input?.viewType?.includes('drawml.requirements'));
const requirement = (id, number, name) =>
  `${id} [${name}] @requirement {\n  id: ${number}\n  text: x\n}\n`;

// @verifies SPEC-VSC-026
tests['SIT-38 要求の一覧を開いても何も書き換えず、書き間違いがあれば知らせる'] = async () => {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  const shown = [];
  const original = vscode.window.showErrorMessage;
  vscode.window.showErrorMessage = async (message) => void shown.push(message);
  try {
    const text = `${requirement('R1', 'REQ-1', 'Speed')}M [Motor] @block\n`;
    writeFileSync(path('list.drawml'), text);
    const doc = await open('list.drawml');
    await replace(doc, '@block\n', '@block\nM -satisfy-> R1\n');
    const edited = doc.getText();
    await vscode.commands.executeCommand('drawml.listRequirements');
    await until(() => requirementTabs().length === 1, '一覧が開く');
    assert.deepEqual(shown, []);
    // もう一度実行しても、増えない
    await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    await vscode.commands.executeCommand('drawml.listRequirements');
    assert.equal(requirementTabs().length, 1);
    assert.equal(doc.getText(), edited);
    assert.ok(doc.isDirty);
    assert.equal(read('list.drawml'), text);
    assert.ok(!existsSync(path('list.drawio')));

    await replace(doc, '-> R1', '-> zzz');
    await vscode.commands.executeCommand('drawml.listRequirements');
    assert.match(shown[0], /cannot be listed because the text has errors/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  } finally {
    vscode.window.showErrorMessage = original;
  }
};

// @verifies SPEC-VSC-020
tests['SIT-24 コマンドで矢印を引き直し、通知のボタンで元に戻せる'] = async () => {
  const reroute = () => vscode.commands.executeCommand('drawml.reroute');
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await vscode.commands.executeCommand('notifications.clearAll');
  writeFileSync(path('cross.drawio'), CROSSING);
  const text = 'a [a]\nb [b]\nwall [wall]\na -> b\n';
  writeFileSync(path('cross.drawml'), text);
  // テキストから。図は開いていなくてよい
  await open('cross.drawml');
  await reroute();
  assert.match(read('cross.drawio'), /<Array as="points">/);
  assert.equal(read('cross.drawml'), text);
  await undoByButton('cross.drawio', CROSSING);

  // 図から。保存前の図は、変えても保存しない
  const figure = await open('cross.drawio');
  await replace(figure, 'x="400"', 'x="420"');
  const mine = figure.getText();
  await reroute();
  assert.match(figure.getText(), /<Array as="points">/);
  assert.ok(figure.isDirty);
  assert.equal(read('cross.drawio'), CROSSING);
  // その後に変えていれば、戻さない
  await replace(figure, 'x="420"', 'x="440"');
  const later = figure.getText();
  assert.notEqual(later, mine);
  await pressButton();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(figure.getText(), later);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  await vscode.commands.executeCommand('notifications.clearAll');
};

// @verifies SPEC-DSL-025 SPEC-PAT-050 SPEC-PUL-022 SPEC-VSC-031
tests['SIT-49 色の名前が候補に出て、テキストの色は図に、図の色はテキストに入る'] = async () => {
  const labels = async (content) => {
    const doc = await vscode.workspace.openTextDocument({ language: 'drawml', content });
    const at = new vscode.Position(0, content.length);
    const command = 'vscode.executeCompletionItemProvider';
    const { items } = await vscode.commands.executeCommand(command, doc.uri, at);
    return items.map((i) => i.label);
  };
  const colors = await labels('a [A] @cylinder @fill(');
  for (const name of ['red', 'blue', 'gray']) assert.ok(colors.includes(name), name);
  assert.ok((await labels('a [A] @cyl')).includes('@fill'));
  const marks = (await labels('a [A] @cylinder @')).filter((l) => String(l).startsWith('@'));
  assert.deepEqual(marks.sort(), ['@collapsed', '@fill']);
  assert.ok(!(await labels('a [A] @collapsed @')).includes('@fill'));

  writeFileSync(path('color.drawml'), 'a [A]\nb [B]\n');
  const doc = await open('color.drawml');
  await replace(doc, 'a [A]', 'a [A] @fill(red)');
  await doc.save();
  await until(() => existsSync(path('color.drawio')), '図ができる');
  await until(() => read('color.drawio').includes('fillColor=#f8cecc'), '図が塗られる');
  const figure = await vscode.workspace.openTextDocument(path('color.drawio'));
  await replace(figure, 'fillColor=#f8cecc', 'fillColor=#0F62FE');
  await figure.save();
  await until(() => read('color.drawml') === 'a [A] @fill(#0f62fe)\nb [B]\n', '色の取り込み');
};

if (process.env.DRAWIO_EXTENSION) {
  // @verifies SPEC-VSC-004
  tests['SIT-05 Draw.io の画面を開いたままでも反映でき、書き戻されない'] = async () => {
    const figure = vscode.Uri.file(path('web-service.drawio'));
    await vscode.commands.executeCommand('vscode.openWith', figure, 'hediet.vscode-drawio-text');
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const text0 = await vscode.workspace.openTextDocument(path('web-service.drawml'));
    const doc = (await vscode.window.showTextDocument(text0, vscode.ViewColumn.Beside)).document;
    await screenshot('before.png');
    for (const [from, to] of [
      [/^client (\[.*\])/m.exec(doc.getText())[1], '[ブラウザー]'],
      ['[Email Service]', '[通知サービス]'],
    ]) {
      await replace(doc, from, to);
      const start = Date.now();
      await doc.save();
      const label = to.slice(1, -1);
      await until(() => read('web-service.drawio').includes(label), '反映');
      console.log(`    保存から反映まで ${Date.now() - start} ms`);
      await new Promise((r) => setTimeout(r, 3000)); // 画面側が書き戻さないかを見る
      assert.ok(read('web-service.drawio').includes(label));
    }
    // 図の側の変更。Draw.io の画面が開いていても、id の付け替えが書き戻されない
    const opened = await vscode.workspace.openTextDocument(figure);
    await replace(
      opened,
      '</root>',
      '<mxCell id="sXNEuXzzyyvOhFIzrWbD-20" value="Log Store" style="html=1;" parent="1" vertex="1"><mxGeometry x="40" y="300" width="120" height="60" as="geometry"/></mxCell></root>',
    );
    await opened.save();
    await until(() => read('web-service.drawml').includes('log_store [Log Store]'), '取り込み');
    await new Promise((r) => setTimeout(r, 3000));
    assert.match(read('web-service.drawio'), /id="log_store"/);
    assert.ok(!opened.isDirty);
    await screenshot('after.png');
    const text = await vscode.workspace.openTextDocument(figure);
    assert.match(text.getText(), /ブラウザー[\s\S]*通知サービス/);
    console.log(`    図の未保存の変更: ${text.isDirty}`);
    const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input?.viewType);
    assert.equal(tab?.input.viewType, 'hediet.vscode-drawio-text');
  };

  // @verifies SPEC-VSC-010
  tests['SIT-12 Draw.io の画面での編集をテキストで元に戻しても、画面に出て、後で消えない'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      writeFileSync(path('view.drawml'), 'a [Alpha]\nb [Beta]\n');
      const doc = await open('view.drawml');
      await replace(doc, 'b [Beta]\n', 'b [Beta]\nc [Gamma]\n');
      await doc.save();
      await until(() => existsSync(path('view.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('view.drawio'));
      const beside = vscode.ViewColumn.Beside;
      await vscode.commands.executeCommand(
        'vscode.openWith',
        uri,
        'hediet.vscode-drawio-text',
        beside,
      );
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      const saveFigure = async (isDone) => {
        await until(() => figure.isDirty, '画面での編集が図に入る');
        await figure.save();
        await until(() => isDone(doc.getText()) && !doc.isDirty, 'テキストへの取り込み');
      };

      // 画面で消したものを、同じ名前で足し直す
      await screen.click(await screen.find('Beta'));
      await screen.key('Delete', 46);
      await saveFigure((text) => !text.includes('Beta'));
      await replace(doc, 'a [Alpha]\n', 'a [Alpha]\nb [Beta]\n');
      await doc.save();
      await until(() => screen.find('Beta'), '足し直した図形が画面に出る');

      // 画面で変えたラベルを、元に戻す
      await screen.click(await screen.find('Alpha'), 2);
      await screen.type('Omega');
      await screen.click({ x: 5, y: 400 });
      await screen.click(await screen.find('Gamma'));
      await saveFigure((text) => text.includes('[Omega]'));
      await replace(doc, '[Omega]', '[Alpha]');
      await doc.save();
      await until(() => screen.find('Alpha'), '戻したラベルが画面に出る');

      // その後に画面で動かして保存しても、残っている
      await screen.click(await screen.find('Gamma'));
      const before = read('view.drawio');
      await screen.key('ArrowDown', 40);
      await until(() => figure.isDirty, '画面での移動が図に入る');
      await figure.save();
      await new Promise((r) => setTimeout(r, 1500));
      assert.notEqual(read('view.drawio'), before);
      assert.equal(doc.getText(), 'a [Alpha]\nb [Beta]\nc [Gamma]\n');
      assert.match(read('view.drawio'), /Alpha[\s\S]*Beta|Beta[\s\S]*Alpha/);
      screen.close();
    };

  // @verifies SPEC-VSC-010 SPEC-PAT-022
  tests['SIT-14 id を変えた図形が、Draw.io の画面に残り、後で消えない'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    writeFileSync(
      path('ids.drawml'),
      'a [Alpha]\ngroup g [Area] {\n  b [Beta]\n}\na -> b : link\n',
    );
    const doc = await open('ids.drawml');
    await replace(doc, 'a [Alpha]\n', 'a [Alpha]\nc [Gamma]\n');
    await doc.save();
    await until(() => existsSync(path('ids.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('ids.drawio'));
    const beside = vscode.ViewColumn.Beside;
    await vscode.commands.executeCommand(
      'vscode.openWith',
      uri,
      'hediet.vscode-drawio-text',
      beside,
    );
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const figure = await vscode.workspace.openTextDocument(uri);
    const screen = await openedDrawio();
    const labels = ['Alpha', 'Beta', 'Gamma', 'Area', 'link'];
    const places = async () =>
      JSON.stringify(await Promise.all(labels.map((label) => screen.find(label))));
    const before = await places();
    assert.ok(!before.includes('null'), before);

    const text =
      'first [Alpha]\nc [Gamma]\ngroup area [Area] {\n  second [Beta]\n}\nfirst -> second : link\n';
    await replace(doc, doc.getText(), text);
    await doc.save();
    await until(() => read('ids.drawio').includes('id="second"'), '図の id が変わる');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await places(), before);
    await screen.click(await screen.find('Gamma'));
    await screen.key('ArrowDown', 40);
    await until(() => figure.isDirty, '画面での移動が図に入る');
    await figure.save();
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(doc.getText(), text);
    assert.doesNotMatch(read('ids.drawio'), /"(a|b|g)"/);
    screen.close();
  };

  // @verifies SPEC-PAT-023 SPEC-PAT-024
  tests['SIT-16 要求と提供をテキストで入れ替えると、Draw.io の画面にも出て、後で消えない'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      const head = 'a [Alpha]\nb [Beta]\nc [Gamma]\n';
      writeFileSync(path('iface.drawml'), head);
      const doc = await open('iface.drawml');
      await replace(doc, 'c [Gamma]\n', 'c [Gamma]\na -(o- b : IFoo\n');
      await doc.save();
      await until(() => existsSync(path('iface.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('iface.drawio'));
      const beside = vscode.ViewColumn.Beside;
      await vscode.commands.executeCommand(
        'vscode.openWith',
        uri,
        'hediet.vscode-drawio-text',
        beside,
      );
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      const places = async () =>
        JSON.stringify(
          await Promise.all(['Alpha', 'Beta', 'Gamma', 'IFoo'].map((label) => screen.find(label))),
        );
      const before = await places();
      assert.ok(!before.includes('null'), before);

      const text = `${head}a -o)- b : IFoo\n`;
      await replace(doc, doc.getText(), text);
      await doc.save();
      const provides = /source="a"[^>]*endArrow=oval|endArrow=oval[^>]*source="a"/;
      await until(() => provides.test(read('iface.drawio')), '図で入れ替わる');
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(await places(), before);
      // 画面で別の図形を動かして保存しても、入れ替わったまま
      await screen.click(await screen.find('Gamma'));
      await screen.key('ArrowDown', 40);
      await until(() => figure.isDirty, '画面での移動が図に入る');
      await figure.save();
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(doc.getText(), text);
      assert.match(read('iface.drawio'), provides);
      screen.close();
    };

  // @verifies SPEC-VSC-017 SPEC-VSC-018
  tests['SIT-22 テキストと Draw.io の画面で、選んでいるところが連動する'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const text = '=== P1\na [Alpha]\nb [Beta]\na -> b : link\n\n=== P2\na [Other]\n';
    writeFileSync(path('both.drawml'), text);
    const doc = await open('both.drawml');
    const editor = vscode.window.activeTextEditor;
    await replace(doc, '[Other]\n', '[Other]\n\n');
    await doc.save();
    await until(() => existsSync(path('both.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('both.drawio'));
    const beside = vscode.ViewColumn.Beside;
    await vscode.commands.executeCommand(
      'vscode.openWith',
      uri,
      'hediet.vscode-drawio-text',
      beside,
    );
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const figure = await vscode.workspace.openTextDocument(uri);
    const saved = read('both.drawio');
    const screen = await openedDrawio();
    const page = await connect((t) => t.type === 'page' && t.url.includes('workbench'));
    const evaluate = async (expression) =>
      (await page.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    // 印の色の線の数。図形も矢印も、縁取りが 1 つ付く
    const marks = async () => (await screen.count('#ff8800')) ?? -1;
    const marked = async (n) => {
      let now;
      for (let i = 0; i < 60; i++) {
        now = await marks();
        if (now === n) return;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail(`印の数が ${n} にならない: ${now}`);
    };
    await vscode.window.showTextDocument(doc, editor.viewColumn);
    const text1 = vscode.window.activeTextEditor;
    const select = (...range) => {
      text1.selection = new vscode.Selection(...range);
    };
    select(1, 0, 1, 0);
    await marked(1);
    select(1, 0, 3, 5);
    await marked(3);
    await screenshot('link-text.png');
    select(6, 0, 6, 0); // 別のページの、同じ id
    await marked(0);
    assert.equal(vscode.window.activeTextEditor, text1);

    // 書いている間に図が変わっても、付け直す
    select(2, 0, 2, 0);
    await marked(1);
    await replace(doc, '[Beta]', '[Beta2]');
    await doc.save();
    await until(() => read('both.drawio').includes('Beta2'), '反映');
    await new Promise((r) => setTimeout(r, 1500));
    await marked(1);

    const lit = () =>
      evaluate(
        `[...document.querySelectorAll('.view-overlays .cdr')].filter((e) => /\\bced-/.test(e.className)).length`,
      );
    const before = await lit();
    await screen.click(await screen.find('Alpha'));
    await until(async () => (await lit()) === before + 1, 'テキストの行が目立つ');
    await marked(0);
    await screenshot('link-diagram.png');
    assert.equal(text1.selection.active.line, 2);
    assert.ok(!doc.isDirty && !figure.isDirty);
    assert.equal(read('both.drawio'), saved.replace('Beta', 'Beta2'));
    page.close();
    screen.close();
  };

  // @verifies SPEC-VSC-020
  tests['SIT-25 引き直した矢印が、開いている Draw.io の画面に出て、元に戻すと戻る'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    writeFileSync(path('live.drawio'), CROSSING);
    const uri = vscode.Uri.file(path('live.drawio'));
    await vscode.commands.executeCommand('vscode.openWith', uri, 'hediet.vscode-drawio-text');
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    const line = () => screen.pathsOf('#ff00aa');
    const before = await line();
    assert.notEqual(before, '');
    await vscode.commands.executeCommand('drawml.reroute');
    await until(async () => (await line()) !== before, '画面の線が変わる');
    await screenshot('reroute.png');
    await new Promise((r) => setTimeout(r, 1500));
    // 画面が図を書き戻していない
    const written = read('live.drawio');
    assert.match(written, /<Array as="points">/);
    await pressButton();
    await until(async () => (await line()) === before, '画面の線が元に戻る');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(read('live.drawio'), CROSSING);
    await vscode.commands.executeCommand('notifications.clearAll');
    screen.close();
  };

  // @verifies SPEC-PAT-035 SPEC-PUL-015
  tests['SIT-26 テキストで書いた表を Draw.io で開き、画面で変えた列がテキストに戻る'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const table = 'Order [Order] @table {\n  PK id\n  FK1 customer_id\n  # note\n  total\n}\n';
      writeFileSync(path('table.drawml'), table);
      const doc = await open('table.drawml');
      await replace(doc, '}\n', '}\nUser [User] @table {\n  PK uid\n}\n\nUser 1--0..* Order\n');
      await doc.save();
      await until(() => existsSync(path('table.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('table.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      const saveFigure = async (isDone) => {
        await until(() => figure.isDirty, '画面での編集が図に入る');
        await figure.save();
        await until(() => isDone(doc.getText()) && !doc.isDirty, 'テキストへの取り込み');
      };

      // 列の名前を変える。表・行・欄の順に選んでから書き換える
      const name = await screen.find('customer_id');
      for (let i = 0; i < 3; i++) await screen.click(name);
      await screen.click(name, 2);
      await screen.type('buyer_id');
      await screen.click({ x: 5, y: 400 });
      await screen.click(await screen.find('uid'));
      await saveFigure((text) => text.includes('  FK1 buyer_id\n  # note\n'));

      // テキストで足した列が画面に出る
      await replace(doc, '  total\n', '  total\n  memo\n');
      await doc.save();
      await until(() => screen.find('memo'), '足した列が画面に出る');
      await screenshot('table.png');

      // 画面で動かして保存しても、形が崩れず、テキストも変わらない
      const text = doc.getText();
      await screen.click(await screen.find('Order'));
      await screen.key('ArrowDown', 40);
      await until(() => figure.isDirty, '画面での移動が図に入る');
      // Draw.io は図形と属性を書く順が違い、0 を省く
      const rows = () =>
        [...read('table.drawio').matchAll(/<mxGeometry[^>]*>/g)]
          .map(([tag]) =>
            ['x', 'y', 'width', 'height'].map((k) =>
              Number(new RegExp(` ${k}="([^"]*)"`).exec(tag)?.[1] ?? 0),
            ),
          )
          .filter((r) => r[3] === 30)
          .map(String)
          .sort();
      const before = rows();
      await figure.save();
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(doc.getText(), text);
      assert.deepEqual(rows(), before);
      assert.match(text, /^User 1--0\.\.\* Order$/m);
      screen.close();
    };

  // @verifies SPEC-PAT-036 SPEC-PUL-016
  tests['SIT-27 テキストで書いた端のラベルが Draw.io に出て、画面で変えるとテキストに戻る'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const text = 'Company [Company]\nPerson [Person]\nPet [Pet]\n\nCompany -> Person : hires\n';
      writeFileSync(path('ends.drawml'), text);
      const doc = await open('ends.drawml');
      await replace(doc, ' -> Person : hires', ' "boss" -> "staff" Person : hires');
      await replace(doc, ': hires\n', ': hires\nPerson "pet owner" 1--0..* "pets" Pet\n');
      await doc.save();
      await until(() => existsSync(path('ends.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('ends.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      for (const label of ['boss', 'staff', 'pet owner', 'pets']) {
        assert.ok(await screen.find(label), label);
      }
      await screenshot('ends.png');

      await screen.click(await screen.find('pet owner'), 2);
      await screen.type('keeper');
      await screen.click(await screen.find('Company'));
      await until(() => figure.isDirty, '画面での編集が図に入る');
      await figure.save();
      const line = 'Person "keeper" 1--0..* "pets" Pet\n';
      await until(() => doc.getText().includes(line) && !doc.isDirty, 'テキストへの取り込み');
      assert.match(doc.getText(), /^Company "boss" -> "staff" Person : hires$/m);
      screen.close();
    };

  // @verifies SPEC-EXT-020 SPEC-PAT-044 SPEC-PAT-045 SPEC-PUL-018
  tests[
    'SIT-42 つながっていない線をテキストでつなぐと Draw.io に出て、図で図形だけを消すと ? になる'
  ] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    const text = 'note [Note] @note\nidle [Idle]\nbusy [Busy]\n\nidle -> busy : go\n';
    writeFileSync(path('loose.drawml'), text);
    const doc = await open('loose.drawml');
    await replace(doc, ': go\n', ': go\nnote --- ?\n? -> idle : order\n');
    await doc.save();
    await until(() => existsSync(path('loose.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('loose.drawio'));
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const figure = await vscode.workspace.openTextDocument(uri);
    const screen = await openedDrawio();
    await screenshot('loose-1.png');

    await replace(doc, 'note --- ?', 'note --- idle');
    await doc.save();
    const attached = /source="note"[^>]*target="idle"/;
    await until(() => attached.test(read('loose.drawio')), '図でつながる');
    await new Promise((r) => setTimeout(r, 2000)); // 画面への反映を待つ
    await screenshot('loose-2.png');

    await screen.click(await screen.find('Busy'));
    await screen.key('Delete', 46);
    await until(() => figure.isDirty, '画面での編集が図に入る');
    await figure.save();
    await until(() => !doc.getText().includes('busy') && !doc.isDirty, 'テキストへの取り込み');
    assert.match(doc.getText(), /^idle -> \? : go$/m);
    assert.match(doc.getText(), /^note --- idle$/m);
    assert.match(read('loose.drawio'), attached);
    await screenshot('loose-3.png');
    screen.close();
  };

  // @verifies SPEC-PAT-048 SPEC-EXT-021 SPEC-PUL-020
  tests['SIT-44 テキストで折りたたんだ図形を Draw.io の ⊞ で開くと、テキストの印も消える'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const text = [
        ...['root [Root] @rounded @collapsed', 'leaf [Leaf] @rounded', ''],
        ...['group box [Box] {', '  inner [Inner]', '}', '', 'root -> leaf', ''],
      ].join('\n');
      writeFileSync(path('fold.drawml'), 'root [Root]\n');
      const doc = await open('fold.drawml');
      await replace(doc, 'root [Root]\n', text);
      await doc.save();
      await until(() => existsSync(path('fold.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('fold.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      await screenshot('fold-1.png');
      assert.ok(await screen.find('Root'));
      assert.equal(await screen.find('Leaf'), null);
      assert.ok(await screen.find('Inner'));

      // ⊞ は、図形の左上に出る絵。グループの ⊟ より先に描かれる
      await screen.click(await screen.find('', 'svg image'));
      await until(() => screen.find('Leaf'), '開いて、先の図形が出る');
      await until(() => figure.isDirty, '画面での編集が図に入る');
      await figure.save();
      const opened = text.replace(' @collapsed', '');
      await until(() => doc.getText() === opened && !doc.isDirty, 'テキストへの取り込み');
      await screenshot('fold-2.png');

      await replace(doc, 'group box [Box] {', 'group box [Box] @collapsed {');
      await doc.save();
      await until(async () => !(await screen.find('Inner')), 'グループが畳まれる');
      assert.ok(await screen.find('Box'));
      await screenshot('fold-3.png');
      screen.close();
    };

  // @verifies SPEC-DSL-025 SPEC-PAT-050
  tests['SIT-50 10 個のうち 3 つをテキストで塗り分けると、開いている Draw.io の画面にも出る'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const text = [
        ...['client [ブラウザー]', '', 'group aws [社内] {', '  web [Web] @rounded'],
        ...['  api [API] @rounded', '  worker [集計]', '  db [注文] @cylinder'],
        ...['  cache [キャッシュ] @cylinder', '}', '', 'group out [社外] {', '  pay [決済]'],
        ...['  mail [メール配信]', '}', '', 'client -> web', 'web -> api', 'api -> db'],
        ...['api -> cache', 'api -> pay', 'worker -> db', 'worker -> mail', ''],
      ].join('\n');
      writeFileSync(path('paint.drawml'), 'client [ブラウザー]\n');
      const doc = await open('paint.drawml');
      await replace(doc, 'client [ブラウザー]\n', text);
      await doc.save();
      await until(() => existsSync(path('paint.drawio')), '図ができる');
      const uri = vscode.Uri.file(path('paint.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const screen = await openedDrawio();
      const [red, gray] = ['#b85450', '#666666'];
      assert.equal(await screen.count(red), 0);
      await replace(doc, '[API] @rounded', '[API] @rounded @fill(red)');
      await replace(doc, '[キャッシュ] @cylinder', '[キャッシュ] @cylinder @fill(red)');
      await replace(doc, 'group out [社外] {', 'group out [社外] @fill(gray) {');
      await doc.save();
      await untilAsync(async () => (await screen.count(red)) >= 2, '画面が赤く塗られる');
      assert.ok((await screen.count(gray)) >= 1);
      await screenshot('paint-1.png');
      await replace(doc, ' @fill(red)', '');
      await doc.save();
      await untilAsync(async () => (await screen.count(red)) === 1, '消した色が画面からも消える');
      screen.close();
    };

  // @verifies SPEC-DSL-022 SPEC-PAT-046 SPEC-PAT-047 SPEC-VSC-028
  tests['SIT-43 Draw.io の抵抗とコンデンサーを見本にした部品が画面に出て、@like は消える'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const look =
        'pointerEvents=1;verticalLabelPosition=bottom;align=center;html=1;verticalAlign=top;';
      const parts = [
        ['r1', 'resistors.resistor_1', 40, 100, 20],
        ['c1', 'capacitors.capacitor_1', 220, 100, 60],
      ].map(
        ([id, shape, x, width, height]) =>
          `<mxCell id="${id}" value="${id.toUpperCase()}" style="${look}shape=mxgraph.electrical.${shape};" vertex="1" parent="1"><mxGeometry x="${x}" y="80" width="${width}" height="${height}" as="geometry" /></mxCell>`,
      );
      writeFileSync(
        path('circuit.drawio'),
        `<mxfile><diagram name="Page-1" id="p"><mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${parts.join('')}</root></mxGraphModel></diagram></mxfile>`,
      );
      writeFileSync(path('circuit.drawml'), 'r1 [R1]\nc1 [C1]\n');
      const doc = await open('circuit.drawml');
      const uri = vscode.Uri.file(path('circuit.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const screen = await openedDrawio();

      const added = 'r2 [R2] @like(r1)\nc2 [C2] @like(c1)\nr1 -- c1\nc1 -- r2\nr2 -- c2\n';
      await replace(doc, 'c1 [C1]\n', `c1 [C1]\n${added}`);
      const command = 'vscode.executeCompletionItemProvider';
      const at = new vscode.Position(2, 'r2 [R2] @like('.length);
      const { items } = await vscode.commands.executeCommand(command, doc.uri, at, '(');
      const ids = items.filter((i) => i.label.description !== undefined).map((i) => i.label.label);
      assert.deepEqual(ids, ['r1', 'c1', 'c2']);

      await doc.save();
      const [r, c] = ['@electrical.resistor_1', '@electrical.capacitor_1'];
      const named = added.replace('@like(r1)', r).replace('@like(c1)', c);
      const settled = `r1 [R1]  ${r}\nc1 [C1]  ${c}\n${named}`;
      await until(() => doc.getText() === settled && !doc.isDirty, '@like が消える');
      const styles = [...read('circuit.drawio').matchAll(/style="[^"]*electrical[^"]*"/g)];
      assert.equal(styles.length, 4);
      assert.equal(new Set(styles.map(String)).size, 2);
      await new Promise((r) => setTimeout(r, 2000)); // 画面への反映を待つ
      await screen.find('R2');
      await screenshot('like.png');
      screen.close();
    };

  // @verifies SPEC-DSL-024 SPEC-EXT-022 SPEC-PAT-049 SPEC-PUL-021 SPEC-VSC-029 SPEC-VSC-030
  tests['SIT-45 列を書いた矢印が Draw.io の画面で行につながり、図で変えた列名が矢印の行に戻る'] =
    async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      const tables = [
        ...['users [Users]  @table {', '  PK id', '  name', '}'],
        ...['shops [Shops]  @table {', '  PK id', '  city', '}'],
        ...['orders [Orders]  @table {', '  PK id', '  FK1 user_id', '  FK2 shop_id'],
        ...['  FK3 agent_id', '}', ''],
      ].join('\n');
      writeFileSync(path('columns.drawml'), tables);
      const doc = await open('columns.drawml');
      const edges = [
        ...['orders.user_id 0..*--1 users.id : buys', 'orders.shop_id 0..*--1 shops.id'],
        ...['orders.agent_id 0..*--0..1 users.id : helps', ''],
      ].join('\n');
      await replace(doc, '  FK3 agent_id\n}\n', `  FK3 agent_id\n}\n\n${edges}`);
      const line = doc.getText().split('\n').indexOf(edges.split('\n')[0]);
      const at = new vscode.Position(line, 'orders.'.length);
      const run = (command, ...args) =>
        vscode.commands.executeCommand(`vscode.${command}`, doc.uri, at, ...args);
      const { items } = await run('executeCompletionItemProvider', '.');
      const names = items.filter((i) => i.kind === vscode.CompletionItemKind.Field);
      assert.deepEqual(
        names.map((i) => i.label.label),
        ['id', 'user_id', 'shop_id', 'agent_id'],
      );
      const [definition] = await run('executeDefinitionProvider');
      assert.equal(doc.lineAt(definition.range.start.line).text, '  FK1 user_id');
      await vscode.workspace.applyEdit(await run('executeDocumentRenameProvider', 'buyer_id'));
      const text = `${tables}\n${edges}`.replaceAll('user_id', 'buyer_id');
      assert.equal(doc.getText(), text);
      await doc.save();
      await until(() => existsSync(path('columns.drawio')), '図ができる');

      const uri = vscode.Uri.file(path('columns.drawio'));
      const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
      await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      const figure = await vscode.workspace.openTextDocument(uri);
      const screen = await openedDrawio();
      await screenshot('columns.png');
      await screen.click(await screen.find('shop_id'), 2);
      await screen.type('store_id');
      await screen.click(await screen.find('Orders'));
      await until(() => figure.isDirty, '画面での編集が図に入る');
      await figure.save();
      const next = text.replaceAll('shop_id', 'store_id');
      await until(() => doc.getText() === next && !doc.isDirty, 'テキストへの取り込み');
      screen.close();
    };

  // @verifies SPEC-DSL-027 SPEC-EXT-026 SPEC-PAT-053
  tests[
    'SIT-51 型と説明の欄がある表に列を足すと Draw.io でもそろい、画面で直した欄がテキストに戻る'
  ] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    const text = [
      ...['users [ユーザー]  @table {', '  PK id | int | 番号', '  name  | text | 氏名', '}'],
      ...['shops [店]  @table {', '  PK id | int | 番号', '  city  | text | 市区町村', '}'],
      ...['orders [注文]  @table {', '  PK id       | int | 注文番号'],
      ...['  FK1 user_id | int | 注文した人', '}', '', 'orders.user_id 0..*--1 users.id', ''],
    ].join('\n');
    writeFileSync(path('cells.drawml'), 'users [ユーザー]\n');
    const doc = await open('cells.drawml');
    await replace(doc, 'users [ユーザー]\n', text);
    await doc.save();
    await until(() => existsSync(path('cells.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('cells.drawio'));
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const figure = await vscode.workspace.openTextDocument(uri);
    const screen = await openedDrawio();
    await replace(doc, '注文した人\n', '注文した人\n  FK2 shop_id | int | 買った店\n  memo\n');
    await replace(doc, '}\n\norders', '}\n\norders.shop_id 0..*--1 shops.id\norders');
    await doc.save();
    await untilAsync(() => screen.find('買った店'), '足した列が画面に出る');
    // 欄の左右の並びは、上の行と同じ
    const [above, added] = [await screen.find('注文した人'), await screen.find('買った店')];
    assert.ok(added.y > above.y);
    await screenshot('cells.png');
    const sizes = (xml) => xml.match(/<mxGeometry[^>]*(width|height)[^>]*>/g).sort();
    const before = sizes(figure.getText());
    await screen.click(added, 2);
    await screen.type('注文先');
    await screen.click(await screen.find('注文'));
    await until(() => figure.isDirty, '画面での編集が図に入る');
    await figure.save();
    const next = doc.getText().replace('買った店', '注文先');
    await until(() => doc.getText() === next && !doc.isDirty, 'テキストへの取り込み');
    // Draw.io が並べ直しても、欄の大きさは変わらない
    const parts = (list) =>
      list
        .map((g) =>
          ['x', 'y', 'width', 'height']
            .map((k) => new RegExp(`\\b${k}="([^"]*)"`).exec(g)?.[1] ?? '0')
            .join(),
        )
        .sort();
    assert.deepEqual(parts(sizes(figure.getText())), parts(before));
    screen.close();
  };

  // @verifies SPEC-PAT-037 SPEC-EXT-018
  tests['SIT-29 テキストだけで書いた状態遷移図が Draw.io に出て、図での編集が戻る'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    const text = [
      ...['begin [Begin]  @start', 'idle [Idle]  @rounded', 'run [Running]  @rounded'],
      ...['done [Done]  @end', 'pack [Package]  @package', 'part [Component]  @component'],
      ...['sub [Subprocess]  @subprocess', 'data [Input]  @parallelogram', ''],
      ...['begin -> idle', 'idle -> run : start', 'run -> idle : pause', 'run -> done : finish'],
      ...['pack -> part', 'data -> sub', ''],
    ].join('\n');
    writeFileSync(path('state.drawml'), 'begin [Begin]\n');
    const doc = await open('state.drawml');
    await replace(doc, 'begin [Begin]\n', text);
    await doc.save();
    await until(() => existsSync(path('state.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('state.drawio'));
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const figure = await vscode.workspace.openTextDocument(uri);
    const screen = await openedDrawio();
    await screenshot('state.png');
    await screen.click(await screen.find('Subprocess'), 2);
    await screen.type('Billing');
    await screen.click(await screen.find('Package'));
    await until(() => figure.isDirty, '画面での編集が図に入る');
    await figure.save();
    const next = text.replace('Subprocess', 'Billing');
    await until(() => doc.getText() === next && !doc.isDirty, 'テキストへの取り込み');
    screen.close();
  };

  // @verifies SPEC-PAT-038
  tests['SIT-30 行き来する矢印の文字が、Draw.io で両方とも読める'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const text = [
      ...['begin []  @start', 'idle [Idle]  @rounded', 'run [Running]  @rounded', 'done []  @end'],
      ...[
        '',
        'begin -> idle',
        'idle -> run : begins',
        'run -> idle : pauses',
        'run -> done : ends',
      ],
    ].join('\n');
    writeFileSync(path('both-ways.drawml'), text);
    await open('both-ways.drawml');
    await vscode.commands.executeCommand('drawml.openDiagram');
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    await screenshot('both-ways.png');
    const [there, back] = [await screen.find('begins'), await screen.find('pauses')];
    // 図形の間隔（220）から、画面の表示の倍率を求める
    const zoom = ((await screen.find('Running')).x - (await screen.find('Idle')).x) / 220;
    assert.equal(Math.round((back.y - there.y) / zoom), 30);
    screen.close();
  };

  // @verifies SPEC-PAT-039 SPEC-VSC-022
  tests['SIT-32 Draw.io の画面を開いたままでも下の図形がよけ、元に戻せる'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    const text =
      'order [Order] @class {\n  + id: int\n}\nitem [Item]\nshop [Shop]\n\nshop -> item\n';
    writeFileSync(path('live-room.drawml'), 'order [Order]\n');
    const doc = await open('live-room.drawml');
    await replace(doc, 'order [Order]\n', text);
    await doc.save();
    await until(() => existsSync(path('live-room.drawio')), '図ができる');
    const figure = await vscode.workspace.openTextDocument(path('live-room.drawio'));
    const placed = /(id="(\w+)" value="\w+"[^>]*><mxGeometry[^>]*?) x="\d+" y="\d+"/g;
    const spots = { order: [40, 40], item: [40, 110], shop: [400, 110] };
    const source = figure.getText();
    const moved = source.replace(placed, (all, head, id) =>
      spots[id] ? `${head} x="${spots[id][0]}" y="${spots[id][1]}"` : all,
    );
    await replace(figure, source, moved);
    await figure.save();
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', figure.uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    const apart = async () => {
      const [item, shop] = [await screen.find('Item'), await screen.find('Shop')];
      return item.y - shop.y;
    };
    assert.ok(Math.abs(await apart()) < 1);
    await replace(doc, '  + id: int\n', '  + id: int\n  + total: int\n  + note: String\n');
    await doc.save();
    await untilAsync(async () => (await apart()) > 5, '画面でも下によける');
    await screenshot('room.png');
    const pushed = figure.getText();
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(figure.getText(), pushed, '画面が図を書き戻さない');
    await pressButton();
    await untilAsync(async () => Math.abs(await apart()) < 1, '画面でも元に戻る');
    screen.close();
  };

  // @verifies SPEC-VSC-023 SPEC-PAT-040
  tests['SIT-34 Draw.io で見ているページが画面の中で並び、書き戻されない'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    const { figure, pages } = await untidy('live-tidy');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const type = 'hediet.vscode-drawio-text';
    await vscode.commands.executeCommand('vscode.openWith', figure.uri, type);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    await screen.click(await screen.find('Second', 'div, a, span, td'));
    await untilAsync(() => screen.find('Dog'), '2 ページ目が出る');
    const isLevel = async () => {
      const [cat, dog] = [await screen.find('Cat'), await screen.find('Dog')];
      return Math.abs(cat.y - dog.y) < 1;
    };
    assert.ok(!(await isLevel()));
    // Draw.io は、ページを切り替えると自分の書き方で書き直すので、その後の内容と比べる
    await new Promise((r) => setTimeout(r, 1000));
    const [messy, old] = [figure.getText(), pages()];
    await vscode.commands.executeCommand('drawml.rearrange');
    await untilAsync(isLevel, '画面でも横に並ぶ');
    await screenshot('tidy.png');
    const after = pages();
    assert.equal(after[0], old[0]);
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(pages(), after, '画面が図を書き戻さない');
    await pressButton();
    await untilAsync(async () => !(await isLevel()), '画面でも元に戻る');
    await until(() => figure.getText() === messy, '図も元に戻る');
    screen.close();
  };

  // @verifies SPEC-PAT-041
  tests['SIT-35 ラベルを変えても、一部だけの太字や色が Draw.io の画面に残る'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('notifications.clearAll');
    writeFileSync(path('rich.drawml'), 'a [A]\n');
    const doc = await open('rich.drawml');
    await replace(doc, 'a [A]', 'a [Order due today]');
    await doc.save();
    await until(() => existsSync(path('rich.drawio')), '図ができる');
    const figure = await vscode.workspace.openTextDocument(path('rich.drawio'));
    const label = (due) =>
      `&lt;b&gt;Order&lt;/b&gt; due &lt;font color=&quot;#ff0000&quot;&gt;${due}&lt;/font&gt;`;
    await replace(figure, 'Order due today', label('today'));
    await figure.save();
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', figure.uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    assert.ok(await screen.find('today', 'svg font'));
    await replace(doc, 'Order due today', 'Order is due tomorrow');
    await doc.save();
    await untilAsync(() => screen.find('tomorrow', 'svg font'), '新しい文字に色が続く');
    assert.ok(await screen.find('Order', 'svg b'));
    await screenshot('rich.png');
    await new Promise((r) => setTimeout(r, 1500));
    assert.ok(figure.getText().includes(label('tomorrow').replace(' due', ' is due')));
    assert.equal(doc.getText(), 'a [Order is due tomorrow]\n');
    screen.close();
  };

  // @verifies SPEC-VSC-024 SPEC-PAT-042
  tests['SIT-37 まとめて名前とラベルを変えても、Draw.io の画面で図形が動かない'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    writeFileSync(path('names.drawml'), 'a [A]\n');
    const doc = await open('names.drawml');
    await replace(doc, 'a [A]\n', 'a [Aaa]\nb [Bbb]\nc [Ccc]\na -> b\nb -> c\n');
    await doc.save();
    await until(() => existsSync(path('names.drawio')), '図ができる');
    const figure = await vscode.workspace.openTextDocument(path('names.drawio'));
    const source = figure.getText();
    await replace(figure, source, source.replace('x="40" y="40"', 'x="100" y="250"'));
    await figure.save();
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', figure.uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    const places = async (labels) =>
      Promise.all(
        labels.map(async (label) => {
          const at = await screen.find(label);
          return at && [Math.round(at.x), Math.round(at.y)];
        }),
      );
    const old = await places(['Aaa', 'Bbb', 'Ccc']);
    assert.ok(old.every(Boolean));
    const [names, labels] = [
      ['web', 'orders', 'db'],
      ['Xxx', 'Yyy', 'Zzz'],
    ];
    for (const [i, name] of names.entries()) await renameAt(doc, i, 0, name);
    for (const [i, was] of ['Aaa', 'Bbb', 'Ccc'].entries()) await replace(doc, was, labels[i]);
    await doc.save();
    await untilAsync(() => screen.find('Zzz'), '画面に新しいラベルが出る');
    assert.deepEqual(await places(labels), old);
    await screenshot('names.png');
    const written = figure.getText();
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(figure.getText(), written, '画面が図を書き戻さない');
    for (const name of names) assert.ok(written.includes(`id="${name}"`));
    assert.ok(!written.includes('id="a"'));
    screen.close();
  };

  // @verifies SPEC-VSC-026
  tests['SIT-39 一覧で選んだ要求の行に移り、線を足して実行し直すと新しくなる'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const names = Array.from({ length: 10 }, (_, i) => `Req${i}`);
    const text = [
      ...names.map((name, i) => requirement(`R${i}`, `REQ-${i}`, name)),
      'T [Test] @testCase\nM [Motor] @block\n',
      ...names.map((_, i) => `M -satisfy-> R${i}\n${i === 7 ? '' : `T -verify-> R${i}\n`}`),
    ].join('');
    writeFileSync(path('trace.drawml'), text);
    const doc = await open('trace.drawml');
    await vscode.commands.executeCommand('drawml.listRequirements');
    await until(() => requirementTabs().length === 1, '一覧が開く');
    await new Promise((r) => setTimeout(r, 1500)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    await untilAsync(() => screen.find('None', 'td'), '試験のない要求が分かる');
    await screenshot('requirements.png');
    await screen.click(await screen.find('REQ-7', 'button'));
    const line = doc.getText().split('\n').indexOf('R7 [Req7] @requirement {');
    const editor = () => vscode.window.activeTextEditor;
    await until(
      () => editor()?.document === doc && editor().selection.active.line === line,
      '移る',
    );
    assert.equal(editor().viewColumn, vscode.ViewColumn.One);
    await replace(doc, 'M -satisfy-> R7\n', 'M -satisfy-> R7\nT -verify-> R7\n');
    await vscode.commands.executeCommand('drawml.listRequirements');
    await untilAsync(async () => !(await screen.find('None', 'td')), '一覧が新しくなる');
    assert.ok(await screen.find('REQ-7', 'button'));
    assert.ok(doc.isDirty);
    screen.close();
    await vscode.commands.executeCommand('workbench.action.files.revert');
  };

  // @verifies SPEC-PAT-043 SPEC-EXT-019
  tests['SIT-40 Draw.io でパッケージの中に図形が収まり、外枠を動かすと一緒に動く'] = async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const text = [
      'group sales [Sales] @package {\n  Order [Order]\n  Item [Item]\n}\n',
      'group stock [Stock management] @package {\n  Product [Product]\n}\n',
      '\nOrder -> Item\nItem -> Product\n',
    ].join('');
    writeFileSync(path('package.drawml'), 'a [A]\n');
    const doc = await open('package.drawml');
    await replace(doc, 'a [A]\n', text);
    await doc.save();
    await until(() => existsSync(path('package.drawio')), '図ができる');
    const uri = vscode.Uri.file(path('package.drawio'));
    const [type, beside] = ['hediet.vscode-drawio-text', vscode.ViewColumn.Beside];
    await vscode.commands.executeCommand('vscode.openWith', uri, type, beside);
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const screen = await openedDrawio();
    const at = (label) => screen.find(label);
    const [tab, order, item] = [await at('Sales'), await at('Order'), await at('Item')];
    assert.ok(tab && order && item);
    assert.ok(tab.y < order.y - 20 && tab.y < item.y - 20, '名前と中身が重ならない');
    await screenshot('package.png');

    const figure = await vscode.workspace.openTextDocument(uri);
    const parentOf = (id) =>
      new RegExp(`<mxCell id="${id}"[^>]*? parent="([^"]+)"`).exec(figure.getText())?.[1];
    await screen.click(tab);
    for (let i = 0; i < 8; i++) await screen.key('ArrowDown', 40);
    await until(() => figure.isDirty, '画面での移動が図に入る');
    const moved = [await at('Sales'), await at('Order'), await at('Item')];
    const shift = moved[0].y - tab.y;
    assert.ok(shift > 1, `${shift}`);
    for (const [was, now] of [
      [order, moved[1]],
      [item, moved[2]],
    ]) {
      assert.ok(Math.abs(now.y - was.y - shift) < 1, '中の図形も同じだけ動く');
    }
    assert.deepEqual([parentOf('Order'), parentOf('Item')], ['sales', 'sales']);
    await figure.save();
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(doc.getText(), text);
    screen.close();
  };

  // DRAWIO_APP に Draw.io のアプリの場所を渡したときだけ、本物で絵を描き直す
  if (process.env.DRAWIO_APP) {
    const tabOf = (uri) =>
      vscode.window.tabGroups.all
        .flatMap((g) => g.tabs)
        .find((t) => t.input?.uri?.toString() === uri.toString());
    const start = async (name, raw, type) => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('notifications.clearAll');
      await setApp(process.env.DRAWIO_APP);
      writeFileSync(path(name), raw);
      const uri = vscode.Uri.file(path(name));
      await vscode.commands.executeCommand('drawml.extract', uri);
      const text = name.replace(/\.drawio\..*/, '.drawml');
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      const doc = await open(text);
      const beside = vscode.ViewColumn.Beside;
      await vscode.commands.executeCommand('vscode.openWith', uri, type, {
        viewColumn: beside,
        preserveFocus: true,
      });
      await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
      return { doc, uri };
    };
    /** 描き直しには数秒かかる。 */
    const settle = async (check, what) => {
      for (let i = 0; i < 4; i++) {
        if (await check()) return;
        await until(check, what).catch(() => {});
      }
      assert.ok(await check(), what);
    };

    // @verifies SPEC-PIC-001 SPEC-PIC-002 SPEC-PIC-003
    tests[
      'SIT-47 SVG の図をテキストで直すと、データ・絵・Draw.io の画面がそろい、画面での編集も入る'
    ] = async () => {
      const name = 'live1.drawio.svg';
      const { doc, uri } = await start(name, svgOf(FIGURE), 'hediet.vscode-drawio-text');
      const drawn = () => read(name).replace(/ content="[^"]*"/, '');
      await replace(doc, '[DB]', '[Aurora]');
      await doc.save();
      await settle(() => drawn().includes('Aurora'), '絵が変わる');
      assert.match(read(name), /content="[^"]*Aurora/);
      assert.ok(!drawn().includes('old'));
      const screen = await openedDrawio();
      await until(() => screen.find('Aurora'), '画面に出る');
      await new Promise((r) => setTimeout(r, 2000));
      assert.ok(drawn().includes('Aurora') && !doc.isDirty, '書き戻されない');
      await screenshot('picture-svg.png');

      await screen.click(await screen.find('Web'), 2);
      await screen.type('Site');
      await screen.key('Escape', 27);
      const figure = await vscode.workspace.openTextDocument(uri);
      await until(() => figure.isDirty, '画面での編集が図に入る');
      await figure.save();
      await until(() => doc.getText().includes('[Site]') && !doc.isDirty, 'テキストに入る');
      assert.ok(drawn().includes('Site') && drawn().includes('Aurora'));
      screen.close();
      await setApp(undefined);
    };

    // @verifies SPEC-PIC-002 SPEC-PIC-006
    tests['SIT-48 PNG の図を開いたままテキストで直すと開き直し、画面に保存前の変更があれば待つ'] =
      async () => {
        const name = 'live2.drawio.png';
        const { doc, uri } = await start(name, pngOf(FIGURE), 'hediet.vscode-drawio');
        const size = () => readFileSync(path(name)).length;
        const first = size();
        const column = tabOf(uri).group.viewColumn;
        await replace(doc, '[DB]', '[Aurora]');
        await doc.save();
        await settle(() => size() !== first && tabOf(uri), '図が変わり、開き直す');
        await new Promise((r) => setTimeout(r, 6000));
        assert.equal(tabOf(uri).group.viewColumn, column);
        assert.equal(vscode.window.activeTextEditor?.document, doc, 'カーソルはテキストのまま');
        const screen = await openedDrawio();
        assert.ok(await screen.find('Aurora'), '画面に出る');
        await screenshot('picture-png-1.png');

        await screen.click(await screen.find('Web'), 2);
        await screen.type('Site');
        await screen.key('Escape', 27);
        await until(() => tabOf(uri).isDirty, '画面で編集中');
        const before = readFileSync(path(name));
        await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
        await replace(doc, '[Aurora]', '[Redis]');
        await doc.save();
        await new Promise((r) => setTimeout(r, 5000));
        assert.ok(readFileSync(path(name)).equals(before), '保存前の変更があれば書かない');
        assert.ok(tabOf(uri).isDirty);
        await screenshot('picture-png-2.png');
        screen.close();

        await vscode.workspace.saveAll();
        await vscode.commands.executeCommand('vscode.open', uri, { viewColumn: column });
        await vscode.commands.executeCommand('workbench.action.files.save');
        await settle(() => doc.getText().includes('[Site]'), 'テキストに入る');
        assert.match(doc.getText(), /\[Redis\]/);
        await new Promise((r) => setTimeout(r, 12000)); // 描き直しと、画面の読み込みを待つ
        const again = await openedDrawio();
        assert.ok((await again.find('Site')) && (await again.find('Redis')), '両方が残る');
        assert.equal(tabOf(uri).isDirty, false);
        await screenshot('picture-png-3.png');
        again.close();
        await setApp(undefined);
      };
  }
}

exports.run = async () => {
  // VS Code が起動時に開く Chat 欄がカーソルを取ると、整形や定義への移動がエディタに届かない
  const settings = vscode.workspace.getConfiguration('chat');
  await settings.update('disableAIFeatures', true, vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand('workbench.action.closeAuxiliaryBar');
  // 窓が後ろにあると、整形などエディタへの操作が効かない。つないでいる間は、手前にあるのと同じに動かす
  const window = await connect((t) => t.type === 'page' && t.url.includes('workbench'));
  await window.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  let failed = 0;
  const results = {};
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      results[name.split(' ')[0]] = 'passed';
      console.log(`  ✓ ${name}`);
    } catch (e) {
      failed++;
      results[name.split(' ')[0]] = 'failed';
      console.log(`  × ${name}\n${e.stack}`);
    }
  }
  window.close();
  // 文書サイトのテスト仕様書に載せる
  writeFileSync(process.env.RESULTS, JSON.stringify(results));
  if (failed > 0) throw new Error(`${failed} 件失敗`);
};
