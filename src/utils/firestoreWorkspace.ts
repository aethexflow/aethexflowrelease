import { api } from './api';
import type { WorkflowNode, WorkflowEdge } from './workflowDag';
import {
  buildSafeDocId,
  stripUndefinedDeep,
  sanitizeWorkflowGraphForFirestore,
  sanitizeSamplePayloadForFirestore,
  sanitizeTemplateTags,
  summarizeWorkflowTemplate,
  type SanitizedWorkflowGraph,
  type WorkflowTemplateSummary,
} from './firestoreSanitize';

export {
  buildSafeDocId,
  stripUndefinedDeep,
  sanitizeWorkflowGraphForFirestore,
  sanitizeSamplePayloadForFirestore,
  sanitizeTemplateTags,
  summarizeWorkflowTemplate,
};
export type { SanitizedWorkflowGraph, WorkflowTemplateSummary };

export interface CloudSavedWorkflow {
  id: string;
  uid: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  nodesCount: number;
  edgesCount: number;
  graph: {
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
  };
  samplePayload?: Record<string, unknown>;
  isPublic: boolean;
  updatedAtLabel?: string;
}

export interface PublicCommunityWorkflow {
  id: string;
  authorUid: string;
  authorName: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  graph: {
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
  };
  samplePayload?: Record<string, unknown>;
  runsCount: number;
}

export interface CloudChatMessage {
  id: string;
  uid: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedTool?: string;
  videoInstruction?: string;
  engine?: string;
  timestamp: string;
}

export interface WorkspacePreferencesRecord {
  theme: 'dark' | 'light';
  pinnedToolIds: string[];
  density: 'comfortable' | 'compact';
}


type Bucket='preferences'|'activities'|'workflows'|'chats'|'public';
const url=(bucket:Bucket,id?:string)=>'/api/workspace?bucket='+bucket+(id?'&id='+encodeURIComponent(id):'');
async function put(bucket:Bucket,id:string,value:unknown){await api(url(bucket,id),{value});}
async function del(bucket:Bucket,id:string){await api(url(bucket,id),undefined,'DELETE');}
function subscribe<T>(bucket:Bucket,callback:(items:T[])=>void){let active=true;const pull=async()=>{try{const d=await api(url(bucket));if(active)callback(d.items||[])}catch(e){console.warn('Workspace sync unavailable',e)}};void pull();const timer=setInterval(pull,5000);return()=>{active=false;clearInterval(timer)}}
export function subscribeWorkspacePreferences(uid:string,onData:(prefs:WorkspacePreferencesRecord)=>void){return subscribe<WorkspacePreferencesRecord>('preferences',r=>{if(r[0])onData(r[0])});}
export async function saveWorkspacePreferences(uid:string,prefs:WorkspacePreferencesRecord){await put('preferences','workspace',prefs);}
export function subscribeUserActivities(uid:string,onData:(items:Array<{id:string;action:string;time:string;status:string}>)=>void){return subscribe('activities',onData);}
export async function addUserActivity(uid:string,action:string,status='Completed'){const id=buildSafeDocId('act');await put('activities',id,{id,action,status,time:new Date().toLocaleTimeString()});}
export function subscribeUserChats(uid:string,onData:(messages:CloudChatMessage[])=>void){return subscribe<CloudChatMessage>('chats',items=>onData(items.slice().reverse()));}
export async function appendUserChatMessage(uid:string,msg:{id:string;role:'user'|'assistant';content:string;suggestedTool?:string;videoInstruction?:string;engine?:string}){ /* Chat is persisted once by the authenticated chat API, not duplicated. */ }
export async function clearUserChatHistory(uid:string,messageIds:string[]){for(const id of messageIds)await del('chats',id);}
export function subscribeUserWorkflows(uid:string,onData:(workflows:CloudSavedWorkflow[])=>void){return subscribe('workflows',onData);}
type WorkflowInput={id?:string;name:string;description:string;category?:string;tags?:string[]|string;nodes:WorkflowNode[];edges:WorkflowEdge[];samplePayload?:Record<string,unknown>|string;isPublic?:boolean};
function workflow(input:WorkflowInput){const graph=sanitizeWorkflowGraphForFirestore(input.nodes,input.edges);return {name:input.name,description:input.description,category:input.category||'Automation',tags:sanitizeTemplateTags(input.tags),graph,samplePayload:sanitizeSamplePayloadForFirestore(input.samplePayload),nodesCount:graph.nodes.length,edgesCount:graph.edges.length,isPublic:Boolean(input.isPublic),updatedAtLabel:new Date().toLocaleDateString()};}
export async function saveUserWorkflow(uid:string,input:WorkflowInput){const id=input.id||buildSafeDocId('wf');await put('workflows',id,{...workflow(input),uid,id});return id;}
export async function deleteUserWorkflow(uid:string,id:string){await del('workflows',id);}
export function subscribePublicWorkflows(onData:(workflows:PublicCommunityWorkflow[])=>void){return subscribe('public',onData);}
export async function publishCommunityWorkflow(uid:string,authorName:string,input:WorkflowInput){const id=buildSafeDocId('pubwf');await put('public',id,{...workflow(input),id,authorUid:uid,authorName,runsCount:0});return id;}
export async function incrementPublicWorkflowRun(id:string){await api(url('public',id),{increment:true});}
export async function deletePublicCommunityWorkflow(id:string){await del('public',id);}
