"use client";

import { useEffect } from "react";
import { create } from "zustand";

type ThemeState = {
  dark: boolean;
  setDark: (dark: boolean) => void;
  toggle: () => void;
};

export const useThemeStore = create<ThemeState>((set) => ({
  dark: false,
  setDark: (dark) => {
    try {
      localStorage.setItem("repomind-theme", dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
    set({ dark });
  },
  toggle: () =>
    set((s) => {
      const next = !s.dark;
      try {
        localStorage.setItem("repomind-theme", next ? "dark" : "light");
      } catch {
        // ignore storage errors
      }
      return { dark: next };
    }),
}));

export function useTheme() {
  const { dark, setDark, toggle } = useThemeStore();
  useEffect(() => {
    try {
      const saved = localStorage.getItem("repomind-theme");
      if (saved === "dark") setDark(true);
      else if (saved === "light") setDark(false);
    } catch {
      // ignore storage errors
    }
  }, [setDark]);
  return { dark, toggle };
}
