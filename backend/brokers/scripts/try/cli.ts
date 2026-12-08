// `npm run try -- <증권사>` 진입점 — 터미널 입출력만 여기 있다(판단은 try.ts, 테스트는 test/tryCli.test.ts).
import readline from 'node:readline/promises';
import { main, type TryIo } from './try';

/** 비밀값 입력 — 화면에 찍지 않는다(붙여 넣기도 된다). Ctrl+C는 그만둔다. */
function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  let value = '';
  return new Promise((resolve) => {
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on('data', onData);
  });
}

const io: TryIo = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  async ask(question, opts) {
    if (opts.hidden) return askHidden(question);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  },
};

main(process.argv.slice(2), process.env, io).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
