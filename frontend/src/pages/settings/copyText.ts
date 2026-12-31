/**
 * 화면에 없는 글(가려 둔 토큰 등)을 클립보드에 넣는다. navigator.clipboard는 앱이 브라우저 권한을 전부 거절해서(electron main의
 * denyAllPermissions) 쓸 수 없다 — `copy` 이벤트에 글을 실어 보낸다. 누른 직후(몇 초 안)에만 된다.
 */
export function copyText(text: string): boolean {
  let done = false;
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    e.clipboardData?.setData('text/plain', text);
    done = e.clipboardData !== null;
  };
  document.addEventListener('copy', onCopy, { capture: true, once: true });
  try {
    document.execCommand('copy');
  } finally {
    document.removeEventListener('copy', onCopy, { capture: true });
  }
  return done;
}
