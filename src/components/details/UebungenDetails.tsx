import type { Uebungen, Trainingserfassung } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { SatelliteSection } from '@/components/SatelliteSection';

export interface UebungenDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Uebungen;
  /** 1:N „Trainingserfassung": VOLLE Liste — der Block filtert auf diesen Record. */
  trainingserfassungList: Trainingserfassung[];
  /** Zeilen-Klick → overlay.push auf das Trainingserfassung-Detail (nie der Edit-Dialog). */
  onOpenTrainingserfassung: (record: Trainingserfassung) => void;
  /** Kontextuelles „+": öffnet den Trainingserfassung-Dialog mit diesem Record vorgesetzt. */
  onAddTrainingserfassung: () => void;
}

export function UebungenDetails({
  record,
  trainingserfassungList,
  onOpenTrainingserfassung,
  onAddTrainingserfassung,
}: UebungenDetailsProps) {
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('uebungen', 'name')} value={record.fields.name} format="text" />
        <RecordField label={fieldLabel('uebungen', 'muskelgruppe')} value={record.fields.muskelgruppe} format="pill" />
        <RecordField label={fieldLabel('uebungen', 'beschreibung')} value={record.fields.beschreibung} format="longtext" className="md:col-span-2" />
      </RecordSection>

      <SatelliteSection
        title={appLabel('trainingserfassung')}
        items={trainingserfassungList.filter(r => extractRecordId(r.fields.uebung) === record.record_id)}
        map={r => ({ name: r.fields.notiz ?? appLabel('trainingserfassung'), meta: r.fields.datum })}
        onOpen={onOpenTrainingserfassung}
        onAdd={onAddTrainingserfassung}
        getKey={r => r.record_id}
      />

      <RecordAttachments appId={APP_IDS.UEBUNGEN} recordId={record.record_id} />
    </>
  );
}
