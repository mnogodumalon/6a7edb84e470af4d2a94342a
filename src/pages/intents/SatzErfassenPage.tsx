/**
 * Satz erfassen — 2-Schritt-Wizard für mobile Trainingserfassung.
 * Steps: 1) Übung wählen → 2) Satz-Details eingeben & speichern.
 * Reads: uebungen, trainingserfassung. Writes: trainingserfassung (createTrainingserfassungEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */
import { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { IconDumbbell, IconCheck, IconPlus } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Uebungen } from '@/types/app';
import { tx } from '@/i18n';

export default function SatzErfassenPage() {
  const { uebungen, trainingserfassung, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedUebung, setSelectedUebung] = useState<Uebungen | null>(null);

  // Step 2 form state
  const [datum, setDatum] = useState(() => format(new Date(), "yyyy-MM-dd'T'HH:mm"));
  const [gewichtKg, setGewichtKg] = useState('');
  const [wiederholungen, setWiederholungen] = useState('');
  const [notiz, setNotiz] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedSatzNummer, setSavedSatzNummer] = useState<number | null>(null);
  const [didSave, setDidSave] = useState(false);

  // Compute today's date string for comparison (yyyy-MM-dd)
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  // Compute satz_nummer for the selected exercise (count of today's sets for this exercise + 1)
  const satzNummer = useMemo(() => {
    if (!selectedUebung) return 1;
    const uebungUrl = createRecordUrl(APP_IDS.UEBUNGEN, selectedUebung.record_id);
    const todayCount = trainingserfassung.filter(t => {
      const datumVal = t.fields.datum ?? '';
      const datumDay = datumVal.length >= 10 ? datumVal.slice(0, 10) : '';
      return datumDay === todayStr && t.fields.uebung === uebungUrl;
    }).length;
    return todayCount + 1;
  }, [selectedUebung, trainingserfassung, todayStr]);

  // Find last (highest) weight for selected exercise as placeholder
  const lastGewicht = useMemo(() => {
    if (!selectedUebung) return null;
    const uebungUrl = createRecordUrl(APP_IDS.UEBUNGEN, selectedUebung.record_id);
    const weights = trainingserfassung
      .filter(t => t.fields.uebung === uebungUrl && t.fields.gewicht_kg != null)
      .map(t => t.fields.gewicht_kg as number);
    if (weights.length === 0) return null;
    return Math.max(...weights);
  }, [selectedUebung, trainingserfassung]);

  const handleUebungSelect = (id: string) => {
    const uebung = uebungen.find(u => u.record_id === id) ?? null;
    setSelectedUebung(uebung);
    // Reset step 2 form
    setDatum(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    setGewichtKg('');
    setWiederholungen('');
    setNotiz('');
    setSaveError(null);
    setDidSave(false);
    setSavedSatzNummer(null);
    setStep(2);
  };

  const handleSave = async () => {
    if (!selectedUebung) return;
    const gewicht = parseFloat(gewichtKg);
    const wdh = parseInt(wiederholungen, 10);
    if (!gewichtKg || isNaN(gewicht) || !wiederholungen || isNaN(wdh)) {
      setSaveError(tx('Bitte Gewicht und Wiederholungen eingeben.'));
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await LivingAppsService.createTrainingserfassungEntry({
        datum,
        uebung: createRecordUrl(APP_IDS.UEBUNGEN, selectedUebung.record_id),
        satz_nummer: satzNummer,
        gewicht_kg: gewicht,
        wiederholungen: wdh,
        notiz: notiz || undefined,
      });
      await fetchAll();
      setSavedSatzNummer(satzNummer);
      setDidSave(true);
    } catch {
      setSaveError(tx('Fehler beim Speichern. Bitte erneut versuchen.'));
    } finally {
      setSaving(false);
    }
  };

  const handleWeitererSatz = () => {
    setGewichtKg('');
    setWiederholungen('');
    setNotiz('');
    setDatum(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    setSaveError(null);
    setDidSave(false);
    setSavedSatzNummer(null);
  };

  const handleNeueUebung = () => {
    setSelectedUebung(null);
    setGewichtKg('');
    setWiederholungen('');
    setNotiz('');
    setDatum(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    setSaveError(null);
    setDidSave(false);
    setSavedSatzNummer(null);
    setStep(1);
  };

  return (
    <IntentWizardShell
      title={tx('Satz erfassen')}
      subtitle={tx('Trainingsset in 2 Schritten eintragen')}
      steps={[{ label: tx('Übung') }, { label: tx('Satz-Details') }]}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Step 1 — Übung wählen */}
      {step === 1 && (
        <EntitySelectStep
          items={uebungen.map(u => ({
            id: u.record_id,
            title: u.fields.name ?? '',
            subtitle: u.fields.muskelgruppe?.label,
            icon: <IconDumbbell size={20} className="text-primary" />,
          }))}
          onSelect={handleUebungSelect}
          searchPlaceholder={tx('Übung suchen …')}
          emptyText={tx('Keine Übungen gefunden')}
          emptyIcon={<IconDumbbell size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Step 2 — Satz-Details eingeben */}
      {step === 2 && (
        <div className="space-y-5">
          {!selectedUebung ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-sm text-muted-foreground">
                {tx('Dieser Schritt braucht die Auswahl aus Schritt 1.')}
              </p>
              <Button variant="outline" onClick={() => setStep(1)}>
                {tx('Neu starten')}
              </Button>
            </div>
          ) : didSave ? (
            /* Erfolgs-Feedback */
            <div className="space-y-4">
              <div className="rounded-2xl bg-primary/10 border border-primary/20 p-5 flex flex-col items-center gap-3 text-center">
                <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/20">
                  <IconCheck size={28} className="text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    {tx('Satz gespeichert!')}
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {selectedUebung.fields.name} — {tx('Satz')} {savedSatzNummer}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <Button
                  className="w-full"
                  onClick={handleWeitererSatz}
                >
                  <IconPlus size={16} className="shrink-0 mr-2" />
                  {tx('Weiterer Satz')}
                </Button>
                <Button variant="outline" className="w-full" onClick={handleNeueUebung}>
                  {tx('Neue Übung')}
                </Button>
                <a href="#/" className="block text-center text-sm text-muted-foreground underline-offset-4 hover:underline mt-1">
                  {tx('Zurück zum Dashboard')}
                </a>
              </div>
            </div>
          ) : (
            /* Satz-Formular */
            <div className="space-y-4">
              {/* Kontext-Karte */}
              <div className="rounded-2xl border bg-card p-4 flex items-center gap-3">
                <IconDumbbell size={22} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold truncate">{selectedUebung.fields.name}</p>
                  {selectedUebung.fields.muskelgruppe && (
                    <p className="text-xs text-muted-foreground">{selectedUebung.fields.muskelgruppe.label}</p>
                  )}
                </div>
                <div className="ml-auto shrink-0 text-right">
                  <p className="text-xs text-muted-foreground">{tx('Satz')}</p>
                  <p className="text-2xl font-bold text-primary leading-none">{satzNummer}</p>
                </div>
              </div>

              {/* Datum */}
              <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">
                  {tx('Datum & Uhrzeit')}
                </label>
                <Input
                  type="datetime-local"
                  value={datum}
                  onChange={e => setDatum(e.target.value)}
                  className="w-full"
                />
              </div>

              {/* Gewicht */}
              <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">
                  {tx('Gewicht (kg)')} <span className="text-destructive">*</span>
                </label>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={gewichtKg}
                  onChange={e => setGewichtKg(e.target.value)}
                  placeholder={lastGewicht != null ? String(lastGewicht) : tx('z. B. 80')}
                  className="w-full text-lg"
                  min={0}
                  step={0.5}
                />
                {lastGewicht != null && (
                  <p className="text-xs text-muted-foreground">
                    {tx('Zuletzt')}: {lastGewicht} {tx('kg')}
                  </p>
                )}
              </div>

              {/* Wiederholungen */}
              <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">
                  {tx('Wiederholungen')} <span className="text-destructive">*</span>
                </label>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={wiederholungen}
                  onChange={e => setWiederholungen(e.target.value)}
                  placeholder={tx('z. B. 10')}
                  className="w-full text-lg"
                  min={1}
                  step={1}
                />
              </div>

              {/* Notiz */}
              <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">
                  {tx('Notiz')} <span className="text-xs text-muted-foreground">({tx('optional')})</span>
                </label>
                <Textarea
                  value={notiz}
                  onChange={e => setNotiz(e.target.value)}
                  placeholder={tx('z. B. Technik, Gefühl, …')}
                  className="w-full resize-none"
                  rows={2}
                />
              </div>

              {saveError && (
                <p className="text-sm text-destructive">{saveError}</p>
              )}

              <Button
                className="w-full"
                onClick={handleSave}
                disabled={saving || !gewichtKg || !wiederholungen}
              >
                {saving ? tx('Speichern …') : tx('Satz speichern')}
              </Button>

              <Button variant="ghost" className="w-full" onClick={handleNeueUebung}>
                {tx('Andere Übung wählen')}
              </Button>
            </div>
          )}
        </div>
      )}
    </IntentWizardShell>
  );
}
