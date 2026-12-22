import { describe, expect, it } from 'vitest';
import { formatCricketBallNotation } from '../src/utils/cricketNotation';

describe('formatCricketBallNotation', () => {
  it('formats legal deliveries using conventional 0-based completed overs (e.g. 5.2, 4.6)', () => {
    expect(
      formatCricketBallNotation({
        over: 1,
        isLegal: true,
        scoreSnapshot: {
          runs: 4,
          wickets: 0,
          legalBalls: 1,
          overs: '0.1',
          runRate: 24,
          requiredRunRate: null,
          target: null,
        },
      }),
    ).toBe('0.1');

    // 6th legal ball of over 5 (30 legal balls) displays as 4.6
    expect(
      formatCricketBallNotation({
        over: 5,
        isLegal: true,
        scoreSnapshot: {
          runs: 38,
          wickets: 0,
          legalBalls: 30,
          overs: '5.0',
          runRate: 7.6,
          requiredRunRate: null,
          target: null,
        },
      }),
    ).toBe('4.6');

    // 2nd legal ball of over 6 (32 legal balls) displays as 5.2, matching scoreboard (5.2 ov)
    expect(
      formatCricketBallNotation({
        over: 6,
        isLegal: true,
        scoreSnapshot: {
          runs: 42,
          wickets: 0,
          legalBalls: 32,
          overs: '5.2',
          runRate: 7.88,
          requiredRunRate: null,
          target: null,
        },
      }),
    ).toBe('5.2');
  });

  it('formats wides and no-balls without advancing the legal ball count', () => {
    // Wide before first legal ball of over 6
    expect(
      formatCricketBallNotation({
        over: 6,
        isLegal: false,
        scoreSnapshot: {
          runs: 39,
          wickets: 0,
          legalBalls: 30,
          overs: '5.0',
          runRate: 7.8,
          requiredRunRate: null,
          target: null,
        },
      }),
    ).toBe('5.0');

    // No-ball after 5.2
    expect(
      formatCricketBallNotation({
        over: 6,
        isLegal: false,
        scoreSnapshot: {
          runs: 47,
          wickets: 0,
          legalBalls: 32,
          overs: '5.2',
          runRate: 8.81,
          requiredRunRate: null,
          target: null,
        },
      }),
    ).toBe('5.2');
  });
});
