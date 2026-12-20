// record.mjs が VS Code の中で動かす台本。文字とマウスの操作を送りながら、画面を撮り続ける
const vscode = require('vscode');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const SIZE = { width: 1280, height: 640 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** VS Code の画面（Chrome DevTools Protocol）への接続。 */
class Screen {
  static async open(isWanted) {
    const targets = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT}/json`)).json();
    const screen = new Screen();
    screen.waiting = new Map();
    screen.count = 0;
    screen.socket = new WebSocket(targets.find(isWanted).webSocketDebuggerUrl);
    await new Promise((r) => screen.socket.addEventListener('open', r, { once: true }));
    screen.socket.addEventListener('message', ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      screen.waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
      screen.waiting.delete(id);
    });
    return screen;
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.count;
      const timer = setTimeout(() => reject(new Error(`応答がない: ${method}`)), 8000);
      this.waiting.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async run(code, ...args) {
    const expression = `(${code})(...${JSON.stringify(args)})`;
    const { result } = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    return result.value;
  }
}

/** 画面に重ねる、字幕とマウスの矢印。撮った画像にはマウスが写らないため。 */
function addOverlay() {
  const svg = 'http://www.w3.org/2000/svg';
  const caption = document.createElement('div');
  caption.id = 'demo-caption';
  caption.style.cssText =
    'position:fixed;left:0;right:0;bottom:0;height:48px;line-height:48px;z-index:99999;background:#1b1f26;color:#fff;font:600 20px/48px system-ui;text-align:center;pointer-events:none';
  const cursor = document.createElementNS(svg, 'svg');
  cursor.id = 'demo-cursor';
  cursor.setAttribute('viewBox', '0 0 24 24');
  cursor.style.cssText =
    'position:fixed;left:0;top:0;width:26px;height:26px;z-index:99999;pointer-events:none';
  const path = document.createElementNS(svg, 'path');
  path.setAttribute('d', 'M4 2l14 12-6.5.6L15 22l-3 1.3-3.3-7.3L4 20z');
  path.setAttribute('fill', '#000');
  path.setAttribute('stroke', '#fff');
  path.setAttribute('stroke-width', '1.5');
  cursor.append(path);
  document.body.append(caption, cursor);
}

exports.run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const run = (command, ...args) => vscode.commands.executeCommand(command, ...args);
  const open = (name) => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, name));
  const until = async (check, what) => {
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await wait(50);
    }
    throw new Error(`時間切れ: ${what}`);
  };

  // 準備: テキストから図を作り、左右に並べる
  const doc = await open('service.drawml');
  const editor = await vscode.window.showTextDocument(doc);
  await run('workbench.action.closeSidebar');
  await editor.edit((e) => e.insert(new vscode.Position(0, 0), ' '));
  await editor.edit((e) => e.delete(new vscode.Range(0, 0, 0, 1)));
  await doc.save();
  const figureUri = vscode.Uri.joinPath(root, 'service.drawio');
  await until(
    () =>
      vscode.workspace.fs.stat(figureUri).then(
        () => true,
        () => false,
      ),
    '図',
  );
  const page = await Screen.open((t) => t.type === 'page' && t.url.includes('workbench'));
  await page.send('Emulation.setDeviceMetricsOverride', {
    ...SIZE,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await run('vscode.openWith', figureUri, 'hediet.vscode-drawio-text', vscode.ViewColumn.Beside);
  await run('vscode.setEditorLayout', { orientation: 0, groups: [{ size: 0.37 }, { size: 0.63 }] });
  await wait(6000);
  await run('notifications.clearAll');
  const figure = await open('service.drawio');
  const webview = await Screen.open(
    (t) => t.type === 'iframe' && t.url.startsWith('vscode-webview:'),
  );

  // 窓が前面になくても、入力を受け付けるようにする
  for (const s of [page, webview])
    await s.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const frame = await page.run(() => {
    const r = [...document.querySelectorAll('iframe.webview')]
      .map((f) => f.getBoundingClientRect())
      .find((r) => r.width > 0);
    return { x: r.x, y: r.y };
  });

  /** 図の中の文字の、画面での中心。 */
  const find = async (label) => {
    const inside = await webview.run((text) => {
      const search = (w) => {
        for (const e of w.document.querySelectorAll('svg div, svg text')) {
          if (e.children.length > 0 || e.textContent.trim() !== text) continue;
          const r = e.getBoundingClientRect();
          if (r.width > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }
        for (let i = 0; i < w.frames.length; i++) {
          const found = search(w.frames[i]);
          if (found) return found;
        }
        return null;
      };
      return search(window);
    }, label);
    if (!inside) return undefined;
    return { x: frame.x + inside.x, y: frame.y + inside.y };
  };

  // 操作
  let at = { x: 560, y: 470 };
  // Draw.io の画面は別の枠なので、操作はその枠に直接送る
  const mouse = (type, p, more = {}) =>
    webview.send('Input.dispatchMouseEvent', {
      type,
      x: p.x - frame.x,
      y: p.y - frame.y,
      ...more,
    });
  const move = async (to, ms = 700, held = {}) => {
    const from = at;
    const steps = Math.round(ms / 25);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t * t * (3 - 2 * t);
      at = { x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease };
      await page.run((p) => {
        const cursor = document.getElementById('demo-cursor');
        cursor.style.transform = `translate(${p.x - 4}px, ${p.y - 2}px)`;
      }, at);
      await mouse('mouseMoved', at, held);
      await wait(15);
    }
  };
  const click = async (clickCount = 1) => {
    for (let i = 1; i <= clickCount; i++) {
      await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: i });
      await wait(60);
      await mouse('mouseReleased', at, { button: 'left', clickCount: i });
      await wait(60);
    }
  };
  const drag = async (to) => {
    await mouse('mousePressed', at, { button: 'left', buttons: 1, clickCount: 1 });
    await wait(150);
    await move(to, 900, { button: 'left', buttons: 1 });
    await mouse('mouseReleased', at, { button: 'left', clickCount: 1 });
  };
  const caption = (text) =>
    page.run((t) => {
      document.getElementById('demo-caption').textContent = t;
    }, text);
  /** テキストのカーソルを置いてから、1 文字ずつ打つ。 */
  const type = async (line, column, text, length = 0) => {
    const row = editor.document.lineAt(line);
    const end = new vscode.Position(line, column ?? row.text.length);
    const e = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    e.selection = new vscode.Selection(end.translate(0, -length), end);
    await wait(400);
    for (const c of text) {
      await run('type', { text: c });
      await wait(45);
    }
  };

  // 撮影
  await page.run(addOverlay);
  await caption('drawml: edit Draw.io diagrams as text');
  await move({ x: 540, y: 430 }, 100);
  const times = [];
  let isRecording = true;
  const recording = (async () => {
    while (isRecording) {
      const start = Date.now();
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(process.env.FRAMES, `${times.length}.png`), Buffer.from(data, 'base64'));
      times.push(start);
      await wait(Math.max(0, 100 - (Date.now() - start)));
    }
  })();
  await wait(1500);

  await caption('1. Add a node and an arrow in the text, then save');
  await wait(600);
  await type(5, undefined, '\n  cache [Cache]  @cylinder');
  await wait(300);
  await type(10, undefined, '\napi    -> cache');
  await wait(500);
  await doc.save();
  await until(() => find('Cache'), '図に Cache が出る');
  await wait(2200);

  await caption('2. Move and rename shapes in Draw.io, then save');
  await wait(600);
  await move({ x: 600, y: 520 }, 500);
  await click(); // 図の画面に切り替える
  await wait(500);
  await move(await find('Web App'));
  await wait(300);
  await drag({ x: at.x, y: at.y - 40 });
  await wait(500);
  await move(await find('Database'));
  await click(2);
  await wait(600);
  for (const c of 'PostgreSQL') {
    await webview.send('Input.insertText', { text: c });
    await wait(60);
  }
  await wait(300);
  await move({ x: 600, y: 520 }, 500);
  await click();
  await wait(500);
  await figure.save();
  await until(() => doc.getText().includes('[PostgreSQL]'), 'テキストに PostgreSQL が入る');
  await wait(2200);

  await caption('3. Edit the text again: your layout stays as you left it');
  await wait(800);
  await type(1, 15, 'Browser', 'Web App'.length);
  await wait(400);
  await doc.save();
  await until(() => find('Browser'), '図に Browser が出る');
  await wait(2800);

  isRecording = false;
  await recording;
  writeFileSync(join(process.env.FRAMES, 'times.json'), JSON.stringify(times));
};
