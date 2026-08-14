import type { EnrichedTrainingserfassung } from '@/types/enriched';
import type { Trainingserfassung, Uebungen } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveDisplay(url: unknown, map: Map<string, any>, ...fields: string[]): string {
  if (!url) return '';
  const id = extractRecordId(url);
  if (!id) return '';
  const r = map.get(id);
  if (!r) return '';
  return fields.map(f => String(r.fields[f] ?? '')).join(' ').trim();
}

interface TrainingserfassungMaps {
  uebungenMap: Map<string, Uebungen>;
}

export function enrichTrainingserfassung(
  trainingserfassung: Trainingserfassung[],
  maps: TrainingserfassungMaps
): EnrichedTrainingserfassung[] {
  return trainingserfassung.map(r => ({
    ...r,
    uebungName: resolveDisplay(r.fields.uebung, maps.uebungenMap, 'name'),
  }));
}
