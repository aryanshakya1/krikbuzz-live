import { useState } from 'react';
import type { MatchData } from '../../types/api';
import { formatDismissalLabel } from '../../utils/cricketNotation';
import { TeamLogo } from '../branding/TeamLogo';

function formatStrikeRate(runs: number, balls: number): string {
  if (balls <= 0) return '0.0';
  return ((runs / balls) * 100).toFixed(1);
}

function formatEconomy(runsConceded: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return ((runsConceded * 6) / legalBalls).toFixed(2);
}

export function ScorecardPanel({ match }: { match: MatchData }) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(match.currentInnings);
  const activeInnings =
    match.inningsStats.find((inn) => inn.innings === selectedInnings) ?? match.inningsStats[0];

  if (!activeInnings) {
    return (
      <div className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-6 text-sm text-kb-muted">
        Scorecard data will appear once the innings begins.
      </div>
    );
  }

  const battingTeam = match.teams[activeInnings.battingTeam];
  const bowlingTeam = match.teams[activeInnings.bowlingTeam];
  const battedNames = new Set(activeInnings.batters.map((b) => b.name));
  const yetToBat = battingTeam.players.filter((p) => !battedNames.has(p));
  const widesTotal = activeInnings.bowlers.reduce((sum, b) => sum + b.wides, 0);
  const noBallsTotal = activeInnings.bowlers.reduce((sum, b) => sum + b.noBalls, 0);
  const extrasTotal = widesTotal + noBallsTotal;

  return (
    <section
      aria-labelledby="scorecard-heading"
      className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-4 sm:p-6 space-y-5 sm:space-y-6 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-kb-border">
        <div className="flex items-center gap-2.5 min-w-0">
          <TeamLogo shortName={battingTeam.shortName} size="md" isActive />
          <div className="min-w-0">
            <h2 id="scorecard-heading" className="text-base font-semibold text-kb-text truncate">
              {battingTeam.name} Innings
            </h2>
            <p className="text-xs text-kb-muted tabular-nums mt-0.5">
              Total: {activeInnings.runs}/{activeInnings.wickets} (
              {Math.floor(activeInnings.legalBalls / 6)}.{activeInnings.legalBalls % 6} ov) · Extras:{' '}
              {extrasTotal} (Wd {widesTotal}, Nb {noBallsTotal})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Select innings">
          {match.inningsStats.map((inn) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(inn.innings)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                activeInnings.innings === inn.innings
                  ? 'bg-kb-primary-soft text-kb-primary border-kb-primary/40 font-semibold'
                  : 'bg-kb-elevated text-kb-muted border-kb-border hover:text-kb-text'
              }`}
            >
              {match.teams[inn.battingTeam].shortName} (Inn {inn.innings})
            </button>
          ))}
        </div>
      </div>

      {/* Batting Table */}
      <div className="overflow-x-auto max-w-full">
        <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[340px] sm:min-w-[500px]">
          <thead>
            <tr className="border-b border-kb-border text-[11px] uppercase tracking-wider text-kb-muted">
              <th className="sticky left-0 z-10 bg-kb-surface py-2 pr-3 font-semibold border-r border-kb-border sm:border-r-0">
                Batter
              </th>
              <th className="hidden sm:table-cell py-2 px-2 font-semibold">Status</th>
              <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">R</th>
              <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">B</th>
              <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">4s</th>
              <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">6s</th>
              <th className="py-2 pl-1.5 sm:pl-2 font-semibold text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-kb-border">
            {activeInnings.batters.map((batter) => {
              const isOnCrease =
                activeInnings.innings === match.currentInnings &&
                (batter.name === match.striker || batter.name === match.nonStriker);
              const stickyBg = isOnCrease ? 'bg-kb-elevated' : 'bg-kb-surface';
              return (
                <tr key={batter.name} className={stickyBg}>
                  <td
                    className={`sticky left-0 z-10 ${stickyBg} py-2 pr-3 font-medium text-kb-text whitespace-nowrap border-r border-kb-border sm:border-r-0`}
                  >
                    <div>
                      {batter.name}
                      {batter.name === match.striker &&
                      activeInnings.innings === match.currentInnings
                        ? ' *'
                        : ''}
                    </div>
                    <div className="sm:hidden text-[11px] font-normal mt-0.5">
                      {batter.out ? (
                        <span className="text-kb-danger">
                          {formatDismissalLabel(batter.dismissal, true)}
                        </span>
                      ) : (
                        <span className="text-kb-primary">
                          {formatDismissalLabel(null, false)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="hidden sm:table-cell py-2.5 px-2 text-xs text-kb-muted whitespace-nowrap">
                    {batter.out ? (
                      <span className="text-kb-danger">
                        {formatDismissalLabel(batter.dismissal, true)}
                      </span>
                    ) : (
                      <span className="text-kb-primary">
                        {formatDismissalLabel(null, false)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-1.5 sm:px-2 text-right font-semibold tabular-nums text-kb-text">
                    {batter.runs}
                  </td>
                  <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                    {batter.balls}
                  </td>
                  <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                    {batter.fours}
                  </td>
                  <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                    {batter.sixes}
                  </td>
                  <td className="py-2 pl-1.5 sm:pl-2 text-right tabular-nums text-kb-muted">
                    {formatStrikeRate(batter.runs, batter.balls)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {yetToBat.length > 0 && (
        <div className="text-xs text-kb-muted bg-kb-elevated/70 border border-kb-border rounded-xl px-3.5 py-2.5">
          <span className="font-semibold text-kb-text">Yet to bat: </span>
          {yetToBat.join(', ')}
        </div>
      )}

      {/* Bowling Table */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <TeamLogo shortName={bowlingTeam.shortName} size="sm" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-kb-muted">
            {bowlingTeam.name} Bowling
          </h3>
        </div>
        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[340px] sm:min-w-[460px]">
            <thead>
              <tr className="border-b border-kb-border text-[11px] uppercase tracking-wider text-kb-muted">
                <th className="sticky left-0 z-10 bg-kb-surface py-2 pr-3 font-semibold border-r border-kb-border sm:border-r-0">
                  Bowler
                </th>
                <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">O</th>
                <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">R</th>
                <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">W</th>
                <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">Wd</th>
                <th className="py-2 px-1.5 sm:px-2 font-semibold text-right">Nb</th>
                <th className="py-2 pl-1.5 sm:pl-2 font-semibold text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-kb-border">
              {activeInnings.bowlers.map((bowler) => {
                const oversStr = `${Math.floor(bowler.legalBalls / 6)}.${bowler.legalBalls % 6}`;
                const isBowlingNow =
                  bowler.name === match.currentBowler &&
                  activeInnings.innings === match.currentInnings;
                const stickyBg = isBowlingNow ? 'bg-kb-elevated' : 'bg-kb-surface';
                return (
                  <tr key={bowler.name} className={stickyBg}>
                    <td
                      className={`sticky left-0 z-10 ${stickyBg} py-2 pr-3 font-medium text-kb-text whitespace-nowrap border-r border-kb-border sm:border-r-0`}
                    >
                      {bowler.name}
                      {isBowlingNow ? ' *' : ''}
                    </td>
                    <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                      {oversStr}
                    </td>
                    <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                      {bowler.runsConceded}
                    </td>
                    <td className="py-2 px-1.5 sm:px-2 text-right font-semibold tabular-nums text-kb-text">
                      {bowler.wickets}
                    </td>
                    <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                      {bowler.wides}
                    </td>
                    <td className="py-2 px-1.5 sm:px-2 text-right tabular-nums text-kb-muted">
                      {bowler.noBalls}
                    </td>
                    <td className="py-2 pl-1.5 sm:pl-2 text-right tabular-nums text-kb-muted">
                      {formatEconomy(bowler.runsConceded, bowler.legalBalls)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
