import { create } from "zustand";
import { api, isTauri } from "./api";
import { isMobile, isWindows } from "./platform";

export const canUpdate = isTauri && !isMobile && !isWindows;
type Phase = "idle" | "checking" | "available" | "installing" | "ready" | "current" | "error";

interface UpdateState {
  phase: Phase;
  version: string;
  releaseUrl: string;
  canInstall: boolean;
  blockedReason: string;
  stage: string;
  percent: number;
  error: string;
  check(): Promise<void>;
  install(): Promise<void>;
}

export const useUpdate = create<UpdateState>((set, get) => ({
  phase: "idle",
  version: "",
  releaseUrl: "",
  canInstall: true,
  blockedReason: "",
  stage: "",
  percent: 0,
  error: "",
  async check() {
    if (!canUpdate || ["checking", "installing", "ready"].includes(get().phase)) return;
    set({ phase: "checking", error: "", stage: "", percent: 0 });
    try {
      const info = await api().appUpdateCheck();
      if (info.available) {
        set({
          phase: "available",
          version: info.version,
          releaseUrl: info.release_url,
          canInstall: info.can_install,
          blockedReason: info.install_blocked_reason,
          error: "",
        });
      } else {
        set({
          phase: "current",
          version: info.version || info.current_version,
          releaseUrl: info.release_url,
          canInstall: info.can_install,
          blockedReason: info.install_blocked_reason,
          error: "",
        });
      }
    } catch (error) {
      set({ phase: "error", error: String(error) });
    }
  },
  async install() {
    const state = get();
    if (!canUpdate || state.phase !== "available") return;
    if (!state.canInstall) {
      if (state.releaseUrl) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(state.releaseUrl);
      }
      return;
    }
    set({ phase: "installing", error: "", stage: "downloading", percent: 0 });
    try {
      await api().appUpdateInstall((progress) => {
        set({ stage: progress.stage, percent: progress.percent });
      });
      set({ phase: "ready", stage: "ready", percent: 100, error: "" });
    } catch (error) {
      set({ phase: "error", error: String(error) });
    }
  },
}));
