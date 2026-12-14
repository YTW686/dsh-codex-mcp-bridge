import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createRun,reduceEvent,taskView,terminal,feedback,redact,sanitize,registerPending,resolvePending} from './task-state.mjs';

export const name='dsh-codex-mcp-bridge';
export const inject=['sessionController','agents','sessions','workspaceRegistry','tools'];
const packageInfo=JSON.parse(fs.readFileSync(new URL('./package.json',import.meta.url),'utf8'));
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function text(value,label,max=50000){if(typeof value!=='string'||!value.trim()||value.length>max)throw new Error(`${label} must be nonempty text (max ${max})`);return value;}
function requestId(value){text(value,'request_id',150);if(!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value))throw new Error('request_id must start with a letter or digit and contain only letters, digits, dots, colons, underscores or hyphens');return value;}
function atomic(file,value){const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,2),{mode:0o600});fs.renameSync(temp,file);}

// One plugin instance owns a small ledger; DSH remains the conversation/log owner.
export class Bridge {
  constructor(ctx,stateDir,options={}){
    this.ctx=ctx;this.dir=stateDir;this.bus=new EventEmitter();this.bus.setMaxListeners(100);
    this.dshVersion=options.dshVersion??null;
    this.queue=Promise.resolve();this.disposers=[];this.restored=new Set();this.replayBuffers=new Map();this.refreshes=new Map();
    this.file=path.join(stateDir,'tasks.json');
    this.state=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{version:1,tasks:{},requests:{}};
    if(this.state.version!==1)throw new Error('Unsupported bridge ledger version');
    for(const task of Object.values(this.state.tasks)){
      const run=task.run;run.answer=run.answer===null?null:redact(run.answer,32000);
      for(const key of ['error','pending','interactions','feedback','active_tools','active_jobs','delivery','todos'])if(run[key]!==undefined)run[key]=sanitize(run[key]);
      // Reconstruct feedback from this run's durable events on the next read, without re-executing it.
      if(!terminal(run.status)&&(run.feedback===undefined||run.active_jobs===undefined||run.replay_pending||run.turn===null)){
        run.last_seq=run.start_seq-1;run.replay_pending=true;run.active_tools=[];run.active_jobs=[];run.feedback=[];this.replayBuffers.set(task.task_id,[]);
      }
    }
    this.instance=randomUUID();this.started=new Date().toISOString();
  }
  save(){atomic(this.file,this.state);}
  changed(task){if(this.disposed)return;this.save();this.bus.emit(task.task_id);}
  find(id){text(id,'task_id',100);if(!own(this.state.tasks,id))throw new Error('Unknown bridge task');return this.state.tasks[id];}
  taskForSession(id){return Object.values(this.state.tasks).find(t=>t.session_id===id);}
  serial(action){const result=this.queue.then(action);this.queue=result.catch(()=>{});return result;}
  remember(task,event){
    if(task.run.replay_pending){const events=this.replayBuffers.get(task.task_id)??[];events.push(event);this.replayBuffers.set(task.task_id,events);return;}
    if(reduceEvent(task,event))this.changed(task);
  }
  guard(agent){
    if(this.restored.has(agent.id))return;
    // Keep Codex delegation out of these sessions without changing other agents.
    agent.ctx.tools.guard(exec=>/codex|mcp__dsh_bridge__/i.test(exec.name)?'Codex bridge tasks must execute in DSH; recursive delegation to Codex is disabled.':undefined);
    this.restored.add(agent.id);
  }
  startObservers(){
    this.disposers.push(this.ctx.on('session/event',(session,event)=>{const task=this.taskForSession(session.id);if(task)this.remember(task,event);},{global:true}));
    this.disposers.push(this.ctx.on('agent/created',({agent})=>{if(this.taskForSession(agent.id))this.guard(agent);},{global:true}));
    for(const key of ['approval/request','user-questions/request']){
      this.disposers.push(this.ctx.on(key,async(request,next)=>{
        const task=this.taskForSession(request.agent?.id??request.agent?.session?.id);
        if(!task||terminal(task.run.status)||task.run.turn===null)return next();
        const run=task.run;
        const kind=key==='approval/request'?'approval':'question';
        const callId=request.callId??request.exec?.callId??null;
        const tool=run.active_tools?.find(x=>x.call_id===callId);
        const questions=Array.isArray(request.questions)?request.questions.slice(0,20).map(q=>({id:redact(q.id,160),question:redact(q.question),detail:redact(q.detail),options:Array.isArray(q.options)?q.options.slice(0,20).map(o=>({label:redact(o.label),description:redact(o.description)})):[],multi_select:q.multiSelect===true})):[];
        const existing=run.interactions?.find(x=>x.kind===kind&&callId&&x.call_id===callId);
        const pending=registerPending(run,{kind,id:request.id??existing?.id??null,call_id:callId,tool_name:redact(request.toolName??request.exec?.name??tool?.name??existing?.tool_name,160)||null,reason:redact(request.reason??existing?.reason)||'未提供详情',tool_details:tool?.details??existing?.tool_details??{},questions,requested_at:existing?.requested_at??new Date().toISOString(),message:'请在此 DSH 会话的 GUI 中处理待办交互。',session_id:task.session_id});
        feedback(task,'waiting_for_user',{pending});this.changed(task);
        try{return await next();}finally{if(task.run===run&&!terminal(run.status)){
          resolvePending(run,{key:pending.key});feedback(task,'interaction_resolved',{kind,call_id:callId});this.changed(task);
        }}
      },{global:true,prepend:true}));
    }
  }
  async refresh(task){
    const existing=this.refreshes.get(task.task_id);if(existing)return existing;
    const promise=this.refreshOnce(task);this.refreshes.set(task.task_id,promise);
    try{return await promise;}finally{this.refreshes.delete(task.task_id);}
  }
  async refreshOnce(task){
    const agent=this.ctx.agents.get(task.session_id);if(agent)this.guard(agent);
    if(terminal(task.run.status)&&!task.run.active_jobs?.length)return;
    // Follow's opening snapshot is cold-readable and does not resume a session.
    const ac=new AbortController();const timer=setTimeout(()=>ac.abort(),10000);
    const stream=this.ctx.sessionController.follow({address:{kind:'session',sessionId:task.session_id},maxMessages:200},ac.signal);
    try{
      const first=await stream.next();if(first.done||first.value.type!=='snapshot')throw new Error('DSH history snapshot unavailable');
      const snap=first.value;let records=snap.records;
      while(snap.hasMore&&records.length&&records[0].event.seq>task.run.last_seq+1){
        const beforeSeq=records[0].event.seq;
        const controller=this.ctx.sessionController;
        const readEvents=controller.events??controller.page;
        const page=await readEvents.call(controller,{address:{kind:'session',sessionId:task.session_id},throughSeq:snap.cursor,beforeSeq,maxMessages:200},ac.signal);
        if(!page.records.length)break;records=[...page.records,...records];if(!page.hasMore)break;
      }
      const events=records.filter(record=>record.type==='event').map(record=>record.event);
      if(task.run.replay_pending){
        events.push(...(this.replayBuffers.get(task.task_id)??[]));this.replayBuffers.delete(task.task_id);
        task.run.replay_pending=false;events.sort((a,b)=>a.seq-b.seq);
      }
      for(const event of events)this.remember(task,event);
      if(!agent&&!terminal(task.run.status)){task.run.status='interrupted';task.run.pending=null;task.run.interactions=[];task.run.active_tools=[];task.run.finished_at=new Date().toISOString();task.run.error={code:'HOST_RESTARTED',message:'DSH Host restarted or the task agent was unloaded. This task was not automatically rerun.'};feedback(task,'interrupted',{error:task.run.error});this.changed(task);}
    }finally{clearTimeout(timer);ac.abort();await stream.return?.();}
  }
  request(id,fingerprint,taskId){
    requestId(id);const old=own(this.state.requests,id)?this.state.requests[id]:null;
    if(old){if(old.fingerprint!==fingerprint)throw new Error('request_id was already used with different input');return this.find(old.task_id);}
    this.state.requests[id]={fingerprint,task_id:taskId};return null;
  }
  async submit(args){return this.serial(async()=>{
    const cwd=text(args.workspace_path,'workspace_path',4096);if(!path.isAbsolute(cwd))throw new Error('workspace_path must be absolute');
    const prompt=text(args.prompt,'prompt');const title=text(args.title,'title',160);requestId(args.request_id);
    const fingerprint=hash({op:'submit',cwd,title,prompt});
    if(own(this.state.requests,args.request_id)){this.request(args.request_id,fingerprint);return taskView(this.find(this.state.requests[args.request_id].task_id));}
    const actual=await fs.promises.realpath(cwd);if(!(await fs.promises.stat(actual)).isDirectory())throw new Error('workspace_path must be an existing directory');
    const workspace=await this.ctx.workspaceRegistry.create(actual);
    const id='task-'+randomUUID();const sessionId='session-codex-'+randomUUID();const now=new Date().toISOString();
    const task={task_id:id,session_id:sessionId,title:title.startsWith('[Codex]')?title:'[Codex] '+title,workspace_path:actual,workspace_id:workspace.id,created_at:now,updated_at:now,revision:0,run:createRun(args.request_id,0)};
    this.state.tasks[id]=task;this.request(args.request_id,fingerprint,id);this.changed(task);
    try{
      const created=await this.ctx.sessionController.create({sessionId,workspaceId:workspace.id});
      if(created.sessionId!==sessionId)throw new Error('DSH returned a different session identity');
      const agent=this.ctx.agents.get(sessionId);if(!agent)throw new Error('DSH did not publish the created agent');this.guard(agent);
      await this.ctx.sessionController.rename({sessionId,title:task.title});
      task.run=createRun(args.request_id,agent.session.seq);task.revision++;this.changed(task);
      await this.deliver(task,prompt);
    }catch(error){this.failed(task,'SUBMIT_FAILED',error);}
    return taskView(task);
  });}
  async deliver(task,prompt){
    const instructions='[Codex 派发任务]\n请在当前 DSH 会话自行执行，遵守用户要求与当前权限策略，不得调用 Codex 子代理、Codex CLI 或递归调用 Codex MCP 桥接。重要阶段用简短公开消息说明进展，不输出内部推理或凭据。完成时报告实际结果、验证证据和未完成事项，并在最终答复末尾附上一个 dsh-result 代码块，内容为 JSON：{"summary":"结果摘要","artifacts":[{"path":"实际产物路径","description":"用途"}],"validation":[{"name":"实际执行的检查","result":"结果或未执行"}],"unfinished":["未完成事项"]}。没有产物或未完成项时填空数组；不得编造验证。\n\n';
    await this.ctx.sessionController.prompt({sessionId:task.session_id,requestId:task.run.request_id,content:[{type:'text',text:instructions+prompt}],mode:'queue',clientTimeZone:'Asia/Shanghai'},new AbortController().signal);
    task.revision++;this.changed(task);
  }
  async send(args){return this.serial(async()=>{
    const task=this.find(args.task_id);const prompt=text(args.prompt,'prompt');requestId(args.request_id);
    const fingerprint=hash({op:'send',task_id:task.task_id,prompt});
    if(own(this.state.requests,args.request_id)){this.request(args.request_id,fingerprint);return taskView(task);}
    await this.refresh(task);
    if(!terminal(task.run.status))throw new Error('Task is active; wait or cancel before starting another bridge run');
    this.request(args.request_id,fingerprint,task.task_id);
    const agent=this.ctx.agents.get(task.session_id);
    // A fresh high start cursor from the history baseline is needed after Host restarts.
    const startSeq=agent?.session.seq??task.run.last_seq+1;
    task.run=createRun(args.request_id,startSeq);task.revision++;this.changed(task);
    try{await this.deliver(task,prompt);}catch(error){this.failed(task,'SEND_FAILED',error);}
    return taskView(task);
  });}
  async result(id){const task=this.find(id);await this.refresh(task);return taskView(task);}
  failed(task,code,error){
    const r=task.run;r.status='failed';r.pending=null;r.interactions=[];r.active_tools=[];r.finished_at=new Date().toISOString();
    r.error={code,message:redact(error.message??error)};feedback(task,'failed',{error:r.error});this.changed(task);
  }
  async wait(args,signal){
    const task=this.find(args.task_id);const ms=args.timeout_ms??30000;const after=args.after_revision??-1;
    if(!Number.isInteger(ms)||ms<0||ms>45000)throw new Error('timeout_ms must be an integer between 0 and 45000');
    if(!Number.isInteger(after)||after< -1)throw new Error('after_revision must be an integer >= -1');
    await this.refresh(task);
    if(task.revision>after||terminal(task.run.status)||task.run.pending||ms===0)return taskView(task,after);
    await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);this.bus.off(task.task_id,finish);signal?.removeEventListener('abort',finish);resolve();};
      const timer=setTimeout(finish,ms);this.bus.once(task.task_id,finish);signal?.addEventListener('abort',finish,{once:true});if(signal?.aborted)finish();
    });return taskView(task,after);
  }
  async cancel(id){return this.serial(async()=>{
    const task=this.find(id);await this.refresh(task);
    if(terminal(task.run.status))return taskView(task);
    const agent=this.ctx.agents.get(task.session_id);if(!agent)throw new Error('Task agent is not active');
    task.run.status='cancelling';task.revision++;this.changed(task);
    // Cancel clears the inbox too, so a queued bridge request cannot run later.
    agent.cancel({kind:'user'});
    await Promise.race([agent.whenIdle(),new Promise(resolve=>setTimeout(resolve,3000))]);
    if(!terminal(task.run.status)&&agent.status==='idle'){task.run.status='cancelled';task.run.pending=null;task.run.interactions=[];task.run.active_tools=[];task.run.finished_at=new Date().toISOString();feedback(task,'cancelled');this.changed(task);}
    return taskView(task);
  });}
  async call(op,args={},signal){
    switch(op){
      case 'bridge_status':return {connected:true,bridge_version:packageInfo.version,feedback_version:1,dsh_version:this.dshVersion,supported_dsh:packageInfo.engines.dsh,host_instance:this.instance,pid:process.pid,started_at:this.started,gui_backend:true,active_agents:this.ctx.agents.list().filter(a=>a.status==='running').length,task_count:Object.keys(this.state.tasks).length};
      case 'submit_task':return this.submit(args);
      case 'send_message':return this.send(args);
      case 'get_task_result':return this.result(args.task_id);
      case 'wait_task':return this.wait(args,signal);
      case 'cancel_task':return this.cancel(args.task_id);
      case 'list_tasks':{const limit=args.limit??20;if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error('limit must be an integer between 1 and 100');return Object.values(this.state.tasks).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,limit).map(taskView);}
      default:throw new Error('Unknown bridge operation');
    }
  }
}

export async function apply(ctx,config={}){
  const dir=config.stateDir??path.join(process.env.DSH_HOME??path.join(os.homedir(),'.dsh'),'codex-bridge');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const access=JSON.parse(fs.readFileSync(path.join(dir,'access.json'),'utf8'));
  if(typeof access.token!=='string'||access.token.length<32)throw new Error('Bridge credential missing or invalid');
  let dshVersion=null;
  try {
    const {getDshRuntimeVersion}=await import('@deepseek-ai/dsh-app-boot');
    dshVersion=getDshRuntimeVersion();
  } catch {
    ctx.logger?.warn?.('DSH runtime version unavailable; bridge_status will report null.');
  }
  const bridge=new Bridge(ctx,dir,{dshVersion});bridge.startObservers();
  const expected=Buffer.from('Bearer '+access.token);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    const auth=Buffer.from(req.headers.authorization??'');
    if(req.headers.origin||auth.length!==expected.length||!timingSafeEqual(auth,expected)){res.writeHead(401).end(JSON.stringify({error:'Unauthorized bridge request'}));return;}
    if(req.method!=='POST'||req.url!=='/bridge'){res.writeHead(404).end('{}');return;}
    const ac=new AbortController();res.on('close',()=>ac.abort());
    try{
      if(!String(req.headers['content-type']??'').startsWith('application/json'))throw new Error('application/json required');
      let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>262144)throw new Error('Request too large');chunks.push(chunk);}
      const message=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result=await bridge.call(message.op,message.args,ac.signal);res.end(JSON.stringify({result}));
    }catch(error){if(!res.destroyed){res.writeHead(400).end(JSON.stringify({error:String(error.message??error)}));}}
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(config.port??0,'127.0.0.1',resolve);});
  const endpoint={url:`http://127.0.0.1:${server.address().port}/bridge`,host_instance:bridge.instance,pid:process.pid,bridge_version:packageInfo.version};
  atomic(path.join(dir,'endpoint.json'),endpoint);
  ctx.on('dispose',async()=>{
    bridge.disposed=true;
    for(const stop of bridge.disposers)stop();bridge.bus.removeAllListeners();
    if(fs.existsSync(path.join(dir,'endpoint.json'))){try{if(JSON.parse(fs.readFileSync(path.join(dir,'endpoint.json'),'utf8')).host_instance===bridge.instance)fs.unlinkSync(path.join(dir,'endpoint.json'));}catch{}}
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  });
  ctx.logger?.info?.('Codex MCP bridge ready on loopback; GUI-visible DSH sessions enabled.');
}
export default {name,inject,apply};
