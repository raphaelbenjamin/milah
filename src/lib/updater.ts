import { create } from "zustand";

// Auto-updater is intentionally disabled for Milah local/private builds.
export const canUpdate = false;
type Phase = "idle" | "checking" | "available" | "installing" | "ready" | "current" | "error";

interface UpdateState {
  phase: Phase;
  version: string;
  error: string;
  check(): Promise<void>;
  install(): Promise<void>;
}

export const useUpdate = create<UpdateState>(() => ({
  phase: "idle",
  version: "",
  error: "",
  async check() {},
  async install() {},
}));
