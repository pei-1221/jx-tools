"""基于已验收的登录按钮包，生成游客登录接续验收包。"""
from copy import copy
import hashlib
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

ROOT=Path(__file__).resolve().parents[1]
def once(text,before,after):
    if text.count(before)!=1:
        raise ValueError('验收包基线不符 '+before[:70])
    return text.replace(before,after)
def module(path,imports,source=None):
    compiler="""const ts=require('typescript'),fs=require('node:fs');process.stdout.write(ts.transpileModule(fs.readFileSync(0,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText)"""
    code=subprocess.run(['node','-e',compiler],input=source if source is not None else (ROOT/'src'/path).read_text(),cwd=ROOT,text=True,capture_output=True,check=True).stdout
    return '(()=>{const exports={},require=k=>({'+imports+'})[k];\n'+code+'\nreturn exports})()'

def frozen_source(path):
    """旧包保留 7c323f7 的存储实现和显示组件，项目新弹窗使用独立的打包入口。"""
    return subprocess.run(['git', 'show', '7c323f7bb81e6b1e5b9210846a369a462feaff37:code/source/src/' + path],
                          cwd=ROOT, check=True, capture_output=True, text=True).stdout

def patch(js):
    store=frozen_source('domain/local-project.ts')
    extra=store[store.index('/** 仅枚举当前账号'):]+'\nexport {archiveRange}'
    data='const jxContinuedStore='+module('', '', 'const inStore=Zs,checkExpiry=Ys,projectKey=Xs,sameSnapshot=tc,identityKey=qs;\n'+extra)+';'
    data+='const jxGuest='+module('account/guest-project.ts',"""'../domain/project.ts':{defaultAttendance:Ca,sourceForVersion:Ta},'../domain/local-project.ts':{sameSpace:Js}""")+';'
    data+='const jxKept='+module('project-ui/KeptProjects.tsx',"""'react':f,'react/jsx-runtime':U,'../domain/local-project':jxContinuedStore""",frozen_source('project-ui/KeptProjects.tsx'))+';'
    data+='const jxGuestSave='+module('membership/guest-save.ts',"""'../domain/local-project':{reuseTemplates:ic}""")+';'
    boundary=module('account/AccountBoundary.tsx',"""'react':f,'react/jsx-runtime':U,'../domain/project':{sourceForVersion:Ta},'../workers/client':{dataTask:(op,args)=>kS(args.project)},'./guest-project':jxGuest,'../domain/local-project':{...jxContinuedStore,clearClosedProject:ec,currentSpace:Qs,sameSpace:Js,initialGuest:Ks,switchSpace:$s},'./client':{accountApi:Tn,accountsEnabled:wn,AccountRequestError:V},'./context':{AccountContext:Sn},'./AccountDialog':{AccountDialog:ac}""")
    a,b=js.index('var oc=`jx-confirmed-closed-project`'),js.index('var lc=l(xn(),1);')
    js=js[:a]+data+'const cc='+boundary+'.AccountBoundary;\n'+js[b:]
    js=once(js,'function ac({ mode, user, close, change })', 'function ac({ mode, user, close, change, continuingFile })')
    js=once(js,'void run(submit); }, children: [tab', '''void run(submit); }, children: [continuingFile && tab!=='reset' && _jsx("small",{children:"登录后将在此账号的本机工作区继续处理「"+continuingFile+"」。"}),tab''')
    js=once(js,'i.delete(Xs(e)),i.delete([`reuse`,e.owner])','i.delete(jxContinuedStore.archiveRange(e.owner)),i.delete(Xs(e)),i.delete([`reuse`,e.owner])')
    js=once(js,'t.delete(Xs({owner:e,generation:``})),t.delete([`reuse`,e])','t.delete(jxContinuedStore.archiveRange(e)),t.delete(Xs({owner:e,generation:``})),t.delete([`reuse`,e])')
    js=once(js,'let t=!0;return rc(kS,e).then(e=>{t&&(_.current=e,o(e),i(!0))}', 'let t=!0,baseline=_.current;return rc(kS,e).then(e=>{if(t){if(_.current===baseline){_.current=e;o(e)}i(!0)}}')
    js=once(js,'return{project:t,recent:a,ready:r,busy:l,saving:s>0','return{adopt:next=>{y.current++;_.current=next;g.current=next;b.current=false;n(next);o(next);i(true)},project:t,recent:a,ready:r,busy:l,saving:s>0')
    js=once(js,'(l||u||a||x||d)&&e.preventDefault()', '(l||u||a||(x&&!e.detail?.continuing)||d)&&e.preventDefault()')
    js=once(js,'let T=e===`home`,E=e&&e!==`home`?e:void 0,D=c&&E',"""const adoptRef=f.useRef(r.adopt);adoptRef.current=r.adopt;f.useLayoutEffect(()=>{
      if(n.owner===null&&c&&(e==='cleaning'||e==='attendance')&&c.modules[e].inputId)return jxGuest.registerGuest({space:n,project:c,tool:e,adopt:next=>adoptRef.current(next)})
    },[n,e,c]);let T=e===`home`,E=e&&e!==`home`?e:void 0,D=c&&E""")
    js=once(js,'function EC({mode:e,project:t,onClose:n,onRestore:r})','function EC({mode:e,project:t,onClose:n,onRestore:r,kept})')
    js=once(js,'children:[(0,U.jsx)(`input`,{ref:c,type:`file`,accept:`.jx,.jianxu`','children:[kept,(0,U.jsx)(`input`,{ref:c,type:`file`,accept:`.jx,.jianxu`')
    js=once(js,'EC,{mode:d,project:c,onClose:()=>p(void 0),onRestore:ce}',"""EC,{mode:d,project:c,onClose:()=>p(void 0),onRestore:ce,kept:d==='restore'&&n.owner&&f.createElement(jxKept.KeptProjects,{space:n,pick:async(id,name)=>{
      await jxContinuedStore.swapKeptProject(n,id,name,r.recent);const restored=await r.restore();p(undefined);v('');g(false);b(i=>i+1);t(restored.lastTool)
    }})}""")
    a,b=js.index('const jxScheduleUI='),js.index('function qy({source:')
    js=js[:a]+'const jxScheduleUI='+module('membership/ScheduleSettings.tsx',"""'react':f,'react/jsx-runtime':U,'./single-arrangements':jxSingles""")+';\n'+js[b:]
    js=once(js,'rows:p?displayRules(false,true,true):[], plan:pe','rows:displayRules(false,true,true), plan:pe')
    js=once(js,'login:p?undefined:h, add:addRule','login:p?undefined:h,loginForPlans:loginToContinue, add:addRule')
    js=once(js,'let{user:p,space:m,login:h}=Cn()','let{user:p,space:m,login:h,loginToContinue}=Cn()')
    js=once(js,'const next=await ic(m,"attendance",{name,', '''if(!p&&value){const space=await loginToContinue();if(!space)throw Error('方案尚未保存。');_(await jxGuestSave.saveGuestTemplate(space,'attendance',name,value));C(name);y(name);return}
        const next=await ic(m,"attendance",{name,''')
    js=once(js,'let{user:c,space:l,login:u}=Cn(),d=Qe()', 'let{user:c,space:l,login:u,loginToContinue}=Cn(),d=Qe()')
    js=once(js,':(0,U.jsx)(`button`,{type:`button`,className:`secondary`,onClick:u,children:`登录使用`}),y&&', ''':f.createElement('fieldset',{disabled:x||i},f.createElement('label',null,'模板名称 ',f.createElement('input',{value:h,maxLength:60,onChange:e=>g(e.target.value)})),f.createElement('button',{type:'button',className:'secondary',disabled:!h.trim(),onClick:()=>void ee(async()=>{
      const key=h.trim(),value=a(),target=await loginToContinue();if(!target)return;const values=await jxGuestSave.saveGuestTemplate(target,e,key,value);m(values);v(key);b('模板已保存到当前账号的本机工作区。')
    })},'保存当前设置'),f.createElement('button',{type:'button',className:'secondary',onClick:u},'登录使用')),y&&''')
    js=once(js,'{to:`/services`,children:`查看权益`}', '{to:`/services`,target:"_blank",rel:"noopener noreferrer",children:`查看权益`}')
    js=once(js,'勾选“同时保存本月单次安排”会选中全部指定日期排班和临时调班。逐条取消不需要的安排，再点“保存方案”。','勾选“同时保存本月单次安排”会选中全部指定日期排班和临时调班。逐条取消不需要的安排，再点“保存方案”。游客可从“保存本月规则”填写方案名称，点“保存方案”后登录。登录成功后会继续当前项目，并将方案存入当前账号的本机工作区。')
    return js

def build(base,target):
    if hashlib.sha256(base.read_bytes()).hexdigest()!=BASE or base.resolve()==target.resolve():raise ValueError('请使用已验收的登录按钮包。')
    with ZipFile(base) as src, ZipFile(target,'w') as dst:
        path=next(n for n in src.namelist() if n.startswith('dist/assets/index-') and n.endswith('.js'))
        data=patch(src.read(path).decode()).encode()
        name='dist/assets/index-'+hashlib.sha256(data).hexdigest()[:12]+'.js'
        html=once(src.read('dist/index.html').decode(),Path(path).name,Path(name).name).encode()
        for f in src.infolist():
            item=copy(f)
            if f.filename==path:item.filename=name
            dst.writestr(item,data if f.filename==path else html if f.filename=='dist/index.html' else src.read(f))
    with ZipFile(target) as check:
        if check.testzip():raise ValueError('生成的验收包不完整。')
BASE='13c4cca90bb24c015dacbe5e28caa03853dbe70dd1b0278563bd2cfd10353285'
if __name__=='__main__':build(*map(Path,sys.argv[1:]))
