import { useMemo, useState } from 'react';
import { useApiResource } from '../../../useApiResource';

const DATA_FAILED = "SEPA's flood information could not load.";
const NONE = [];

/** One entry per value of `key`, in the order floods.json lists them. */
const unique = (scenarios, key) => [...new Map(scenarios.map((item) => [item[key], item])).values()];

/**
 * The chosen SEPA scenario (?flood=id). Sources and likelihoods come only from floods.json, so
 * whatever is left out of the build is left out here. Off, or an unknown id, draws nothing. Nothing is asked for before it is `wanted`.
 */
export function useFlood({ entry, update, wardText, wanted }) {
  const file = useApiResource(wanted ? '/data/city3d/floods.json' : null, DATA_FAILED, { external: true });
  const data = file.data?.tiles && file.data.scenarios?.length ? file.data : null;
  const status = file.status === 'ready' && !data ? 'error' : file.status;
  const scenarios = data?.scenarios ?? NONE;
  const scenario = scenarios.find(({ id }) => id === entry.flood) ?? null;
  // The likelihood stays chosen while floods are off.
  const [preferred, setPreferred] = useState(null);
  // The tile source gets a new id, and so fresh requests, each time its tiles are left (floods off or
  // another likelihood, by a choice or by Back) or retried. A failure noted against the old id never
  // shows against the new tiles.
  const [{ tileset, epoch }, setTiles] = useState({ tileset: null, epoch: 0 });
  const current = scenario?.likelihood ?? null;
  if (current !== tileset) setTiles({ tileset: current, epoch: tileset ? epoch + 1 : epoch });
  const likelihood = scenario?.likelihood ?? preferred ?? scenarios[0]?.likelihood ?? null;
  const blocks = (scenario && wardText.data?.floods?.[scenario.id]?.blocks) || NONE;

  const mapState = useMemo(() => (scenario ? {
    id: scenario.id,
    likelihood: scenario.likelihood,
    sourceId: `flood-${scenario.likelihood}${epoch ? `-${epoch}` : ''}`,
    sourceLayer: scenario.source_layer,
    tiles: data.tiles.replace('{likelihood}', scenario.tileset),
    minzoom: data.minzoom,
    maxzoom: data.maxzoom,
    bounds: data.bounds,
    blocks,
  } : null), [data, scenario, blocks, epoch]);

  const show = (source, chosen) => update({
    flood: scenarios.find((item) => item.source === source && item.likelihood === chosen)?.id ?? null,
  });

  return {
    status,
    data,
    sources: unique(scenarios, 'source'),
    likelihoods: unique(scenarios, 'likelihood'),
    scenario,
    likelihood,
    mapState,
    /** A source id, or null for off. */
    selectSource: (source) => {
      setPreferred(likelihood);
      show(source, likelihood);
    },
    selectLikelihood: (chosen) => {
      setPreferred(chosen);
      if (scenario) show(scenario.source, chosen);
    },
    retry: file.retry,
    retryTiles: () => setTiles((tiles) => ({ ...tiles, epoch: tiles.epoch + 1 })),
  };
}
