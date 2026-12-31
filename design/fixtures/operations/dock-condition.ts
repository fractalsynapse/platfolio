import type {World} from '../entities/world.ts';
import {dockConditions,type DockCondition} from '../../viewer/catalog/dock.ts';

// Configure only a fresh, unopened publisher dock. Never change a submitted
// report or grant, or substitute one session for another during a failure.
export function configureDock(w:World,condition:DockCondition) {
  if (!Object.hasOwn(dockConditions,condition) || w.scenario!=='domains-before' || w.mode!=='' ||
      w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.installationId!=='studio' ||
      w.session.subjectId!=='adrian' || !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
      !w.apps.some(a=>a.teamId==='product-engineering' && a.slug==='studio-workbench') ||
      w.interrupted || w.reports.size || w.attachments.size || w.intents.size || w.writes.size) return false;
  w.mode=condition;
  w.interrupted=condition==='failed' || condition==='upload-retry';
  return true;
}
