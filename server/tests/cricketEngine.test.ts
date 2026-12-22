import { describe, expect, it } from 'vitest';
import {
  advanceMatchPhase,
  applyDelivery,
  calculateRequiredRunRate,
  calculateRunRate,
  createInitialMatchState,
  formatOvers,
  generateRandomDelivery,
  MAX_LEGAL_BALLS,
  MAX_WICKETS,
} from '../src/services/cricketEngine.js';

describe('Cricket Scoring Engine (Pure & Deterministic)', () => {
  it('formats overs as 14.2 for 86 legal balls and handles 0-ball run rate safely', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(86)).toBe('14.2');
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(60, 30)).toBe(12);
    expect(calculateRequiredRunRate(180, 180, 100)).toBe(0);
    expect(calculateRequiredRunRate(180, 150, 120)).toBeNull();
  });

  it('handles dot balls, singles, boundaries, sixes, and strike rotation', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const opener1 = state.striker;
    const opener2 = state.nonStriker;

    // Dot ball: striker stays on strike
    let res = applyDelivery(state, { battingRuns: 0, extraType: 'none' }, 0);
    state = res.nextState;
    expect(state.totalRuns).toBe(0);
    expect(state.legalBalls).toBe(1);
    expect(state.striker).toBe(opener1);

    // Single: strike rotates
    res = applyDelivery(state, { battingRuns: 1, extraType: 'none' }, 1);
    state = res.nextState;
    expect(state.totalRuns).toBe(1);
    expect(state.striker).toBe(opener2);

    // Four: boundary, strike stays
    res = applyDelivery(state, { battingRuns: 4, extraType: 'none' }, 2);
    state = res.nextState;
    expect(state.totalRuns).toBe(5);
    expect(state.striker).toBe(opener2);

    // Six: boundary, strike stays
    res = applyDelivery(state, { battingRuns: 6, extraType: 'none' }, 3);
    state = res.nextState;
    expect(state.totalRuns).toBe(11);
    expect(state.legalBalls).toBe(4);
    expect(state.striker).toBe(opener2);
  });

  it('handles wides and no-balls without incrementing legal balls and enforces free hit', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const initialStriker = state.striker;

    // Wide: +1 extra, legalBalls unchanged, strike unchanged
    let res = applyDelivery(state, { battingRuns: 0, extraType: 'wide' }, 0);
    state = res.nextState;
    expect(state.totalRuns).toBe(1);
    expect(state.legalBalls).toBe(0);
    expect(state.striker).toBe(initialStriker);
    expect(res.ball.isLegal).toBe(false);

    // Reject wicket on wide
    expect(() =>
      applyDelivery(state, { battingRuns: 0, extraType: 'wide', wicket: { kind: 'bowled' } }, 1),
    ).toThrow();

    // No-ball with 4 runs: +5 total, legalBalls unchanged, freeHit enabled
    res = applyDelivery(state, { battingRuns: 4, extraType: 'no_ball' }, 1);
    state = res.nextState;
    expect(state.totalRuns).toBe(6);
    expect(state.legalBalls).toBe(0);
    expect(state.freeHit).toBe(true);
    expect(res.ball.isLegal).toBe(false);

    // Bowler dismissal on free hit is ignored and freeHit clears on legal ball
    res = applyDelivery(state, { battingRuns: 0, extraType: 'none', wicket: { kind: 'bowled' } }, 2);
    state = res.nextState;
    expect(state.wickets).toBe(0);
    expect(state.freeHit).toBe(false);
    expect(state.legalBalls).toBe(1);
  });

  it('rotates strike and bowler on over completion', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const firstBowler = state.currentBowler;

    for (let i = 0; i < 6; i++) {
      state = applyDelivery(state, { battingRuns: 0, extraType: 'none' }, i).nextState;
    }

    expect(state.legalBalls).toBe(6);
    expect(formatOvers(state.legalBalls)).toBe('1.0');
    expect(state.currentBowler).not.toBe(firstBowler);
  });

  it('completes innings on 10 wickets and transitions to innings 2', () => {
    let state = createInitialMatchState('demo', 1, 0);
    for (let i = 0; i < MAX_WICKETS; i++) {
      state = applyDelivery(
        state,
        { battingRuns: 0, extraType: 'none', wicket: { kind: 'caught' } },
        i % 6,
      ).nextState;
    }

    expect(state.wickets).toBe(10);
    expect(state.status).toBe('innings_break');
    expect(state.target).toBe(1);

    const next = advanceMatchPhase(state);
    expect(next.status).toBe('live');
    expect(next.currentInnings).toBe(2);
    expect(next.lastSeq).toBe(state.lastSeq);
  });

  it('completes innings on 120 legal balls, handles chase win, chase loss, tie, and cycle reset', () => {
    // 1. 120 legal balls in innings 1
    let state = createInitialMatchState('demo', 1, 0);
    for (let i = 0; i < MAX_LEGAL_BALLS; i++) {
      state = applyDelivery(state, { battingRuns: 1, extraType: 'none' }, i % 6).nextState;
    }
    expect(state.legalBalls).toBe(120);
    expect(state.totalRuns).toBe(120);
    expect(state.status).toBe('innings_break');
    expect(state.target).toBe(121);

    // 2. Successful chase
    let chaseWinState = advanceMatchPhase(state);
    for (let i = 0; i < 21; i++) {
      if (chaseWinState.status !== 'live') break;
      chaseWinState = applyDelivery(
        chaseWinState,
        { battingRuns: 6, extraType: 'none' },
        i % 6,
      ).nextState;
    }
    expect(chaseWinState.status).toBe('completed');
    expect(chaseWinState.result).toContain('won by 10 wickets');

    // Cycle reset preserves lastSeq
    const nextCycle = advanceMatchPhase(chaseWinState);
    expect(nextCycle.cycle).toBe(2);
    expect(nextCycle.lastSeq).toBe(chaseWinState.lastSeq);
    expect(nextCycle.status).toBe('live');

    // 3. Tied match
    let tieState = advanceMatchPhase(state);
    for (let i = 0; i < MAX_LEGAL_BALLS; i++) {
      tieState = applyDelivery(tieState, { battingRuns: 1, extraType: 'none' }, i % 6).nextState;
    }
    expect(tieState.status).toBe('completed');
    expect(tieState.result).toBe('Match tied');

    // 4. Failed chase
    let lossState = advanceMatchPhase(state);
    for (let i = 0; i < MAX_LEGAL_BALLS; i++) {
      lossState = applyDelivery(lossState, { battingRuns: 0, extraType: 'none' }, i % 6).nextState;
    }
    expect(lossState.status).toBe('completed');
    expect(lossState.result).toContain('won by 120 runs');
  });

  it('maintains batter runs, extras, total score, legal balls, and run rate invariants across deliveries', () => {
    let seed = 42;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let state = createInitialMatchState('demo', 1, 0);
    let deliveriesInOver = 0;

    for (let step = 0; step < 80; step++) {
      if (state.status !== 'live') {
        state = advanceMatchPhase(state);
        deliveriesInOver = 0;
      }

      const prevOver = Math.floor(state.legalBalls / 6);
      const delivery = generateRandomDelivery(state, seededRng);
      const { nextState, ball } = applyDelivery(state, delivery, deliveriesInOver);
      state = nextState;

      const currentOver = Math.floor(state.legalBalls / 6);
      deliveriesInOver = currentOver !== prevOver ? 0 : deliveriesInOver + 1;

      const innings = state.inningsStats[state.currentInnings - 1];
      expect(innings).toBeDefined();
      if (!innings) continue;

      const batterRunsSum = innings.batters.reduce((sum, b) => sum + b.runs, 0);
      const extrasSum = innings.bowlers.reduce((sum, b) => sum + b.wides + b.noBalls, 0);
      const bowlerRunsSum = innings.bowlers.reduce((sum, b) => sum + b.runsConceded, 0);
      const bowlerBallsSum = innings.bowlers.reduce((sum, b) => sum + b.legalBalls, 0);

      expect(batterRunsSum + extrasSum).toBe(state.totalRuns);
      expect(bowlerRunsSum).toBe(state.totalRuns);
      expect(bowlerBallsSum).toBe(state.legalBalls);
      expect(ball.scoreSnapshot.runRate).toBe(calculateRunRate(state.totalRuns, state.legalBalls));
    }
  });
});
