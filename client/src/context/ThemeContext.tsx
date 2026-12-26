import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemeId = 'midnight' | 'ivory' | 'arena' | 'turf';

export const THEME_STORAGE_KEY = 'krikbuzz_theme';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  colorScheme: 'dark' | 'light';
  themeColor: string;
  swatches: [string, string, string, string];
  chart: {
    grid: string;
    axis: string;
    tooltipBg: string;
    tooltipBorder: string;
    tooltipText: string;
    series1: string;
    series2: string;
    inProgress: string;
  };
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  midnight: {
    id: 'midnight',
    name: 'Stadium Midnight',
    description: 'Deep slate broadcast night mode',
    colorScheme: 'dark',
    themeColor: '#090E17',
    swatches: ['#090E17', '#131C2B', '#10B981', '#38BDF8'],
    chart: {
      grid: '#223047',
      axis: '#94A3B8',
      tooltipBg: '#192438',
      tooltipBorder: '#2A3A54',
      tooltipText: '#F8FAFC',
      series1: '#10B981',
      series2: '#38BDF8',
      inProgress: '#F59E0B',
    },
  },
  ivory: {
    id: 'ivory',
    name: 'Ivory Pavilion',
    description: 'Crisp daytime test-match editorial',
    colorScheme: 'light',
    themeColor: '#F5F6F8',
    swatches: ['#F5F6F8', '#FFFFFF', '#047857', '#B7791F'],
    chart: {
      grid: '#DCE1E8',
      axis: '#475569',
      tooltipBg: '#FFFFFF',
      tooltipBorder: '#CBD5E1',
      tooltipText: '#142033',
      series1: '#047857',
      series2: '#B7791F',
      inProgress: '#D97706',
    },
  },
  arena: {
    id: 'arena',
    name: 'Electric Arena',
    description: 'Modern T20 floodlit indigo',
    colorScheme: 'dark',
    themeColor: '#090B19',
    swatches: ['#090B19', '#171B32', '#38BDF8', '#A78BFA'],
    chart: {
      grid: '#283052',
      axis: '#9EAAC8',
      tooltipBg: '#1E2340',
      tooltipBorder: '#343D66',
      tooltipText: '#F8FAFC',
      series1: '#38BDF8',
      series2: '#A78BFA',
      inProgress: '#FBBF24',
    },
  },
  turf: {
    id: 'turf',
    name: 'Royal Turf',
    description: 'Heritage outfield green & gold',
    colorScheme: 'dark',
    themeColor: '#071510',
    swatches: ['#071510', '#12271E', '#4ADE80', '#D6B66D'],
    chart: {
      grid: '#234235',
      axis: '#9DB8A9',
      tooltipBg: '#173227',
      tooltipBorder: '#2C5141',
      tooltipText: '#F2F8F4',
      series1: '#4ADE80',
      series2: '#D6B66D',
      inProgress: '#EAB308',
    },
  },
};

export const THEME_LIST: ThemeDefinition[] = [
  THEMES.midnight,
  THEMES.ivory,
  THEMES.arena,
  THEMES.turf,
];

function isValidThemeId(value: string | null): value is ThemeId {
  return value === 'midnight' || value === 'ivory' || value === 'arena' || value === 'turf';
}

function readStoredTheme(): ThemeId {
  if (typeof window === 'undefined') return 'midnight';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeId(saved) ? saved : 'midnight';
  } catch {
    return 'midnight';
  }
}

export function applyThemeToDocument(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const def = THEMES[themeId];
  const root = document.documentElement;
  root.dataset.theme = def.id;
  root.style.colorScheme = def.colorScheme;
  if (def.colorScheme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', def.themeColor);
  }
}

interface ThemeContextValue {
  theme: ThemeId;
  definition: ThemeDefinition;
  setTheme: (next: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => readStoredTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeId) => {
    if (!isValidThemeId(next)) return;
    setThemeState(next);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      definition: THEMES[theme],
      setTheme,
    }),
    [theme, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: 'midnight',
      definition: THEMES.midnight,
      setTheme: () => undefined,
    };
  }
  return ctx;
}
