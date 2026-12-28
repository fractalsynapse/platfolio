import { feedbackProject } from './feedback.ts';

export async function dock(request:Request,origin:string,enabled:boolean) {
  const project=enabled ? await feedbackProject(request).catch(()=>undefined) : undefined;
  const source=project?.allowedOrigins.includes(origin) &&
    URL.parse('/embed/support/'+encodeURIComponent(project.id)+'/submit',project.intakeOrigin);
  if (source) source.searchParams.set('origin',origin);
  return {dockSource:source || undefined, applications:project?.applications,
    privateProject:project?.role==='private'?project.id:undefined};
}
