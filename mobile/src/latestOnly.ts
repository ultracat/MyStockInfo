/** 다시 받기를 여러 번 부를 때 마지막에 부른 것의 결과만 `apply`한다 — 늦게 도착한 옛 응답이 새 값을 덮지 않게. `load`는 던지지 않아야 한다. */
export function latestOnly<T>(load: () => Promise<T>, apply: (value: T) => void): () => Promise<void> {
  let latest = 0;
  return async () => {
    const id = ++latest;
    const value = await load();
    if (id === latest) apply(value);
  };
}
