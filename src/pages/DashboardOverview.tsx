import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichTrainingserfassung } from '@/lib/enrich';
import type { EnrichedTrainingserfassung } from '@/types/enriched';
import type { Uebungen, Trainingserfassung } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { formatDate, displayLookup } from '@/lib/formatters';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { useClock, gruss, undoToast } from '@/lib/polish';
import { tx, appLabel } from '@/i18n';
import { useState, useMemo, useCallback } from 'react';
import { format, parseISO, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, subMonths, differenceInCalendarDays, isValid, startOfWeek, endOfWeek, addDays } from 'date-fns';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import {
  useRecordOverlayStack,
  RecordOverlayHost,
  RecordHeader,
  RecordAttachments,
} from '@/components/widgets/RecordView';
import { TrainingserfassungDetails } from '@/components/details/TrainingserfassungDetails';
import { UebungenDetails } from '@/components/details/UebungenDetails';
import { TrainingserfassungDialog } from '@/components/dialogs/TrainingserfassungDialog';
import type { TrainingserfassungDialogDefaults } from '@/components/dialogs/TrainingserfassungDialog';
import { UebungenDialog } from '@/components/dialogs/UebungenDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { ChartWidget, type ChartRow } from '@/components/widgets/ChartWidget';
import {
  IconDumbbell, IconPlus, IconFlame, IconTrendingUp, IconCalendar,
  IconBarbell, IconChevronLeft, IconChevronRight,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';

export type OverlayItem =
  | { type: 'uebungen'; record: Uebungen }
  | { type: 'trainingserfassung'; record: EnrichedTrainingserfassung };

// ── Heatmap helpers ─────────────────────────────────────────────────────────

function buildHeatmap(trainings: Trainingserfassung[], year: number, month: number) {
  // Map of 'yyyy-MM-dd' → set count
  const counts = new Map<string, number>();
  for (const t of trainings) {
    if (!t.fields.datum) continue;
    try {
      const d = parseISO(t.fields.datum);
      if (!isValid(d)) continue;
      const key = format(d, 'yyyy-MM-dd');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    } catch { /* skip */ }
  }
  const monthStart = startOfMonth(new Date(year, month, 1));
  const monthEnd = endOfMonth(monthStart);
  // Pad to full weeks
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });
  return { days, counts, monthStart, monthEnd };
}

function heatTone(count: number): string {
  if (count === 0) return 'bg-muted/50 border border-border/40';
  if (count <= 2) return 'bg-primary/25';
  if (count <= 5) return 'bg-primary/55';
  if (count <= 9) return 'bg-primary/80';
  return 'bg-primary';
}

// ── Strength progress helper ────────────────────────────────────────────────

function calcProgress(trainings: Trainingserfassung[], uebungId: string): number | null {
  const sets = trainings
    .filter(t => extractRecordId(t.fields.uebung) === uebungId && t.fields.gewicht_kg != null)
    .sort((a, b) => (a.fields.datum ?? '').localeCompare(b.fields.datum ?? ''));
  if (sets.length < 2) return null;
  const first = sets[0].fields.gewicht_kg!;
  const last = sets[sets.length - 1].fields.gewicht_kg!;
  if (first === 0) return null;
  return Math.round(((last - first) / first) * 100);
}

export default function DashboardOverview() {
  const {
    uebungen, setUebungen, trainingserfassung, setTrainingserfassung,
    uebungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const clock = useClock();
  const enrichedTrainingserfassung = enrichTrainingserfassung(trainingserfassung, { uebungenMap });
  const overlay = useRecordOverlayStack<OverlayItem>();

  // ── Dialog state ────────────────────────────────────────────────────────
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<TrainingserfassungDialogDefaults | undefined>(undefined);
  const [editRecord, setEditRecord] = useState<EnrichedTrainingserfassung | undefined>(undefined);
  const [editOpen, setEditOpen] = useState(false);
  const [uebungDialogOpen, setUebungDialogOpen] = useState(false);
  const [uebungEditRecord, setUebungEditRecord] = useState<Uebungen | undefined>(undefined);

  // ── Heatmap month navigation ────────────────────────────────────────────
  const [heatmapOffset, setHeatmapOffset] = useState(0); // 0 = current month
  const heatmapDate = useMemo(() => subMonths(clock, heatmapOffset), [clock, heatmapOffset]);
  const heatmapYear = heatmapDate.getFullYear();
  const heatmapMonth = heatmapDate.getMonth();

  // ── Selected exercise for progress view ────────────────────────────────
  const [selectedUebungId, setSelectedUebungId] = useState<string | null>(null);

  // ── Quick-log: selected exercise for 2-tap flow ─────────────────────────
  const [quickUebungId, setQuickUebungId] = useState<string | null>(null);

  // ── Derived data ────────────────────────────────────────────────────────
  const today = format(clock, 'yyyy-MM-dd');
  const todaySets = useMemo(
    () => trainingserfassung.filter(t => t.fields.datum?.startsWith(today)),
    [trainingserfassung, today]
  );
  const todayExercises = useMemo(() => {
    const ids = new Set(todaySets.map(t => extractRecordId(t.fields.uebung)).filter(Boolean));
    return ids.size;
  }, [todaySets]);

  // Streak: consecutive days with at least 1 set
  const streak = useMemo(() => {
    let s = 0;
    let checkDay = new Date(clock);
    // start from today or yesterday if no today-entry
    const todayHasEntry = trainingserfassung.some(t => t.fields.datum?.startsWith(today));
    if (!todayHasEntry) checkDay = addDays(checkDay, -1);
    for (let i = 0; i < 365; i++) {
      const k = format(checkDay, 'yyyy-MM-dd');
      const hasEntry = trainingserfassung.some(t => t.fields.datum?.startsWith(k));
      if (!hasEntry) break;
      s++;
      checkDay = addDays(checkDay, -1);
    }
    return s;
  }, [trainingserfassung, clock, today]);

  // Last session info
  const lastSession = useMemo(() => {
    const sorted = [...trainingserfassung].sort((a, b) =>
      (b.fields.datum ?? '').localeCompare(a.fields.datum ?? '')
    );
    return sorted[0];
  }, [trainingserfassung]);

  // Heatmap data
  const { days, counts, monthStart, monthEnd } = useMemo(
    () => buildHeatmap(trainingserfassung, heatmapYear, heatmapMonth),
    [trainingserfassung, heatmapYear, heatmapMonth]
  );

  // Progress chart rows — for selected exercise
  const chartRows = useMemo<ChartRow<Trainingserfassung>[]>(() => {
    const base = selectedUebungId
      ? trainingserfassung.filter(t => extractRecordId(t.fields.uebung) === selectedUebungId)
      : trainingserfassung;
    return base
      .filter(t => t.fields.datum)
      .map(t => ({ id: `ts:${t.record_id}`, data: t }));
  }, [trainingserfassung, selectedUebungId]);

  // Exercises with their progress
  const exerciseProgress = useMemo(() => {
    return uebungen.map(u => ({
      uebung: u,
      progress: calcProgress(trainingserfassung, u.record_id),
      lastSet: trainingserfassung
        .filter(t => extractRecordId(t.fields.uebung) === u.record_id)
        .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))[0],
    })).filter(e => e.lastSet); // only exercises that have been done
  }, [uebungen, trainingserfassung]);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const openQuickLog = useCallback((uebungId: string) => {
    setQuickUebungId(uebungId);
    const lastSet = trainingserfassung
      .filter(t => extractRecordId(t.fields.uebung) === uebungId)
      .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))[0];
    const todayDatetime = format(clock, "yyyy-MM-dd'T'HH:mm");
    setCreateDefaults({
      uebung: uebungId,
      datum: todayDatetime,
      satz_nummer: lastSet ? (lastSet.fields.satz_nummer ?? 0) + 1 : 1,
      gewicht_kg: lastSet?.fields.gewicht_kg,
      wiederholungen: lastSet?.fields.wiederholungen,
    });
    setCreateOpen(true);
  }, [trainingserfassung, clock]);

  const handleCreate = useCallback(async (fields: Trainingserfassung['fields']) => {
    const res = await LivingAppsService.createTrainingserfassungEntry(fields as any);
    const nowStr = format(new Date(), "yyyy-MM-dd'T'HH:mm");
    const newRecord: Trainingserfassung = {
      record_id: res.record_id,
      created_at: nowStr,
      updated_at: null,
      createdat: nowStr,
      updatedat: null,
      fields: fields as Trainingserfassung['fields'],
    };
    setTrainingserfassung(prev => [...prev, newRecord]);
    setQuickUebungId(null);
    const uebName = uebungenMap.get(extractRecordId(fields.uebung ?? '') ?? '')?.fields.name ?? '';
    undoToast(tx`${uebName} — Satz erfasst`, async () => {
      await LivingAppsService.deleteTrainingserfassungEntry(res.record_id);
      setTrainingserfassung(prev => prev.filter(t => t.record_id !== res.record_id));
    });
  }, [uebungenMap, setTrainingserfassung]);

  const handleEdit = useCallback(async (fields: Trainingserfassung['fields']) => {
    if (!editRecord) return;
    const id = editRecord.record_id;
    const snapshot = trainingserfassung.find(t => t.record_id === id);
    setTrainingserfassung(prev =>
      prev.map(t => t.record_id === id ? { ...t, fields: fields as Trainingserfassung['fields'] } : t)
    );
    try {
      await LivingAppsService.updateTrainingserfassungEntry(id, fields as any);
      undoToast(tx('Satz aktualisiert'), async () => {
        if (snapshot) {
          setTrainingserfassung(prev =>
            prev.map(t => t.record_id === id ? snapshot : t)
          );
          await LivingAppsService.updateTrainingserfassungEntry(id, snapshot.fields as any);
        }
      });
    } catch {
      fetchAll();
    }
  }, [editRecord, trainingserfassung, setTrainingserfassung, fetchAll]);

  const handleCreateUebung = useCallback(async (fields: Uebungen['fields']) => {
    const res = await LivingAppsService.createUebungenEntry(fields as any);
    const nowStr2 = format(new Date(), "yyyy-MM-dd'T'HH:mm");
    const newRecord: Uebungen = {
      record_id: res.record_id,
      created_at: nowStr2,
      updated_at: null,
      createdat: nowStr2,
      updatedat: null,
      fields: fields as Uebungen['fields'],
    };
    setUebungen(prev => [...prev, newRecord]);
    undoToast(tx`${fields.name ?? ''} — Übung angelegt`, async () => {
      await LivingAppsService.deleteUebungenEntry(res.record_id);
      setUebungen(prev => prev.filter(u => u.record_id !== res.record_id));
    });
  }, [setUebungen]);

  // ── ALL hooks ABOVE early returns ────────────────────────────────────────
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  // ── Context line ─────────────────────────────────────────────────────────
  const grussText = gruss(clock);
  const contextLine = trainingserfassung.length === 0
    ? tx('Fang an, dein erstes Training zu erfassen.')
    : todaySets.length > 0
    ? tx`Heute: ${todaySets.length} Sätze in ${todayExercises} Übungen.`
    : lastSession
    ? (() => {
        const lastDatum = lastSession.fields.datum;
        const daysDiff = lastDatum ? differenceInCalendarDays(clock, parseISO(lastDatum)) : null;
        const lastUebName = uebungenMap.get(extractRecordId(lastSession.fields.uebung ?? '') ?? '')?.fields.name ?? '';
        return daysDiff === 1
          ? tx`Gestern: ${lastUebName} — jetzt wieder Zeit!`
          : daysDiff != null
          ? tx`Letztes Training vor ${daysDiff} Tagen.`
          : tx('Kein Training heute — leg los!');
      })()
    : tx('Kein Training heute — leg los!');

  // ── Empty state ──────────────────────────────────────────────────────────
  if (uebungen.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{grussText}</h1>
          <p className="text-muted-foreground mt-1">{tx('Richte deinen Fitnesstracker ein.')}</p>
        </div>
        <div className="rounded-2xl border border-dashed border-border bg-card flex flex-col items-center justify-center py-16 gap-4 text-center px-6">
          <IconDumbbell size={48} className="text-muted-foreground" stroke={1.5} />
          <div>
            <p className="font-semibold text-foreground text-lg">{tx('Noch keine Übungen angelegt')}</p>
            <p className="text-muted-foreground text-sm mt-1">{tx('Füge zuerst deine Übungen hinzu, dann kannst du trainieren.')}</p>
          </div>
          <Button onClick={() => setUebungDialogOpen(true)} className="mt-2">
            <IconPlus size={16} className="shrink-0 mr-2" />
            {tx('Erste Übung anlegen')}
          </Button>
        </div>
        <UebungenDialog
          open={uebungDialogOpen}
          onClose={() => setUebungDialogOpen(false)}
          onSubmit={handleCreateUebung}
          enablePhotoScan={AI_PHOTO_SCAN['Uebungen']}
          enablePhotoLocation={AI_PHOTO_LOCATION['Uebungen']}
        />
      </div>
    );
  }

  // ── KPIs ─────────────────────────────────────────────────────────────────
  const kpis = (
    <StatStrip>
      <StatStripItem
        title={tx('Heute')}
        value={todaySets.length}
        icon={<IconFlame size={16} />}
        tone={todaySets.length > 0 ? 'success' : 'default'}
      />
      <StatStripItem
        title={tx('Streak')}
        value={streak > 0 ? tx`${streak} Tage` : tx('—')}
        icon={<IconCalendar size={16} />}
        tone={streak >= 7 ? 'primary' : streak >= 3 ? 'success' : 'default'}
      />
      <StatStripItem
        title={tx('Übungen')}
        value={uebungen.length}
        icon={<IconDumbbell size={16} />}
      />
      <StatStripItem
        title={tx('Sätze gesamt')}
        value={trainingserfassung.length}
        icon={<IconBarbell size={16} />}
      />
    </StatStrip>
  );

  // ── Quick-Log panel (primary surface) ────────────────────────────────────
  const primary = (
    <div className="space-y-4">
      {/* Quick-log header */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">{tx('Satz erfassen')}</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setUebungDialogOpen(true)}>
            <IconPlus size={14} className="shrink-0 mr-1" />
            {tx('Übung')}
          </Button>
          <Button size="sm" onClick={() => {
            setCreateDefaults({ datum: format(clock, "yyyy-MM-dd'T'HH:mm") });
            setCreateOpen(true);
          }}>
            <IconPlus size={14} className="shrink-0 mr-1" />
            {tx('Satz')}
          </Button>
        </div>
      </div>

      {/* Exercise quick-tap grid — 2-tap workflow: tap exercise → dialog opens prefilled */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-3">
        {uebungen.map(u => {
          const eSets = trainingserfassung.filter(t => extractRecordId(t.fields.uebung) === u.record_id);
          const todayCount = eSets.filter(t => t.fields.datum?.startsWith(today)).length;
          const lastSet = eSets.sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))[0];
          const progress = calcProgress(trainingserfassung, u.record_id);
          const muskelLabel = displayLookup(u.fields.muskelgruppe, LOOKUP_OPTIONS['uebungen']?.['muskelgruppe']);
          return (
            <button
              key={u.record_id}
              className={`
                relative flex flex-col items-start gap-1 rounded-2xl border bg-card px-4 py-4
                text-left transition-all hover:shadow-md active:scale-[0.98]
                ${todayCount > 0 ? 'border-primary/40 bg-primary/5' : 'border-border'}
              `}
              onClick={() => openQuickLog(u.record_id)}
            >
              {todayCount > 0 && (
                <span className="absolute top-3 right-3 flex items-center justify-center min-w-[20px] h-5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold px-1.5">
                  {todayCount}
                </span>
              )}
              <span className="text-sm font-semibold text-foreground leading-tight pr-6 truncate w-full">{u.fields.name ?? '—'}</span>
              <span className="text-xs text-muted-foreground">{muskelLabel}</span>
              {lastSet && (
                <span className="text-xs text-muted-foreground mt-0.5">
                  {lastSet.fields.gewicht_kg != null ? tx`${lastSet.fields.gewicht_kg} kg` : ''}{lastSet.fields.gewicht_kg != null && lastSet.fields.wiederholungen != null ? ' · ' : ''}{lastSet.fields.wiederholungen != null ? tx`${lastSet.fields.wiederholungen} Wdh.` : ''}
                </span>
              )}
              {progress != null && (
                <span className={`text-xs font-medium mt-0.5 flex items-center gap-0.5 ${progress > 0 ? 'text-green-600' : progress < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                  <IconTrendingUp size={12} className="shrink-0" />
                  {progress > 0 ? tx`+${progress}%` : tx`${progress}%`}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Today's sets list */}
      {todaySets.length > 0 && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border">
            <h3 className="text-sm font-semibold text-foreground">{tx('Heutige Sätze')}</h3>
          </div>
          <div className="divide-y divide-border">
            {[...todaySets]
              .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))
              .slice(0, 10)
              .map(t => {
                const enriched = enrichedTrainingserfassung.find(e => e.record_id === t.record_id);
                return (
                  <button
                    key={t.record_id}
                    className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/50 transition-colors"
                    onClick={() => enriched && overlay.replace({ type: 'trainingserfassung', record: enriched })}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">
                        {enriched?.uebungName ?? appLabel('uebungen')} {t.fields.satz_nummer != null ? tx`Satz ${t.fields.satz_nummer}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t.fields.gewicht_kg != null ? tx`${t.fields.gewicht_kg} kg` : ''}
                        {t.fields.gewicht_kg != null && t.fields.wiederholungen != null ? ' · ' : ''}
                        {t.fields.wiederholungen != null ? tx`${t.fields.wiederholungen} Wdh.` : ''}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground ml-3 shrink-0">
                      {t.fields.datum ? format(parseISO(t.fields.datum), 'HH:mm') : ''}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );

  // ── Heatmap ───────────────────────────────────────────────────────────────
  const weekdays = [tx('Mo'), tx('Di'), tx('Mi'), tx('Do'), tx('Fr'), tx('Sa'), tx('So')];
  const monthLabel = format(heatmapDate, 'MMMM yyyy');

  const aside = (
    <>
      {/* Training heatmap */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <IconCalendar size={15} className="shrink-0 text-muted-foreground" />
            {tx('Trainingskalender')}
          </h3>
          <div className="flex items-center gap-1">
            <button
              className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground"
              onClick={() => setHeatmapOffset(o => o + 1)}
              aria-label={tx('Vorheriger Monat')}
            >
              <IconChevronLeft size={14} />
            </button>
            <span className="text-xs font-medium text-foreground min-w-[90px] text-center">{monthLabel}</span>
            <button
              className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground disabled:opacity-40"
              onClick={() => setHeatmapOffset(o => o - 1)}
              disabled={heatmapOffset === 0}
              aria-label={tx('Nächster Monat')}
            >
              <IconChevronRight size={14} />
            </button>
          </div>
        </div>
        <div className="px-4 py-3">
          {/* Weekday headers */}
          <div className="grid grid-cols-7 mb-1">
            {weekdays.map((d, i) => (
              <div key={i} className="text-[10px] font-medium text-muted-foreground text-center py-0.5">{d}</div>
            ))}
          </div>
          {/* Day cells */}
          <div className="grid grid-cols-7 gap-1">
            {days.map(day => {
              const key = format(day, 'yyyy-MM-dd');
              const count = counts.get(key) ?? 0;
              const isThisMonth = day >= monthStart && day <= monthEnd;
              const isToday = isSameDay(day, clock);
              return (
                <div
                  key={key}
                  title={count > 0 ? `${format(day, 'd. MMM')}: ${count} ${count === 1 ? tx('Satz') : tx('Sätze')}` : format(day, 'd. MMM')}
                  className={`
                    aspect-square rounded-md flex items-center justify-center text-[9px] font-medium
                    ${isThisMonth ? heatTone(count) : 'bg-muted/20 text-muted-foreground/30'}
                    ${isToday ? 'ring-2 ring-primary ring-offset-1' : ''}
                    ${count > 0 && isThisMonth ? 'text-primary-foreground' : isThisMonth ? 'text-muted-foreground' : ''}
                    cursor-default select-none
                  `}
                >
                  {isThisMonth ? day.getDate() : ''}
                </div>
              );
            })}
          </div>
          {/* Legend */}
          <div className="flex items-center gap-1.5 mt-3 justify-end">
            <span className="text-[10px] text-muted-foreground">{tx('Weniger')}</span>
            {[0, 2, 5, 9, 12].map((v, i) => (
              <div key={i} className={`w-3 h-3 rounded-sm ${heatTone(v)}`} />
            ))}
            <span className="text-[10px] text-muted-foreground">{tx('Mehr')}</span>
          </div>
        </div>
      </div>

      {/* Progress chart — weight over time for selected exercise */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-4 pt-3 pb-2 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <IconTrendingUp size={15} className="shrink-0 text-muted-foreground" />
            {tx('Kraftfortschritt')}
          </h3>
          {/* Exercise selector */}
          <div className="flex flex-wrap gap-1.5 mt-2">
            <button
              className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${selectedUebungId === null ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground'}`}
              onClick={() => setSelectedUebungId(null)}
            >
              {tx('Alle')}
            </button>
            {uebungen.map(u => (
              <button
                key={u.record_id}
                className={`text-xs px-2.5 py-1 rounded-full border transition-colors truncate max-w-[120px] ${selectedUebungId === u.record_id ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground'}`}
                onClick={() => setSelectedUebungId(id => id === u.record_id ? null : u.record_id)}
              >
                {u.fields.name ?? '—'}
              </button>
            ))}
          </div>
        </div>
        <div className="px-4 py-3">
          {chartRows.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">{tx('Noch keine Daten.')}</p>
          ) : (
            <ChartWidget<Trainingserfassung>
              title={selectedUebungId
                ? tx`Gewicht — ${uebungenMap.get(selectedUebungId)?.fields.name ?? ''}`
                : tx('Gewicht über Zeit')}
              rows={chartRows}
              dimension={{
                kind: 'time',
                accessor: r => r.data.fields.datum ?? null,
                bucket: 'week',
                label: tx('Woche'),
              }}
              measure={{
                aggregate: 'avg',
                label: tx('Ø Gewicht (kg)'),
                value: r => r.data.fields.gewicht_kg ?? null,
                format: 'number',
              }}
              timeEnd={format(clock, 'yyyy-MM-dd')}
            />
          )}
        </div>
      </div>

      {/* Exercise progress overview */}
      {exerciseProgress.length > 0 && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border">
            <h3 className="text-sm font-semibold text-foreground">{tx('Stärker geworden')}</h3>
          </div>
          <div className="divide-y divide-border">
            {exerciseProgress
              .sort((a, b) => (b.progress ?? -999) - (a.progress ?? -999))
              .slice(0, 6)
              .map(({ uebung, progress, lastSet }) => (
                <button
                  key={uebung.record_id}
                  className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/50 transition-colors"
                  onClick={() => overlay.replace({ type: 'uebungen', record: uebung })}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{uebung.fields.name ?? '—'}</p>
                    <p className="text-xs text-muted-foreground">
                      {lastSet?.fields.gewicht_kg != null ? tx`Zuletzt: ${lastSet.fields.gewicht_kg} kg` : ''}
                    </p>
                  </div>
                  {progress != null && (
                    <span className={`text-sm font-bold shrink-0 ml-3 ${progress > 0 ? 'text-green-600' : progress < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {progress > 0 ? tx`+${progress}%` : tx`${progress}%`}
                    </span>
                  )}
                  {progress === null && (
                    <span className="text-xs text-muted-foreground shrink-0 ml-3">{tx('Neues Gewicht')}</span>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{grussText}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{contextLine}</p>
        </div>
      </div>

      <DashboardGrid
        variant="split"
        kpis={kpis}
        primary={primary}
        aside={aside}
      />

      {/* Dialogs */}
      <TrainingserfassungDialog
        open={createOpen}
        onClose={() => { setCreateOpen(false); setCreateDefaults(undefined); setQuickUebungId(null); }}
        onSubmit={handleCreate}
        defaultValues={createDefaults}
        uebungenList={uebungen}
        enablePhotoScan={AI_PHOTO_SCAN['Trainingserfassung']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Trainingserfassung']}
      />
      <TrainingserfassungDialog
        open={editOpen}
        onClose={() => { setEditOpen(false); setEditRecord(undefined); }}
        onSubmit={handleEdit}
        defaultValues={editRecord?.fields as TrainingserfassungDialogDefaults | undefined}
        recordId={editRecord?.record_id}
        uebungenList={uebungen}
        enablePhotoScan={AI_PHOTO_SCAN['Trainingserfassung']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Trainingserfassung']}
      />
      <UebungenDialog
        open={uebungDialogOpen}
        onClose={() => { setUebungDialogOpen(false); setUebungEditRecord(undefined); }}
        onSubmit={uebungEditRecord
          ? async (fields) => {
              const id = uebungEditRecord.record_id;
              const snapshot = uebungen.find(u => u.record_id === id);
              setUebungen(prev => prev.map(u => u.record_id === id ? { ...u, fields: fields as Uebungen['fields'] } : u));
              try {
                await LivingAppsService.updateUebungenEntry(id, fields as any);
                undoToast(tx('Übung aktualisiert'), async () => {
                  if (snapshot) {
                    setUebungen(prev => prev.map(u => u.record_id === id ? snapshot : u));
                    await LivingAppsService.updateUebungenEntry(id, snapshot.fields as any);
                  }
                });
              } catch { fetchAll(); }
            }
          : handleCreateUebung}
        defaultValues={uebungEditRecord?.fields as any}
        recordId={uebungEditRecord?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Uebungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Uebungen']}
      />

      {/* Overlay */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'trainingserfassung') {
            return (
              <>
                <RecordHeader
                  title={top.record.uebungName || appLabel('trainingserfassung')}
                  subtitle={top.record.fields.datum ? formatDate(top.record.fields.datum) : undefined}
                />
                <TrainingserfassungDetails
                  record={top.record}
                  uebungenList={uebungen}
                  onOpenUebungen={u => overlay.push({ type: 'uebungen', record: u })}
                />
              </>
            );
          }
          if (top.type === 'uebungen') {
            return (
              <>
                <RecordHeader
                  title={top.record.fields.name ?? appLabel('uebungen')}
                  subtitle={displayLookup(top.record.fields.muskelgruppe, LOOKUP_OPTIONS['uebungen']?.['muskelgruppe'])}
                />
                <UebungenDetails
                  record={top.record}
                  trainingserfassungList={trainingserfassung}
                  onOpenTrainingserfassung={t => {
                    const enriched = enrichedTrainingserfassung.find(e => e.record_id === t.record_id);
                    if (enriched) overlay.push({ type: 'trainingserfassung', record: enriched });
                  }}
                  onAddTrainingserfassung={() => {
                    setCreateDefaults({ uebung: top.record.record_id, datum: format(clock, "yyyy-MM-dd'T'HH:mm") });
                    setCreateOpen(true);
                  }}
                />
              </>
            );
          }
          return null;
        }}
        onEdit={top => {
          if (top.type === 'trainingserfassung') {
            setEditRecord(top.record);
            setEditOpen(true);
          } else if (top.type === 'uebungen') {
            setUebungEditRecord(top.record);
            setUebungDialogOpen(true);
          }
        }}
      />
    </div>
  );
}
