import type { Trainingserfassung, Uebungen } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';

export interface TrainingserfassungDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Trainingserfassung;
  /** N:1-Ziel „Uebungen": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  uebungenList: Uebungen[];
  /** Klick auf die Uebungen-Relation → overlay.push auf dessen Detail. */
  onOpenUebungen?: (record: Uebungen) => void;
}

export function TrainingserfassungDetails({
  record,
  uebungenList,
  onOpenUebungen,
}: TrainingserfassungDetailsProps) {
  const uebungTarget = uebungenList.find(r => r.record_id === extractRecordId(record.fields.uebung));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('trainingserfassung', 'datum')} value={record.fields.datum} format="datetime" />
        <RecordField label={fieldLabel('trainingserfassung', 'satz_nummer')} value={record.fields.satz_nummer} format="text" />
        <RecordField label={fieldLabel('trainingserfassung', 'gewicht_kg')} value={record.fields.gewicht_kg} format="text" />
        <RecordField label={fieldLabel('trainingserfassung', 'wiederholungen')} value={record.fields.wiederholungen} format="text" />
        <RecordField label={fieldLabel('trainingserfassung', 'notiz')} value={record.fields.notiz} format="text" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={1}>
        <RecordRelation
          label={fieldLabel('trainingserfassung', 'uebung')}
          name={uebungTarget?.fields.name ?? '—'}
          meta={undefined}
          onClick={uebungTarget && onOpenUebungen ? () => onOpenUebungen!(uebungTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.TRAININGSERFASSUNG} recordId={record.record_id} />
    </>
  );
}
