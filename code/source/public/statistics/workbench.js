'use strict';
window.openStatistics = function(host) {
const $=id=>document.getElementById(id);
const icons={sheet:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 9v12"/>',chart:'<path d="M4 20h16M6 16v-5m6 5V4m6 12V8"/>',tune:'<path d="M3 6h10m4 0h4M3 12h3m4 0h11M3 18h11m4 0h3"/><circle cx="15" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',layers:'<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 17l9 5 9-5"/>',export:'<path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/>',grid:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',chev:'<path d="m6 9 6 6 6-6"/>',tag:'<path d="M4 5h15M4 12h11M4 19h15"/>'};
const ico=k=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+(icons[k]||'')+'</svg>';document.querySelectorAll('[data-ico]').forEach(x=>x.innerHTML=ico(x.dataset.ico));
const modal=$('modal');function closeModal(){modal.close()}modal.querySelector('.close').onclick=closeModal;modal.onclick=e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeModal()}};
function showModal(title,body,apply=null,wide=false,label='应用'){modal.classList.toggle('wide',wide);$('modalTitle').textContent=title;modal.setAttribute('aria-labelledby','modalTitle');$('modalBody').innerHTML=body;$('modalFoot').innerHTML=apply?'<button id="cancel">取消</button><button class="primary" id="apply">'+label+'</button>':'<button id="cancel">关闭</button>';$('cancel').onclick=closeModal;if(apply)$('apply').onclick=()=>{if(apply()===false)return;closeModal();render()};if(!modal.open)modal.showModal()}
function listChoices(group,items,selected,labels){return '<div class="choices">'+items.map(k=>'<label class="choice"><input type="checkbox" name="'+group+'" value="'+xmlEscape(k)+'" '+(selected.has(k)?'checked':'')+'>'+xmlEscape(labels(k))+'</label>').join('')+'</div>'}
const checked=name=>[...document.querySelectorAll('input[name="'+name+'"]:checked')].map(x=>x.value);
const error=msg=>{const el=$('issue');if(el)el.textContent=msg;return false};
function options(items,val){return Object.entries(items).map(([key,label])=>'<option value="'+key+'" '+(key===val?'selected':'')+'>'+xmlEscape(label)+'</option>').join('')}
let activeMenuButton=null;
function closeStatMenu(restore=false){
 if(!activeMenuButton)return;
 const button=activeMenuButton;button.setAttribute('aria-expanded','false');activeMenuButton=null;$('statMenu').hidden=true;
 if(restore)button.focus({preventScroll:true});
}
function statMenu(button,actions){
 if(activeMenuButton===button){closeStatMenu(true);return}
 closeStatMenu();activeMenuButton=button;button.setAttribute('aria-expanded','true');
 const box=$('statMenu');box.replaceChildren();
 actions.forEach(([label,act])=>{const item=document.createElement('button');item.type='button';item.textContent=label;if(label==='批量复用报表')item.dataset.jxFree='限免';
  item.onclick=()=>{closeStatMenu(true);act()};box.append(item)});
 box.hidden=false;
 const rect=button.getBoundingClientRect(),width=box.offsetWidth,height=box.offsetHeight;
 box.style.left=Math.max(8,Math.min(rect.left,innerWidth-width-8))+'px';
 box.style.top=(rect.bottom+height+8<=innerHeight?rect.bottom+3:Math.max(8,rect.top-height-3))+'px';
 box.firstElementChild.focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(activeMenuButton&&!activeMenuButton.contains(e.target)&&!$('statMenu').contains(e.target))closeStatMenu()});
document.addEventListener('focusin',e=>{if(activeMenuButton&&e.target!==activeMenuButton&&!$('statMenu').contains(e.target))closeStatMenu()});
document.addEventListener('keydown',e=>{
 if(!activeMenuButton)return;
 if(e.key==='Escape'){e.preventDefault();closeStatMenu(true)}
 else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
  const buttons=Array.from($('statMenu').children),i=buttons.indexOf(document.activeElement),n=buttons.length;
  e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n].focus();
 }
});
document.addEventListener('scroll',()=>closeStatMenu(),true);window.addEventListener('resize',()=>closeStatMenu());
function columnActions(button,col){
 const actions=[];
 if(col.field)actions.push(col.field===state.date?['选择显示月份',()=>$('periodBtn').click()]:['筛选'+names[col.field],()=>{closePanel();setFilters(col.field)}]);
 function sort(direction){state.sort=direction?{key:col.key,direction}:null;render()}
 actions.push([col.field?'升序排列':'从大到小',()=>sort(col.field?1:-1)],[col.field?'降序排列':'从小到大',()=>sort(col.field?-1:1)]);
 if(state.sort?.key===col.key)actions.push(['恢复默认顺序',()=>sort(0)]);
 statMenu(button,actions);
}

const input=host.input;
const matrix=input.footerRows ? input.rows.slice(0,-input.footerRows) : input.rows;
const fields=fieldsOf(matrix);
const displayDates=new Map();
for(const [line,col,,text] of input.dateCells||[]){
 if(fields[col]){fields[col].date=true;fields[col].number=false;displayDates.set(line+','+col,text)}
}
const fieldsByKey=new Map(fields.map(f=>[f.key,f]));
const names=Object.fromEntries(fields.map(f=>[f.key,f.label]));
const numbers=Object.fromEntries(fields.filter(f=>f.number).map(f=>[f.key,f.label]));
const dates=Object.fromEntries(fields.filter(f=>f.date).map(f=>[f.key,f.label]));
const rows=recordsOf(matrix.slice(1),fields,Object.fromEntries(fields.map(f=>[f.key,f.i])),input.date1904,input.sourceRows);

const fresh=defaults(fields,rows);
if(host.legacy && host.legacy.group!=='' && host.legacy.amount!==''){
 const group=fields[Number(host.legacy.group)],amount=fields[Number(host.legacy.amount)];
 if(group && amount?.number){fresh.row=[group.key];fresh.amount=amount.key;if(fresh.col===group.key)fresh.col=''}
}
const saved=host.saved?.input===input.id ? host.saved : null;
let state=saved?.state || fresh, savedWidths=saved?.widths || {}, lastSaved=JSON.stringify(saved);
let latestReport, statusTimer;
function publish(report){
 latestReport=report;
 if(editing)return;
 const settings={input:input.id,state,widths:savedWidths}, text=JSON.stringify(settings);
 if(text===lastSaved)return;
 lastSaved=text;
 host.save(JSON.parse(text),report.groupCount?report.grid:[],state.row.length?fields.findIndex(f=>f.key===state.row[0]):-1,fields.findIndex(f=>f.key===state.amount));
}
function publishWidths(){if(latestReport)publish(latestReport)}
function toast(text){const box=$('statStatus');box.textContent=text;box.hidden=false;clearTimeout(statusTimer);statusTimer=setTimeout(()=>box.hidden=true,3500)}
function hideColumnMenu(){closeStatMenu()}
const values=k=>unique(rows,k).sort((a,b)=>a.localeCompare(b,'zh-CN'));
function updateSummary(r){
 $('periodBtn').hidden=!state.date;
 $('visiblePeriod').textContent=state.date?'显示期间　'+(state.shown?.join('、') || '全部'):'';
 $('filterSummary').textContent=Object.entries(state.filters).map(([k,v])=>names[k]+' '+v.join('、')).join(' / ');
 const cards=[];
 if(state.amount)cards.push([names[state.amount]+'合计',num(sumField(r.visible,state.amount)),/金额|预算|收入|支出|成本/.test(names[state.amount])?'元':'']);
 cards.push(['记录条数',r.visible.length,'条']);
 const people=fields.find(f=>/报销人|员工姓名|员工号/.test(f.name));
 const u=people?.key||state.unique;
 if(u)cards.push([people?'人数':names[u]+'去重数',distinctCount(r.visible,u),people?'人':'']);
 $('summary').innerHTML=cards.map(([label,n,u])=>'<div class="measure"><span>'+xmlEscape(label)+'</span><strong>'+xmlEscape(n)+'<small>'+u+'</small></strong></div>').join('');
}
function setFilters(only){
 const keys=only?[only]:fields.map(f=>f.key);
 const content=keys.map(k=>'<fieldset><legend>'+xmlEscape(names[k])+'</legend>'+listChoices('pick'+k,values(k),new Set(state.filters[k]||values(k)),v=>fieldLabel(k,v))+'</fieldset>').join('');
 showModal('数据筛选',content+'<p id="issue" class="feedback"></p>',()=>{
  const next={...state.filters};
  for(const k of keys){const picks=checked('pick'+k);if(!picks.length && rows.length)return error('请至少选择一个'+names[k]+'。');if(picks.length===values(k).length)delete next[k];else next[k]=picks}
  state.filters=next;
 });
}
const panel=$('statPanel');
const panelChecked=name=>Array.from(panel.querySelectorAll('input[name="'+name+'"]:checked'),input=>input.value);
let editing=null;
function closePanel(apply=false){
 if(!editing)return;
 const previous=editing;
 if(!apply){state=previous.state;savedWidths=previous.widths}
 editing=null;
 panel.hidden=true;
 panel.replaceChildren();
 previous.button.setAttribute('aria-expanded','false');
 $('previewStatus').hidden=true;
 render();
}
function openPanel(button,html,read,prepare){
 editing={button,state,widths:savedWidths};
 state=structuredClone(state);
 savedWidths=structuredClone(savedWidths);
 button.setAttribute('aria-expanded','true');
 panel.setAttribute('aria-labelledby',button.id);
 panel.innerHTML=html;
 panel.hidden=false;
 const issue=$('panelIssue'),apply=$('panelApply');
 function preview(){
  const message=read()||'';
  issue.textContent=message;
  apply.disabled=Boolean(message);
  if(message)return;
  render();
 }
 if(prepare)prepare();
 panel.onchange=preview;
 apply.onclick=()=>{preview();if(!apply.disabled){closePanel(true);button.focus({preventScroll:true})}};
 $('panelCancel').onclick=()=>{closePanel();button.focus({preventScroll:true})};
 panel.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();closePanel();button.focus({preventScroll:true})}};
}
const panelActions='<div class="panel-actions"><button id="panelCancel">取消</button><button class="primary" id="panelApply">应用</button></div>';
const panelIssue='<p id="panelIssue" role="status"></p>';
function groupedPanel(title,body){
 return '<div class="panel-top"><h3>'+title+'</h3>'+panelActions+'</div>'+body+panelIssue;
}
function inlineFilters(){
 const sets=fields.map(({key,label})=>{
  const items=values(key);
  return '<fieldset><legend>'+xmlEscape(label)+'</legend>'+listChoices('pick'+key,items,new Set(state.filters[key]||items),v=>fieldLabel(key,v))+'</fieldset>';
 });
 openPanel($('filterBtn'),groupedPanel('数据筛选','<div class="filter-sets">'+sets.join('')+'</div>'),()=>{
  const filters={};
  for(const {key,label} of fields){
   const picks=panelChecked('pick'+key);
   if(!picks.length&&rows.length)return '请至少选择一个'+label+'。';
   if(picks.length<values(key).length)filters[key]=picks;
  }
  state.filters=filters;
 });
}
function inlinePeriods(){
 const months=values(state.date).filter(m=>m&&(!state.filters[state.date]||state.filters[state.date].includes(m)));
 openPanel($('periodBtn'),groupedPanel('显示期间','<fieldset><legend>页面与导出展示的月份</legend>'+listChoices('shown',months,new Set(state.shown??months),v=>v)+'</fieldset>'),()=>{
  const picks=panelChecked('shown');
  if(!picks.length)return '请选择展示月份。';
  state.shown=picks;
 });
}
function inlineFields(){
 const fieldOptions=(items,value)=>options(Object.fromEntries(Object.entries(items).map(([key,label])=>[key,xmlEscape(label)])),value);
 const groups=[['常用',['sum','count','avg','max','min','uniq','valid']],['占比与比值',['share','ratio']],['期间比较',['yoy','mom','yearDiff','monthDiff']],['累计与排名',['ytd','rank']]];
 const hasNumbers=Object.keys(numbers).length>0,hasDates=Object.keys(dates).length>0;
 const metricGroups=groups.map(([label,items])=>{
  const keys=items.filter(k=>(hasNumbers||['count','uniq'].includes(k))&&(hasDates||!calendarMetrics.has(k)));
  return keys.length?'<div class="metric-group"><span>'+label+'</span>'+listChoices('met',keys,new Set(state.met),k=>metric[k])+'</div>':'';
 }).join('');
 const selector=(label,id,opts,value)=>'<label>'+label+'<select id="'+id+'">'+fieldOptions(opts,value)+'</select></label>';
 const layout='<div class="layout-side"><div class="panel-top"><h3>字段布局</h3></div><div class="row-fields"><span>行字段</span>'+listChoices('row',Object.keys(names),new Set(state.row),k=>names[k])+'</div><div class="panel-selects">'+selector('列字段','colSelect',{},'')+(hasNumbers?selector('数值字段','amountField',numbers,state.amount):'')+(hasDates?selector('期间字段','dateField',{'':'无',...dates},state.date):'')+'</div></div>';
 const extraOptions='<div id="extraRankAndYtd" class="panel-selects" hidden>'+selector('累计范围','ytdRange',{year:'本年累计'},'year')+selector('排名依据','rankBasis',{sum:'合计',avg:'平均值',valid:'有效数值个数'},state.rankBasis||'sum')+selector('排名顺序','rankOrder',{desc:'从高到低',asc:'从低到高'},state.rankOrder||'desc')+'</div>';
 const extra=extraOptions+'<div id="ratioConfig" hidden><div class="panel-selects">'+selector('分子（求和）','numField',numbers,state.numerator)+selector('分母（求和）','denField',numbers,state.denominator)+'</div><p id="ratioMath"></p></div><div class="panel-selects"><div id="uniqConfig" hidden>'+selector('去重字段','uniqSelect',names,state.unique)+'</div><div id="basisConfig" hidden>'+selector('占比','basisSelect',{col:'占列合计',row:'占行合计',all:'占总计'},state.basis)+'</div></div>';
 const body='<div class="field-columns">'+layout+'<div class="metric-side"><div class="panel-top"><h3>统计指标</h3>'+panelActions+'</div>'+metricGroups+extra+'</div></div>'+panelIssue;
 function choices(previous){
  const row=panelChecked('row');
  const allowed={'':'无列字段',...Object.fromEntries(Object.entries(names).filter(([k])=>!row.includes(k)))};
  $('colSelect').innerHTML=fieldOptions(allowed,Object.hasOwn(allowed,previous)?previous:'');
 }
 function extras(){
  const met=panelChecked('met');
  $('ratioConfig').hidden=!met.includes('ratio');
  $('uniqConfig').hidden=!met.includes('uniq');
  $('basisConfig').hidden=!met.includes('share');
  $('extraRankAndYtd').hidden=!met.includes('ytd')&&!met.includes('rank');
  $('ytdRange').parentElement.hidden=!met.includes('ytd');
  $('rankOrder').parentElement.hidden=$('rankBasis').parentElement.hidden=!met.includes('rank');
  for(const o of $('rankBasis').options)o.text=($('amountField')?.selectedOptions[0]?.text||'')+metric[o.value];
 }
 openPanel($('fieldsBtn'),body,()=>{
  extras();
  const selected=new Set(panelChecked('met'));
  const met=Object.keys(metric).filter(key=>selected.has(key));
  const row=panelChecked('row'),date=$('dateField')?.value||'';
  if(!row.length||!met.length)return '请至少选择一个行字段和一个统计指标。';
  if(!date&&met.some(k=>calendarMetrics.has(k)))return '请选择用于对比的期间字段。';
  const base=editing.state;
  const shown=date===base.date?base.shown:date?values(date).filter(Boolean).slice(-2):null;
  Object.assign(state,{row,met,date,shown,col:$('colSelect').value,amount:$('amountField')?.value||'',unique:$('uniqSelect').value,basis:$('basisSelect').value,numerator:$('numField').value,denominator:$('denField').value});
  if(met.includes('rank')){state.rankBasis=$('rankBasis').value;state.rankOrder=$('rankOrder').value}
  state.view=state.col?base.view:'group';
  state.sort=JSON.stringify({...state,sort:base.sort})===JSON.stringify(base)?base.sort:null;
 },()=>{
  choices(state.col);extras();
  panel.querySelectorAll('[name=row]').forEach(el=>{el.onchange=()=>choices($('colSelect').value)});
  updateRatio();
 });
}
function updateRatio(){
 if(!$('ratioConfig')||$('ratioConfig').hidden||!latestReport)return;
 const sum=k=>sumField(latestReport.visible,k);
 const a=sum($('numField').value),b=sum($('denField').value);
 $('ratioMath').textContent='当前显示期间　'+num(a)+' ÷ '+num(b)+' = '+(b?pct(a/b):'分母为 0');
}

function drill(d){
 function panel(other){
  const list=other?d.other:d.a;
  const head=['源行',...fields.map(f=>f.label)],title=[...Object.values(d.keys),metricLong(d.k,state,names),d.text].join(' / ');
  showModal('核对明细','<div class="formula"><strong>'+xmlEscape(title)+'</strong><br>'+xmlEscape(d.rule)+'</div><div class="tabs"><button id="detailA" aria-pressed="'+!other+'">'+(d.k==='ytd'?'累计明细':'本期明细')+'（'+d.a.length+'）</button>'+(d.ref?'<button id="detailB" aria-pressed="'+other+'">'+d.ref+'（'+d.other.length+'）</button>':'')+'</div><div class="detail-table"><table><thead><tr>'+head.map(v=>'<th>'+xmlEscape(v)+'</th>').join('')+'</tr></thead><tbody>'+list.map(r=>'<tr>'+[r.line??'无原表行号',...fields.map(f=>displayDates.get(r.inputIndex+','+f.i)??r.raw[f.i])].map(v=>'<td>'+xmlEscape(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>',null,true);
  // Format only cells in this open detail table. Reuse the source worksheet lookup across drill-downs.
  const table=modal.querySelector('.detail-table table');
  const missing=[];
  for(const [i,record] of list.entries()){
   const sourceLine=record.line;
   if(!sourceLine)continue;
   for(const f of fields){
    if(typeof record.raw[f.i]==='number'&&!displayDates.has(record.inputIndex+','+f.i)){
     missing.push([i,sourceLine,f.i,record.raw[f.i]]);
    }
   }
  }
  if(missing.length&&host.loadSourceDateDisplay){
   host.loadSourceDateDisplay().then(lookup=>{
    if(!lookup||!modal.open||!table.isConnected)return;
    for(const [i,line,col,value] of missing){
     const text=lookup(line,col,value);
     if(text!==undefined)table.tBodies[0].rows[i].cells[col+1].textContent=text;
    }
   });
  }
  $('detailA').onclick=()=>panel(false);if($('detailB'))$('detailB').onclick=()=>panel(true);
 }
 panel(false);
}
const storageKey='jx-statistics.templates.v1.'+encodeURIComponent(host.owner||'');
const presets=fields.filter(f=>!f.number&&!f.date).slice(0,2).map(f=>({
 id:'default-'+f.key,name:f.label+'汇总',settings:snapshot({...fresh,row:[f.key],date:'',col:'',shown:null,met:fresh.amount?['sum','count']:['count']},rows,fields)
}));
if(!presets.length)presets.push({id:'default',name:'当前报表',settings:snapshot(fresh,rows,fields)});
function personal(){try{return host.owner?JSON.parse(localStorage.getItem(storageKey)||'[]'):[]}catch{return []}}
function persist(items){try{localStorage.setItem(storageKey,JSON.stringify(items));return true}catch{return error('本机存储空间不足，模板未保存。')}}
function saveTemplate(item=null,copy=false){
 showModal(copy?'复制模板':item?'编辑模板':'保存当前报表为模板','<label>模板名称<input class="name-input" maxlength="60" id="templateName"></label>'+(item&&!copy?'<label class="choice"><input type="checkbox" id="replaceSettings">使用当前报表设置</label>':'')+'<p class="feedback" id="issue"></p>',()=>{
  const name=$('templateName').value.trim(),items=personal(),id=item&&!copy?item.id:crypto.randomUUID();
  if(!name||[...presets,...items].some(t=>t.name===name&&t.id!==id))return error('请输入未使用的模板名称。');
  const settings=item&&!$('replaceSettings')?.checked?item.settings:snapshot(state,rows,fields);
  if(!persist([...items.filter(t=>t.id!==id),{id,name,settings}]))return false;
  toast('已保存「'+name+'」');
 },false,'保存');
 $('templateName').value=copy?item.name+' 副本':item?.name||'';$('templateName').focus();
}
function manage(){
 const items=personal();
 showModal('我的模板',items.map((t,i)=>'<div class="report-item"><div>'+xmlEscape(t.name)+'</div><button data-copy="'+i+'">复制</button><button data-edit="'+i+'">编辑</button><button data-delete="'+i+'">删除</button></div>').join('')||'<p>还没有保存的模板。</p>',null,true);
 for(const [key,action] of Object.entries({copy:t=>saveTemplate(t,true),edit:t=>saveTemplate(t),delete:t=>showModal('删除模板','<p>删除「'+xmlEscape(t.name)+'」？</p><p id="issue"></p>',()=>persist(personal().filter(x=>x.id!==t.id)),false,'删除')}))
  document.querySelectorAll('[data-'+key+']').forEach(el=>el.onclick=()=>action(items[+el.dataset[key]]));
}
function enableDialogDrag(){
 const bar=modal.querySelector('.modalhead');
 bar.addEventListener('pointerdown',event=>{
  if(event.target.closest('button') || event.button!==0)return;
  const box=modal.getBoundingClientRect(),dx=event.clientX-box.left,dy=event.clientY-box.top;
  modal.style.margin='0';modal.style.left=box.left+'px';modal.style.top=box.top+'px';
  bar.setPointerCapture(event.pointerId);
  bar.onpointermove=e=>{
   modal.style.left=Math.max(0,Math.min(innerWidth-modal.offsetWidth,e.clientX-dx))+'px';
   modal.style.top=Math.max(0,Math.min(innerHeight-modal.offsetHeight,e.clientY-dy))+'px';
  };
  bar.onlostpointercapture=()=>{bar.onpointermove=null};
 });
 modal.addEventListener('close',()=>{modal.style.margin='';modal.style.left='';modal.style.top=''});
}
function start(){
 enableDialogDrag();
 for(const [id,open] of [['filterBtn',inlineFilters],['periodBtn',inlinePeriods],['fieldsBtn',inlineFields]]){
  const button=$(id);
  button.setAttribute('aria-controls','statPanel');button.setAttribute('aria-expanded','false');
  button.onclick=()=>{const same=editing?.button===button;closePanel();if(!same)open()};
 }
 $('groupBtn').onclick=()=>{closePanel();state.view='group';render()};
 $('crossBtn').onclick=()=>{closePanel();if(!state.col)return inlineFields();state.view='cross';render()};
 const actions={save:()=>saveTemplate(),manage,batch:()=>batchPreview({templates:[...presets,...personal()],host,fields,matrix,$,checked,listChoices,showModal,closeModal,workbook,zipStore,triggerDownload})};
 function gated(key){if(host.owner)actions[key]();else host.login(key)}
 $('plans').onclick=()=>{closePanel();statMenu($('plans'),[['保存当前报表为模板',()=>gated('save')],['我的模板',()=>gated('manage')],['批量复用报表',()=>gated('batch')]])};
 render();
 if(host.owner && host.continueAction && actions[host.continueAction])actions[host.continueAction]();
}

let cellData=[],exportGrid=[],exportFormats=[];
function render(){
 closeStatMenu();
 const report=composeReport(rows,state,names);
 const {pool,visible,fields,cross,blocks,columns,lines,groupCount}=report;
 updateSummary(report);
  $('groupBtn').setAttribute('aria-pressed',String(!cross));$('crossBtn').setAttribute('aria-pressed',String(cross));
 const warnings=[];
 function excluded(records,key,invalid,label){
  const f=fieldsByKey.get(key);
  if(!f)return;
  let count=0,first;
  for(const row of records){
   if(isPresent(row.raw[f.i]) && invalid(row)){count++;first??=row}
  }
  if(count)warnings.push(names[key]+'有 '+count+' 条'+label+'未计入（'+(first.line?'首个源行 '+first.line:'首个数据行 '+(first.inputIndex+1))+'）');
 }
 if(state.date)excluded(rows,state.date,r=>!r[state.date],'无效日期');
 const numberKeys=new Set([state.amount,...(state.met.includes('ratio')?[state.numerator,state.denominator]:[])]);
 for(const key of numberKeys)excluded(visible,key,r=>r['n'+key]===null,'非数值');
 $('rangeText').textContent='参与计算 '+pool.length+' 条　/　当前展示 '+visible.length+' 条'+(warnings.length?'　/　'+warnings.join('；'):'');
 $('foot').textContent=(cross?'交叉统计 · ':'分组汇总 · ')+groupCount+' 组';
 cellData=[];exportGrid=groupCount?report.grid:[];exportFormats=report.formats;
 publish(report);
 if(editing){
  $('previewStatus').hidden=JSON.stringify(editing.state)===JSON.stringify(state);
  updateRatio();
 }
 const table=$('table');table.className=cross?'cross':'';
 if(!groupCount){table.style.width='100%';table.innerHTML='<tbody><tr><td class="blank">当前范围没有可展示的记录。</td></tr></tbody>';return}
 function header(col,i){
  const sort=state.sort?.key===col.key?state.sort.direction:0;
  const indicator=sort?(sort===1?' ↑':' ↓'):'';
  const span=cross&&col.field?' rowspan="2"':'';
  return '<th scope="col"'+span+(sort?' aria-sort="'+(sort===1?'ascending':'descending')+'"':'')+'><button class="head-action" data-column="'+i+'" aria-expanded="false" aria-controls="statMenu" aria-label="'+xmlEscape(col.fullLabel)+'列操作"><span>'+xmlEscape(col.label+indicator)+'</span>'+ico('chev')+'</button></th>';
 }
 const dimCount=fields.length;
 const heads=cross?'<tr>'+columns.slice(0,dimCount).map(header).join('')+blocks.map(v=>'<th scope="colgroup" class="period" colspan="'+state.met.length+'">'+xmlEscape(v??'合计')+'</th>').join('')+'</tr><tr>'+columns.slice(dimCount).map((c,i)=>header(c,i+dimCount)).join('')+'</tr>':'<tr>'+columns.map(header).join('')+'</tr>';
 const body=lines.map((r,i)=>{
  const cls=r.total?'total':!cross&&(!i||r.cells[0].value!==lines[i-1].cells[0].value)?'groupstart':'';
  return '<tr class="'+cls+'">'+r.cells.map((cell,j)=>{
   const d=cell.detail;if(!d)return '<td class="left">'+xmlEscape(cell.text)+'</td>';
   const id=cellData.push(d)-1,edge=cross&&(j-dimCount)%state.met.length===0?'edge':'';
   return '<td class="'+edge+'"><button class="num '+(d.problem?'missing':columns[j].format==='pct'?'percent':'')+'" data-value="'+id+'" aria-label="'+xmlEscape([...Object.values(d.keys),metricLong(d.k,state,names),d.text].join(' '))+'">'+xmlEscape(d.text)+'</button></td>';
  }).join('')+'</tr>';
 }).join('');
 table.innerHTML='<thead>'+heads+'</thead><tbody>'+body+'</tbody>';
 const headers=[];
 table.querySelectorAll('[data-column]').forEach(b=>{const i=Number(b.dataset.column);headers[i]=b.parentElement;b.onclick=()=>columnActions(b,columns[i])});
 columns.forEach((c,i)=>{
  c.values=lines.map(l=>l.cells[i].text);
  if(editing?.button===$('fieldsBtn') && c.k && !editing.state.met.includes(c.k)){
   headers[i].classList.add('draft-column');
   for(const tr of table.tBodies[0].rows)tr.cells[i].classList.add('draft-column');
  }
 });
 bindColumnWidths(table,'statistics.workbench.'+state.view,columns,headers);
}
$('table').onclick=e=>{const button=e.target.closest('[data-value]');if(button)drill(cellData[Number(button.dataset.value)])};
function columnName(i){let name='';for(i++;i>0;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;return name}
function zipStore(parts,mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'){const enc=new TextEncoder(),out=[],dirs=[];let off=0,dirLen=0;
 function head(length,writer){const a=new Uint8Array(length),v=new DataView(a.buffer);writer((i,x)=>v.setUint16(i,x,true),(i,x)=>v.setUint32(i,x>>>0,true));return a}
 function crc(bytes){let c=-1;for(const n of bytes){c^=n;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^-1)>>>0}
 for(const [path,body] of Object.entries(parts)){const name=enc.encode(path),b=body instanceof Uint8Array?body:enc.encode(body),c=crc(b),h=head(30,(u,w)=>{w(0,0x04034b50);u(4,20);u(6,2048);u(12,33);w(14,c);w(18,b.length);w(22,b.length);u(26,name.length)});out.push(h,name,b);const d=head(46,(u,w)=>{w(0,0x02014b50);u(4,20);u(6,20);u(8,2048);u(14,33);w(16,c);w(20,b.length);w(24,b.length);u(28,name.length);w(42,off)});dirs.push(d,name);dirLen+=d.length+name.length;off+=h.length+name.length+b.length}
 const end=head(22,(u,w)=>{w(0,0x06054b50);u(8,dirs.length/2);u(10,dirs.length/2);w(12,dirLen);w(16,off)});return new Blob([...out,...dirs,end],{type:mime})}
function workbook(exportGridData=exportGrid,formats=exportFormats,widths=tableLayouts.get($('table'))?.widths||[],sheetName='统计结果'){const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const grid=exportGridData.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>{const pos=' r="'+columnName(j)+(i+1)+'"';return typeof v==='number'?'<c'+pos+' s="'+({pct:1,money:2,plain:0}[formats[j]])+'"><v>'+v+'</v></c>':'<c'+pos+' t="inlineStr"><is><t>'+xmlEscape(v)+'</t></is></c>'}).join('')+'</row>').join('');
 const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';return zipStore({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="'+types+'styles+xml"/></Types>','_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="r1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="'+xmlEscape(sheetName)+'" sheetId="1" r:id="r1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="r1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>','xl/styles.xml':'<styleSheet xmlns="'+ns+'"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>','xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><cols>'+exportGridData[0].map((h,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(widths[i]?Math.round(Math.min(255,widths[i]/7)*256)/256:Math.max(16,String(h).length*2.2))+'" customWidth="1"/>').join('')+'</cols><sheetData>'+grid+'</sheetData></worksheet>'})}
function csv(grid=exportGrid,formats=exportFormats){const lines=grid.map((r,i)=>r.map((v,j)=>{const n=i&&typeof v==='number'&&formats[j]==='pct'?pct(v):v;return '"'+String(n).replace(/"/g,'""')+'"'}).join(','));return new Blob(['\uFEFF',lines.join('\r\n')],{type:'text/csv;charset=utf-8'})}
$('export').onclick=()=>{if(!exportGrid.length){showModal('导出报表','<p>当前范围没有可导出的数据。</p>');return}
 showModal('导出报表','<p>'+ (state.view==='group'?'分组汇总':'交叉统计') +(editing&&!$('previewStatus').hidden?' · 当前预览范围':' · 当前展示范围')+'</p><label class="line">文件格式<select id="outFormat"><option value="xlsx">XLSX 工作簿</option><option value="csv">CSV 文件</option></select></label>',()=>{const fmt=$('outFormat').value,blob=fmt==='xlsx'?workbook():csv(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=host.file.replace(/\.[^.]+$/,'')+'-'+(state.view==='group'?'分组汇总':'交叉统计')+'.'+fmt;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)},false,'导出')};
// 调宽手柄的指针热区保持透明，键盘聚焦时加深分隔线。
document.addEventListener('pointerdown',()=>{document.documentElement.dataset.widthInput='pointer'},true);
document.addEventListener('keydown',event=>{
 if(['Tab','ArrowLeft','ArrowRight','Home','Enter'].includes(event.key))document.documentElement.dataset.widthInput='keyboard';
},true);
const tableLayouts=new WeakMap();
const textMeasure=document.createElement('canvas').getContext('2d');
const minColumnWidth=56, maxColumnWidth=1785;
function limitWidth(px){return Math.max(minColumnWidth,Math.min(maxColumnWidth,Math.round(px)))}
function readWidth(scope,key){
 const n=savedWidths[scope]?.[key];return Number.isFinite(n)?limitWidth(n):null;
}
function saveWidth(scope,key,px){
 savedWidths[scope]??={};savedWidths[scope][key]=px;
 publishWidths()
}
function fitWidth(spec,head){
 const bodyFont=getComputedStyle(head.closest('table'));
 textMeasure.font=''+bodyFont.fontSize+' '+bodyFont.fontFamily;
 const values=spec.values||[];
 let width=0;
 for(const value of values)width=Math.max(width,textMeasure.measureText(String(value??'')).width);
 const hStyle=getComputedStyle(head);
 textMeasure.font=(hStyle.fontWeight||'600')+' '+hStyle.fontSize+' '+hStyle.fontFamily;
 const action=head.querySelector('.head-action');
 let headerWidth;
 if(head.closest('#statsPage') && action){
  const style=getComputedStyle(action);
  textMeasure.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
  const label=action.querySelector('span').textContent;
  headerWidth=textMeasure.measureText(label).width+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+parseFloat(style.gap)+action.querySelector('svg').getBoundingClientRect().width+parseFloat(hStyle.paddingRight)+5;
 }else headerWidth=textMeasure.measureText(spec.label).width+(action?50:38);
 return limitWidth(Math.ceil(Math.max(width+40,headerWidth)));
}
function bindColumnWidths(table,scope,specs,headers){
 const group=document.createElement('colgroup');
 const available=table.parentElement.clientWidth;
 const defaults=specs.map(s=>s.defaultWidth);
 const spare=Math.max(0,available-defaults.reduce((a,b)=>a+b,0));
 const cols=specs.map(()=>group.appendChild(document.createElement('col')));
 const widths=specs.map((s,i)=>readWidth(scope,s.key)??(defaults[i]+Math.floor(spare/specs.length)+(i<spare%specs.length?1:0)));
 table.prepend(group);table.classList.add('adjustable');
 tableLayouts.set(table,{widths});
 function setWidth(i,px){
  widths[i]=limitWidth(px);cols[i].style.width=widths[i]+'px';
  table.style.width=widths.reduce((a,b)=>a+b,0)+'px';
 }
 specs.forEach((spec,i)=>{
  const th=headers[i];if(!th)return;
  const grip=document.createElement('span');grip.className='colgrip';grip.tabIndex=0;
  grip.setAttribute('role','separator');grip.setAttribute('aria-orientation','vertical');
  grip.setAttribute('aria-label','调整'+(spec.fullLabel||spec.label)+'列宽');grip.setAttribute('aria-valuemin',minColumnWidth);grip.setAttribute('aria-valuemax',maxColumnWidth);
  grip.title='拖动调整列宽，双击适应内容';th.classList.add('leaf');th.append(grip);
  function update(px){setWidth(i,px);grip.setAttribute('aria-valuenow',widths[i]);grip.setAttribute('aria-valuetext',widths[i]+' 像素')}
  update(widths[i]);let drag=null;
  function stop(cancel=false){
   if(!drag)return;const current=drag;drag=null;
   if(cancel)update(current.start);else if(widths[i]!==current.start)saveWidth(scope,spec.key,widths[i]);
   $('dragLabel').hidden=true;document.body.classList.remove('dragging');grip.classList.remove('resizing');
   if(grip.hasPointerCapture(current.id))grip.releasePointerCapture(current.id);
  }
  grip.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return;
   e.stopPropagation();grip.focus({preventScroll:true});hideColumnMenu();
   drag={id:e.pointerId,x:e.clientX,start:widths[i]};grip.setPointerCapture(e.pointerId);
   grip.classList.add('resizing');document.body.classList.add('dragging');
  };
  grip.onpointermove=e=>{
   if(!drag||e.pointerId!==drag.id)return;
   update(drag.start+e.clientX-drag.x);
   const tag=$('dragLabel');tag.textContent=widths[i]+' px';tag.style.left=Math.max(32,Math.min(innerWidth-32,e.clientX))+'px';tag.style.top=Math.max(30,th.getBoundingClientRect().top-3)+'px';tag.hidden=false;
  };
  grip.onpointerup=e=>{if(drag?.id===e.pointerId)stop()};grip.onpointercancel=()=>stop(true);grip.onlostpointercapture=()=>stop(true);
  grip.onclick=e=>{e.preventDefault();e.stopPropagation()};
  const autoFit=()=>{update(fitWidth(spec,th));saveWidth(scope,spec.key,widths[i])};
  grip.ondblclick=e=>{e.preventDefault();e.stopPropagation();autoFit()};
  grip.onkeydown=e=>{
   if(e.key==='Escape'&&drag){stop(true);return}
   if(!['ArrowLeft','ArrowRight','Home','Enter'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Home'||e.key==='Enter'){autoFit();return}
   update(widths[i]+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?32:8));saveWidth(scope,spec.key,widths[i]);
  };
 });
}
function triggerDownload(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)}

start();
};