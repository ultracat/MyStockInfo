// ESLint — 스타일이 아니라 **타입 검사가 못 잡는 비동기 실수**를 잡으려고 둔다. 규칙은 일부러 좁게:
//   - no-floating-promises: 결과를 안 쓰는 Promise 호출(저장이 끝나기 전에 넘어가거나 거부가 묻힘). 일부러 기다리지 않을 땐 `void`.
//   - no-misused-promises(checksConditionals): `if (getX())`처럼 Promise를 조건에 쓰는 것(항상 참).
//   - await-thenable: Promise가 아닌 것을 await.
// 스타일 규칙(따옴표·세미콜론 등)은 넣지 않는다. 실행: `npm run lint`(CI도 같은 명령).
// ESLint 10은 파일마다 가장 가까운 설정을 쓴다 — 이 저장소를 다른 저장소 안에 하위 폴더로 넣어도 이 폴더의 파일엔 이 설정이 적용된다.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // ⚠ 전역 제외는 `ignores`만 든 객체여야 한다(다른 키와 섞으면 그 설정에만 적용된다).
  { ignores: ['dist/**', 'node_modules/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false, checksConditionals: true, checksSpreads: true }],
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // 테스트는 내부 파일을 봐도 되지만 이 패키지 바깥(쓰는 쪽 코드)은 가져오지 않는다.
    files: ['test/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../../**', '**/backend/src/**'], message: '테스트는 이 패키지 바깥 코드를 가져오지 않는다' }] },
      ],
    },
  }
);
