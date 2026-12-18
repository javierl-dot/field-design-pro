'use strict';
/* Field Design Pro — standalone code.
   Data lives on this device (IndexedDB + localStorage). It does not sync
   with any hosted copy. No external libraries; ZIP/KML/map are built here. */

const ASSEMBLIES = ['Single-phase tangent','Three-phase tangent','Double dead-end','Single dead-end','Crossarm','Guy wire / anchor','Corner / angle','Riser','Single-phase tap junction','Two-phase tap junction','Three-phase tap junction','Butt plate','Ground rod'];
const EQUIPMENT = ['Transformer','Recloser','Capacitor bank','Fuse cutout','Streetlight','Switch','Lightning arrester','Voltage regulator','Trip saver','Step-down transformer','GOABS','ABS','Router'];
const COMM_ATTACHMENTS = ['Fiber optic','Coaxial / cable TV','Telephone / copper','Wireless antenna','Small cell','Comm riser / conduit','Lashed cable','Comm guy / messenger'];
const DEFECTS = ['Woodpecker damage','Rot / decay','Cracked or broken insulator','Leaking transformer','Vegetation encroachment','Split / cracked pole top','Leaning pole','Damaged crossarm','Broken guy wire','Damaged anchor','Corrosion / rust','Burn marks','Missing pole tag','None observed'];
const CONDITIONS = ['Not checked','Good','Fair','Poor','Critical'];
const POLE_STATUSES = ['In progress','Complete'];
const TRANSFORMER_TYPES = ['Single-phase transformer','Two-phase transformer','Three-phase transformer'];
const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_ATTRIBUTION = 'Imagery © Esri, Maxar, Earthstar Geographics';

const POLE_CSV_COLUMNS = ['Pole Number','Job Number','Disposition','Pole Size','Pole Class','Pole Year','Latitude','Longitude','Condition','Assemblies','Equipment','Service Attachments','Guys (Qty)','Guy Wire Size','Guy Lead Length','Anchors (Qty)','Transformer Type','Transformer Size (kVA)','Transformer Details','Communication Attachments','Communication Contacts (Qty)','Communication Notes','Defects','Defect Notes','Notes','Status','Photo Files','Last Updated'];

/* ---------- pure helpers (unit-tested in Node) ---------- */
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function xmlEsc(s){return String(s==null?'':s).replace(/[<>&'"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]));}
function sanitizeId(s){return String(s||'').trim().replace(/[^A-Za-z0-9_-]+/g,'');}
function pad2(n){return String(n).padStart(2,'0');}
function polePhotoName(poleNumber,seq){return sanitizeId(poleNumber)+'_'+pad2(seq)+'.jpg';}
/* Rename a pole's photos in added order after a pole-number edit. */
function renamedPolePhotos(photos,newPoleNumber){
  return photos.slice().sort((a,b)=>(a.created||0)-(b.created||0))
    .map((p,i)=>Object.assign({},p,{name:polePhotoName(newPoleNumber,i+1)}));
}
function guyWireExport(v){
  const s=String(v==null?'':v).trim();
  return /^\d+\s*\/\s*\d+$/.test(s) ? s.replace(/\s+/g,'')+'"' : s;
}
function csvCell(v){
  const s=String(v==null?'':v);
  return /[",\n\r]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s;
}
function csvRow(vals){return vals.map(csvCell).join(',');}
function joinList(a){return (a||[]).join('; ');}
function polesCsv(poles,photosByPole){
  const lines=[csvRow(POLE_CSV_COLUMNS)];
  for(const p of poles){
    const photos=(photosByPole&&photosByPole[p.id])||[];
    lines.push(csvRow([p.poleNumber,p.jobNumber,dispositionOf(p),p.poleSize,p.poleClass,p.poleYear,
      p.latitude,p.longitude,p.condition,joinList(p.assemblies),joinList(p.equipment),
      p.serviceAttachments,p.guyQty,guyWireExport(p.guyWireSize),p.guyLeadLength,p.anchorQty,
      p.transformerType,p.transformerSize,p.transformerDetails,joinList(p.commAttachments),
      p.commContacts,p.commNotes,joinList(p.defects),p.defectNotes,p.notes,p.status,
      photos.map(x=>x.name).join('; '),p.updatedAt]));
  }
  return lines.join('\r\n')+'\r\n';
}
function hasGps(r){return r&&r.latitude!==''&&r.latitude!=null&&r.longitude!==''&&r.longitude!=null&&isFinite(+r.latitude)&&isFinite(+r.longitude);}
function median(a){const s=a.slice().sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;}
/* Far-off = > ~2 km from the median pin (and group has 3+ pins). */
function farOffIds(records){
  const pts=records.filter(hasGps);const out=new Set();
  if(pts.length<3)return out;
  const mLat=median(pts.map(p=>+p.latitude)),mLon=median(pts.map(p=>+p.longitude));
  for(const p of pts){
    const dLat=(+p.latitude-mLat)*111320,dLon=(+p.longitude-mLon)*111320*Math.cos(mLat*Math.PI/180);
    if(Math.hypot(dLat,dLon)>2000)out.add(p.id);
  }
  return out;
}
function poleDetailsText(p,photoNames){
  const rows=[['Disposition',dispositionOf(p)],['Job Number',p.jobNumber],['Pole Size',p.poleSize],['Pole Class',p.poleClass],
    ['Pole Year',p.poleYear],['Latitude',p.latitude],['Longitude',p.longitude],
    ['Condition',p.condition],['Assemblies',joinList(p.assemblies)],['Equipment',joinList(p.equipment)],
    ['Service Attachments',p.serviceAttachments],['Guys (Qty)',p.guyQty],
    ['Guy Wire Size',guyWireExport(p.guyWireSize)],['Guy Lead Length',p.guyLeadLength],
    ['Anchors (Qty)',p.anchorQty],['Transformer Type',p.transformerType],
    ['Transformer Size (kVA)',p.transformerSize],['Transformer Details',p.transformerDetails],
    ['Communication Attachments',joinList(p.commAttachments)],
    ['Communication contacts',p.commContacts],['Communication Notes',p.commNotes],
    ['Defects',joinList(p.defects)],['Defect Notes',p.defectNotes],['Notes',p.notes],['Status',p.status]];
  return rows.filter(r=>r[1]!==''&&r[1]!=null);
}
/* ---------- Field Design Pro v1: dispositions, spans, anchors ----------
   Javier's color rule (2026-12-17), the same everywhere:
   existing green, removal red, new blue. KML colors are aabbggrr. */
const DISPOSITIONS = ['Existing','Removal','New'];
const DISPOSITION_COLORS = {
  Existing:{hex:'#00a651',rgb:[0,166,81],kml:'ff51a600'},
  Removal:{hex:'#e00000',rgb:[224,0,0],kml:'ff0000e0'},
  New:{hex:'#0066ff',rgb:[0,102,255],kml:'ffff6600'}
};
const ANCHOR_ARC_RADIUS_FT = 8;
function dispositionOf(r){return r&&DISPOSITIONS.includes(r.disposition)?r.disposition:'Existing';}
function numOrNull(v){
  if(v===''||v==null)return null;
  const n=+v;return isFinite(n)?n:null;
}
function polesById(poles){const m={};for(const p of poles||[])m[p.id]=p;return m;}
/* Great-circle distance between two GPS records, in feet; null if either
   end has no GPS. Always calculated fresh from the poles, so moving a pole
   moves every span distance that touches it. */
function distanceFeet(a,b){
  if(!hasGps(a)||!hasGps(b))return null;
  const rad=Math.PI/180,R=6371008.8;
  const dLat=(+b.latitude-+a.latitude)*rad,dLon=(+b.longitude-+a.longitude)*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(+a.latitude*rad)*Math.cos(+b.latitude*rad)*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)))/0.3048;
}
function formatFeet(ft){return ft==null?'':Math.round(ft)+' ft';}
function spanEnds(span,byId){return{from:byId[span.fromPoleId],to:byId[span.toPoleId]};}
function spanLabelOf(span,from,to){
  const label=String(span.label||'').trim();
  if(label)return label;
  return ((from&&from.poleNumber)||'?')+' to '+((to&&to.poleNumber)||'?');
}
function spanDisplayLabel(span,from,to){
  const d=distanceFeet(from,to);
  return spanLabelOf(span,from,to)+' — '+(d==null?'distance unknown (GPS missing)':formatFeet(d));
}
/* Point reached by walking distanceFt from a lat/lon along a compass bearing
   (0 = north, 90 = east). Used for anchor ground points and half circles. */
function destinationPoint(lat,lon,bearingDeg,distanceFt){
  const rad=Math.PI/180,R=6371008.8;
  const d=distanceFt*0.3048/R,br=bearingDeg*rad,la=lat*rad,lo=lon*rad;
  const la2=Math.asin(Math.sin(la)*Math.cos(d)+Math.cos(la)*Math.sin(d)*Math.cos(br));
  const lo2=lo+Math.atan2(Math.sin(br)*Math.sin(d)*Math.cos(la),Math.cos(d)-Math.sin(la)*Math.sin(la2));
  return{lat:la2/rad,lon:((lo2/rad+540)%360)-180};
}
function anchorGroundPoint(pole,anchor){
  const lead=numOrNull(anchor&&anchor.leadFeet),bearing=numOrNull(anchor&&anchor.bearingDeg);
  if(!hasGps(pole)||lead==null||bearing==null)return null;
  return destinationPoint(+pole.latitude,+pole.longitude,bearing,lead);
}
/* Half circle at the end of the guy line: its center (the midpoint of the
   half circle) is exactly the ground point where the anchor goes in, and the
   arc bulges away from the pole, so the symbol reads like a staking sheet. */
function anchorArcPoints(ground,bearingDeg,radiusFt){
  const pts=[];
  for(let i=0;i<=12;i++)pts.push(destinationPoint(ground.lat,ground.lon,bearingDeg-90+i*15,radiusFt||ANCHOR_ARC_RADIUS_FT));
  return pts;
}
const SPAN_CSV_COLUMNS = ['Span Label','From Pole','To Pole','Job Number','Disposition','Distance (ft)','Notes','Last Updated'];
const ANCHOR_CSV_COLUMNS = ['Pole Number','Job Number','Disposition','Guy Lead Length (ft)','Bearing (degrees)','Anchor Latitude','Anchor Longitude','Notes','Last Updated'];
function spansCsv(spans,poles){
  const byId=polesById(poles);
  const lines=[csvRow(SPAN_CSV_COLUMNS)];
  for(const s of spans||[]){
    const{from,to}=spanEnds(s,byId);const d=distanceFeet(from,to);
    lines.push(csvRow([spanLabelOf(s,from,to),from?from.poleNumber:'',to?to.poleNumber:'',
      from?from.jobNumber:'',dispositionOf(s),d==null?'':Math.round(d),s.notes,s.updatedAt]));
  }
  return lines.join('\r\n')+'\r\n';
}
function anchorsCsv(anchors,poles){
  const byId=polesById(poles);
  const lines=[csvRow(ANCHOR_CSV_COLUMNS)];
  for(const a of anchors||[]){
    const pole=byId[a.poleId];const g=anchorGroundPoint(pole,a);
    lines.push(csvRow([pole?pole.poleNumber:'',pole?pole.jobNumber:'',dispositionOf(a),
      a.leadFeet,a.bearingDeg,g?g.lat.toFixed(6):'',g?g.lon.toFixed(6):'',a.notes,a.updatedAt]));
  }
  return lines.join('\r\n')+'\r\n';
}
/* Pole circle icons, drawn here as real PNG files and bundled into every
   KMZ/ZIP (icons/…). Google's hosted paddle icons would need internet and
   their tinting is unreliable, so the colored circles travel with the file.
   The PNG writer uses uncompressed (stored) zlib blocks — tiny images, no
   library needed. */
function adler32(bytes){let a=1,b=0;for(let i=0;i<bytes.length;i++){a=(a+bytes[i])%65521;b=(b+a)%65521;}return ((b<<16)|a)>>>0;}
function pngBytes(width,height,rgba){
  const raw=[];
  for(let y=0;y<height;y++){raw.push(0);for(let x=0;x<width*4;x++)raw.push(rgba[y*width*4+x]);}
  const rawBytes=new Uint8Array(raw);
  const zlib=[0x78,0x01];
  for(let i=0;i<rawBytes.length||i===0;i+=65535){
    const block=rawBytes.subarray(i,i+65535);
    zlib.push(i+65535>=rawBytes.length?1:0,block.length&255,(block.length>>8)&255,
      (~block.length)&255,((~block.length)>>8)&255);
    for(const b of block)zlib.push(b);
    if(!rawBytes.length)break;
  }
  const ad=adler32(rawBytes);
  zlib.push((ad>>24)&255,(ad>>16)&255,(ad>>8)&255,ad&255);
  const u32be=v=>[(v>>24)&255,(v>>16)&255,(v>>8)&255,v&255];
  const chunk=(type,data)=>{
    const typeBytes=[...type].map(c=>c.charCodeAt(0));
    return [].concat(u32be(data.length),typeBytes,data,u32be(crc32(new Uint8Array(typeBytes.concat(data)))));
  };
  return new Uint8Array([].concat([137,80,78,71,13,10,26,10],
    chunk('IHDR',[].concat(u32be(width),u32be(height),[8,6,0,0,0])),
    chunk('IDAT',zlib),chunk('IEND',[])));
}
function circleIconPng(rgb){
  const size=64,rgba=new Uint8Array(size*size*4),c=(size-1)/2;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const d=Math.hypot(x-c,y-c);let px=null;
    if(d<=23)px=rgb;else if(d<=27)px=[17,17,17];else if(d<=29)px=[255,255,255];
    if(px){const i=(y*size+x)*4;rgba[i]=px[0];rgba[i+1]=px[1];rgba[i+2]=px[2];rgba[i+3]=255;}
  }
  return pngBytes(size,size,rgba);
}
function kmlIconPath(disposition){return 'icons/pole-'+disposition.toLowerCase()+'.png';}
function kmlIconEntries(){
  return DISPOSITIONS.map(d=>({name:kmlIconPath(d),data:circleIconPng(DISPOSITION_COLORS[d].rgb)}))
    .concat([{name:'icons/blank.png',data:pngBytes(1,1,new Uint8Array(4))}]);
}
function detailsDescription(rows){
  return rows.filter(r=>r[1]!==''&&r[1]!=null)
    .map(r=>'<b>'+xmlEsc(r[0])+':</b> '+xmlEsc(r[1])).join('<br/>');
}
/* Google Earth file: one folder per layer, so Javier can toggle existing,
   removal, and new work on and off. Spans and anchors whose GPS is missing
   can't be drawn, so they stay in the app list and CSVs until GPS exists. */
function buildKml(poles,photoPathByPole,spans,anchors){
  const far=farOffIds(poles),byId=polesById(poles);
  let s='<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>\n';
  s+='<name>Field Design Pro design</name>\n';
  for(const d of DISPOSITIONS){
    const c=DISPOSITION_COLORS[d].kml;
    s+='<Style id="pole-'+d+'"><IconStyle><scale>0.9</scale><Icon><href>'+kmlIconPath(d)+'</href></Icon></IconStyle>'
      +'<LabelStyle><scale>1</scale></LabelStyle></Style>\n';
    s+='<Style id="check-'+d+'"><IconStyle><scale>1.3</scale><Icon><href>'+kmlIconPath(d)+'</href></Icon></IconStyle>'
      +'<LabelStyle><color>'+DISPOSITION_COLORS.Removal.kml+'</color><scale>1.2</scale></LabelStyle></Style>\n';
    s+='<Style id="span-'+d+'"><LineStyle><color>'+c+'</color><width>4</width></LineStyle></Style>\n';
    s+='<Style id="anchor-'+d+'"><LineStyle><color>'+c+'</color><width>3</width></LineStyle></Style>\n';
    /* Google Earth won't draw a name along a line, so each span also gets a
       midpoint point with an invisible icon; its name is the visible label. */
    s+='<Style id="spanLabel-'+d+'"><IconStyle><scale>0.1</scale><Icon><href>icons/blank.png</href></Icon></IconStyle>'
      +'<LabelStyle><color>'+c+'</color><scale>1.1</scale></LabelStyle></Style>\n';
  }
  for(const d of DISPOSITIONS){
    s+='<Folder><name>'+d+' poles</name>\n';
    for(const p of poles.filter(x=>hasGps(x)&&dispositionOf(x)===d)){
      const check=far.has(p.id);
      const photos=(photoPathByPole&&photoPathByPole[p.id])||[];
      let desc=detailsDescription(poleDetailsText(p));
      for(const ph of photos)desc+='<br/><img src="'+xmlEsc(ph)+'" width="480"/>';
      s+='<Placemark><name>'+xmlEsc(p.poleNumber)+(check?' — CHECK PIN':'')+'</name>'
        +'<styleUrl>#'+(check?'check-':'pole-')+d+'</styleUrl>'
        +'<description><![CDATA['+desc+']]></description>'
        +'<Point><coordinates>'+(+p.longitude)+','+(+p.latitude)+',0</coordinates></Point></Placemark>\n';
    }
    s+='</Folder>\n';
  }
  s+='<Folder><name>Spans</name>\n';
  for(const span of spans||[]){
    const{from,to}=spanEnds(span,byId);
    if(!hasGps(from)||!hasGps(to))continue;
    const d=dispositionOf(span),label=spanDisplayLabel(span,from,to);
    const desc=detailsDescription([['Span',spanLabelOf(span,from,to)],
      ['From Pole',from.poleNumber],['To Pole',to.poleNumber],['Disposition',d],
      ['Distance',formatFeet(distanceFeet(from,to))],['Notes',span.notes]]);
    s+='<Placemark><name>'+xmlEsc(label)+'</name><styleUrl>#span-'+d+'</styleUrl>'
      +'<description><![CDATA['+desc+']]></description>'
      +'<LineString><tessellate>1</tessellate><coordinates>'
      +(+from.longitude)+','+(+from.latitude)+',0 '+(+to.longitude)+','+(+to.latitude)+',0'
      +'</coordinates></LineString></Placemark>\n';
    const midLat=(+from.latitude+ +to.latitude)/2,midLon=(+from.longitude+ +to.longitude)/2;
    s+='<Placemark><name>'+xmlEsc(label)+'</name><styleUrl>#spanLabel-'+d+'</styleUrl>'
      +'<description><![CDATA['+desc+']]></description>'
      +'<Point><coordinates>'+midLon+','+midLat+',0</coordinates></Point></Placemark>\n';
  }
  s+='</Folder>\n<Folder><name>Anchors</name>\n';
  const anchorCount={};
  for(const a of anchors||[]){
    const pole=byId[a.poleId],ground=anchorGroundPoint(pole,a);
    if(!ground)continue;
    anchorCount[a.poleId]=(anchorCount[a.poleId]||0)+1;
    const d=dispositionOf(a);
    const name='Pole '+pole.poleNumber+' anchor '+anchorCount[a.poleId]+' — '+a.leadFeet+' ft '+d.toLowerCase();
    const desc=detailsDescription([['Pole',pole.poleNumber],['Disposition',d],
      ['Guy Lead Length',a.leadFeet+' ft'],['Bearing',a.bearingDeg+'°'],
      ['Anchor Latitude',ground.lat.toFixed(6)],['Anchor Longitude',ground.lon.toFixed(6)],
      ['Notes',a.notes]]);
    const arc=anchorArcPoints(ground,+a.bearingDeg)
      .map(p=>p.lon+','+p.lat+',0').join(' ');
    s+='<Placemark><name>'+xmlEsc(name)+'</name><styleUrl>#anchor-'+d+'</styleUrl>'
      +'<description><![CDATA['+desc+']]></description><MultiGeometry>'
      +'<LineString><tessellate>1</tessellate><coordinates>'
      +(+pole.longitude)+','+(+pole.latitude)+',0 '+ground.lon+','+ground.lat+',0</coordinates></LineString>'
      +'<LineString><tessellate>1</tessellate><coordinates>'+arc+'</coordinates></LineString>'
      +'</MultiGeometry></Placemark>\n';
  }
  s+='</Folder>\n';
  return s+'</Document></kml>\n';
}
/* Plain data for both map views (in-app preview and pole-map.html), so the
   two can't drift apart on colors or labels. */
function designMapData(poles,spans,anchors){
  const far=farOffIds(poles),byId=polesById(poles);
  return{
    poles:poles.map(p=>({label:String(p.poleNumber||''),lat:hasGps(p)?+p.latitude:null,
      lon:hasGps(p)?+p.longitude:null,check:far.has(p.id),job:p.jobNumber||'',disp:dispositionOf(p)})),
    spans:(spans||[]).map(span=>{
      const{from,to}=spanEnds(span,byId);
      return{label:spanDisplayLabel(span,from,to),disp:dispositionOf(span),
        from:hasGps(from)?[+from.latitude,+from.longitude]:null,
        to:hasGps(to)?[+to.latitude,+to.longitude]:null};}),
    anchors:(anchors||[]).map(a=>{
      const pole=byId[a.poleId],g=anchorGroundPoint(pole,a);
      return{label:'Pole '+((pole&&pole.poleNumber)||'?')+' anchor — '+a.leadFeet+' ft at '+a.bearingDeg+'°',
        disp:dispositionOf(a),bearing:numOrNull(a.bearingDeg)||0,
        lat:hasGps(pole)?+pole.latitude:null,lon:hasGps(pole)?+pole.longitude:null,
        glat:g?g.lat:null,glon:g?g.lon:null};})
  };
}
/* Self-contained pole-map.html: satellite tiles online, plain plotted fallback offline. */
function buildPoleMapHtml(poles,spans,anchors){
  const json=JSON.stringify(designMapData(poles,spans,anchors)).replace(/</g,'\\u003c');
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
  +'<meta name="viewport" content="width=device-width,initial-scale=1"><title>Design Map</title>'
  +'<style>*{box-sizing:border-box}body{font-family:-apple-system,Roboto,Arial,sans-serif;margin:14px;color:#111}h1{font-size:26px}'
  +'button{font:inherit;font-weight:800;border:3px solid #111;border-radius:12px;padding:12px 18px;min-height:54px;background:#ffd400}'
  +'#map{position:relative;height:70vh;border:3px solid #111;border-radius:14px;overflow:hidden;background:#e8e4d8;margin:12px 0}'
  +'#map img.tile{position:absolute;width:256px;height:256px}#map svg{position:absolute;left:0;top:0;z-index:2}'
  +'.pin{position:absolute;transform:translate(-50%,-100%);background:#ffd400;border:2px solid #111;border-radius:999px;padding:2px 8px;font-weight:900;font-size:14px;white-space:nowrap;z-index:3}'
  +'.polepin{position:absolute;transform:translate(-10px,-50%);z-index:3;display:flex;align-items:center;gap:3px}'
  +'.polepin .dot{width:20px;height:20px;border-radius:50%;border:3px solid #111;box-shadow:0 0 0 2px #fff;flex:none}'
  +'.polepin .lab,.spanlab{background:rgba(255,255,255,.92);border:2px solid #111;border-radius:999px;padding:1px 7px;font-weight:900;font-size:13px;white-space:nowrap}'
  +'.polepin.check .lab{background:#c40000;color:#fff}'
  +'.spanlab{position:absolute;transform:translate(-50%,-50%);z-index:3}'
  +'.attrib{position:absolute;right:4px;bottom:4px;background:rgba(255,255,255,.9);font-size:11px;padding:2px 6px;z-index:4}'
  +'.legend span{display:inline-block;margin-right:14px;font-weight:800}'
  +'.legend i{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid #111;vertical-align:-2px;margin-right:5px}'
  +'</style></head><body><h1>Design Map</h1>'
  +'<p class="legend"><span><i style="background:#00a651"></i>Existing</span>'
  +'<span><i style="background:#e00000"></i>Removal</span>'
  +'<span><i style="background:#0066ff"></i>New</span></p>'
  +'<p>Satellite imagery needs internet. With no signal, use Plain — the design and the lists still work offline.</p>'
  +'<button id="toggle" type="button">Plain</button><div id="map"></div><div id="list"></div>'
  +'<script>var DATA='+json+';var mode="satellite";'
  +'var COLORS={Existing:"#00a651",Removal:"#e00000",New:"#0066ff"};'
  +'function esc(s){return String(s).replace(/[&<>"\']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;","\'":"&#39;"}[c]})}'
  +'function pts(){var out=DATA.poles.filter(function(p){return p.lat!==null});'
  +'DATA.anchors.forEach(function(a){if(a.glat!==null)out.push({lat:a.glat,lon:a.glon})});return out}'
  +'function merc(lat,lon,z){var s=256*Math.pow(2,z);var x=(lon+180)/360*s;var sl=Math.sin(lat*Math.PI/180);var y=(0.5-Math.log((1+sl)/(1-sl))/(4*Math.PI))*s;return[x,y]}'
  +'function line(svg,pts,color,w){var pl=document.createElementNS("http://www.w3.org/2000/svg","polyline");'
  +'pl.setAttribute("points",pts);pl.setAttribute("fill","none");pl.setAttribute("stroke",color);'
  +'pl.setAttribute("stroke-width",w);pl.setAttribute("stroke-linecap","round");svg.appendChild(pl)}'
  +'function render(){var map=document.getElementById("map");map.innerHTML="";var all=pts();'
  +'document.getElementById("toggle").textContent=mode==="satellite"?"Plain":"Satellite";'
  +'if(!all.length){map.innerHTML="<p style=\\"padding:16px\\">No GPS pins.</p>";list();return}'
  +'var W=map.clientWidth||800,H=map.clientHeight||500,z=18;'
  +'while(z>3){var xs=all.map(function(p){return merc(p.lat,p.lon,z)[0]}),ys=all.map(function(p){return merc(p.lat,p.lon,z)[1]});'
  +'if(Math.max.apply(null,xs)-Math.min.apply(null,xs)<W-90&&Math.max.apply(null,ys)-Math.min.apply(null,ys)<H-90)break;z--}'
  +'var cx=all.reduce(function(a,p){return a+merc(p.lat,p.lon,z)[0]},0)/all.length,cy=all.reduce(function(a,p){return a+merc(p.lat,p.lon,z)[1]},0)/all.length;'
  +'var ox=W/2-cx,oy=H/2-cy;'
  +'function xy(lat,lon){var m=merc(lat,lon,z);return[m[0]+ox,m[1]+oy]}'
  +'if(mode==="satellite"){var x0=Math.floor((cx-W/2)/256),x1=Math.floor((cx+W/2)/256),y0=Math.floor((cy-H/2)/256),y1=Math.floor((cy+H/2)/256),loaded=0,failed=0,total=0;'
  +'for(var tx=x0;tx<=x1;tx++)for(var ty=y0;ty<=y1;ty++){total++;var img=document.createElement("img");img.className="tile";'
  +'img.style.left=(tx*256+ox)+"px";img.style.top=(ty*256+oy)+"px";'
  +'img.onload=function(){loaded++};img.onerror=function(){failed++;if(failed>=total&&!loaded){mode="plain";render()}};'
  +'img.src="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/"+z+"/"+ty+"/"+tx;map.appendChild(img)}'
  +'var at=document.createElement("div");at.className="attrib";at.textContent="'+ESRI_ATTRIBUTION+'";map.appendChild(at)}'
  +'var svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("width",W);svg.setAttribute("height",H);map.appendChild(svg);'
  +'DATA.spans.forEach(function(sp){if(!sp.from||!sp.to)return;var a=xy(sp.from[0],sp.from[1]),b=xy(sp.to[0],sp.to[1]);'
  +'line(svg,a[0]+","+a[1]+" "+b[0]+","+b[1],COLORS[sp.disp],4);'
  +'var d=document.createElement("div");d.className="spanlab";d.style.left=((a[0]+b[0])/2)+"px";d.style.top=((a[1]+b[1])/2)+"px";'
  +'d.style.color=COLORS[sp.disp];d.textContent=sp.label;map.appendChild(d)});'
  +'DATA.anchors.forEach(function(an){if(an.glat===null)return;var a=xy(an.lat,an.lon),g=xy(an.glat,an.glon);'
  +'line(svg,a[0]+","+a[1]+" "+g[0]+","+g[1],COLORS[an.disp],3);'
  +'var ang=Math.hypot(g[0]-a[0],g[1]-a[1])>=1?Math.atan2(g[1]-a[1],g[0]-a[0]):(an.bearing-90)*Math.PI/180,arc="";'
  +'for(var i=0;i<=12;i++){var t=ang-Math.PI/2+i*Math.PI/12;arc+=(g[0]+10*Math.cos(t))+","+(g[1]+10*Math.sin(t))+" "}'
  +'line(svg,arc,COLORS[an.disp],3)});'
  +'DATA.poles.forEach(function(p){if(p.lat===null)return;var m=xy(p.lat,p.lon);var d=document.createElement("div");'
  +'d.className="polepin"+(p.check?" check":"");d.style.left=m[0]+"px";d.style.top=m[1]+"px";'
  +'d.innerHTML="<span class=\\"dot\\" style=\\"background:"+COLORS[p.disp]+"\\"></span><span class=\\"lab\\"></span>";'
  +'d.querySelector(".lab").textContent=p.label+(p.check?" — CHECK PIN":"");map.appendChild(d)});'
  +'list()}'
  +'function list(){var h="<h2>Poles</h2><ol>";DATA.poles.forEach(function(p){h+="<li>"+esc(p.label)+" — "+p.disp+(p.lat===null?" — no GPS (missing)":" — "+p.lat+", "+p.lon)+(p.check?" — CHECK PIN":"")+"</li>"});h+="</ol>";'
  +'if(DATA.spans.length){h+="<h2>Spans</h2><ol>";DATA.spans.forEach(function(s){h+="<li>"+esc(s.label)+" — "+s.disp+"</li>"});h+="</ol>"}'
  +'if(DATA.anchors.length){h+="<h2>Anchors</h2><ol>";DATA.anchors.forEach(function(a){h+="<li>"+esc(a.label)+" — "+a.disp+(a.glat===null?" — pole GPS missing":"")+"</li>"});h+="</ol>"}'
  +'document.getElementById("list").innerHTML=h}'
  +'document.getElementById("toggle").onclick=function(){mode=mode==="satellite"?"plain":"satellite";render()};'
  +'window.onresize=render;render();<\/script></body></html>';
}
/* ZIP writer: store method (no compression), CRC32. entries: [{name,data:Uint8Array}] */
const CRC_TABLE=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=0xFFFFFFFF;for(let i=0;i<bytes.length;i++)c=CRC_TABLE[(c^bytes[i])&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
function zipStore(entries){
  const enc=new TextEncoder();const chunks=[];const central=[];let offset=0;
  const u16=v=>[v&255,(v>>8)&255],u32=v=>[v&255,(v>>8)&255,(v>>16)&255,(v>>24)&255];
  for(const e of entries){
    const name=enc.encode(e.name),data=e.data,crc=crc32(data);
    const local=new Uint8Array([].concat(u32(0x04034b50),u16(20),u16(0x0800),u16(0),u16(0),u16(0x21),
      u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0)));
    chunks.push(local,name,data);
    central.push(new Uint8Array([].concat(u32(0x02014b50),u16(20),u16(20),u16(0x0800),u16(0),u16(0),u16(0x21),
      u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset))),name);
    offset+=local.length+name.length+data.length;
  }
  let centralSize=0;for(const c of central)centralSize+=c.length;
  const end=new Uint8Array([].concat(u32(0x06054b50),u16(0),u16(0),u16(entries.length),u16(entries.length),
    u32(centralSize),u32(offset),u16(0)));
  const all=chunks.concat(central,[end]);
  const total=all.reduce((a,c)=>a+c.length,0);const out=new Uint8Array(total);let pos=0;
  for(const c of all){out.set(c,pos);pos+=c.length;}
  return out;
}
function exportZipName(scope,dateStr){
  const d=dateStr||new Date().toISOString().slice(0,10);
  if(scope&&scope.type==='job')return 'field-inspection-job-'+sanitizeId(scope.job)+'-'+d+'.zip';
  if(scope&&scope.type==='nojob')return 'field-inspection-no-job-'+d+'.zip';
  return 'field-inspection-'+d+'.zip';
}
if(typeof module!=='undefined'&&module.exports){
  module.exports={ASSEMBLIES,EQUIPMENT,COMM_ATTACHMENTS,DEFECTS,
    POLE_CSV_COLUMNS,polePhotoName,renamedPolePhotos,
    guyWireExport,polesCsv,buildKml,buildPoleMapHtml,crc32,zipStore,exportZipName,farOffIds,
    DISPOSITIONS,DISPOSITION_COLORS,SPAN_CSV_COLUMNS,ANCHOR_CSV_COLUMNS,dispositionOf,distanceFeet,
    formatFeet,spanLabelOf,spanDisplayLabel,destinationPoint,anchorGroundPoint,anchorArcPoints,
    spansCsv,anchorsCsv,kmlIconEntries,designMapData,hasGps,polesById,spanEnds};
}

/* ---------- browser app ---------- */
if(typeof document!=='undefined'){
const $=sel=>document.querySelector(sel);
const appEl=document.getElementById('app');
let poles=[],photos=[],spans=[],anchors=[]; // photos: metadata+blob
let view={name:'home'};let search='';let showFilter='all';let exportScope='all';
let mapMode='satellite';let lastMap=null;let lastExport=null;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
const nowIso=()=>new Date().toISOString();
function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',4200);}

/* IndexedDB */
function dbOpen(){return new Promise((res,rej)=>{
  const r=indexedDB.open('field-design-pro',2);
  r.onupgradeneeded=()=>{const db=r.result;
    if(!db.objectStoreNames.contains('poles'))db.createObjectStore('poles',{keyPath:'id'});
    /* No locates store: underground locates stay in the first app
       (Javier, 2026-12-18). A leftover store on an old device is ignored. */
    if(!db.objectStoreNames.contains('photos')){
      const ph=db.createObjectStore('photos',{keyPath:'id'});ph.createIndex('owner','ownerId');}
    /* v1 design records. Existing poles keep working untouched: a pole with
       no disposition on it reads as Existing everywhere. */
    if(!db.objectStoreNames.contains('spans'))db.createObjectStore('spans',{keyPath:'id'});
    if(!db.objectStoreNames.contains('anchors'))db.createObjectStore('anchors',{keyPath:'id'});};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
async function dbAll(store){const db=await dbOpen();return new Promise((res,rej)=>{
  const rq=db.transaction(store).objectStore(store).getAll();
  rq.onsuccess=()=>res(rq.result||[]);rq.onerror=()=>rej(rq.error);});}
async function dbPut(store,val){const db=await dbOpen();return new Promise((res,rej)=>{
  const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(val);
  tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);});}
async function dbDel(store,id){const db=await dbOpen();return new Promise((res,rej)=>{
  const tx=db.transaction(store,'readwrite');tx.objectStore(store).delete(id);
  tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);});}
async function loadAll(){
  poles=(await dbAll('poles')).sort((a,b)=>String(a.poleNumber).localeCompare(String(b.poleNumber),undefined,{numeric:true}));
  photos=(await dbAll('photos')).sort((a,b)=>(a.created||0)-(b.created||0));
  spans=(await dbAll('spans')).sort((a,b)=>String(a.updatedAt).localeCompare(String(b.updatedAt)));
  anchors=(await dbAll('anchors')).sort((a,b)=>String(a.updatedAt).localeCompare(String(b.updatedAt)));
}
const photosFor=(type,id)=>photos.filter(p=>p.ownerType===type&&p.ownerId===id);
const currentJob=()=>localStorage.getItem('fdp-currentJobNumber')||'';
function jobsList(){return [...new Set(poles.map(p=>p.jobNumber).filter(Boolean))].sort();}
function scopePoles(scopeVal){
  if(scopeVal==='all')return poles;
  if(scopeVal==='nojob')return poles.filter(p=>!p.jobNumber);
  return poles.filter(p=>p.jobNumber===scopeVal);
}
/* Spans and anchors follow their poles into a job scope. A span needs both
   poles in scope, so a span between two jobs shows only under All jobs. */
function scopeSpans(scopeVal){
  const ids=new Set(scopePoles(scopeVal).map(p=>p.id));
  return spans.filter(s=>ids.has(s.fromPoleId)&&ids.has(s.toPoleId));
}
function scopeAnchors(scopeVal){
  const ids=new Set(scopePoles(scopeVal).map(p=>p.id));
  return anchors.filter(a=>ids.has(a.poleId));
}
function scopeObj(scopeVal){
  if(scopeVal==='all')return{type:'all'};
  if(scopeVal==='nojob')return{type:'nojob'};
  return{type:'job',job:scopeVal};
}
/* Javier's model (2026-12-18): the two start buttons are two different jobs.
   Existing Pole inventories a pole that's already out there, and that pole
   can flip between Existing and Removal anytime. New Pole is a pole he's
   adding in the design — blue by construction, and it has no condition or
   defects because it isn't in the ground yet. */
function blankPole(kind){const isDesign=kind==='new';
  return{id:uid(),poleNumber:'',jobNumber:currentJob(),disposition:isDesign?'New':'Existing',
  poleSize:'',poleClass:'',poleYear:'',
  latitude:'',longitude:'',assemblies:[],equipment:[],serviceAttachments:'',transformerType:'',
  transformerSize:'',transformerDetails:'',guyQty:'',guyWireSize:'',guyLeadLength:'',anchorQty:'',
  commAttachments:[],commContacts:'',commNotes:'',defects:[],defectNotes:'',
  condition:isDesign?'':'Not checked',
  status:'In progress',notes:'',updatedAt:nowIso(),_isNew:true};}
function blankSpan(){return{id:uid(),fromPoleId:poles[0]?poles[0].id:'',toPoleId:poles[1]?poles[1].id:'',
  label:'',disposition:'New',notes:'',updatedAt:nowIso(),_isNew:true};}
function blankAnchor(poleId){return{id:uid(),poleId,disposition:'New',leadFeet:'',bearingDeg:'',
  notes:'',updatedAt:nowIso(),_isNew:true};}
function chipsHtml(field,options,selected){
  return '<div class="chips">'+options.map(o=>
    '<button type="button" class="chip" data-chip="'+field+'" data-value="'+esc(o)+'" aria-pressed="'+(selected.includes(o))+'">'+esc(o)+'</button>').join('')+'</div>';
}
function fieldHtml(label,id,value,attrs){
  return '<label for="'+id+'">'+esc(label)+'</label><input id="'+id+'" value="'+esc(value==null?'':value)+'" '+(attrs||'')+'>';
}
function selectHtml(label,id,options,value){
  return '<label for="'+id+'">'+esc(label)+'</label><select id="'+id+'">'+
    options.map(o=>'<option'+(o===value?' selected':'')+'>'+esc(o)+'</option>').join('')+'</select>';
}
function gpsHtml(rec){
  return '<h3>GPS (decimal degrees)</h3><div class="row">'
    +'<div>'+fieldHtml('Latitude','f-latitude',rec.latitude,'inputmode="decimal" placeholder="29.424122"')+'</div>'
    +'<div>'+fieldHtml('Longitude','f-longitude',rec.longitude,'inputmode="decimal" placeholder="-98.493628"')+'</div></div>'
    +'<button type="button" class="btn-yellow btn-block" id="gps-btn">Get GPS / Refresh GPS</button>'
    +'<p class="muted small" id="gps-msg">Auto-capture, or type coordinates by hand.</p>';
}
function photosHtml(type,rec,heading){
  const list=photosFor(type,rec.id);
  return '<h3>'+esc(heading||'Photos')+' ('+list.length+')</h3><div class="row">'
    +'<button type="button" class="btn-yellow" id="take-photo">Take photo</button>'
    +'<button type="button" class="btn-black" id="camera-roll">Camera roll</button></div>'
    +'<input type="file" id="photo-camera" accept="image/*" capture="environment" class="hidden">'
    +'<input type="file" id="photo-roll" accept="image/*" multiple class="hidden">'
    +'<div class="photos">'+list.map(p=>{
        const url=p._url||(p._url=URL.createObjectURL(p.blob));
        return '<div class="photo"><img src="'+url+'" alt="'+esc(p.name)+'"><div class="meta">'+esc(p.name)+'</div>'
          +'<button type="button" class="btn-red" data-del-photo="'+p.id+'">Delete photo</button></div>';}).join('')
    +'</div>';
}
function jobOptions(selected,allLabel){
  let h='<option value="all"'+(selected==='all'?' selected':'')+'>'+allLabel+'</option>';
  for(const j of jobsList())h+='<option value="'+esc(j)+'"'+(selected===j?' selected':'')+'>Job '+esc(j)+'</option>';
  h+='<option value="nojob"'+(selected==='nojob'?' selected':'')+'>No job number</option>';
  return h;
}

function renderHome(){
  view={name:'home'};
  const job=currentJob();
  const shown=scopePoles(showFilter).filter(p=>{
    if(!search)return true;
    const hay=JSON.stringify(p).toLowerCase();return hay.includes(search.toLowerCase());});
  const shownSpans=scopeSpans(showFilter);
  const expPoles=scopePoles(exportScope);
  const mapReady=expPoles.some(hasGps);
  appEl.innerHTML=
  '<header class="top"><h1>Field Design Pro</h1><p>Preliminary line design — poles, spans &amp; anchors</p></header>'
  +'<section class="card"><h2>Current job number</h2>'
  +(job?'<p><span class="badge">Job '+esc(job)+'</span></p>':'<p class="muted">No job number set. Poles you add will have no job number.</p>')
  +fieldHtml('Job number','job-input',job,'placeholder="Example JOB-1042" autocomplete="off"')
  +'<div class="row"><button type="button" class="btn-yellow" id="set-job">Set job</button>'
  +(job?'<button type="button" id="clear-job">Clear</button>':'')+'</div>'
  +'<button type="button" class="btn-yellow btn-block" id="existing-pole">Existing Pole</button>'
  +'<p class="muted small">Inventory a pole that\'s already out there — call out what\'s on it. You can mark it for removal later.</p>'
  +'<button type="button" class="btn-black btn-block" id="new-pole">New Pole</button>'
  +'<p class="muted small">Add a pole in the design — pick where it\'s going, then build what you\'re putting there.</p></section>'

  +'<section class="card"><h2>Poles ('+shown.length+')</h2>'
  +fieldHtml('Search poles','search',search,'placeholder="Pole, job, equipment, defect..."')
  +'<label for="show-filter">Show poles from</label><select id="show-filter">'+jobOptions(showFilter,'All jobs')+'</select>'
  +(shown.length?shown.map(p=>{
      const ph=photosFor('pole',p.id);
      return '<div class="pole-card"><h3>Pole '+esc(p.poleNumber||'(no number)')+'</h3>'
      +(p.jobNumber?'<span class="badge">Job '+esc(p.jobNumber)+'</span>':'')
      +dispositionBadge(p)+'<span class="badge">'+esc(p.status)+'</span>'+(p.condition?'<span class="badge">'+esc(p.condition)+'</span>':'')
      +'<p class="muted">'+(hasGps(p)?esc(p.latitude)+', '+esc(p.longitude):'No GPS yet')
      +' · '+ph.length+' photo'+(ph.length===1?'':'s')
      +(anchorsFor(p.id).length?' · '+anchorsFor(p.id).length+' anchor'+(anchorsFor(p.id).length===1?'':'s'):'')+'</p>'
      +(p.equipment.length?'<p>'+esc(joinList(p.equipment))+'</p>':'')
      +(p.commAttachments.length||p.commContacts?'<p>Comm: '+esc(joinList(p.commAttachments))
        +(p.commContacts?' · '+esc(p.commContacts)+' contacts':'')+'</p>':'')
      +(p.defects.length?'<p>Defects: '+esc(joinList(p.defects))+'</p>':'')
      +'<div class="row"><button type="button" class="btn-yellow" data-open-pole="'+p.id+'">Open pole</button>'
      +'<button type="button" class="btn-red" data-delete-pole="'+p.id+'">Delete pole</button></div></div>';
    }).join(''):'<p class="muted">No poles here yet. Tap Existing Pole to inventory the line, or New Pole to add one in the design.</p>')
  +'</section>'

  +'<section class="card"><h2>Spans ('+shownSpans.length+')</h2>'
  +'<p class="muted small">Spans follow the "Show poles from" choice above. Distances come from the pole GPS and update by themselves when a pole moves.</p>'
  +(poles.length>=2?'<button type="button" class="btn-yellow btn-block" id="new-span">New Span</button>'
    :'<p class="muted">Add at least two poles, then you can string a span between them.</p>')
  +(shownSpans.length?shownSpans.map(span=>{
      const ends=spanEnds(span,polesById(poles));
      return '<div class="pole-card"><h3>'+esc(spanDisplayLabel(span,ends.from,ends.to))+'</h3>'
      +dispositionBadge(span)
      +(span.notes?'<p>'+esc(span.notes)+'</p>':'')
      +'<div class="row"><button type="button" class="btn-yellow" data-open-span="'+span.id+'">Open span</button>'
      +'<button type="button" class="btn-red" data-delete-span="'+span.id+'">Delete span</button></div></div>';
    }).join(''):'<p class="muted">No spans here yet.</p>')
  +'</section>'

  +'<section class="card"><h2>Export</h2>'
  +'<label for="export-scope">Export which job?</label><select id="export-scope">'+jobOptions(exportScope,'All jobs')+'</select>'
  +'<p class="muted">'+expPoles.length+' pole(s), '+scopeSpans(exportScope).length+' span(s), '+scopeAnchors(exportScope).length+' anchor(s) in this export.</p>'
  +'<button type="button" class="btn-green btn-block" id="export-btn">Export &amp; email inspection (ZIP)</button>'
  +'<button type="button" class="btn-yellow btn-block" id="map-btn"'+(mapReady?'':' disabled')+'>Build Map / KML</button>'
  +(mapReady?'':'<p class="muted small">Build Map / KML turns on when a pole in this export has GPS.</p>')
  +'<div id="export-result"></div><div id="map-result"></div></section>'
  +'<p class="muted small">Standalone copy: your records and photos stay in this browser on this device. Export often to back them up.</p>';
  window.scrollTo(0,0);
  bindHome();
}
function bindHome(){
  $('#set-job').onclick=()=>{localStorage.setItem('fdp-currentJobNumber',$('#job-input').value.trim());toast('Job number set. Poles you add will use it.');renderHome();};
  const clear=$('#clear-job');if(clear)clear.onclick=()=>{localStorage.removeItem('fdp-currentJobNumber');renderHome();};
  $('#existing-pole').onclick=()=>renderPoleForm(blankPole('existing'));
  $('#new-pole').onclick=()=>renderPoleForm(blankPole('new'));
  $('#search').oninput=e=>{search=e.target.value;const pos=e.target.selectionStart;renderHome();const s=$('#search');s.focus();s.setSelectionRange(pos,pos);};
  $('#show-filter').onchange=e=>{showFilter=e.target.value;renderHome();};
  $('#export-scope').onchange=e=>{exportScope=e.target.value;renderHome();};
  appEl.querySelectorAll('[data-open-pole]').forEach(b=>b.onclick=()=>{
    const p=poles.find(x=>x.id===b.dataset.openPole);if(p)renderPoleForm(JSON.parse(JSON.stringify(p)));});
  appEl.querySelectorAll('[data-delete-pole]').forEach(b=>b.onclick=()=>confirmDeletePole(b.dataset.deletePole));
  const newSpan=document.getElementById('new-span');
  if(newSpan)newSpan.onclick=()=>renderSpanForm(blankSpan());
  appEl.querySelectorAll('[data-open-span]').forEach(b=>b.onclick=()=>{
    const span=spans.find(x=>x.id===b.dataset.openSpan);if(span)renderSpanForm(JSON.parse(JSON.stringify(span)));});
  appEl.querySelectorAll('[data-delete-span]').forEach(b=>b.onclick=()=>confirmDeleteSpan(b.dataset.deleteSpan));
  $('#export-btn').onclick=()=>doExport().catch(err=>toast('Export failed: '+err.message));
  const mb=$('#map-btn');if(mb&&!mb.disabled)mb.onclick=()=>doBuildMap().catch(err=>toast('Map failed: '+err.message));
}

function confirmDialog(message,yesLabel){
  return new Promise(resolve=>{
    const overlay=document.createElement('div');
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:60;display:flex;align-items:center;justify-content:center;padding:18px';
    overlay.innerHTML='<div class="card" style="max-width:480px;width:100%"><p style="font-size:20px;font-weight:700"></p>'
      +'<button type="button" class="btn-red btn-block" data-yes>'+yesLabel+'</button>'
      +'<button type="button" class="btn-block" data-no>Cancel</button></div>';
    overlay.querySelector('p').textContent=message;
    overlay.querySelector('[data-yes]').onclick=()=>{overlay.remove();resolve(true);};
    overlay.querySelector('[data-no]').onclick=()=>{overlay.remove();resolve(false);};
    document.body.appendChild(overlay);
  });
}
async function confirmDeletePole(id){
  const p=poles.find(x=>x.id===id);if(!p)return;
  const ph=photosFor('pole',id);
  const poleAnchors=anchorsFor(id);
  const poleSpans=spans.filter(x=>x.fromPoleId===id||x.toPoleId===id);
  if(!(await confirmDialog('Delete pole '+p.poleNumber+' and its '+ph.length+' photo(s)'
    +(poleAnchors.length?', '+poleAnchors.length+' anchor(s)':'')
    +(poleSpans.length?', '+poleSpans.length+' span(s) touching it':'')
    +'? This cannot be undone.','Yes, delete')))return;
  for(const photo of ph)await dbDel('photos',photo.id);
  for(const a of poleAnchors)await dbDel('anchors',a.id);
  for(const span of poleSpans)await dbDel('spans',span.id);
  await dbDel('poles',id);await loadAll();toast('Pole deleted.');renderHome();
}

function readChips(rec){
  appEl.querySelectorAll('[data-chip]').forEach(btn=>{
    btn.onclick=()=>{
      const f=btn.dataset.chip,v=btn.dataset.value;
      const arr=rec[f];const i=arr.indexOf(v);
      if(i>=0)arr.splice(i,1);else arr.push(v);
      btn.setAttribute('aria-pressed',String(i<0));
      if(f==='equipment')toggleTransformer(rec);
      autosaveDraft(rec);
    };});
}
function toggleTransformer(rec){
  const sec=document.getElementById('transformer-section');if(!sec)return;
  sec.classList.toggle('hidden',!(rec.equipment.includes('Transformer')||rec.equipment.includes('Step-down transformer')));
}
function autosaveDraft(rec){
  try{localStorage.setItem('fdp-draft-'+(view.name),JSON.stringify(rec));}catch(e){}
}
function bindGps(onFix){
  const btn=document.getElementById('gps-btn');if(!btn)return;
  btn.onclick=()=>{
    const msg=document.getElementById('gps-msg');
    if(!navigator.geolocation){msg.textContent='GPS is not available here. Type coordinates by hand.';return;}
    msg.textContent='Getting GPS...';btn.disabled=true;
    navigator.geolocation.getCurrentPosition(pos=>{
      document.getElementById('f-latitude').value=pos.coords.latitude.toFixed(6);
      document.getElementById('f-longitude').value=pos.coords.longitude.toFixed(6);
      msg.textContent='GPS saved (±'+Math.round(pos.coords.accuracy)+' m). Tap again to refresh.';
      btn.disabled=false;if(onFix)onFix();
    },err=>{
      msg.textContent='GPS failed ('+err.message+'). Check location permission, or type coordinates by hand.';
      btn.disabled=false;
    },{enableHighAccuracy:true,timeout:20000,maximumAge:0});
  };
}
async function fileToJpeg(file){
  try{
    const bmp=await createImageBitmap(file);
    const scale=Math.min(1,2560/Math.max(bmp.width,bmp.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(bmp.width*scale);canvas.height=Math.round(bmp.height*scale);
    canvas.getContext('2d').drawImage(bmp,0,0,canvas.width,canvas.height);
    const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',0.88));
    if(blob)return blob;
  }catch(e){/* fall through to original file */}
  return file;
}
function bindPhotos(type,rec,rerender){
  const cam=document.getElementById('photo-camera'),roll=document.getElementById('photo-roll');
  document.getElementById('take-photo').onclick=()=>cam.click();
  document.getElementById('camera-roll').onclick=()=>roll.click();
  const add=async files=>{
    if(!files||!files.length)return;
    // Photos need the pole saved first so they attach to a real pole.
    const saved=await saveRecord(rec,{stay:true,silent:true});
    if(!saved)return;
    let seq=photosFor(type,rec.id).length;
    for(const file of files){
      seq+=1;
      const blob=await fileToJpeg(file);
      const name=polePhotoName(rec.poleNumber,seq);
      await dbPut('photos',{id:uid(),ownerType:type,ownerId:rec.id,name,blob,created:Date.now()+seq});
    }
    await loadAll();toast(files.length+' photo(s) added.');rerender();
  };
  cam.onchange=()=>add([...cam.files]);
  roll.onchange=()=>add([...roll.files]);
  appEl.querySelectorAll('[data-del-photo]').forEach(b=>b.onclick=async()=>{
    if(!(await confirmDialog('Delete this photo?','Yes, delete')))return;
    await dbDel('photos',b.dataset.delPhoto);await loadAll();rerender();});
}
function collectPole(rec){
  const v=id=>{const el=document.getElementById(id);return el?el.value.trim():'';};
  Object.assign(rec,{poleNumber:v('f-poleNumber'),jobNumber:v('f-jobNumber'),poleSize:v('f-poleSize'),
    poleClass:v('f-poleClass'),poleYear:v('f-poleYear'),latitude:v('f-latitude'),longitude:v('f-longitude'),
    serviceAttachments:v('f-serviceAttachments'),transformerType:v('f-transformerType'),
    transformerSize:v('f-transformerSize'),transformerDetails:v('f-transformerDetails'),
    guyQty:v('f-guyQty'),guyWireSize:v('f-guyWireSize'),guyLeadLength:v('f-guyLeadLength'),
    anchorQty:v('f-anchorQty'),commContacts:v('f-commContacts'),commNotes:v('f-commNotes'),
    defectNotes:v('f-defectNotes'),condition:v('f-condition'),status:v('f-status'),notes:v('f-notes')});
  return rec;
}
async function saveRecord(rec,opts){
  opts=opts||{};
  collectPole(rec);
  if(!rec.poleNumber){toast('Type the pole number first — photos are named by it.');return false;}
  const wasNew=!!rec._isNew;delete rec._isNew;rec.updatedAt=nowIso();
  await dbPut('poles',rec);
  await loadAll();
  // Editing a pole number renames its photos to match.
  const renamed=renamedPolePhotos(photosFor('pole',rec.id),rec.poleNumber);
  for(const p of renamed){const {_url,...stored}=p;await dbPut('photos',stored);}
  await loadAll();
  localStorage.removeItem('fdp-draft-pole');
  if(!opts.silent)toast('Saved.');
  if(opts.stay)return true;
  if(wasNew){ // first save stays so photos can be added
    toast('Saved — now add photos, then Save pole & back to first screen.');
    renderPoleForm(rec);
  }else renderHome();
  return true;
}
/* The two pole forms. Existing Pole inventories a pole that's already out
   there; the only design question on it is staying or coming out, and that
   switch stays live forever, because Javier might not know during inventory
   whether a pole will actually be removed. New Pole starts with where the
   pole is going, then builds what's going there — no pole year, defects, or
   condition, since it isn't in the ground yet. */
function newPoleLocationHtml(rec){
  return '<h3>Where is this pole going?</h3>'
  +'<p class="muted small">Stand at the spot and capture GPS, or tap the spot on the map. Drag the map to move it, tap to place the blue pole, and tap again anywhere to move it. Satellite imagery needs internet; Plain works offline.</p>'
  +'<button type="button" class="btn-yellow btn-block" id="gps-btn">Get GPS / Refresh GPS</button>'
  +'<p class="muted small" id="gps-msg">GPS puts the pole where you\'re standing. The map works from the truck.</p>'
  +'<div class="row"><button type="button" id="pick-mode">Plain</button>'
  +'<button type="button" id="pick-zoom-out" aria-label="Zoom out">Zoom −</button>'
  +'<button type="button" id="pick-zoom-in" aria-label="Zoom in">Zoom +</button></div>'
  +'<div class="mapwrap pick" id="pick-map"></div>'
  +'<p class="notice" id="pick-msg"></p>'
  +'<div class="row"><div>'+fieldHtml('Latitude','f-latitude',rec.latitude,'inputmode="decimal" placeholder="29.424122"')+'</div>'
  +'<div>'+fieldHtml('Longitude','f-longitude',rec.longitude,'inputmode="decimal" placeholder="-98.493628"')+'</div></div>';
}
/* Tap-to-place map for a new pole. Same Esri tiles and plain fallback as the
   design map, centered on the poles already in this job so the new pole
   lands in context; with no poles yet it tries the current GPS, and the
   chosen decimal lat/long always shows in the fields below the map. */
function bindLocationPicker(rec){
  const wrap=document.getElementById('pick-map');if(!wrap)return null;
  let ref=poles.filter(p=>p.id!==rec.id&&hasGps(p)&&(!rec.jobNumber||p.jobNumber===rec.jobNumber));
  if(!ref.length)ref=poles.filter(p=>p.id!==rec.id&&hasGps(p));
  let center=hasGps(rec)?{lat:+rec.latitude,lon:+rec.longitude}
    :ref.length?{lat:ref.reduce((a,p)=>a+ +p.latitude,0)/ref.length,
                 lon:ref.reduce((a,p)=>a+ +p.longitude,0)/ref.length}
    :{lat:29.424122,lon:-98.493628};
  let z=hasGps(rec)?18:ref.length?17:14;
  let mode='satellite';
  const chosen=()=>hasGps(rec)?{lat:+rec.latitude,lon:+rec.longitude}:null;
  const showMsg=()=>{
    const c=chosen();
    document.getElementById('pick-msg').textContent=c
      ?'New pole at '+c.lat.toFixed(6)+', '+c.lon.toFixed(6)+'. Tap the map again, or refresh GPS, to move it.'
      :'No location yet — tap the map where the pole is going, or capture GPS standing at the spot.';
    document.getElementById('pick-mode').textContent=mode==='satellite'?'Plain':'Satellite';
  };
  const draw=()=>{
    wrap.innerHTML='';
    const W=wrap.clientWidth||700,H=wrap.clientHeight||420;
    const m=merc(center.lat,center.lon,z),cx=m[0],cy=m[1],ox=W/2-cx,oy=H/2-cy;
    const xy=(lat,lon)=>{const q=merc(lat,lon,z);return[q[0]+ox,q[1]+oy];};
    if(mode==='satellite'){
      let loaded=0,failed=0,total=0;
      for(let tx=Math.floor((cx-W/2)/256);tx<=Math.floor((cx+W/2)/256);tx++)
        for(let ty=Math.floor((cy-H/2)/256);ty<=Math.floor((cy+H/2)/256);ty++){
          total++;const img=document.createElement('img');img.className='tile';img.alt='';
          img.style.left=(tx*256+ox)+'px';img.style.top=(ty*256+oy)+'px';
          img.onload=()=>loaded++;
          img.onerror=()=>{failed++;if(failed>=total&&!loaded){mode='plain';toast('Satellite imagery needs internet — showing plain map.');draw();}};
          img.src=ESRI_TILES.replace('{z}',z).replace('{y}',ty).replace('{x}',tx);
          wrap.appendChild(img);}
      const at=document.createElement('div');at.className='attrib';at.textContent=ESRI_ATTRIBUTION;wrap.appendChild(at);
    }
    for(const p of ref){
      const q=xy(+p.latitude,+p.longitude);const d=document.createElement('div');
      d.className='polepin';d.style.left=q[0]+'px';d.style.top=q[1]+'px';
      d.innerHTML='<span class="dot" style="background:'+DISPOSITION_COLORS[dispositionOf(p)].hex+'"></span><span class="lab"></span>';
      d.querySelector('.lab').textContent=p.poleNumber;wrap.appendChild(d);}
    const c=chosen();
    if(c){
      const q=xy(c.lat,c.lon);const d=document.createElement('div');
      d.className='polepin pickpin';d.style.left=q[0]+'px';d.style.top=q[1]+'px';
      d.innerHTML='<span class="dot" style="background:'+DISPOSITION_COLORS.New.hex+'"></span><span class="lab"></span>';
      d.querySelector('.lab').textContent=rec.poleNumber||'New pole';wrap.appendChild(d);
    }
    showMsg();
  };
  const setLocation=(lat,lon)=>{
    rec.latitude=lat.toFixed(6);rec.longitude=lon.toFixed(6);
    document.getElementById('f-latitude').value=rec.latitude;
    document.getElementById('f-longitude').value=rec.longitude;
    autosaveDraft(rec);draw();
  };
  /* Drag moves the map; a tap that doesn't travel places the pole. */
  let down=null;
  wrap.onpointerdown=e=>{down={x:e.clientX,y:e.clientY};
    if(wrap.setPointerCapture&&e.pointerId!=null)try{wrap.setPointerCapture(e.pointerId);}catch(err){}};
  wrap.onpointerup=e=>{
    if(!down)return;
    const dx=e.clientX-down.x,dy=e.clientY-down.y;down=null;
    const rect=wrap.getBoundingClientRect();
    const W=wrap.clientWidth||rect.width||700,H=wrap.clientHeight||rect.height||420;
    const m=merc(center.lat,center.lon,z);
    if(Math.hypot(dx,dy)>8){center=unmerc(m[0]-dx,m[1]-dy,z);draw();return;}
    const pt=unmerc(m[0]+(e.clientX-rect.left-W/2),m[1]+(e.clientY-rect.top-H/2),z);
    setLocation(pt.lat,pt.lon);
  };
  document.getElementById('pick-mode').onclick=()=>{mode=mode==='satellite'?'plain':'satellite';draw();};
  document.getElementById('pick-zoom-in').onclick=()=>{z=Math.min(19,z+1);draw();};
  document.getElementById('pick-zoom-out').onclick=()=>{z=Math.max(3,z-1);draw();};
  ['f-latitude','f-longitude'].forEach(id=>document.getElementById(id).addEventListener('change',()=>{
    collectPole(rec);if(hasGps(rec))center={lat:+rec.latitude,lon:+rec.longitude};draw();}));
  draw();
  if(!hasGps(rec)&&!ref.length&&navigator.geolocation){
    /* Nothing to center on yet: borrow the current GPS for the view only.
       It doesn't place the pole — Javier still taps or captures GPS. */
    navigator.geolocation.getCurrentPosition(pos=>{
      center={lat:pos.coords.latitude,lon:pos.coords.longitude};z=17;draw();
    },()=>{},{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
  }
  return{refresh(){collectPole(rec);
    if(hasGps(rec))center={lat:+rec.latitude,lon:+rec.longitude};draw();}};
}
function renderPoleForm(rec){
  view={name:'pole',id:rec.id};
  const isNew=!!rec._isNew;
  const isDesign=dispositionOf(rec)==='New';
  appEl.innerHTML='<header class="top"><h1>'
  +(isNew?(isDesign?'New Pole':'Existing Pole'):'Pole '+esc(rec.poleNumber))+'</h1>'
  +'<p>'+(isDesign?'A pole you\'re adding in the design':'A pole that\'s already out there')+'</p></header>'
  +'<button type="button" class="btn-block" id="back-btn">Back to first screen</button>'
  +'<section class="card">'
  +(isDesign?newPoleLocationHtml(rec)+'<h3>What are you putting there?</h3>':'')
  +fieldHtml('Pole Number','f-poleNumber',rec.poleNumber,'placeholder="Example 10482" autocomplete="off"')
  +fieldHtml('Job Number','f-jobNumber',rec.jobNumber,'placeholder="Example JOB-1042" autocomplete="off"')
  +(isDesign
    ?'<p><span class="badge disp-New">New</span> <span class="muted small">Blue on every map and in Google Earth.</span></p>'
    :dispositionHtml(rec,'Staying or coming out?',['Existing','Removal'])
      +'<p class="muted small">You don\'t have to know yet. Inventory the pole now and come back anytime — flipping this only changes its color, nothing else about the pole.</p>')
  +'<h3>Pole size'+(isDesign?' &amp; class':', class &amp; year')+'</h3><div class="row"><div>'
  +fieldHtml('Pole size','f-poleSize',rec.poleSize,'placeholder="45 ft"')+'</div><div>'
  +fieldHtml('Pole class','f-poleClass',rec.poleClass,'placeholder="2"')+'</div>'
  +(isDesign?'':'<div>'+fieldHtml('Pole year','f-poleYear',rec.poleYear,'inputmode="numeric" placeholder="2007"')+'</div>')
  +'</div>'
  +(isDesign?'':gpsHtml(rec))
  +'<h3>Assemblies</h3>'+chipsHtml('assemblies',ASSEMBLIES,rec.assemblies)
  +'<h3>Equipment</h3>'+chipsHtml('equipment',EQUIPMENT,rec.equipment)
  +fieldHtml('Number of service attachments','f-serviceAttachments',rec.serviceAttachments,'inputmode="numeric"')
  +'<div id="transformer-section"><h3>Transformer</h3>'
  +selectHtml('Transformer type','f-transformerType',[''].concat(TRANSFORMER_TYPES),rec.transformerType)
  +fieldHtml('Transformer size / kVA','f-transformerSize',rec.transformerSize,'placeholder="25"')
  +fieldHtml('Transformer details / tag','f-transformerDetails',rec.transformerDetails,'')
  +'</div>'
  +'<h3>Guys &amp; anchors</h3><div class="row"><div>'
  +fieldHtml('Number of guys','f-guyQty',rec.guyQty,'inputmode="numeric"')+'</div><div>'
  +fieldHtml('Guy wire size','f-guyWireSize',rec.guyWireSize,'placeholder="3/8"')+'</div></div><div class="row"><div>'
  +fieldHtml('Guy lead length','f-guyLeadLength',rec.guyLeadLength,'placeholder="20 ft"')+'</div><div>'
  +fieldHtml('Number of anchors','f-anchorQty',rec.anchorQty,'inputmode="numeric"')+'</div></div>'
  +'<h3>Communications</h3><p class="muted small">Identifying communication attachments</p>'
  +chipsHtml('commAttachments',COMM_ATTACHMENTS,rec.commAttachments)
  +fieldHtml('Number of communication contacts','f-commContacts',rec.commContacts,'inputmode="numeric"')
  +'<label for="f-commNotes">Communication notes</label><textarea id="f-commNotes">'+esc(rec.commNotes)+'</textarea>'
  +(isDesign?''
    :'<h3>Defects / condition</h3>'+chipsHtml('defects',DEFECTS,rec.defects)
      +'<label for="f-defectNotes">Defect notes</label><textarea id="f-defectNotes">'+esc(rec.defectNotes)+'</textarea>'
      +selectHtml('Overall condition','f-condition',CONDITIONS,rec.condition))
  +selectHtml('Status','f-status',POLE_STATUSES,rec.status)
  +'<label for="f-notes">Notes</label><textarea id="f-notes">'+esc(rec.notes)+'</textarea>'
  +'<h3>Anchors on this pole ('+anchorsFor(rec.id).length+')</h3>'
  +'<p class="muted small">Each anchor draws in Google Earth as a guy line off this pole with a half circle where it goes in the ground.</p>'
  +anchorsFor(rec.id).map(a=>'<div class="pole-card"><h3>'+esc(a.leadFeet)+' ft at '+esc(a.bearingDeg)+'°</h3>'
      +dispositionBadge(a)+(a.notes?'<p>'+esc(a.notes)+'</p>':'')
      +'<button type="button" class="btn-yellow btn-block" data-open-anchor="'+a.id+'">Open anchor</button></div>').join('')
  +'<button type="button" class="btn-black btn-block" id="new-anchor">Add anchor</button>'
  +photosHtml('pole',rec,isDesign?'Photos of the spot':null)
  +'<button type="button" class="btn-green btn-block" id="save-btn">'
  +(isNew?'Save pole — then add photos':'Save pole &amp; back to first screen')+'</button>'
  +(!isNew?'<button type="button" class="btn-red btn-block" id="delete-btn">Delete this pole</button>':'')
  +'</section>';
  window.scrollTo(0,0);
  toggleTransformer(rec);readChips(rec);
  const picker=isDesign?bindLocationPicker(rec):null;
  bindGps(picker?picker.refresh:null);
  bindDisposition(rec,()=>{collectPole(rec);autosaveDraft(rec);});
  /* Anchor screens work from the saved pole, so save first — same as photos. */
  document.getElementById('new-anchor').onclick=async()=>{
    if(await saveRecord(rec,{stay:true,silent:true}))renderAnchorForm(blankAnchor(rec.id),rec);};
  appEl.querySelectorAll('[data-open-anchor]').forEach(b=>b.onclick=async()=>{
    const a=anchors.find(x=>x.id===b.dataset.openAnchor);
    if(a&&await saveRecord(rec,{stay:true,silent:true}))
      renderAnchorForm(JSON.parse(JSON.stringify(a)),rec);});
  bindPhotos('pole',rec,()=>renderPoleForm(rec));
  appEl.querySelectorAll('input,textarea,select').forEach(el=>el.addEventListener('input',()=>{collectPole(rec);autosaveDraft(rec);}));
  document.getElementById('back-btn').onclick=()=>renderHome();
  document.getElementById('save-btn').onclick=()=>saveRecord(rec);
  const del=document.getElementById('delete-btn');
  if(del)del.onclick=()=>confirmDeletePole(rec.id);
}

/* ---------- spans & anchors (Field Design Pro v1) ---------- */
function dispositionBadge(rec){
  const d=dispositionOf(rec);
  return '<span class="badge disp-'+d+'">'+d+'</span>';
}
function dispositionHtml(rec,heading,options){
  return '<h3>'+esc(heading||'Disposition')+'</h3><div class="disp-row">'
    +(options||DISPOSITIONS).map(d=>'<button type="button" class="disp-btn" data-disposition="'+d+'" aria-pressed="'
      +(dispositionOf(rec)===d)+'"><span class="disp-dot disp-'+d+'"></span>'+d+'</button>').join('')
    +'</div>';
}
function bindDisposition(rec,onChange){
  appEl.querySelectorAll('[data-disposition]').forEach(btn=>{
    btn.onclick=()=>{
      rec.disposition=btn.dataset.disposition;
      appEl.querySelectorAll('[data-disposition]').forEach(b=>
        b.setAttribute('aria-pressed',String(b===btn)));
      if(onChange)onChange();
    };});
}
const anchorsFor=poleId=>anchors.filter(a=>a.poleId===poleId);
function poleOptions(selectedId){
  return poles.map(p=>'<option value="'+p.id+'"'+(p.id===selectedId?' selected':'')+'>Pole '
    +esc(p.poleNumber)+(p.jobNumber?' (Job '+esc(p.jobNumber)+')':'')+' — '+dispositionOf(p)+'</option>').join('');
}
function renderSpanForm(rec){
  view={name:'span',id:rec.id};
  const isNew=!!rec._isNew;
  appEl.innerHTML='<header class="top"><h1>'+(isNew?'New Span':'Span')+'</h1>'
  +'<p>A span of wire from one pole to another</p></header>'
  +'<button type="button" class="btn-block" id="back-btn">Back to first screen</button>'
  +'<section class="card">'
  +'<label for="f-fromPole">From pole</label><select id="f-fromPole">'+poleOptions(rec.fromPoleId)+'</select>'
  +'<label for="f-toPole">To pole</label><select id="f-toPole">'+poleOptions(rec.toPoleId)+'</select>'
  +'<p class="notice" id="span-distance"></p>'
  +fieldHtml('Span label (optional)','f-label',rec.label,'placeholder="Leave blank and it reads 1 to 2" autocomplete="off"')
  +dispositionHtml(rec,'Disposition — what happens to this wire?')
  +'<label for="f-notes">Notes</label><textarea id="f-notes">'+esc(rec.notes)+'</textarea>'
  +'<button type="button" class="btn-green btn-block" id="save-btn">Save span &amp; back to first screen</button>'
  +(!isNew?'<button type="button" class="btn-red btn-block" id="delete-btn">Delete this span</button>':'')
  +'</section>';
  window.scrollTo(0,0);
  const collect=()=>{
    rec.fromPoleId=document.getElementById('f-fromPole').value;
    rec.toPoleId=document.getElementById('f-toPole').value;
    rec.label=document.getElementById('f-label').value.trim();
    rec.notes=document.getElementById('f-notes').value.trim();
  };
  const showDistance=()=>{
    collect();
    const{from,to}=spanEnds(rec,polesById(poles));
    const d=distanceFeet(from,to);
    document.getElementById('span-distance').textContent=
      rec.fromPoleId===rec.toPoleId?'Pick two different poles.'
      :d==null?'Distance unknown — a pole here has no GPS yet. It fills in by itself once both poles have GPS.'
      :'Pole to pole: '+formatFeet(d);
  };
  bindDisposition(rec);
  ['f-fromPole','f-toPole','f-label'].forEach(id=>
    document.getElementById(id).addEventListener('input',showDistance));
  showDistance();
  document.getElementById('back-btn').onclick=()=>renderHome();
  document.getElementById('save-btn').onclick=async()=>{
    collect();
    if(rec.fromPoleId===rec.toPoleId){toast('Pick two different poles for the span.');return;}
    delete rec._isNew;rec.updatedAt=nowIso();
    await dbPut('spans',rec);await loadAll();toast('Span saved.');renderHome();
  };
  const del=document.getElementById('delete-btn');
  if(del)del.onclick=()=>confirmDeleteSpan(rec.id);
}
async function confirmDeleteSpan(id){
  const span=spans.find(x=>x.id===id);if(!span)return;
  const{from,to}=spanEnds(span,polesById(poles));
  if(!(await confirmDialog('Delete span '+spanLabelOf(span,from,to)+'? The poles stay.','Yes, delete')))return;
  await dbDel('spans',id);await loadAll();toast('Span deleted.');renderHome();
}
const COMPASS=[['N',0],['NE',45],['E',90],['SE',135],['S',180],['SW',225],['W',270],['NW',315]];
function renderAnchorForm(rec,pole){
  view={name:'anchor',id:rec.id};
  const isNew=!!rec._isNew;
  const backToPole=()=>{
    const fresh=poles.find(p=>p.id===pole.id);
    if(fresh)renderPoleForm(JSON.parse(JSON.stringify(fresh)));else renderHome();
  };
  appEl.innerHTML='<header class="top"><h1>'+(isNew?'New Anchor':'Anchor')+'</h1>'
  +'<p>Pole '+esc(pole.poleNumber)+'</p></header>'
  +'<button type="button" class="btn-block" id="back-btn">Back to pole '+esc(pole.poleNumber)+'</button>'
  +'<section class="card">'
  +dispositionHtml(rec,'Disposition — what happens to this anchor?')
  +fieldHtml('Guy lead length (feet)','f-leadFeet',rec.leadFeet,'inputmode="decimal" placeholder="Example 34"')
  +'<p class="muted small">Normally 1:1 with the pole above ground — a 40 ft pole set 6 ft deep gets its anchor at 34 ft.</p>'
  +fieldHtml('Direction from the pole (degrees)','f-bearingDeg',rec.bearingDeg,'inputmode="decimal" placeholder="0 = north, 90 = east"')
  +'<div class="chips">'+COMPASS.map(c=>'<button type="button" class="chip" data-bearing="'+c[1]+'">'+c[0]+' '+c[1]+'°</button>').join('')+'</div>'
  +'<p class="notice" id="anchor-point"></p>'
  +'<label for="f-notes">Notes</label><textarea id="f-notes" placeholder="Shortened anchor, no room for 1:1, and so on">'+esc(rec.notes)+'</textarea>'
  +'<button type="button" class="btn-green btn-block" id="save-btn">Save anchor &amp; back to the pole</button>'
  +(!isNew?'<button type="button" class="btn-red btn-block" id="delete-btn">Delete this anchor</button>':'')
  +'</section>';
  window.scrollTo(0,0);
  const collect=()=>{
    rec.leadFeet=document.getElementById('f-leadFeet').value.trim();
    rec.bearingDeg=document.getElementById('f-bearingDeg').value.trim();
    rec.notes=document.getElementById('f-notes').value.trim();
  };
  const showPoint=()=>{
    collect();
    const g=anchorGroundPoint(pole,rec);
    document.getElementById('anchor-point').textContent=
      !hasGps(pole)?'This pole has no GPS yet, so the anchor can\'t be placed on the map until it does.'
      :g?'Anchor goes in the ground at '+g.lat.toFixed(6)+', '+g.lon.toFixed(6)+'.'
      :'Type a lead length and a direction, and the ground point shows here.';
  };
  bindDisposition(rec);
  appEl.querySelectorAll('[data-bearing]').forEach(b=>b.onclick=()=>{
    document.getElementById('f-bearingDeg').value=b.dataset.bearing;showPoint();});
  ['f-leadFeet','f-bearingDeg'].forEach(id=>
    document.getElementById(id).addEventListener('input',showPoint));
  showPoint();
  document.getElementById('back-btn').onclick=backToPole;
  document.getElementById('save-btn').onclick=async()=>{
    collect();
    const lead=numOrNull(rec.leadFeet),bearing=numOrNull(rec.bearingDeg);
    if(lead==null||lead<=0){toast('Type the guy lead length in feet.');return;}
    if(bearing==null){toast('Type the direction in degrees, or tap a compass button.');return;}
    rec.leadFeet=String(lead);rec.bearingDeg=String(((bearing%360)+360)%360);
    delete rec._isNew;rec.updatedAt=nowIso();
    await dbPut('anchors',rec);await loadAll();toast('Anchor saved.');backToPole();
  };
  const del=document.getElementById('delete-btn');
  if(del)del.onclick=async()=>{
    if(!(await confirmDialog('Delete this anchor on pole '+pole.poleNumber+'?','Yes, delete')))return;
    await dbDel('anchors',rec.id);await loadAll();toast('Anchor deleted.');backToPole();
  };
}

/* ---------- export & map ---------- */
async function photoBytes(photo){return new Uint8Array(await photo.blob.arrayBuffer());}
function photosMap(type,records){
  const m={};for(const r of records)m[r.id]=photosFor(type,r.id);return m;
}
async function buildExportZip(scopeVal){
  const expPoles=scopePoles(scopeVal);
  const expSpans=scopeSpans(scopeVal),expAnchors=scopeAnchors(scopeVal);
  const enc=new TextEncoder();const entries=[];
  entries.push({name:'poles.csv',data:enc.encode(polesCsv(expPoles,photosMap('pole',expPoles)))});
  if(expSpans.length)entries.push({name:'spans.csv',data:enc.encode(spansCsv(expSpans,expPoles))});
  if(expAnchors.length)entries.push({name:'anchors.csv',data:enc.encode(anchorsCsv(expAnchors,expPoles))});
  const kmlPhotoPaths={};
  for(const p of expPoles){
    kmlPhotoPaths[p.id]=[];
    for(const ph of photosFor('pole',p.id)){
      entries.push({name:'photos/'+ph.name,data:await photoBytes(ph)});
      kmlPhotoPaths[p.id].push('photos/'+ph.name);
    }
  }
  if(expPoles.some(hasGps)){
    entries.push({name:'poles.kml',data:enc.encode(buildKml(expPoles,kmlPhotoPaths,expSpans,expAnchors))});
    entries.push({name:'pole-map.html',data:enc.encode(buildPoleMapHtml(expPoles,expSpans,expAnchors))});
    entries.push(...kmlIconEntries());
  }
  return{name:exportZipName(scopeObj(scopeVal)),bytes:zipStore(entries),poleCount:expPoles.length};
}
async function buildMapFiles(scopeVal){
  const expPoles=scopePoles(scopeVal);
  const enc=new TextEncoder();
  const photoPaths={};const photoEntries=[];
  for(const p of expPoles){photoPaths[p.id]=[];
    for(const ph of photosFor('pole',p.id)){
      photoEntries.push({name:'photos/'+ph.name,data:await photoBytes(ph)});
      photoPaths[p.id].push('photos/'+ph.name);}}
  const expSpans=scopeSpans(scopeVal),expAnchors=scopeAnchors(scopeVal);
  const kml=buildKml(expPoles,photoPaths,expSpans,expAnchors);
  const mapHtml=buildPoleMapHtml(expPoles,expSpans,expAnchors);
  const iconEntries=kmlIconEntries();
  const kmzBytes=zipStore([{name:'doc.kml',data:enc.encode(kml)}].concat(photoEntries,iconEntries));
  const date=new Date().toISOString().slice(0,10);
  const suffix=scopeVal==='all'?'':scopeVal==='nojob'?'-no-job':'-job-'+sanitizeId(scopeVal);
  const zipBytes=zipStore([
    {name:'poles.kmz',data:kmzBytes},
    {name:'poles.kml',data:enc.encode(kml)},
    {name:'pole-map.html',data:enc.encode(mapHtml)}
  ].concat(photoEntries,iconEntries));
  return{poles:expPoles,spans:expSpans,anchors:expAnchors,mapHtml,kmzBytes,zipBytes,
    kmzName:'poles'+suffix+'-'+date+'.kmz',
    zipName:'field-inspection-map'+suffix+'-'+date+'.zip'};
}
function downloadBytes(name,bytes,type){
  const blob=new Blob([bytes],{type:type||'application/zip'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}
async function shareBytes(name,bytes,type){
  const file=new File([bytes],name,{type:type||'application/zip'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){
    await navigator.share({files:[file],title:name});
    return true;
  }
  return false;
}
async function doExport(){
  const out=await buildExportZip(exportScope);
  lastExport=out;
  const result=document.getElementById('export-result');
  let shared=false;
  try{shared=await shareBytes(out.name,out.bytes);}catch(e){if(e.name==='AbortError')shared=true;}
  if(!shared)downloadBytes(out.name,out.bytes);
  result.innerHTML='<div class="notice">Export ready: '+esc(out.name)+' ('+out.poleCount+' poles). '
    +(shared?'Pick Mail in the share sheet to email it.':'Downloaded — attach it to an email.')
    +'</div><div class="row"><button type="button" id="share-again">Share / email ZIP again</button>'
    +'<button type="button" id="download-again">Download ZIP</button>'
    +'<a href="mailto:?subject='+encodeURIComponent('Field inspection export')+'"><button type="button">Open email draft</button></a></div>';
  document.getElementById('share-again').onclick=async()=>{
    if(!(await shareBytes(lastExport.name,lastExport.bytes).catch(()=>false)))
      downloadBytes(lastExport.name,lastExport.bytes);};
  document.getElementById('download-again').onclick=()=>downloadBytes(lastExport.name,lastExport.bytes);
}
function merc(lat,lon,z){const s=256*Math.pow(2,z);const x=(lon+180)/360*s;
  const sl=Math.sin(lat*Math.PI/180);const y=(0.5-Math.log((1+sl)/(1-sl))/(4*Math.PI))*s;return[x,y];}
function unmerc(x,y,z){const s=256*Math.pow(2,z);
  const n=Math.PI-2*Math.PI*y/s;
  return{lat:180/Math.PI*Math.atan(Math.sinh(n)),lon:x/s*360-180};}
function renderMapPreview(container,expPoles,expSpans,expAnchors){
  const DATA=designMapData(expPoles,expSpans,expAnchors);
  const missing=expPoles.filter(p=>!hasGps(p));
  container.innerHTML='<h3>Design map</h3>'
    +'<p class="legend">'+DISPOSITIONS.map(d=>'<span><i style="background:'+DISPOSITION_COLORS[d].hex+'"></i>'+d+'</span>').join('')+'</p>'
    +'<p class="muted small">Satellite imagery needs internet. Plain works offline.</p>'
    +'<div class="row"><button type="button" id="map-satellite">Satellite</button>'
    +'<button type="button" id="map-plain">Plain</button>'
    +'<button type="button" id="map-hide">Hide map</button></div>'
    +'<div class="mapwrap" id="mapwrap"></div>'
    +(missing.length?'<p class="notice">No GPS (missing from map): '+esc(missing.map(p=>p.poleNumber).join(', '))+'</p>':'')
    +'<ol class="pinlist">'+DATA.poles.map(p=>'<li>Pole '+esc(p.label)+' — '+p.disp
      +(p.lat!==null?' — '+p.lat+', '+p.lon:' — no GPS')
      +(p.check?' — <b>CHECK PIN</b>':'')+'</li>').join('')+'</ol>'
    +(DATA.spans.length?'<h3>Spans</h3><ol class="pinlist">'+DATA.spans.map(s=>'<li>'+esc(s.label)+' — '+s.disp+'</li>').join('')+'</ol>':'')
    +(DATA.anchors.length?'<h3>Anchors</h3><ol class="pinlist">'+DATA.anchors.map(a=>'<li>'+esc(a.label)+' — '+a.disp+(a.glat===null?' — pole GPS missing':'')+'</li>').join('')+'</ol>':'')
    +'<div class="row"><button type="button" class="btn-yellow" id="share-map-zip">Share map ZIP again</button>'
    +'<button type="button" class="btn-black" id="share-kmz">KMZ only (with photos)</button>'
    +'<button type="button" id="share-map-html">Map HTML only</button></div>';
  const draw=()=>{
    const wrap=document.getElementById('mapwrap');if(!wrap)return;
    wrap.innerHTML='';
    const pts=DATA.poles.filter(p=>p.lat!==null).concat(
      DATA.anchors.filter(a=>a.glat!==null).map(a=>({lat:a.glat,lon:a.glon})));
    if(!pts.length){wrap.innerHTML='<p style="padding:16px">No GPS pins.</p>';return;}
    const W=wrap.clientWidth||700,H=wrap.clientHeight||420;let z=18;
    while(z>3){
      const xs=pts.map(p=>merc(p.lat,p.lon,z)[0]);
      const ys=pts.map(p=>merc(p.lat,p.lon,z)[1]);
      if(Math.max(...xs)-Math.min(...xs)<W-90&&Math.max(...ys)-Math.min(...ys)<H-90)break;z--;}
    const cx=pts.reduce((a,p)=>a+merc(p.lat,p.lon,z)[0],0)/pts.length;
    const cy=pts.reduce((a,p)=>a+merc(p.lat,p.lon,z)[1],0)/pts.length;
    const ox=W/2-cx,oy=H/2-cy;
    const xy=(lat,lon)=>{const m=merc(lat,lon,z);return[m[0]+ox,m[1]+oy];};
    if(mapMode==='satellite'){
      let loaded=0,failed=0,total=0;
      for(let tx=Math.floor((cx-W/2)/256);tx<=Math.floor((cx+W/2)/256);tx++)
        for(let ty=Math.floor((cy-H/2)/256);ty<=Math.floor((cy+H/2)/256);ty++){
          total++;const img=document.createElement('img');img.className='tile';img.alt='';
          img.style.left=(tx*256+ox)+'px';img.style.top=(ty*256+oy)+'px';
          img.onload=()=>loaded++;
          img.onerror=()=>{failed++;if(failed>=total&&!loaded){mapMode='plain';toast('Satellite imagery needs internet — showing plain map.');draw();}};
          img.src=ESRI_TILES.replace('{z}',z).replace('{y}',ty).replace('{x}',tx);
          wrap.appendChild(img);}
      const at=document.createElement('div');at.className='attrib';at.textContent=ESRI_ATTRIBUTION;wrap.appendChild(at);
    }
    /* The design itself draws over satellite and plain alike. The old line
       joining poles in list order is gone — only real spans draw now. */
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('width',W);svg.setAttribute('height',H);wrap.appendChild(svg);
    const line=(points,color,w)=>{
      const pl=document.createElementNS('http://www.w3.org/2000/svg','polyline');
      pl.setAttribute('points',points);pl.setAttribute('fill','none');
      pl.setAttribute('stroke',color);pl.setAttribute('stroke-width',w);
      pl.setAttribute('stroke-linecap','round');svg.appendChild(pl);};
    for(const sp of DATA.spans){
      if(!sp.from||!sp.to)continue;
      const a=xy(sp.from[0],sp.from[1]),b=xy(sp.to[0],sp.to[1]);
      line(a[0]+','+a[1]+' '+b[0]+','+b[1],DISPOSITION_COLORS[sp.disp].hex,4);
      const d=document.createElement('div');d.className='spanlab';
      d.style.left=((a[0]+b[0])/2)+'px';d.style.top=((a[1]+b[1])/2)+'px';
      d.style.color=DISPOSITION_COLORS[sp.disp].hex;d.textContent=sp.label;wrap.appendChild(d);}
    for(const an of DATA.anchors){
      if(an.glat===null)continue;
      const a=xy(an.lat,an.lon),g=xy(an.glat,an.glon);
      line(a[0]+','+a[1]+' '+g[0]+','+g[1],DISPOSITION_COLORS[an.disp].hex,3);
      const ang=Math.hypot(g[0]-a[0],g[1]-a[1])>=1?Math.atan2(g[1]-a[1],g[0]-a[0]):(an.bearing-90)*Math.PI/180;
      let arc='';
      for(let i=0;i<=12;i++){const t=ang-Math.PI/2+i*Math.PI/12;
        arc+=(g[0]+10*Math.cos(t))+','+(g[1]+10*Math.sin(t))+' ';}
      line(arc,DISPOSITION_COLORS[an.disp].hex,3);}
    for(const p of DATA.poles.filter(x=>x.lat!==null)){
      const m=xy(p.lat,p.lon);const d=document.createElement('div');
      d.className='polepin'+(p.check?' check':'');
      d.style.left=m[0]+'px';d.style.top=m[1]+'px';
      d.innerHTML='<span class="dot" style="background:'+DISPOSITION_COLORS[p.disp].hex+'"></span><span class="lab"></span>';
      d.querySelector('.lab').textContent=p.label+(p.check?' — CHECK PIN':'');wrap.appendChild(d);}
  };
  draw();
  document.getElementById('map-satellite').onclick=()=>{mapMode='satellite';draw();};
  document.getElementById('map-plain').onclick=()=>{mapMode='plain';draw();};
  document.getElementById('map-hide').onclick=()=>{container.innerHTML='';};
  document.getElementById('share-map-zip').onclick=async()=>{
    if(!(await shareBytes(lastMap.zipName,lastMap.zipBytes).catch(()=>false)))
      downloadBytes(lastMap.zipName,lastMap.zipBytes);};
  document.getElementById('share-kmz').onclick=async()=>{
    if(!(await shareBytes(lastMap.kmzName,lastMap.kmzBytes,'application/vnd.google-earth.kmz').catch(()=>false)))
      downloadBytes(lastMap.kmzName,lastMap.kmzBytes,'application/vnd.google-earth.kmz');};
  document.getElementById('share-map-html').onclick=()=>{
    downloadBytes('pole-map.html',new TextEncoder().encode(lastMap.mapHtml),'text/html');};
}
async function doBuildMap(){
  lastMap=await buildMapFiles(exportScope);
  renderMapPreview(document.getElementById('map-result'),lastMap.poles,lastMap.spans,lastMap.anchors);
  let shared=false;
  try{shared=await shareBytes(lastMap.zipName,lastMap.zipBytes);}catch(e){if(e.name==='AbortError')shared=true;}
  if(!shared)toast('Map built — preview below. Use Share map ZIP again to send it.');
}
async function init(){
  await loadAll();renderHome();
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  }
}
init().catch(err=>{appEl.innerHTML='<section class="card"><h2>Could not start</h2><p>'+esc(err.message)+'</p></section>';});
}
