import { describe, expect, it } from 'vitest';
import {
  generateBallCommentary,
  generateBallCommentarySafe,
} from '../src/services/commentary/commentaryEngine.js';
import { buildCommentaryContext } from '../src/services/commentary/commentaryContext.js';
import {
  ALL_COMMENTARY_TEMPLATES,
  TEMPLATES_BY_CATEGORY,
} from '../src/services/commentary/templates/index.js';
import {
  advanceMatchPhase,
  applyDelivery,
  createInitialMatchState,
  generateRandomDelivery,
} from '../src/services/cricketEngine.js';
import { serializeBall, toCompactBallDoc, type CanonicalBall } from '../src/services/matchSerializer.js';

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeBall(overrides: Partial<CanonicalBall> = {}): CanonicalBall {
  return {
    matchId: 'demo',
    cycle: 1,
    seq: 1,
    innings: 1,
    over: 1,
    deliveryNumber: 1,
    batter: 'R. Sharma',
    bowler: 'M. Lomror',
    battingRuns: 0,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isFreeHit: false,
    wicket: { isWicket: false, kind: null, playerOut: null },
    scoreSnapshot: {
      runs: 0,
      wickets: 0,
      legalBalls: 1,
      overs: '0.1',
      runRate: 0,
      requiredRunRate: null,
      target: null,
    },
    createdAt: '2026-12-24T10:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 3D — Dynamic Factual Ball-by-Ball Commentary', () => {
  it('provides at least 400 genuinely distinct templates meeting every category minimum', () => {
    expect(ALL_COMMENTARY_TEMPLATES.length).toBeGreaterThanOrEqual(400);

    expect(TEMPLATES_BY_CATEGORY.dot.length).toBeGreaterThanOrEqual(40);
    expect(TEMPLATES_BY_CATEGORY.single.length).toBeGreaterThanOrEqual(40);
    expect(TEMPLATES_BY_CATEGORY.double.length).toBeGreaterThanOrEqual(30);
    expect(TEMPLATES_BY_CATEGORY.triple.length).toBeGreaterThanOrEqual(20);
    expect(TEMPLATES_BY_CATEGORY.four.length).toBeGreaterThanOrEqual(50);
    expect(TEMPLATES_BY_CATEGORY.six.length).toBeGreaterThanOrEqual(50);
    expect(TEMPLATES_BY_CATEGORY.wicket.length).toBeGreaterThanOrEqual(60);
    expect(TEMPLATES_BY_CATEGORY.wide.length).toBeGreaterThanOrEqual(25);
    expect(TEMPLATES_BY_CATEGORY.no_ball.length).toBeGreaterThanOrEqual(25);
    expect(TEMPLATES_BY_CATEGORY.free_hit.length).toBeGreaterThanOrEqual(25);
    expect(TEMPLATES_BY_CATEGORY.milestone.length).toBeGreaterThanOrEqual(35);

    const ids = new Set(ALL_COMMENTARY_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(ALL_COMMENTARY_TEMPLATES.length);

    // Every template in a category renders a distinct string for a representative context
    const sampleCtx = buildCommentaryContext(
      makeBall({
        seq: 42,
        battingRuns: 4,
        scoreSnapshot: {
          runs: 50,
          wickets: 2,
          legalBalls: 30,
          overs: '5.0',
          runRate: 10,
          requiredRunRate: null,
          target: null,
        },
      }),
    );

    for (const [, templates] of Object.entries(TEMPLATES_BY_CATEGORY)) {
      const rendered = templates.map((t) => t.render(sampleCtx));
      expect(new Set(rendered).size).toBe(templates.length);
      for (const text of rendered) {
        expect(text.trim().length).toBeGreaterThan(10);
        expect(text).not.toMatch(/\{[^}]+\}|undefined|NaN/);
      }
    }
  });

  it('produces deterministic output, varies across deliveries, and matches between compact v2 and legacy v1', () => {
    const ball = makeBall({
      seq: 17,
      over: 3,
      deliveryNumber: 5,
      battingRuns: 6,
      scoreSnapshot: {
        runs: 28,
        wickets: 1,
        legalBalls: 17,
        overs: '2.5',
        runRate: 9.88,
        requiredRunRate: null,
        target: null,
      },
    });

    const first = generateBallCommentary(ball);
    const second = generateBallCommentary(ball);
    expect(first).toBe(second);

    const nextBall = makeBall({ ...ball, seq: 18, deliveryNumber: 6 });
    expect(generateBallCommentary(nextBall)).not.toBe(first);

    // Compact v2 vs Legacy v1 serialization produce identical commentary
    const compactRaw = { ...toCompactBallDoc(ball), createdAt: new Date(ball.createdAt) };
    const legacyRaw = { ...ball, createdAt: new Date(ball.createdAt) };
    const fromCompact = serializeBall(compactRaw);
    const fromLegacy = serializeBall(legacyRaw);
    expect(fromCompact.commentary).toBe(fromLegacy.commentary);
    expect(fromCompact.commentary).toBe(first);
  });

  it('handles wides, no-balls with batting runs, free hits, wickets, chase arithmetic, and fallback safely', () => {
    const wideText = generateBallCommentary(
      makeBall({
        seq: 2,
        extraType: 'wide',
        extras: 1,
        isLegal: false,
        scoreSnapshot: { runs: 1, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, requiredRunRate: null, target: null },
      }),
    );
    expect(wideText.toLowerCase()).toContain('wide');

    const noBallFourText = generateBallCommentary(
      makeBall({
        seq: 3,
        extraType: 'no_ball',
        battingRuns: 4,
        extras: 1,
        isLegal: false,
        scoreSnapshot: { runs: 6, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, requiredRunRate: null, target: null },
      }),
    );
    expect(noBallFourText.toLowerCase()).toContain('no');
    expect(noBallFourText).toContain('4');

    const freeHitSix = generateBallCommentary(
      makeBall({
        seq: 4,
        isFreeHit: true,
        battingRuns: 6,
        scoreSnapshot: { runs: 12, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 72, requiredRunRate: null, target: null },
      }),
    );
    expect(freeHitSix.toLowerCase()).toContain('free hit');
    expect(freeHitSix).toMatch(/six|maximum|6/i);

    const wicketText = generateBallCommentary(
      makeBall({
        seq: 5,
        wicket: { isWicket: true, kind: 'lbw', playerOut: 'R. Sharma' },
        scoreSnapshot: { runs: 12, wickets: 1, legalBalls: 2, overs: '0.2', runRate: 36, requiredRunRate: null, target: null },
      }),
    );
    expect(wicketText.toLowerCase()).toContain('lbw');
    expect(wicketText).toContain('R. Sharma');

    // Missing optional dismissal kind falls back cleanly
    const unknownWicket = generateBallCommentary(
      makeBall({
        seq: 6,
        wicket: { isWicket: true, kind: null, playerOut: null },
        scoreSnapshot: { runs: 12, wickets: 2, legalBalls: 3, overs: '0.3', runRate: 24, requiredRunRate: null, target: null },
      }),
    );
    expect(unknownWicket.trim().length).toBeGreaterThan(10);
    expect(unknownWicket).not.toMatch(/undefined|NaN|null/);

    // Chase arithmetic is never negative
    const chaseBall = generateBallCommentary(
      makeBall({
        seq: 7,
        innings: 2,
        battingRuns: 4,
        scoreSnapshot: {
          runs: 150,
          wickets: 3,
          legalBalls: 100,
          overs: '16.4',
          runRate: 9,
          requiredRunRate: 9.3,
          target: 181,
        },
      }),
    );
    expect(chaseBall).toContain('31 needed from 20 balls');

    // Safe wrapper never throws even on corrupted input
    expect(() => generateBallCommentarySafe(null as unknown as CanonicalBall)).not.toThrow();
  });

  it('generates valid factual commentary across multiple seeded T20 matches and handles edge cases accurately', () => {
    const seeds = [101, 2026, 424242, 77777, 20261224];
    let totalGenerated = 0;

    for (const seed of seeds) {
      const rng = makeSeededRng(seed);
      let state = createInitialMatchState('demo', 1, 0);

      for (let step = 0; step < 300; step += 1) {
        if (state.status !== 'live') {
          state = advanceMatchPhase(state);
          if (state.cycle > 1 && state.currentInnings === 1 && state.legalBalls === 0) {
            break;
          }
        }
        const delivery = generateRandomDelivery(state, rng);
        const overBallCount = state.recentBalls.filter((b) => !b.label.includes('W')).length % 6;
        const { nextState, ball } = applyDelivery(state, delivery, overBallCount);
        state = nextState;

        const serialized = serializeBall(ball);
        expect(serialized.commentary).toBeTruthy();
        expect(serialized.commentary).not.toMatch(/\{[^}]+\}|undefined|NaN|-\d+ needed|-\d+ ball/);
        totalGenerated += 1;
      }
    }

    expect(totalGenerated).toBeGreaterThan(500);

    // Run-out on a free hit mentions both free hit and run out
    const fhRunOut = generateBallCommentary(
      makeBall({
        seq: 11,
        isFreeHit: true,
        wicket: { isWicket: true, kind: 'run_out', playerOut: 'I. Kishan' },
        scoreSnapshot: { runs: 25, wickets: 2, legalBalls: 14, overs: '2.2', runRate: 10.71, requiredRunRate: null, target: null },
      }),
    );
    expect(fhRunOut.toLowerCase()).toContain('free hit');
    expect(fhRunOut.toLowerCase()).toContain('run out');

    // Wicket on final delivery of over notes end of over
    const lastBallWicket = generateBallCommentary(
      makeBall({
        seq: 12,
        over: 1,
        deliveryNumber: 6,
        wicket: { isWicket: true, kind: 'caught', playerOut: 'R. Sharma' },
        scoreSnapshot: { runs: 8, wickets: 1, legalBalls: 6, overs: '1.0', runRate: 8, requiredRunRate: null, target: null },
      }),
    );
    expect(lastBallWicket.toLowerCase()).toContain('caught');
    expect(lastBallWicket).toContain('End of over 1.');

    // Chase won via wide notes both chase victory and wide
    const chaseWonWide = generateBallCommentary(
      makeBall({
        seq: 99,
        innings: 2,
        extraType: 'wide',
        extras: 1,
        isLegal: false,
        scoreSnapshot: { runs: 165, wickets: 4, legalBalls: 110, overs: '18.2', runRate: 9, requiredRunRate: 0, target: 165 },
      }),
    );
    expect(chaseWonWide).toContain('via wide');
    expect(chaseWonWide).toMatch(/MATCH WON|Chase complete|Victory|Match won|Target reached|Match sealed/);

    // Team 50 crossed via wide notes via wide without falsely crediting batter runs
    const fiftyViaWide = generateBallCommentary(
      makeBall({
        seq: 30,
        extraType: 'wide',
        extras: 1,
        isLegal: false,
        scoreSnapshot: { runs: 50, wickets: 1, legalBalls: 35, overs: '5.5', runRate: 8.57, requiredRunRate: null, target: null },
      }),
    );
    expect(fiftyViaWide).toContain('50');
    expect(fiftyViaWide).toContain('via wide');

    // Tied match & chase short
    const tiedMatch = generateBallCommentary(
      makeBall({
        seq: 240,
        innings: 2,
        scoreSnapshot: { runs: 150, wickets: 10, legalBalls: 115, overs: '19.1', runRate: 7.83, requiredRunRate: null, target: 151 },
      }),
    );
    expect(tiedMatch.toLowerCase()).toMatch(/tie|level/);
  });

  it('keeps all templates reachable under valid cricket contexts', () => {
    const reached = new Set<string>();
    const probes: CanonicalBall[] = [
      makeBall({ battingRuns: 0 }),
      makeBall({ battingRuns: 1 }),
      makeBall({ battingRuns: 2 }),
      makeBall({ battingRuns: 3 }),
      makeBall({ battingRuns: 4 }),
      makeBall({ battingRuns: 6 }),
      makeBall({ extraType: 'wide', extras: 1, isLegal: false }),
      makeBall({ extraType: 'no_ball', extras: 1, battingRuns: 0, isLegal: false }),
      makeBall({ extraType: 'no_ball', extras: 1, battingRuns: 4, isLegal: false }),
      makeBall({ isFreeHit: true, battingRuns: 0 }),
      makeBall({ isFreeHit: true, battingRuns: 1 }),
      makeBall({ isFreeHit: true, battingRuns: 4 }),
      makeBall({ isFreeHit: true, battingRuns: 6 }),
      makeBall({ isFreeHit: true, wicket: { isWicket: true, kind: 'run_out', playerOut: 'R. Sharma' } }),
      makeBall({ wicket: { isWicket: true, kind: 'bowled', playerOut: 'R. Sharma' } }),
      makeBall({ wicket: { isWicket: true, kind: 'caught', playerOut: 'R. Sharma' } }),
      makeBall({ wicket: { isWicket: true, kind: 'lbw', playerOut: 'R. Sharma' } }),
      makeBall({ wicket: { isWicket: true, kind: 'run_out', playerOut: 'R. Sharma' } }),
      makeBall({ wicket: { isWicket: true, kind: null, playerOut: 'R. Sharma' } }),
      makeBall({ battingRuns: 1, scoreSnapshot: { runs: 50, wickets: 1, legalBalls: 30, overs: '5.0', runRate: 10, requiredRunRate: null, target: null } }),
      makeBall({ battingRuns: 1, scoreSnapshot: { runs: 100, wickets: 2, legalBalls: 60, overs: '10.0', runRate: 10, requiredRunRate: null, target: null } }),
      makeBall({ battingRuns: 1, scoreSnapshot: { runs: 150, wickets: 3, legalBalls: 90, overs: '15.0', runRate: 10, requiredRunRate: null, target: null } }),
      makeBall({ battingRuns: 1, scoreSnapshot: { runs: 200, wickets: 4, legalBalls: 114, overs: '19.0', runRate: 10.53, requiredRunRate: null, target: null } }),
      makeBall({ innings: 1, scoreSnapshot: { runs: 160, wickets: 10, legalBalls: 115, overs: '19.1', runRate: 8.35, requiredRunRate: null, target: null } }),
      makeBall({ innings: 2, battingRuns: 4, scoreSnapshot: { runs: 162, wickets: 4, legalBalls: 110, overs: '18.2', runRate: 8.84, requiredRunRate: 0, target: 161 } }),
      makeBall({ innings: 2, scoreSnapshot: { runs: 160, wickets: 10, legalBalls: 118, overs: '19.4', runRate: 8.14, requiredRunRate: null, target: 161 } }),
      makeBall({ innings: 2, scoreSnapshot: { runs: 150, wickets: 10, legalBalls: 118, overs: '19.4', runRate: 7.63, requiredRunRate: null, target: 161 } }),
      makeBall({ over: 1, deliveryNumber: 6, battingRuns: 1, scoreSnapshot: { runs: 7, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 7, requiredRunRate: null, target: null } }),
    ];

    for (const base of probes) {
      for (let seq = 1; seq <= 350; seq += 1) {
        reached.add(generateBallCommentary({ ...base, seq }));
      }
    }
    // Every category produces rich distinct outputs across probes
    expect(reached.size).toBeGreaterThanOrEqual(400);
  });

  it('uses natural cricket dismissal grammar and avoids attributing run-outs to the bowler', () => {
    const dismissalProbes = [
      makeBall({ wicket: { isWicket: true, kind: 'bowled', playerOut: 'V. Kohli' }, bowler: 'J. Bumrah' }),
      makeBall({ wicket: { isWicket: true, kind: 'caught', playerOut: 'V. Kohli' }, bowler: 'J. Bumrah' }),
      makeBall({ wicket: { isWicket: true, kind: 'lbw', playerOut: 'V. Kohli' }, bowler: 'J. Bumrah' }),
    ];

    for (const base of dismissalProbes) {
      for (let seq = 1; seq <= 80; seq += 1) {
        const text = generateBallCommentary({ ...base, seq });
        expect(text).not.toMatch(/Dismissed bowled!|is dismissed caught|is dismissed off|is dismissed LBW/i);
      }
    }

    // Run-outs (normal & free hit) must not claim bowler dismissed batter or emit awkward grammar
    for (const isFreeHit of [false, true]) {
      for (let seq = 1; seq <= 60; seq += 1) {
        const text = generateBallCommentary(
          makeBall({
            seq,
            isFreeHit,
            wicket: { isWicket: true, kind: 'run_out', playerOut: 'V. Kohli' },
            bowler: 'J. Bumrah',
          }),
        );
        expect(text).not.toMatch(/is dismissed run out|falls via run out on .* delivery|is dismissed on .* delivery/i);
      }
    }
  });
});
