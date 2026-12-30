import { runReview } from './commands.ts';
import { ReviewStore } from './store.ts';

await runReview(new ReviewStore(), process.argv.slice(2));
