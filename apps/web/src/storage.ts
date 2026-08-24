import { DEFAULT_TACTICS, makeTactics, type Difficulty, type TeamTactics } from '@futbol/game';

export interface AppSettings {
  homeClubId: string;
  awayClubId: string;
  halfMinutes: 1 | 3 | 5;
  difficulty: Difficulty;
  tactics: TeamTactics;
}

export const DEFAULT_SETTINGS: AppSettings = {
  homeClubId: 'aurora',
  awayClubId: 'bravos',
  halfMinutes: 5,
  difficulty: 'normal',
  tactics: DEFAULT_TACTICS,
};

const STORAGE_KEY = 'futbol-libre.settings.v1';

export function loadSettings(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): AppSettings {
  try {
    const raw = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as Partial<AppSettings> | null;
    if (!raw) return { ...DEFAULT_SETTINGS, tactics: makeTactics() };
    return {
      homeClubId: typeof raw.homeClubId === 'string' ? raw.homeClubId : DEFAULT_SETTINGS.homeClubId,
      awayClubId: typeof raw.awayClubId === 'string' ? raw.awayClubId : DEFAULT_SETTINGS.awayClubId,
      halfMinutes: raw.halfMinutes === 1 || raw.halfMinutes === 3 || raw.halfMinutes === 5 ? raw.halfMinutes : 5,
      difficulty: raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'normal',
      tactics: makeTactics(raw.tactics),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, tactics: makeTactics() };
  }
}

export function saveSettings(settings: AppSettings, storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
}
