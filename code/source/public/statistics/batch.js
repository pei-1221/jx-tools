function batchPreview(api){
 const {templates, host, fields, matrix, $, checked, listChoices, showModal, closeModal, workbook, zipStore, triggerDownload}=api;
 let selection=new Set([templates[0].id]), sources=[], sequence=0, notice='';
 const fieldNames=Object.fromEntries(templates.flatMap(t=>t.settings.fields.map(f=>[f.key,f.name])));
 const sourceLabels=Object.fromEntries(templates.flatMap(t=>t.settings.fields.map(f=>[f.key,f.label])));
 addSheet(host.file,host.input.sheetName,fields.map(f=>f.name),matrix.slice(1),host.input.date1904,host.input.sourceRows);
 function addSheet(file,sheet,headers,data,date1904=false,sourceRows=[],firstDataLine=2){
  const count=data.reduce((n,row)=>n+Number(isDataRow(row)),0);
  if(!headers.length||!count)return;
  const mapping={};
  for(const [key,name] of Object.entries(fieldNames)) {
   const matches=headers.map((h,i)=>h===name?i:-1).filter(i=>i>=0);
   if(matches.length===1)mapping[key]=matches[0];
  }
  sources.push({id:++sequence,file,sheet,headers,data,count,mapping,date1904,sourceRows,firstDataLine,selected:true});
 }
 const chosen=()=>templates.filter(t=>selection.has(t.id));
 function required(){return [...new Set(chosen().flatMap(t=>requiredFields(t.settings)))]}
 function missing(src){return required().filter(k=>src.mapping[k]===undefined)}
 function foot(html){$('modalFoot').innerHTML=html}
 function batch(){
  const cards=sources.map(s=>{
   const gap=missing(s);
   return '<div class="batch-file"><input type="checkbox" data-pick="'+s.id+'" aria-label="选择'+xmlEscape(s.file+' '+s.sheet)+'" '+(!gap.length&&s.selected?'checked ':'')+(gap.length?'disabled':'')+'><div><b>'+xmlEscape(s.file)+'</b><small>'+xmlEscape(s.sheet)+' · '+s.count+' 条</small></div><span class="'+(gap.length?'unmatched':'matched')+'">'+(gap.length?'待匹配 '+gap.length+' 项':'已匹配')+'</span><button data-map="'+s.id+'">'+(gap.length?'匹配字段':'查看匹配')+'</button></div>'
  }).join('');
  showModal('批量复用报表','<fieldset><legend>报表模板</legend>'+listChoices('batchTemplate',templates.map(t=>t.id),selection,id=>templates.find(t=>t.id===id).name)+'</fieldset><div class="batch-head"><strong>工作簿与工作表</strong><button id="pickBooks">添加工作簿</button><input hidden type="file" id="realBooks" multiple accept=".xlsx,.xls,.csv"></div>'+cards+'<p role="status" class="feedback" id="issue"></p>',null,true);
  $('issue').textContent=notice;
  foot('<span class="batch-count" id="resultCount"></span><button id="batchCancel">取消</button><button class="primary" id="generateReports">生成报表</button>');
  function refresh(){const count=sources.filter(s=>!missing(s).length&&s.selected).length*selection.size;$('resultCount').textContent='将生成 '+count+' 张报表';$('generateReports').disabled=!count}
  document.querySelectorAll('[name=batchTemplate]').forEach(el=>el.onchange=()=>{selection=new Set(checked('batchTemplate'));notice='';batch()});
  document.querySelectorAll('[data-map]').forEach(el=>el.onclick=()=>mapping(sources.find(s=>s.id===+el.dataset.map)));
  document.querySelectorAll('[data-pick]').forEach(el=>el.onchange=()=>{sources.find(s=>s.id===+el.dataset.pick).selected=el.checked;refresh()});
  $('batchCancel').onclick=closeModal;$('generateReports').onclick=generate;refresh();
  $('pickBooks').onclick=()=>$('realBooks').click();
  $('realBooks').onchange=async e=>{
   const files=Array.from(e.target.files);if(!files.length)return;
   const failures=[];
   for(const file of files)try{
    const input=/\.csv$/i.test(file.name)?{type:'string',value:await file.text()}:{type:'array',value:await file.arrayBuffer()};
    const book=XLSX.read(input.value,{type:input.type,cellDates:true,raw:true});
    const before=sources.length;
    for(const name of book.SheetNames){
     const matrix=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:'',blankrows:true,raw:true});
     if(matrix.length>1)addSheet(file.name,name,Array.from(matrix[0],v=>String(v??'').trim()),matrix.slice(1),!!book.Workbook?.WBProps?.date1904,[],XLSX.utils.decode_range(book.Sheets[name]['!ref']).s.r+2)
    }
    if(before===sources.length)failures.push(file.name+' 没有数据行')
   }catch{failures.push(file.name+' 无法读取')}
   
   notice=failures.join('；');batch()
  }
 }

 function mapping(src){
  const fields=required(),draft={...src.mapping};
  const lines=fields.map(k=>'<label class="map-line"><span>'+xmlEscape(sourceLabels[k])+'</span><select data-field="'+k+'"><option value="">请选择来源列</option>'+src.headers.map((h,i)=>'<option value="'+i+'" '+(draft[k]===i?'selected':'')+'>'+xmlEscape(h||'未命名列')+'</option>').join('')+'</select><small data-example="'+k+'"></small></label>').join('');
  showModal('匹配字段','<div class="source-name"><b>'+xmlEscape(src.file)+'</b><small>'+xmlEscape(src.sheet)+'</small></div><div class="map-line map-caption"><span>模板字段</span><span>工作表中的列</span><span>首行示例</span></div>'+lines,null,true);
  foot('<button id="mapCancel">取消</button><button id="mapApply" class="primary">应用匹配</button>');
  function refresh(){document.querySelectorAll('[data-example]').forEach(el=>{const i=draft[el.dataset.example];el.textContent=i===undefined?'—':String(src.data[0]?.[i]??'—')});$('mapApply').disabled=fields.some(k=>draft[k]===undefined)}
  document.querySelectorAll('[data-field]').forEach(el=>el.onchange=()=>{if(el.value==='')delete draft[el.dataset.field];else draft[el.dataset.field]=+el.value;refresh()});
  $('mapCancel').onclick=batch;$('mapApply').onclick=()=>{src.mapping=draft;src.selected=true;notice='';batch()};refresh()
 }
 function generate(){
  try{
   const reports=[];
   for(const src of sources.filter(s=>s.selected&&!missing(s).length)){

    for(const t of chosen()){
     const data=recordsOf(src.data,t.settings.fields,src.mapping,src.date1904,src.sourceRows,src.firstDataLine);
     for(const f of t.settings.fields.filter(f=>f.number)){
      const bad=data.find(row=>row['n'+f.key]===null && String(row.raw[src.mapping[f.key]]??'').trim()!=='');
      if(bad)throw Error(src.file+' · '+src.sheet+' '+(bad.line?'第 '+bad.line+' 行':'当前数据第 '+(bad.inputIndex+1)+' 行（无原表行号）')+'「'+f.label+'」不是数值。');
     }
     const period=t.settings.fields.find(f=>f.key===t.settings.date);
     if(period){
      const bad=data.find(row=>isPresent(row.raw[src.mapping[period.key]]) && !row[period.key]);
      if(bad)throw Error(src.file+' · '+src.sheet+' '+(bad.line?'第 '+bad.line+' 行':'当前数据第 '+(bad.inputIndex+1)+' 行')+'「'+period.label+'」日期无效。');
     }
     const r=composeReport(data,applySettings(t.settings,data),sourceLabels);if(!r.groupCount)throw Error(src.file+' · '+t.name+'：当前筛选范围内没有记录。');
     reports.push({file:src.file,sheet:src.sheet,title:t.name,rows:r.visible.length,blob:workbook(r.grid,r.formats,[],'统计结果')})
    }
   }
   showModal('导出报表','<div class="batch-head"><strong>已生成 '+reports.length+' 张报表</strong><span>XLSX 工作簿</span></div>'+reports.map((r,i)=>'<div class="report-item"><div><b>'+xmlEscape(r.file)+'</b><small>'+xmlEscape(r.sheet+' · '+r.title)+' · '+r.rows+' 条</small></div><button data-single="'+i+'">下载 XLSX</button></div>').join(''),null,true);
   foot('<button id="returnBatch">返回选择</button><button class="primary" id="zipDownload">下载 ZIP</button>');
   const safe=s=>s.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'_').slice(0,90)||'报表';
   const filename=(r,i)=>String(i+1).padStart(2,'0')+'-'+safe(r.file.replace(/\.[^.]+$/,''))+'-'+safe(r.sheet)+'-'+safe(r.title)+'.xlsx';
   document.querySelectorAll('[data-single]').forEach(el=>el.onclick=()=>{const i=+el.dataset.single;triggerDownload(reports[i].blob,filename(reports[i],i))});
   $('returnBatch').onclick=batch;$('zipDownload').onclick=async()=>{const parts={};for(const [i,r] of reports.entries())parts[filename(r,i)]=new Uint8Array(await r.blob.arrayBuffer());triggerDownload(zipStore(parts,'application/zip'),'统计报表.zip')}
  }catch(e){$('issue').textContent=e.message}
 }
 batch()
}
