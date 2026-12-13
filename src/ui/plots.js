const median=values=>{const a=[...values].sort((x,y)=>x-y),mid=Math.floor(a.length/2);return a.length?(a[mid]+a[Math.floor((a.length-1)/2)])/2:null;};
const colors={perlin:'#F4B860',simplex:'#B49AF5',fgn:'#38D9C5',cache:'#60A5FA','cache-ordinary':'#E879A9'};
const names={perlin:'Perlin',simplex:'Simplex',fgn:'FGN fresh',cache:'FGN amortized','cache-ordinary':'FGN ordinary cache'};
const styles={
  perlin:{line:'solid',marker:'circle'},simplex:{line:'solid',marker:'circle'},fgn:{line:'solid',marker:'circle'},
  cache:{line:'dashed',marker:'square'},'cache-ordinary':{line:'dotted',marker:'diamond'},
};
const node=(tag,text)=>Object.assign(document.createElement(tag),text===undefined?{}:{textContent:text});
const svg=(tag,attrs,text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;return n;};
const dimensions=[2,3,4,6,8,10,12,16,32,64,128,256,512];
const fmt=x=>x==null?'—':Number(x).toLocaleString('en',{maximumFractionDigits:2});

export function summarize(rows,mode,d,a){
  const method=a==='cache-ordinary'?'cache':a;
  const found=rows.filter(r=>r.mode===mode&&r.dimension===d&&r.method===method);
  const usable=found.filter(r=>{const x=a==='cache-ordinary'?r.ordinaryNs:r.ns;return x!=null&&x>0;});
  const values=usable.map(r=>a==='cache-ordinary'?r.ordinaryNs:r.ns);
  const ordinary=found.map(r=>r.ordinaryNs).filter(x=>x!=null&&x>0);
  const setup=found.map(r=>r.setupMs).filter(x=>x!=null);
  const sampleCounts=usable.map(r=>a==='cache-ordinary'?r.ordinarySamples:r.samples).filter(Number.isFinite);
  const repeats=usable.map(r=>a==='cache-ordinary'?r.ordinaryRepeats:r.repeats).filter(Number.isFinite);
  return {...found[0],median:median(values),min:values.length?Math.min(...values):null,max:values.length?Math.max(...values):null,
    ordinary:median(ordinary),setupMs:median(setup),trialCount:usable.length,
    sampleMin:sampleCounts.length?Math.min(...sampleCounts):null,sampleMax:sampleCounts.length?Math.max(...sampleCounts):null,
    repeatMin:repeats.length?Math.min(...repeats):null,repeatMax:repeats.length?Math.max(...repeats):null};
}
export function csv(rows){
  if(!rows.length)return '';
  const keys=Object.keys(rows[0]);
  return keys.join(',')+'\n'+rows.map(row=>keys.map(k=>row[k]===null?'':JSON.stringify(row[k])).join(',')).join('\n')+'\n';
}
function addCaption(figure,text){const p=node('p',text);p.className='chart-copy';figure.append(p);}
function markerShape(key,x,y,color,flagged=false){
  const fill=flagged?'#10161e':color,style=styles[key];
  if(style.marker==='square')return svg('rect',{x:x-4.5,y:y-4.5,width:9,height:9,fill,stroke:color,'stroke-width':2,tabindex:0});
  if(style.marker==='diamond')return svg('polygon',{points:`${x},${y-5.3} ${x+5.3},${y} ${x},${y+5.3} ${x-5.3},${y}`,
    fill,stroke:color,'stroke-width':2,tabindex:0});
  return svg('circle',{cx:x,cy:y,r:flagged?5.2:4.7,fill,stroke:color,'stroke-width':2,tabindex:0});
}
function seriesGlyph(key){
  const color=colors[key],style=styles[key],icon=svg('svg',{class:'series-key','data-series':key,viewBox:'0 0 52 16',width:40,height:12,'aria-hidden':'true'});
  const dash=style.line==='dashed'?'7 4':style.line==='dotted'?'1 4':undefined;
  icon.append(svg('line',{x1:2,x2:50,y1:8,y2:8,stroke:color,'stroke-width':2.8,'stroke-linecap':style.line==='dotted'?'round':'butt',...(dash?{'stroke-dasharray':dash}:{})}));
  const marker=markerShape(key,26,8,color);marker.removeAttribute('tabindex');icon.append(marker);return icon;
}
function tooltip(d,key,p){
  const style=styles[key],n=x=>x==null?'n/a':fmt(x),unit=' µs/sample';
  const sampleSpan=p.sampleMin===p.sampleMax?n(p.sampleMin):n(p.sampleMin)+'-'+n(p.sampleMax);
  const repeatSpan=p.repeatMin===p.repeatMax?n(p.repeatMin):n(p.repeatMin)+'-'+n(p.repeatMax);
  return `${d}D | ${names[key]} | ${style.line} line, ${style.marker} marker | median ${fmt(p.median/1000)}${unit} [${fmt(p.min/1000)}-${fmt(p.max/1000)}] | ${p.trialCount} trials | ${sampleSpan} samples/trial | ${repeatSpan} repetitions/trial`+
    (p.status&&p.status!=='Supported'?' | sparse or degenerate field':'');
}
function drawTiming(rows,mode,plots,log,hidden,onChange){
  const update=mode==='update',ds=update?dimensions:dimensions.slice(0,8);
  const methods=update?['perlin','simplex','fgn','cache','cache-ordinary']:['perlin','simplex','fgn'];
  const card=node('figure');card.className='plot';
  card.append(node('h3',update?'How fast can one coordinate be updated?':'How computation time grows with dimensions?'));
  addCaption(card,update?'Measures the cost of updating noise when only one input coordinate changes. Perlin and Simplex use fresh evaluations; FGN includes fresh and cached evaluations.':'Each algorithm receives the same coordinate batches. Lower values mean less calculation time for this measured workload.');
  const legend=node('div');legend.className='series-legend';
  for(const a of methods){
    const key=mode+'/'+a,lbl=node('label'),check=node('input');check.type='checkbox';check.checked=!hidden.has(key);
    check.onchange=()=>{if(check.checked)hidden.delete(key);else hidden.add(key);onChange();};
    lbl.style.color=colors[a];check.style.accentColor=colors[a];check.setAttribute('aria-label','Show '+names[a]+' series');
    lbl.append(check,seriesGlyph(a),document.createTextNode(names[a]));legend.append(lbl);
  }
  const graph=svg('svg',{viewBox:'0 0 640 300',role:'img','aria-label':card.firstChild.textContent+'; time in microseconds per sampled point'});
  const visible=methods.filter(a=>!hidden.has(mode+'/'+a));
  const series=Object.fromEntries(visible.map(a=>[a,ds.map(d=>summarize(rows,mode,d,a))]));
  const all=Object.values(series).flat().filter(p=>p.median>0).flatMap(p=>p.min>0?[p.min/1000,p.max/1000]:[p.max/1000]);
  const transform=x=>log?Math.log10(Math.max(.001,x)):x;
  const min=log?Math.floor(transform(all.length?Math.min(...all):.001)):0;
  const max=Math.max(min+1,Math.ceil(transform(all.length?Math.max(...all):10)));
  const x=i=>76+535*i/(ds.length-1),y=t=>238-188*(Math.min(max,Math.max(min,t))-min)/(max-min);
  const axisText=(attrs,value)=>svg('text',{class:'chart-label',...attrs},value);
  for(let i=0;i<5;i++){
    const t=min+(max-min)*i/4,value=log?10**t:t;
    graph.append(svg('line',{x1:72,x2:620,y1:y(t),y2:y(t),stroke:'#2b3742'}),
      axisText({x:65,y:y(t)+4,'text-anchor':'end'},fmt(value)));
  }
  ds.forEach((d,i)=>graph.append(axisText({x:x(i),y:260,'text-anchor':'middle'},String(d))));
  graph.append(axisText({x:345,y:289,'text-anchor':'middle'},'Dimensions'),axisText({x:75,y:19},log?'µs per sample · log scale':'µs per sample'));
  for(const [a,values] of Object.entries(series)){
    let previous=null;
    values.forEach((p,i)=>{
      if(!(p.median>0)){previous=null;return;}
      const xx=x(i),vv=p.median/1000,yy=y(transform(vv)),color=colors[a],flagged=p.status&&p.status!=='Supported';
      const style=styles[a],dash=style.line==='dashed'?'7 4':style.line==='dotted'?'1 4':undefined;
      if(previous&&!flagged)graph.append(svg('line',{x1:previous[0],y1:previous[1],x2:xx,y2:yy,stroke:color,'stroke-width':2.8,
        'stroke-linecap':style.line==='dotted'?'round':'butt',...(dash?{'stroke-dasharray':dash}:{})}));
      graph.append(svg('line',{x1:xx,x2:xx,y1:y(transform(p.min/1000)),y2:y(transform(p.max/1000)),stroke:color,'stroke-opacity':'.55','stroke-width':1.5}));
      const point=markerShape(a,xx,yy,color,flagged);
      point.append(svg('title',{},tooltip(ds[i],a,p)));
      graph.append(point);previous=flagged?null:[xx,yy];
    });
  }
  card.append(legend,graph);plots.append(card);
}
function drawSimplexCoverage(rows,plots){
  const ds=dimensions.slice(0,8),points=64;
  const card=node('figure');card.className='plot';
  card.append(node('h3','Why Simplex becomes sparse?'));
  addCaption(card,'For each dimension, the repeated timing probe checks 64 points. This graph shows how often the noise value is exactly zero in that same sample.');
  const graph=svg('svg',{viewBox:'0 0 640 300',role:'img','aria-label':'Exact-zero Simplex output fraction across dimensions, from the 64-point benchmark fixture'});
  const x=i=>76+535*i/(ds.length-1),y=p=>238-188*Math.min(1,Math.max(0,p));
  const label=(attrs,value)=>svg('text',{class:'chart-label',...attrs},value);
  for(let i=0;i<=4;i++){
    const p=i/4;graph.append(svg('line',{x1:72,x2:620,y1:y(p),y2:y(p),stroke:'#2b3742'}),label({x:65,y:y(p)+4,'text-anchor':'end'},Math.round(p*100)+'%'));
  }
  const measures=ds.map(d=>summarize(rows,'evaluation',d,'simplex'));
  ds.forEach((d,i)=>graph.append(label({x:x(i),y:260,'text-anchor':'middle'},String(d))));
  graph.append(label({x:345,y:289,'text-anchor':'middle'},'Dimensions'),label({x:75,y:19},'Exactly zero of 64 samples'));
  let prev=null;
  measures.forEach((r,i)=>{
    if(!Number.isFinite(r.zero)){prev=null;return;}
    const xx=x(i),yy=y(r.zero),dot=svg('circle',{cx:xx,cy:yy,r:5.1,fill:r.status==='Supported'?'#B49AF5':'#10161e',stroke:'#B49AF5','stroke-width':2.2,tabindex:0});
    dot.append(svg('title',{},ds[i]+'D · '+Math.round(r.zero*100)+'% exactly zero · '+Math.round((r.contributing??0)*100)+'% with a contributing vertex · '+points+' samples in each timing batch'));
    if(prev)graph.append(svg('line',{x1:prev[0],y1:prev[1],x2:xx,y2:yy,stroke:'#B49AF5','stroke-width':2.5}));
    graph.append(dot);prev=[xx,yy];
  });
  card.append(graph);plots.append(card);
}
export function showBench(rows,plots,details,log,hidden,onChange){
  plots.replaceChildren();drawTiming(rows,'evaluation',plots,log,hidden,onChange);drawTiming(rows,'update',plots,log,hidden,onChange);drawSimplexCoverage(rows,plots);
  details.replaceChildren();const wrapper=node('details');wrapper.className='bench-measurements';
  wrapper.append(node('summary','Full measurements and sample validity'));
  const note=node('p','Tables preserve actual sample and repetition counts. Ordinary cache trials are timed before a rebase; amortized trials include periodic Scalar rebases. The CSV includes all trial-level timings and verification values.');
  note.className='field-note';wrapper.append(note);
  const scroll=node('div');scroll.className='table-wrap';const table=node('table');scroll.append(table);
  const header=node('thead'),headRow=node('tr');
  for(const h of ['Dim.','Simplex status','Points / trial','Samples / trial','Repetitions','Exact zero','Contributing','Variance','Ordinary cache µs','Amortized cache µs','Rebases / point']){
    const th=node('th',h);th.scope='col';headRow.append(th);
  }
  header.append(headRow);table.append(header);const body=node('tbody');
  for(const d of dimensions){
    const s=summarize(rows,'evaluation',d,'simplex'),c=summarize(rows,'update',d,'cache'),trial=rows.find(r=>r.mode==='evaluation'&&r.dimension===d&&r.method==='simplex');
    const pct=v=>v==null?'—':(100*v).toFixed(1)+'%';const tr=node('tr');
    const ordinary=c.ordinaryNs==null?c.ordinary:c.ordinaryNs;
    const vals=[d+'D',s.status??'Not measured',trial?.points??'—',trial?.samples??'—',trial?.repeats??'—',pct(s.zero),pct(s.contributing),s.variance?.toExponential(2)??'—',
      ordinary==null?'—':fmt(ordinary/1000),fmt(c.median==null?null:c.median/1000),c.scalarRebases??'—'];
    for(const val of vals)tr.append(node('td',String(val)));body.append(tr);
  }
  table.append(body);wrapper.append(scroll);details.append(wrapper);
}
