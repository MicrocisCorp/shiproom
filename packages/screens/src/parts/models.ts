// The models the vendors' tools offer, as the engine reports them, with the lookups the screens need.
import { useMemo } from "react";
import type { ProviderId } from "@shiproom/domain";
import { modelName, modelOf, reasoningFor, type Provider } from "@shiproom/protocol";
import { useStore } from "../state/store";

export function useModels() {
  const { models, providers } = useStore().state;
  return useMemo(() => {
    // One entry for each vendor, in the order their tools are listed.
    const vendors: Provider[] = [];
    for (const p of providers) if (!vendors.some((v) => v.id === p.id)) vendors.push(p);
    return {
      models, vendors,
      modelOf: (id: string) => modelOf(models, id),
      modelName: (id: string, provider?: ProviderId) => modelName(models, id, provider),
      reasoningFor: (model: string, wanted?: string) => reasoningFor(models, model, wanted),
      vendorName: (id: ProviderId) => vendors.find((v) => v.id === id)?.name ?? id,
    };
  }, [models, providers]);
}
