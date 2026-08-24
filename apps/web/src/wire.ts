import type { MatchConfig, MatchEngine, Renderer } from '@futbol/core';
import { createMatchEngine } from '@futbol/match';
import { createRenderer } from '@futbol/render';

export function wireMatch(config: MatchConfig): { engine: MatchEngine; renderer: Renderer } {
  return { engine: createMatchEngine(config), renderer: createRenderer() };
}
