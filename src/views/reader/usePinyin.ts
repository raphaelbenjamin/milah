import { useEffect, useState } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { Batch, Reading, Review } from "../../lib/pinyin";
import type { Token } from "../../lib/types";

export interface PinyinReview {
  readings: Reading[];
  complete?: boolean;
  status?: string;
  run?: () => void;
  stop?: () => void;
}

const empty: PinyinReview = { readings: [] };

export function usePinyin(enabled: boolean, tokens: Token[], model: string) {
  const [state, setState] = useState<PinyinReview & { tokens?: Token[]; model?: string }>(empty);
  useEffect(() => {
    if (!enabled || !tokens.length) {
      setState(empty);
      return;
    }
    let worker: Worker;
    let active = true;
    let stopped = false;
    let batches: Batch[] = [];
    const pending = new Set<number>();
    const update = (patch: Partial<PinyinReview>) => {
      if (active) setState(old => ({ ...old, ...patch }));
    };
    setState({ tokens, model, readings: [], status: t("Préparation…", "Preparing pinyin…") });
    const check = async (cachedOnly: boolean) => {
      stopped = false;
      const rows: Review = [];
      let error = "";
      update({ run: undefined, stop: cachedOnly ? undefined : () => {
        stopped = true;
        update({ status: t("Arrêt après ce groupe…", "Stopping after this batch…"), stop: undefined });
      } });
      try {
        for (const index of pending) {
          if (!active || stopped) break;
          if (!cachedOnly) update({ status: t(`Groupe ${index + 1} sur ${batches.length}`, `Batch ${index + 1} of ${batches.length}`) });
          const result = await api().reviewPinyin(batches[index], model, cachedOnly);
          if (result) {
            rows.push(...result);
            pending.delete(index);
          }
        }
      } catch (reason) {
        error = errorText(reason);
      }
      if (!active) return;
      if (rows.length) worker.postMessage({ rows });
      const done = batches.length - pending.size;
      update({
        complete: !pending.size, stop: undefined,
        run: pending.size ? () => void check(false) : undefined,
        status: error || (done ? `${done} of ${batches.length} ${batches.length === 1 ? "batch" : "batches"} reviewed` : ""),
      });
    };
    const receive = ({ data }: MessageEvent<{ readings: Reading[]; batches?: Batch[] }>) => {
      update({ readings: data.readings });
      if (!data.batches) return;
      batches = data.batches;
      if (!model || !batches.length) {
        update({ status: !model ? t("Choisissez un modèle dans Réglages › IA.", "Choose a model in Settings › AI.") : "" });
        return;
      }
      batches.forEach((_, i) => pending.add(i));
      void check(true);
    };
    const failed = () => update({ status: "Pinyin unavailable." });
    // Lazy-load a blob worker so WKWebView needn't resolve a custom protocol worker URL.
    void import("../../lib/pinyin.worker?worker&inline").then(({ default: PinyinWorker }) => {
      if (!active) return;
      worker = new PinyinWorker();
      worker.onmessage = receive;
      worker.onerror = failed;
      worker.postMessage({ tokens });
    }).catch(failed);
    return () => { active = false; worker?.terminate(); };
  }, [enabled, tokens, model]);
  return enabled && state.tokens === tokens && state.model === model ? state : empty;
}
