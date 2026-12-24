/**
 * build/icon.svg에서 모바일(Capacitor Android·iOS) 아이콘·시작 화면과 데스크톱 트레이 아이콘을 만든다 — scripts/generate-icons.cjs가 부른다.
 * 산출물은 커밋하되 손으로 고치지 않는다. 표와 결정 근거: electron/notes/앱-아이콘.md "모바일".
 *
 * 데스크톱처럼 화면을 캡처하지 않고 **sRGB 캔버스**에 원하는 픽셀 크기로 바로 그린다 — 캡처는 모니터 색 프로필을 따라가 실행마다·
 * PC마다 다른 파일이 나온다(force-color-profile 스위치로도 고정되지 않았다).
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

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

/**
 * 렌더러 안에서 도는 함수(문자열로 넘긴다): SVG를 고쳐 size×size 캔버스에 그린다.
 * box = viewBox, fill = 바탕이 box를 모서리 없이 채움, drop = 'background' | 'mark', circle = 원(반지름/size)으로 자름.
 * monochrome = Android 13+ 테마 아이콘용 — 바탕·그리드를 빼고 남은 마크(M·기준선·점)를 불투명한 한 색으로.
 * canvas = 그보다 큰 캔버스의 바탕색 가운데에 얹는다. raw면 PNG 대신 RGBA 바이트(base64).
 */
async function drawInPage(source, { box, size, fill, drop, circle, canvas: outer, color, raw, monochrome }) {
  const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
  const [x, y, width, height] = box;
  svg.setAttribute('viewBox', box.join(' '));
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  const background = [...svg.querySelectorAll('rect[fill="url(#bg)"], rect[fill="url(#sheen)"]')];
  if (background.length !== 2) throw new Error('icon.svg의 바탕 사각형을 찾지 못했다');
  if (fill) {
    for (const rect of [...background, svg.querySelector('clipPath rect')]) {
      for (const [k, v] of Object.entries({ x, y, width, height, rx: 0, ry: 0 })) rect.setAttribute(k, v);
    }
  }
  if (drop === 'background') background.forEach((el) => el.remove());
  if (drop === 'mark') svg.querySelectorAll('line, path, circle').forEach((el) => el.remove());
  if (monochrome) {
    // 테마 아이콘은 알파만 쓴다 — 옅은 그리드는 뿌연 줄로 남으니 빼고, 반투명 기준선도 마크와 같은 진하기로.
    const grid = svg.querySelectorAll('g[clip-path] line');
    if (grid.length === 0) throw new Error('icon.svg의 그리드 선을 찾지 못했다');
    grid.forEach((el) => el.remove());
    for (const el of svg.querySelectorAll('line, path, circle')) {
      el.removeAttribute('stroke-opacity');
      if (el.getAttribute('stroke')) el.setAttribute('stroke', '#ffffff');
      if (el.getAttribute('fill') && el.getAttribute('fill') !== 'none') el.setAttribute('fill', '#ffffff');
    }
  }

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  await image.decode();
  const total = outer ?? size;
  const canvas = document.createElement('canvas');
  canvas.width = total;
  canvas.height = total;
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  if (color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, total, total);
  }
  if (circle) {
    ctx.arc(total / 2, total / 2, total * circle, 0, Math.PI * 2);
    ctx.clip();
  }
  const offset = Math.floor((total - size) / 2);
  ctx.drawImage(image, offset, offset, size, size);
  if (!raw) return canvas.toDataURL('image/png').split(',')[1];
  const { data } = ctx.getImageData(0, 0, total, total);
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(binary);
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

/** 앱 바탕색 = 화면의 --surface-2. 밝음은 맨 바깥 `:root`, 어두움은 `prefers-color-scheme: dark` 안의 `:root`에서 읽는다. */
function appBackgrounds() {
  const css = fs.readFileSync(path.join(ROOT, 'frontend/src/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const read = (name, block) => {
    const color = block.exec(css)?.[1].match(/--surface-2:\s*(#[0-9a-fA-F]{6})\s*;/)?.[1];
    if (!color) throw new Error(`styles.css에서 ${name} 테마의 --surface-2를 찾지 못했다`);
    return color;
  };
  return {
    light: read('밝은', /^:root\s*\{([^}]*)\}/m),
    dark: read('어두운', /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}/),
  };
}

/** 렌더 창에서 icon.svg를 그리는 함수를 만든다. @param {import('electron').BrowserWindow} win generate-icons.cjs의 렌더 창 */
async function openCanvas(win) {
  await win.loadURL('about:blank');
  // icon.svg 주석의 `--`는 XML 규칙에 어긋나(HTML에 인라인할 땐 괜찮다) DOMParser가 실패하므로 주석을 뺀다.
  const source = fs.readFileSync(SVG, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  return async (options) => {
    const call = `(${drawInPage})(${JSON.stringify(source)}, ${JSON.stringify(options)})`;
    return Buffer.from(await win.webContents.executeJavaScript(call), 'base64');
  };
}

const writeFile = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

/**
 * 데스크톱 트레이 아이콘(electron/assets, main.ts의 ensureTray) — 모바일과 같은 이유로 캡처 없이 캔버스에 바로 그린다.
 * - `tray.png`(+@2x·@3x, 16pt): Windows·Linux용 색 아이콘 — 타일을 여백 없이 꽉 채운다(16px에선 여백이 아깝다).
 * - `trayTemplate.png`(+@2x, 18pt): macOS 메뉴 막대용 템플릿 이미지 — 시스템이 알파만 써서 밝음·어두움에 맞춰 칠한다.
 *   Android 테마 아이콘과 같은 단색 마크(M·기준선·점).
 * Electron이 화면 배율에 맞춰 `@2x`·`@3x`를 고른다.
 * @param {import('electron').BrowserWindow} win
 */
async function generateTrayIcons(win) {
  const draw = await openCanvas(win);
  const dir = path.join(ROOT, 'electron', 'assets');
  for (const [suffix, scale] of [['', 1], ['@2x', 2], ['@3x', 3]]) {
    writeFile(path.join(dir, `tray${suffix}.png`), await draw({ box: [100, 100, 824, 824], size: 16 * scale }));
  }
  const mark = square(CENTER.x, CENTER.y, 900); // 마크 전체(가장 먼 점 412.5단위)에 여백 조금
  for (const [suffix, scale] of [['', 1], ['@2x', 2]]) {
    writeFile(path.join(dir, `trayTemplate${suffix}.png`), await draw({ box: mark, size: 18 * scale, drop: 'background', monochrome: true }));
  }
  console.log('✓ electron/assets (tray, trayTemplate)');
}

/** @param {import('electron').BrowserWindow} win 그리기에 쓰는 창(generate-icons.cjs의 렌더 창) */
async function generateMobileIcons(win) {
  const draw = await openCanvas(win);
  /** 알파 채널이 없는 PNG. color 바탕 위에 그려 불투명하다. */
  const drawOpaque = async (options) => {
    const rgba = await draw({ ...options, raw: true });
    const total = options.canvas ?? options.size;
    const rgb = Buffer.alloc(total * total * 3);
    for (let i = 0; i < total * total; i += 1) rgba.copy(rgb, i * 3, i * 4, i * 4 + 3);
    return encodeRgbPng(total, total, rgb);
  };
  const write = writeFile;

  const tile = { box: [0, 0, 1024, 1024] }; // 데스크톱과 같은 타일(여백·둥근 모서리)
  const adaptive = square(CENTER.x, CENTER.y, ADAPTIVE_UNITS);
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const dir = path.join(ANDROID_RES, `mipmap-${density}`);
    write(path.join(dir, 'ic_launcher.png'), await draw({ ...tile, size: 48 * scale }));
    // 예전(API 25 이하)용 둥근 아이콘 — adaptive의 보이는 영역을 원(48dp 중 44dp)으로 자른 모양.
    write(
      path.join(dir, 'ic_launcher_round.png'),
      await draw({ box: square(CENTER.x, CENTER.y, VISIBLE_UNITS), size: 48 * scale, fill: true, circle: 22 / 48 }),
    );
    write(path.join(dir, 'ic_launcher_foreground.png'), await draw({ box: adaptive, size: 108 * scale, drop: 'background' }));
    write(path.join(dir, 'ic_launcher_background.png'), await draw({ box: adaptive, size: 108 * scale, fill: true, drop: 'mark' }));
    write(
      path.join(dir, 'ic_launcher_monochrome.png'),
      await draw({ box: adaptive, size: 108 * scale, drop: 'background', monochrome: true }),
    );
  }
  write(path.join(ANDROID_RES, 'drawable-xxhdpi/splash_icon.png'), await draw({ box: square(512, 512, SPLASH_UNITS), size: 288 * 3 }));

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
  write(
    path.join(IOS_ASSETS, 'AppIcon.appiconset/AppIcon-512@2x.png'),
    await drawOpaque({ box: [100, 100, 824, 824], size: 1024, fill: true, color: '#2470cf' }),
  );
  const splashTile = Math.round((IOS_SPLASH_TILE * 1024) / 824);
  for (const [name, color] of [['splash.png', colors.light], ['splash-dark.png', colors.dark]]) {
    write(path.join(IOS_ASSETS, 'Splash.imageset', name), await drawOpaque({ ...tile, size: splashTile, canvas: IOS_SPLASH, color }));
  }
  // 시작 화면 뒤 WebView의 바탕(CapacitorView.swift·App.swift) — 밝음·어두움을 시스템이 고른다.
  const entry = (hex, appearance) => ({
    idiom: 'universal',
    ...(appearance && { appearances: [{ appearance: 'luminosity', value: appearance }] }),
    color: {
      'color-space': 'srgb',
      components: {
        red: `0x${hex.slice(1, 3)}`,
        green: `0x${hex.slice(3, 5)}`,
        blue: `0x${hex.slice(5, 7)}`,
        alpha: '1.000',
      },
    },
  });
  write(
    path.join(IOS_ASSETS, 'AppBackground.colorset/Contents.json'),
    `${JSON.stringify({ colors: [entry(colors.light), entry(colors.dark, 'dark')], info: { author: 'xcode', version: 1 } }, null, 2)}
`,
  );
  console.log('✓ mobile/ios Assets.xcassets (AppIcon, Splash, AppBackground)');
}

module.exports = { generateMobileIcons, generateTrayIcons };
