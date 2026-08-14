import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { format, parseISO, isToday, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, subMonths, addMonths } from 'date-fns';
import { dateFnsLocale } from '@/i18n';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichTrainingserfassung } from '@/lib/enrich';
import type { EnrichedTrainingserfassung } from '@/types/enriched';
import type { Uebungen, Trainingserfassung } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { DashboardGrid } from '@/components/DashboardGrid';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { useClock, gruss, undoToast } from '@/lib/polish';
import { tx, appLabel, fieldLabel } from '@/i18n';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import {
  RecordOverlayHost,
  RecordHeader,
  useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { TrainingserfassungDialog, type TrainingserfassungDialogDefaults } from '@/components/dialogs/TrainingserfassungDialog';
import { UebungenDialog, type UebungenDialogDefaults } from '@/components/dialogs/UebungenDialog';
import { TrainingserfassungDetails } from '@/components/details/TrainingserfassungDetails';
import { UebungenDetails } from '@/components/details/UebungenDetails';
import {
  IconBarbell,
  IconFlame,
  IconChevronLeft,
  IconChevronRight,
  IconTrendingUp,
  IconPlus,
  IconCheck,
  IconActivity,
} from '@tabler/icons-react';

export type OverlayItem =
  | { type: 'uebungen'; record: Uebungen }
  | { type: 'trainingserfassung'; record: EnrichedTrainingserfassung };

export default function DashboardOverview() {
  const {
    uebungen, trainingserfassung,
    uebungenMap,
    loading, error, fetchAll,
    setTrainingserfassung,
  } = useDashboardData();

  const enrichedTrainingserfassung = enrichTrainingserfassung(trainingserfassung, { uebungenMap });
  const clock = useClock();
  const overlay = useRecordOverlayStack<OverlayItem>();

  // Quick-log state
  const [selectedUebungId, setSelectedUebungId] = useState<string | null>(null);
  const [quickWeight, setQuickWeight] = useState<number | ''>('');
  const [quickReps, setQuickReps] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);
  const [justLogged, setJustLogged] = useState(false);

  // Dialog state
  const [trainDialog, setTrainDialog] = useState(false);
  const [trainDefaults, setTrainDefaults] = useState<TrainingserfassungDialogDefaults | undefined>();
  const [trainEditId, setTrainEditId] = useState<string | undefined>();
  const [uebungDialog, setUebungDialog] = useState(false);
  const [uebungDefaults, setUebungDefaults] = useState<UebungenDialogDefaults | undefined>();
  const [uebungEditId, setUebungEditId] = useState<string | undefined>();

  // Heatmap month navigation
  const [heatmapMonth, setHeatmapMonth] = useState<Date>(startOfMonth(clock));

  // Strength progress: selected exercise for the chart
  const [strengthUebungId, setStrengthUebungId] = useState<string | null>(null);

  // Strength data — must be above early returns (useMemo is a hook)
  const strengthData = useMemo(() => {
    const eid = strengthUebungId;
    if (!eid) return [];
    const sets = trainingserfassung
      .filter(r => extractRecordId(r.fields.uebung) === eid && r.fields.datum && r.fields.gewicht_kg != null)
      .sort((a, b) => (a.fields.datum ?? '').localeCompare(b.fields.datum ?? ''));
    const byDay = new Map<string, number>();
    sets.forEach(r => {
      const d = format(parseISO(r.fields.datum!), 'yyyy-MM-dd');
      const w = r.fields.gewicht_kg ?? 0;
      byDay.set(d, Math.max(byDay.get(d) ?? 0, w));
    });
    return Array.from(byDay.entries()).map(([day, weight]) => ({ day, weight }));
  }, [trainingserfassung, strengthUebungId]);

  const strengthPercent = useMemo(() => {
    if (strengthData.length < 2) return null;
    const first = strengthData[0].weight;
    const last = strengthData[strengthData.length - 1].weight;
    if (first === 0) return null;
    return Math.round(((last - first) / first) * 100);
  }, [strengthData]);

  // ─── All hooks above early returns ───
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  // ─── Plain derivations below ───

  const todayKey = format(clock, 'yyyy-MM-dd');

  // Today's sets
  const todaySets = trainingserfassung.filter(r =>
    r.fields.datum && format(parseISO(r.fields.datum), 'yyyy-MM-dd') === todayKey
  );
  const todayExerciseCount = new Set(todaySets.map(r => extractRecordId(r.fields.uebung))).size;

  // This week's training days
  const weekStart = format(clock, 'yyyy-MM-dd');
  const sevenDaysAgo = format(new Date(clock.getTime() - 6 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd');
  const thisWeekDays = new Set(
    trainingserfassung
      .filter(r => r.fields.datum && format(parseISO(r.fields.datum), 'yyyy-MM-dd') >= sevenDaysAgo && format(parseISO(r.fields.datum), 'yyyy-MM-dd') <= weekStart)
      .map(r => format(parseISO(r.fields.datum!), 'yyyy-MM-dd'))
  );

  // Total sets recorded
  const totalSets = trainingserfassung.length;

  // Next set number for the selected exercise today
  const nextSetNumber = selectedUebungId
    ? todaySets.filter(r => extractRecordId(r.fields.uebung) === selectedUebungId).length + 1
    : 1;

  // Last weight/reps for selected exercise (to prefill)
  const lastSetForExercise = selectedUebungId
    ? [...trainingserfassung]
        .filter(r => extractRecordId(r.fields.uebung) === selectedUebungId)
        .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))
        .at(0)
    : null;

  // Heatmap: sets per day in the displayed month
  const heatmapDays = eachDayOfInterval({
    start: startOfMonth(heatmapMonth),
    end: endOfMonth(heatmapMonth),
  });
  const setsPerDay = new Map<string, number>();
  trainingserfassung.forEach(r => {
    if (!r.fields.datum) return;
    const d = format(parseISO(r.fields.datum), 'yyyy-MM-dd');
    setsPerDay.set(d, (setsPerDay.get(d) ?? 0) + 1);
  });
  const maxSetsDay = Math.max(1, ...Array.from(setsPerDay.values()));

  // Quick log handler
  const handleQuickLog = async () => {
    if (!selectedUebungId || quickWeight === '' || quickReps === '') return;
    setSaving(true);
    const datum = format(clock, "yyyy-MM-dd'T'HH:mm");
    const fields = {
      datum,
      uebung: createRecordUrl(APP_IDS.UEBUNGEN, selectedUebungId),
      satz_nummer: nextSetNumber,
      gewicht_kg: Number(quickWeight),
      wiederholungen: Number(quickReps),
    };
    // Optimistic update
    const tempId = `_temp_${Date.now()}`;
    const tempRecord: Trainingserfassung = {
      record_id: tempId,
      created_at: datum,
      updated_at: null,
      createdat: datum,
      updatedat: null,
      fields: {
        datum,
        uebung: createRecordUrl(APP_IDS.UEBUNGEN, selectedUebungId),
        satz_nummer: nextSetNumber,
        gewicht_kg: Number(quickWeight),
        wiederholungen: Number(quickReps),
      },
    };
    setTrainingserfassung(prev => [...prev, tempRecord]);
    setJustLogged(true);
    setTimeout(() => setJustLogged(false), 1500);
    try {
      const result = await LivingAppsService.createTrainingserfassungEntry(fields);
      // Replace temp record with real one
      const realRecord: Trainingserfassung = {
        record_id: result.record_id,
        created_at: datum,
        updated_at: null,
        createdat: datum,
        updatedat: null,
        fields: {
          datum,
          uebung: createRecordUrl(APP_IDS.UEBUNGEN, selectedUebungId),
          satz_nummer: nextSetNumber,
          gewicht_kg: Number(quickWeight),
          wiederholungen: Number(quickReps),
        },
      };
      setTrainingserfassung(prev => prev.map(r => r.record_id === tempId ? realRecord : r));
      undoToast(
        tx`Satz ${nextSetNumber} erfasst`,
        async () => {
          setTrainingserfassung(prev => prev.filter(r => r.record_id === result.record_id));
          await LivingAppsService.deleteTrainingserfassungEntry(result.record_id);
        }
      );
      // Increment weight slightly or keep same for next set suggestion
      setQuickReps('');
    } catch {
      setTrainingserfassung(prev => prev.filter(r => r.record_id !== tempId));
      await fetchAll();
    } finally {
      setSaving(false);
    }
  };

  // Heatmap month name
  const heatmapMonthLabel = format(heatmapMonth, 'MMMM yyyy', { locale: dateFnsLocale() });

  // Weekday headers for heatmap (Mon-Sun)
  const weekdayLabels = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  // First day of month (0=Sun,1=Mon...) → offset for Mon-start grid
  const firstDayOffset = (startOfMonth(heatmapMonth).getDay() + 6) % 7;

  // Strength chart dimensions
  const svgW = 280, svgH = 80;
  const strengthMaxW = Math.max(1, ...strengthData.map(d => d.weight));
  const strengthMinW = Math.min(...strengthData.map(d => d.weight));

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {todaySets.length > 0
              ? tx`${todaySets.length} Sätze heute · ${todayExerciseCount} Übungen`
              : tx`Noch kein Training heute — leg los!`}
          </p>
        </div>
        <button
          onClick={() => { setTrainDefaults(undefined); setTrainEditId(undefined); setTrainDialog(true); }}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm active:scale-95 transition-transform"
        >
          <IconPlus size={16} className="shrink-0" />
          <span>{tx('Eintrag')}</span>
        </button>
      </div>

      <DashboardGrid
        variant="wide"
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Heute')}
              value={todaySets.length}
              icon={<IconBarbell size={16} />}
              tone={todaySets.length > 0 ? 'success' : 'default'}
            />
            <StatStripItem
              title={tx('Diese Woche')}
              value={thisWeekDays.size}
              icon={<IconFlame size={16} />}
              tone={thisWeekDays.size >= 3 ? 'success' : thisWeekDays.size >= 1 ? 'primary' : 'default'}
            />
            <StatStripItem
              title={tx('Übungen')}
              value={uebungen.length}
              icon={<IconActivity size={16} />}
            />
            <StatStripItem
              title={tx('Sätze gesamt')}
              value={totalSets}
              icon={<IconTrendingUp size={16} />}
            />
          </StatStrip>
        }
        primary={
          <div className="rounded-[27px] bg-card shadow-lg overflow-hidden">
            <div className="px-5 pt-5 pb-4 border-b border-border">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                {tx('Schnellerfassung')}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {tx('Übung wählen → Gewicht & Wiederholungen → Satz speichern')}
              </p>
            </div>

            {/* Step 1: Exercise selector */}
            <div className="px-5 pt-4 pb-2">
              <p className="text-xs font-medium text-muted-foreground mb-2">{tx('Schritt 1 — Übung wählen')}</p>
              {uebungen.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed border-border p-6 text-center">
                  <IconBarbell size={32} className="mx-auto mb-2 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground mb-3">{tx('Noch keine Übungen angelegt')}</p>
                  <button
                    onClick={() => { setUebungDefaults(undefined); setUebungEditId(undefined); setUebungDialog(true); }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary active:scale-95 transition-transform"
                  >
                    <IconPlus size={14} />
                    {tx('Erste Übung anlegen')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {uebungen.map(u => {
                    const isSelected = selectedUebungId === u.record_id;
                    const todaySetCount = todaySets.filter(r => extractRecordId(r.fields.uebung) === u.record_id).length;
                    return (
                      <button
                        key={u.record_id}
                        onClick={() => {
                          setSelectedUebungId(u.record_id);
                          // Prefill last weight for this exercise
                          const last = [...trainingserfassung]
                            .filter(r => extractRecordId(r.fields.uebung) === u.record_id)
                            .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))
                            .at(0);
                          if (last?.fields.gewicht_kg != null) setQuickWeight(last.fields.gewicht_kg);
                          if (last?.fields.wiederholungen != null) setQuickReps(last.fields.wiederholungen);
                        }}
                        className={`relative flex flex-col items-start rounded-xl p-3 text-left transition-all active:scale-95 ${
                          isSelected
                            ? 'bg-primary text-primary-foreground shadow-md'
                            : 'bg-muted/60 text-foreground hover:bg-muted'
                        }`}
                      >
                        <span className="text-sm font-semibold leading-tight truncate w-full">{u.fields.name}</span>
                        <span className={`text-xs mt-0.5 ${isSelected ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                          {u.fields.muskelgruppe?.label ?? ''}
                        </span>
                        {todaySetCount > 0 && (
                          <span className={`absolute top-2 right-2 text-[10px] font-bold rounded-full px-1.5 py-0.5 ${
                            isSelected ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/10 text-primary'
                          }`}>
                            {todaySetCount}×
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => { setUebungDefaults(undefined); setUebungEditId(undefined); setUebungDialog(true); }}
                    className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border p-3 text-muted-foreground hover:border-primary hover:text-primary transition-colors active:scale-95"
                  >
                    <IconPlus size={20} className="shrink-0" />
                    <span className="text-xs mt-1">{tx('Neu')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Step 2: Weight & Reps */}
            {selectedUebungId && (
              <div className="px-5 py-4 border-t border-border">
                <p className="text-xs font-medium text-muted-foreground mb-3">
                  {tx`Schritt 2 — Satz ${nextSetNumber}`}
                  {lastSetForExercise && (
                    <span className="ml-2 text-muted-foreground/70">
                      {tx`(letztes Mal: ${lastSetForExercise.fields.gewicht_kg ?? '—'} kg × ${lastSetForExercise.fields.wiederholungen ?? '—'})`}
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  {/* Weight input */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-1.5 block">{fieldLabel('trainingserfassung', 'gewicht_kg')} {tx('(kg)')}</label>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setQuickWeight(v => Math.max(0, Number(v) - 2.5))}
                        className="w-9 h-12 rounded-lg bg-muted text-foreground font-bold text-lg active:scale-95 transition-transform shrink-0"
                      >−</button>
                      <input
                        type="number"
                        min="0"
                        step="2.5"
                        value={quickWeight}
                        onChange={e => setQuickWeight(e.target.value === '' ? '' : Number(e.target.value))}
                        className="flex-1 h-12 rounded-lg bg-muted text-center text-lg font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary min-w-0"
                        placeholder="0"
                      />
                      <button
                        onClick={() => setQuickWeight(v => Number(v) + 2.5)}
                        className="w-9 h-12 rounded-lg bg-muted text-foreground font-bold text-lg active:scale-95 transition-transform shrink-0"
                      >+</button>
                    </div>
                  </div>
                  {/* Reps input */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-1.5 block">{fieldLabel('trainingserfassung', 'wiederholungen')}</label>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setQuickReps(v => Math.max(1, Number(v) - 1))}
                        className="w-9 h-12 rounded-lg bg-muted text-foreground font-bold text-lg active:scale-95 transition-transform shrink-0"
                      >−</button>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={quickReps}
                        onChange={e => setQuickReps(e.target.value === '' ? '' : Number(e.target.value))}
                        className="flex-1 h-12 rounded-lg bg-muted text-center text-lg font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary min-w-0"
                        placeholder="0"
                      />
                      <button
                        onClick={() => setQuickReps(v => Number(v) + 1)}
                        className="w-9 h-12 rounded-lg bg-muted text-foreground font-bold text-lg active:scale-95 transition-transform shrink-0"
                      >+</button>
                    </div>
                  </div>
                </div>

                {/* Log button */}
                <button
                  onClick={handleQuickLog}
                  disabled={saving || quickWeight === '' || quickReps === ''}
                  className={`w-full h-14 rounded-2xl font-bold text-base transition-all active:scale-95 flex items-center justify-center gap-2 ${
                    justLogged
                      ? 'bg-success/20 text-success'
                      : 'bg-primary text-primary-foreground shadow-md disabled:opacity-40 disabled:cursor-not-allowed'
                  }`}
                >
                  {justLogged ? (
                    <>
                      <IconCheck size={20} className="shrink-0" />
                      {tx('Gespeichert!')}
                    </>
                  ) : saving ? (
                    tx('Speichert…')
                  ) : (
                    <>
                      <IconBarbell size={20} className="shrink-0" />
                      {tx`Satz ${nextSetNumber} speichern`}
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Today's log summary */}
            {todaySets.length > 0 && (
              <div className="px-5 pb-5 pt-3 border-t border-border">
                <p className="text-xs font-medium text-muted-foreground mb-2">{tx('Heutige Sätze')}</p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {[...enrichedTrainingserfassung]
                    .filter(r => r.fields.datum && format(parseISO(r.fields.datum), 'yyyy-MM-dd') === todayKey)
                    .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''))
                    .map(r => (
                      <button
                        key={r.record_id}
                        onClick={() => overlay.replace({ type: 'trainingserfassung', record: r })}
                        className="w-full flex items-center gap-3 rounded-lg px-3 py-2 bg-muted/50 hover:bg-muted text-left transition-colors"
                      >
                        <span className="text-xs font-semibold text-muted-foreground w-6 shrink-0">
                          {r.fields.satz_nummer}×
                        </span>
                        <span className="flex-1 text-sm font-medium text-foreground truncate min-w-0">
                          {r.uebungName || appLabel('uebungen')}
                        </span>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {r.fields.gewicht_kg} {tx('kg ×')} {r.fields.wiederholungen}
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        }
        aside={
          <>
            {/* Heatmap */}
            <div className="rounded-[27px] bg-card shadow-lg p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {tx('Trainings-Heatmap')}
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setHeatmapMonth(m => startOfMonth(subMonths(m, 1)))}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors"
                  >
                    <IconChevronLeft size={16} className="shrink-0" />
                  </button>
                  <span className="text-xs font-medium text-foreground min-w-[7rem] text-center">
                    {heatmapMonthLabel}
                  </span>
                  <button
                    onClick={() => setHeatmapMonth(m => startOfMonth(addMonths(m, 1)))}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground transition-colors"
                  >
                    <IconChevronRight size={16} className="shrink-0" />
                  </button>
                </div>
              </div>

              {/* Weekday headers */}
              <div className="grid grid-cols-7 gap-1 mb-1">
                {weekdayLabels.map(d => (
                  <div key={d} className="text-center text-[10px] font-medium text-muted-foreground">{d}</div>
                ))}
              </div>

              {/* Day cells */}
              <div className="grid grid-cols-7 gap-1">
                {/* Empty cells for offset */}
                {Array.from({ length: firstDayOffset }).map((_, i) => (
                  <div key={`empty-${i}`} />
                ))}
                {heatmapDays.map(day => {
                  const dayKey = format(day, 'yyyy-MM-dd');
                  const count = setsPerDay.get(dayKey) ?? 0;
                  const intensity = count === 0 ? 0 : Math.max(0.15, count / maxSetsDay);
                  const isCurrentDay = isSameDay(day, clock);
                  return (
                    <div
                      key={dayKey}
                      title={count > 0 ? tx`${count} Sätze` : undefined}
                      className={`aspect-square rounded-md flex items-center justify-center text-[10px] font-medium transition-all ${
                        isCurrentDay ? 'ring-2 ring-primary ring-offset-1' : ''
                      }`}
                      style={{
                        backgroundColor: count === 0
                          ? 'hsl(var(--muted))'
                          : `hsl(var(--primary) / ${intensity})`,
                        color: count === 0 ? 'hsl(var(--muted-foreground))' : intensity > 0.5 ? 'hsl(var(--primary-foreground))' : 'hsl(var(--primary))',
                      }}
                    >
                      {day.getDate()}
                    </div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex items-center gap-1.5 mt-3 justify-end">
                <span className="text-[10px] text-muted-foreground">{tx('Wenig')}</span>
                {[0.1, 0.3, 0.5, 0.7, 1.0].map(v => (
                  <div
                    key={v}
                    className="w-3.5 h-3.5 rounded-sm"
                    style={{ backgroundColor: v === 0.1 ? 'hsl(var(--muted))' : `hsl(var(--primary) / ${v})` }}
                  />
                ))}
                <span className="text-[10px] text-muted-foreground">{tx('Viel')}</span>
              </div>
            </div>

            {/* Strength progress */}
            <div className="rounded-[27px] bg-card shadow-lg p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                {tx('Stärkefortschritt')}
              </h2>
              {uebungen.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tx('Noch keine Übungen vorhanden')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {uebungen.map(u => (
                      <button
                        key={u.record_id}
                        onClick={() => setStrengthUebungId(id => id === u.record_id ? null : u.record_id)}
                        className={`text-xs rounded-full px-2.5 py-1 font-medium transition-all active:scale-95 ${
                          strengthUebungId === u.record_id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground hover:bg-muted/80'
                        }`}
                      >
                        {u.fields.name}
                      </button>
                    ))}
                  </div>

                  {strengthUebungId === null ? (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      {tx('Übung auswählen um Fortschritt zu sehen')}
                    </p>
                  ) : strengthData.length < 2 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      {strengthData.length === 0
                        ? tx('Noch keine Daten für diese Übung')
                        : tx('Mindestens 2 Trainingstage benötigt')}
                    </p>
                  ) : (
                    <>
                      {/* Progress headline */}
                      <div className="flex items-baseline gap-2 mb-3">
                        <span className={`text-3xl font-bold ${strengthPercent !== null && strengthPercent >= 0 ? 'text-success' : 'text-destructive'}`}>
                          {strengthPercent !== null && strengthPercent >= 0 ? '+' : ''}{strengthPercent ?? 0}%
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {tx`${strengthData[0].weight} → ${strengthData[strengthData.length - 1].weight} kg`}
                        </span>
                      </div>

                      {/* Mini sparkline */}
                      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full" style={{ height: svgH }}>
                        <defs>
                          <linearGradient id="strength-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.3" />
                            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        {strengthData.length >= 2 && (() => {
                          const pad = 4;
                          const range = strengthMaxW - strengthMinW || 1;
                          const pts = strengthData.map((d, i) => {
                            const x = pad + (i / (strengthData.length - 1)) * (svgW - 2 * pad);
                            const y = svgH - pad - ((d.weight - strengthMinW) / range) * (svgH - 2 * pad);
                            return `${x},${y}`;
                          });
                          const pathD = `M ${pts.join(' L ')}`;
                          const areaD = `M ${pts[0]} L ${pts.join(' L ')} L ${pad + (svgW - 2 * pad)},${svgH} L ${pad},${svgH} Z`;
                          return (
                            <>
                              <path d={areaD} fill="url(#strength-grad)" />
                              <path d={pathD} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              {strengthData.map((d, i) => {
                                const x = pad + (i / (strengthData.length - 1)) * (svgW - 2 * pad);
                                const y = svgH - pad - ((d.weight - strengthMinW) / range) * (svgH - 2 * pad);
                                return <circle key={i} cx={x} cy={y} r="3" fill="hsl(var(--primary))" />;
                              })}
                            </>
                          );
                        })()}
                      </svg>

                      <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                        <span>{format(parseISO(strengthData[0].day), 'dd.MM.', { locale: dateFnsLocale() })}</span>
                        <span>{format(parseISO(strengthData[strengthData.length - 1].day), 'dd.MM.', { locale: dateFnsLocale() })}</span>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </>
        }
      />

      {/* Overlay host */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'uebungen') {
            return (
              <>
                <RecordHeader title={top.record.fields.name ?? appLabel('uebungen')} />
                <UebungenDetails
                  record={top.record}
                  trainingserfassungList={trainingserfassung}
                  onOpenTrainingserfassung={r => {
                    const enriched = enrichedTrainingserfassung.find(e => e.record_id === r.record_id);
                    if (enriched) overlay.push({ type: 'trainingserfassung', record: enriched });
                  }}
                  onAddTrainingserfassung={() => {
                    setTrainDefaults({ uebung: top.record.record_id });
                    setTrainEditId(undefined);
                    setTrainDialog(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'trainingserfassung') {
            return (
              <>
                <RecordHeader
                  title={top.record.uebungName || appLabel('trainingserfassung')}
                  subtitle={top.record.fields.datum ? format(parseISO(top.record.fields.datum), 'dd.MM.yyyy HH:mm', { locale: dateFnsLocale() }) : undefined}
                />
                <TrainingserfassungDetails
                  record={top.record}
                  uebungenList={uebungen}
                  onOpenUebungen={u => overlay.push({ type: 'uebungen', record: u })}
                />
              </>
            );
          }
          return null;
        }}
        onEdit={top => {
          if (top.type === 'trainingserfassung') {
            setTrainDefaults(undefined);
            setTrainEditId(top.record.record_id);
            setTrainDialog(true);
          } else if (top.type === 'uebungen') {
            setUebungDefaults(undefined);
            setUebungEditId(top.record.record_id);
            setUebungDialog(true);
          }
        }}
      />

      {/* Trainingserfassung dialog */}
      <TrainingserfassungDialog
        open={trainDialog}
        onClose={() => setTrainDialog(false)}
        defaultValues={trainDefaults}
        recordId={trainEditId}
        uebungenList={uebungen}
        enablePhotoScan={AI_PHOTO_SCAN['Trainingserfassung']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Trainingserfassung']}
        onSubmit={async fields => {
          if (trainEditId) {
            await LivingAppsService.updateTrainingserfassungEntry(trainEditId, fields);
          } else {
            await LivingAppsService.createTrainingserfassungEntry(fields);
          }
          await fetchAll();
        }}
      />

      {/* Uebungen dialog */}
      <UebungenDialog
        open={uebungDialog}
        onClose={() => setUebungDialog(false)}
        defaultValues={uebungDefaults}
        recordId={uebungEditId}
        enablePhotoScan={AI_PHOTO_SCAN['Uebungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Uebungen']}
        onSubmit={async fields => {
          if (uebungEditId) {
            await LivingAppsService.updateUebungenEntry(uebungEditId, fields);
          } else {
            await LivingAppsService.createUebungenEntry(fields);
          }
          await fetchAll();
        }}
      />
    </div>
  );
}
