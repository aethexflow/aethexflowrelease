// Pages adapter: use the same authenticated production router, never the old blind-token router.
// Original source is preserved under reference/original/functions/api/[[path]].ts.
import worker from '../../worker/index.mjs';
export async function onRequest(context:{request:Request;env:Record<string,unknown>;waitUntil?:(p:Promise<unknown>)=>void}){
 return worker.fetch(context.request,context.env,context);
}
