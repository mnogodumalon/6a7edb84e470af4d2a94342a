import type { Trainingserfassung } from './app';

export type EnrichedTrainingserfassung = Trainingserfassung & {
  uebungName: string;
};
