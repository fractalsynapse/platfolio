import type { Screen } from '../../../viewer/catalog/index.ts';
import { changed, cleanRepeats, complete, parity, type Result } from './evidence.ts';
import { invalidPolicy } from './reach.ts';

// Render equality is one input to this decision, never an exception to it.
export interface Assessment {
  verdict: string;
  disposition: 'entry' | 'fixture' | 'resolve' | 'static';
  explanation: string;
}
const issue = (verdict: string, explanation: string): Assessment => ({
  verdict,
  disposition: 'resolve',
  explanation,
});

export function assess(screen: Screen, row?: Result): Assessment {
  const invalid = invalidPolicy(screen);
  if (invalid) return issue('invalid-declaration', invalid);
  const p = screen.parity;
  if (!row)
    return { verdict: 'static', disposition: 'static', explanation: 'No browser evidence requested.' };
  const rendering = parity(row);
  if (!p && (rendering === 'failed' || row.results.some(changed)) && cleanRepeats(row))
    return issue(
      'unstable-entry',
      'Both independent repeats matched. Investigate the first failed capture or unexpected difference before accepting this entry.',
    );
  if (rendering === 'failed')
    return issue(
      'rendering-failed',
      row.errors[0] ?? 'Missing or divergent entry or paired rendering. Inspect both comparisons.',
    );
  if (screen.resultActivityTeam) {
    // Independently compare a second navigation against the same clean entry
    // when an indexed form or disclosure also needs its own journey.
    const direct = p ? row.control : row;
    if (
      !direct ||
      direct.id !== row.id ||
      direct.mode !== 'entry' ||
      !complete(direct, p ? '-control' : '') ||
      direct.results.some(changed)
    )
      return issue('outcome-unverified', 'Missing clean result comparison.');
    const proof = direct.results.filter((v) => v.state === 'receipt');
    const cells = new Set(proof.map((v) => v.width + '-' + v.theme));
    if (
      direct.steps?.[0] !== 'Filter completed actions' ||
      !/^[a-z0-9-]+$/.test(screen.resultActivityTeam) ||
      direct.steps[1] !== 'Open verified result from ' + screen.resultActivityTeam + ' activity' ||
      proof.length !== 6 ||
      row.results.some((v) => v.state === 'entry' && !cells.has(v.width + '-' + v.theme)) ||
      proof.some(changed)
    )
      return issue(
        'outcome-unverified',
        'A direct match and a complete independent return from the authorized activity are required.',
      );
  }
  if (rendering === 'direct') {
    if (p)
      return issue(
        'obsolete-declaration',
        'Entry matches without the declared setup. Remove the obsolete declaration or restore the intended state.',
      );
    if (row.status === 'handoff')
      return {
        verdict: 'gateway',
        disposition: 'entry',
        explanation: 'Matched the operator gateway. External experience simulated separately.',
      };
    if (row.status === 'proposed')
      return {
        verdict: 'proposed-entry',
        disposition: 'entry',
        explanation: 'Proposed view matched on entry. Live availability is unverified.',
      };
    return {
      verdict: 'direct',
      disposition: 'entry',
      explanation: 'Matched on the initial comparison with synthetic records.',
    };
  }
  if (!p)
    return issue(
      'undeclared',
      'Entry differs without an indexed task. Investigate the original differences before declaring any fixture setup.',
    );
  if (p.journey === 'route')
    return issue(
      screen.proposed || screen.state === 'proposed' ? 'proposal-input-gap' : 'production-input-gap',
      p.reason +
        '. The ordinary route did not present this state. Check the gateway loader, permissions and fixture response before accepting the preview.',
    );
  if (p.journey === 'outcome')
    return issue(
      'outcome-unverified',
      'The preview supplies a post-action notice. Reproduce the preceding submission and verify its return state through the ordinary gateway.',
    );
  const { control, journey } = row;
  if (
    !control ||
    control.id !== row.id ||
    control.status !== 'match' ||
    control.mode !== 'entry' ||
    !complete(control, '-control') ||
    control.results.some(changed)
  )
    return issue(
      'control-failed',
      'The preview without its initializer did not establish an identical baseline. Inspect the uninitialized comparison.',
    );
  if (
    !journey ||
    journey.id !== row.id ||
    journey.mode !== 'journey' ||
    !complete(journey, '-journey') ||
    journey.steps?.[0] !== p.journey + ' @' + p.region ||
    journey.steps.length < 2
  )
    return issue(
      'journey-unverified',
      journey?.errors[0]?.split('\n')[0] ||
        'Missing independent actions or incomplete matrix on the ordinary gateway.',
    );
  const raw = journey.results.filter((v) => v.state === 'entry');
  const proof = journey.results.filter((v) => v.state === 'isolated');
  const repair = row.id === 'managed-app-hosting-repair';
  if (repair) {
    for (const [button, state] of [
      ['Check token', 'token-review'],
      ['Save replacement token', 'token-saved'],
    ] as const) {
      const samples = journey.results.filter((v) => v.state === state);
      const cells = new Set(samples.map((v) => v.width + '-' + v.theme));
      if (
        !journey.steps.includes(button) ||
        samples.length !== 6 ||
        raw.some((v) => !cells.has(v.width + '-' + v.theme))
      )
        return issue('journey-unverified', 'Missing confirmation matrix for ' + button);
      if (samples.some(changed)) return issue('journey-drift', 'Differences remain after ' + button);
    }
  }
  if (journey.results.length !== raw.length + proof.length + (repair ? 12 : 0))
    return issue('journey-unverified', 'Unknown comparison in the journey record.');
  if (journey.status === 'match' && !journey.results.some(changed)) {
    if (p.exception || proof.length)
      return issue(
        'obsolete-exception',
        'The independent controls matched without an exception. Remove the exception.',
      );
    return {
      verdict: 'verified-fixture',
      disposition: 'fixture',
      explanation:
        'The uninitialized pages matched. Independent web controls reproduced the complete preview in all six comparisons.',
    };
  }
  if (journey.status !== 'different' || !raw.some(changed))
    return issue('journey-unverified', 'Missing independent comparison or inconsistent journey outcome.');
  if (p.exception) {
    const cells = new Set(proof.map((v) => v.width + '-' + v.theme));
    if (
      proof.length !== 6 ||
      !raw.every((v) => cells.has(v.width + '-' + v.theme)) ||
      !journey.steps.includes('Isolate ' + p.exception)
    )
      return issue('journey-unverified', 'Missing or incomplete isolation proof for ' + p.exception + '.');
    if (!proof.some(changed))
      return {
        verdict: 'isolated-fixture',
        disposition: 'fixture',
        explanation:
          'Ordinary controls reached the task. Removing only ' +
          p.exception +
          ' from the preview produced six exact matches. Raw differences are retained.',
      };
  }
  const delta = (proof.length ? proof : raw).find(changed);
  const first = delta?.examples.find((e) => e.field !== 'aria') ?? delta?.examples[0];
  return issue(
    'journey-drift',
    'The independent browser actions left differences. Inspect ' +
      (first ? first.field + ' at ' + first.path : 'the screenshot overlay') +
      ' and compare the resulting controls and data.',
  );
}
