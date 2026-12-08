/**
 * 라이트/다크/시스템 테마 모드 상태.
 * 선택은 localStorage에 저장하고, 첫 렌더 전에 읽어 깜빡임을 피합니다.
 * index.html의 인라인 스크립트도 같은 키를 읽어 data-theme을 먼저 겁니다.
 */
export type ThemeModeChoice = 'system' | 'light' | 'dark';

export const THEME_MODE_STORAGE_KEY = 'halo-web-theme-mode';

export function loadThemeMode(): ThemeModeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // localStorage 접근 불가 환경에서는 기본값 사용
  }
  return 'system';
}

export function saveThemeMode(mode: ThemeModeChoice) {
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // 저장 실패해도 현재 세션에서는 적용됨
  }
}
