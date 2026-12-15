import { useSyncExternalStore } from "react";
import { getConsent, subscribeConsent, type StoredConsent } from "./consent";

/** Live consent state; null until the visitor decides. */
export function useConsent(): StoredConsent | null {
  return useSyncExternalStore(subscribeConsent, getConsent, () => null);
}
