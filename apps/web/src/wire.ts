import type { MatchConfig, MatchEngine, Renderer } from '@futbol/core';
import { createStubEngine, createStubRenderer } from '@futbol/game/dev-stub';

/** The only provisional integration point. Replace these factories after milestone 1. */
export function wireMatch(config: MatchConfig): { engine: MatchEngine; renderer: Renderer } {
  return { engine: createStubEngine(config), renderer: createStubRenderer() };
}
