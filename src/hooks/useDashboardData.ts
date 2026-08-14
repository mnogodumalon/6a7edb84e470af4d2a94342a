import { useState, useEffect, useMemo, useCallback } from 'react';
import type { Uebungen, Trainingserfassung } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';
import { t } from '@/i18n';

/** Dashboard data + the OPTIMISTIC-WRITE API.
 *
 *  The per-entity setters (`set<Entity>`) are exported for exactly one job:
 *  optimistic updates on drag writes (onEventDrop / onEventResize /
 *  onCardMove). Call the setter FIRST — the bar/card lands instantly — then
 *  fire the PATCH in the background and call `fetchAll()` ONLY in the catch.
 *  Never await the PATCH before updating state (the UI freezes for the full
 *  round-trip on every drag) and never refetch after a successful write.
 *  There is no other mechanism (no `__optimistic`, no `mutate`).
 */
export function useDashboardData() {
  const [uebungen, setUebungen] = useState<Uebungen[]>([]);
  const [trainingserfassung, setTrainingserfassung] = useState<Trainingserfassung[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchAll = useCallback(async () => {
    setError(null);
    try {
      const [uebungenData, trainingserfassungData] = await Promise.all([
        LivingAppsService.getUebungen(),
        LivingAppsService.getTrainingserfassung(),
      ]);
      setUebungen(uebungenData);
      setTrainingserfassung(trainingserfassungData);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(t('data_load_failed')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Silent background refresh (no loading state change → no flicker)
  useEffect(() => {
    async function silentRefresh() {
      try {
        const [uebungenData, trainingserfassungData] = await Promise.all([
          LivingAppsService.getUebungen(),
          LivingAppsService.getTrainingserfassung(),
        ]);
        setUebungen(uebungenData);
        setTrainingserfassung(trainingserfassungData);
      } catch {
        // silently ignore — stale data is better than no data
      }
    }
    function handleRefresh() { void silentRefresh(); }
    window.addEventListener('dashboard-refresh', handleRefresh);
    return () => window.removeEventListener('dashboard-refresh', handleRefresh);
  }, []);

  const uebungenMap = useMemo(() => {
    const m = new Map<string, Uebungen>();
    uebungen.forEach(r => m.set(r.record_id, r));
    return m;
  }, [uebungen]);

  return { uebungen, setUebungen, trainingserfassung, setTrainingserfassung, loading, error, fetchAll, uebungenMap };
}