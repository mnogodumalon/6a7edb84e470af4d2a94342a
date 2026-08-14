/**
 * Neue Übung anlegen — 1-Schritt-Wizard.
 * Steps: 1) Name, Muskelgruppe und optionale Beschreibung eingeben → Übung anlegen.
 * Reads: (keine — reiner Erstellungs-Flow).
 * Writes: uebungen (createUebungenEntry).
 * Composes: IntentWizardShell.
 */
import { useState } from 'react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { LivingAppsService } from '@/services/livingAppsService';
import { LOOKUP_OPTIONS } from '@/types/app';
import { tx } from '@/i18n';
import { IconCheck, IconDumbbell, IconPlus } from '@tabler/icons-react';

type Phase = 'form' | 'success';

export default function NeueUebungPage() {
  const [phase, setPhase] = useState<Phase>('form');
  const [name, setName] = useState('');
  const [muskelgruppeKey, setMuskelgruppeKey] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdName, setCreatedName] = useState('');

  const MUSKELGRUPPEN = LOOKUP_OPTIONS['uebungen']?.['muskelgruppe'] ?? [];

  const handleSubmit = async () => {
    if (!name.trim() || !muskelgruppeKey) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await LivingAppsService.createUebungenEntry({
        name: name.trim(),
        muskelgruppe: muskelgruppeKey,
        ...(beschreibung.trim() ? { beschreibung: beschreibung.trim() } : {}),
      });
      setCreatedName(name.trim());
      setPhase('success');
    } catch {
      setErrorMsg(tx('Beim Anlegen ist ein Fehler aufgetreten. Bitte erneut versuchen.'));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setName('');
    setMuskelgruppeKey('');
    setBeschreibung('');
    setErrorMsg(null);
    setPhase('form');
  };

  const canSubmit = name.trim().length > 0 && muskelgruppeKey !== '';

  return (
    <IntentWizardShell
      title={tx('Neue Übung anlegen')}
      subtitle={tx('Name, Muskelgruppe und optionale Beschreibung eingeben')}
      steps={[{ label: tx('Übung') }]}
      currentStep={1}
      onStepChange={() => undefined}
    >
      {phase === 'form' && (
        <div className="max-w-lg mx-auto space-y-6 py-4">
          {/* Name */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              {tx('Name')} <span className="text-destructive">*</span>
            </label>
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={tx('z. B. Bankdrücken')}
              autoFocus
            />
          </div>

          {/* Muskelgruppe — Button-Gruppe */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              {tx('Muskelgruppe')} <span className="text-destructive">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {MUSKELGRUPPEN.map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setMuskelgruppeKey(opt.key)}
                  className={[
                    'px-3 py-1.5 rounded-xl border text-sm font-medium transition-colors',
                    muskelgruppeKey === opt.key
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card text-foreground border-border hover:bg-secondary',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Beschreibung */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              {tx('Beschreibung')}
              <span className="ml-1 text-xs text-muted-foreground">{tx('(optional)')}</span>
            </label>
            <Textarea
              value={beschreibung}
              onChange={e => setBeschreibung(e.target.value)}
              placeholder={tx('Ausführungsbeschreibung, Hinweise …')}
              rows={3}
            />
          </div>

          {/* Fehler */}
          {errorMsg && (
            <p className="text-sm text-destructive">{errorMsg}</p>
          )}

          {/* Aktion */}
          <Button
            onClick={handleSubmit}
            disabled={!canSubmit || saving}
            className="w-full"
            size="lg"
          >
            <IconDumbbell size={18} className="shrink-0 mr-2" />
            {saving ? tx('Wird angelegt …') : tx('Übung anlegen')}
          </Button>
        </div>
      )}

      {phase === 'success' && (
        <div className="max-w-lg mx-auto py-10 flex flex-col items-center text-center space-y-6">
          <div className="rounded-full bg-primary/10 p-5">
            <IconCheck size={48} className="text-primary" stroke={1.5} />
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-foreground">
              {tx('Übung angelegt')}
            </h2>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">{createdName}</span>
              {' '}{tx('wurde erfolgreich angelegt.')}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full">
            <Button
              variant="outline"
              onClick={handleReset}
              className="flex-1"
            >
              <IconPlus size={16} className="shrink-0 mr-2" />
              {tx('Weitere Übung anlegen')}
            </Button>
            <Button
              asChild
              className="flex-1"
            >
              <a href="#/intents/satz-erfassen">
                {tx('Satz erfassen')}
              </a>
            </Button>
          </div>
          <a href="#/" className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2">
            {tx('Zurück zum Dashboard')}
          </a>
        </div>
      )}
    </IntentWizardShell>
  );
}
