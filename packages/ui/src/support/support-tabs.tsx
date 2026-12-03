import * as React from 'react';
import type { RequestBodyOf, SupportAttachment } from '@platfolio/api-contract/generated/types';
import { useCommand } from '../sdk/use-operation.ts';
import { feedbackStatuses, feedbackTypes } from './support-labels.ts';
import { MyFeedback } from './my-feedback.tsx';

const params = {};
const kinds = ['image/png', 'image/jpeg', 'text/plain'] as const;
const maxBytes = 294912;

function attachment(file: Blob, name: string): Promise<SupportAttachment> {
  const type = kinds.find(allowed => allowed === file.type);
  if (!type || file.size > maxBytes || file.size === 0) return Promise.reject(new Error('Choose a PNG, JPEG, or text file up to 288 KB.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Couldn’t read this file. Choose it again.'));
    reader.onload = () => resolve({ name: name.slice(0, 100), type, data: String(reader.result).split(',', 2)[1] ?? '' });
    reader.readAsDataURL(file);
  });
}

export function SupportTabs({ hubOrigin, host, path, preview, clearPreview, capture, reconnect }: {
  hubOrigin: string; host: string; path: string; preview: Blob | undefined; clearPreview: () => void; capture: (() => void) | undefined; reconnect: () => void;
}) {
  const submit = useCommand('submitSupportReport');
  const [tab, setTab] = React.useState<'submit' | 'track'>('submit');
  const [type, setType] = React.useState<RequestBodyOf<'submitSupportReport'>['type']>('issue');
  const [text, setText] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [previewUrl, setPreviewUrl] = React.useState<string>();
  const [problem, setProblem] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [receipt, setReceipt] = React.useState('');
  const request = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    request.current = undefined;
    if (!preview) {
      setPreviewUrl(undefined);
      return;
    }
    const url = URL.createObjectURL(preview);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [preview]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !text.trim()) return;
    setProblem('');
    setPending(true);
    try {
      if (files.length + Number(Boolean(preview)) > 2) throw new Error('Choose up to two attachments, including the preview.');
      const attachments = await Promise.all(files.map(file => attachment(file, file.name)));
      if (preview) attachments.push(await attachment(preview, 'redacted-page.png'));
      const id = request.current ??= crypto.randomUUID();
      const result = await submit({ params, body: { id, type, message: text, path, attachments } });
      if (!result.ok) {
        setProblem(result.error.status === 401 ? 'Your feedback connection expired. Reconnect to send this draft.' : result.error.message);
        return;
      }
      setReceipt(feedbackStatuses[result.value.status]);
      setText('');
      setFiles([]);
      clearPreview();
      request.current = undefined;
      setTab('track');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Couldn’t send feedback. Try again.');
    } finally {
      setPending(false);
    }
  }

  return <>
    <div className="ui-support-tabs" aria-label="Feedback sections">
      <button type="button" aria-pressed={tab === 'submit'} onClick={() => setTab('submit')}>Submit feedback</button>
      <button type="button" aria-pressed={tab === 'track'} onClick={() => setTab('track')}>Track my feedback</button>
    </div>
    {receipt && <p role="status">Feedback {receipt.toLowerCase()}.</p>}
    <div hidden={tab !== 'submit'}>
      <form className="ui-support-form" onSubmit={send}>
        <label>Feedback type
          <select value={type} onChange={event => { setType(event.target.value as typeof type); request.current = undefined; }}>
            {Object.entries(feedbackTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>{type === 'issue' ? 'What happened?' : 'Describe your feedback'}
          <textarea value={text} required maxLength={8000} rows={6} onChange={event => { setText(event.target.value); request.current = undefined; }} />
        </label>
        <label>Attachments <input type="file" multiple accept={kinds.join(',')} onChange={event => {
          setFiles(Array.from(event.target.files ?? [])); request.current = undefined;
        }} /></label>
        <small>Up to two files, 288 KB each.</small>
        {capture && <button type="button" onClick={capture}>Capture redacted screenshot</button>}
        {previewUrl && <figure>
          <img src={previewUrl} alt="Redacted preview with text replaced by blocks" />
          <button type="button" onClick={clearPreview}>Remove screenshot</button>
        </figure>}
        <p className="ui-support-message">Page shared with the maintainer <strong>{host}{path}</strong></p>
        <button type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send feedback'}</button>
      </form>
    </div>
    {tab === 'track' && <MyFeedback hubOrigin={hubOrigin} />}
    {problem && <p role="alert">{problem}</p>}
    <button type="button" className="ui-support-reconnect" onClick={reconnect}>Reconnect feedback account</button>
  </>;
}
