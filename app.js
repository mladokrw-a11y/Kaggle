(() => {
'use strict';
const $=id=>document.getElementById(id);
const data=window.FLOWERS,layout=window.FLOWER_MAP;
if(!data?.crops?.length||!layout||!window.createFlowerMap||!layout.ids.every((id,i)=>id===data.crops[i]?.id)){
  $('error').hidden=false;$('error').textContent='Не удалось загрузить фотографии. Распакуйте архив целиком и откройте index.html.';return;
}
const C=data.crops,B=data.bouquets,L=layout,all=C.map((_,i)=>i);
const catalogClasses=[...data.classes].sort((a,b)=>a.name.localeCompare(b.name,'ru'));
const classes=new Map(catalogClasses.map(c=>[c.id,c.name]));
const labels=cls=>classes.get(cls)||cls;
const ixById=new Map(C.map((c,i)=>[c.id,i]));
const byGroup=indices=>{
  const groups=new Map();
  for(const i of indices){
    const id=C[i].bouquet;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(i);
  }
  return groups;
};
const members=byGroup(all);
const representativeScores=C.map((c,i)=>L.neighbors[i].filter(j=>C[j].cls===c.cls).length+(c.difficulty==='easy'?1:0));
const objName={flower:'Цветок',bud:'Бутон',foliage:'Зелень',inflorescence:'Соцветие',bract:'Прицветник',other:'Фрагмент растения'};
const arrangement={mono:'Монобукет',mixed:'Смешанный букет'};
const num=v=>v.toLocaleString('ru-RU');
const counted=(n,forms)=>num(n)+' '+forms[(n%100>=11&&n%100<=14)?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];
const flowers=n=>counted(n,['вырезка','вырезки','вырезок']),bouquets=n=>counted(n,['букет','букета','букетов']),species=n=>counted(n,['вид','вида','видов']);
const titleOf=id=>B[id].name||'Букет';
function elem(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node}
function photo(src,alt,loading='lazy'){const node=new Image();node.alt=alt;node.loading=loading;node.src=src;return node}
function makeButton(text,cls,action){const node=elem('button',cls,text);node.type='button';node.onclick=action;return node}
function link(text,href){const node=elem('a','',text);node.href=href;node.target='_blank';node.rel='noopener';return node}

const sections={map:'Карта сходства',graph:'Состав букетов',catalog:'Каталог'};
const s={view:'map',cls:'',selected:0,graphClass:'',pair:'',gPage:0,cat:'class',page:0};
let filtered=all,map;
const base=all;
const start=all.reduce((best,i)=>representativeScores[i]>representativeScores[best]?i:best,0);
for(const c of catalogClasses)$('class-filter').add(new Option(c.name,c.id));

function saveLocation(push=false){
  const params=new URLSearchParams();
  if(s.cls)params.set('cls',s.cls);
  if(s.view==='map'&&s.selected!=null)params.set('crop',C[s.selected].id);
  if(s.view==='graph'){if(s.graphClass)params.set('focus',s.graphClass);if(s.pair)params.set('pair',s.pair)}
  if(s.view==='catalog'){params.set('type',s.cat);if(s.page)params.set('p',s.page+1)}
  const hash='#'+s.view+(params.size?'?'+params.toString():'');
  if(location.hash!==hash){try{history[push?'pushState':'replaceState'](null,'',hash)}catch{}}
}
function readLocation(){
  const [view,q]=location.hash.slice(1).split('?'),params=new URLSearchParams(q);
  s.view=Object.hasOwn(sections,view)?view:'map';
  s.cls=classes.has(params.get('cls'))?params.get('cls'):'';
  s.graphClass=classes.has(params.get('focus'))?params.get('focus'):s.cls;s.pair=params.get('pair')||'';s.gPage=0;
  s.selected=ixById.get(params.get('crop'))??start;
  s.cat=['class','crop','bouquet'].includes(params.get('type'))?params.get('type'):s.cls?'crop':'class';
  s.page=Math.max(0,(parseInt(params.get('p'),10)||1)-1);
  render();
}
function render(){
  $('class-filter').value=s.cls;
  $('view-title').textContent=sections[s.view];
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===s.view)));
  for(const view of Object.keys(sections))$(view+'-view').hidden=s.view!==view;
  filtered=s.cls?all.filter(i=>C[i].cls===s.cls):all;
  $('view-count').textContent=flowers(filtered.length)+' · '+bouquets(byGroup(filtered).size);
  if(s.view==='graph'){renderGraph();return}
  if(s.view==='catalog'){renderCatalog();return}
  if(!filtered.includes(s.selected))s.selected=filtered[0]??null;
  map.setFilter(filtered);map.select(s.selected);map.resize();renderInspector();
}
function selectCrop(i,focus=false){
  if(C[i]===undefined)return;
  const switched=s.view!=='map';s.view='map';
  if(s.cls&&C[i].cls!==s.cls)s.cls='';
  s.selected=i;render();if(focus)map.focus(i);
  saveLocation(switched);if(switched)window.scrollTo(0,0);
}
function toGraph(cls){s.view='graph';s.cls=cls;s.graphClass=cls;s.pair='';s.gPage=0;render();saveLocation(true);window.scrollTo(0,0)}

function annotations(id,selected,interactive=false){
  const b=B[id],frame=elem('div','annotation');
  frame.style.setProperty('--ratio',b.width/b.height);frame.style.setProperty('--h',interactive?'510px':'166px');
  frame.append(photo(b.image,titleOf(id),'eager'));
  for(const i of members.get(id)){
    const c=C[i];if(!c.box)continue;
    const box=interactive?makeButton('','box',()=>openBouquet(id,i)):elem('span','box');
    const [x,y,X,Y]=c.box;
    Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:(X-x)*100+'%',height:(Y-y)*100+'%'});
    box.classList.toggle('active',selected===i);
    if(interactive){box.setAttribute('aria-label',labels(c.cls));box.setAttribute('aria-pressed',String(selected===i))}
    frame.append(box);
  }
  return frame;
}
function renderInspector(){
  const node=$('inspector');node.replaceChildren();if(s.selected==null)return;
  const i=s.selected,c=C[i],b=B[c.bouquet],name=labels(c.cls);
  const top=elem('div','');top.append(elem('h2','',name),elem('p','meta',objName[c.object]||'Растение'),photo(c.image,name,'eager'));
  top.lastChild.className='focus-crop';
  const orig=elem('section',''),open=makeButton('','photo-button',()=>openBouquet(c.bouquet,i));
  open.setAttribute('aria-label','Открыть исходный букет');
  open.append(annotations(c.bouquet,i),elem('span','open-photo','Открыть букет'));
  orig.append(elem('h3','','Исходный букет'),open);
  const neighbors=elem('section',''),strip=elem('div','mini-row');
  for(const j of L.neighbors[i].slice(0,5)){
    const btn=makeButton('','',()=>selectCrop(j,true));btn.title=labels(C[j].cls);btn.append(photo(C[j].image,labels(C[j].cls)));strip.append(btn);
  }
  neighbors.append(elem('h3','','Похожие вырезки'),strip);
  node.append(top,orig,neighbors);
}
function openBouquet(id,i){
  const b=B[id],ids=members.get(id);if(!b||!ids?.includes(i))return;
  $('bouquet-title').textContent=titleOf(id);
  $('bouquet-photo').replaceChildren(annotations(id,i,true));
  const panel=$('bouquet-info'),choices=elem('div','crop-choices');
  for(const j of ids){
    const c=C[j],btn=makeButton('','crop-choice',()=>openBouquet(id,j)),copy=elem('span','');
    btn.classList.toggle('active',j===i);btn.setAttribute('aria-pressed',String(j===i));
    copy.append(elem('b','',labels(c.cls)),elem('small','',objName[c.object]||'Растение'));
    btn.append(photo(c.image,''),copy);choices.append(btn);
  }
  const show=makeButton('На карте','primary',()=>{$('bouquet-dialog').close();selectCrop(i,true)});
  const links=elem('div','original-links');links.append(link('Исходная фотография',b.original),link('Вырезка',C[i].image));
  panel.replaceChildren(elem('h3','',arrangement[b.arrangement]||'Букет'),choices,show,links);
  if(!$('bouquet-dialog').open)$('bouquet-dialog').showModal();
}

const svgNS='http://www.w3.org/2000/svg';
function svg(tag,attrs={}){const n=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n}
function renderGraph(){
  const groups=byGroup(base),byClass=new Map(),represent=new Map();
  for(const [k,idx] of groups){
    for(const key of new Set(idx.map(i=>C[i].cls))){if(!byClass.has(key))byClass.set(key,[]);byClass.get(key).push(k)}
    for(const i of idx){const key=C[i].cls,previous=represent.get(key);if(previous===undefined||representativeScores[i]>representativeScores[previous])represent.set(key,i)}
  }
  $('graph-stage').replaceChildren();$('graph-links').replaceChildren();$('graph-detail').replaceChildren();
  const focus=s.cls||((byClass.has(s.graphClass)&&s.graphClass)||[...byClass.keys()].sort((a,b)=>byClass.get(b).length-byClass.get(a).length)[0]);
  if(!focus||!byClass.has(focus)){
    $('graph-stage').append(elem('p','empty','Для этих фильтров букетов нет.'));return;
  }
  s.graphClass=focus;
  const seen=new Map();
  for(const k of byClass.get(focus))for(const key of new Set(groups.get(k).map(i=>C[i].cls)))if(key!==focus){if(!seen.has(key))seen.set(key,[]);seen.get(key).push(k)}
  const ranked=[...seen].sort((a,b)=>b[1].length-a[1].length||labels(a[0]).localeCompare(labels(b[0]),'ru'));
  if(!seen.has(s.pair))s.pair='';
  const displayed=ranked.slice(0,6);
  if(s.pair&&!displayed.some(([k])=>k===s.pair))displayed[displayed.length-1]=[s.pair,seen.get(s.pair)];
  function pairPick(key){s.pair=key;s.gPage=0;renderGraph();saveLocation()}
  const sc=svg('svg',{viewBox:'0 0 670 395',role:'group','aria-label':'Совместная встречаемость с видом '+labels(focus)});
  const defs=svg('defs');sc.append(defs);
  const positions=[[157,72],[513,72],[565,191],[513,310],[157,310],[105,191]];
  const root=[335,188],max=ranked[0]?.[1].length||1;
  displayed.forEach(([key,books],j)=>{
    const [x,y]=positions[j],line=svg('line',{x1:root[0],y1:root[1],x2:x,y2:y,stroke:key===s.pair?'#484848':'#aaa','stroke-width':1+6*Math.sqrt(books.length/max)});
    const click=svg('line',{x1:root[0],y1:root[1],x2:x,y2:y,stroke:'transparent','stroke-width':20,class:'g-edge'});click.onclick=()=>pairPick(key);sc.append(line,click);
  });
  function node(key,[x,y],radius,center=false){
    const chosen=center||key===s.pair;
    const g=svg('g',{class:'g-node '+(center?'focus':chosen?'pick':''),role:'button',tabindex:0,'aria-label':center?'Все букеты с видом '+labels(key):labels(key)+' · '+bouquets(seen.get(key).length),'aria-pressed':String(chosen)});
    const id='graph-clip-'+key;
    const clip=svg('clipPath',{id});clip.append(svg('circle',{cx:x,cy:y,r:radius-2}));defs.append(clip);
    g.append(svg('circle',{cx:x,cy:y,r:radius,class:'ring'}));
    g.append(svg('image',{href:C[represent.get(key)].image,x:x-radius,y:y-radius,width:2*radius,height:2*radius,preserveAspectRatio:'xMidYMid slice','clip-path':'url(#'+id+')'}));
    const text=svg('text',{x,y:y+radius+19,'text-anchor':'middle'});text.textContent=labels(key);g.append(text);
    const sub=svg('text',{x,y:y+radius+36,'text-anchor':'middle',class:'tiny'});sub.textContent=bouquets(center?byClass.get(key).length:seen.get(key).length);g.append(sub);
    const act=()=>pairPick(center?'':key);g.onclick=act;g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();act()}};sc.append(g);
  }
  displayed.forEach(([key],j)=>node(key,positions[j],30));node(focus,root,45,true);$('graph-stage').append(sc);
  if(ranked.length){
    const details=elem('details');const sm=elem('summary','','Все связанные виды ('+ranked.length+')');details.append(sm);const picks=elem('div','pills');
    for(const [k,vals] of ranked){const b=makeButton(labels(k)+' · '+num(vals.length),'pill',()=>pairPick(k));b.setAttribute('aria-pressed',String(k===s.pair));picks.append(b)}details.append(picks);$('graph-links').append(details);
  }
  const records=[...(s.pair?seen.get(s.pair):byClass.get(focus))].sort((a,b)=>new Set(groups.get(b).map(i=>C[i].cls)).size-new Set(groups.get(a).map(i=>C[i].cls)).size||a.localeCompare(b));
  const detail=$('graph-detail');detail.append(elem('h2','',labels(focus)+(s.pair?' + '+labels(s.pair):'')),elem('p','graph-count',bouquets(records.length)+(s.pair?' с обоими видами':' с этим видом')));
  if(s.pair){const a=makeButton('Поставить «'+labels(s.pair)+'» в центр','text-btn',()=>toGraph(s.pair));detail.append(a)}
  const list=elem('div','bouquet-list');const n=5,pages=Math.ceil(records.length/n);s.gPage=Math.min(s.gPage,pages-1);
  for(const k of records.slice(s.gPage*n,(s.gPage+1)*n)){
    const idx=groups.get(k),i=idx.find(i=>C[i].cls===focus);
    const row=makeButton('','bouquet-row',()=>openBouquet(k,i));const cp=elem('span');cp.append(elem('b','',titleOf(k)),elem('small','',species(new Set(members.get(k).map(j=>C[j].cls)).size)+' в разметке'));row.append(photo(B[k].image,titleOf(k),'eager'),cp);list.append(row);
  }
  detail.append(list);if(pages>1){const pg=elem('div','pager'),prev=makeButton('Назад','secondary',()=>{s.gPage--;renderGraph()}),next=makeButton('Дальше','secondary',()=>{s.gPage++;renderGraph()});
    prev.disabled=s.gPage===0;next.disabled=s.gPage===pages-1;pg.append(prev,elem('span','',(s.gPage+1)+' / '+pages),next);detail.append(pg)}
}

function renderSpeciesGallery(){
  const rows=new Map();
  for(const i of filtered){
    const c=C[i];
    if(!rows.has(c.cls))rows.set(c.cls,[]);
    rows.get(c.cls).push(i);
  }
  const grid=$('cat-grid');grid.replaceChildren();
  const entries=catalogClasses.filter(c=>rows.has(c.id));
  
  for(const c of entries){
    const indices=rows.get(c.id),groups=byGroup(indices);
    const examples=[...groups.values()].map(list=>list.reduce((best,i)=>representativeScores[i]>representativeScores[best]?i:best)).sort((a,b)=>representativeScores[b]-representativeScores[a]);
    const card=makeButton('','class-plate',()=>{
      s.cat='crop';s.cls=c.id;s.page=0;
      render();saveLocation(true);
    });
    const strip=elem('span','class-strip');
    for(const i of examples.slice(0,3))strip.append(photo(C[i].image,''));
    card.append(strip,elem('strong','',c.name),elem('small','',flowers(indices.length)+' · '+bouquets(groups.size)));
    grid.append(card);
  }
  if(!entries.length)grid.append(elem('p','empty','По этому запросу видов не найдено.'));
}
function renderCatalog(){
  const classMode=s.cat==='class';
  for(const b of document.querySelectorAll('[data-cat]'))b.setAttribute('aria-pressed',String(b.dataset.cat===s.cat));
  $('cat-grid').classList.toggle('species-grid',classMode);
  $('cat-pager').hidden=classMode;
  if(classMode){renderSpeciesGallery();return}
  const g=byGroup(filtered),n=42;
  const list=s.cat==='crop'?filtered:[...g.keys()];
  const pages=Math.max(1,Math.ceil(list.length/n));s.page=Math.min(Math.max(0,s.page),pages-1);$('cat-prev').disabled=s.page===0;$('cat-next').disabled=s.page===pages-1;
  $('cat-page').textContent=(s.page+1)+' / '+pages;
  const grid=$('cat-grid');grid.replaceChildren();
  if(!list.length){grid.append(elem('p','empty','По этому запросу ничего не найдено.'));return}
  for(const entry of list.slice(s.page*n,(s.page+1)*n)){
    const isCrop=s.cat==='crop',i=isCrop?entry:g.get(entry)[0],c=C[i],k=c.bouquet,b=B[k];
    const tile=makeButton('','cat-tile',()=>openBouquet(k,i)),text=isCrop?labels(c.cls):titleOf(k);
    tile.title=text;tile.append(photo(isCrop?c.image:b.image,text),elem('span','',text),elem('small','ell',isCrop?(objName[c.object]||'Растение'):species(new Set(members.get(k).map(j=>C[j].cls)).size)));
    grid.append(tile);
  }
}
$('class-filter').onchange=()=>{
  s.cls=$('class-filter').value;s.graphClass=s.cls;s.pair='';s.gPage=0;s.page=0;
  if(s.view==='catalog')s.cat=s.cls?'crop':'class';
  if(s.view==='map')map.home();
  render();saveLocation();
};
for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>{
  if(s.view===button.dataset.view)return;
  s.view=button.dataset.view;s.gPage=0;render();saveLocation(true);window.scrollTo(0,0);
};
for(const button of document.querySelectorAll('[data-cat]'))button.onclick=()=>{
  s.cat=button.dataset.cat;s.page=0;if(s.cat==='class')s.cls='';
  render();saveLocation(true);
};
function pageBy(delta){s.page+=delta;renderCatalog();saveLocation();window.scrollTo(0,0)}
$('cat-prev').onclick=()=>pageBy(-1);$('cat-next').onclick=()=>pageBy(1);
$('dialog-close').onclick=()=>$('bouquet-dialog').close();
$('bouquet-dialog').onclick=e=>{if(e.target===$('bouquet-dialog'))$('bouquet-dialog').close()};
map=window.createFlowerMap({canvas:$('map-canvas'),stage:$('map-stage'),tooltip:$('map-hint'),flowers:data,layout,onSelect:i=>selectCrop(i),onView:v=>{
  $('zoom-percent').textContent=v.percent+'%';$('zoom-out').disabled=!v.canZoomOut;$('zoom-in').disabled=!v.canZoomIn;
}});
map.setConnections('none');
$('zoom-in').onclick=()=>map.zoomBy(1.7);$('zoom-out').onclick=()=>map.zoomBy(1/1.7);$('zoom-home').onclick=()=>map.home();
window.addEventListener('hashchange',readLocation);readLocation();
})();
