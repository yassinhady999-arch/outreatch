import { useSyncExternalStore } from "react";

/**
 * Light or dark conversations (like WhatsApp's dark mode), chosen with the switch on a
 * conversation and kept in this browser. Every open chat follows the same choice.
 */
export type ChatTheme = "light" | "dark";

const KEY = "mersal:chat-theme";
const CHANGED = "mersal:chat-theme-changed";
/** the choice made on this page (it also works where the browser keeps nothing) */
let chosen: ChatTheme | null = null;

function read(): ChatTheme {
  if (chosen) return chosen;
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribe(onChange: () => void) {
  // another tab changed it: take its choice
  const sync = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    chosen = null;
    onChange();
  };
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", sync);
  };
}

export function useChatTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => "light" as const);
  const setTheme = (next: ChatTheme) => {
    chosen = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // private mode: the choice lasts until the page closes
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return [theme, setTheme] as const;
}

/** The classes of a conversation's wall for the chosen theme. */
export const chatWall = (theme: ChatTheme) =>
  theme === "dark" ? "chat-wall chat-dark" : "chat-wall";
