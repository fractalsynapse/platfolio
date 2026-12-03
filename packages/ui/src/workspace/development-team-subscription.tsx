import * as React from 'react';
import type { DevelopmentPlan, DevelopmentProgram, RequestBodyOf } from '@platfolio/api-contract/generated/types';
import { ageLabel, useClock } from '../components/freshness.ts';
import { useCommand, useOperation } from '../sdk/use-operation.ts';
import { ContributorProfile } from './development-contributor-profile.tsx';
import { followStripeCheckout, marketplacePrice } from './marketplace-price.ts';
import { OperationState } from './operation-state.tsx';
import { WorkspaceAction } from './workspace-action.tsx';
import { WorkspaceField } from './workspace-field.tsx';
import { WorkspacePanel } from './workspace-panel.tsx';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' });
export const developmentDay = (value: string) => date.format(new Date(value));
const planLabel = (plan: DevelopmentPlan) => `${plan.title} · ${plan.monthlyCredits} credits · ${marketplacePrice(plan)}/month`;

export function TeamSubscription({ teamId, program }: { readonly teamId: string; readonly program: DevelopmentProgram }) {
  const request = React.useRef<{ planId: string; id: string }>(undefined);
  const input = React.useMemo(() => ({ teamId }), [teamId]);
  const { state, reload } = useOperation('getTeamDevelopmentSubscription', { params: input, key: 'development-' + teamId });
  const begin = useCommand('beginDevelopmentSubscription');
  const update = useCommand('updateDevelopmentSubscription');
  const clock = useClock();
  const [selection, select] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const record = state.status === 'loaded' ? state.data : undefined;
  const status = record?.status;
  const ongoing = !!status && status !== 'canceled' && status !== 'checkout';
  const selected = program.plans.find(({ id }) => id === (selection || record?.nextPlan?.id));
  const checkoutPlan = status === 'checkout' ? record?.nextPlan : selected;

  async function submit(body?: RequestBodyOf<'updateDevelopmentSubscription'>) {
    if (pending || (!body && !checkoutPlan)) return;
    setPending(true);
    setMessage('');
    let result;
    try {
      if (body) result = await update({ params: input, body });
      else {
        const planId = checkoutPlan!.id;
        if (request.current?.planId !== planId) request.current = { planId, id: globalThis.crypto.randomUUID() };
        result = await begin({ params: input, body: { planId, requestId: request.current.id } });
      }
      if (!result.ok) { setMessage(result.error.message); return; }
      if (result.value.checkoutUrl && followStripeCheckout(result.value.checkoutUrl)) return;
      if (result.value.status === 'canceled') request.current = undefined;
      setConfirmCancel(false);
      setMessage(body?.action === 'change-plan' ? 'Next month’s terms saved.'
        : body?.action === 'cancel-renewal' ? 'Renewal stopped. Any paid credits remain until this cycle ends.'
        : 'Checkout status refreshed.');
      reload();
    } finally { setPending(false); }
  }

  return <>
    <WorkspacePanel title="Team subscription" observation={state.status === 'loaded' ? ageLabel(state.freshness, clock().toISOString()).text : undefined}>
      <OperationState status={state.status} pending="Loading team subscription…" retry={reload}
        failed="Couldn’t load this team’s subscription.">
        {record && <>
          <p><strong>{record.availableCredits}</strong> available · {record.allocatedCredits} allocated · {record.paidCapacity} paid credits this cycle</p>
          {record.status === 'past-due' && <p role="status">Payment is due. Credits are granted after payment settles.</p>}
          {record.status === 'scheduled' && record.startsAt && <p>First charge on {developmentDay(record.startsAt)}.</p>}
          {record.nextPlan && record.renews && <p>Renewal terms · {planLabel(record.nextPlan)}</p>}
          {!record.renews && ongoing && <p>Renewal is off.</p>}
          {status !== 'checkout' && <WorkspaceField id="development-plan" label="Monthly plan">
            <select id="development-plan" value={selected?.id ?? ''} disabled={pending} onChange={(event) => select(event.target.value)}>
              <option value="">Choose a monthly plan</option>
              {program.plans.map((plan) => <option key={plan.id} value={plan.id}>{planLabel(plan)}</option>)}
            </select>
          </WorkspaceField>}
          {checkoutPlan && <div>
            <p>{planLabel(checkoutPlan)}</p>
            {!ongoing && <p>First charge on {developmentDay(status === 'checkout' && record.startsAt ? record.startsAt : program.cycleEnd)} at 00:00 UTC. Renews monthly until stopped.</p>}
            {ongoing && <p>New terms apply at the next monthly invoice. Current credits stay as purchased.</p>}
            <WorkspaceAction variant="primary" disabled={pending || (ongoing && record.renews && selected?.id === record.nextPlan?.id)}
              onClick={() => void submit(ongoing && selected ? { action: 'change-plan', planId: selected.id } : undefined)}>
              {ongoing ? 'Confirm next month’s terms' : status === 'checkout' ? 'Resume Stripe Checkout' : 'Continue to Stripe Checkout'}
            </WorkspaceAction>
          </div>}
          {ongoing && record.renews && (confirmCancel
            ? <div><p>Stop future charges at the end of this billing period?</p>
                <WorkspaceAction disabled={pending} onClick={() => void submit({ action: 'cancel-renewal' })}>Confirm stop renewal</WorkspaceAction>
                <WorkspaceAction disabled={pending} onClick={() => setConfirmCancel(false)}>Keep subscription</WorkspaceAction>
              </div>
            : <WorkspaceAction disabled={pending} onClick={() => setConfirmCancel(true)}>Stop renewal</WorkspaceAction>)}
          {message && <p role="status">{message}</p>}
        </>}
      </OperationState>
    </WorkspacePanel>
    {record && <ContributorProfile teamId={teamId} record={record} onSaved={reload} />}
  </>;
}
