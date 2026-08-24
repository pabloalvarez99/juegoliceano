import type { CommandMap, MatchSnapshot, PlayerCommand } from '@futbol/core';
import { describe, expect, it } from 'vitest';
import { MatchEngineImpl } from '../src/engine';
import { makeConfig } from './support';

function hashText(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function commandsFor(snapshot: MatchSnapshot): CommandMap {
  const commands = new Map<string, PlayerCommand>();
  for (let index = 0; index < snapshot.players.length; index++) {
    const p = snapshot.players[index];
    if (!p?.onPitch) continue;
    const phase = snapshot.tick * 0.013 + index * 0.37;
    const ownerAction = p.hasBall && snapshot.tick % 47 === 0
      ? { kind: 'pass' as const, power: 0.62, aim: { x: p.team === 'home' ? 1 : -1, z: Math.sin(phase) * 0.4 } }
      : null;
    commands.set(p.id, {
      move: { x: Math.cos(phase), z: Math.sin(phase) },
      sprint: snapshot.tick % 113 < 31,
      action: ownerAction,
    });
  }
  return commands;
}

function run(seed: number): number {
  const engine = new MatchEngineImpl(makeConfig(20 * 60 * 1000, seed));
  let hash = 0x811c9dc5;
  for (let i = 0; i < 10_000; i++) {
    const before = engine.snapshot();
    const next = engine.step(commandsFor(before));
    hash = hashText(hash, JSON.stringify(next));
  }
  return hash;
}

describe('determinism', () => {
  it('produces the same state hash for 10,000 fixed ticks', () => {
    expect(run(0xdecafbad)).toBe(run(0xdecafbad));
  }, 30_000);
});
