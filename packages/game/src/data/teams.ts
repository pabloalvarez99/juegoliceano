import type { FormationName, PlayerDef, Position, Ratings, TeamId, TeamSetup } from '@futbol/core';
import { getFormation } from '../brain/formation.js';
import { clamp, createRng, hashString } from '../util/math.js';
import { FIRST_NAMES, SURNAMES } from './names.js';

export interface ClubDefinition {
  id: string;
  name: string;
  shortName: string;
  colors: TeamSetup['colors'];
  formation: FormationName;
  strength: number;
  players: PlayerDef[];
}

interface ClubSeed {
  id: string; name: string; shortName: string;
  colors: TeamSetup['colors']; formation: FormationName; strength: number;
}

const CLUB_SEEDS: readonly ClubSeed[] = [
  { id: 'aurora', name: 'Aurora del Puerto', shortName: 'AUP', colors: { primary: '#f4b63f', secondary: '#17233b', keeper: '#55d6be' }, formation: '4-3-3', strength: 84 },
  { id: 'bravos', name: 'Bravos de Caldera', shortName: 'BDC', colors: { primary: '#d64b46', secondary: '#f5e9d5', keeper: '#272838' }, formation: '4-2-3-1', strength: 82 },
  { id: 'navegantes', name: 'Navegantes del Sur', shortName: 'NDS', colors: { primary: '#126e82', secondary: '#e9f4f4', keeper: '#f29f05' }, formation: '3-5-2', strength: 81 },
  { id: 'montealto', name: 'Unión Montealto', shortName: 'UMA', colors: { primary: '#633c8f', secondary: '#f1d34f', keeper: '#53c57b' }, formation: '4-4-2', strength: 80 },
  { id: 'ferrovia', name: 'Ferrovia Central', shortName: 'FEC', colors: { primary: '#383b40', secondary: '#e05a47', keeper: '#c9ef56' }, formation: '5-3-2', strength: 78 },
  { id: 'estuario', name: 'Deportivo Estuario', shortName: 'DES', colors: { primary: '#1f78b4', secondary: '#cbe7ff', keeper: '#ef7f4d' }, formation: '4-3-3', strength: 77 },
  { id: 'lucero', name: 'Lucero Norte', shortName: 'LUN', colors: { primary: '#ece7d6', secondary: '#256f5b', keeper: '#8f3d6f' }, formation: '4-2-3-1', strength: 76 },
  { id: 'cantera', name: 'Cantera Roja', shortName: 'CAR', colors: { primary: '#a9272d', secondary: '#231f20', keeper: '#f4ca52' }, formation: '4-4-2', strength: 75 },
  { id: 'bahia', name: 'Bahía Esmeralda', shortName: 'BAE', colors: { primary: '#16856c', secondary: '#faf1d8', keeper: '#e6623c' }, formation: '3-5-2', strength: 74 },
  { id: 'mistral', name: 'Mistral Andino', shortName: 'MIA', colors: { primary: '#b9d7ea', secondary: '#18344b', keeper: '#f05d5e' }, formation: '5-3-2', strength: 73 },
  { id: 'albor', name: 'Real Alborada', shortName: 'RAL', colors: { primary: '#f2f0e6', secondary: '#9b6b43', keeper: '#52796f' }, formation: '4-3-3', strength: 72 },
  { id: 'pioneros', name: 'Pioneros del Valle', shortName: 'PDV', colors: { primary: '#db7c26', secondary: '#3b2b20', keeper: '#62b6cb' }, formation: '4-4-2', strength: 71 },
  { id: 'tormenta', name: 'Tormenta Costera', shortName: 'TOC', colors: { primary: '#374f92', secondary: '#dce6ff', keeper: '#f6ae2d' }, formation: '4-2-3-1', strength: 70 },
  { id: 'bosque', name: 'Club Bosque Claro', shortName: 'CBC', colors: { primary: '#537a4a', secondary: '#e5d7b6', keeper: '#b34d68' }, formation: '5-3-2', strength: 69 },
  { id: 'salinas', name: 'Atlético Salinas', shortName: 'ATS', colors: { primary: '#64c5d3', secondary: '#7c3454', keeper: '#f7d488' }, formation: '3-5-2', strength: 68 },
  { id: 'cobre', name: 'Cobre del Horizonte', shortName: 'CDH', colors: { primary: '#b36637', secondary: '#263238', keeper: '#70c1b3' }, formation: '4-4-2', strength: 67 },
];

const BENCH_ROLES: readonly Position[] = ['GK', 'CB', 'LB', 'CM', 'AM', 'RW', 'ST'];

const POSITION_BIAS: Record<Position, Partial<Ratings>> = {
  GK: { keeping: 15, passing: -4, shooting: -24, dribbling: -12, defending: -4, pace: -12 },
  CB: { defending: 10, heading: 8, strength: 7, passing: -3, shooting: -12, dribbling: -7, pace: -3 },
  LB: { pace: 7, stamina: 8, defending: 5, passing: 2, shooting: -8, keeping: -45 },
  RB: { pace: 7, stamina: 8, defending: 5, passing: 2, shooting: -8, keeping: -45 },
  DM: { defending: 7, stamina: 7, passing: 5, strength: 4, shooting: -5, keeping: -45 },
  CM: { passing: 9, stamina: 7, dribbling: 3, defending: 2, keeping: -45 },
  AM: { passing: 9, dribbling: 9, shooting: 5, defending: -8, keeping: -45 },
  LM: { pace: 7, stamina: 6, passing: 6, dribbling: 6, defending: -2, keeping: -45 },
  RM: { pace: 7, stamina: 6, passing: 6, dribbling: 6, defending: -2, keeping: -45 },
  LW: { pace: 10, accel: 8, dribbling: 9, shooting: 4, defending: -10, keeping: -45 },
  RW: { pace: 10, accel: 8, dribbling: 9, shooting: 4, defending: -10, keeping: -45 },
  ST: { shooting: 12, heading: 6, accel: 5, strength: 3, defending: -12, passing: -3, keeping: -45 },
};

const RATING_KEYS = ['pace', 'accel', 'stamina', 'strength', 'passing', 'shooting', 'dribbling', 'defending', 'heading', 'keeping'] as const;

function playerRatings(base: number, role: Position, seed: number): Ratings {
  const rng = createRng(seed);
  const bias = POSITION_BIAS[role];
  const ratings = {} as Ratings;
  for (const key of RATING_KEYS) {
    const generic = key === 'keeping' && role !== 'GK' ? 22 : base;
    const noise = Math.round((rng() - 0.5) * 8);
    ratings[key] = Math.round(clamp(generic + (bias[key] ?? 0) + noise, 18, 95));
  }
  return ratings;
}

function squadFor(seed: ClubSeed, clubIndex: number): PlayerDef[] {
  const roles = [...getFormation(seed.formation).slots.map((slot) => slot.role), ...BENCH_ROLES];
  return roles.map((position, index) => {
    const nameIndex = clubIndex * 18 + index;
    const first = FIRST_NAMES[nameIndex % FIRST_NAMES.length] ?? 'Álex';
    const surname = SURNAMES[(nameIndex * 7 + clubIndex * 11) % SURNAMES.length] ?? 'Valnera';
    const squadDrop = index >= 11 ? -5 : 0;
    const roleVariance = ((index * 5 + clubIndex * 3) % 7) - 3;
    return {
      id: `${seed.id}-${String(index + 1).padStart(2, '0')}`,
      shirt: index === 0 ? 1 : index < 11 ? index + 1 : 12 + index - 11,
      name: `${first} ${surname}`,
      position,
      ratings: playerRatings(seed.strength + squadDrop + roleVariance, position, hashString(`${seed.id}-${index}`)),
    };
  });
}

export const CLUBS: readonly ClubDefinition[] = CLUB_SEEDS.map((seed, index) => ({
  ...seed,
  players: squadFor(seed, index),
}));

export function getClub(id: string): ClubDefinition {
  return CLUBS.find((club) => club.id === id) ?? CLUBS[0]!;
}

export function createTeamSetup(club: ClubDefinition | string, side: TeamId, formation?: FormationName): TeamSetup {
  const source = typeof club === 'string' ? getClub(club) : club;
  return {
    id: side,
    name: source.name,
    shortName: source.shortName,
    colors: { ...source.colors },
    formation: formation ?? source.formation,
    players: source.players.map((player) => ({ ...player, ratings: { ...player.ratings } })),
  };
}
