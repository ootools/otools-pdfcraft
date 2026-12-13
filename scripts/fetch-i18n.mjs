/**
 * 按 upstream/craft-i18n.rev 拉取界面翻译目录到 i18n/（该目录被 .gitignore 忽略，不入库）。
 *
 * 为什么单独拉：PdfCraft 上游把 pdfcraft.tsv / common.tsv 放在 storytold/craft-i18n 仓库，
 * 不在 pdfcraft 源码里。crates/ui-egui/build.rs 只在构建期读到 CRAFT_I18N_DIR 指向的
 * checkout 时才会把 catalogs 用 include_str! 嵌进 WASM；不设置的话整个界面只有英文——
 * 就算 shell 的「跟随宿主语言」逻辑拿到了 zh-CN，也没有中文词条可切换。
 *
 * 拉取走 codeload.github.com 的 tarball（单个 12MB 请求，比 git fetch 整个 77MB 仓库快得多，
 * 且本机/CI 都只需 HTTPS、不依赖 SSH key）。pin 到 upstream/craft-i18n.rev 的精确 SHA。
 *
 * 用法：
 *   node scripts/fetch-i18n.mjs            # 缺失或版本不符才拉
 *   node scripts/fetch-i18n.mjs --force    # 无条件重拉
 *   node scripts/fetch-i18n.mjs --check    # 只检查是否已对齐（不拉取）
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const force = argv.includes('--force');
const checkOnly = argv.includes('--check');
const revPath = path.join(repoRoot, 'upstream', 'craft-i18n.rev');
const i18nDir = path.join(repoRoot, 'i18n');
const stampPath = path.join(i18nDir, '.sha');
const url = (sha) => `https://codeload.github.com/storytold/craft-i18n/tar.gz/${sha}`;

if (!fs.existsSync(revPath)) {
  console.error(`缺少 ${path.relative(repoRoot, revPath)}（先跑 node scripts/fetch-upstream.mjs）`);
  process.exit(1);
}
const sha = fs.readFileSync(revPath, 'utf8').trim();
if (!/^[0-9a-f]{40}$/.test(sha)) {
  console.error(`upstream/craft-i18n.rev 必须是 40 位完整 SHA，实际：${sha}`);
  process.exit(1);
}
const short = sha.slice(0, 12);

function aligned() {
  if (!fs.existsSync(path.join(i18nDir, 'locales', 'zh-hans', 'pdfcraft.tsv'))) return false;
  try {
    return fs.readFileSync(stampPath, 'utf8').trim() === sha;
  } catch {
    return false;
  }
}

if (checkOnly) {
  if (aligned()) {
    console.log(`翻译目录已对齐 ${short}`);
    process.exit(0);
  }
  console.error(`翻译目录未对齐：期望 ${sha}，实际 ${fs.existsSync(stampPath) ? fs.readFileSync(stampPath, 'utf8').trim() : '（目录不存在）'}`);
  process.exit(1);
}

if (!force && aligned()) {
  console.log(`i18n/ 已是 craft-i18n@${short}，跳过拉取。`);
  process.exit(0);
}

console.log(`▸ 拉取 craft-i18n@${short} 的翻译目录 …`);
fs.rmSync(i18nDir, { recursive: true, force: true });
fs.mkdirSync(i18nDir, { recursive: true });

const tarball = path.join(repoRoot, '.i18n.tgz');
const result = spawnSync('curl', ['-fsSL', '--retry', '3', '--max-time', '300', url(sha), '-o', tarball], {
  stdio: 'inherit',
});
if (result.status !== 0) {
  fs.rmSync(tarball, { force: true });
  console.error('翻译目录下载失败：检查网络能否访问 codeload.github.com。');
  process.exit(1);
}

// tarball 顶层是 craft-i18n-<sha>/，--strip-components=1 直接摊到 i18n/。
const extract = spawnSync('tar', ['-xzf', tarball, '-C', i18nDir, '--strip-components=1'], {
  stdio: 'inherit',
});
fs.rmSync(tarball, { force: true });
if (extract.status !== 0) {
  console.error('翻译目录解压失败。');
  process.exit(1);
}

if (!fs.existsSync(path.join(i18nDir, 'locales', 'zh-hans', 'pdfcraft.tsv'))) {
  console.error('解压后找不到 locales/zh-hans/pdfcraft.tsv，SHA 可能不含翻译目录。');
  process.exit(1);
}
fs.writeFileSync(stampPath, `${sha}\n`);
console.log(`✓ i18n/ 已就位（52 语言，含 zh-hans/pdfcraft.tsv）→ ${i18nDir}`);
