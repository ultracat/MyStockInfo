/**
 * build/icon.svg에서 모바일(Capacitor Android·iOS) 아이콘·시작 화면을 만든다 — scripts/generate-icons.cjs가 부른다.
 * 산출물은 커밋하되 손으로 고치지 않는다. 표와 결정 근거: electron/notes/앱-아이콘.md "모바일".
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { nativeImage } = require('electron');

const ROOT = path.resolve(__dirname, '..', '..');
const SVG = path.join(ROOT, 'build', 'icon.svg');
const ANDROID_RES = path.join(ROOT, 'mobile/android/app/src/main/res');
const IOS_ASSETS = path.join(ROOT, 'mobile/ios/App/App/Assets.xcassets');
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/**
 * Android adaptive 아이콘: 108dp 캔버스 중 보이는 곳은 72dp, 어떤 마스크에도 안 잘리는 곳은 지름 66dp 원이다.
 * 마크(M·점·기준선)는 (512,460)에서 가장 먼 곳이 412.5 SVG 단위라, 108dp = 1367단위(1dp ≈ 12.66단위)면 반지름 32.6dp.
 */
const CENTER = { x: 512, y: 460 };
const ADAPTIVE_UNITS = 1367;
const VISIBLE_UNITS = Math.round((ADAPTIVE_UNITS * 72) / 108);
/** 시작 화면 아이콘(Android): 288dp 캔버스에 타일 120dp — 시스템 시작 화면의 지름 192dp 원 안에 모서리까지 들어간다. */
const SPLASH_UNITS = (824 * 288) / 120;
/** iOS 시작 화면: 2732 정사각형을 화면에 꽉 채워(aspect fill) 쓰므로 타일 330px ≈ 아이폰에서 100pt. */
const IOS_SPLASH = 2732;
const IOS_SPLASH_TILE = 330;

const square = (cx, cy, size) => [cx - size / 2, cy - size / 2, size, size];

/** 렌더 전에 화면의 SVG를 고치는 스크립트. box = viewBox. */
function variantScript(box, { fill = false, drop = null, circle = null } = {}) {
  return `(() => {
    const svg = document.querySelector('svg');
    const [x, y, width, height] = ${JSON.stringify(box)};
    svg.setAttribute('viewBox', [x, y, width, height].join(' '));
    const background = [...svg.querySelectorAll('rect[fill="url(#bg)"], rect[fill="url(#sheen)"]')];
    if (background.length !== 2) throw new Error('icon.svg의 바탕 사각형을 찾지 못했다');
    if (${fill}) {
      for (const rect of [...background, svg.querySelector('clipPath rect')]) {
        for (const [k, v] of Object.entries({ x, y, width, height, rx: 0, ry: 0 })) rect.setAttribute(k, v);
      }
    }
    if (${JSON.stringify(drop)} === 'background') background.forEach((el) => el.remove());
    if (${JSON.stringify(drop)} === 'mark') svg.querySelectorAll('line, path, circle').forEach((el) => el.remove());
    if (${JSON.stringify(circle)}) svg.style.clipPath = ${JSON.stringify(circle)};
  })()`;
}

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}

/** 알파 채널이 없는(color type 2) PNG — App Store는 알파가 있는 앱 아이콘을 거절한다. */
function encodeRgbPng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height); // 줄마다 앞 1바이트는 필터(0 = 없음)
  for (let y = 0; y < height; y += 1) rgb.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** color 바탕(size×size) 가운데에 png를 얹어 알파 없는 PNG로 만든다. toBitmap은 알파가 곱해진 BGRA다. */
function flatten(png, size, color) {
  const image = nativeImage.createFromBuffer(png);
  const { width, height } = image.getSize();
  const bgra = image.toBitmap();
  const bg = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const rgb = Buffer.alloc(size * size * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb.set(bg, i);
  const left = Math.floor((size - width) / 2);
  const top = Math.floor((size - height) / 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const s = (y * width + x) * 4;
      const d = ((y + top) * size + x + left) * 3;
      const rest = 1 - bgra[s + 3] / 255;
      for (let c = 0; c < 3; c += 1) rgb[d + c] = Math.min(255, Math.round(bgra[s + 2 - c] + bg[c] * rest));
    }
  }
  return encodeRgbPng(size, size, rgb);
}

/** 앱 바탕색 = 화면의 --surface-2(밝음·어두움). 첫 값이 밝은 테마, 둘째가 다크 테마다. */
function appBackgrounds() {
  const css = fs.readFileSync(path.join(ROOT, 'frontend/src/styles.css'), 'utf8');
  const [light, dark] = [...css.matchAll(/--surface-2:\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => m[1]);
  if (!light || !dark) throw new Error('styles.css에서 --surface-2 두 값을 찾지 못했다');
  return { light, dark };
}

/**
 * @param {object} tools generate-icons.cjs의 렌더·리샘플 도구
 * @param {(svg: string, w: number, h: number, tmpDir: string, script?: string) => Promise<Buffer>} tools.renderSvg
 * @param {(src: string, size: number, tmpDir: string) => Buffer} tools.resizePng
 * @param {string} tools.masterPath build/icon.png
 * @param {string} tools.tmpDir
 */
async function generateMobileIcons({ renderSvg, resizePng, masterPath, tmpDir }) {
  const render = async (name, script) => {
    const file = path.join(tmpDir, `${name}.png`);
    fs.writeFileSync(file, await renderSvg(SVG, 1024, 1024, tmpDir, script));
    return file;
  };
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };

  const foreground = await render(
    'foreground',
    variantScript(square(CENTER.x, CENTER.y, ADAPTIVE_UNITS), { drop: 'background' }),
  );
  const background = await render(
    'background',
    variantScript(square(CENTER.x, CENTER.y, ADAPTIVE_UNITS), { fill: true, drop: 'mark' }),
  );
  // 예전(API 25 이하)용 둥근 아이콘 — adaptive의 보이는 영역을 원(48dp 중 44dp)으로 자른 모양.
  const round = await render(
    'round',
    variantScript(square(CENTER.x, CENTER.y, VISIBLE_UNITS), { fill: true, circle: 'circle(45.83%)' }),
  );
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const dir = path.join(ANDROID_RES, `mipmap-${density}`);
    write(path.join(dir, 'ic_launcher.png'), resizePng(masterPath, 48 * scale, tmpDir));
    write(path.join(dir, 'ic_launcher_round.png'), resizePng(round, 48 * scale, tmpDir));
    write(path.join(dir, 'ic_launcher_foreground.png'), resizePng(foreground, 108 * scale, tmpDir));
    write(path.join(dir, 'ic_launcher_background.png'), resizePng(background, 108 * scale, tmpDir));
  }
  const splashIcon = await render('splash-icon', variantScript(square(512, 512, SPLASH_UNITS)));
  write(path.join(ANDROID_RES, 'drawable-xxhdpi/splash_icon.png'), resizePng(splashIcon, 288 * 3, tmpDir));

  const colors = appBackgrounds();
  for (const [dir, color] of [['values', colors.light], ['values-night', colors.dark]]) {
    write(
      path.join(ANDROID_RES, dir, 'app_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>
<!-- 생성 파일(npm run generate:icons) — 손대지 않는다. 화면의 바탕색(frontend/src/styles.css의 surface-2 값). -->
<resources>
    <color name="app_background">${color}</color>
</resources>
`,
    );
  }
  console.log('✓ mobile/android res (mipmap, splash_icon, app_background)');

  // iOS는 마스크를 시스템이 씌운다 — 여백·둥근 모서리 없이 타일이 캔버스를 채운다.
  const ios = await render('ios', variantScript([100, 100, 824, 824], { fill: true }));
  write(
    path.join(IOS_ASSETS, 'AppIcon.appiconset/AppIcon-512@2x.png'),
    flatten(fs.readFileSync(ios), 1024, '#2470cf'),
  );
  const tile = resizePng(masterPath, Math.round((IOS_SPLASH_TILE * 1024) / 824), tmpDir);
  write(path.join(IOS_ASSETS, 'Splash.imageset/splash.png'), flatten(tile, IOS_SPLASH, colors.light));
  write(path.join(IOS_ASSETS, 'Splash.imageset/splash-dark.png'), flatten(tile, IOS_SPLASH, colors.dark));
  console.log('✓ mobile/ios Assets.xcassets (AppIcon, Splash)');
}

module.exports = { generateMobileIcons };
