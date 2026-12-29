import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 639px)";
const watch = (changed: () => void) => {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

export const usePhone = () => useSyncExternalStore(watch, () => window.matchMedia(PHONE).matches, () => false);
