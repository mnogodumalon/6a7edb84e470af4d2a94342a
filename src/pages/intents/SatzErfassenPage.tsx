/**
 * Satz erfassen — 2-Schritt-Wizard.
 * Steps: 1) Übung wählen → 2) Satz eingeben (Datum, Satznummer, Gewicht, Wiederholungen, Notiz).
 * Reads: uebungen, trainingserfassung. Writes: trainingserfassung (createTrainingserfassungEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */

import { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { IconBarbell, IconCheck, IconPlus } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Uebungen } from '@/types/app';
import { tx } from '@/i18n';

export default function SatzErfassenPage() {
  const { uebungen, trainingserfassung, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedUebung, setSelectedUebung] = useState<Uebungen | null>(null);
  const [datum, setDatum] = useState(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
  const [satzNummer, setSatzNummer] = useState('1');
  const [gewichtKg, setGewichtKg] = useState('');
  const [wiederholungen, setWiederholungen] = useState('');
  const [notiz, setNotiz] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState(0);
  const [lastSatzNummer, setLastSatzNummer] = useState(1);

  // Today's date prefix for filtering today's sets
  const todayPrefix = format(new Date(), 'yyyy-MM-dd');

  // Auto-suggest satz_nummer: count today's sets for selected Übung + 1
  const suggestedSatzNummer = useMemo(() => {
    if (!selectedUebung) return 1;
    const todaySets = trainingserfassung.filter(t => {
      const datum = t.fields.datum ?? '';
      const uebungUrl = t.fields.uebung ?? '';
      return datum.startsWith(todayPrefix) && uebungUrl.includes(selectedUebung.record_id);
    });
    return todaySets.length + 1;
  }, [selectedUebung, trainingserfassung, todayPrefix]);

  // Last logged weight for selected Übung (most recent by datum descending)
  const lastGewicht = useMemo(() => {
    if (!selectedUebung) return null;
    const sets = trainingserfassung
      .filter(t => (t.fields.uebung ?? '').includes(selectedUebung.record_id) && t.fields.gewicht_kg != null)
      .sort((a, b) => (b.fields.datum ?? '').localeCompare(a.fields.datum ?? ''));
    return sets[0]?.fields.gewicht_kg ?? null;
  }, [selectedUebung, trainingserfassung]);

  const handleSelectUebung = (id: string) => {
    const found = uebungen.find(u => u.record_id === id) ?? null;
    setSelectedUebung(found);
    // Pre-fill step 2 fields based on selected Übung context
    // satz_nummer will be set in the step 2 render via suggestedSatzNummer
    setSatzNummer(String(suggestedSatzNummer));
    setGewichtKg(lastGewicht != null ? String(lastGewicht) : '');
    setWiederholungen('');
    setNotiz('');
    setSaveError(null);
    setStep(2);
  };

  // When step 2 mounts after selecting, sync satz_nummer suggestion
  const handleStepChange = (newStep: number) => {
    if (newStep === 2 && selectedUebung) {
      setSatzNummer(String(suggestedSatzNummer));
      if (lastGewicht != null && gewichtKg === '') {
        setGewichtKg(String(lastGewicht));
      }
    }
    setStep(newStep);
  };

  const handleSave = async () => {
    if (!selectedUebung) return;
    setSaving(true);
    setSaveError(null);
    try {
      await LivingAppsService.createTrainingserfassungEntry({
        datum,
        uebung: createRecordUrl(APP_IDS.UEBUNGEN, selectedUebung.record_id),
        satz_nummer: satzNummer ? Number(satzNummer) : undefined,
        gewicht_kg: gewichtKg ? Number(gewichtKg) : undefined,
        wiederholungen: wiederholungen ? Number(wiederholungen) : undefined,
        notiz: notiz || undefined,
      });
      await fetchAll();
      setSuccessCount(prev => prev + 1);
      setLastSatzNummer(Number(satzNummer));
      setStep(3);
    } catch {
      setSaveError(tx('Fehler beim Speichern. Bitte erneut versuchen.'));
    } finally {
      setSaving(false);
    }
  };

  const handleNochEinenSatz = () => {
    const nextSatz = lastSatzNummer + 1;
    setSatzNummer(String(nextSatz));
    setWiederholungen('');
    setNotiz('');
    setSaveError(null);
    setStep(2);
  };

  const handleReset = () => {
    setSelectedUebung(null);
    setDatum(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    setSatzNummer('1');
    setGewichtKg('');
    setWiederholungen('');
    setNotiz('');
    setSaveError(null);
    setSuccessCount(0);
    setStep(1);
  };

  return (
    <IntentWizardShell
      title={tx('Satz erfassen')}
      subtitle={tx('Übung wählen und Trainingsdaten eingeben')}
      steps={[{ label: tx('Übung wählen') }, { label: tx('Satz eingeben') }, { label: tx('Fertig') }]}
      currentStep={step}
      onStepChange={handleStepChange}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Schritt 1 — Übung wählen */}
      {step === 1 && (
        <EntitySelectStep
          items={uebungen.map(u => ({
            id: u.record_id,
            title: u.fields.name ?? '',
            subtitle: u.fields.muskelgruppe?.label,
            icon: <IconBarbell size={20} className="text-primary" />,
            status: u.fields.muskelgruppe
              ? { key: u.fields.muskelgruppe.key, label: u.fields.muskelgruppe.label }
              : undefined,
          }))}
          onSelect={handleSelectUebung}
          searchPlaceholder={tx('Übung suchen …')}
          emptyText={tx('Keine Übung gefunden')}
          emptyIcon={<IconBarbell size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Schritt 2 — Satz eingeben */}
      {step === 2 && (
        selectedUebung ? (
          <div className="space-y-6">
            {/* Kontext: gewählte Übung */}
            <div className="flex items-center gap-3 rounded-2xl bg-secondary p-4">
              <IconBarbell size={24} className="text-primary shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold truncate">{selectedUebung.fields.name}</p>
                {selectedUebung.fields.muskelgruppe && (
                  <StatusBadge
                    statusKey={selectedUebung.fields.muskelgruppe.key}
                    label={selectedUebung.fields.muskelgruppe.label}
                    className="mt-1"
                  />
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto shrink-0"
                onClick={() => setStep(1)}
              >
                {tx('Ändern')}
              </Button>
            </div>

            {/* Mini-Form */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="datum">{tx('Datum & Uhrzeit')}</Label>
                <Input
                  id="datum"
                  type="datetime-local"
                  value={datum}
                  onChange={e => setDatum(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="satz_nummer">{tx('Satznummer')}</Label>
                <Input
                  id="satz_nummer"
                  type="number"
                  min={1}
                  value={satzNummer}
                  onChange={e => setSatzNummer(e.target.value)}
                  placeholder="1"
                />
                <p className="text-xs text-muted-foreground">
                  {tx('Heute bereits')} {suggestedSatzNummer - 1} {tx('Sätze dieser Übung erfasst')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="gewicht_kg">{tx('Gewicht (kg)')}</Label>
                  <Input
                    id="gewicht_kg"
                    type="number"
                    min={0}
                    step={0.5}
                    value={gewichtKg}
                    onChange={e => setGewichtKg(e.target.value)}
                    placeholder={lastGewicht != null ? String(lastGewicht) : '0'}
                  />
                  {lastGewicht != null && !gewichtKg && (
                    <p className="text-xs text-muted-foreground">
                      {tx('Letztes Mal:')} {lastGewicht} {tx('kg')}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wiederholungen">{tx('Wiederholungen')}</Label>
                  <Input
                    id="wiederholungen"
                    type="number"
                    min={1}
                    value={wiederholungen}
                    onChange={e => setWiederholungen(e.target.value)}
                    placeholder="10"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="notiz">
                  {tx('Notiz')}
                  <span className="ml-1 text-xs text-muted-foreground">({tx('optional')})</span>
                </Label>
                <Input
                  id="notiz"
                  value={notiz}
                  onChange={e => setNotiz(e.target.value)}
                  placeholder={tx('z. B. Sauberste Ausführung bisher …')}
                />
              </div>
            </div>

            {saveError && (
              <p className="text-sm text-destructive">{saveError}</p>
            )}

            <Button
              className="w-full"
              disabled={saving || !datum || !wiederholungen}
              onClick={handleSave}
            >
              {saving ? tx('Speichert …') : tx('Satz speichern')}
            </Button>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">
              {tx('Dieser Schritt braucht eine Übung aus Schritt 1.')}
            </p>
            <Button variant="outline" onClick={() => setStep(1)}>
              {tx('Neu starten')}
            </Button>
          </div>
        )
      )}

      {/* Schritt 3 — Fertig */}
      {step === 3 && (
        <div className="flex flex-col items-center text-center gap-6 py-8">
          <div className="rounded-full bg-primary/10 p-5">
            <IconCheck size={40} className="text-primary" />
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">
              {tx('Satz erfasst!')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {selectedUebung?.fields.name} — {tx('Satz')} {lastSatzNummer}
              {successCount > 1 && (
                <span> · {successCount} {tx('Sätze in dieser Session')}</span>
              )}
            </p>
          </div>

          <div className="flex flex-col gap-3 w-full max-w-xs">
            <Button onClick={handleNochEinenSatz} className="w-full">
              <IconPlus size={16} className="shrink-0 mr-2" />
              {tx('Noch einen Satz')}
            </Button>
            <Button variant="outline" onClick={handleReset} className="w-full">
              {tx('Neue Übung erfassen')}
            </Button>
            <a href="#/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
              {tx('Fertig — zum Dashboard')}
            </a>
          </div>
        </div>
      )}
    </IntentWizardShell>
  );
}
