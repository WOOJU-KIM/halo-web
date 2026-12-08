import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

// Astryx 스타일 로드 순서: fonts → reset → astryx-base → theme
import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './index.css';

import App from './App.tsx';
import {
  loadThemeMode,
  saveThemeMode,
  type ThemeModeChoice,
} from './theme-mode';

function Root() {
  const [mode, setMode] = useState<ThemeModeChoice>(loadThemeMode);

  const changeMode = (next: ThemeModeChoice) => {
    saveThemeMode(next);
    setMode(next);
  };

  return (
    <Theme theme={neutralTheme} mode={mode}>
      <App themeMode={mode} onThemeModeChange={changeMode} />
    </Theme>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
