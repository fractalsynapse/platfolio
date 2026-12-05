import { defineMiddleware } from 'astro:middleware';
import { installationRole } from './server/installation.ts';

export const onRequest = defineMiddleware((context, next) => {
  const path = context.url.pathname;
  const hubOnly = /^(?:\/marketplace|\/run-private)(?:\/|$)/.test(path);
  if (hubOnly && installationRole() === 'spoke') return context.rewrite('/404');
  return next();
});
