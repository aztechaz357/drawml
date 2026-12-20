const assert = require('node:assert/strict');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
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

/** SCREENSHOT_DIR があれば、VS Code の窓を撮る（run.mjs が開けた検証用のポートを使う）。 */
async function screenshot(name) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  const pages = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT}/json`)).json();
  const page = pages.find((p) => p.type === 'page' && p.url.includes('workbench'));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => socket.addEventListener('open', r, { once: true }));
  const answer = new Promise((r) => socket.addEventListener('message', r, { once: true }));
  socket.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: {} }));
  const { result } = JSON.parse((await answer).data);
  writeFileSync(join(dir, name), Buffer.from(result.data, 'base64'));
  socket.close();
}

const tests = {
  // @verifies SPEC-VSC-002
  async 'SIT-01 保存すると .drawio がなければ作り、あれば変えたところだけ反映する'() {
    writeFileSync(path('new.drawml'), 'a [A]\n');
    const doc = await open('new.drawml');
    await replace(doc, 'a [A]', 'a [A]\nb [B]\na -> b');
    await doc.save();
    await until(() => existsSync(path('new.drawio')), '.drawio ができる');
    const first = read('new.drawio');
    assert.match(first, /id="b" value="B"/);
    await replace(doc, '[B]', '[B2]');
    await doc.save();
    await until(() => read('new.drawio').includes('value="B2"'), 'ラベルの反映');
    assert.equal(read('new.drawio'), first.replace('value="B"', 'value="B2"'));
    await replace(doc, '\nb [B2]\na -> b', '');
    await doc.save();
    await until(() => !read('new.drawio').includes('id="b"'), '削除の反映');
  },

  // @verifies SPEC-VSC-003
  async 'SIT-02 書き間違いを波線で示し、直るまで反映しない'() {
    const doc = await open('new.drawml');
    const before = read('new.drawio');
    await replace(doc, 'a [A]', 'a [A9]\na -> zzz');
    await until(() => vscode.languages.getDiagnostics(doc.uri).length === 1, '波線');
    const [d] = vscode.languages.getDiagnostics(doc.uri);
    assert.equal(doc.getText(d.range), 'zzz');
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
};

if (process.env.DRAWIO_EXTENSION) {
  tests['SIT-05 Draw.io の画面を開いたままでも反映でき、書き戻されない'] = async () => {
    const figure = vscode.Uri.file(path('web-service.drawio'));
    await vscode.commands.executeCommand('vscode.openWith', figure, 'hediet.vscode-drawio-text');
    await new Promise((r) => setTimeout(r, 6000)); // 画面の読み込みを待つ
    const text0 = await vscode.workspace.openTextDocument(path('web-service.drawml'));
    const doc = (await vscode.window.showTextDocument(text0, vscode.ViewColumn.Beside)).document;
    await screenshot('before.png');
    for (const [from, to] of [
      ['[Web Browser]', '[ブラウザー]'],
      ['[メール送信]', '[通知サービス]'],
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
    await screenshot('after.png');
    const text = await vscode.workspace.openTextDocument(figure);
    assert.match(text.getText(), /ブラウザー[\s\S]*通知サービス/);
    console.log(`    図の未保存の変更: ${text.isDirty}`);
    const tab = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input?.viewType);
    assert.equal(tab?.input.viewType, 'hediet.vscode-drawio-text');
  };
}

exports.run = async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`  ✓ ${name}`);
    } catch (e) {
      failed++;
      console.log(`  × ${name}\n${e.stack}`);
    }
  }
  if (failed > 0) throw new Error(`${failed} 件失敗`);
};
