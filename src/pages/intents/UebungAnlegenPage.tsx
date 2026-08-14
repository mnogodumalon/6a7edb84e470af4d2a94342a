/**
 * Übung anlegen — 1-Schritt-Wizard.
 * Steps: 1) Übungsdetails erfassen & anlegen.
 * Reads: (keine). Writes: uebungen (createUebungenEntry).
 * Composes: IntentWizardShell.
 */

import { useState } from 'react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { IconCircleCheck, IconDumbbell } from '@tabler/icons-react';
import { tx } from '@/i18n';
import { LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';

export default function UebungAnlegenPage() {
  const [name, setName] = useState('');
  const [muskelgruppe, setMuskelgruppe] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdName, setCreatedName] = useState<string | null>(null);

  const muskelgruppeOptions = LOOKUP_OPTIONS['uebungen']?.['muskelgruppe'] ?? [];

  const canSubmit = name.trim().length > 0 && muskelgruppe !== '' && muskelgruppe !== 'none';

  const handleCreate = async () => {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      await LivingAppsService.createUebungenEntry({
        name: name.trim(),
        muskelgruppe,
        ...(beschreibung.trim() ? { beschreibung: beschreibung.trim() } : {}),
      });
      setCreatedName(name.trim());
    } catch {
      setError(tx('Die Übung konnte nicht gespeichert werden. Bitte versuche es erneut.'));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setName('');
    setMuskelgruppe('');
    setBeschreibung('');
    setError(null);
    setCreatedName(null);
  };

  return (
    <IntentWizardShell
      title={tx('Neue Übung anlegen')}
      subtitle={tx('Erfasse eine neue Übung für dein Training')}
      steps={[{ label: tx('Übung') }]}
      currentStep={1}
      onStepChange={() => undefined}
    >
      {createdName ? (
        <div className="flex flex-col items-center gap-6 py-12 text-center">
          <IconCircleCheck size={56} className="text-green-500" stroke={1.5} />
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-foreground">
              {tx('Übung angelegt!')}
            </h2>
            <p className="text-muted-foreground">
              {tx(tx`"${createdName}" wurde erfolgreich hinzugefügt.`)}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
            <Button
              className="flex-1"
              onClick={() => { window.location.hash = '/intents/satz-erfassen'; }}
            >
              {tx('Satz erfassen')}
            </Button>
            <Button variant="outline" className="flex-1" onClick={handleReset}>
              {tx('Weitere Übung anlegen')}
            </Button>
          </div>
          <a href="#/" className="text-sm text-muted-foreground hover:underline">
            {tx('Zurück zum Dashboard')}
          </a>
        </div>
      ) : (
        <div className="space-y-6 max-w-lg mx-auto">
          <div className="flex items-center gap-3 mb-2">
            <IconDumbbell size={28} className="text-primary shrink-0" stroke={1.5} />
            <p className="text-muted-foreground text-sm">
              {tx('Gib der Übung einen Namen, wähle die Muskelgruppe und füge optional eine Beschreibung hinzu.')}
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="uebung-name">
                {tx('Name')} <span className="text-destructive">*</span>
              </label>
              <Input
                id="uebung-name"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={tx('z. B. Bankdrücken')}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="uebung-muskelgruppe">
                {tx('Muskelgruppe')} <span className="text-destructive">*</span>
              </label>
              <Select value={muskelgruppe} onValueChange={setMuskelgruppe}>
                <SelectTrigger id="uebung-muskelgruppe" className="w-full">
                  <SelectValue placeholder={tx('Muskelgruppe wählen …')} />
                </SelectTrigger>
                <SelectContent>
                  {muskelgruppeOptions.map(opt => (
                    <SelectItem key={opt.key} value={opt.key}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="uebung-beschreibung">
                {tx('Beschreibung')}
                <span className="text-muted-foreground text-xs font-normal ml-1">{tx('(optional)')}</span>
              </label>
              <Textarea
                id="uebung-beschreibung"
                value={beschreibung}
                onChange={e => setBeschreibung(e.target.value)}
                placeholder={tx('z. B. Ausführungshinweise, Varianten …')}
                rows={3}
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              className="flex-1"
              disabled={!canSubmit || saving}
              onClick={handleCreate}
            >
              {saving ? tx('Wird gespeichert …') : tx('Übung anlegen')}
            </Button>
            <a href="#/" className="flex-none">
              <Button variant="outline" className="w-full sm:w-auto">
                {tx('Abbrechen')}
              </Button>
            </a>
          </div>
        </div>
      )}
    </IntentWizardShell>
  );
}
