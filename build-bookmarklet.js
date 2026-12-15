// runtime.js (+ オプションで fairy.js) + targets/<name>/script.js を結合してブックマークレットを生成するスクリプト
// 使い方:
//   node build-bookmarklet.js            # targets/*/script.js をすべてビルド
//   node build-bookmarklet.js <target>   # 指定ターゲットのみビルド（複数指定可）
'use strict';

const fs = require('fs');
const path = require('path');

const dir = __dirname;
const targetsDir = path.join(dir, 'targets');
const distRoot = path.join(dir, 'dist');

const fairySrc = fs.readFileSync(path.join(dir, 'fairy.js'), 'utf8');
const runtimeSrc = fs.readFileSync(path.join(dir, 'runtime.js'), 'utf8');

const encodeBookmarklet = (code) =>
  code.replace(/[\r\n%#?"<>\\ ]/g, (ch) => {
    if (ch === '\r') return '';
    return '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');
  });

const buildVariant = (targetName, variantName, sources, bundleFile, bmFile) => {
  const bundle = `(() => {\n'use strict';\n\n${sources.join('\n\n')}\n})();\n`;
  const compact = bundle
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//'))
    .join('\n');

  const bookmarklet = 'javascript:' + encodeBookmarklet(compact);
  const restored = decodeURIComponent(bookmarklet.slice('javascript:'.length));
  if (restored !== compact) {
    throw new Error(`[${targetName}:${variantName}] Bookmarklet round-trip decode mismatch!`);
  }
  new Function(restored);

  const outDir = path.join(distRoot, targetName);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, bundleFile), bundle, 'utf8');
  fs.writeFileSync(path.join(outDir, bmFile), bookmarklet, 'utf8');

  const warn = bookmarklet.length > 65535 ? ' [WARNING: exceeds 64KB Chrome bookmark limit!]' : '';
  console.log(
    `[${targetName}:${variantName}] dist/${targetName}/${bundleFile} (${bundle.length} chars) -> dist/${targetName}/${bmFile} (${bookmarklet.length} chars)${warn}`
  );
};

const buildTarget = (targetName) => {
  const scriptPath = path.join(targetsDir, targetName, 'script.js');
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Target script not found: targets/${targetName}/script.js`);
  }
  const targetSrc = fs.readFileSync(scriptPath, 'utf8');

  // 1. コア版（マスク＋中央ステータス＋自動化本体のみ、妖精さんなし）
  buildVariant(targetName, 'core', [runtimeSrc, targetSrc], 'bundle.js', 'bookmarklet.txt');

  // 2. 妖精さん付き版
  buildVariant(targetName, 'fairy', [fairySrc, runtimeSrc, targetSrc], 'bundle-fairy.js', 'bookmarklet-fairy.txt');
};

const cliArgs = process.argv.slice(2);
let targetNames;

if (cliArgs.length > 0) {
  targetNames = cliArgs;
} else {
  if (!fs.existsSync(targetsDir)) {
    console.error('targets/ directory not found. Place your target script at targets/<name>/script.js');
    process.exit(1);
  }
  const entries = fs.readdirSync(targetsDir, { withFileTypes: true });
  targetNames = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => {
      const hasScript = fs.existsSync(path.join(targetsDir, name, 'script.js'));
      if (!hasScript) {
        console.log(`[${name}] skipped (targets/${name}/script.js not found yet)`);
      }
      return hasScript;
    });
}

if (targetNames.length === 0) {
  console.error('No buildable targets found under targets/<name>/script.js');
  process.exit(1);
}

for (const name of targetNames) {
  buildTarget(name);
}
