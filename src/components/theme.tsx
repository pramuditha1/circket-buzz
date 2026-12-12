"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { Toaster } from "sonner";
import { Segmented } from "@/components/ui/choice";

export type ThemePref = "light" | "dark" | "system";

const KEY = "crease-theme";
const EVENT = "crease-theme-change";

/** Runs in <head> before first paint so there's no light/dark flash. Keep in sync with `applyTheme`. */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${KEY}")||"light";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")}catch(e){}})()`;

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    // Default is light: easier to read in sunlight at the ground. "system" stays available.
    return v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}

function systemDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && systemDark());
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* storage blocked: theme still applies for this visit */
  }
  applyTheme(pref);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  mq.addEventListener("change", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
    mq.removeEventListener("change", cb);
  };
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, readPref, () => "light");
}

function subscribeToThemeAttr(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}

export function useResolvedTheme(): "light" | "dark" {
  return useSyncExternalStore(
    subscribeToThemeAttr,
    () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light"),
    () => "light",
  );
}

/** Keeps the page in sync when the OS theme changes while on "System". */
export function ThemeSync() {
  const pref = useThemePref();
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [pref]);
  return null;
}

export function ThemePicker() {
  const pref = useThemePref();
  return (
    <Segmented
      label="Theme"
      value={pref}
      onChange={setThemePref}
      options={[
        { value: "light", label: "Light", icon: <Sun /> },
        { value: "dark", label: "Dark", icon: <Moon /> },
        { value: "system", label: "Auto", icon: <Monitor /> },
      ]}
    />
  );
}

export function ThemedToaster() {
  const theme = useResolvedTheme();
  return <Toaster theme={theme} position="top-center" richColors closeButton />;
}
