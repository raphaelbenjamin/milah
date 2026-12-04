import "open-glass-ui/styles.css";
import "./proto-shared.css";
import { useCallback, useEffect, useState } from "react";
import { EditorialPrototype } from "./EditorialPrototype";
import { ImmersivePrototype } from "./ImmersivePrototype";
import { ProtoPicker, type ProtoVariantMeta } from "./ProtoPicker";
import { WorkbenchPrototype } from "./WorkbenchPrototype";
import { useProtoData } from "./useProtoData";

const VARIANTS: readonly ProtoVariantMeta[] = [
  { id: 1, label: "Editorial", subtitle: "Apple Books / Music — warm floating source list & serif reader" },
  { id: 2, label: "Workbench", subtitle: "Finder / Linear — compact density, sortable table & split inspector" },
  { id: 3, label: "Immersive", subtitle: "Content-First — zero sidebar, full-bleed canvas & bottom glass dock" },
];

function initialVariantId(): number {
  const params = new URLSearchParams(window.location.search);
  const raw = Number(params.get("v"));
  return raw >= 1 && raw <= VARIANTS.length ? raw : 1;
}

export default function PrototypeHarness() {
  const data = useProtoData();
  const [variantId, setVariantId] = useState<number>(initialVariantId);
  const [replayNonce, setReplayNonce] = useState(0);

  const selectVariant = useCallback((id: number) => {
    setVariantId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("v", String(id));
    window.history.replaceState(null, "", url.toString());
  }, []);

  const replay = useCallback(() => {
    setReplayNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    (window as unknown as Record<string, unknown>).__proto = {
      setVariant: selectVariant,
      replay,
      getData: () => data,
    };
  }, [selectVariant, replay, data]);

  if (!data.ready) {
    return (
      <div
        className="proto-root"
        data-appearance={data.appearance}
        style={{ display: "grid", placeItems: "center", fontSize: 13, color: "var(--proto-fg-muted)" }}
      >
        Loading Milah workspace…
      </div>
    );
  }

  return (
    <>
      <div key={`${variantId}-${replayNonce}`} className="proto-variant-stage">
        {variantId === 1 && <EditorialPrototype data={data} />}
        {variantId === 2 && <WorkbenchPrototype data={data} />}
        {variantId === 3 && <ImmersivePrototype data={data} />}
      </div>

      <ProtoPicker
        variants={VARIANTS}
        activeId={variantId}
        onSelect={selectVariant}
        onReplay={replay}
        position={variantId === 3 ? "top" : "bottom"}
      />
    </>
  );
}
