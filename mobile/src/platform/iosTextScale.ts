import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { iosTextScales } from '../view/textScale';

// iOS 전용 — 앱 안 플러그인 `MyStockTextScale`(ios/App/App/CapacitorView.swift)의 배율을 <html>의 CSS 변수로 둔다(mobile.css가 읽는다).

interface TextScalePlugin {
  getScale(): Promise<{ scale: number }>;
  addListener(event: 'change', listener: (data: { scale: number }) => void): Promise<PluginListenerHandle>;
}

function apply({ scale }: { scale: number }): void {
  const { text, compact } = iosTextScales(scale);
  document.documentElement.style.setProperty('--text-scale', String(text));
  document.documentElement.style.setProperty('--compact-text-scale', String(compact));
}

/** 앱이 켜질 때 한 번. 실패하면 기본 크기로 둔다(오류 종류만 로그). */
export function followIosTextSize(): void {
  const plugin = registerPlugin<TextScalePlugin>('MyStockTextScale');
  const failed = (err: unknown) => console.error('[mobile] 글자 크기를 읽지 못했습니다:', err instanceof Error ? err.name : typeof err);
  plugin.addListener('change', apply).catch(failed);
  plugin.getScale().then(apply, failed);
}
