// Shared by the open worksheet, batch exports and source-detail inspection.
const numberFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => numberFormat.format(v);
const pct = v => (v * 100).toFixed(2) + '%';
const xmlEscape = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
const unique = (rows, key) => [...new Set(rows.map(row => row[key]))];
const metric = {sum:'合计',count:'记录条数',avg:'平均值',max:'最大值',min:'最小值',uniq:'去重计数',share:'占比',yoy:'同比增长率',mom:'环比增长率',ratio:'合计之比',valid:'有效数值个数',yearDiff:'同比差额',monthDiff:'环比差额',ytd:'累计合计',rank:'排名'};
const calendarMetrics=new Set(['mom','yoy','yearDiff','monthDiff','ytd']);
const integerMetrics=new Set(['count','uniq','valid','rank']);
const percentages = new Set(['share','yoy','mom','ratio']);
function numeric(v) {
 if (typeof v === 'number') return Number.isFinite(v) ? v : null;
 const text = String(v ?? '').trim();
 if (!/^[+-]?(?:(?:\d{1,3}(?:[,，]\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(text)) return null;
 const n = Number(text.replace(/[,，]/g,'')); return Number.isFinite(n) ? n : null;
}
// Keep calendar identity for distinct counts, and derive the displayed month separately.
function calendarDate(value,date1904=false) {
 let year,month,day;
 if(value instanceof Date && Number.isFinite(+value)){
  year=value.getFullYear();month=value.getMonth()+1;day=value.getDate();
 }else if(typeof value==='number'){
  const date=XLSX.SSF.parse_date_code(value,{date1904});
  if(!date || date.y<1 || date.m<1)return '';
  year=date.y;month=date.m;day=date.d;
 }else{
  const m=/^(\d{4})[-/.年](\d{1,2})(?:(?:[-/.]|月)(\d{1,2})日?|月)?(?:[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(String(value??'').trim());
  if(!m)return '';
  year=+m[1];month=+m[2];day=m[3]===undefined?undefined:+m[3];
 }
 if(month<1||month>12)return '';
 const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
 if(day!==undefined && (day<1 || day>lastDay))return '';
 const prefix=String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0');
 return day===undefined?prefix:prefix+'-'+String(day).padStart(2,'0');
}
function monthOf(value,date1904=false){return calendarDate(value,date1904).slice(0,7)}
const isPresent=v=>v!=null && (typeof v!=='string'||v.trim()!=='');
const isDataRow=row=>row.some(isPresent);
function distinctCount(rows,key){
 const values=new Set();
 for(const row of rows){
  const v=row['date:'+key]??row[key];
  if(isPresent(v))values.add(v);
 }
 return values.size;
}
// Accumulate decimal coefficients before converting the final sum back to an XLSX number.
function decimalSum(values){
 let units=0n,scale=0;
 for(const n of values){
  if(!Number.isFinite(n)||n===0)continue;
  const [mantissa,exponent='0']=String(n).toLowerCase().split('e');
  const dot=mantissa.indexOf('.');
  const places=(dot<0?0:mantissa.length-dot-1)-Number(exponent);
  if(places>scale){units*=10n**BigInt(places-scale);scale=places}
  units+=BigInt(mantissa.replace('.',''))*10n**BigInt(scale-places);
 }
 return Number(units+'e-'+scale);
}
function sumField(rows,key){return decimalSum(rows.map(row=>row['n'+key]))}
function shiftMonth(month, offset) {
 const [year,m] = month.split('-').map(Number);
 const d = new Date(Date.UTC(year,m-1-offset,1));
 return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
}
function offsetFrom(last,m) {return (+last.slice(0,4)- +m.slice(0,4))*12 + +last.slice(5)- +m.slice(5)}
function fieldsOf(matrix) {
 const counts = new Map();
 return Array.from(matrix[0] || [], (cell,i) => {
  const name=String(cell??'').trim(), occurrence=(counts.get(name)||0)+1;
  counts.set(name,occurrence);
  const key='f'+Array.from(name,ch=>ch.codePointAt(0).toString(16)).join('_')+'x'+occurrence;
  let present=0,hasNumeric=false,hasDate=false,allDates=true;
  for(let r=1;r<matrix.length;r++){
   const value=matrix[r][i];
   if(!isPresent(value))continue;
   present++;
   if(value instanceof Date)hasDate=true;
   if(!hasNumeric && numeric(value)!==null)hasNumeric=true;
   if(allDates && !(typeof value==='string' && monthOf(value)))allDates=false;
  }
  const date=hasDate || /日期|月份|年月|date|month/i.test(name) || (present>0 && allDates);
  const number=!date && hasNumeric;
  return {key,name,label:(name||'列 '+(i+1))+(occurrence>1?'（'+occurrence+'）':''),i,date:!!date,number};
 });
}
function recordsOf(data,fields,mapping,date1904=false,sourceRows=[],firstDataLine=2) {
 const records=[];
 data.forEach((raw,i)=>{
  if(!isDataRow(raw))return;
  const row={raw,inputIndex:i+1,line:sourceRows[i]===0?null:(sourceRows[i]??firstDataLine+i)};
  for(const f of fields) {
   const v=raw[mapping[f.key]];
   if(f.date){
    const day=calendarDate(v,date1904);
    row['date:'+f.key]=day;row[f.key]=day.slice(0,7);
   }else row[f.key]=String(v??'');
   if(f.number) row['n'+f.key]=numeric(v);
  }
  records.push(row);
 });
 return records;
}
const fieldLabel=(k,v)=>v===''?'（空白）':v;
function defaults(fields,rows) {
 const first=(regex,items)=>items.find(f=>regex.test(f.name)) || items[0];
 const numbers=fields.filter(f=>f.number), dim=fields.filter(f=>!f.number&&!f.date);
 const group=first(/部门|类别|分类/,dim.length?dim:fields);
 const amount=first(/^金额$|报销金额|收入|销售额/,numbers)?.key || '';
 const date=fields.find(f=>f.date)?.key || '';
 const months=date ? unique(rows,date).filter(Boolean).sort() : [];
 return {row:group?[group.key]:[],col:date!==group?.key?date:'',date,amount,numerator:amount,
  denominator:first(/预算|目标|计划/,numbers.filter(f=>f.key!==amount))?.key || amount,
  unique:first(/报销单号|单号|编号/,fields)?.key || '',basis:'col',view:'group',
  met:amount?['sum','count',...(date?['mom']:[])]:['count'],filters:{},shown:months.slice(-2),sort:null};
}
function requiredFields(s) {
 const keys=[...s.row,s.col,...Object.keys(s.filters)];
 if(s.met.some(k=>!['ratio','uniq','count'].includes(k)))keys.push(s.amount);
 if(s.met.includes('ratio'))keys.push(s.numerator,s.denominator);
 if(s.met.includes('uniq'))keys.push(s.unique);
 if(s.date && (s.shown!==null || s.met.some(k=>calendarMetrics.has(k)||k==='rank')))keys.push(s.date);
 return [...new Set(keys.filter(Boolean))];
}
function snapshot(settings,rows,fields) {
 const cfg=structuredClone(settings),months=cfg.date?unique(rows,cfg.date).filter(Boolean).sort():[],last=months.at(-1);
 if(last && cfg.shown!==null)cfg.shown=cfg.shown.map(m=>offsetFrom(last,m));
 if(last && cfg.filters[cfg.date])cfg.filters[cfg.date]=cfg.filters[cfg.date].filter(Boolean).map(m=>offsetFrom(last,m));
 cfg.fields=fields.filter(f=>requiredFields(cfg).includes(f.key));
 return cfg;
}
function applySettings(saved,rows) {
 const cfg=structuredClone(saved),months=cfg.date?unique(rows,cfg.date).filter(Boolean).sort():[],last=months.at(-1);
 if(cfg.shown!==null)cfg.shown=last?cfg.shown.map(i=>shiftMonth(last,i)):[];
 if(cfg.filters[cfg.date])cfg.filters[cfg.date]=last?cfg.filters[cfg.date].map(i=>shiftMonth(last,i)):[];
 return cfg;
}
function metricLong(k,s,labels) {
 const label=key=>labels[key] || '';
 if(k==='ytd')return '本年累计'+label(s.amount);
 if(k==='rank')return label(s.amount)+(s.rankBasis==='avg'?'平均值':s.rankBasis==='valid'?'有效数值个数':'')+'排名';
 if(k==='ratio')return label(s.numerator)+' / '+label(s.denominator);
 if(k==='uniq')return label(s.unique)+'去重数';
 if(k==='share')return label(s.amount)+'占比 · '+({col:'占列合计',row:'占行合计',all:'占总计'})[s.basis];
 return (['sum','avg','max','min'].includes(k)?label(s.amount):'')+metric[k];
}
function composeReport(input,s,labels) {
 const pool=input.filter(r=>Object.entries(s.filters).every(([k,vs])=>vs.includes(r[k])));
 const visible=pool.filter(r=>!s.date||s.shown===null||s.shown.includes(r[s.date]));
 const cross=s.view==='cross' && !!s.col;
 const fields=cross||!s.col?s.row:[...s.row,s.col];
 const blocks=cross?[...unique(visible,s.col).sort((a,b)=>a.localeCompare(b,'zh-CN')),null]:[null];
 const columns=fields.map(k=>({key:'dim:'+k,field:k,label:labels[k],fullLabel:labels[k],format:'plain',defaultWidth:128}));
 for(const value of blocks)for(const k of s.met) {
  const label=metricLong(k,s,labels);
  columns.push({key:'metric:'+JSON.stringify([s.col,value,k]),k,value,label,fullLabel:cross?(value??'合计')+' · '+label:label,
   format:percentages.has(k)?'pct':integerMetrics.has(k)?'plain':'money',defaultWidth:k==='count'?112:150});
 }
 const indexes=new WeakMap();
 function match(set,scope) {
  const keys=Object.keys(scope),signature=JSON.stringify(keys);
  if(!indexes.has(set))indexes.set(set,new Map());
  const bank=indexes.get(set);
  if(!bank.has(signature)){
   const groups=new Map();
   for(const row of set){const id=JSON.stringify(keys.map(k=>row[k]));if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row)}
   bank.set(signature,groups);
  }
  return bank.get(signature).get(JSON.stringify(Object.values(scope)))||[];
 }
 const sum=sumField;
 const numericRows=records=>records.filter(r=>Number.isFinite(r['n'+s.amount]));
 const displayMonths=s.date?(s.shown??unique(visible,s.date)).filter(Boolean).slice().sort():[];
 function evalCell(k,scope) {
  let a=match(visible,scope);
  const base=sum(a,s.amount);
  let other=[],ref='',rule='',problem='',val=null;
  if(k==='count')val=a.length;
  else if(k==='uniq')val=distinctCount(a,s.unique);
  else if(k==='valid'){
   a=numericRows(a);val=a.length;rule='只计入有效数值，包含 0。';
  }else if(k==='ytd'){
   const month=scope[s.date]??displayMonths.at(-1);
   if(month){
    const keys={...scope};delete keys[s.date];
    const start=month.slice(0,4)+'-01';
    a=numericRows(match(pool,keys).filter(r=>r[s.date]>=start&&r[s.date]<=month));
    if(a.length)val=sum(a,s.amount);
    rule=start+' 至 '+month+' · 按数据筛选后的记录累计';
   }
  }else if(k==='rank'){
   // Ranking is assigned once all peer groups for this month have been aggregated.
   a=numericRows(a);
  }else if(k==='monthDiff'||k==='yearDiff'){
   const months=s.date in scope?[scope[s.date]]:displayMonths;
   const keys={...scope};delete keys[s.date];
   const periods=months.filter(Boolean).map(m=>shiftMonth(m,k==='monthDiff'?1:12));
   const prior=new Set(periods);
   other=numericRows(match(pool,keys).filter(r=>prior.has(r[s.date])));
   a=numericRows(a);
   ref=k==='monthDiff'?'上月明细':'上年同期明细';
   const found=new Set(other.map(r=>r[s.date]));
   const current=new Set(a.map(r=>r[s.date]));
   if(periods.length&&periods.every(m=>found.has(m))&&months.every(m=>current.has(m))){
    const before=sum(other,s.amount);
    val=decimalSum([base,-before]);rule=num(base)+' − '+num(before)+' = '+num(val);
   }else rule='本期或对比期缺少有效数值。';
  }
  else if(!a.length)problem='无本期数据';
  else if(k==='ratio'||k==='share'){
   const keys={};
   if(s.basis==='row')for(const key of s.row)if(key in scope)keys[key]=scope[key];
   if(s.basis==='col' && s.col in scope)keys[s.col]=scope[s.col];
   other=k==='ratio'?a:match(visible,keys);ref=k==='share'?'占比分母':'';
   const top=k==='ratio'?sum(a,s.numerator):base,bottom=sum(other,k==='ratio'?s.denominator:s.amount);
   rule=num(top)+' ÷ '+num(bottom);if(bottom===0)problem='分母为 0';else val=top/bottom;
  }else if(k==='mom'||k==='yoy'){
   const months=s.date in scope?[scope[s.date]]:(s.shown??unique(visible,s.date)).filter(Boolean);
   const prior=months.filter(Boolean).map(m=>shiftMonth(m,k==='mom'?1:12)),keys={...scope};delete keys[s.date];
   a=numericRows(a);
   other=numericRows(match(pool,keys).filter(r=>prior.includes(r[s.date])));ref=k==='mom'?'上期明细':'同期明细';
   const before=sum(other,s.amount);
   if(!s.date)problem='需选择日期字段';
   else if(!a.length || months.some(m=>!a.some(r=>r[s.date]===m)))problem='本期缺少有效数值';
   else if(!prior.length||prior.some(m=>!other.some(r=>r[s.date]===m)))problem=k==='mom'?'缺少上期数据':'缺少同期数据';
   else if(!before)problem='对比期为 0';
   else{val=decimalSum([base,-before])/before;rule='（'+num(base)+' − '+num(before)+'）÷ '+num(before)}
  }else{
   const values=a.map(r=>r['n'+s.amount]).filter(Number.isFinite);
   if(values.length)val=k==='sum'?base:k==='avg'?base/values.length:values.reduce((x,y)=>k==='min'?Math.min(x,y):Math.max(x,y));
  }
  const text=val===null?(problem||'—'):percentages.has(k)?pct(val):integerMetrics.has(k)?String(val):num(val);
  return {val,text,problem,k,keys:scope,a,other,ref,rule};
 }
 const grouped=new Map();
 for(const r of visible){const dims=fields.map(k=>r[k]),id=JSON.stringify(dims);if(!grouped.has(id))grouped.set(id,Object.fromEntries(fields.map(k=>[k,r[k]])))}
 function line(keys,total=false){
  return {total,cells:columns.map((c,i)=>{
   if(c.field){const text=total?(i?'':'总计'):fieldLabel(c.field,keys[c.field]);return {value:text,text}}
   if(total&&c.k==='rank')return {value:null,text:''};
   const detail=evalCell(c.k,cross&&c.value!==null?{...keys,[s.col]:c.value}:keys);
   return {text:detail.text,value:detail.val,detail};
  })};
 }
 const lines=Array.from(grouped.values(),keys=>line(keys)),groupCount=lines.length;
 for(const [index,col] of columns.entries()){
  if(col.k!=='rank')continue;
  const periods=new Map();
  for(const entry of lines){
   const cell=entry.cells[index],d=cell.detail;
   const month=s.date?(d.keys[s.date]??(displayMonths.length===1?displayMonths[0]:'')):'全部';
   if(!month){d.rule='选择单月或按月分组可查看当月排名。';continue}
   if(!d.a.length&&s.rankBasis!=='valid')continue;
   if(!match(visible,d.keys).length)continue;
   const total=sum(d.a,s.amount);
   const value=s.rankBasis==='valid'?d.a.length:s.rankBasis==='avg'?total/d.a.length:total;
   if(!periods.has(month))periods.set(month,[]);
   periods.get(month).push({cell,value:Number(value.toFixed(2))});
  }
  for(const [month,peers] of periods){
   const asc=s.rankOrder==='asc';
   peers.sort((a,b)=>asc?a.value-b.value:b.value-a.value);
   let position=0;
   peers.forEach(({cell,value},i)=>{
    if(!i||peers[i-1].value!==value)position=i+1;
    const d=cell.detail;
    cell.value=d.val=position;cell.text=d.text=String(position);
    d.rule=month+' · '+metricLong(s.rankBasis||'sum',s,labels)+' '+num(value)+'，在 '+peers.length+' 组中'+(asc?'从低到高':'从高到低')+'排第 '+position+'，同值并列。';
   });
  }
 }
 const sortIndex=s.sort?columns.findIndex(c=>c.key===s.sort.key):-1;
 const sortField=columns[sortIndex]?.field;
 const numericDimension=sortField && visible.some(row=>Number.isFinite(row['n'+sortField])) &&
  visible.every(row=>!isPresent(row[sortField]) || (Number.isFinite(row['n'+sortField]) && !/^[+-]?0\d/.test(row[sortField])));
 lines.sort((a,b)=>{
  if(sortIndex<0){for(let i=0;i<fields.length;i++){const d=a.cells[i].text.localeCompare(b.cells[i].text,'zh-CN');if(d)return d}return 0}
  const x=a.cells[sortIndex].value,y=b.cells[sortIndex].value;
  if(numericDimension){
   const left=numeric(x),right=numeric(y);
   if(left===null||right===null)return left===right?0:left===null?1:-1;
   return (left-right)*s.sort.direction;
  }
  return x===null||y===null?(x===y?0:x===null?1:-1):(typeof x==='number'?x-y:x.localeCompare(y,'zh-CN'))*s.sort.direction;
 });
 if(groupCount)lines.push(line({},true));
 return {pool,visible,fields,cross,blocks,columns,lines,groupCount,grid:[columns.map(c=>c.fullLabel),...lines.map(l=>l.cells.map(c=>c.value??c.text))],formats:columns.map(c=>c.format)};
}
