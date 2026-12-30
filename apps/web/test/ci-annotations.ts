import { relative } from 'node:path';
import type { FullResult, Location, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

function browserSource(location: Location | undefined) {
  if (!location) return undefined;
  const path = relative(process.cwd(), location.file);
  return /^apps\/web\/test\/browser\/[a-z0-9/.-]+\.ts$/.test(path) ? `file=${path},line=${location.line},` : undefined;
}

function failedStepSource(steps: TestStep[]): string | undefined {
  for (const step of steps) {
    if (!step.error) continue;
    const source = failedStepSource(step.steps) ?? browserSource(step.location);
    if (source) return source;
  }
}

export default class CiAnnotations implements Reporter {
  private readonly title: string;

  constructor({ title = 'Private workspace browser rehearsal' }: { title?: string } = {}) {
    this.title = title;
  }

  printsToStdio() { return true; }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === test.expectedStatus) return;
    const source = browserSource(result.error?.location) ?? failedStepSource(result.steps) ?? browserSource(test.location) ?? '';
    const vault = test.annotations.find(annotation => annotation.type === 'vault-recovery-readback')?.description;
    if (vault && ['verified', 'pending', 'blocked', 'unavailable'].includes(vault)) {
      console.log(`::notice ${source}title=Vault recovery operation readback::${vault}`);
    }
    // Assertion text and attachments may contain form values or credential handoffs.
    console.log(`::error ${source}title=${this.title}::${result.status} after ${Math.round(result.duration / 1000)} seconds`);
  }

  onEnd(result: FullResult) {
    console.log(`${this.title} ${result.status}.`);
  }
}
