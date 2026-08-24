import type { MatchConfig, MatchEngine } from '@futbol/core';
import { MatchEngineImpl } from './engine';

export function createMatchEngine(config: MatchConfig): MatchEngine {
  return new MatchEngineImpl(config);
}

export { integrateBall, goalCrossed, isOverGoalLine, isOverTouchline } from './ball';
