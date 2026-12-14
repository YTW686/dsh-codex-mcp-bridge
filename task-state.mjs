const FINISHED = new Set(['completed', 'failed', 'cancelled', 'blocked', 'interrupted']);
export const terminal = status => FINISHED.has(status);
const LIMIT=40;
// Display bounded public text; never forward arbitrary request objects or thinking.
export function redact(value,max=1600){
  return String(value??'')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi,'$1[REDACTED]')
    .replace(/\b(Basic\s+)[A-Za-z0-9+/]+=*/gi,'$1[REDACTED]')
    .replace(/((?:AWS_SECRET_ACCESS_KEY|privateKey|client_secret|refresh_token)\s*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;"'}\]]+)/gi,'$1[REDACTED]')
    .replace(/((?:--)?(?:api[-_]?key|access[-_]?token|token|password|passwd|secret|authorization)\s*["']?\s*(?:[:=]\s*|\s+))(?:(("[^"]*"|'[^']*'))|[^\s,;&}\]]+)/gi,'$1[REDACTED]')
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi,'$1[REDACTED]@')
    .replace(/\b(?:sk|ghp|github_pat)[-_][A-Za-z0-9_-]{12,}/g,'[REDACTED]')
    .slice(0,max);
}
export function sanitize(value,depth=0){
  if(depth>10)return '[omitted]';
  if(typeof value==='string')return redact(value);
  if(Array.isArray(value))return value.slice(0,100).map(x=>sanitize(x,depth+1));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,100).map(([k,v])=>[k,/^(?:password|passwd|secret|token|api[_-]?key|authorization|privateKey|client_secret|refresh_token)$/i.test(k)?'[REDACTED]':sanitize(v,depth+1)]));
  return value;
}
const publicText=message=>(message?.content??[]).filter(b=>b.type==='text').map(b=>b.text??'').join('\n');
const iso=time=>new Date(typeof time==='number'&&Number.isFinite(time)?time:Date.now()).toISOString();
export function feedback(task,type,details={},time){
  const r=task.run;r.feedback??=[];
  task.revision++;task.updated_at=iso();r.last_event_at=iso(time);
  r.feedback.push({revision:task.revision,type,time:r.last_event_at,...structuredClone(details)});
  if(r.feedback.length>LIMIT){const removed=r.feedback.splice(0,r.feedback.length-LIMIT);r.feedback_dropped_through_revision=removed.at(-1).revision;}
}
export function registerPending(run,pending){
  run.interactions??=[];
  const old=run.interactions.find(x=>x.kind===pending.kind&&((pending.id&&x.id===pending.id)||(pending.call_id&&x.call_id===pending.call_id)));
  if(old)Object.assign(old,pending,{key:old.key});
  else {pending.key='interaction-'+(run.interaction_counter=(run.interaction_counter??0)+1);run.interactions.push(pending);}
  run.pending=old??pending;run.status='waiting_for_user';return run.pending;
}
export function resolvePending(run,match){
  run.interactions=(run.interactions??[]).filter(x=>!(match.key?x.key===match.key:match.id&&x.id===match.id));
  run.pending=run.interactions.at(-1)??null;run.status=run.pending?'waiting_for_user':'running';
}
export function createRun(requestId, startSeq) {
  return {request_id:requestId,start_seq:startSeq,last_seq:startSeq-1,turn:null,observed_turn:null,status:'submitted',answer:null,answer_truncated:false,error:null,pending:null,started_at:iso(),finished_at:null,feedback:[],active_tools:[],active_jobs:[],last_event_at:null};
}
function toolDetails(args){
  if(typeof args==='string'){try{args=JSON.parse(args);}catch{return {summary:'工具参数不是可解析的 JSON，未展示'};}}
  if(!args||typeof args!=='object')return {};
  const result={};
  for(const key of ['command','cmd','path','file_path','cwd','workdir'])if(typeof args[key]==='string')result[key]=redact(args[key]);
  return result;
}
function delivery(answer){
  const match=answer?.match(/```dsh-result\s*\n([\s\S]*?)\n```/);
  if(!match)return null;
  try{
    const data=JSON.parse(match[1]);
    const records=(value,keys)=>Array.isArray(value)?value.slice(0,40).filter(x=>x&&typeof x==='object').map(x=>Object.fromEntries(keys.filter(k=>typeof x[k]==='string').map(k=>[k,redact(x[k])]))):[];
    return {source:'dsh',verification:'unverified_dsh_report',summary:redact(data.summary),artifacts:records(data.artifacts,['path','description']),validation:records(data.validation,['name','result']),unfinished:Array.isArray(data.unfinished)?data.unfinished.slice(0,40).filter(x=>typeof x==='string').map(x=>redact(x)):[]};
  }catch{return {source:'dsh',verification:'unverified_dsh_report',parse_error:'invalid dsh-result JSON'};}
}
export function reduceEvent(task,event) {
  const r=task.run;
  const settlingJob=event.type==='job/settled'&&event.data?.owner===task.session_id&&(r.active_jobs??[]).some(j=>j.job_id===event.data.jobId);
  if(event.seq<r.start_seq || event.seq<=r.last_seq || (terminal(r.status)&&!settlingJob))return false;
  r.last_seq=event.seq;
  const d=event.data??{};
  if(event.type==='turn/start')r.observed_turn=d.turn;
  let kind=null,details={};
  if(settlingJob){
    r.active_jobs=r.active_jobs.filter(j=>j.job_id!==d.jobId);kind='job_settled';
    details={job_id:d.jobId,status:redact(d.status,160),cause:redact(d.cause,160),detail:redact(d.detail),finished_at:iso(d.finishedAt??event.time)};
  }
  if(event.type==='user/message' && (d.source??d.message?.source)?.rpcId===r.request_id) {
    r.turn=r.observed_turn;r.status='running';r.pending=null;kind='started';
  }
  if(r.turn!==null && r.turn===r.observed_turn && (d.turn===undefined||d.turn===r.turn)) {
    r.last_session_event_at=iso(event.time);
    if(event.type==='assistant/message') {
      const text=publicText(d.message);
      if(text.trim()){r.delivery=delivery(text);r.answer=redact(text,32000);r.answer_truncated=text.length>32000;kind='progress';details={summary:redact(text,700)};}
    }
    if(event.type==='tool/call') {
      r.last_tool=redact(d.name??d.toolName??'tool',160);
      const tool={call_id:d.callId??'seq-'+event.seq,name:r.last_tool,started_at:iso(event.time),details:toolDetails(d.arguments)};
      r.active_tools??=[];r.active_tools.push(tool);kind='tool_started';details={...tool};
    }
    if(event.type==='tool/result') {
      const id=d.message?.toolCallId;const tool=r.active_tools?.find(x=>x.call_id===id);
      r.active_tools=(r.active_tools??[]).filter(x=>x.call_id!==id);
      kind='tool_finished';details={call_id:id??null,name:tool?.name??null,outcome:d.message?.isError||d.error?'error':'success',duration_ms:tool?Math.max(0,Date.parse(iso(event.time))-Date.parse(tool.started_at)):null,error:d.error?{code:redact(d.error.code,160),reason:redact(d.error.reason??d.error.message)}:null};
    }
    if(event.type==='tool/ptc-dispatch-start'&&(r.active_tools??[]).some(x=>x.call_id===d.rootCallId)){
      const tool={call_id:d.subCallId,root_call_id:d.rootCallId,parent_call_id:d.parentCallId,name:redact(d.name,160),started_at:iso(event.time),details:toolDetails(d.arguments)};
      r.active_tools.push(tool);r.last_tool=tool.name;kind='tool_started';details={...tool};
    }
    if(event.type==='tool/ptc-dispatch'&&(r.active_tools??[]).some(x=>x.call_id===d.rootCallId)){
      const tool=r.active_tools.find(x=>x.call_id===d.subCallId);r.active_tools=r.active_tools.filter(x=>x.call_id!==d.subCallId);
      kind='tool_finished';details={call_id:d.subCallId,root_call_id:d.rootCallId,parent_call_id:d.parentCallId,name:redact(d.name,160),outcome:d.isError||d.error?'error':'success',duration_ms:tool?Math.max(0,Date.parse(iso(event.time))-Date.parse(tool.started_at)):null,error:d.error?{code:redact(d.error.code,160),reason:redact(d.error.reason)}:null};
    }
    if(event.type==='job/registered'&&d.owner===task.session_id&&(r.active_tools??[]).some(x=>x.call_id===d.toolCall?.rootCallId||x.call_id===d.toolCall?.callId)){
      const job={job_id:d.jobId,kind:redact(d.kind,160),label:redact(d.label,700),started_at:iso(d.startedAt??event.time),call_id:d.toolCall?.callId??null,root_call_id:d.toolCall?.rootCallId??null,state:'not_observed_settled'};
      r.active_jobs??=[];if(!r.active_jobs.some(x=>x.job_id===d.jobId))r.active_jobs.push(job);kind='job_registered';details={...job};
    }
    if(event.type==='workspace/changes'){kind='workspace_changes';details={summary:'DSH 报告工作区发生变化，事件未提供文件数量或路径'};}
    if(event.type==='todo/write'){
      r.todos=Array.isArray(d.todos)?d.todos.slice(0,40).map(x=>({content:redact(x.content,700),status:['pending','in_progress','completed'].includes(x.status)?x.status:'unknown'})):[];
      kind='plan_updated';details={todos:r.todos};
    }
    if(event.type==='approval/asked') {
      const tool=r.active_tools?.find(x=>x.call_id===d.callId);
      registerPending(r,{kind:'approval',id:d.id,tool_name:redact(d.toolName,160),call_id:d.callId??null,reason:redact(d.reason)||'未提供详情',tool_details:tool?.details??{},requested_at:iso(event.time),message:'请在此 DSH 会话的 GUI 中处理待办交互。',session_id:task.session_id});
      kind='waiting_for_user';details={pending:r.pending};
    }
    if(event.type==='approval/decided'){resolvePending(r,{id:d.id});kind='interaction_resolved';details={kind:'approval',outcome:redact(d.outcome,160)};}
    if(event.type==='turn/end' && d.turn===r.turn) {
      const reason=d.reason??{};
      r.status=({completed:'completed',error:'failed',aborted:'cancelled',blocked:'blocked'})[reason.kind]??'failed';
      r.error=r.status==='completed'?null:{kind:redact(reason.kind,160),message:redact(reason.error?.message??reason.message??reason.error?.code)};
      r.pending=null;r.interactions=[];r.active_tools=[];r.finished_at=iso(event.time);kind=r.status;
    }
  }
  if(kind)feedback(task,kind,details,event.time);
  else {task.revision++;task.updated_at=iso();}
  return true;
}
export function taskView(task,afterRevision=-1) {
  const r=task.run,now=Date.now();const events=r.feedback??[];
  const elapsed=time=>time?Math.max(0,now-Date.parse(time)):null;
  return {task_id:task.task_id,session_id:task.session_id,title:task.title,workspace_path:task.workspace_path,revision:task.revision,run_id:r.request_id,turn:r.turn,status:r.status,final_response:terminal(r.status)?redact(r.answer,32000)||null:null,response_truncated:r.answer_truncated,error:r.error,pending:r.pending,last_tool:r.last_tool??null,created_at:task.created_at,updated_at:task.updated_at,finished_at:r.finished_at,
    activity:{active_tools:(r.active_tools??[]).map(x=>({...x,elapsed_ms:elapsed(x.started_at)})),active_jobs:(r.active_jobs??[]).map(x=>({...x,elapsed_ms:elapsed(x.started_at)})),last_event_at:r.last_session_event_at??r.last_event_at??null,last_feedback_at:r.last_event_at??null,silence_ms:elapsed(r.last_session_event_at??r.last_event_at),elapsed_ms:Math.max(0,(r.finished_at?Date.parse(r.finished_at):now)-Date.parse(r.started_at)),silence_is_failure:false},
    todos:r.todos??[],pending_interactions:r.interactions??(r.pending?[r.pending]:[]),recent_events:events.filter(e=>e.revision>afterRevision),feedback_truncated:afterRevision<(r.feedback_dropped_through_revision??-1),feedback_available_after_revision:r.feedback_dropped_through_revision??-1,
    delivery:terminal(r.status)?r.delivery??delivery(r.answer):null,
    gui:{kind:'ordinary-session',workspace_id:task.workspace_id,session_id:task.session_id}};
}

