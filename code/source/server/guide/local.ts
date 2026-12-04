// Adapter for the loopback Windows acceptance server. Production uses CloudBase.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { HelpStore } from './server/service.ts'
import type { PublishedHelp, HelpCategory, HelpDocument, EditableArticle } from './model.ts'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes,randomUUID } from 'node:crypto'
import { HelpService } from './server/service.ts'
import { validatePng } from './server/png.ts'
import { imageIds } from './model.ts'

export function localGuides(directory:string,origin:string,root:string,password:string) {
  const db=new DatabaseSync(join(directory,'help.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS help (module TEXT, key TEXT, value TEXT NOT NULL, PRIMARY KEY(module,key))')
  const read=db.prepare('SELECT value FROM help WHERE module=? AND key=?')
  const write=db.prepare('INSERT OR REPLACE INTO help VALUES(?,?,?)')
  const get=(module:string,key:string)=>JSON.parse(String(read.get(module,key)?.value??'null'))
  const put=(module:string,key:string,value:unknown)=>write.run(module,key,JSON.stringify(value))
  const allowed:Record<string,string[]>=JSON.parse(readFileSync(new URL('./images.json',import.meta.url),'utf8'))
  const html=readFileSync(join(root,'index.html'),'utf8')
  const sessions=new Set<string>()
  let queue=Promise.resolve()
  const services=new Map<string,HelpService>()
  for(const [module,ids] of Object.entries(allowed)) {
    const tag=module==='attendance'?'jx-published-help':module==='cleaning'?'jx-cleaning-published-help':''
    const snap=tag && html.match(new RegExp('<script[^>]+id="'+tag+'"[^>]*>([\\s\\S]*?)</script>'))?.[1]
    if(snap && !get(module,'state')){
      const s:PublishedHelp=JSON.parse(snap)
      if(module==='attendance' && s.version==='613ab551-4c46-4f35-9743-bb0e7a957888' && !s.document.categories.some(c=>c.id==='chapter-8')){
        const extra:{category:HelpCategory;articles:EditableArticle[]}=JSON.parse(readFileSync(new URL('./attendance-cases.json',import.meta.url),'utf8'))
        const ids=new Set([...s.document.articles,...extra.articles].map(a=>a.id))
        s.document.categories.push(extra.category)
        s.document.articles.push(...extra.articles.map(a=>({...a,related:a.related.filter(id=>ids.has(id))})))
      }
      db.exec('BEGIN')
      try{put(module,'v-'+s.version,{id:s.version,document:s.document,note:'随包版本',createdAt:''})
        for(const [id,url] of Object.entries(s.images??{}))put(module,id,{id,url})
        put(module,'state',{revision:1,draft:s.document,publishedId:s.version});db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
    }
    const fetchState=async()=>get(module,'state'),revision=async (id:string)=>get(module,'v-'+id)
    const store:HelpStore={state:fetchState,revision,asset:async id=>get(module,id),revisions:async()=>db.prepare("SELECT value FROM help WHERE module=? AND key LIKE 'v-%' ORDER BY rowid DESC LIMIT 100").all(module).map(r=>JSON.parse(String(r.value))),
      transaction(work){const next=queue.then(async()=>{
        const staged:[string,unknown][]=[]
        const result=await work({state:fetchState,revision,putState:async s=>{staged.push(['state',s])},putRevision:async v=>{staged.push(['v-'+v.id,v])}})
        db.exec('BEGIN');try{for(const [key,value] of staged)put(module,key,value);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}return result
      });queue=next.then(()=>{},()=>{});return next}}
    services.set(module,new HelpService(store,new Set(ids),new Set(['local-editor'])))
  }
  const actor={uid:'local-editor',anonymous:false}
  const links=(module:string,doc?:HelpDocument|null)=>Object.fromEntries((doc?imageIds(doc):[]).map(id=>[id,get(module,id)?.url]))
  return async(req:IncomingMessage,res:ServerResponse,url:URL)=>{
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value))}
    try{
      if(req.method==='GET' && url.pathname==='/api/guide/public'){
        const module=url.searchParams.get('guide')||'attendance',service=services.get(module),v=await service?.publicVersion()
        return v?send(200,{guide:module,version:v.id,document:v.document,images:links(module,v.document)}):send(404,{})
      }
      if(req.method!=='POST'||url.pathname!=='/api/guide/editor'||req.headers.origin!==origin)return send(403,{ok:false})
      const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>1800000)return send(413,{ok:false});chunks.push(chunk)}
      const params=JSON.parse(Buffer.concat(chunks).toString('utf8')),token=req.headers.cookie?.match(/(?:^|; )jx_help=([a-f0-9]+)/)?.[1]
      if(params.action==='login'){
        if(params.username!=='editor'||params.password!==password)return send(403,{ok:false,error:'账号或密码不正确'})
        const next=randomBytes(28).toString('hex');sessions.add(next);res.setHeader('Set-Cookie','jx_help='+next+'; Path=/api/guide; HttpOnly; SameSite=Strict');return send(200,{ok:true,data:true})
      }
      if(params.action==='session')return send(200,{ok:true,data:!!token && sessions.has(token)})
      if(!token || !sessions.has(token))return send(403,{ok:false,error:'请重新登录'})
      const parts=String(params.action).split(':'),action=parts.pop(),module=parts.length?parts.join(':'):'attendance',service=services.get(module)
      let data
      if(!service)throw Error('未知指南')
      switch(action){
        case 'logout':sessions.delete(token!);res.setHeader('Set-Cookie','jx_help=; Path=/api/guide; HttpOnly; SameSite=Strict; Max-Age=0');data=true;break
        case 'read':{const state=await service.readerState(actor);data={...state,images:{...links(module,state.published),...links(module,state.state?.draft)}};break}
        case 'save':data=await service.save(actor,params.revision,params.document);break
        case 'publish':case 'rollback':data=await service.publish(actor,params.revision,params.note,action==='rollback'?params.version:undefined);break
        case 'history':data=await service.history(actor);break
        case 'upload':{if(typeof params.source!=='string'||!params.source.trim()||params.source.length>200)throw Error('请填写图片来源')
          const url='data:image/png;base64,'+validatePng(params.base64).toString('base64'),id='asset:'+randomUUID();put(module,id,{id,url,source:params.source});data={id,url};break}
        default:throw Error('不支持的操作')
      }send(200,{ok:true,data})
    }catch(e){send(400,{ok:false,error:e instanceof Error ? e.message : String(e)})}
  }
}
