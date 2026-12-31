(()=>{'use strict';
/* 개념 데이터는 assets/concepts.js(window.ATLAS_DATA)에 있습니다. 이 파일은 화면 동작만 담당합니다. */
const DATA=window.ATLAS_DATA;
// 편집 창의 색 견본 (화면 색은 atlas.css의 [data-color] 토큰이 정합니다)
const COLORS={root:'#787671',a:'#2f9474',b:'#b16d41',c:'#6a7cbf',rose:'#d4497f',yellow:'#c29b0c'};
const root=DATA.root;
const defaultNodes=DATA.nodes.map(n=>({...n,builtIn:true}));
const defaultLinks=DATA.links.map(([a,b])=>({a,b}));
const questionsByNode=new Map();
for(const q of DATA.questions){if(!questionsByNode.has(q.node))questionsByNode.set(q.node,[]);questionsByNode.get(q.node).push(q)}
const STORAGE='adsp-atlas-v1';let nodes=[],links=[],focus=root,modalMode='',editColor='root',panelOpen=false,transitioning=false,searchMode='navigate',oldFocus=root;
const el=id=>document.getElementById(id);const escape=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byId=id=>nodes.find(n=>n.id===id);const children=id=>nodes.filter(n=>n.parent===id);const colorOf=node=>COLORS[node?.color]||COLORS.root;
/* 저장된 학습 기록(브라우저·클라우드)을 최신 기본 데이터와 합칩니다.
 * - 사용자가 고치지 않은 기본 카드는 최신 내용으로 바꿉니다.
 * - 사용자가 고친 카드와 직접 만든 카드는 그대로 둡니다.
 * - 다른 카드로 합쳐진 옛 카드는, 고친 적이 없으면 합쳐진 카드로 옮깁니다. */
const CONTENT_FIELDS=['short','detail','example','exam','memory'];
function fingerprint(n){let h=0x811c9dc5;const s=CONTENT_FIELDS.map(f=>n[f]||'').join('\u0001')+'\u0002'+(n.title||'');for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(36)}
function isUntouched(n,current){if(!n.builtIn)return false;const f=fingerprint(n);return (current&&f===fingerprint(current))||(DATA.fingerprints[n.id]||[]).includes(f)}
function mergeDefaults(){
 const defaults=new Map(defaultNodes.map(n=>[n.id,n])),redirect=new Map(),kept=[];
 for(const n of nodes){
  const target=DATA.aliases[n.id];
  if(target&&!defaults.has(n.id)){
   if(isUntouched(n,null)){redirect.set(n.id,target);continue}
   n.builtIn=false;
  }
  const current=defaults.get(n.id);
  if(current&&isUntouched(n,current)){
   for(const key of Object.keys(n))if(!['id','parent','builtIn','color'].includes(key)&&!(key in current))delete n[key];
   Object.assign(n,structuredClone(current));
  }
  kept.push(n);
 }
 nodes=kept;
 const ids=new Set(nodes.map(n=>n.id));
 for(const d of defaultNodes)if(!ids.has(d.id)){nodes.push(structuredClone(d));ids.add(d.id)}
 for(const n of nodes){
  if(redirect.has(n.parent))n.parent=redirect.get(n.parent);
  if(n.id!==root&&!ids.has(n.parent))n.parent=defaults.get(n.id)?.parent||root;
 }
 const seen=new Set(),merged=[];
 for(const l of [...links,...defaultLinks]){
  const a=redirect.get(l.a)||l.a,b=redirect.get(l.b)||l.b,k=[a,b].sort().join('|');
  if(a===b||seen.has(k)||!ids.has(a)||!ids.has(b))continue;
  seen.add(k);merged.push({...l,a,b});
 }
 links=merged;
}
function load(){try{const raw=localStorage.getItem(STORAGE);if(raw){const parsed=JSON.parse(raw);if(Array.isArray(parsed.nodes)&&Array.isArray(parsed.links)&&parsed.nodes.some(n=>n.id===root)&&parsed.nodes.length<1500){nodes=parsed.nodes;links=parsed.links.filter(l=>l.a&&l.b);mergeDefaults();persistLocal(false);return}}}catch(e){console.warn('Data could not be loaded',e)}nodes=structuredClone(defaultNodes);links=structuredClone(defaultLinks)}
function persistLocal(markDirty=false){
 try{localStorage.setItem(STORAGE,JSON.stringify({nodes,links}));if(markDirty){cloudDirty=true;localStorage.setItem(CLOUD_DIRTY,'1')}return true}
 catch(e){toast('브라우저 저장에 실패했습니다. JSON 백업을 확인하세요.');return false}
}
function save(){const ok=persistLocal(true);if(ok)scheduleCloudSave();return ok}
function ancestors(id){const out=[];const seen=new Set();let n=byId(id);while(n&&!seen.has(n.id)){seen.add(n.id);out.unshift(n);n=byId(n.parent)}return out}
function course(node){let n=node,seen=0;while(n&&n.parent&&n.parent!==root&&seen++<20)n=byId(n.parent);return n?.parent===root?n:node}
function palette(node){return node?.color||'root'}

// One map, infinitely pannable; descendants grow radially rather than replacing the view.
const expandedConcepts=new Set([root]);
let mapPositions=new Map(),focusPath=new Set(); // focusPath: 가운데부터 고른 개념까지
// Per-concept manual offsets remain local to this browser, separate from cloud content.
const NODE_LAYOUT_KEY='adsp-atlas-manual-card-layout-v2'; // v2: 배치 방식이 바뀌어 예전 위치 보정값은 쓰지 않음
let manualCardOffsets={};
try{
 const stored=JSON.parse(localStorage.getItem(NODE_LAYOUT_KEY)||'{}');
 if(stored&&typeof stored==='object'&&!Array.isArray(stored)){
  for(const [id,p] of Object.entries(stored)){
   if(p&&Number.isFinite(p.dx)&&Number.isFinite(p.dy)&&Math.abs(p.dx)<100000&&Math.abs(p.dy)<100000)manualCardOffsets[id]={dx:p.dx,dy:p.dy};
  }
 }
}catch(_){manualCardOffsets={}}
function saveCardOffsets(){try{localStorage.setItem(NODE_LAYOUT_KEY,JSON.stringify(manualCardOffsets))}catch(e){console.warn('카드 배치를 저장하지 못했습니다.',e)}}

const mapCamera={scale:1,x:0,y:0};
const MAP_ZOOM_MIN=.01,MAP_ZOOM_MAX=1.5;
let mapPointer=null;
const zoomClamp=(value)=>Math.min(MAP_ZOOM_MAX,Math.max(MAP_ZOOM_MIN,value));
/* 배치용 자리 크기: 단계(가운데 0 → 과목 1 → 주제 2 → 세부 3+)마다 별과 라벨이 차지하는 대략의 넓이.
 * 화면 모양은 atlas.css가 정하고, 이 값은 겹치지 않게 간격을 잡는 데만 씁니다. */
const CARD_SIZES=[{w:110,h:80},{w:160,h:64},{w:112,h:32},{w:104,h:28}];
/* 화면이 가로로 넓으므로 둘레를 가로로 긴 타원으로 잡습니다 */
const RING_X=1.3,RING_Y=.82;
const cardSize=level=>CARD_SIZES[Math.min(level??3,3)];
/* 방사형 배치 뒤에도 겹친 카드가 있으면, 겹친 만큼 서로 밀어냅니다. (가운데 카드는 고정) */
function separateCards(positions){
 const items=[...positions].map(([id,p])=>({id,p,s:cardSize(p.level)}));
 for(let round=0;round<40;round++){
  let moved=false;
  for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
   const A=items[i],B=items[j],a=A.p,b=B.p,dx=b.x-a.x,dy=b.y-a.y;
   const ox=(A.s.w+B.s.w)/2+24-Math.abs(dx),oy=(A.s.h+B.s.h)/2+20-Math.abs(dy);
   if(ox<=0||oy<=0)continue;
   moved=true;
   const shareA=A.id===root?0:B.id===root?1:.5,shareB=1-shareA;
   if(ox<oy){const s=(dx>=0?1:-1)*ox;a.x-=s*shareA;b.x+=s*shareB}
   else{const s=(dy>=0?1:-1)*oy;a.y-=s*shareA;b.y+=s*shareB}
  }
  if(!moved)break;
 }
}
/* 마인드맵 배치
 * 1) 펼쳐진 카드 수만큼 각도를 나눠 갖고 (접힌 가지는 한 칸)
 * 2) 각 둘레의 반지름은 그 둘레 카드들이 겹치지 않을 만큼만 키웁니다. */
function mapGraphLayout(){
 const area=el('mapArea'),centerX=area.clientWidth/2,centerY=area.clientHeight/2;
 const positions=new Map(),kids=new Map();
 for(const n of nodes){if(!n.parent)continue;if(!kids.has(n.parent))kids.set(n.parent,[]);kids.get(n.parent).push(n)}
 const weights=new Map(),active=new Set();
 function weight(id){
  if(weights.has(id))return weights.get(id);
  const sub=expandedConcepts.has(id)?(kids.get(id)||[]):[];
  if(!sub.length||active.has(id))return 1;
  active.add(id);
  const value=Math.max(1,sub.reduce((a,b)=>a+weight(b.id),0));
  active.delete(id);weights.set(id,value);return value;
 }
 if(!byId(root))return positions;
 const slots=new Map(),visited=new Set([root]);
 function assign(n,level,a0,a1){
  if(visited.has(n.id))return;
  visited.add(n.id);
  slots.set(n.id,{level,theta:(a0+a1)/2,span:a1-a0});
  if(!expandedConcepts.has(n.id))return;
  const sub=(kids.get(n.id)||[]).filter(k=>!visited.has(k.id));
  const sum=sub.reduce((a,b)=>a+weight(b.id),0);
  let at=a0;
  for(const child of sub){const portion=(a1-a0)*weight(child.id)/sum;assign(child,level+1,at,at+portion);at+=portion}
 }
 if(expandedConcepts.has(root)){
  // 펼친 카드가 많은 과목이 더 넓은 각도를 씁니다. (+2: 접힌 과목도 최소한의 자리를 가짐)
  const subjects=kids.get(root)||[];
  const share=subjects.map(n=>weight(n.id)+1),total=share.reduce((a,b)=>a+b,0)||1;
  let at=-Math.PI/2-Math.PI*share[0]/total;
  subjects.forEach((node,i)=>{const span=2*Math.PI*share[i]/total;assign(node,1,at,at+span);at+=span});
 }
 const radii=[0];
 const maxLevel=Math.max(0,...[...slots.values()].map(s=>s.level));
 for(let level=1;level<=maxLevel;level++){
  const prev=cardSize(level-1),cur=cardSize(level);
  let r=radii[level-1]+(prev.w+cur.w)/2+72;
  for(const s of slots.values()){
   if(s.level!==level)continue;
   // 둘레 방향으로 차지하는 길이: 위·아래쪽은 라벨 너비, 양옆은 라벨 높이. 타원이라 방향마다 둘레가 늘어나는 비율이 다름
   const along=Math.abs(Math.sin(s.theta))*cur.w+Math.abs(Math.cos(s.theta))*cur.h+12;
   const stretch=Math.hypot(RING_X*Math.sin(s.theta),RING_Y*Math.cos(s.theta));
   r=Math.max(r,along/Math.max(s.span*stretch,.001));
  }
  radii[level]=Math.min(r,radii[level-1]+2600);
 }
 positions.set(root,{x:centerX,y:centerY,level:0});
 for(const [id,s] of slots)positions.set(id,{x:centerX+Math.cos(s.theta)*radii[s.level]*RING_X,y:centerY+Math.sin(s.theta)*radii[s.level]*RING_Y,level:s.level});
 separateCards(positions);
 for(const [id,p] of positions){
  const shift=manualCardOffsets[id];
  if(shift){p.x+=shift.dx;p.y+=shift.dy}
 }
 return positions;
}
/* ── 별자리 지도: 점 크기 = 그 개념과 하위 개념에 걸린 기출 문항 수 ── */
let questionTotals=new Map();
function computeQuestionTotals(){
 const totals=new Map(),parentOf=new Map(nodes.map(n=>[n.id,n.parent]));
 for(const [id,list] of questionsByNode){let cur=id,guard=0;while(cur&&guard++<50){totals.set(cur,(totals.get(cur)||0)+list.length);cur=parentOf.get(cur)}}
 return totals;
}
function starRadius(id,level){
 if(id===root)return 7;
 if(level===1)return 9;
 return Math.min(14,Math.max(2.5,Math.sqrt(questionTotals.get(id)||0)*1.7));
}
/* 라벨은 가운데에서 바깥쪽을 향해 붙입니다: 오른쪽(r)·왼쪽(l)·위(t)·아래(b) */
function labelSide(p){
 const o=mapPositions.get(root);if(!o||p.level===0)return 'b';
 const dx=p.x-o.x,dy=p.y-o.y,d=Math.hypot(dx,dy)||1,c=dx/d;
 return c>.28?'r':c<-.28?'l':dy<0?'t':'b';
}
/* 연결 손잡이는 라벨 반대편에 둡니다 */
function handlePoint(id){
 const p=mapPositions.get(id);if(!p)return null;
 const gap=id===root?40:starRadius(id,p.level)+20,side=labelSide(p); // 가운데 별은 바깥 고리 밖으로
 return side==='r'?{x:p.x-gap,y:p.y}:side==='l'?{x:p.x+gap,y:p.y}:side==='t'?{x:p.x,y:p.y+gap}:{x:p.x,y:p.y-gap};
}
function makeSVG(tag,attrs,container){const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);container.append(e);return e}
function mapCard(n,p){
 const sub=children(n.id),expanded=expandedConcepts.has(n.id),selected=n.id===focus;
 const btn=document.createElement('button');
 const level=Math.min(p.level??3,3),onPath=focusPath.has(n.id)||n.parent===focus||n.id===focus;
 const side=labelSide(p),r=starRadius(n.id,level),total=questionTotals.get(n.id)||0;
 btn.type='button';btn.className='node mind-node lv-'+level+' side-'+side+(selected?' selected':'')+(expanded?' expanded':'')+(sub.length&&!expanded?' has-hidden':'')+(n.id===root?' is-root':'')+(!onPath&&focus!==root&&level>=2?' is-dim':'');
 btn.style.left=p.x+'px';btn.style.top=p.y+'px';btn.style.setProperty('--r',r+'px');btn.dataset.color=n.color||'root';btn.dataset.conceptId=n.id;
 btn.setAttribute('aria-label',n.title+(total?', 기출 '+total+'문항':'')+(sub.length?', 하위 '+sub.length+'개 '+(expanded?'접기':'펼치기'):' 설명 보기'));
 if(sub.length)btn.setAttribute('aria-expanded',String(expanded));
 const label=make('span','node-label');
 const title=make('span','node-name',n.title);
 // 과목은 "1과목 · 데이터 이해"를 작은 번호 줄과 큰 이름으로 나눠 보여 줍니다.
 const subject=level===1&&/^(\d+과목)\s*·\s*(.+)$/.exec(n.title);
 if(subject){label.append(make('span','node-eyebrow',subject[1]));title.textContent=subject[2]}
 label.append(title);
 if(level>=2&&total)label.append(make('span','node-count',String(total)));
 btn.append(make('span','star'),label);
 btn.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.pointerType==='touch'&&event.isPrimary===false)return;
  event.stopPropagation();
  const startX=event.clientX,startY=event.clientY;
  const originX=mapPositions.get(n.id)?.x??p.x,originY=mapPositions.get(n.id)?.y??p.y;
  const pointerId=event.pointerId;
  let moved=false;
  btn.setPointerCapture(pointerId);
  const onMove=e=>{
   if(e.pointerId!==pointerId)return;
   const sx=e.clientX-startX,sy=e.clientY-startY;
   if(!moved&&Math.hypot(sx,sy)<6)return;
   moved=true;
   const nextX=originX+sx/mapCamera.scale,nextY=originY+sy/mapCamera.scale;
   const pos=mapPositions.get(n.id);
   if(!pos)return;
   pos.x=nextX;pos.y=nextY;
   btn.style.left=nextX+'px';btn.style.top=nextY+'px';
   positionConnectHandles();
   btn.classList.add('card-dragging');
   repaintMapConnections();
  };
  const onEnd=e=>{
   if(e.pointerId!==pointerId)return;
   btn.removeEventListener('pointermove',onMove);
   btn.removeEventListener('pointerup',onEnd);
   btn.removeEventListener('pointercancel',onEnd);
   btn.removeEventListener('lostpointercapture',onEnd);
   btn.classList.remove('card-dragging');
   if(moved){
    const pos=mapPositions.get(n.id);
    const auto=mapGraphLayout();
    // mapGraphLayout already applies existing offsets; subtract those to retain only the new displacement.
    const base=auto.get(n.id);
    if(pos&&base){
     const old=manualCardOffsets[n.id]||{dx:0,dy:0};
     manualCardOffsets[n.id]={dx:old.dx+pos.x-base.x,dy:old.dy+pos.y-base.y};
     saveCardOffsets();
    }
    // Suppress the click normally fired after releasing a dragged button.
    btn.dataset.suppressClick='1';
    setTimeout(()=>{delete btn.dataset.suppressClick},0);
   }
   if(btn.hasPointerCapture(pointerId))btn.releasePointerCapture(pointerId);
  };
  btn.addEventListener('pointermove',onMove);
  btn.addEventListener('pointerup',onEnd);
  btn.addEventListener('pointercancel',onEnd);
  btn.addEventListener('lostpointercapture',onEnd);
 });
 btn.addEventListener('click',event=>{
  if(btn.dataset.suppressClick==='1'){event.preventDefault();event.stopPropagation();delete btn.dataset.suppressClick;return}
  selectConcept(n.id);
 });
 el('nodes').append(btn);
 const connect=document.createElement('button');
 connect.type='button';
 connect.className='map-connect-handle'+(n.id===focus?' is-current':'');
 connect.textContent='+';
 connect.title='다른 개념 카드로 드래그하여 연결';
 connect.setAttribute('aria-label',n.title+'에서 다른 개념으로 연결');
 connect.dataset.sourceId=n.id;
 const hp=handlePoint(n.id);connect.style.left=hp.x+'px';connect.style.top=hp.y+'px';
 connect.addEventListener('pointerdown',e=>startConnectionDrag(e,n.id,connect));
 connect.addEventListener('click',e=>{e.preventDefault();e.stopPropagation()});
 el('nodes').append(connect);
}

let activeConnection=null;
function positionConnectHandles(){
 for(const handle of el('nodes').querySelectorAll('.map-connect-handle')){
  const p=mapPositions.get(handle.dataset.sourceId);
  const hp=handlePoint(handle.dataset.sourceId);if(hp){handle.style.left=hp.x+'px';handle.style.top=hp.y+'px'}
 }
}
function drawConnectionPreview(fromId,clientX,clientY){
 let svg=el('connectionPreview');
 if(!svg){
  svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.id='connectionPreview';
  svg.setAttribute('aria-hidden','true');
  el('mapArea').append(svg);
 }
 const start=handlePoint(fromId);
 if(!start)return;
 const rect=el('mapArea').getBoundingClientRect();
 const x1=rect.width/2+mapCamera.x+(start.x-rect.width/2)*mapCamera.scale; // 연결 손잡이 자리
 const y1=rect.height/2+mapCamera.y+(start.y-rect.height/2)*mapCamera.scale;
 const x2=clientX-rect.left,y2=clientY-rect.top;
 svg.setAttribute('viewBox','0 0 '+rect.width+' '+rect.height);
 svg.setAttribute('width',rect.width);
 svg.setAttribute('height',rect.height);
 svg.replaceChildren();
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');
 const bend=Math.min(Math.abs(x2-x1)*.4,120);
 path.setAttribute('d','M '+x1+' '+y1+' C '+(x1+bend)+' '+y1+' '+(x2-bend)+' '+y2+' '+x2+' '+y2);
 path.setAttribute('class','connection-preview-line');
 svg.append(path);
}
function connectionDropTarget(clientX,clientY,source){
 // DOM geometry stays correct after zoom, pan, and manually moving cards.
 // Pointer capture can redirect pointer events, so never rely on event.target.
 let winner=null,best=Infinity;
 for(const card of el('nodes').querySelectorAll('.mind-node')){
  if(card.dataset.conceptId===source)continue;
  const r=card.getBoundingClientRect();
  const pad=12;
  if(clientX<r.left-pad||clientX>r.right+pad||clientY<r.top-pad||clientY>r.bottom+pad)continue;
  const distance=Math.hypot(clientX-(r.left+r.right)/2,clientY-(r.top+r.bottom)/2);
  if(distance<best){best=distance;winner=card}
 }
 return winner;
}
function startConnectionDrag(e,source,handle){
 if(e.button!==0||activeConnection)return;
 e.preventDefault();e.stopPropagation();
 const id=e.pointerId;
 activeConnection={id,source};
 handle.setPointerCapture(id);
 handle.classList.add('is-connecting');
 el('mapArea').classList.add('connecting-concepts');
 drawConnectionPreview(source,e.clientX,e.clientY);
 let currentTarget=null;
 const onMove=ev=>{
  if(!activeConnection||ev.pointerId!==id)return;
  drawConnectionPreview(source,ev.clientX,ev.clientY);
  const next=connectionDropTarget(ev.clientX,ev.clientY,source);
  if(currentTarget!==next){
   currentTarget?.classList.remove('connect-drop-target');
   currentTarget=next;
   currentTarget?.classList.add('connect-drop-target');
  }
 };
 const cleanup=()=>{
  handle.removeEventListener('pointermove',onMove);
  handle.removeEventListener('pointerup',finish);
  handle.removeEventListener('pointercancel',cancel);
  handle.removeEventListener('lostpointercapture',cancel);
  currentTarget?.classList.remove('connect-drop-target');
  handle.classList.remove('is-connecting');
  el('mapArea').classList.remove('connecting-concepts');
  el('connectionPreview')?.remove();
  activeConnection=null;
  if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
 };
 const finish=ev=>{
  if(!activeConnection||ev.pointerId!==id)return;
  const dest=connectionDropTarget(ev.clientX,ev.clientY,source)?.dataset.conceptId;
  cleanup();
  if(!dest||dest===source){toast('연결할 카드 위에 놓아 주세요.');return}
  if(links.some(l=>(l.a===source&&l.b===dest)||(l.a===dest&&l.b===source))||byId(source)?.parent===dest||byId(dest)?.parent===source){
   toast('이미 연결된 개념입니다.');return;
  }
  links.push({a:source,b:dest});
  save();repaintMapConnections();renderDetail();
  toast('두 개념을 연결했습니다.');
 };
 const cancel=ev=>{if(activeConnection&&ev.pointerId===id)cleanup()};
 handle.addEventListener('pointermove',onMove);
 handle.addEventListener('pointerup',finish);
 handle.addEventListener('pointercancel',cancel);
 handle.addEventListener('lostpointercapture',cancel);
}
function mapConnection(from,to,container,variant,color){
 // 별자리처럼: 가운데에서 바깥쪽으로 휘어 나가는 곡선. 선은 점 가장자리에서 시작하고 끝납니다.
 const o=mapPositions.get(root)||from;
 let c1,c2;
 if(variant){ // 직접 이은 선: 가운데 쪽으로 살짝 휜 곡선
  const mx=(from.x+to.x)/2,my=(from.y+to.y)/2;c1=c2={x:mx+(o.x-mx)*.22,y:my+(o.y-my)*.22};
 }else{
  const tx=to.x-o.x,ty=to.y-o.y,dt=Math.hypot(tx,ty)||1,ux=tx/dt,uy=ty/dt,df=Math.hypot(from.x-o.x,from.y-o.y);
  const back=dt-(dt-df)*.35;c2={x:o.x+ux*back,y:o.y+uy*back};
  c1=df<1?{x:o.x+ux*dt*.3,y:o.y+uy*dt*.3}:{x:(from.x+c2.x)/2,y:(from.y+c2.y)/2};
 }
 const trim=(p,q,r)=>{const dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy)||1;return {x:p.x+dx/d*r,y:p.y+dy/d*r}};
 const s1=trim(from,c1,starRadius(from.id,from.level)+3),s2=trim(to,c2,starRadius(to.id,to.level)+3);
 if(Math.hypot(s2.x-s1.x,s2.y-s1.y)<4)return null;
 const d='M '+s1.x+' '+s1.y+' C '+c1.x+' '+c1.y+' '+c2.x+' '+c2.y+' '+s2.x+' '+s2.y;
 const active=variant?(from.id===focus||to.id===focus):(to.id===focus||from.id===focus||(focusPath.has(from.id)&&focusPath.has(to.id)));
 const dim=!variant&&!active&&focus!==root&&!focusPath.has(from.id);
 if(!variant){
  const visual=makeSVG('path',{d,class:'concept-branch lv-'+Math.min(to.level??3,3)+(active?' active-concept-line':'')+(dim?' is-dim':''),fill:'none'},container);
  if(color?.key)visual.setAttribute('data-color',color.key);
  return null;
 }
 // 직접 이은 연결선: 마우스를 올리거나 키보드로 고르면 빨갛게 바뀌어 '누르면 삭제'임을 알려 줍니다.
 const group=makeSVG('g',{class:'crosslink-group'},container);
 makeSVG('path',{d,class:'concept-crosslink'+(active?' active-concept-line':''),fill:'none'},group);
 if(color&&color.a&&color.b){
  const titleA=byId(color.a)?.title||'',titleB=byId(color.b)?.title||'';
  const hit=makeSVG('path',{d,class:'concept-link-hit',stroke:'transparent','stroke-width':'21',fill:'none','pointer-events':'stroke','aria-label':titleA+'와 '+titleB+' 연결 삭제'},group);
  makeSVG('title',{},hit).textContent='「'+titleA+'」 ↔ 「'+titleB+'」 · 누르면 연결 삭제';
  hit.setAttribute('tabindex','0');hit.setAttribute('role','button');
  const removeLink=(event)=>{
   event.preventDefault();event.stopPropagation();
   if(!confirm('「'+titleA+'」 ↔ 「'+titleB+'」 연결을 삭제할까요?'))return;
   links=links.filter(l=>!((l.a===color.a&&l.b===color.b)||(l.a===color.b&&l.b===color.a)));
   save();repaintMapConnections();renderDetail();toast('연결을 삭제했습니다.');
  };
  hit.addEventListener('click',removeLink);
  hit.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){removeLink(event)}});
  hit.addEventListener('pointerdown',event=>event.stopPropagation());
 }
 return null;
}
function repaintMapConnections(){
 const edges=el('edges');edges.replaceChildren();
 const points=[...mapPositions.values()];if(!points.length)return;
 const minX=Math.min(...points.map(p=>p.x))-350,maxX=Math.max(...points.map(p=>p.x))+350;
 const minY=Math.min(...points.map(p=>p.y))-350,maxY=Math.max(...points.map(p=>p.y))+350;
 edges.style.left=minX+'px';edges.style.top=minY+'px';
 edges.style.width=(maxX-minX)+'px';edges.style.height=(maxY-minY)+'px';
 edges.setAttribute('viewBox',[minX,minY,maxX-minX,maxY-minY].join(' '));
 // 과목마다 옅은 성운: 과목 점보다 조금 바깥에 큰 타원 빛
 const o=mapPositions.get(root),defs=makeSVG('defs',{},edges);
 for(const n of nodes){
  const sp=mapPositions.get(n.id);if(!o||!sp||sp.level!==1)continue;
  const key=n.color||'root',gid='nebula-'+key;
  if(!defs.querySelector('#'+gid)){const g=makeSVG('radialGradient',{id:gid,'data-color':key},defs);makeSVG('stop',{offset:'0',class:'nebula-core'},g);makeSVG('stop',{offset:'1',class:'nebula-edge'},g)}
  makeSVG('ellipse',{cx:o.x+(sp.x-o.x)*1.35,cy:o.y+(sp.y-o.y)*1.35,rx:320,ry:250,fill:'url(#'+gid+')',class:'nebula'},edges);
 }
 for(const n of nodes){
  const pos=mapPositions.get(n.id),parent=mapPositions.get(n.parent);
  if(pos&&parent)mapConnection({...parent,id:n.parent},{...pos,id:n.id},edges,false,{key:n.color||'root'});
 }
 for(const link of links){
  const a=mapPositions.get(link.a),b=mapPositions.get(link.b);
  if(a&&b)mapConnection({...a,id:link.a},{...b,id:link.b},edges,true,{a:link.a,b:link.b});
 }
}
function renderMap(){
 const area=el('mapArea');if(!area.clientWidth||!area.clientHeight)return;
 focusPath=new Set(ancestors(focus).map(x=>x.id));
 questionTotals=computeQuestionTotals();
 mapPositions=mapGraphLayout();
 const layer=el('nodes'),orbits=el('orbits'),edges=el('edges');
 layer.replaceChildren();orbits.replaceChildren();edges.replaceChildren();
 repaintMapConnections();
 for(const n of nodes){const p=mapPositions.get(n.id);if(p)mapCard(n,p)}
 el('crumb').replaceChildren();
 ancestors(focus).forEach((part,i)=>{
  if(i){const sep=document.createElement('span');sep.className='sep';sep.textContent='›';el('crumb').append(sep)}
  const button=document.createElement('button');button.textContent=part.id===root?'전체':part.title;
  button.className=i===ancestors(focus).length-1?'active':'';
  button.onclick=()=>navigate(part.id);el('crumb').append(button);
 });
}

function applyMapCamera(){
 el('mapCamera').style.transform='translate3d('+mapCamera.x+'px,'+mapCamera.y+'px,0) scale('+mapCamera.scale+')';
 el('zoomLevel').textContent=Math.round(mapCamera.scale*100)+'%';
 // 60% 아래로 줄이면 선이 머리카락처럼 가늘어지지 않게, 화면에서 보이는 굵기를 그만큼 보정합니다.
 const k=Math.max(1,.6/mapCamera.scale).toFixed(3);
 if(applyMapCamera.k!==k){applyMapCamera.k=k;el('edges').style.setProperty('--edge-k',k)}
}
function zoomMapAt(next,clientX,clientY){
 next=zoomClamp(next);if(Math.abs(next-mapCamera.scale)<1e-7)return;
 const r=el('mapArea').getBoundingClientRect();
 const x=clientX-r.left-r.width/2,y=clientY-r.top-r.height/2;
 const ratio=next/mapCamera.scale;
 mapCamera.x=x-ratio*(x-mapCamera.x);
 mapCamera.y=y-ratio*(y-mapCamera.y);
 mapCamera.scale=next;
 applyMapCamera();
}
function fitMapToContent(){
 if(!mapPositions.size)return;
 const a=el('mapArea'),w=a.clientWidth,h=a.clientHeight;
 const values=[...mapPositions.values()];
 const minX=Math.min(...values.map(p=>p.x))-130,maxX=Math.max(...values.map(p=>p.x))+130;
 const minY=Math.min(...values.map(p=>p.y))-110,maxY=Math.max(...values.map(p=>p.y))+110;
 const fit=Math.min(1,(w-50)/Math.max(1,maxX-minX),(h-80)/Math.max(1,maxY-minY));
 mapCamera.scale=zoomClamp(w<620?Math.max(fit,.7):fit); // 휴대폰에서는 글자가 읽히는 크기 아래로 줄이지 않음
 mapCamera.x=-((minX+maxX)/2-w/2)*mapCamera.scale;
 mapCamera.y=-((minY+maxY)/2-h/2)*mapCamera.scale;
 applyMapCamera();
}
function selectConcept(id){
 if(!byId(id))return;
 focus=id;
 if(children(id).length){
  if(expandedConcepts.has(id)&&id!==root)expandedConcepts.delete(id);
  else expandedConcepts.add(id);
 }
 renderMap();renderDetail();
 revealBranch(id);
}
/* 고른 카드와 그 하위 카드가 모두 화면에 들어오게 카메라를 옮깁니다. 이미 다 보이면 그대로 둡니다. */
function revealBranch(id){
 const a=el('mapArea'),w=a.clientWidth,h=a.clientHeight;
 const ids=[id,...(expandedConcepts.has(id)?children(id).map(c=>c.id):[])];
 const boxes=ids.map(x=>{const p=mapPositions.get(x);if(!p)return null;const s=cardSize(p.level);return {l:p.x-s.w/2,r:p.x+s.w/2,t:p.y-s.h/2,b:p.y+s.h/2}}).filter(Boolean);
 if(!boxes.length)return;
 const L=Math.min(...boxes.map(b=>b.l)),R=Math.max(...boxes.map(b=>b.r)),T=Math.min(...boxes.map(b=>b.t)),B=Math.max(...boxes.map(b=>b.b));
 const pad=48,toScreen=(x,y)=>({x:w/2+mapCamera.x+(x-w/2)*mapCamera.scale,y:h/2+mapCamera.y+(y-h/2)*mapCamera.scale});
 const tl=toScreen(L,T),br=toScreen(R,B);
 if(tl.x>=pad&&tl.y>=pad&&br.x<=w-pad&&br.y<=h-pad)return;
 const fit=Math.min((w-pad*2)/Math.max(1,R-L),(h-pad*2)/Math.max(1,B-T));
 const scale=zoomClamp(Math.max(.65,Math.min(mapCamera.scale<.65?1:mapCamera.scale,fit))); // 글자가 읽히는 크기 아래로는 줄이지 않음
 const cx=(L+R)/2,cy=(T+B)/2;
 glideCamera(scale,-(cx-w/2)*scale,-(cy-h/2)*scale);
}
function glideCamera(scale,x,y){
 const cam=el('mapCamera');cam.classList.add('is-gliding');
 mapCamera.scale=scale;mapCamera.x=x;mapCamera.y=y;applyMapCamera();
 clearTimeout(glideCamera.timer);glideCamera.timer=setTimeout(()=>cam.classList.remove('is-gliding'),380);
}
// 전체 지도: 과목과 주제(2단계)까지만 펼쳐서 한 화면에 읽히게 합니다. 223개를 모두 펼치면 글자가 보이지 않습니다.
function expandAllMindmap(){expandedConcepts.clear();expandedConcepts.add(root);for(const n of children(root))expandedConcepts.add(n.id);focus=root;renderMap();renderDetail();fitMapToContent()}
/* ───────── 오른쪽 패널: 개념 정리 ───────── */
const SVG_NS='http://www.w3.org/2000/svg';
const ICONS={
 edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
 up:'<path d="m9 14-5-5 5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
 book:'<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2Z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7Z"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 bulb:'<path d="M9 18h6m-5 3h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
 pin:'<path d="M12 17v5"/><path d="M9 10.8V5h6v5.8l2 3.2H7Z"/><path d="M8 2h8"/>',
 spark:'<path d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8"/>',
 list:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
 check:'<path d="M20 6 9 17l-5-5"/>',
 chev:'<path d="m9 6 6 6-6 6"/>',
 arrow:'<path d="M7 17 17 7M8 7h9v9"/>',
 link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
 tree:'<path d="M5 3v12a3 3 0 0 0 3 3h11"/><path d="M5 9h8a3 3 0 0 1 3 3"/>',
 star:'<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
 quiz:'<path d="M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14"/><path d="M12 18h.01"/><circle cx="12" cy="12" r="10"/>'
};
function icon(name){const s=document.createElementNS(SVG_NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','icon');s.innerHTML=ICONS[name]||'';return s}
function make(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!=null)e.textContent=text;return e}
function iconButton(name,label,onClick){const b=make('button','icon-btn');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(icon(name));b.onclick=onClick;return b}
function makeSection(title,iconName,content,variant){
 if(!content)return null;
 const sec=make('section','detail-section');
 const h=make('h3','section-heading');h.append(icon(iconName),title);sec.append(h);
 if(variant==='callout'){const box=make('div','callout');box.append(icon('bulb'),make('p','section-copy',content));sec.append(box)}
 else if(variant==='memory')sec.append(make('p','memory-line',content));
 else sec.append(make('p','section-copy',content));
 return sec;
}
function optionMark(q,i){return q.options.length===4?String(i+1):'가나다라마바사'[i]}
function renderQuestions(list){
 if(!list.length)return null;
 const sec=make('section','detail-section');
 const box=make('details','quiz');
 const sum=make('summary');sum.append(icon('quiz'),'기출 문제로 확인하기',make('span','count',list.length+'문제'),icon('chev'));
 sum.lastChild.classList.add('chev');
 const ol=make('ol','quiz-list');
 for(const q of list){
  const li=make('li','quiz-item');
  const head=make('p','quiz-head',q.round+'회 '+(q.no?q.no+'번':(q.label||'')));
  if(q.answer){const a=make('span','answer');a.append('· 정답 '+optionMark(q,q.answer-1));head.append(a)}
  li.append(head);
  if(q.options?.length){
   const opts=make('ol','quiz-options');
   q.options.forEach((t,i)=>{
    const o=make('li',q.answer===i+1?'is-answer':'');
    o.append(make('span','num',optionMark(q,i)),make('span','',t));
    if(q.answer===i+1)o.append(make('span','visually-hidden',' (정답)'));
    opts.append(o);
   });
   li.append(opts);
  }
  if(q.note)li.append(make('p','quiz-note',q.note));
  ol.append(li);
 }
 box.append(sum,ol);sec.append(box);
 return sec;
}
function conceptChips(title,iconName,items,extra){
 if(!items.length&&!extra)return null;
 const sec=make('section','detail-section');
 const h=make('h3','section-heading');h.append(icon(iconName),title);sec.append(h);
 const row=make('div','chip-list');
 for(const item of items){const c=make('button','chip');c.type='button';c.append(item.title,icon('arrow'));c.onclick=()=>navigate(item.id);row.append(c)}
 if(extra)row.append(extra);
 sec.append(row);return sec;
}
function roundsOf(n){
 const set=new Set(n.rounds||[]);for(const q of questionsByNode.get(n.id)||[])set.add(q.round);
 return [...set].sort((a,b)=>a-b);
}
function renderDetail(){
 const n=byId(focus)||byId(root);
 window.dispatchEvent(new CustomEvent('atlas:concept',{detail:{id:n.id,title:n.title}}));
 const detail=el('detail');
 const head=el('detailHeader');head.replaceChildren();

 const top=make('div','panel-top');
 const belonging=course(n);
 const subject=(n.id===root||!belonging||belonging.id===root)?null:belonging;
 const tag=make('span','tag',subject?subject.title:'ADsP 전체');tag.dataset.color=subject?.color||'root';
 const controls=make('div','panel-buttons');
 const parent=byId(n.parent);
 if(parent)controls.append(iconButton('up','상위 개념으로: '+parent.title,()=>navigate(parent.id)));
 controls.append(iconButton('edit','이 개념 고치기',()=>openEditor('edit',n.id)));
 top.append(tag,controls);

 const title=make('h2','detail-title',n.title);
 head.append(top,title);
 if(n.short)head.append(make('p','detail-intro',n.short));
 const meta=make('p','detail-meta');
 const kids=children(n.id);
 if(n.priority){const s=make('span');s.append(icon('star'),'중요도 '+n.priority.length+'/3');meta.append(s)}
 const rounds=roundsOf(n);
 if(rounds.length){const s=make('span');s.append(icon('target'),'기출 '+rounds.join('·')+'회');meta.append(s)}
 if(kids.length){const s=make('span');s.append(icon('tree'),'하위 개념 '+kids.length+'개');meta.append(s)}
 head.append(meta);

 const scroll=el('detailScroll');scroll.replaceChildren();
 const detailText=(n.detail||'').trim();
 const sections=[
  makeSection('개념 설명','book',detailText&&detailText!==(n.short||'').trim()?detailText:''),
  makeSection('왜 알아야 하나요','spark',n.purpose),
  makeSection('시험 포인트','pin',n.exam,'callout'),
  makeSection('한 줄 암기','bulb',n.memory,'memory'),
  makeSection('이렇게 쓰여요','target',n.example),
  makeSection('선택지 판단 연습','list',n.optionNotes),
  renderQuestions(questionsByNode.get(n.id)||[])
 ].filter(Boolean);
 if(!sections.length&&!n.short){
  const empty=make('p','detail-empty','아직 설명이 없어요. 오른쪽 위 연필 버튼을 눌러 이 개념을 정리해 보세요.');
  scroll.append(empty);
 }
 sections.forEach(s=>scroll.append(s));

 const linkButton=make('button','soft-btn');linkButton.type='button';linkButton.append(icon('link'),'다른 개념과 연결');linkButton.onclick=()=>openSearch('link');
 const related=links.filter(l=>l.a===n.id||l.b===n.id).map(l=>byId(l.a===n.id?l.b:l.a)).filter(Boolean);
 [conceptChips('하위 개념','tree',kids),conceptChips('함께 보면 좋은 개념','link',related,linkButton)].filter(Boolean).forEach(s=>scroll.append(s));
 scroll.scrollTop=0;
}
/* 패널 보기 전환: 개념 정리 ↔ PDF */
const VIEW_KEY='adsp-atlas-panel-view-v1';
function setPanelView(view,save=true){
 const detail=el('detail');detail.dataset.view=view;
 const tabs={notes:el('tabNotes'),pdf:el('tabPdf')};
 for(const [k,t] of Object.entries(tabs)){t.setAttribute('aria-selected',String(k===view));t.tabIndex=k===view?0:-1}
 if(save){try{localStorage.setItem(VIEW_KEY,view)}catch(_){}}
 window.dispatchEvent(new CustomEvent('atlas:view',{detail:view}));
}
function initPanelTabs(){
 let saved='notes';try{saved=localStorage.getItem(VIEW_KEY)==='pdf'?'pdf':'notes'}catch(_){}
 setPanelView(saved,false);
 el('tabNotes').onclick=()=>setPanelView('notes');
 el('tabPdf').onclick=()=>setPanelView('pdf');
 el('tabNotes').parentElement.addEventListener('keydown',e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  const next=el('detail').dataset.view==='notes'?'pdf':'notes';setPanelView(next);
  el(next==='pdf'?'tabPdf':'tabNotes').focus();e.preventDefault();
 });
 el('panelCloseBtn').onclick=()=>{panelOpen=false;el('detail').classList.remove('mobile-open');el('mobilePanelBtn').focus()};
 window.addEventListener('atlas:pdf-location',()=>{if(el('detail').dataset.view!=='pdf')setPanelView('pdf')});
}

function navigate(id){
 if(!byId(id))return;
 focus=id;
 for(const a of ancestors(id))expandedConcepts.add(a.id);
 renderMap();renderDetail();
 revealBranch(id);
}
function redraw(){renderMap();applyMapCamera()}
function initMapCamera(){
 const area=el('mapArea');
 area.addEventListener('wheel',e=>{
  e.preventDefault();
  const mul=e.deltaMode===1?16:e.deltaMode===2?area.clientHeight:1;
  const d=Math.max(-180,Math.min(180,e.deltaY*mul));
  const delta=d===0?0:Math.sign(d)*Math.min(.05,Math.max(.002,Math.abs(d)*.0005));
  zoomMapAt(mapCamera.scale-delta,e.clientX,e.clientY);
 },{passive:false,capture:true});
 function zoomBy(delta){
  const bounds=area.getBoundingClientRect();
  zoomMapAt(Math.round((mapCamera.scale+delta)*100)/100,bounds.left+bounds.width/2,bounds.top+bounds.height/2);
 }
 el('zoomInBtn').onclick=()=>zoomBy(.05);
 el('zoomOutBtn').onclick=()=>zoomBy(-.05);
 el('zoomResetBtn').onclick=fitMapToContent;
 el('zoomMinBtn').onclick=()=>{const bounds=area.getBoundingClientRect();zoomMapAt(MAP_ZOOM_MIN,bounds.left+bounds.width/2,bounds.top+bounds.height/2)};
 area.addEventListener('pointerdown',e=>{
  if(mapPointer||e.button!==0||e.target.closest('button,a,input,textarea,select,.map-controls,.legend'))return;
  mapPointer={id:e.pointerId,x:e.clientX,y:e.clientY};
  area.setPointerCapture(e.pointerId);area.classList.add('is-panning');e.preventDefault();
 });
 area.addEventListener('pointermove',e=>{
  if(!mapPointer||e.pointerId!==mapPointer.id)return;
  mapCamera.x+=e.clientX-mapPointer.x;mapCamera.y+=e.clientY-mapPointer.y;
  mapPointer.x=e.clientX;mapPointer.y=e.clientY;applyMapCamera();
 });
 const release=e=>{
  if(!mapPointer||e.pointerId!==mapPointer.id)return;
  mapPointer=null;area.classList.remove('is-panning');
  if(area.hasPointerCapture(e.pointerId))area.releasePointerCapture(e.pointerId);
 };
 area.addEventListener('pointerup',release);
 area.addEventListener('pointercancel',release);
 area.addEventListener('lostpointercapture',e=>{if(mapPointer?.id===e.pointerId){mapPointer=null;area.classList.remove('is-panning')}});
}
const PANEL_WIDTH_KEY='adsp-atlas-study-ratio-v2';
let studyFraction=.35;
function setStudyWidth(fraction,saveIt=false){
 const workspace=document.querySelector('.workspace');const grip=el('panelResizer');
 const width=workspace.clientWidth;
 if(width<=830)return;
 const minWidth=350,maxWidth=Math.max(minWidth,width-340);
 const pixels=Math.round(Math.max(minWidth,Math.min(maxWidth,fraction*width))); // 정수 픽셀: PDF 글자가 흐려지지 않게
 studyFraction=pixels/width;
 workspace.style.setProperty('--study-width',pixels+'px');
 grip.setAttribute('aria-valuenow',String(Math.round(studyFraction*100)));
 if(saveIt){try{localStorage.setItem(PANEL_WIDTH_KEY,String(studyFraction))}catch(_){}}
}
function initPanelResizer(){
 const grip=el('panelResizer'),workspace=document.querySelector('.workspace');
 try{const val=Number(localStorage.getItem(PANEL_WIDTH_KEY));if(val>=.2&&val<=.8)studyFraction=val}catch(_){}
 setStudyWidth(studyFraction);
 let drag=null;
 grip.addEventListener('pointerdown',e=>{
  if(e.button!==0||workspace.clientWidth<=830)return;
  drag=e.pointerId;grip.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing-study-panel');e.preventDefault();
 });
 grip.addEventListener('pointermove',e=>{
  if(drag!==e.pointerId)return;
  const bounds=workspace.getBoundingClientRect();
  setStudyWidth((bounds.right-e.clientX)/bounds.width,true);
 });
 const stop=e=>{
  if(drag!==e.pointerId)return;drag=null;
  document.body.classList.remove('resizing-study-panel');
  if(grip.hasPointerCapture(e.pointerId))grip.releasePointerCapture(e.pointerId);
 };
 grip.addEventListener('pointerup',stop);grip.addEventListener('pointercancel',stop);
 grip.addEventListener('lostpointercapture',e=>{if(drag===e.pointerId){drag=null;document.body.classList.remove('resizing-study-panel')}});
 grip.addEventListener('dblclick',()=>setStudyWidth(.35,true));
 grip.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  if(e.key==='Home')setStudyWidth(.20,true);
  else if(e.key==='End')setStudyWidth(.75,true);
  else setStudyWidth(studyFraction+(e.key==='ArrowLeft'?.025:-.025),true);
 });
 window.addEventListener('resize',()=>setStudyWidth(studyFraction));
}
function closeModal(){el('modal').classList.add('hidden');el('modal').replaceChildren();modalMode=''}
function showModal(){el('modal').classList.remove('hidden')}
function mountDialog(title,desc){const overlay=el('modal');overlay.replaceChildren();const d=document.createElement('div');d.className='dialog';const h=document.createElement('div');h.className='dialog-head';const titleBox=document.createElement('div');titleBox.innerHTML=`<div class="dialog-title">${escape(title)}</div><div class="dialog-desc">${escape(desc)}</div>`;const close=document.createElement('button');close.className='icon-btn';close.textContent='×';close.setAttribute('aria-label','닫기');close.onclick=closeModal;h.append(titleBox,close);const body=document.createElement('div');body.className='dialog-body';const actions=document.createElement('div');actions.className='dialog-actions';d.append(h,body,actions);overlay.append(d);showModal();return {body,actions,d}}
function inputField(label,value='',area=false,rows=2,max=1200){const wrap=document.createElement('div');wrap.className='field';const l=document.createElement('label');l.textContent=label;const control=document.createElement(area?'textarea':'input');if(area){control.rows=rows}else control.type='text';control.value=value||'';control.maxLength=max;wrap.append(l,control);return {wrap,control}}
function editPalette(container,current){editColor=current;const p=document.createElement('div');p.className='palette';Object.entries(COLORS).filter(([key])=>key!=='root').forEach(([key,color])=>{const b=document.createElement('button');b.type='button';b.style.background=color;b.title=key;b.setAttribute('aria-label',`${key} 색상`);if(editColor===key)b.classList.add('selected');b.onclick=()=>{editColor=key;p.querySelectorAll('button').forEach(x=>x.classList.remove('selected'));b.classList.add('selected')};p.append(b)});container.append(p)}
function openEditor(mode,id){modalMode=mode;const n=mode==='edit'?byId(id):null;const current=byId(focus);const d=mountDialog(mode==='edit'?'개념 수정':'새 개념 추가',mode==='edit'?'기존 설명을 자유롭게 수정할 수 있습니다.':`「${current.title}」의 하위 개념으로 연결됩니다.`);const title=inputField('개념 이름 *',n?.title, false,1,55),icon=inputField('아이콘 · 이모지나 기호',n?.icon||'✦',false,1,8),short=inputField('한눈에 보는 개념 · 짧은 설명',n?.short,true,2,280),detail=inputField('개념 설명 · 쉬운 말로 작성',n?.detail,true,3,3000),example=inputField('실제 사례',n?.example,true,2,1800),exam=inputField('시험 포인트',n?.exam,true,2,1800),memory=inputField('한 줄 암기',n?.memory,true,2,500);const group=document.createElement('div');group.className='form-grid';group.append(title.wrap,icon.wrap);d.body.append(group,short.wrap,detail.wrap,example.wrap,exam.wrap,memory.wrap);const colorField=document.createElement('div');colorField.className='field';colorField.innerHTML='<label>개념 색상</label>';editPalette(colorField,n?.color||current.color);d.body.append(colorField);const cancel=document.createElement('button');cancel.textContent='취소';cancel.onclick=closeModal;d.actions.append(cancel);if(mode==='edit'&&n&&!n.builtIn&&n.id!==root){const del=document.createElement('button');del.textContent='삭제';del.className='danger';del.onclick=()=>{if(!confirm(`「${n.title}」와 그 하위 개념을 모두 삭제할까요? 이 작업은 되돌릴 수 없습니다.`))return;const ids=new Set([n.id]);let hasNew=true;while(hasNew){hasNew=false;nodes.forEach(node=>{if(ids.has(node.parent)&&!ids.has(node.id)){ids.add(node.id);hasNew=true}})}nodes=nodes.filter(node=>!ids.has(node.id));links=links.filter(l=>!ids.has(l.a)&&!ids.has(l.b));const parent=n.parent;save();closeModal();focus=parent;renderMap();renderDetail();toast('개념을 삭제했습니다.')};d.actions.prepend(del)}
 const submit=document.createElement('button');submit.className='primary';submit.textContent=mode==='edit'?'수정 저장':'개념 추가';submit.onclick=()=>{const name=title.control.value.trim();if(!name){title.control.focus();toast('개념 이름을 입력해 주세요.');return}if(mode==='add'&&nodes.length>1200){toast('개념이 너무 많습니다.');return}const values={title:name,icon:icon.control.value.trim()||'✦',short:short.control.value.trim(),detail:detail.control.value.trim(),example:example.control.value.trim(),exam:exam.control.value.trim(),memory:memory.control.value.trim(),color:editColor,priority:'★★'};if(mode==='edit'){Object.assign(n,values)}else{const newId='u'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);nodes.push({id:newId,parent:focus,...values,builtIn:false});expandedConcepts.add(focus);}save();closeModal();renderMap();renderDetail();toast(mode==='edit'?'개념을 수정했습니다.':'새 개념을 연결했습니다.');};d.actions.append(submit);setTimeout(()=>title.control.focus(),60)}
function openSearch(mode='navigate'){
 searchMode=mode;modalMode='search';
 const current=byId(focus);
 const d=mountDialog(mode==='link'?'개념 연결하기':'개념 검색',mode==='link'?`「${current.title}」와 연결할 개념을 찾아 선택하세요.`:'마인드맵 카드와 PDF 개념서의 전체 목차에서 검색합니다.');
 const bar=document.createElement('div');bar.className='search-bar';
 const mag=document.createElement('span');mag.textContent='⌕';
 const inp=document.createElement('input');inp.type='search';inp.placeholder='예: 결측값, KDD, t통계량, 군집';
 bar.append(mag,inp);d.body.append(bar);
 const results=document.createElement('div');results.className='search-results';d.body.append(results);d.actions.style.display='none';
 let pdfConcepts=[],pdfIndexState=mode==='link'?'not-needed':'loading';
 const PDF_SEARCH_KEYWORDS={
  '04-05':'귀무가설 대립가설 영가설 H0 H1 가설 검정 hypothesis null alternative',
  '04-06':'pvalue p-value p value p값 유의확률 유의 수준 significance alpha 알파 1종오류 2종오류',
  '04-08':'t-test t검정 t통계량 학생t검정 독립표본 대응표본 단일표본',
  '03-08':'결측 결측값 missing value missing data NA NULL NaN',
  '03-09':'결측값대체 결측치대체 결측값처리 평균대체 중앙값대체 단순대치 다중대치 완전사례분석 imputation',
  '03-03':'벡터 matrix 행렬 array 배열',
  '05-11':'support vector machine SVM 서포트벡터머신',
  '05-27':'kmeans k-means k평균 군집',
  '06-03':'precision 정밀도 양성예측도',
  '06-04':'recall 재현율 민감도 sensitivity',
  '06-02':'accuracy 정확도 오분류율 error rate'
 };
 const normSearch=t=>String(t||'').toLocaleLowerCase().replace(/[\\s·•()（）_\\-–—.]+/g,'');
 function matchesPdfConcept(c,q){
  const key=normSearch(q);
  return normSearch(c.title).includes(key)||normSearch(c.code).includes(key)||normSearch(PDF_SEARCH_KEYWORDS[c.code]||'').includes(key);
 }
 function addResult(title,description,iconText,action){
  const bt=document.createElement('button');bt.type='button';bt.className='search-item';
  const ico=document.createElement('div');ico.className='sicon';ico.textContent=iconText;
  const v=document.createElement('div');const tt=document.createElement('div');tt.className='s-title';tt.textContent=title;
  const path=document.createElement('div');path.className='s-path';path.textContent=description;
  v.append(tt,path);bt.append(ico,v);bt.onclick=()=>{action();closeModal()};results.append(bt);
 }
 function update(){
  if(!d.body.isConnected)return;
  results.replaceChildren();const q=inp.value.trim().toLocaleLowerCase();
  const filtered=nodes.filter(n=>(mode!=='link'||n.id!==focus)&&(n.title.toLocaleLowerCase().includes(q)||n.short.toLocaleLowerCase().includes(q))).slice(0,35);
  filtered.forEach(item=>addResult(item.title,ancestors(item.id).slice(1,-1).map(n=>n.title).join(' › ')||'마인드맵','◉',()=>{
   if(mode==='link'){
    if(!links.some(l=>(l.a===focus&&l.b===item.id)||(l.b===focus&&l.a===item.id))){links.push({a:focus,b:item.id});save();renderDetail();toast('두 개념을 연결했습니다.')}else toast('이미 연결된 개념입니다.')
   }else navigate(item.id);
  }));
  if(mode!=='link'&&q){
    const pdfMatches=pdfConcepts.filter(c=>matchesPdfConcept(c,q)).slice(0,35);
   pdfMatches.forEach(item=>addResult(item.title,`PDF 개념서 · ${item.page}페이지 · ${item.code}`,'PDF',()=>window.dispatchEvent(new CustomEvent('atlas:pdf-location',{detail:{title:item.title,page:item.page,y:item.y}}))));
  }
  if(!results.childElementCount){
   const empty=document.createElement('div');empty.className='empty-search';
   empty.textContent=pdfIndexState==='loading'&&mode!=='link'?'PDF 목차를 불러오는 중…':pdfIndexState==='error'&&mode!=='link'?'PDF 목차를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.':'검색 결과가 없습니다.';
   results.append(empty);
  }
 }
 inp.addEventListener('input',update);update();setTimeout(()=>inp.focus(),35);
 if(mode!=='link'){
  fetch('assets/pdf-index.json?v=20261023-search9').then(response=>{if(!response.ok)throw new Error('PDF 목차 요청 실패');return response.json()}).then(data=>{
   pdfConcepts=Array.isArray(data.concepts)?data.concepts.filter(x=>typeof x.title==='string'&&Number.isFinite(x.page)&&Number.isFinite(x.y)):[];
   pdfIndexState='loaded';update();
  }).catch(err=>{pdfIndexState='error';console.warn('PDF 목차 검색 불가',err);update()});
 }
}
function download(name,content,type){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function openData(){modalMode='data';const d=mountDialog('내 학습 데이터','학습 내용을 JSON으로 백업하거나 불러올 수 있습니다. 클라우드 연결 시 다른 기기와 자동 동기화됩니다.');const helper=document.createElement('div');helper.className='helper';helper.textContent='수정 내용은 이 브라우저에 먼저 저장되고, 클라우드 연결 시 자동 동기화됩니다. 무료 플랜에는 자동 백업이 없으니 JSON 파일도 보관하세요.';d.body.append(helper);const box=document.createElement('div');box.className='toolrow';box.style.marginTop='20px';const exportBtn=document.createElement('button');exportBtn.textContent='↓ JSON 백업 저장';exportBtn.onclick=()=>{download('ADsP_ATLAS_학습데이터.json',JSON.stringify({version:1,exportedAt:new Date().toISOString(),nodes,links},null,2),'application/json;charset=utf-8');toast('학습 데이터를 내보냈습니다.')};const importBtn=document.createElement('button');importBtn.textContent='↑ JSON 불러오기';const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.style.display='none';importBtn.onclick=()=>file.click();file.onchange=()=>{const f=file.files?.[0];if(!f)return;if(f.size>4*1024*1024){toast('4MB 이하 JSON을 선택해 주세요.');return}const reader=new FileReader();reader.onload=()=>{try{const parsed=JSON.parse(String(reader.result));if(!Array.isArray(parsed.nodes)||!Array.isArray(parsed.links)||!parsed.nodes.some(n=>n.id===root)||parsed.nodes.length>1500||parsed.nodes.some(n=>typeof n.id!=='string'||typeof n.title!=='string'||!n.id||n.title.length>100))throw Error('format');if(!confirm('현재 학습 데이터를 불러온 내용으로 바꿀까요? 먼저 JSON으로 백업하면 안전합니다.'))return;const set=new Set(parsed.nodes.map(n=>n.id));if(set.size!==parsed.nodes.length)throw Error('duplicates');nodes=parsed.nodes.map(n=>({...n,title:n.title.slice(0,100),short:String(n.short||'').slice(0,3000),detail:String(n.detail||'').slice(0,6000),example:String(n.example||'').slice(0,4000),exam:String(n.exam||'').slice(0,4000),memory:String(n.memory||'').slice(0,1200),icon:String(n.icon||'✦').slice(0,16),color:COLORS[n.color]?n.color:'root'}));links=parsed.links.filter(l=>set.has(l.a)&&set.has(l.b)&&l.a!==l.b);focus=root;save();closeModal();renderMap();renderDetail();toast('학습 데이터를 불러왔습니다.')}catch(e){toast('올바른 ADsP ATLAS JSON 파일이 아닙니다.')}};reader.readAsText(f,'utf-8')};box.append(exportBtn,importBtn,file);d.body.append(box);const sep=document.createElement('div');sep.style.cssText='border-top:1px solid rgba(255,255,255,.1);margin:24px 0';d.body.append(sep);const hint=document.createElement('div');hint.className='helper';hint.textContent='초기 교재로 되돌리면 직접 추가한 개념과 수정 내역이 모두 사라집니다. 이전 상태를 유지하려면 반드시 백업하세요.';d.body.append(hint);const reset=document.createElement('button');reset.className='soft-btn';reset.style.cssText='margin-top:12px;color:#ffafb1;border-color:rgba(255,160,160,.34)';reset.textContent='초기 교재로 되돌리기';reset.onclick=()=>{if(!confirm('기존 학습 데이터를 모두 초기화할까요? 이 작업은 되돌릴 수 없습니다.'))return;nodes=structuredClone(defaultNodes);links=structuredClone(defaultLinks);focus=root;save();closeModal();renderMap();renderDetail();toast('기본 교재로 초기화했습니다.')};d.body.append(reset);const close=document.createElement('button');close.textContent='닫기';close.onclick=closeModal;d.actions.append(close)}

// ---- Supabase cloud sync. One private row per signed-in user, guarded by RLS. ----
const CLOUD_CONFIG='adsp-atlas-cloud-config-v1',CLOUD_DIRTY='adsp-atlas-cloud-dirty-v1',CLOUD_OWNER='adsp-atlas-cloud-owner-v1';
let cloudConfig=null,cloudClient=null,cloudUser=null,cloudReady=false,cloudDirty=false,cloudRevision=null;
let cloudTimer=null,cloudBusy=false,cloudInitPromise=null,cloudConflictPending=false;
function cloudState(text,kind='offline'){
 const btn=el('cloudBtn');btn.dataset.kind=kind;el('cloudStatus').textContent=text;btn.title='동기화: '+text;
 const foot=document.querySelector('.footer-hint');if(foot)foot.textContent=cloudConfig?(kind==='online'?'이 PC와 클라우드에 저장됩니다.':kind==='warning'?'현재 PC에는 저장됨 · 클라우드 상태 확인 필요':'이 PC에 먼저 저장하고, 연결되면 동기화합니다.'):'개념은 이 PC에 먼저 저장됩니다. 클라우드는 상단에서 연결하세요.';
}
function cloudLocalLooksEdited(){
 // 기본 카드를 고치거나, 직접 카드·연결을 만든 적이 있으면 "편집됨"으로 봅니다.
 try{
  const raw=localStorage.getItem(STORAGE);if(!raw)return false;const obj=JSON.parse(raw);
  const defaults=new Map(defaultNodes.map(n=>[n.id,n])),defaultKeys=new Set(defaultLinks.map(l=>[l.a,l.b].sort().join('|')));
  return obj.nodes.some(n=>!defaults.has(n.id)||!isUntouched(n,defaults.get(n.id)))||obj.links.some(l=>!defaultKeys.has([l.a,l.b].sort().join('|')));
 }catch(e){return false}
}
function currentSnapshot(){return {nodes:structuredClone(nodes),links:structuredClone(links)}}
function markClean(){cloudDirty=false;localStorage.removeItem(CLOUD_DIRTY)}
function applyCloud(doc){
 if(!doc||!Array.isArray(doc.nodes)||!Array.isArray(doc.links)||!doc.nodes.some(n=>n.id===root)||doc.nodes.length>1500)throw new Error('클라우드 데이터 형식이 올바르지 않습니다.');
 nodes=doc.nodes;links=doc.links;mergeDefaults();focus=byId(focus)?focus:root;persistLocal(false);markClean();renderMap();renderDetail();
}
async function cloudSDK(){
 if(window.supabase?.createClient)return window.supabase;
 if(!cloudInitPromise){cloudInitPromise=new Promise((resolve,reject)=>{const tag=document.createElement('script');tag.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';tag.onload=()=>window.supabase?.createClient?resolve(window.supabase):reject(Error('Supabase 라이브러리를 불러오지 못했습니다.'));tag.onerror=()=>reject(Error('인터넷 또는 CDN 연결을 확인하세요.'));document.head.append(tag)}).catch(e=>{cloudInitPromise=null;throw e})}
 return cloudInitPromise;
}
function validCloudConfig(o){try{const u=new URL(o.url);return u.protocol==='https:'&&/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(o.url)&&/^(sb_publishable_|eyJ)/.test(o.key)}catch(e){return false}}
function readCloudConfig(){try{const item=localStorage.getItem(CLOUD_CONFIG);return item?JSON.parse(item):{url:'https://mrljhjtcydjugiirmxxe.supabase.co',key:'sb_publishable_oqKw5IeOYCTS3h2WyYKiJw_6tn6-eer'}}catch(e){return {url:'https://mrljhjtcydjugiirmxxe.supabase.co',key:'sb_publishable_oqKw5IeOYCTS3h2WyYKiJw_6tn6-eer'}}}
async function cloudInit(){
 cloudConfig=readCloudConfig();cloudDirty=localStorage.getItem(CLOUD_DIRTY)==='1';
 if(!cloudConfig){cloudState('클라우드 설정');return}
 if(!validCloudConfig(cloudConfig)){cloudState('설정 확인 필요','warning');return}
 cloudState('연결 확인 중','busy');
 try{
  const sdk=await cloudSDK();
  cloudClient=sdk.createClient(cloudConfig.url,cloudConfig.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},global:{headers:{'X-Client-Info':'adsp-atlas/2'}}});
  cloudClient.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'||event==='SIGNED_OUT'){setTimeout(()=>onCloudAuth(session?.user||null),0)}});
  const {data,error}=await cloudClient.auth.getSession();if(error)throw error;
  await onCloudAuth(data.session?.user||null);
 }catch(e){cloudState('연결 실패 · 다시 시도','warning');console.warn('Supabase initialization failed',e)}
}
async function onCloudAuth(user){
 if(!user){cloudUser=null;cloudReady=false;cloudRevision=null;cloudState('이메일 인증 필요','warning');return}
 if(cloudUser?.id===user.id&&cloudReady)return;
 cloudUser=user;cloudReady=false;cloudRevision=null;
 const owner=localStorage.getItem(CLOUD_OWNER);
 if(owner&&owner!==user.id){nodes=structuredClone(defaultNodes);links=structuredClone(defaultLinks);focus=root;markClean();persistLocal(false);renderMap();renderDetail()}
 localStorage.setItem(CLOUD_OWNER,user.id);
 cloudState('학습 내용 불러오는 중','busy');await cloudPull(true);
}
async function cloudPull(initial=false){
 if(!cloudClient||!cloudUser||cloudBusy)return;
 cloudBusy=true;
 try{
  const {data,error}=await cloudClient.from('atlas_documents').select('payload,revision').eq('user_id',cloudUser.id).maybeSingle();
  if(error)throw error;
  if(!cloudUser){return}
  const serverRev=data?.revision??null;
  if(initial){
    cloudRevision=serverRev;
    if(data&&cloudDirty){cloudBusy=false;cloudConflict(data.payload,serverRev);return}
    if(data){applyCloud(data.payload);cloudReady=true;cloudState('자동 동기화 완료','online');}
    else {cloudReady=true;cloudState('최초 업로드 중','busy');if(!cloudDirty){cloudDirty=true;localStorage.setItem(CLOUD_DIRTY,'1')}cloudBusy=false;await cloudPush();return}
  }else if(data&&serverRev!==cloudRevision){
    if(cloudDirty){cloudBusy=false;cloudConflict(data.payload,serverRev);return}
    cloudRevision=serverRev;applyCloud(data.payload);cloudState('다른 기기 변경 반영','online');
  }else if(!cloudDirty){cloudState('자동 동기화 완료','online')}
 }catch(e){console.warn('Cloud read failed',e);cloudState('PC에 저장됨 · 동기화 오류','warning')}
 finally{cloudBusy=false}
}
function cloudConflict(remoteDoc,remoteRev){
 cloudReady=false;cloudConflictPending=true;cloudState('저장 내용 선택 필요','warning');
 const d=mountDialog('어느 학습 내용을 사용할까요?','이 PC의 수정 내용과 클라우드 내용이 모두 있습니다. 자동으로 덮어쓰지 않았습니다.');
 const hint=document.createElement('div');hint.className='cloud-note';hint.textContent='먼저 JSON 백업을 권장합니다. 집·강의실에서 동시에 수정했다면 한쪽을 선택하면 다른 쪽 변경사항이 덮어써질 수 있습니다.';d.body.append(hint);
 const actions=document.createElement('div');actions.className='cloud-actions';
 const backup=document.createElement('button');backup.textContent='① 현재 PC JSON 백업';backup.onclick=()=>{download('ADsP_ATLAS_충돌전_백업.json',JSON.stringify({nodes,links,exportedAt:new Date().toISOString()},null,2),'application/json');toast('현재 PC 학습 내용을 백업했습니다.')};
 const take=document.createElement('button');take.textContent='② 클라우드 내용 불러오기';take.onclick=()=>{try{applyCloud(remoteDoc);cloudRevision=remoteRev;cloudReady=true;cloudConflictPending=false;closeModal();cloudState('클라우드 내용 적용','online')}catch(e){toast(e.message)}};
 const push=document.createElement('button');push.className='primary';push.textContent='③ 현재 PC 내용을 업로드';push.onclick=async()=>{if(!confirm('클라우드의 기존 내용을 이 PC 내용으로 교체하시겠습니까? 다른 기기의 미반영 수정 내용이 사라질 수 있습니다.'))return;cloudRevision=remoteRev;cloudReady=true;cloudConflictPending=false;closeModal();await cloudPush()};
 actions.append(backup,take,push);d.body.append(actions);d.actions.style.display='none';
}
function scheduleCloudSave(){
 clearTimeout(cloudTimer);
 if(!cloudConfig)return;
 if(!cloudClient||!cloudUser||!cloudReady){cloudState('이 PC에 저장 · 연결 대기','warning');return}
 cloudState('클라우드 저장 대기','busy');cloudTimer=setTimeout(()=>{cloudPush()},650);
}
async function cloudPush(){
 if(!cloudReady||!cloudClient||!cloudUser||cloudBusy||!cloudDirty)return;
 cloudBusy=true;const snap=currentSnapshot();const before=JSON.stringify(snap);const rev=cloudRevision;
 cloudState('클라우드 저장 중','busy');
 try{
  let data,error;
  if(rev===null){({data,error}=await cloudClient.from('atlas_documents').insert({user_id:cloudUser.id,payload:snap,revision:1}).select('revision').single());}
  else {({data,error}=await cloudClient.from('atlas_documents').update({payload:snap,revision:Number(rev)+1}).eq('user_id',cloudUser.id).eq('revision',rev).select('revision').maybeSingle());}
  if(error)throw error;
  if(!data){cloudReady=false;cloudState('다른 기기 변경 감지','warning');cloudBusy=false;await cloudPull(true);return}
  cloudRevision=data.revision;
  if(JSON.stringify(currentSnapshot())===before){markClean();cloudState('자동 동기화 완료','online')}
  else {cloudState('후속 변경 저장 중','busy');cloudBusy=false;scheduleCloudSave()}
 }catch(e){console.warn('Cloud save failed',e);cloudState('PC에 저장됨 · 동기화 실패','warning')}
 finally{cloudBusy=false}
}
async function cloudRefresh(){if(!cloudUser||!cloudReady||cloudBusy)return;if(cloudDirty){await cloudPush()}else if(el('modal').classList.contains('hidden')){await cloudPull(false)}}
function cloudRow(text,content){const d=document.createElement('div');d.className='cloud-field';const l=document.createElement('label');l.textContent=text;d.append(l,content);return d}
function cloudAction(text,fn,cls=''){const b=document.createElement('button');b.textContent=text;b.className=cls;b.onclick=fn;return b}
function openCloud(){
 if(cloudConflictPending){cloudPull(true);return}
 if(!cloudConfig||!validCloudConfig(cloudConfig)){
  const d=mountDialog('Supabase 연결 설정','처음 한 번만 프로젝트 URL과 공개 키를 설정하면 됩니다. 비밀 키(service_role)는 절대 입력하지 마세요.');
  const url=document.createElement('input');url.className='cloud-input';url.value=cloudConfig?.url||'';url.placeholder='https://xxxx.supabase.co';
  const key=document.createElement('input');key.className='cloud-input';key.value=cloudConfig?.key||'';key.placeholder='sb_publishable_... 또는 anon 공개 키';
  d.body.append(cloudRow('Project URL',url),cloudRow('Publishable key (공개 키)',key));
  const help=document.createElement('div');help.className='cloud-note';help.textContent='1. Supabase에서 무료 프로젝트 생성 → 2. 제공한 atlas_setup.sql 실행 → 3. 이 화면에 Project URL과 Publishable key 입력 → 4. 이메일 인증. GitHub Pages 배포 주소를 Authentication의 URL 설정에 등록하세요.';d.body.append(help);
  d.actions.append(cloudAction('닫기',closeModal),cloudAction('연결 저장',()=>{const cfg={url:url.value.trim().replace(/\/$/,''),key:key.value.trim()};if(!validCloudConfig(cfg)){toast('올바른 Supabase URL과 공개 키를 입력하세요.');return}if(cloudClient&&cloudUser){toast('다른 프로젝트로 바꾸려면 먼저 로그아웃하세요.');return}localStorage.setItem(CLOUD_CONFIG,JSON.stringify(cfg));closeModal();cloudClient=null;cloudInit()},'primary'));
  return;
 }
 const d=mountDialog('클라우드 동기화',cloudUser?'로그인 상태가 이 브라우저에 보존됩니다.':'처음에 이메일로 인증하면 이후 자동 로그인됩니다.');
 const status=document.createElement('div');status.className='cloud-note';status.textContent=cloudUser?`연결 계정: ${cloudUser.email||cloudUser.id}\n상태: ${el('cloudStatus').textContent}`:'이메일로 일회용 로그인 링크를 보냅니다. 링크를 이 브라우저에서 열어주세요.';status.style.whiteSpace='pre-line';d.body.append(status);
 if(!cloudUser){
  const email=document.createElement('input');email.className='cloud-input';email.type='email';email.autocomplete='email';email.placeholder='example@gmail.com';d.body.append(cloudRow('이메일 주소',email));
  const warn=document.createElement('div');warn.className='cloud-note';warn.textContent='반드시 GitHub Pages 같은 HTTPS 주소에서 사용하세요. Supabase Authentication → URL Configuration에 웹사이트 주소를 등록해야 인증 링크가 돌아옵니다.';d.body.append(warn);
  d.actions.append(cloudAction('설정 수정',()=>{localStorage.removeItem(CLOUD_CONFIG);cloudConfig=null;cloudClient=null;cloudReady=false;closeModal();openCloud()}),cloudAction('닫기',closeModal),cloudAction('인증 메일 보내기',async()=>{
    if(!email.validity.valid||!email.value.trim()){toast('이메일 주소를 확인하세요.');return}
    if(location.protocol!=='https:'&&location.hostname!=='localhost'){toast('GitHub Pages의 HTTPS 주소에서 로그인하세요.');return}
    try{if(!cloudClient){toast('연결 확인 후 다시 시도하세요.');return}const {error}=await cloudClient.auth.signInWithOtp({email:email.value.trim(),options:{emailRedirectTo:location.origin+location.pathname,shouldCreateUser:true}});if(error)throw error;toast('인증 이메일을 전송했습니다. 메일함을 확인하세요.');closeModal()}catch(e){toast('메일 전송 실패: '+e.message)}
  },'primary'));
 }else{
  const info=document.createElement('div');info.className='cloud-note';info.textContent='다른 PC에서도 같은 이메일로 로그인하면 학습 내용이 불러와집니다. 편집 중 두 기기에서 동시에 변경하지 않는 것을 권장합니다.';d.body.append(info);
  d.actions.append(cloudAction('닫기',closeModal),cloudAction('지금 동기화',async()=>{closeModal();if(!cloudReady)await cloudPull(true);else if(cloudDirty)await cloudPush();else await cloudPull(false);toast(el('cloudStatus').textContent)},'primary'),cloudAction('로그아웃',async()=>{
    if(cloudDirty&&!confirm('이 PC에 클라우드로 보내지 못한 변경사항이 있습니다. JSON 백업 후 로그아웃하세요. 계속할까요?'))return;
    const {error}=await cloudClient.auth.signOut();if(error){toast(error.message);return}closeModal();cloudUser=null;cloudReady=false;cloudRevision=null;nodes=structuredClone(defaultNodes);links=structuredClone(defaultLinks);focus=root;markClean();localStorage.removeItem(CLOUD_OWNER);persistLocal(false);renderMap();renderDetail();cloudState('이메일 인증 필요','warning');
  },'danger'));
 }
 const settings=document.createElement('div');settings.className='cloud-note';settings.style.marginTop='16px';settings.textContent='설정 변경 시 GitHub에 올리는 HTML에는 service_role 또는 secret 키를 절대로 넣지 마세요.';d.body.append(settings);
}

let toastTimer;function toast(msg){const t=el('toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2600)}
function init(){load();initMapCamera();initPanelResizer();initPanelTabs();if(!localStorage.getItem(CLOUD_OWNER)&&localStorage.getItem(CLOUD_DIRTY)!=='1'&&cloudLocalLooksEdited()){localStorage.setItem(CLOUD_DIRTY,'1')}cloudDirty=localStorage.getItem(CLOUD_DIRTY)==='1';el('cloudBtn').onclick=openCloud;el('homeBtn').onclick=expandAllMindmap;el('searchBtn').onclick=()=>openSearch();el('dataBtn').onclick=openData;el('topAddBtn').onclick=()=>openEditor('add');el('childAddBtn').onclick=()=>openEditor('add');el('mobilePanelBtn').onclick=()=>{panelOpen=!panelOpen;el('detail').classList.toggle('mobile-open',panelOpen)};el('modal').addEventListener('click',e=>{if(e.target===el('modal'))closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!el('modal').classList.contains('hidden'))closeModal();else if(panelOpen){panelOpen=false;el('detail').classList.remove('mobile-open')}else if(byId(focus)?.parent)navigate(byId(focus).parent)}if(e.key==='/'&&!(e.target instanceof HTMLInputElement)&&!(e.target instanceof HTMLTextAreaElement)&&el('modal').classList.contains('hidden')){e.preventDefault();openSearch()}});let r;const observer=new ResizeObserver(()=>{clearTimeout(r);r=setTimeout(redraw,80)});observer.observe(el('mapArea'));renderMap();renderDetail();fitMapToContent();cloudInit();document.addEventListener('visibilitychange',()=>{if(!document.hidden)cloudRefresh()});window.addEventListener('online',()=>cloudRefresh());setInterval(()=>{if(!document.hidden)cloudRefresh()},30000)};init();
})();

