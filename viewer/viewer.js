// The canvas viewer. Reads canvas.json (next to this page; boards are paths relative to it) and lays the boards out
// on a pan/zoom plane. Boards load as iframes only near the viewport (at most MAX_LIVE at once). A board with
// "mode":"click" never loads until Play is pressed (heavy animations); "mode":"live" (default) loads on approach.
// "poster": an image path (relative to the canvas) shown on a board while it is not loaded (a click-mode board until it plays, a live board below the load zoom; a still screenshot of the board).
// Jumps: a board posts {type:'canvas:jump', file:'<board file in canvas.json>'} (or title) to its parent and the viewer
// moves to that board; only messages from the viewer's own board iframes count. #board=<file or title> in the URL does the
// same on load and on every hash change. A tall board lands at its width, top first; fit:'whole' (or &fit=whole) shows all of it. Board links with target=_blank open a normal tab (allow-popups-to-escape-sandbox).
// <jump-helpers> (test/canvas.test.mjs loads this block on its own)
function jumpTarget(d,boards){
 if(!d||typeof d!=='object'||d.type!=='canvas:jump')return null;
 const f=typeof d.file==='string'?d.file.replace(/^\.\//,''):'',t=typeof d.title==='string'?d.title:'',i=typeof d.id==='string'?d.id:'';
 return (f&&boards.find(b=>b.file===f))||(t&&boards.find(b=>b.title===t))||(i&&boards.find(b=>b.id===i))||null;
}
// #board=<file or title>[&fit=whole] -> {b, fit} or null
function hashTarget(h,boards){
 if(!/^#board=./.test(h||''))return null;
 let q;try{q=new URLSearchParams(h.slice(1))}catch(e){return null}
 const v=q.get('board');if(!v)return null;
 const b=jumpTarget({type:'canvas:jump',file:v,title:v,id:v},boards);
 return b?{b,fit:q.get('fit')==='whole'?'whole':'width'}:null;
}
// The view that shows board b in a vw x vh window: the whole board, centred (fit 'whole', or when that needs at least half
// the zoom of filling the width); a board much taller than the window fills the width (at most 100 %) with its top at the
// top of the view, so it stays readable (a 1000 x 7800 board: 100 %, not 11 %).
// A click that moved under 5 px on a jump node: a text node jumps at once; a board that is not live waits out the double-click
// window first (a double-click makes it live, and cancels the pending jump), so the first click of a double-click never jumps.
const DBL_MS=400;
function clickJump(el,dx,dy){
 if(!el||!el.closest||Math.hypot(dx,dy)>=5)return null;
 const t=el.closest('.tn.jmp');if(t)return {node:t,delay:0};
 const b=el.closest('.b.jmp:not(.live)');return b?{node:b,delay:DBL_MS}:null;
}
function jumpTimer(st,ct){let id=null;return {set(f,ms){this.cancel();if(!ms)return f();id=st(()=>{id=null;f()},ms)},cancel(){if(id!==null){ct(id);id=null}}}}
function boardView(b,vw,vh,fit){
 const sw=Math.min(vw*.94/b.w,1),sa=Math.min(vw/b.w,vh/b.h)*.88;
 if(fit==='whole'||sa>=sw*.5)return {sc:sa,tx:(vw-b.w*sa)/2-b.x*sa,ty:(vh-b.h*sa)/2-b.y*sa};
 return {sc:sw,tx:(vw-b.w*sw)/2-b.x*sw,ty:48-b.y*sw};
}
// Jumps to ANOTHER canvas (same tab, same origin): "<path>#board=<node>" in a text-node link or a "jump" value, or
// {type:'canvas:jump',canvas:'<path>',id|file|title} from a board. The path is relative to this page's URL. A scheme, a
// //host or another origin is refused ({refused}); a plain value or a bare #board= is not a cross form (null).
function crossResolve(v,page){
 let u,pg;try{pg=new URL(page);u=new URL(String(v).trim(),pg)}catch(e){return {refused:true}}
 if(/^\s*([a-z][a-z0-9+.-]*:|[\/\\]{2})/i.test(v)||pg.origin==='null'||u.origin!==pg.origin)return {refused:true};
 return {href:u.href};
}
function crossValue(v,page){const i=typeof v==='string'?v.indexOf('#board='):-1;return i>0&&v.slice(0,i).trim()?crossResolve(v,page):null}
// A markdown link: only a relative one (no scheme, no //) with a path before #board= navigates the same tab.
function isCrossLink(h){return typeof h==='string'&&!/^\s*([a-z][a-z0-9+.-]*:|[\/\\]{2}|#)/i.test(h)&&h.indexOf('#board=')>0}
function crossMessage(d,page){
 if(!d||typeof d!=='object'||d.type!=='canvas:jump'||typeof d.canvas!=='string'||!d.canvas.trim())return null;
 const n=[d.file,d.title,d.id].find(x=>typeof x==='string'&&x);
 return crossResolve(d.canvas.trim().replace(/#.*$/,'')+(n?'#board='+encodeURIComponent(n):''),page);
}
// The view saved in a history entry (see remember()); it wins over the #board= hash and the saved view.
function stateView(s){const v=s&&typeof s==='object'?s.canvasView:null;return v&&isFinite(v.sc)&&v.sc>0&&isFinite(v.tx)&&isFinite(v.ty)?{sc:v.sc,tx:v.tx,ty:v.ty}:null}
// </jump-helpers>
// <diagram-helpers> JSON Canvas 1.0 text, link and group nodes, colours and edges (https://jsoncanvas.org/spec/1.0/).
// Colours: the spec's presets "1".."6" (red, orange, yellow, green, cyan, purple; shades are the app's) or hex.
const PRESETS={'1':'#e5484d','2':'#f76b15','3':'#e2b203','4':'#46a758','5':'#12a5c1','6':'#8e4ec6'};
function canvasColor(c){if(typeof c!=='string')return '';if(PRESETS[c])return PRESETS[c];return /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)?c:''}
const SIDES=['top','right','bottom','left'],NORMAL={top:[0,-1],right:[1,0],bottom:[0,1],left:[-1,0]};
// Sides for an edge with none given: the pair of facing sides along the axis where the nodes are further apart.
function autoSides(a,b){
 const dx=(b.x+b.width/2)-(a.x+a.width/2),dy=(b.y+b.height/2)-(a.y+a.height/2);
 if(Math.abs(dx)/(a.width+b.width)>=Math.abs(dy)/(a.height+b.height))return dx>=0?['right','left']:['left','right'];
 return dy>=0?['bottom','top']:['top','bottom'];
}
function sidePoint(n,s){return s==='top'?{x:n.x+n.width/2,y:n.y}:s==='bottom'?{x:n.x+n.width/2,y:n.y+n.height}:s==='left'?{x:n.x,y:n.y+n.height/2}:{x:n.x+n.width,y:n.y+n.height/2}}
// The edges that can be drawn: both ends are nodes with a box, not the same node. Ends per the spec: fromEnd 'none' and
// toEnd 'arrow' unless given.
function edgeList(nodes,edges){
 const by=new Map((Array.isArray(nodes)?nodes:[]).filter(n=>n&&typeof n.id==='string'&&[n.x,n.y,n.width,n.height].every(Number.isFinite)).map(n=>[n.id,n]));
 const out=[];
 for(const e of Array.isArray(edges)?edges:[]){
  const a=e&&by.get(e.fromNode),b=e&&by.get(e.toNode);if(!a||!b||a===b)continue;
  const x={id:typeof e.id==='string'?e.id:'',from:a.id,to:b.id,fs:'',ts:'',p0:null,p1:null,af:!SIDES.includes(e.fromSide),at:!SIDES.includes(e.toSide),
   fromArrow:e.fromEnd==='arrow',toArrow:e.toEnd!=='none',color:canvasColor(e.color),label:typeof e.label==='string'?e.label:''};
  if(!x.af)x.fs=e.fromSide;if(!x.at)x.ts=e.toSide;
  reanchor(x,a,b);out.push(x);
 }
 return out;
}
// Sets an edge's sides and anchor points from the current boxes of its ends: a given side stays, an automatic one faces the other node. In place,
// so a node that moved (the host's place op) re-anchors its edges without a rebuild.
function reanchor(x,a,b){
 const [fa,ta]=autoSides(a,b);if(x.af)x.fs=fa;if(x.at)x.ts=ta;
 x.p0=sidePoint(a,x.fs);x.p1=sidePoint(b,x.ts);return x;
}
// Screen path of an edge: a cubic leaving each side along its normal; an arrow end leaves room for its head (al px).
function edgePath(P0,P1,fs,ts,fromArrow,toArrow,al=12){
 const n0=NORMAL[fs],n1=NORMAL[ts],k=Math.min(Math.max(Math.hypot(P1[0]-P0[0],P1[1]-P0[1])*.4,24),240);
 const S0=fromArrow?[P0[0]+n0[0]*al,P0[1]+n0[1]*al]:P0,S1=toArrow?[P1[0]+n1[0]*al,P1[1]+n1[1]*al]:P1;
 const C0=[S0[0]+n0[0]*k,S0[1]+n0[1]*k],C1=[S1[0]+n1[0]*k,S1[1]+n1[1]*k];
 const mid=[0,1].map(j=>(S0[j]+3*C0[j]+3*C1[j]+S1[j])/8);
 return {d:`M${S0}C${C0} ${C1} ${S1}`,mid};
}
// An arrowhead with its tip at P on a node's side s, pointing into the node.
function arrowPath(P,s,al=12){const n=NORMAL[s],B=[P[0]+n[0]*al,P[1]+n[1]*al],m=[-n[1]*al*.45,n[0]*al*.45];return `M${P}L${[B[0]+m[0],B[1]+m[1]]}L${[B[0]-m[0],B[1]-m[1]]}Z`}
// Markdown for text nodes, a safe subset: the text is escaped first, then headings, lists, quotes, code, bold, italic,
// strikethrough and links. Link targets: http(s), mailto, #... (e.g. #board=<file, title or node id>) and relative paths;
// any other scheme (javascript:, data:) is dropped. A #... link stays in the canvas, others open a new tab.
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function safeHref(u){u=String(u).trim();if(!u)return '';if(/^(https?:\/\/|mailto:|#)/i.test(u))return u;if(/^[a-z][a-z0-9+.-]*:/i.test(u)||/^\/\//.test(u))return '';return u}
function mdInline(s){
 const codes=[];s=s.replace(/`([^`]+)`/g,(m,c)=>{codes.push(c);return '\u0000'+(codes.length-1)+'\u0000'});
 s=s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,(m,t,u)=>{const h=safeHref(u.replace(/&amp;/g,'&'));return h?`<a href="${esc(h)}"${h[0]==='#'||isCrossLink(h)?(h[0]==='#'?'':' data-xc="1"'):' target="_blank" rel="noopener"'}>${t}</a>`:t});
 s=s.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*?)\*/g,'$1<em>$2</em>').replace(/(^|\W)_([^_\s][^_]*?)_(?=\W|$)/g,'$1<em>$2</em>').replace(/~~([^~]+)~~/g,'<del>$1</del>');
 return s.replace(/\u0000(\d+)\u0000/g,(m,i)=>`<code>${codes[+i]}</code>`);
}
function md(src){
 const L=String(src??'').replace(/\r\n?/g,'\n').split('\n'),out=[];let i=0;
 const ul=/^\s*[-*+]\s+/,ol=/^\s*\d+[.)]\s+/,bq=/^>\s?/,hd=/^(#{1,6})\s+(.*)$/,fence=/^```/;
 while(i<L.length){
  const l=L[i];let m;
  if(fence.test(l)){const b=[];i++;while(i<L.length&&!fence.test(L[i]))b.push(L[i++]);i++;out.push(`<pre><code>${esc(b.join('\n'))}</code></pre>`);continue}
  if(!l.trim()){i++;continue}
  if((m=hd.exec(l))){out.push(`<h${m[1].length}>${mdInline(esc(m[2]))}</h${m[1].length}>`);i++;continue}
  for(const [re,tag] of [[ul,'ul'],[ol,'ol']])if(re.test(l)){const it=[];while(i<L.length&&re.test(L[i]))it.push(L[i++].replace(re,''));out.push(`<${tag}>${it.map(x=>`<li>${mdInline(esc(x))}</li>`).join('')}</${tag}>`);m=1;break}
  if(m)continue;
  if(bq.test(l)){const q=[];while(i<L.length&&bq.test(L[i]))q.push(L[i++].replace(bq,''));out.push(`<blockquote>${q.map(x=>mdInline(esc(x))).join('<br>')}</blockquote>`);continue}
  const p=[];while(i<L.length&&L[i].trim()&&!(fence.test(L[i])||hd.test(L[i])||ul.test(L[i])||ol.test(L[i])||bq.test(L[i])))p.push(L[i++]);
  if(!p.length)p.push(L[i++]);
  out.push(`<p>${p.map(x=>mdInline(esc(x))).join('<br>')}</p>`);
 }
 return out.join('');
}
// Shapes on text nodes: "styleAttributes":{"shape":...} as Obsidian's Advanced Canvas plugin saves it (its names: pill, diamond,
// circle; ours added under the same key: rectangle, rounded, hexagon). shapeGeom gives the outline for a w x h box (a path in box
// px) and the inset of the text's inner box [left, top, right, bottom] px. The midpoints of the box's four sides lie on every
// outline (diamond vertices, ellipse extremes, pill and rounded edges, hexagon: pointy left/right vertices, flat top/bottom),
// which is where sidePoint puts edge anchors.
const SHAPES=['rectangle','rounded','pill','diamond','circle','hexagon'];
function shapeOf(n){const s=n&&n.styleAttributes&&typeof n.styleAttributes==='object'?n.styleAttributes.shape:undefined;return typeof s==='string'&&SHAPES.includes(s)?s:'rectangle'}
function shapeGeom(shape,w,h){
 const P=pts=>'M'+pts.map(p=>p.join(',')).join('L')+'Z',hx=w/2,hy=h/2;
 const rr=r=>`M${r},0H${w-r}A${r},${r} 0 0 1 ${w},${r}V${h-r}A${r},${r} 0 0 1 ${w-r},${h}H${r}A${r},${r} 0 0 1 0,${h-r}V${r}A${r},${r} 0 0 1 ${r},0Z`;
 const cl=(a,m)=>Math.max(0,Math.min(a,m));
 if(shape==='diamond'){const l=cl(w*.25+4,hx-4),t=cl(h*.25+2,hy-4);return {kind:'poly',pts:[[hx,0],[w,hy],[hx,h],[0,hy]],d:P([[hx,0],[w,hy],[hx,h],[0,hy]]),inset:[l,t,l,t]}}
 if(shape==='circle'){const l=cl(w*.146+4,hx-4),t=cl(h*.146+2,hy-4);return {kind:'ellipse',d:`M0,${hy}A${hx},${hy} 0 1 1 ${w},${hy}A${hx},${hy} 0 1 1 0,${hy}Z`,inset:[l,t,l,t]}}
 if(shape==='hexagon'){const sl=Math.min(h*.5,w*.25),pts=[[0,hy],[sl,0],[w-sl,0],[w,hy],[w-sl,h],[sl,h]],t=cl(8,hy-4),l=cl(sl*(1-t/hy)+4,hx-4);return {kind:'poly',pts,d:P(pts),inset:[l,t,l,t]}}
 if(shape==='pill'){const r=Math.min(h/2,w/2),l=cl(r*.55+4,hx-4),t=cl(6,hy-4);return {kind:'rrect',r,d:rr(r),inset:[l,t,l,t]}}
 if(shape==='rounded'){const r=Math.min(22,w/2,h/2);return {kind:'rrect',r,d:rr(r),inset:[cl(18,hx-4),cl(12,hy-4),cl(18,hx-4),cl(12,hy-4)]}}
 return {kind:'rrect',r:0,d:`M0,0H${w}V${h}H0Z`,inset:[18,14,18,14]};
}
// Icons: "icon":"<lucide name>" (bundled set, loaded only when a node uses a name) or "icon":"<relative path>.svg" (the canvas's
// own mark, shown as an <img>, never inlined). A path must be relative: no scheme, no leading /, no .., no ? # or backslash.
function iconSpec(v){
 if(typeof v!=='string')return null;v=v.trim();if(!v)return null;
 if(/\.svg$/i.test(v)){
  if(/^[a-z][a-z0-9+.-]*:|^[\/\\#]|[\\?#\u0000-\u001f]/i.test(v)||v.split('/').some(x=>x==='..'||x===''))return null;
  return {kind:'img',src:v};
 }
 return /^[a-z0-9][a-z0-9-]*$/.test(v)?{kind:'lucide',name:v}:null;
}
// "styleAttributes":{"iconPosition":...}: above | below | left | right | inline; absent or unknown = left on a plain card, above in a shape.
const ICON_POSITIONS=['above','below','left','right','inline'];
function iconPosOf(n,shape){const p=n&&n.styleAttributes&&n.styleAttributes.iconPosition;return ICON_POSITIONS.includes(p)?p:(shape==='rectangle'?'left':'above')}
const needsLucide=ns=>ns.some(n=>{const s=iconSpec(n&&n.icon);return !!s&&s.kind==='lucide'});
// The bundled markup is checked again before it is inlined: only these elements and attributes, plain values, nothing else.
const ICON_EL={path:['d'],circle:['cx','cy','r'],ellipse:['cx','cy','rx','ry'],line:['x1','y1','x2','y2'],polyline:['points'],polygon:['points'],rect:['x','y','width','height','rx','ry']};
function cleanIconMarkup(m){
 if(typeof m!=='string')return '';
 const el=/<([a-z]+)((?:\s+[a-z0-9]+="[0-9a-zA-Z\s.,+\-]*")*)\s*\/>/g;let out='',last=0,x;
 while((x=el.exec(m))){
  if(x.index!==last)return '';last=el.lastIndex;
  const ok=ICON_EL[x[1]];if(!Object.hasOwn(ICON_EL,x[1]))return '';
  const at=[...x[2].matchAll(/([a-z0-9]+)="/g)].map(a=>a[1]);if(at.some(a=>!ok.includes(a)))return '';
  out+=x[0];
 }
 return last===m.length?out:'';
}
// A node's name for search and jumps: a text node's first line (markdown marks dropped), a link's URL, a group's label.
function nodeTitle(n){
 if(n.type==='file')return n.title||n.file||'';
 if(n.type==='group')return n.label||'';
 if(n.type==='link')return String(n.url||'');
 const l=String(n.text||'').split('\n').find(x=>x.trim())||'';return l.replace(/^[#>\s*+-]+|[*_`~]/g,'').trim().slice(0,80);
}
// Colour views: top-level "colorBy":[{id,label?,fill?,legend?:[{color,label}],nodes?:{<node id>:{color?,icon?}},edges?:{<edge id>:{color?}}}].
// fill: the fraction (0..1) of a coloured node's colour mixed into its background in that view; absent or not a number = DEFAULT_FILL, outside 0..1 is clamped.
// An entry without a string id, or repeating an earlier id, is ignored; a legend entry needs a valid colour and a label.
const DEFAULT_FILL=0.1;
function clampFill(f){return typeof f==='number'&&isFinite(f)?Math.min(1,Math.max(0,f)):DEFAULT_FILL}
function colorViews(cv){
 const out=[],seen=new Set(),own=o=>o&&typeof o==='object'&&!Array.isArray(o)?o:{};
 for(const v of Array.isArray(cv&&cv.colorBy)?cv.colorBy:[]){
  if(!v||typeof v!=='object'||typeof v.id!=='string'||!v.id||seen.has(v.id))continue;seen.add(v.id);
  out.push({id:v.id,label:typeof v.label==='string'&&v.label?v.label:v.id,fill:clampFill(v.fill),nodes:own(v.nodes),edges:own(v.edges),
   legend:(Array.isArray(v.legend)?v.legend:[]).map(l=>({color:canvasColor(l&&l.color),label:l&&typeof l.label==='string'?l.label:''})).filter(l=>l.color&&l.label)});
 }
 return out;
}
// The colour a node or edge shows in a view: its own base colour when there is no view, else the view's colour for it, or '' (neutral) when the view
// does not name it (or names it without a colour). table is 'nodes' or 'edges'.
function viewColor(view,table,id,base){
 if(!view)return base;
 const e=typeof id==='string'&&id&&Object.hasOwn(view[table],id)?view[table][id]:null;
 return e&&typeof e==='object'?canvasColor(e.color):'';
}
// The icon value a node shows in a view: the view's icon when it names a usable one, else the node's own.
function viewIcon(view,id,base){
 const e=view&&typeof id==='string'&&id&&Object.hasOwn(view.nodes,id)?view.nodes[id]:null;
 return e&&typeof e==='object'&&iconSpec(e.icon)?e.icon:base;
}
// Readable text on a tinted node. A coloured node's background is color-mix(in srgb, node colour fill%, --board); these mirror that
// mix and WCAG 2 contrast so the viewer can keep text readable at any fill. Colours are {r,g,b,a} with r,g,b 0..255 and a 0..1.
function parseColor(s){
 if(typeof s!=='string')return null;s=s.trim();let m;
 if((m=/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s))){
  let h=m[1];if(h.length<=4)h=h.replace(/./g,'$&$&');
  const n=i=>parseInt(h.slice(i,i+2),16);return {r:n(0),g:n(2),b:n(4),a:h.length===8?n(6)/255:1};
 }
 if((m=/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s))){
  const a=m[4]===undefined?1:m[4].endsWith('%')?parseFloat(m[4])/100:parseFloat(m[4]);
  return {r:+m[1],g:+m[2],b:+m[3],a:Math.min(1,Math.max(0,a))};
 }
 return null;
}
function toHex(c){return '#'+[c.r,c.g,c.b].map(v=>Math.round(Math.min(255,Math.max(0,v))).toString(16).padStart(2,'0')).join('')}
// The background of a node: its colour at fraction f over the (opaque) board colour. A colour with alpha a counts as fraction f*a.
function mixFill(nc,board,f){const p=Math.min(1,Math.max(0,f))*nc.a;return {r:nc.r*p+board.r*(1-p),g:nc.g*p+board.g*(1-p),b:nc.b*p+board.b*(1-p),a:1}}
function relLuminance(c){const L=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*L(c.r)+0.7152*L(c.g)+0.0722*L(c.b)}
function contrastRatio(a,b){const x=relLuminance(a),y=relLuminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}
// The colours a node needs at one fill. theme: {board,fg,acc,mut} parsed colours. Each answer is '' (keep the stylesheet's) or a hex colour.
// text: the node's text, overridden only when --fg is under 4.5:1 on the background, by black or white, whichever contrasts more (one of
// them always reaches 4.58). link and mut (links, muted text) follow the chosen text colour when their own colour is under 4.5:1;
// icon (the icon stroke, normally the node colour) when under 3:1; label (a folded group's label, normally the node colour) under 4.5:1.
function readableOn(nc,theme,fill,min){
 min=min||4.5;const bg=mixFill(nc,theme.board,fill),K={r:0,g:0,b:0,a:1},W={r:255,g:255,b:255,a:1};
 const ok=c=>contrastRatio(c,bg)>=min;
 const text=ok(theme.fg)?'':toHex(contrastRatio(K,bg)>=contrastRatio(W,bg)?K:W);
 const fin=text||toHex(theme.fg);
 return {bg:toHex(bg),text,fin,link:ok(theme.acc)?'':fin,mut:ok(theme.mut)?'':fin,
  icon:contrastRatio({...nc,a:1},bg)>=3?'':fin,label:ok({...nc,a:1})?'':fin};
}
// </diagram-helpers>
// <host-bridge> A designed page that frames the viewer (an iframe on the same origin) drives it with {type:'canvas:host',v:1,op,...,req?}
// and hears {type:'canvas:event',v:1,event,...} back (README: Host page API). The pure parts come first (test/canvas.test.mjs loads this
// block with the diagram helpers); hostBridge() at the end is the page side: it gets the viewer's state and callbacks and touches nothing else.
const HOST_V=1;
const HOST_OPS=['hide','show','setHidden','dim','undim','setDimmed','showAll','colorBy','focus','fit','select','fold','unfold','place','unplace','get'];
const FOLD_W=260,FOLD_H=48,FOLD_LS=20;  // a folded group is drawn as a box this big (at most) at its top-left, label this size; a group's foldWidth, foldHeight and foldLabelSize replace them
// A message to the viewer -> null (not ours), {req,error} (ours, refused) or {req,op,args}. req is a string or a finite number.
function hostParse(d){
 if(!d||typeof d!=='object'||d.type!=='canvas:host')return null;
 const req=typeof d.req==='string'||(typeof d.req==='number'&&isFinite(d.req))?d.req:undefined;
 if(d.v!==HOST_V)return {req,error:'unsupported v: this viewer speaks v '+HOST_V};
 if(typeof d.op!=='string'||!HOST_OPS.includes(d.op))return {req,error:'unknown op'+(typeof d.op==='string'?': '+d.op.slice(0,40):'')};
 return {req,op:d.op,args:d};
}
// The nodes a host can address: a box and, for ids, a string id. list keeps every drawn node (fit uses all of them), byId only those with an id.
function hostModel(nodes){
 const list=[],byId=new Map();
 for(const n of Array.isArray(nodes)?nodes:[]){
  if(!n||!['file','text','link','group'].includes(n.type)||![n.x,n.y,n.width,n.height].every(Number.isFinite))continue;
  const m={id:typeof n.id==='string'?n.id:'',type:n.type,x:n.x,y:n.y,width:n.width,height:n.height,label:typeof n.label==='string'?n.label:''};
  if(n.type==='group')for(const k of ['foldWidth','foldHeight','foldLabelSize'])if(n[k]!==undefined)m[k]=n[k];
  list.push(m);if(m.id&&!byId.has(m.id))byId.set(m.id,m);
 }
 return {list,byId};
}
// The page's state: what it hid, dimmed, folded and selected, beside the model. cam() gives {sc,tx,ty,vw,vh}.
// keys: each colour view's {id,label,legend:[{color,label}]} (CSS colours), sent in ready and get so a page can draw its own key.
function hostState(nodes,views,cam,keys){
 const S={...hostModel(nodes),hidden:new Set(),dimmed:new Set(),folded:new Set(),placed:new Map(),file:new Map(),selected:null,colorBy:'',views:views.slice(),keys:keys||views.map(id=>({id,label:id,legend:[]})),cam:cam||(()=>({sc:1,tx:0,ty:0,vw:1,vh:1}))};
 hostDerive(S);return S;
}
// JSON Canvas groups contain by geometry: a group's children are the nodes whose box lies inside its box (a nested group's own
// children lie inside it too, so they fold with it).
function groupChildren(list,g){
 const e=1e-6,out=[];
 for(const c of list)if(c!==g&&c.x>=g.x-e&&c.y>=g.y-e&&c.x+c.width<=g.x+g.width+e&&c.y+c.height<=g.y+g.height+e)out.push(c);
 return out;
}
const foldNum=(v,d)=>typeof v==='number'&&isFinite(v)&&v>0?v:d;  // a positive finite number, else the default
const foldBox=g=>({x:g.x,y:g.y,width:Math.min(g.width,foldNum(g.foldWidth,FOLD_W)),height:Math.min(g.height,foldNum(g.foldHeight,FOLD_H))});
const foldLabelPx=g=>foldNum(g.foldLabelSize,FOLD_LS);
// What the folds and the hidden set make of the nodes: foldOf (id -> the OUTERMOST folded group holding it), count (folded group -> children),
// hiddenAll (page-hidden plus everything inside a folded group). Folding is separate from the hidden set: unfold leaves S.hidden as it was.
function hostDerive(S){
 const foldOf=new Map(),count=new Map(),gs=[...S.folded].map(id=>S.byId.get(id)).filter(g=>g&&g.type==='group').sort((a,b)=>b.width*b.height-a.width*a.height);
 for(const g of gs){const kids=groupChildren(S.list,g);count.set(g.id,kids.length);for(const k of kids)if(k.id&&!foldOf.has(k.id)&&k.id!==g.id)foldOf.set(k.id,g.id)}
 S.D={foldOf,count,hiddenAll:new Set([...S.hidden,...foldOf.keys()])};
}
// Moves nodes to [x,y] (their box's top-left) for this page load: the model's box changes, the file position is kept in S.file, and S.placed holds
// the nodes that are not at it. Returns the ids that actually moved. Everything geometric (folds, fit, focus, hit boxes) reads the model.
function hostMove(S,pairs){
 const moved=[];
 for(const [id,[x,y]] of pairs){
  const n=S.byId.get(id);if(!n||(n.x===x&&n.y===y))continue;
  if(!S.file.has(id))S.file.set(id,[n.x,n.y]);
  n.x=x;n.y=y;moved.push(id);
  const f=S.file.get(id);if(f[0]===x&&f[1]===y)S.placed.delete(id);else S.placed.set(id,[x,y]);
 }
 return moved;
}
// An edge as drawn now: null (hidden: it touches a hidden node, or both ends are inside the same folded group), the edge itself, or its ends
// moved onto the folded boxes ({p0,p1,fs,ts}; the side of an end that did not move is kept, the folded end faces the other).
function routeEdge(e,byId,D,hidden){
 const f=D.foldOf.get(e.from),t=D.foldOf.get(e.to);
 if(hidden.has(e.from)||hidden.has(e.to)||(f&&hidden.has(f))||(t&&hidden.has(t)))return null;
 if(!f&&!t)return e;
 if((f||e.from)===(t||e.to))return null;
 const a=f?foldBox(byId.get(f)):null,b=t?foldBox(byId.get(t)):null;
 const A=a||byId.get(e.from),B=b||byId.get(e.to),[fa,ta]=autoSides(A,B),fs=a?fa:e.fs,ts=b?ta:e.ts;
 return {p0:a?sidePoint(a,fs):e.p0,p1:b?sidePoint(b,ts):e.p1,fs,ts};
}
// A node's box as shown: a folded group is its folded box.
function hostBox(S,id){const n=S.byId.get(id);return n&&S.folded.has(id)&&n.type==='group'?foldBox(n):n}
// The bounding box {x,y,width,height} of boxes (null when there are none).
function boundsOf(boxes){
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const b of boxes){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.width);y1=Math.max(y1,b.y+b.height)}
 return isFinite(x0)?{x:x0,y:y0,width:x1-x0,height:y1-y0}:null;
}
// Every visible node (not hidden, not inside a folded group), as boxes.
function visibleBoxes(S){return S.list.filter(n=>!n.id||!S.D.hiddenAll.has(n.id)).map(n=>n.id&&S.folded.has(n.id)&&n.type==='group'?foldBox(n):n)}
// The world rectangle [x,y,w,h] a camera {sc,tx,ty} shows in a vw x vh window.
function hostRect(c){return [-c.tx/c.sc,-c.ty/c.sc,c.vw/c.sc,c.vh/c.sc]}
// The smallest visible group whose box holds the world point (groups take no pointer events, so a click on one is found by geometry).
function hostGroupAt(S,wx,wy){
 let best=null;
 for(const g of S.list){
  if(g.type!=='group'||!g.id||S.D.hiddenAll.has(g.id))continue;
  const b=hostBox(S,g.id);
  if(wx>=b.x&&wx<=b.x+b.width&&wy>=b.y&&wy<=b.y+b.height&&(!best||b.width*b.height<best.a))best={id:g.id,a:b.width*b.height};
 }
 return best&&best.id;
}
function hostIds(S,a){
 if(!Array.isArray(a.ids)||a.ids.some(x=>typeof x!=='string'))return {error:'ids must be an array of node ids (strings)'};
 const ok=[],unknown=[];for(const id of new Set(a.ids))(S.byId.has(id)?ok:unknown).push(id);
 return {ok,unknown};
}
// One op on the state: -> {reply:{ok,error?,...result}, fx:{redraw?,colorBy?,focus?:{ids,fit},fitAll?,select?}}. It changes only S; the page does fx.
// Unknown ids are reported as unknown:[...] and the rest still apply.
function hostDispatch(S,op,a){
 const fx={},bad=(error,more)=>({reply:{ok:false,error,...more},fx:{}});
 const edit=(name,mode)=>{
  const r=hostIds(S,a);if(r.error)return bad(r.error);
  const cur=S[name],next=mode==='replace'?new Set(r.ok):new Set(cur);
  if(mode==='add')for(const i of r.ok)next.add(i);
  if(mode==='del')for(const i of r.ok)next.delete(i);
  if(next.size!==cur.size||[...next].some(i=>!cur.has(i))){S[name]=next;fx.redraw=true;hostDerive(S)}
  return {reply:{ok:true,unknown:r.unknown},fx};
 };
 switch(op){
  case 'hide':return edit('hidden','add');
  case 'show':return edit('hidden','del');
  case 'setHidden':return edit('hidden','replace');
  case 'dim':return edit('dimmed','add');
  case 'undim':return edit('dimmed','del');
  case 'setDimmed':return edit('dimmed','replace');
  case 'showAll':
   if(S.hidden.size||S.dimmed.size||S.folded.size){S.hidden=new Set();S.dimmed=new Set();S.folded=new Set();hostDerive(S);fx.redraw=true}
   return {reply:{ok:true},fx};
  case 'colorBy':{
   const id=a.id===null||a.id===''||a.id===undefined?'':a.id;
   if(typeof id!=='string'||(id&&!S.views.includes(id)))return bad('unknown colour view',{unknown:[a.id]});
   fx.colorBy=id;return {reply:{ok:true,colorBy:id||null},fx};
  }
  case 'focus':{
   const r=hostIds(S,a);if(r.error)return bad(r.error);
   if(a.fit!==undefined&&a.fit!=='whole'&&a.fit!=='width')return bad("fit must be 'whole'");
   const ids=r.ok.filter(id=>!S.D.hiddenAll.has(id));
   if(!ids.length)return bad('no visible node to focus',{unknown:r.unknown});
   fx.focus={ids,fit:a.fit==='whole'?'whole':'width'};
   return {reply:{ok:true,unknown:r.unknown,focused:ids},fx};
  }
  case 'fit':
   if(!visibleBoxes(S).length)return bad('no visible node to fit');
   fx.fitAll=true;return {reply:{ok:true},fx};
  case 'select':{
   const id=a.id===undefined?null:a.id;
   if(id!==null&&(typeof id!=='string'||!S.byId.has(id)))return bad('unknown node',{unknown:[a.id]});
   S.selected=id;fx.redraw=true;fx.select=true;return {reply:{ok:true,selected:id},fx};
  }
  case 'fold':case 'unfold':{
   const id=a.group,g=typeof id==='string'?S.byId.get(id):null;
   if(typeof id!=='string')return bad('group must be a node id');
   if(!g)return bad('unknown node',{unknown:[id]});
   if(g.type!=='group')return bad('not a group: '+id);
   if(S.folded.has(id)!==(op==='fold')){if(op==='fold')S.folded.add(id);else S.folded.delete(id);hostDerive(S);fx.redraw=true}
   return {reply:{ok:true,children:groupChildren(S.list,g).length},fx};
  }
  case 'place':{
   const p=a.positions;
   if(!p||typeof p!=='object'||Array.isArray(p))return bad('positions must be an object of node id -> [x, y]');
   const ok=[],unknown=[],invalid=[];
   for(const id of Object.keys(p)){
    const v=p[id];
    if(!S.byId.has(id)){unknown.push(id);continue}
    if(!Array.isArray(v)||v.length!==2||!v.every(x=>typeof x==='number'&&isFinite(x)))invalid.push(id);else ok.push(id);
   }
   if(invalid.length)return bad('positions must be finite numbers: [x, y]',{invalid,unknown});  // nothing is applied
   const moved=hostMove(S,ok.map(id=>[id,p[id]]));
   if(moved.length){fx.moved=moved;fx.redraw=true;hostDerive(S)}
   return {reply:{ok:true,unknown,placed:ok},fx};
  }
  case 'unplace':{
   let ids=[...S.placed.keys()],unknown=[];
   if(a.ids!==undefined){const r=hostIds(S,a);if(r.error)return bad(r.error);ids=r.ok;unknown=r.unknown}
   const moved=hostMove(S,ids.filter(id=>S.placed.has(id)).map(id=>[id,S.file.get(id)]));
   if(moved.length){fx.moved=moved;fx.redraw=true;hostDerive(S)}
   return {reply:{ok:true,unknown,restored:moved},fx};
  }
  case 'get':{
   const c=S.cam();
   return {reply:{ok:true,camera:{sc:c.sc,tx:c.tx,ty:c.ty},rect:hostRect(c),colorBy:S.colorBy||null,hidden:[...S.hidden],dimmed:[...S.dimmed],selected:S.selected,folded:[...S.folded],placed:Object.fromEntries(S.placed),views:S.keys},fx};
  }
 }
 return bad('unknown op');
}
// The page side. P: {win, origin, S, recs (id -> {d,gl?}), edges ([{e,g,...}]), apply, fitRect, show1, pickView(id), cam()->{sc,tx,ty}}.
// Nothing happens (no listener, nothing posted) unless the page is framed by a parent on its own origin.
function hostBridge(P){
 const {win,S}=P,on=(()=>{try{return win.parent!==win&&P.origin!=='null'&&win.parent.location.origin===P.origin}catch(e){return false}})();
 const api={on,sync(){},camera(){},click(){},hover(){},leave(){},colorChanged(){},ready(){},hidden:()=>false};
 if(!on)return api;
 let dirty=false,ready=false,viewT=0,lastCam='',hoverId=null;
 const post=m=>{try{win.parent.postMessage({type:'canvas:event',v:HOST_V,...m},P.origin)}catch(e){}};
 const rectOf=id=>{const r=P.recs.get(id)&&P.recs.get(id).d.getBoundingClientRect();return r?[r.x,r.y,r.width,r.height]:[0,0,0,0]};
 const nodeAt=(el,cx,cy)=>{  // the node under a client point: a drawn element, else the smallest group holding the point
  const d=el&&el.closest&&el.closest('[data-nid]'),id=d?d.dataset.nid:hostGroupAt(S,(cx-P.cam().tx)/P.cam().sc,(cy-P.cam().ty)/P.cam().sc);
  const n=id&&S.byId.get(id);return n&&!S.D.hiddenAll.has(id)?{id,kind:n.type}:null;
 };
 const foldLabel=(r,n,f)=>{const gl=r.gl;if(!gl)return;gl.textContent=n.label;if(f){const c=document.createElement('span');c.className='gn';c.textContent=String(S.D.count.get(n.id)||0);gl.appendChild(c)}};
 api.hidden=id=>!!id&&S.D.hiddenAll.has(id);
 // Called from paint(): the DOM follows the state, in the same frame as the camera.
 api.sync=()=>{
  if(!dirty)return;dirty=false;
  for(const [id,r] of P.recs){
   const d=r.d,n=S.byId.get(id);
   d.classList.toggle('hx',S.D.hiddenAll.has(id));d.classList.toggle('dm',S.dimmed.has(id));d.classList.toggle('sel',S.selected===id);
   if(n&&n.type==='group'){
    const f=S.folded.has(id);
    if(f!==!!r.fold||(f&&r.cnt!==S.D.count.get(id))){
     r.fold=f;r.cnt=S.D.count.get(id);d.classList.toggle('fold',f);const b=f?foldBox(n):n;d.style.width=b.width+'px';d.style.height=b.height+'px';if(f&&foldNum(n.foldLabelSize,0))d.style.setProperty('--fls',foldLabelPx(n)+'px');else d.style.removeProperty('--fls');foldLabel(r,n,f);
    }
   }
  }
  for(const x of P.edges){
   const e=x.e,r=routeEdge(e,S.byId,S.D,S.hidden);
   x.rt=!r||r===e?null:r;x.vis=!!r;
   x.g.classList.toggle('dm',S.dimmed.has(e.from)||S.dimmed.has(e.to));
  }
 };
 // The view event: once the camera (or the window) has stopped changing for 100 ms.
 api.camera=()=>{
  const c=P.cam(),k=c.sc+','+c.tx+','+c.ty+','+win.innerWidth+','+win.innerHeight;
  if(k===lastCam)return;lastCam=k;clearTimeout(viewT);
  viewT=setTimeout(()=>{const c=P.cam();post({event:'view',sc:c.sc,tx:c.tx,ty:c.ty,rect:hostRect({...c,vw:win.innerWidth,vh:win.innerHeight})})},100);
 };
 api.click=(el,cx,cy)=>{const h=nodeAt(el,cx,cy);if(h)post({event:'click',id:h.id,kind:h.kind,rect:rectOf(h.id)})};
 api.hover=(el,cx,cy)=>{
  const h=nodeAt(el,cx,cy),id=h?h.id:null;if(id===hoverId)return;hoverId=id;
  post(h?{event:'hover',id,kind:h.kind,rect:rectOf(id)}:{event:'hover',id:null});
 };
 api.leave=()=>{if(hoverId!==null){hoverId=null;post({event:'hover',id:null})}};
 api.colorChanged=id=>{const was=S.colorBy;S.colorBy=id;if(ready&&was!==id)post({event:'colorBy',id:id||null})};
 api.ready=()=>{ready=true;post({event:'ready',canvas:win.location.pathname,nodes:S.list.length,groups:S.list.filter(n=>n.type==='group'&&n.id).map(n=>n.id),colorBy:S.views,views:S.keys})};
 const run=m=>{
  const {reply,fx}=hostDispatch(S,m.op,m.args);
  if(fx.colorBy!==undefined)P.pickView(fx.colorBy);
  if(fx.moved){  // before the redraw: the DOM boxes, the edges that end on a moved node, the jump targets
   const mv=new Set(fx.moved);P.moved(fx.moved);
   for(const x of P.edges)if(mv.has(x.e.from)||mv.has(x.e.to))reanchor(x.e,S.byId.get(x.e.from),S.byId.get(x.e.to));
  }
  if(fx.redraw){dirty=true;P.apply()}
  if(fx.fitAll){const b=boundsOf(visibleBoxes(S));P.fitRect(b.x,b.y,b.width,b.height,.97)}
  if(fx.focus){
   const ids=fx.focus.ids;
   if(ids.length===1){const b=hostBox(S,ids[0]);P.show1({x:b.x,y:b.y,w:b.width,h:b.height},fx.focus.fit)}
   else{const b=boundsOf(ids.map(i=>hostBox(S,i)));P.fitRect(b.x,b.y,b.width,b.height,.9)}
  }
  if(fx.select)post({event:'select',id:S.selected});
  return reply;
 };
 win.addEventListener('message',ev=>{
  if(ev.source!==win.parent||ev.origin!==P.origin)return;
  const m=hostParse(ev.data);if(!m)return;
  let r;
  if(m.error)r={ok:false,error:m.error};
  else try{r=run(m)}catch(err){r={ok:false,error:'internal error'}}
  if(m.req!==undefined)try{win.parent.postMessage({type:'canvas:reply',v:HOST_V,req:m.req,...r},P.origin)}catch(err){}
 });
 return api;
}
// </host-bridge>
(async()=>{
const MAX_LIVE=24;
const cv=await (await fetch('canvas.json')).json();
// canvas.json is a JSON Canvas 1.0 superset: file nodes are boards, group nodes are labelled frames (see lib/canvasfile.mjs)
const nodes=cv.nodes||[];
const boards=nodes.filter(n=>n.type==='file').map(n=>({id:n.id,file:n.file,x:n.x,y:n.y,w:n.width,h:n.height,title:n.title,mode:n.mode,poster:n.poster,jump:n.jump,color:canvasColor(n.color)}));
const groups=nodes.filter(n=>n.type==='group');
const texts=nodes.filter(n=>n.type==='text'&&[n.x,n.y,n.width,n.height].every(Number.isFinite)),links=nodes.filter(n=>n.type==='link'&&[n.x,n.y,n.width,n.height].every(Number.isFinite));
// Search and jumps reach every node: boards by file or title, the rest by their name or id.
const targets=[...boards,...[...texts,...links,...groups].map(n=>({id:n.id,x:n.x,y:n.y,w:n.width,h:n.height,title:nodeTitle(n)}))];
const tById=new Map();for(const t of targets)if(typeof t.id==='string'&&t.id&&!tById.has(t.id))tById.set(t.id,t);  // a placed node moves its jump target too (boards are their own targets)
const url=f=>encodeURI(f);
if(new URLSearchParams(location.search).get('chrome')==='0')document.body.classList.add('nochrome');  // the page that frames the viewer brings its own controls
if(new URLSearchParams(location.search).get('legend')==='0')document.body.classList.add('nolegend');  // ... or its own key (ready/get carry each view's legend)
const vp=document.getElementById('vp'),world=document.getElementById('world');
const KEY='canvas:'+location.pathname;
let sc=0.05,tx=0,ty=0;
const els=new Map();
const recs=new Map();  // node id -> {d, base colour, ...}: what a colour view recolours (text nodes also keep their icon state)
const tint=(d,c)=>{if(c){d.classList.add('c');d.style.setProperty('--nc',c)}else{d.classList.remove('c');d.style.removeProperty('--nc')}};
const reg=(id,d,c,r)=>{if(typeof id==='string'&&id){d.dataset.nid=id;recs.set(id,Object.assign(r||{},{d,base:c,cur:c}))}};
const box=(d,n)=>{d.style.cssText=`left:${n.x}px;top:${n.y}px;width:${n.width}px;height:${n.height}px`};
// "edgesAboveGroups": groups get their own world-space layer under the edges (groups, edges, nodes); it takes the camera in paint() with #world.
const gworld=cv.edgesAboveGroups===true?document.createElement('div'):null;
// "groupLabels":"inside": each group's label at the top left inside its own panel (stacked swimlanes), not above it.
if(cv.groupLabels==='inside')document.body.classList.add('glin');
if(gworld){gworld.id='gworld';vp.insertBefore(gworld,world)}
for(const g of groups){
 const d=document.createElement('div');d.className='g';box(d,g);tint(d,canvasColor(g.color));
 const l=document.createElement('div');l.className='gl';l.textContent=g.label||'';d.appendChild(l);(gworld||world).appendChild(d);reg(g.id,d,canvasColor(g.color),{gl:l});
}
// Text nodes: markdown, rendered here (no iframe, so a diagram can have hundreds). "jump": <board file, title or node id>
// (beside the spec) makes the whole node a jump; a [link](#board=...) in the text jumps too.
const NS='http://www.w3.org/2000/svg',mk=(t,c)=>{const e=document.createElementNS(NS,t);e.setAttribute('class',c);return e};
const iconSlots=[];  // [svg, lucide name]: filled when the bundled set has loaded
// The icon: in a flex group beside or above the text, or inline at the start of its first block; sized in em so it scales with the node.
// unmountIcon undoes it exactly, so a colour view can swap icons and "As drawn" can put the node's own back.
let lucide=null,lucideLoading=false;  // the bundled set once fetched
function fillIcon(svg,name){const m=cleanIconMarkup(lucide&&Object.hasOwn(lucide,name)?lucide[name]:'');if(m)svg.innerHTML=m;else svg.classList.add('missing')}
function loadLucide(){
 if(lucideLoading)return;lucideLoading=true;
 fetch('viewer-icons/lucide.json').then(r=>r.ok?r.json():{}).catch(()=>({})).then(set=>{lucide=set||{};for(const [svg,name] of iconSlots)fillIcon(svg,name);iconSlots.length=0});
}
function mountIcon(r,sp){
 const {d,inner,shape,n}=r,pos=iconPosOf(n,shape);d.classList.add('hasic','ip-'+pos);let ic;
 if(sp.kind==='img'){ic=document.createElement('img');ic.src=url(sp.src);ic.alt='';ic.draggable=false}
 else{ic=mk('svg','');ic.setAttribute('viewBox','0 0 24 24');if(lucide)fillIcon(ic,sp.name);else{iconSlots.push([ic,sp.name]);loadLucide()}}
 ic.classList.add('ic');r.ic=ic;r.pos=pos;
 if(pos==='inline'){  // inside the first block the markdown made (down into a list or a quote), so it takes that block's font size
  let b=inner.firstElementChild;while(b&&/^(UL|OL|BLOCKQUOTE)$/.test(b.tagName)&&b.firstElementChild)b=b.firstElementChild;
  if(!b){b=document.createElement('p');inner.appendChild(b);r.ip=b}
  b.insertBefore(ic,b.firstChild);
 }else{
  const g=document.createElement('div'),tx=document.createElement('div');g.className='ig';tx.className='tx';
  while(inner.firstChild)tx.appendChild(inner.firstChild);
  g.append(ic,tx);inner.appendChild(g);r.ig=g;r.tx=tx;
 }
}
function unmountIcon(r){
 if(!r.ic)return;
 if(r.ig){while(r.tx.firstChild)r.inner.insertBefore(r.tx.firstChild,r.ig);r.ig.remove()}
 else{r.ic.remove();if(r.ip)r.ip.remove()}
 r.d.classList.remove('hasic','ip-'+r.pos);r.ic=r.ig=r.tx=r.ip=null;
}
function setIcon(r,val){if(val===r.iconVal)return;unmountIcon(r);const sp=iconSpec(val);if(sp)mountIcon(r,sp);r.iconVal=val}
for(const n of texts){
 const d=document.createElement('div'),shape=shapeOf(n),sp=iconSpec(n.icon);d.className='tn';box(d,n);tint(d,canvasColor(n.color));
 let inner=d;
 if(shape==='rectangle')d.innerHTML=md(n.text);
 else{  // an SVG outline behind the text, which sits in an inner box fitted to the shape (a diamond: its inscribed rectangle)
  const g=shapeGeom(shape,n.width,n.height),bg=mk('svg','bg'),p=mk('path','');
  bg.setAttribute('viewBox',`0 0 ${n.width} ${n.height}`);bg.setAttribute('preserveAspectRatio','none');p.setAttribute('d',g.d);p.setAttribute('vector-effect','non-scaling-stroke');bg.appendChild(p);
  inner=document.createElement('div');inner.className='ti';inner.style.cssText=`left:${g.inset[0]}px;top:${g.inset[1]}px;right:${g.inset[2]}px;bottom:${g.inset[3]}px`;inner.innerHTML=md(n.text);
  d.classList.add('sh','sh-'+shape);d.append(bg,inner);
 }
 const r={n,d,inner,shape,iconVal:n.icon,ic:null,ig:null,tx:null,ip:null};if(sp)mountIcon(r,sp);reg(n.id,d,canvasColor(n.color),r);
 if(typeof n.jump==='string'&&n.jump){d.dataset.jump=n.jump;d.classList.add('jmp');d.title='Click: go to '+n.jump}
 world.appendChild(d);
}
// The bundled Lucide icons (viewer-icons/, ~400 KB) are fetched only when a node uses one of them.
if(needsLucide(texts))loadLucide();
// Link nodes: a card with the address and an Open link (new tab); no embed.
for(const n of links){
 const d=document.createElement('div');d.className='ln';box(d,n);tint(d,canvasColor(n.color));reg(n.id,d,canvasColor(n.color));
 const u=safeHref(n.url||''),h=document.createElement('div');h.className='lh';
 try{h.textContent=new URL(u).host||u}catch(e){h.textContent=String(n.url||'')}
 const f=document.createElement('div');f.className='lu';f.textContent=String(n.url||'');d.append(h,f);
 if(u){const a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener';a.innerHTML='Open &#8599;';d.appendChild(a)}
 world.appendChild(d);
}
for(const b of boards){
 const d=document.createElement('div');d.className='b';tint(d,b.color);reg(b.id,d,b.color);
 d.style.cssText+=`;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
 const t=document.createElement('a');t.className='t';t.textContent=b.title||b.file;t.href=url(b.file);t.target='_blank';t.rel='noopener';t.title=b.file;
 const f=document.createElement('div');f.className='f';
 const ph=document.createElement('div');ph.className='ph';ph.textContent=b.title||b.file;f.appendChild(ph);
 d.append(t,f);world.appendChild(d);
 if(typeof b.jump==='string'&&b.jump){d.dataset.jump=b.jump;d.classList.add('jmp');d.title='Click: go to '+b.jump}
 const click=b.mode==='click';
 const ent={b,d,t,f,ph,ifr:null,play:false,click};els.set(b.file,ent);
 if(b.poster){ph.classList.add('poster');ph.style.backgroundImage=`url("${url(b.poster)}")`;if(!click)ph.textContent=''}
 if(click){ph.textContent='';
  const pb=document.createElement('button');pb.className='play';pb.type='button';pb.innerHTML='<span>&#9654;</span> Play';pb.title='Plays here; only one click-mode board runs at a time';
  const cap=document.createElement('div');cap.className='cap';cap.textContent=b.title||b.file;
  const ob=document.createElement('a');ob.className='play';ob.href=url(b.file);ob.target='_blank';ob.rel='noopener';ob.innerHTML='<span>&#8599;</span> Open in new tab';ob.addEventListener('click',ev=>ev.stopPropagation());
  const row=document.createElement('div');row.className='btns';row.append(pb,ob);ph.append(row,cap);
  pb.addEventListener('click',ev=>{ev.stopPropagation();for(const o of els.values())if(o!==ent&&o.play){o.play=false;if(o.ifr){o.ifr.remove();o.ifr=null}}ent.play=true;apply();});
 }
}
// Edges: one SVG under the nodes, in screen space, redrawn on every pan and zoom (lines and arrows keep their size).
// The edges of a live board (interact mode) are highlighted.
const svg=mk('svg','');svg.id='edges';vp.insertBefore(svg,world);
const edges=edgeList(nodes,cv.edges).map(e=>{
 const g=mk('g','e');if(e.color)g.style.setProperty('--ec',e.color);
 const p=mk('path','ep'),a0=e.fromArrow?mk('path','ea'):null,a1=e.toArrow?mk('path','ea'):null;g.appendChild(p);if(a0)g.appendChild(a0);if(a1)g.appendChild(a1);
 let t=null;if(e.label){t=mk('text','el');t.textContent=e.label;g.appendChild(t)}
 svg.appendChild(g);return {e,g,p,a0,a1,t,base:e.color,cur:e.color};
});
// Colour views (cv.colorBy): a "Colour by" select in the toolbar and a legend panel. A switch only sets or removes --nc / --ec and the
// classes the base colours already use (and swaps icons the view names): no layout, no per-frame work, and the camera is not touched.
const views=colorViews(cv);let curView='';  // '' = "As drawn"
const cbSel=document.createElement('select'),legendEl=document.createElement('div');
const probe=document.createElement('i');probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';
const cssColor=name=>{probe.style.color='';probe.style.color='var('+name+')';return parseColor(getComputedStyle(probe).color)};
// Readable text (see readableOn): once per switch and per colour-scheme change, for each coloured text node, link card and folded group.
function readable(){
 if(!probe.isConnected)document.body.appendChild(probe);
 const theme={board:cssColor('--board'),fg:cssColor('--fg'),acc:cssColor('--acc'),mut:cssColor('--mut')};
 if(!theme.board||!theme.fg||!theme.acc||!theme.mut)return;
 const fill=clampFill(parseFloat(world.style.getPropertyValue('--fill'))),memo=new Map(),set=(d,k,v)=>{if(v)d.style.setProperty(k,v);else d.style.removeProperty(k)};
 for(const r of recs.values()){
  const d=r.d,isG=d.classList.contains('g');
  if(!isG&&!d.classList.contains('tn')&&!d.classList.contains('ln'))continue;
  const nc=r.cur?parseColor(r.cur):null,x=nc?(memo.get(r.cur)||memo.set(r.cur,readableOn(nc,theme,fill)).get(r.cur)):null;
  if(isG)set(d,'--gc',x&&x.label);
  else{set(d,'--tc',x&&x.text);set(d,'--lc',x&&x.link);set(d,'--mc',x&&x.mut);set(d,'--ic',x&&x.icon);
   // the code chip leans toward the other pole, so it never lowers the contrast
   set(d,'--cb',x&&x.text&&(x.text==='#000000'?'#ffffff40':'#00000040'))}
 }
}
function recolour(id){
 const v=id?views.find(x=>x.id===id):null;
 for(const w of [world,gworld])if(w)w.style.setProperty('--fill',v?v.fill:DEFAULT_FILL);
 for(const [nid,r] of recs){
  const c=viewColor(v,'nodes',nid,r.base);if(c!==r.cur){tint(r.d,c);r.cur=c}
  if(r.n)setIcon(r,viewIcon(v,nid,r.n.icon));
 }
 for(const x of edges){const c=viewColor(v,'edges',x.e.id,x.base);if(c!==x.cur){if(c)x.g.style.setProperty('--ec',c);else x.g.style.removeProperty('--ec');x.cur=c}}
 legendEl.textContent='';
 if(v)for(const l of v.legend){const row=document.createElement('div'),sw=document.createElement('i'),t=document.createElement('span');sw.style.background=l.color;t.textContent=l.label;row.append(sw,t);legendEl.appendChild(row)}
 legendEl.hidden=!legendEl.firstChild;
 curView=v?v.id:'';cbSel.value=curView;
 readable();
}
try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',readable)}catch(e){}
// pick: switch to view id ('' or an unknown id = "As drawn"; unknown warns); url: record it in the address bar with replaceState (no new entry).
function pickView(id,url){
 if(id&&!views.some(x=>x.id===id)){console.warn('canvas: no colour view "'+id+'" (colorBy); showing "As drawn"');id=''}
 const prev=curView;recolour(id);if(curView!==prev)host.colorChanged(curView);
 if(url){
  try{const u=new URL(location.href);if(curView)u.searchParams.set('colorBy',curView);else u.searchParams.delete('colorBy');
   history.replaceState({...(history.state&&typeof history.state==='object'?history.state:{}),colorBy:curView},'',u.pathname+u.search+u.hash)}catch(e){}
 }
}
if(views.length){
 cbSel.id='cb';cbSel.title='Colour by';cbSel.setAttribute('aria-label','Colour by');
 for(const [v,l] of [['','As drawn'],...views.map(x=>[x.id,x.label])]){const o=document.createElement('option');o.value=v;o.textContent=l;cbSel.appendChild(o)}
 legendEl.id='legend';legendEl.hidden=true;
 const lab=document.createElement('label');lab.id='cbl';lab.htmlFor='cb';lab.textContent='Colour by';
 document.getElementById('bar').append(lab,cbSel);document.body.appendChild(legendEl);
 cbSel.addEventListener('change',()=>pickView(cbSel.value,true));
}
let liveKey='';
function drawEdges(){
 if(!edges.length)return;
 const live=new Set();for(const o of els.values())if(o.d.classList.contains('live'))live.add(o.b.id);
 const lk=[...live].join('|'),hotChanged=lk!==liveKey;liveKey=lk;
 const vw=innerWidth,vh=innerHeight,m=60;  // edges wholly outside the window (plus a margin for arrows and labels) are skipped
 for(const x of edges){const {e}=x;
  const rt=x.rt||e,ax=rt.p0.x*sc+tx,ay=rt.p0.y*sc+ty,bx=rt.p1.x*sc+tx,by=rt.p1.y*sc+ty;
  const out=x.vis===false||Math.max(ax,bx)<-m||Math.min(ax,bx)>vw+m||Math.max(ay,by)<-m||Math.min(ay,by)>vh+m;
  if(out!==x.out){x.out=out;x.g.style.display=out?'none':''}
  if(out)continue;
  const P0=[ax,ay],P1=[bx,by],r=edgePath(P0,P1,rt.fs,rt.ts,e.fromArrow,e.toArrow);
  x.p.setAttribute('d',r.d);if(x.a0)x.a0.setAttribute('d',arrowPath(P0,rt.fs));if(x.a1)x.a1.setAttribute('d',arrowPath(P1,rt.ts));
  if(x.t){x.t.setAttribute('x',r.mid[0]);x.t.setAttribute('y',r.mid[1])}
  if(hotChanged||x.hot===undefined){x.hot=live.has(e.from)||live.has(e.to);x.g.classList.toggle('hot',x.hot)}
 }
 if(hotChanged)for(const x of edges)if(x.out){x.hot=live.has(x.e.from)||live.has(x.e.to);x.g.classList.toggle('hot',x.hot)}
}
// The view is kept in localStorage and in this history entry (history.state.canvasView), so Back and Forward land where the user left.
function remember(){try{history.replaceState({...(history.state&&typeof history.state==='object'?history.state:{}),canvasView:{sc,tx,ty},...(views.length?{colorBy:curView}:{})},'')}catch(e){}}
function save(){try{localStorage.setItem(KEY,JSON.stringify({sc,tx,ty}))}catch(e){}remember()}
// Same-tab jump to another canvas: keep the view in this entry first, so Back returns to exactly this view.
function goCanvas(x,what){
 if(!x||x.refused){console.warn('canvas: refused a jump to another canvas (it must be a path on this origin, no scheme or //host): '+what);return}
 clearTimeout(pend);save();location.assign(x.href);
}
let pend=0,raf=0;
// apply() asks for a redraw; any number of calls within a frame (a mouse sends several pointermoves per frame) make one paint.
// The layers get will-change:transform (class mv on #vp) only while the camera moves and lose it MV_MS after the last redraw, so Chrome re-rasters at the settled scale.
const MV_MS=150;let mvT=0;
function apply(){if(!raf)raf=requestAnimationFrame(paint)}
function paint(){
 raf=0;host.sync();
 vp.classList.add('mv');clearTimeout(mvT);mvT=setTimeout(()=>vp.classList.remove('mv'),MV_MS);
 world.style.transform=`translate(${tx}px,${ty}px) scale(${sc})`;
 if(gworld)gworld.style.transform=world.style.transform;
 document.getElementById('zl').textContent=Math.round(sc*100)+'%';
 const ts=Math.min(Math.max(14/sc,14),1200); // title size in world px stays ~14 screen px
 const vw=innerWidth,vh=innerHeight;
 let loaded=0;
 for(const e of els.values()){
  const {b}=e;
  const x0=b.x*sc+tx,y0=b.y*sc+ty,x1=x0+b.w*sc,y1=y0+b.h*sc;
  const near=x1>-vw*.5&&x0<vw*1.5&&y1>-vh*.5&&y0<vh*1.5;
  const vis=x1>0&&x0<vw&&y1>0&&y0<vh;
  e.t.style.fontSize=Math.min(ts,b.w/10)+'px';e.t.style.maxWidth=b.w+'px';e.t.style.display=(x1<0||x0>vw||y1<-ts*sc*2||y0>vh+50)?'none':'';
  const gone=host.hidden(b.id),want=!gone&&(e.click?e.play:sc>=0.12)&&near&&(vis||sc>=.3)&&loaded<MAX_LIVE;
  if(want){loaded++;
   if(!e.ifr){const i=document.createElement('iframe');i.loading='eager';i.src=url(b.file);i.setAttribute('scrolling','no');i.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox');  // no allow-same-origin or top navigation: board JS cannot reach the shell; target=_blank opens a normal tab
   e.f.appendChild(i);e.ifr=i}
  }else if(e.ifr&&(!near||gone||(e.click&&!e.play))){e.ifr.remove();e.ifr=null;e.play=false;e.d.classList.remove('live')}
  e.ph.style.fontSize=(e.ifr?0:Math.min(60,b.w/12))+'px';
  e.ph.style.display=e.ifr?'none':'flex';
 }
 host.camera();
 drawEdges();
 clearTimeout(pend);pend=setTimeout(save,300);
}
function fitRect(x,y,w,h,pad=.9){
 sc=Math.min(innerWidth/w,innerHeight/h)*pad;
 tx=(innerWidth-w*sc)/2-x*sc;ty=(innerHeight-h*sc)/2-y*sc;apply();
}
function show1(b,fit){({sc,tx,ty}=boardView(b,innerWidth,innerHeight,fit));apply()}
const fitAll=()=>{const b=boundsOf(visibleBoxes(S));if(b)fitRect(b.x,b.y,b.width,b.height,.97);else apply()};  // every visible node, boards or diagram nodes
function zoomAt(f,cx,cy){const n=Math.min(Math.max(sc*f,0.01),4);f=n/sc;tx=cx-(cx-tx)*f;ty=cy-(cy-ty)*f;sc=n;apply()}
// The host bridge (a page that frames this viewer drives it; see <host-bridge>): its state, and the page side. Inert unless framed by the same origin.
const S=hostState(nodes,views.map(v=>v.id),()=>({sc,tx,ty,vw:innerWidth,vh:innerHeight}),views.map(v=>({id:v.id,label:v.label,fill:v.fill,legend:v.legend.map(l=>({color:l.color,label:l.label}))})));
const host=hostBridge({win:window,origin:location.origin,S,recs,edges,apply:()=>apply(),fitRect:(x,y,w,h,pad)=>fitRect(x,y,w,h,pad),show1:(b,fit)=>show1(b,fit),pickView:id=>pickView(id,true),moved:ids=>{for(const id of ids){const n=S.byId.get(id),r=recs.get(id),t=tById.get(id);if(r){r.d.style.left=n.x+'px';r.d.style.top=n.y+'px'}if(t){t.x=n.x;t.y=n.y}}},cam:()=>({sc,tx,ty})});
let init=false;
try{const s=JSON.parse(localStorage.getItem(KEY));if(s&&isFinite(s.sc)){sc=s.sc;tx=s.tx;ty=s.ty;init=true}}catch(e){}
const q=new URLSearchParams(location.search);
const startNode=typeof cv.start==='string'&&cv.start?jumpTarget({type:'canvas:jump',file:cv.start,title:cv.start,id:cv.start},targets):null;
if(q.get('fit')!==null||!init){if(!init&&startNode&&q.get('fit')===null&&!q.get('b')&&!q.get('view')&&!hashTarget(location.hash,targets))show1(startNode);else fitAll()}
if(q.get('b')){const e=els.get(q.get('b'));if(e)fitRect(e.b.x,e.b.y,e.b.w,e.b.h)}
if(q.get('view')){const [x,y,w,h]=q.get('view').split(',').map(Number);if([x,y,w,h].every(isFinite)&&w>0&&h>0)fitRect(x,y,w,h,1)}
{const h=hashTarget(location.hash,targets);if(h)show1(h.b,h.fit)}
{const sv=stateView(history.state);if(sv)({sc,tx,ty}=sv)}  // Back/Forward and reload: the view left in this history entry wins over everything above
// Colouring: ?colorBy=<id> starts in that view; a history entry's own choice (Back/Forward, reload) wins over the address.
const stateColor=()=>{const s=history.state;return s&&typeof s==='object'&&typeof s.colorBy==='string'?s.colorBy:null};
if(views.length)pickView(stateColor()??q.get('colorBy')??'',false);
else if(q.get('colorBy'))console.warn('canvas: ?colorBy ignored, this canvas has no colour views');
apply();
requestAnimationFrame(()=>host.ready());  // the first paint has run: the canvas is laid out
let drag=null;const jt=jumpTimer(setTimeout,clearTimeout);
vp.addEventListener('pointerdown',e=>{if(e.target.closest('.play')||e.target.closest('.t')||e.target.closest('.b.live iframe')||e.target.closest('.tn a')||e.target.closest('.ln a'))return;jt.cancel();e.preventDefault();window.getSelection()?.removeAllRanges();drag={x:e.clientX,y:e.clientY,tx,ty,el:e.target};vp.classList.add('drag');vp.setPointerCapture(e.pointerId)});
vp.addEventListener('pointermove',e=>{if(!drag)return;tx=drag.tx+e.clientX-drag.x;ty=drag.ty+e.clientY-drag.y;apply()});
vp.addEventListener('pointerup',e=>{
 if(drag&&host.on&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)host.click(drag.el,drag.x,drag.y);  // the click event goes out before a jump moves anything
 const j=drag&&clickJump(drag.el,e.clientX-drag.x,e.clientY-drag.y);drag=null;vp.classList.remove('drag');
 if(j)jt.set(()=>{const v=j.node.dataset.jump,x=crossValue(v,location.href);if(x)return goCanvas(x,v);const b=jumpTarget({type:'canvas:jump',file:v,title:v,id:v},targets);if(b){leave();go(b)}},j.delay);
});
vp.addEventListener('pointermove',e=>{if(!drag&&host.on)host.hover(e.target,e.clientX,e.clientY)});
vp.addEventListener('pointerleave',()=>host.leave());
vp.addEventListener('click',e=>{  // a [text](../other/#board=x) link: same tab, with this view kept for Back (a modifier or middle click keeps the browser's own behaviour)
 const a=e.target.closest&&e.target.closest('a[data-xc]');if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();const h=a.getAttribute('href');goCanvas(crossValue(h,location.href)||crossResolve(h,location.href),h);
});
vp.addEventListener('wheel',e=>{
 e.preventDefault();
 let dy=e.deltaY*(e.deltaMode===1?33:1),dx=e.deltaX*(e.deltaMode===1?33:1);
 const mouse=e.deltaMode===1||(dx===0&&Math.abs(dy)>=50&&Number.isInteger(dy));
 if(e.ctrlKey||mouse&&!e.shiftKey)zoomAt(Math.exp(Math.max(-.12,Math.min(.12,-dy*(e.ctrlKey?.004:.0004)))),e.clientX,e.clientY);
 else{tx-=dx||(e.shiftKey?dy:0);ty-=e.shiftKey?0:dy;apply()}
},{passive:false});
function leave(){document.querySelectorAll('.b.live').forEach(x=>x.classList.remove('live'));drawEdges()}
// pointerdown captures the pointer on the viewport, so dblclick's target is the viewport: find the board under the pointer
vp.addEventListener('dblclick',e=>{jt.cancel();const d=e.target.closest('.b')||document.elementFromPoint(e.clientX,e.clientY)?.closest('.b');leave();if(d){d.classList.add('live');drawEdges()}});
const qi=document.getElementById('q'),res=document.getElementById('res');let sel=0,hits=[];
addEventListener('keydown',e=>{
 if(e.key==='Escape'){leave();res.style.display='none';document.activeElement.blur()}
 if(e.key==='/'&&document.activeElement!==qi){e.preventDefault();qi.focus();qi.select()}
});
document.getElementById('zi').onclick=()=>zoomAt(1.25,innerWidth/2,innerHeight/2);
document.getElementById('zo').onclick=()=>zoomAt(1/1.25,innerWidth/2,innerHeight/2);
document.getElementById('fit').onclick=fitAll;
document.getElementById('one').onclick=()=>zoomAt(1/sc,innerWidth/2,innerHeight/2);
addEventListener('resize',apply);
function go(b,fit){res.style.display='none';show1(b,fit);qi.blur()}
function show(){
 const s=qi.value.toLowerCase().trim();
 hits=s?targets.filter(b=>!host.hidden(b.id)&&((b.title||'')+' '+(b.file||b.id||'')).toLowerCase().includes(s)).slice(0,30):[];
 sel=0;res.innerHTML='';res.style.display=hits.length?'block':'none';
 hits.forEach((b,i)=>{const d=document.createElement('div');d.textContent=b.title||b.file||b.id;if(!i)d.className='sel';d.onclick=()=>go(b);res.appendChild(d)});
}
addEventListener('message',e=>{
 let own=false;for(const o of els.values())if(o.ifr&&o.ifr.contentWindow===e.source){own=true;break}
 if(!own)return;  // only the viewer's own board iframes may move it
 const x=crossMessage(e.data,location.href);if(x)return goCanvas(x,String(e.data.canvas));
 const b=jumpTarget(e.data,targets);if(b){leave();go(b,e.data.fit==='whole'?'whole':'width')}
});
addEventListener('pageshow',e=>{if(e.persisted){host.ready();const sv=stateView(history.state);if(sv){({sc,tx,ty}=sv);apply()}const c=stateColor();if(views.length&&c!==null)pickView(c,false)}});
addEventListener('popstate',()=>{const c=stateColor();if(views.length&&c!==null&&c!==curView)pickView(c,false)});  // restored from the back/forward cache: nothing re-jumps
addEventListener('pagehide',save);
addEventListener('hashchange',()=>{const h=hashTarget(location.hash,targets);if(h){leave();go(h.b,h.fit)}});
qi.addEventListener('input',show);
qi.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&hits[sel])go(hits[sel]);
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!hits.length)return;sel=(sel+(e.key==='ArrowDown'?1:hits.length-1))%hits.length;[...res.children].forEach((c,i)=>c.className=i===sel?'sel':'')}
});
})();
