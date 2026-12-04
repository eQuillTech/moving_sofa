import type { LevelDef } from './level';

// Used when a level file has no par_time_s / best_score.
export const DEFAULT_PAR_TIME_S = 60;
export const DEFAULT_BEST_SCORE = 500;

export const maxScore = (l: Pick<LevelDef, 'best_score'>) => l.best_score ?? DEFAULT_BEST_SCORE;

/**
 * Full marks (best_score) up to the par time, then an exponential decay whose time
 * constant is the par time itself: best_score * exp(-(t - par) / par) for t > par.
 */
export function levelScore(l: Pick<LevelDef, 'best_score' | 'par_time_s'>, elapsedS: number): number {
  const par = Math.max(l.par_time_s ?? DEFAULT_PAR_TIME_S, 0.001);
  return maxScore(l) * Math.exp(-Math.max(elapsedS - par, 0) / par);
}
