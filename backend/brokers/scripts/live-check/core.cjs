/* eslint-disable */
// 실서버 점검 본체 — 증권사별 점검(<증권사>.cjs)을 돌리고 결과를 기록·요약한다. 단독 실행(cli.cjs)과 앱 쪽 실행이 같이 쓴다.
// 자격증명·토큰 저장소는 밖에서 받는다(opts.deps → configureBrokers, 없으면 이미 설정돼 있다고 본다).
// 원칙: 계좌번호·금액·종목은 출력하지 않는다(필드 이름·건수·적요 같은 비개인 정보와 비율만).
// 증권사 모듈 접근: 이 패키지의 dist를 상대 경로로 require한다(exports 밖 — 개발 도구 예외). 테스트는 moduleRoot로 src를 준다.
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.join(__dirname, '..', '..');
const DEFAULT_ROOT = path.join(PKG, 'dist');
const DEFAULT_OUT = path.join(PKG, 'spec', 'snapshots');

function createReporter(quiet) {
  const results = [];
  const log = (status, name, detail = '') => {
    results.push({ status, name, detail });
    const icon = { PASS: '✔', FAIL: '✖', WARN: '!', SKIP: '-', INFO: 'i' }[status];
    if (!quiet) console.log(`${icon} [${status}] ${name}${detail ? ` — ${detail}` : ''}`);
  };
  const count = (s) => results.filter((r) => r.status === s).length;
  const summary = () => {
    if (!quiet) {
      console.log(`\n요약: PASS ${count('PASS')} · WARN ${count('WARN')} · FAIL ${count('FAIL')} · SKIP ${count('SKIP')}`);
      if (count('SKIP')) console.log('SKIP은 그 계좌에 해당 자료가 없다는 뜻입니다 — 거래·배당이 생기면 다시 돌려 확인하세요.');
    }
    return { pass: count('PASS'), warn: count('WARN'), fail: count('FAIL'), skip: count('SKIP') };
  };
  return { log, summary, results };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : Number(String(v ?? '').replace(/[,\s]/g, '')) || 0);
const numericLike = (v) => isNum(v) || /^[-+]?[\d,]*\.?\d+$/.test(String(v ?? '').trim());

function tally(rows, keyFn) {
  const m = {};
  for (const r of rows) {
    const k = keyFn(r);
    m[k] = (m[k] || 0) + 1;
  }
  return Object.entries(m).map(([k, n]) => `${k}×${n}`).join(', ') || '-';
}

/** 숫자 필드는 숫자(또는 숫자 문자열), 글자 필드는 키만 있으면 된다. 빠지거나 틀린 필드 이름을 돌려준다. */
function missingFields(row, numeric = [], text = []) {
  const miss = [];
  for (const f of numeric) if (!(f in row) || !numericLike(row[f])) miss.push(f);
  for (const f of text) if (!(f in row)) miss.push(f);
  return miss;
}

function makeChecks(log) {
  return {
    rows(name, rows, numeric, text) {
      if (rows.length === 0) return log('SKIP', name, '0건 — 거래·보유가 생기면 다시 확인');
      const bad = rows.map((r) => missingFields(r, numeric, text)).filter((m) => m.length > 0);
      if (bad.length) log('FAIL', name, `${rows.length}건 중 ${bad.length}건 필드 이상: ${[...new Set(bad.flat())].join(', ')}`);
      else log('PASS', name, `${rows.length}건, 기대 필드 모두 있음`);
    },
    fields(name, obj, numeric, text) {
      if (!obj) return log('FAIL', name, '블록 없음');
      const miss = missingFields(obj, numeric, text);
      log(miss.length ? 'FAIL' : 'PASS', name, miss.length ? `빠지거나 숫자가 아닌 필드: ${miss.join(', ')}` : '기대 필드 모두 있음');
    },
    /** 합계 대조 — 금액은 찍지 않고 차이 비율만. */
    reconcile(name, total, sum, tolerance = 0.005) {
      if (!total && !sum) return log('SKIP', name, '둘 다 0');
      const diff = Math.abs(total - sum) / Math.max(Math.abs(total), 1);
      if (diff <= tolerance) log('PASS', name, `요약 합계와 종목 합 일치(차이 ${(diff * 100).toFixed(2)}%)`);
      else log('WARN', name, `요약 합계와 종목 합이 ${(diff * 100).toFixed(1)}% 다름 — 필드 뜻을 다시 확인`);
    },
    async step(name, fn) {
      try {
        return await fn();
      } catch (e) {
        log('FAIL', name, `${e && e.message}${e && e.body ? ` ${String(e.body).slice(0, 200)}` : ''}`);
        return undefined;
      }
    },
  };
}

/**
 * 응답 모양 기록기 — 점검 중 그 증권사의 성공 응답을 모아(src/responseShape.ts) 끝에 save()로 `<out>/<증권사>-live.json`에 쓴다.
 * save()는 runLiveCheck가 run과 extra가 다 끝난 뒤 한 번 부른다(증권사 모듈은 부르지 않는다).
 * 값 자체는 버리고 블록별 필드 이름·값 형태만. 이번에 줄이 없던 블록(보유 0건 등)은 예전 기록을 그대로 둔다(자료가 있던 때의 필드가 더 정확하다).
 */
function shapeRecorder(broker, requireModule, log, todayKst, outDir) {
  const rs = requireModule('responseShape');
  const shapes = {};
  const off = rs.observeResponses((b, key, body) => {
    if (b === broker) shapes[key] = rs.mergeShapes(shapes[key] || {}, rs.describeResponse(body, broker));
  });
  return {
    save() {
      off();
      fs.mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `${broker}-live.json`);
      const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { trs: {} };
      const trs = { ...prev.trs };
      for (const [key, shape] of Object.entries(shapes)) {
        const merged = { ...(prev.trs[key] || {}) };
        for (const [block, b] of Object.entries(shape)) if (b.seenRows || !merged[block] || !merged[block].seenRows) merged[block] = b;
        trs[key] = merged;
      }
      const sortKeys = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
      fs.writeFileSync(file, JSON.stringify(sortKeys({ recordedAt: todayKst(), trs }), null, 2) + '\n');
      const keys = Object.keys(shapes).sort();
      const empty = keys.filter((k) => !Object.values(shapes[k]).some((b) => b.seenRows));
      log(keys.length ? 'PASS' : 'WARN', '응답 모양 기록', `${keys.length}개 API → ${path.relative(PKG, file) || file}${empty.length ? ` (줄 없음: ${empty.join(', ')})` : ''}`);
      log('INFO', '다음', 'npm run spec:types → npm run build(타입·비교 목록 갱신)');
    },
  };
}

/**
 * 증권사 하나를 점검한다.
 * opts.deps — 넣으면 configureBrokers(deps). opts.record — 응답 모양 기록. opts.out — 기록 폴더(기본 spec/snapshots).
 * opts.extra(ctx) — 쓰는 쪽 전용 점검을 같은 기록·요약에 덧붙인다(기록은 extra까지 끝난 뒤 저장). opts.run — 증권사 모듈 대신 돌릴 함수(테스트용).
 * opts.moduleRoot — 증권사 모듈을 찾을 폴더(기본 dist). opts.quiet — 출력하지 않음.
 * 돌려주는 값: { pass, warn, fail, skip }.
 */
async function runLiveCheck(broker, opts = {}) {
  const root = opts.moduleRoot || DEFAULT_ROOT;
  const requireModule = (rel) => require(path.join(root, rel));
  const reporter = createReporter(opts.quiet);
  const run = opts.run || require(path.join(__dirname, `${broker}.cjs`));
  const { kstToday, addDays } = requireModule('util/kstDate');
  const todayKst = () => kstToday();
  const daysAgo = (n) => addDays(kstToday(), -n);
  if (!opts.quiet && run.title) console.log(`${run.title}${opts.record ? ' + 응답 모양 기록' : ''}\n`);
  let recorder = null;
  try {
    const config = requireModule('config');
    if (opts.deps) config.configureBrokers(opts.deps);
    const ctx = {
      ...reporter,
      check: makeChecks(reporter.log),
      num,
      tally,
      missingFields,
      todayKst,
      daysAgo,
      require: requireModule,
      deps: config.brokerDeps(),
      RECORD: !!opts.record,
      startRecording: (b) => {
        if (opts.record && !recorder) recorder = shapeRecorder(b, requireModule, reporter.log, todayKst, opts.out || DEFAULT_OUT);
        return recorder;
      },
    };
    await run(ctx);
    if (opts.extra) await opts.extra(ctx);
  } catch (e) {
    reporter.log('FAIL', '점검 중단', e && e.message);
  } finally {
    if (recorder) recorder.save();
  }
  return reporter.summary();
}

module.exports = { runLiveCheck, shapeRecorder, makeChecks, createReporter, num, tally, missingFields };
