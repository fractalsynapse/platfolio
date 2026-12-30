import { useRef } from 'react';

function slugOf(name: string): string {
  return name.normalize('NFKD').toLowerCase().replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 63);
}

export function TeamAddressFields({ initialName, initialAddress }: { initialName: string; initialAddress: string }) {
  const address = useRef<HTMLInputElement>(null);
  const previousSuggestion = useRef('');

  return <>
    <label>Team name
      <input name="displayName" data-review-id="team.name" data-review-component="TeamAddressFields" defaultValue={initialName} onInput={(event) => {
        if (!address.current || (address.current.value !== '' && address.current.value !== previousSuggestion.current)) return;
        previousSuggestion.current = slugOf(event.currentTarget.value);
        address.current.value = previousSuggestion.current;
      }}
        placeholder="e.g. Design Studio" required maxLength={120} />
    </label>
    <label><span>Team address</span>
      <input name="slug" data-review-id="team.address" data-review-component="TeamAddressFields" aria-label="Team address" ref={address} defaultValue={initialAddress}
        required maxLength={63} pattern={String.raw`[a-z0-9][a-z0-9\-]{0,62}`} autoCapitalize="none" spellCheck={false} />
      <small>Suggested from the name. Used in team links.</small>
    </label>
  </>;
}
