import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { stripeConnectEvents, stripeEvents } from '../apps/control-plane/src/stripe-checkout.ts';

const { values } = parseArgs({ options: {
  port: { type: 'string', default: '8082' },
  'print-secret': { type: 'boolean' },
  connect: { type: 'boolean' },
} });
const port = Number(values.port);
if (!/^\d{1,5}$/.test(values.port!) || port < 1 || port > 65535) throw new Error('Use a valid local API port.');
const apiKey = process.env.PLATFOLIO_STRIPE_KEY;
if (!apiKey || !/^(sk|rk|rkcs)_test_[A-Za-z0-9]+$/.test(apiKey)) throw new Error('Load a Stripe sandbox key into PLATFOLIO_STRIPE_KEY first.');

const destination = `http://127.0.0.1:${port}/api/v1/marketplace/${values.connect ? 'connect-webhook' : 'payment-webhook'}`;
const args = ['listen', '--events-from', values.connect ? '@accounts' : '@self', '--events',
  (values.connect ? stripeConnectEvents : stripeEvents).join(','), '--forward-to', destination];
if (values.connect) args.push('--forward-connect-to', destination);
if (values['print-secret']) args.push('--print-secret');
const child = spawn('stripe', args, { env: { ...process.env, STRIPE_API_KEY: apiKey },
  stdio: values['print-secret'] ? 'inherit' : ['ignore', 'pipe', 'pipe'] });
if (!values['print-secret']) {
  for (const [input, output] of [[child.stdout!, process.stdout], [child.stderr!, process.stderr]] as const) {
    createInterface({ input }).on('line', (line) =>
      output.write(line.replace(/(?:whsec_|(?:sk|rk|rkcs)_(?:test|live)_)[A-Za-z0-9]+/g, '[Stripe secret withheld]') + '\n'));
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { child.kill(signal); });
child.on('error', () => {
  process.stderr.write('Couldn’t start Stripe CLI. Install it and make sure stripe is on PATH.\n');
  process.exitCode = 1;
});
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1); });
