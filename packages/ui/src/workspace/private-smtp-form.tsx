import { useCommand } from '../sdk/use-operation.ts';
import { SmtpForm } from './smtp-form.tsx';

export function PrivateSmtpForm({ teamId, confirmed }: { readonly teamId: string; readonly confirmed: () => void }) {
  const save = useCommand('configurePrivateSmtp');
  return <SmtpForm save={async body => (await save({ params: { teamId }, body })).ok} confirmed={confirmed} />;
}
