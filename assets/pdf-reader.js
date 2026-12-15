/* PDF-linked reader. A real PDF must be committed at assets/ADsP.pdf.
   pdf.js is loaded from a public CDN; no API keys or user data are sent. */
(()=>{
'use strict';
const PDF_URL='assets/ADsP.pdf';
const LIB='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
const WORKER='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
const $=id=>document.getElementById(id);
const detail=$('detail');
if(!detail)return;
const shell=document.createElement('div');shell.className='pdf-shell';
shell.innerHTML='<div class="pdf-toolbar"><strong id="pdfConcept" class="visually-hidden">PDF 개념서</strong><div class="pdf-group"><button id="pdfPrev" type="button" title="이전 쪽" aria-label="이전 쪽"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><span id="pdfCount">—</span><button id="pdfNext" type="button" title="다음 쪽" aria-label="다음 쪽"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button></div><div class="pdf-group"><button id="pdfSmaller" type="button" title="축소" aria-label="축소"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button><button id="pdfLarger" type="button" title="확대" aria-label="확대"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button><button id="pdfFit" type="button" aria-pressed="false" title="한 쪽 전체가 보이게 맞추기" aria-label="쪽 전체 보기"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg></button></div><div class="pdf-group pdf-tools"><button id="pdfHighlight" type="button" aria-pressed="false" title="연필처럼 자유롭게 그리는 형광펜">형광펜</button><label class="pdf-pen-control" for="pdfPenSize"><span class="visually-hidden">형광펜 굵기</span><select id="pdfPenSize"><option value="10">얇게</option><option value="18" selected>보통</option><option value="30">굵게</option></select></label><button id="pdfEraser" type="button" aria-pressed="false" title="표시를 눌러 지우기">지우개</button><button id="pdfClear" type="button" title="이 쪽의 형광펜 모두 지우기" aria-label="이 쪽의 형광펜 모두 지우기"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg></button><a id="pdfOpen" href="'+PDF_URL+'" target="_blank" rel="noopener" title="원본 PDF 새 창으로 열기" aria-label="원본 PDF 새 창으로 열기"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div></div><div class="pdf-status" id="pdfStatus" role="status">PDF 준비 중…</div><div class="pdf-pages" id="pdfPages"></div>';
detail.append(shell);
const pages=$('pdfPages'),status=$('pdfStatus'),count=$('pdfCount');
// 쪽 크기: 기본은 한 쪽이 위아래까지 다 보이게 맞추고, '쪽 전체 보기'를 끄면 패널 너비에 맞춥니다.
let fitWholePage=true;try{fitWholePage=localStorage.getItem('adsp-atlas-pdf-fit-page')!=='0'}catch(_){}
function pageFit(page,baseWidth){
 const cs=getComputedStyle(pages),padX=parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight),padY=parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom);
 const byWidth=(pages.clientWidth-padX-2)/baseWidth;
 if(!fitWholePage)return Math.max(.2,byWidth);
 const baseHeight=page.view[3]-page.view[1];
 return Math.max(.2,Math.min(byWidth,(pages.clientHeight-padY-2)/baseHeight));
}
let pdf=null,pdfjs=null,scale=1,selected=1,token=0,concept='',cache=new Map(),loaded=false,conceptIndex=[],activeMark=null,pendingPdfLocation=null;
const HIGHLIGHT_KEY='adsp-atlas-pdf-highlights-v1';
let highlightMode='view',highlights={};
try{const saved=JSON.parse(localStorage.getItem(HIGHLIGHT_KEY)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))highlights=saved;}catch(e){console.warn('PDF marks could not be loaded',e)}
const PDF_ALIASES={"데이터의 유형":"01-02","데이터 형태":"01-03","비즈니스 가치":"01-33","빅데이터 위기":"01-27","사생활 침해":"01-27","책임 원칙 훼손":"01-27","데이터 오용":"01-27","SECI 지식경영":"01-06","공통화 S":"01-06","표출화 E":"01-06","연결화 C":"01-06","내면화 I":"01-06","과제 발굴 방식":"02-03","업무 이해":"02-18","데이터 이해":"02-18","데이터 준비":"02-18","모델링":"02-18","평가":"02-18","전개":"02-18","과제 우선순위":"02-28","우선순위 3기준":"02-27","적용 범위 3기준":"02-27","준비도 6영역":"02-30","성숙도 4단계":"02-31","데이터 거버넌스":"02-35","3대 구성요소":"01-36","표준화·관리":"01-37","R·전처리":"03-01","기초통계":"03-18","표본·모집단":"03-19","확률·분포":"03-29","회귀·분산분석":"04-10","t통계량":"04-08","시계열분석":"04-24","분해시계열 4요인":"04-24","머신러닝":"05-02","분류분석":"05-03","앙상블":"05-20","딥러닝":"05-19","모델 평가":"06-01","정밀도·재현율":"06-03","회귀분석":"04-13","상관분석":"04-12","SVM":"05-11","KNN":"05-08","K-means":"05-27","군집분석":"05-23","의사결정나무":"05-12","지지도":"05-35","신뢰도":"05-36","향상도":"05-37","혼동행렬":"06-01","배깅":"05-20","부스팅":"05-20","스태킹":"05-20","DNN":"05-19","CNN":"05-19","RNN":"05-19","정확도·오분류율":"06-02","특이도":"06-05","분산분석 ANOVA":"04-10","이동평균":"04-26","정규분포":"03-37","이항분포":"03-34","연관분석":"05-34","DBSCAN":"05-29","계층적 군집":"05-26","혼합분포·EM":"05-30"};
function info(t){status.textContent=t}

function saveHighlights(){
 try{localStorage.setItem(HIGHLIGHT_KEY,JSON.stringify(highlights));}
 catch(e){info('브라우저 저장 공간 부족: 형광펜 표시가 저장되지 않았습니다.')}
}
function setHighlightMode(next){
 highlightMode=highlightMode===next?'view':next;
 $('pdfHighlight').setAttribute('aria-pressed',String(highlightMode==='mark'));
 $('pdfEraser').setAttribute('aria-pressed',String(highlightMode==='erase'));
 pages.classList.toggle('pdf-mark-active',highlightMode==='mark');
 pages.classList.toggle('pdf-erase-active',highlightMode==='erase');
 info(highlightMode==='mark'?'형광펜 ON · 연필처럼 누른 채 자유롭게 그리세요.':highlightMode==='erase'?'지우개 ON · 지울 선을 클릭하세요.':'PDF 보기 · 형광펜을 켜면 연필처럼 그릴 수 있습니다.');
}
function installHighlightLayer(wrapper,viewport,number){
 const NS='http://www.w3.org/2000/svg', W=viewport.width,H=viewport.height;
 const svg=document.createElementNS(NS,'svg');
 svg.classList.add('pdf-highlight-layer');
 svg.setAttribute('viewBox','0 0 '+W+' '+H);
 svg.setAttribute('aria-label','자유형 형광펜 그리기 영역');
 wrapper.append(svg);
 const make=(name)=>document.createElementNS(NS,name);
 const clamp=n=>Math.max(0,Math.min(1,n));
 const where=e=>{const b=svg.getBoundingClientRect();return [clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)]};
 function geometry(stroke){
  // Store a normalized path so marks line up when the page is zoomed or resized.
  const pairs=stroke.points||[];
  if(!pairs.length)return '';
  const coord=p=>[Math.round(p[0]*W*10)/10,Math.round(p[1]*H*10)/10];
  let d='M'+coord(pairs[0]).join(' ');
  if(pairs.length===1){const p=coord(pairs[0]);return d+' L'+(p[0]+.01)+' '+p[1]}
  for(let i=1;i<pairs.length;i++)d+=' L'+coord(pairs[i]).join(' ');
  return d;
 }
 function draw(record,draft=false){
  let element;
  if(record.kind==='stroke'&&Array.isArray(record.points)){
   element=make('path');element.setAttribute('d',geometry(record));
   element.setAttribute('fill','none');element.setAttribute('stroke','rgba(245,211,15,0.44)');
   element.setAttribute('stroke-width',String((record.size||18)*W/1000));
   element.setAttribute('stroke-linecap','round');element.setAttribute('stroke-linejoin','round');
   element.classList.add('pdf-highlight-stroke');
  }else if([record.x,record.y,record.w,record.h].every(n=>Number.isFinite(n))){
   // Keep annotations saved by the previous rectangle highlighter.
   element=make('rect');
   element.setAttribute('x',String(record.x*W));element.setAttribute('y',String(record.y*H));
   element.setAttribute('width',String(record.w*W));element.setAttribute('height',String(record.h*H));
   element.setAttribute('fill','rgba(245,211,15,0.4)');
   element.classList.add('pdf-highlight-rect');
  }else return null;
  if(draft)element.classList.add('is-draft');
  element.setAttribute('data-annotation','true');svg.append(element);

  return element;
 }
 for(const record of Array.isArray(highlights[number])?highlights[number]:[])draw(record);
 let active=null;
 function nearStroke(mark,p){
  const px=p[0]*W,py=p[1]*H;
  if(mark.kind!=='stroke'){
   return px>=mark.x*W-6&&px<=(mark.x+mark.w)*W+6&&py>=mark.y*H-6&&py<=(mark.y+mark.h)*H+6;
  }
  const path=mark.points||[],radius=Math.max(9,(mark.size||18)*W/2000+7);
  let closest=Infinity;
  for(let k=0;k<path.length;k++){
   const a=[path[k][0]*W,path[k][1]*H],b=k+1<path.length?[path[k+1][0]*W,path[k+1][1]*H]:a;
   const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
   const t=den?Math.max(0,Math.min(1,((px-a[0])*dx+(py-a[1])*dy)/den)):0;
   closest=Math.min(closest,Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy));
  }
  return closest<=radius;
 }
 svg.addEventListener('pointerdown',e=>{
  if(highlightMode==='erase'&&e.button===0){
   e.preventDefault();
   const p=where(e),current=highlights[number]||[];
   for(let i=current.length-1;i>=0;i--){
    if(nearStroke(current[i],p)){
     current.splice(i,1);saveHighlights();
     const nodes=svg.querySelectorAll('[data-annotation]');
     nodes[i]?.remove();
     break;
    }
   }
   return;
  }
  if(highlightMode!=='mark'||e.button!==0||!e.isPrimary)return;
  e.preventDefault();
  const first=where(e);
  const size=Math.max(6,Math.min(42,Number($('pdfPenSize').value)||18));
  const record={kind:'stroke',size,points:[first]};
  const element=draw(record,true);
  active={id:e.pointerId,record,element,last:first};
  svg.setPointerCapture(e.pointerId);
 });
 svg.addEventListener('pointermove',e=>{
  if(!active||active.id!==e.pointerId)return;
  const samples=typeof e.getCoalescedEvents==='function'?e.getCoalescedEvents():[e];
  for(const sample of samples){
   const pt=where(sample),last=active.last;
   if(Math.hypot((pt[0]-last[0])*W,(pt[1]-last[1])*H)<1.1)continue;
   active.record.points.push(pt);active.last=pt;
  }
  active.element.setAttribute('d',geometry(active.record));
 });
 function finish(e,save){
  if(!active||e.pointerId!==active.id)return;
  const done=active;active=null;
  done.element.remove();
  if(!save)return;
  // Also allow a single click to make a round dot.
  (highlights[number]??=[]).push(done.record);
  saveHighlights();draw(done.record);
 }
 svg.addEventListener('pointerup',e=>finish(e,true));
 svg.addEventListener('pointercancel',e=>finish(e,false));
 svg.addEventListener('lostpointercapture',e=>finish(e,false));
}

function normalize(s){return String(s||'').toLowerCase().replace(/[\s\u00ad·•:()（）\-–—_]+/g,'')}
function variants(t){let a=[t];const stripped=t.replace(/^\d+과목\s*[·.]\s*/,'').replace(/^\d+[-.]\d+\s*/,'');if(stripped!==t)a.push(stripped);return a.filter(x=>normalize(x).length>=3)}
async function pageText(num){
 if(cache.has(num))return cache.get(num);
 const p=await pdf.getPage(num),c=await p.getTextContent(),items=c.items;
 let text='',starts=[];
 for(const item of items){starts.push(text.length);text+=normalize(item.str)}
 const v={page:p,items,text,starts};cache.set(num,v);return v
}
function matchingPosition(entry,needle){
 const idx=entry.text.indexOf(needle);
 if(idx<0)return null;
 let k=0;while(k+1<entry.starts.length&&entry.starts[k+1]<=idx)k++;
 const item=entry.items[k],height=entry.page.view[3];
 return Math.max(0,height-(item.transform?.[5]||height));
}
async function renderPage(num,mark){if(!pdf)return;num=Math.max(1,Math.min(pdf.numPages,num));selected=num;activeMark=mark||null;count.textContent=num+' / '+pdf.numPages;pages.replaceChildren();const current=++token;const {page,items}=await pageText(num);if(current!==token)return;
const baseWidth=page.view[2]-page.view[0];const fit=pageFit(page,baseWidth);const viewport=page.getViewport({scale:fit*scale});const wrapper=document.createElement('div');wrapper.className='pdf-page';const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');// 선명하게: 화면에 보이는 크기와 위치를 정수 픽셀에 맞추고, 1배 화면에서는 2배로 그려 줄입니다.
const dpr=window.devicePixelRatio||1,outputScale=Math.min(3,dpr<2?2*dpr:dpr);const avail=pages.clientWidth-parseFloat(getComputedStyle(pages).paddingLeft)-parseFloat(getComputedStyle(pages).paddingRight);let cssW=Math.floor(viewport.width);if((Math.round(avail)-cssW)%2)cssW-=1;const cssH=Math.round(viewport.height*cssW/viewport.width);canvas.width=Math.round(cssW*outputScale);canvas.height=Math.round(cssH*outputScale);canvas.style.width=cssW+'px';canvas.style.height=cssH+'px';wrapper.append(canvas);pages.append(wrapper);installHighlightLayer(wrapper,viewport,num);
await page.render({canvasContext:ctx,viewport,transform:[canvas.width/viewport.width,0,0,canvas.height/viewport.height,0,0]}).promise;if(current!==token)return;
// A section near the bottom of the page must be able to reach the top of the viewport.
// Without extra scroll room, scrollTop is clamped and earlier sections remain visible.
if(!fitWholePage){const bottomSpace=document.createElement('div');bottomSpace.className='pdf-bottom-space';bottomSpace.style.height=Math.max(0,pages.clientHeight-80)+'px';pages.append(bottomSpace)}
if(mark&&!fitWholePage){
 // Position the selected section just below the top of the reading area.
 // Do not draw an overlay: the previous highlight obscured heading text.
 const y=Math.max(0,Math.min(viewport.height-5,mark.y*viewport.scale));
 pages.scrollTop=Math.max(0,y+4);
}else pages.scrollTop=0;
}
async function locate(title){
 if(!pdf)return;
 concept=title;$('pdfConcept').textContent=title;
 info('PDF에서 ‘'+title+'’의 실제 개념 제목을 확인하는 중…');
 const request=++token,terms=variants(title).map(normalize).filter(Boolean);
 const chapter=title.match(/^([123])과목/);
 if(chapter){
  const first={1:3,2:18,3:32}[Number(chapter[1])];
  info('‘'+title+'’ · '+first+'페이지 (과목 시작)');
  await renderPage(first);return;
 }
 if(title==='ADsP'){info('통합 개념서 · 표지');await renderPage(1);return;}
 const explicit=PDF_ALIASES[title];
 const mapped=conceptIndex.find(x=>x.code===explicit)||conceptIndex.find(x=>normalize(x.title)===normalize(title))||conceptIndex.find(x=>terms.some(t=>t.length>=3&&normalize(x.title).includes(t)));
 if(mapped){info('‘'+title+'’ → '+mapped.title+' · '+mapped.page+'페이지 (검증된 위치표)');await renderPage(mapped.page,{y:mapped.y});return;}
 let headingHit=null, fallback=null;
 for(let i=3;i<=pdf.numPages;i++){
  const entry=await pageText(i);
  if(request!==token)return;
  const {items,page}=entry;
  for(let k=0;k<items.length;k++){
   const str=String(items[k].str||'').trim();
   if(!/^\d{2}-\d{2}/.test(str))continue;
   const heading=normalize(items.slice(k,k+3).map(x=>x.str).join('')).split('핵심개념')[0].replace(/^\d{2}-\d{2}/,'');
   for(const term of terms){
    if(heading===term||heading.includes(term)||term.includes(heading)&&heading.length>3){
     const h=page.view[3],y=Math.max(0,h-(items[k].transform?.[5]||h));
     const score=heading===term?100:80-Math.abs(heading.length-term.length);
     if(!headingHit||score>headingHit.score)headingHit={page:i,y,score};
    }
   }
  }
  if(!fallback&&terms.length){
   for(const term of terms){const y=matchingPosition(entry,term);if(y!==null){fallback={page:i,y};break;}}
  }
  if(headingHit?.score===100)break;
 }
 if(request!==token)return;
 const found=headingHit||fallback;
 if(found){
  info('‘'+title+'’ · '+found.page+'페이지 ('+(headingHit?'개념 제목 일치':'본문 검색 결과, 위치 확인 권장')+')');
  await renderPage(found.page,found);
 }else{
  info('‘'+title+'’에 해당하는 PDF 위치를 확인하지 못했습니다. 수동으로 이동하세요.');
  await renderPage(selected);
 }
}
async function boot(){try{const idxResponse=await fetch('assets/pdf-index.json');if(idxResponse.ok){const data=await idxResponse.json();if(data.pdf==='ADsP.pdf'&&data.concepts?.length===241)conceptIndex=data.concepts;}const mod=await import(LIB);pdfjs=mod;pdfjs.GlobalWorkerOptions.workerSrc=WORKER;pdf=await pdfjs.getDocument(PDF_URL).promise;loaded=true;info('PDF '+pdf.numPages+'쪽을 불러왔어요. 지도에서 개념을 고르면 해당 쪽으로 이동해요.');await renderPage(1);if(pendingPdfLocation){const t=pendingPdfLocation;pendingPdfLocation=null;concept=t.title;$('pdfConcept').textContent=concept;info('‘'+concept+'’ · '+t.page+'페이지 (PDF 목차 검색)');await renderPage(t.page,{y:t.y})}else if(concept)await locate(concept)}
catch(e){info('PDF를 열 수 없습니다.');pages.replaceChildren();const warning=document.createElement('div');warning.className='pdf-empty';warning.textContent='자동 위치 이동을 불러오지 못했습니다: '+String(e.message||e);pages.append(warning);const fallback=document.createElement('iframe');fallback.className='pdf-native-fallback';fallback.title='PDF 기본 뷰어';fallback.src=PDF_URL+'#page=1';pages.append(fallback);}}
$('pdfHighlight').onclick=()=>setHighlightMode('mark');
$('pdfEraser').onclick=()=>setHighlightMode('erase');
$('pdfClear').onclick=()=>{
 const n=(highlights[selected]||[]).length;
 if(!n)return;
 if(!confirm(selected+'페이지의 형광펜 '+n+'개를 삭제할까요?'))return;
 delete highlights[selected];saveHighlights();renderPage(selected,activeMark);
};
$('pdfFit').setAttribute('aria-pressed',String(fitWholePage));
$('pdfFit').onclick=()=>{fitWholePage=!fitWholePage;scale=1;$('pdfFit').setAttribute('aria-pressed',String(fitWholePage));try{localStorage.setItem('adsp-atlas-pdf-fit-page',fitWholePage?'1':'0')}catch(_){}if(loaded)renderPage(selected,activeMark)};
$('pdfPrev').onclick=()=>renderPage(selected-1);
$('pdfNext').onclick=()=>renderPage(selected+1);
$('pdfSmaller').onclick=()=>{scale=Math.max(.55,scale-.15);renderPage(selected,activeMark)};
$('pdfLarger').onclick=()=>{scale=Math.min(2.5,scale+.15);renderPage(selected,activeMark)};
let resizeTimer;new ResizeObserver(()=>{if(!loaded)return;clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>renderPage(selected,activeMark),130)}).observe(pages);
concept=document.querySelector('#detailHeader .detail-title')?.textContent?.trim()||'ADsP';
window.addEventListener('atlas:concept',e=>{concept=e.detail?.title||'';$('pdfConcept').textContent=concept||'PDF 개념서';if(loaded)locate(concept)});
window.addEventListener('atlas:pdf-location',async e=>{
 const target=e.detail;
 if(!target||!Number.isInteger(target.page)||!Number.isFinite(target.y))return;
 const pageNumber=Math.max(1,Math.min(98,target.page));
 concept=target.title||'PDF 개념서';$('pdfConcept').textContent=concept;
 if(!loaded){pendingPdfLocation={page:pageNumber,y:target.y,title:concept};return;}
 info('‘'+concept+'’ · '+pageNumber+'페이지 (PDF 목차 검색)');
 await renderPage(pageNumber,{y:target.y});
});
// PDF(약 0.7MB)는 'PDF 개념서' 탭을 처음 열 때 불러옵니다.
let booted=false;const start=()=>{if(booted)return;booted=true;boot()};
if(detail.dataset.view==='pdf')start();
window.addEventListener('atlas:view',e=>{if(e.detail==='pdf')start()});
window.addEventListener('atlas:pdf-location',start);
})();
