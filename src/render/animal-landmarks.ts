import { CELL_H, keyX, keyY, keyZ } from '@/core/grid';
import { RUSTLE_LAYOUT as R, STORE_FRONT as S, LAB_DOCK, WHIZWAVE_SERVICE as WZ, CAMP_LAYOUT, VENUE_SITES, RUSTLE_ROBOT_STOP, type VenueId } from '@/core/animal-layout';
import { MeshBuilder, meshBounds, type MeshData } from '@/gen/mesh';
import { civicForCells } from '@/core/civic-layout';
import { civicInterior } from './civic-interiors';
import type { ShapePlan, Structure } from '@/resolve/plan';
const FONT: Record<string,string[]> = {
 A:['010','101','111','101','101'], B:['110','101','110','101','110'], C:['011','100','100','100','011'],
 D:['110','101','101','101','110'], E:['111','100','110','100','111'], F:['111','100','110','100','100'],
 G:['011','100','101','101','011'], H:['101','101','111','101','101'], I:['111','010','010','010','111'],
 L:['100','100','100','100','111'], M:['101','111','111','101','101'], N:['101','111','111','111','101'],
 O:['010','101','101','101','010'], R:['110','101','110','101','101'], S:['011','100','010','001','110'],
 T:['111','010','010','010','010'], U:['101','101','101','101','111'], V:['101','101','101','101','010'],
 W:['101','101','111','111','101'], Y:['101','101','010','010','010'], Z:['111','001','010','100','111']
};
export function landmarkMesh(s:Structure, plan:ShapePlan, original:MeshData,interiorStyle=0):MeshData {
 if(s.kind!=='house'||s.cells.length===0)return original;
 const style=plan.world.blocks.get(s.cells[0]!)?.style??0;
 if(style<7||style>10){const civic=civicForCells(plan.world.seed,s.cells,style);return civic?.id===interiorStyle?civicInterior(civic):original;}
 const x0=Math.min(...s.cells.map(keyX)),x1=Math.max(...s.cells.map(keyX))+1;
 const z0=Math.min(...s.cells.map(keyZ)),z1=Math.max(...s.cells.map(keyZ))+1;
 const y0=Math.min(...s.cells.map(keyY))*CELL_H, cx=(x0+x1)/2,cz=(z0+z1)/2;
 const originalRoof=meshBounds(original).max[1];if(!Number.isFinite(originalRoof))return original;
 // Only the four authored single-storey rectangles replace their residential shell.
 const v=VENUE_SITES[style as VenueId];
 const authored=plan.world.seed===1984&&x0===v.x&&z0===v.z&&x1===v.x+v.w&&z1===v.z+v.d&&s.cells.length===v.w*v.d;
 if(!authored)return original;
 const cutaway=authored&&interiorStyle===style;
 const roof=authored?y0+(style===7?1.10:style===9?1.12:style===8?.99:1.08):originalRoof;
 const b=new MeshBuilder({ink:'landmark-'+s.id});if(!authored)b.add(original);
 const box=(color:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{b.setColor(color).setInk(color).box([x-w/2,y,z-d/2],[x+w/2,y+h,z+d/2]);};
 const round=(color:string,x:number,y:number,z:number,r:number,h:number)=>{b.setColor(color).setInk(color);b.translate(x,y,z);b.lathe([[0,0],[r*.9,0],[r,h],[0,h]],{segments:20});b.translate(-x,-y,-z);};
 // Pattern 29 uses the renderer's transparent overlay pass; no opaque wall behind it.
 const glass=(axis:'x'|'z',fixed:number,a:number,d:number,lo:number,hi:number,side:number)=>{
   if(d<=a||hi<=lo)return;
   b.with({color:'#c1e2e1',pattern:29,ink:'clear glass'},()=>{
     const p=(u:number,v:number):[number,number,number]=>axis==='z'?[u,v,fixed]:[fixed,v,u];
     const q=[p(a,lo),p(d,lo),p(d,hi),p(a,hi)] as const;
     if((axis==='z'?1:-1)===side)b.quad(q[0],q[1],q[2],q[3]);else b.quad(q[3],q[2],q[1],q[0]);
   });
 };
 const wall=(axis:'x'|'z',fixed:number,a:number,d:number,side:number,frame:string,base:string,divisions:number,entry=false,open=false)=>{
   const lo=y0+.085,hi=roof-.22,t=.065;
   const beam=(c:string,u:number,v:number,w:number,h:number)=>axis==='z'?box(c,u,v,fixed,w,h,t):box(c,fixed,v,u,t,h,w);
   beam(base,(a+d)/2,y0+.035,d-a,.05);
   if(!cutaway)beam(base,(a+d)/2,hi,d-a,roof-hi);
   if(entry&&axis==='z'&&!cutaway){const center=style===7?x0+1.25:cx,half=.33;for(const [l,h] of [[a,center-half],[center+half,d]]){if(h!>l!){beam(frame,l!,lo,.065,hi-lo);beam(frame,h!,lo,.065,hi-lo);if(!open)glass(axis,fixed,l!+.035,h!-.035,lo,hi,side);}}return;}
   const span=(d-a)/divisions;
   if(!cutaway)for(let i=0;i<=divisions;i++)beam(frame,a+i*span,lo,.065,hi-lo);
   if(cutaway)return;
   for(let i=0;i<divisions;i++){
     const l=a+i*span+.035,r=a+(i+1)*span-.035;
     if(entry&&i===Math.floor(divisions/2)){
       // Open entrance, narrow glass door parked beside the opening.
       if(!open){glass(axis,fixed,l,l+(r-l)*.28,lo,hi,side);beam(frame,l+(r-l)*.28,lo,.028,hi-lo);}
     }else if(!open){glass(axis,fixed,l,r,lo,hi,side);beam(frame,(l+r)/2,lo+.04,r-l,.028);}
   }
 };
 const table=(x:number,z:number,c:string)=>{
   round('#8d745b',x,y0+.045,z,.035,.29);round(c,x,y0+.335,z,.15,.045);
   round('#f6eddb',x,y0+.38,z,.029,.052);
   for(const dx of [-.24,.24]){box('#967b60',x+dx,y0+.04,z,.16,.14,.18);box('#dfc5a0',x+dx,y0+.18,z,.19,.04,.21);box('#a78869',x+dx+Math.sign(dx)*.08,y0+.22,z,.04,.18,.21);}
 };
 if(authored){
   const W=x1-x0,D=z1-z0;
   const frame=style===7?'#896b4f':style===8?'#54705c':style===9?'#88a9b3':'#a38bac';
   const base=style===7?'#f4e6cf':style===8?'#e6ddc2':style===9?'#e4edef':'#efe4ed';
   box(base,cx,y0+.004,cz,W,.045,D);
   // South storefront and both side elevations; north is also glazed for the café.
   wall('z',z1-.035,x0+.035,x1-.035,1,frame,base,style===7?4:3,true,style===8);
   wall('x',x1-.035,z0+.035,z1-.035,1,frame,base,style===7?4:2);
   wall('x',x0+.035,z0+.035,z1-.035,-1,frame,base,style===7?4:2);
   if(style===7)wall('z',z0+.035,x0+.035,x1-.035,-1,frame,base,4,true);
   else {box(base,cx,y0+.05,z0+.055,W-.07,cutaway?.40:roof-y0-.10,.11);box(frame,cx,y0+.19,z0+.12,W-.22,.045,.035);}
   // Illuminated fixtures are wall/desk-mounted so they remain meaningful in cutaway.
   const lamp=style===7?'#ffdc9d':style===9?'#b8f5f1':style===8?'#ffe3ab':'#ffd7e9';
   for(const x of [x0+.20,x1-.20]){
     box(frame,x,y0+.38,z0+.18,.085,.20,.09);
     b.with({pattern:25},()=>box(lamp,x,y0+.55,z0+.23,.10,.09,.08));
   }
   // Low-intensity entrance lights use existing day/night glow grading.
   for(const x of [x0+.15,x1-.15]){box(frame,x,y0+.06,z1+.075,.075,.23,.07);b.with({pattern:25},()=>box(lamp,x,y0+.27,z1+.075,.07,.055,.065));}
   // Small display plinths for delivered merchandise; inventory renderer adds the actual collectible.
   if(style===7)box('#dbbea0',R.display.x,R.display.y-.035,R.display.z,.19,.035,.21);
   if(style===8)box('#d8c6a2',x1-.30,y0+.61,z0+.36,.24,.065,.24);
   if(style===9)box('#dbe7e6',x1-.30,y0+.59,z0+.32,.24,.065,.24);
   // Distinct silhouettes: shallow canopy, timber pavilion, stepped lab, gallery slab.
   if(style===7){
     if(!cutaway&&!authored){box('#c2a584',cx,roof-.07,cz,W+.18,.11,D+.18);
     box('#f0e5d0',cx,roof+.04,cz,W+.04,.045,D+.04);
     for(let i=0;i<5;i++)box('#a78b6b',cx-W/2+.18+i*(W-.36)/4,roof-.12,cz,.05,.06,D+.08);}
     // Open service bar: staff west, guests east, equipment on the side of the counter.
     const c=R.counter,m=R.indoorMachine;
     box('#af9475',c.x,y0+.05,c.z,c.width-.035,c.y-y0-.10,c.depth-.035);
     box('#e7cda7',c.x,c.y-.05,c.z,c.width,.05,c.depth);
     // Low machine: service face opens west toward Milo; customer-facing pickup stays clear.
     box('#52645d',m.x,m.y,m.z,.19,.025,.26);
     box('#9dafb0',m.x+.065,m.y+.025,m.z,.06,.135,.25);
     box('#c0cdca',m.x,m.y+.13,m.z,.19,.04,.27);
     box('#506260',m.x-.10,m.y+.13,m.z,.018,.026,.25);
     box('#a7b6b5',m.x-.04,m.y+.025,m.z,.14,.016,.24);
     for(const dz of [-.05,.05]){
       round('#546967',m.x-.072,m.y+.09,m.z+dz,.028,.04);
       box('#394d4c',m.x-.105,m.y+.09,m.z+dz,.08,.017,.016);
       round('#f8ead5',m.x-.075,m.y+.04,m.z+dz,.021,.032);
     }
     round('#c6d2d2',R.indoorSteam.x,R.indoorSteam.y,R.indoorSteam.z,.008,.07);
     box('#d1d9d8',R.indoorSteam.x-.015,R.indoorSteam.y,R.indoorSteam.z,.032,.009,.009);
     // Side grinder, low pastry case and a clearly open pickup section.
     round('#546967',c.x,c.y,z0+.29,.042,.075);
     round('#83634a',c.x,c.y+.075,z0+.29,.037,.045);
     // Pastry display is moved to the west interior prep counter, away from the front fascia and pickup.
     const bx=x0+.20,bz=z0+1.35;
     box('#9d7755',bx,c.y,bz,.23,.025,.32);
     for(const dz of [-.10,0,.10]){round('#d49a58',bx,c.y+.025,bz+dz,.032,.028);box('#f4d4a2',bx,c.y+.052,bz+dz,.04,.009,.025);}
     glass('x',bx+.115,bz-.16,bz+.16,c.y+.025,c.y+.09,1);
     box('#d3b38f',bx,c.y+.09,bz,.23,.012,.32);
     // Pickup mat, no tall equipment between the two faces.
     box('#82a69a',c.x,c.y+.002,R.pickup.z,.19,.006,.18);
     // Back counter for spare cups, supplies and storage rather than the main machine.
     box('#af9475',x0+.20,y0+.05,z0+1.01,.26,.30,1.03);
     box('#e7cda7',x0+.20,y0+.35,z0+1.01,.28,.05,1.06);
     for(let i=0;i<3;i++)round('#fff3dc',x0+.20,y0+.40,z0+.85+i*.13,.031,.047);
     // Compact ingredient bins and tray: bakery prep shares the existing kitchen.
     for(const [dz,color] of [[.57,'#d6b98e'],[.71,'#e8e0d1']] as const){box(color,x0+.20,y0+.40,z0+dz,.16,.075,.105);box('#f4eee0',x0+.20,y0+.475,z0+dz,.16,.014,.105);}
     // Clear the north entrance and pickup lane; keep seating in the south.
     for(const z of authored?[z1-.45]:[z0+.48,z1-.48])table(x1-.94,z,'#dfbd92');
     if(!cutaway)for(const z of [z0+.58,z1-.58]){box('#725d47',cx,roof-.40,z,.018,.32,.018);b.with({pattern:25},()=>round('#fff1c0',cx,roof-.43,z,.10,.055));}
   }else if(style===9){
     if(!cutaway){box('#dbe9eb',cx,roof-.09,cz,W+.10,.12,D+.10);
     box('#9cbcc2',cx,roof+.03,cz,W-.16,.065,D-.12);
     if(!authored)box('#eaf4f1',x0+.54,roof+.095,cz,.96,.16,.75);}
     // Indoor assembly bench, dual monitors and parts cabinet.
     box('#a5b9bd',x0+.52,y0+.05,cz-.20,.80,.32,.32);
     box('#eff2e9',x0+.52,y0+.37,cz-.20,.84,.05,.35);
     for(const dx of [-.18,.18]){box('#547285',x0+.52+dx,y0+.42,cz-.24,.25,.15,.045);box('#8ec8c9',x0+.52+dx,y0+.44,cz-.213,.21,.11,.01);}
     // Keyboard and parts tray belong inside the technical workspace.
     box('#9eafb7',x0+.40,y0+.422,cz-.09,.22,.012,.075);
     box('#56887c',x0+.75,y0+.422,cz-.09,.15,.014,.08);
     box('#7799a5',x1-.30,y0+.05,cz-.18,.30,.54,.35);
     for(let j=0;j<3;j++)box('#d5e5e4',x1-.30,y0+.13+j*.16,cz+.01,.23,.10,.022);
     // Place the demo pedestal by the east wall, clear of the entry-to-bench aisle.
     round('#9bbabc',x1-.25,y0+.05,cz+.23,.12,.05);
     round('#e1ece6',x1-.25,y0+.10,cz+.23,.075,.18);
     box('#314b61',x1-.25,y0+.21,cz+.30,.12,.055,.025);
     for(const x of [x0+.16,x1-.16])box('#80bbb7',x,y0+.05,cz,.025,.006,.78);
   }else if(style===8){
     if(!cutaway){box('#82987b',cx,roof-.09,cz,W+.22,.10,D+.24);
     for(let i=0;i<7;i++)box('#6d775b',x0-.08+i*(W+.16)/6,roof-.12,cz,.052,.07,D+.25);}
     // Interior racks and folded gear under an open pavilion.
     for(const x of [x0+.28,x1-.28]){
       box('#8e7658',x,y0+.05,cz-.16,.43,.56,.34);
       for(let j=0;j<3;j++){box('#e0c9a5',x,y0+.10+j*.17,cz+.02,.45,.035,.36);
         for(const dx of [-.11,.11])box(['#91a88b','#c5aa80','#91b4b7'][j]!,x+dx,y0+.135+j*.17,cz+.04,.16,.09,.22);}
     }
     // Customer-facing service counter: Kiki stands on the north side, visitors approach from south.
     box('#c8b18b',WZ.x,y0+.05,WZ.z,.43,.30,.20);box('#e3d0a9',WZ.x,y0+.35,WZ.z,.48,.045,.24);
     box('#93ae9b',WZ.x-.12,y0+.395,WZ.z,.13,.012,.09);
     round('#eedfc3',WZ.x+.12,y0+.395,WZ.z,.038,.058);
   }else{
     if(!cutaway){box('#e3d3e8',cx,roof-.07,cz,W+.13,.10,D+.14);
     if(!authored)box('#f6efeb',cx,roof+.03,cz,W-.05,.06,D-.03);}
     // Gallery interior: creative desk, mood board and empty plinths for future products.
     box('#bd9dbf',x0+.44,y0+.05,cz-.20,.73,.32,.35);
     box('#ead7bb',x0+.44,y0+.37,cz-.20,.78,.045,.38);
     box('#f6eee2',x0+.44,y0+.415,cz-.12,.25,.012,.15);
     for(let j=0;j<3;j++)round(['#ac8baf','#8fae9c','#c8a481'][j]!,x0+.72,y0+.415,cz-.26+j*.08,.035,.062);
     box('#f9f0dd',x0+.55,y0+.49,z0+.14,.76,.35,.038);
     for(let j=0;j<3;j++)box(['#cbb5d5','#dec1a2','#a9c3b8'][j]!,x0+.30+j*.25,y0+.55,z0+.17,.18,.20,.012);
     for(let i=0;i<3;i++)round('#e0cadf',x1-.25,y0+.05,z0+.25+i*.24,.085,.22+i*.025);
   }
 }
 // Continuous sloping rectangular rail. Each post is anchored to its own tread.
 const stairRail=(axis:'x'|'z',fixed:number,start:number,run:number,floor:number,rise:number,n:number,c:string)=>{
   const width=.034,height=.24,step=run/n;
   const top=(u:number)=>floor+rise*(.5+(u-start)/step)+height;
   const pt=(u:number,y:number,offset:number):[number,number,number]=>axis==='x'?[u,y,fixed+offset]:[fixed+offset,y,u];
   const a=start+step*.5,d=start+run-step*.5;
   const A=pt(a,top(a),-width/2),B=pt(d,top(d),-width/2),C=pt(d,top(d),width/2),D=pt(a,top(a),width/2);
   const E=pt(a,top(a)-width,-width/2),F=pt(d,top(d)-width,-width/2),G=pt(d,top(d)-width,width/2),H=pt(a,top(a)-width,width/2);
   b.setColor(c).setInk(c);
   // Positive outward winding depends on run direction.
   const face=(a:[number,number,number],d:[number,number,number],e:[number,number,number],f:[number,number,number])=>axis==='x'?b.quad(a,d,e,f):b.quad(f,e,d,a);
   face(A,D,C,B);face(E,F,G,H);face(A,B,F,E);face(D,H,G,C);face(A,E,H,D);face(B,C,G,F);
   for(let i=0;i<n;i++){
     const u=start+(i+.5)*step,y=floor+(i+1)*rise;
     // A foot plate overlaps the tread, the post overlaps the sloping rail.
     if(axis==='x'){box(c,u,y-.008,fixed,.064,.014,.064);box(c,u,y,fixed,.034,height,.034);}
     else{box(c,fixed,y-.008,u,.064,.014,.064);box(c,fixed,y,u,.034,height,.034);}
   }
 };
 // The café staircase occupies the east interior strip. Its last tread meets
 // the roof deck, with a genuine opening in the slab (visual access, not yet nav).
 if(authored&&style===7){
   const top=roof+.085,run=1.35,start=z0+.29,n=12,rise=(top-y0-.05)/n;
   for(let i=0;i<n;i++)box('#b49672',x1-.20,y0+.05,start+(i+.5)*run/n,.30,(i+1)*rise,run/n+.002);
   stairRail('z',x1-.32,start,run,y0+.05,rise,n,'#86684e');
 }
 if(authored&&!cutaway){
   // Shared primitives preserve the original ground anchors and keep all new
   // rooftop furnishings in the same selectable cutaway mesh.
   const deck=style===7?roof+.085:style===9?roof+.095:roof+.03;
   const rail=(x:number,z:number,w:number,d:number,c:string,front=true)=>{
     for(const side of [-1,1]){box(c,x+side*(w/2-.035),deck+.21,z,.035,.035,d-.07);
       for(const dz of [-d/2+.04,0,d/2-.04])box(c,x+side*(w/2-.035),deck,z+dz,.047,.26,.047);}
     for(const side of [-1,1])if(side===-1||front){const gap=side===-1&&(style===8||style===10)? .40:0;box(c,x-gap/2,deck+.21,z+side*(d/2-.035),w-.07-gap,.035,.035);
       for(let i=0;i<5;i++){const px=x-w/2+.05+i*(w-.10-gap)/4;box(c,px,deck-.008,z+side*(d/2-.035),.052,.014,.052);box(c,px,deck,z+side*(d/2-.035),.034,.245,.034);}}
   };
   if(style===8||style===10){
     // Exterior stairs aligned to createLocalVisit. Open north-east railing.
     const n=12,run=1.78,rise=(deck-y0)/n,z=z0-.18;
     for(let i=0;i<n;i++){const x=x0+.10+(i+.5)*run/n;
       box('#b89e7f',x,y0,z,run/n+.002,(i+1)*rise,.32);
       // Rail posts are added as a continuous anchored assembly below.
     }
     box('#b89e7f',x0+1.92,deck-.045,z0-.12,.23,.045,.40);
     stairRail('x',z-.115,x0+.10,run,y0,rise,n,'#7b7768');
   }
   const glow=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>b.with({pattern:25},()=>box(c,x,y,z,w,h,d));
   const planter=(x:number,z:number,c:string)=>{box('#b49873',x,deck,z,.23,.12,.19);for(let i=0;i<3;i++)round(c,x-.075+i*.075,deck+.105,z,.06,.10+(i%2)*.045);};
   if(style===7){
     // Roof slab and east stairwell opening: clear .34 x 1.35 landing approach.
     box('#c3a17d',x0+.80,roof-.045,cz,1.60,.122,2.06);
     box('#c3a17d',x1-.20,roof-.045,z0+.13,.40,.122,.26);
     box('#c3a17d',x1-.20,roof-.045,z1-.17,.40,.13,.34);
     for(let i=0;i<14;i++)box('#d8ba95',x0+.80,deck-.008,z0+.07+i*.14,1.59,.008,.13);
     // Rail around the deck, with a stairwell guard on its west edge.
     rail(cx,cz,1.99,1.99,'#82654b');
     for(let i=0;i<5;i++)box('#82654b',x1-.40,deck,z0+.28+i*.26,.033,.24,.033);
     box('#82654b',x1-.40,deck+.21,z0+.80,.036,.035,1.13);
     for(const z of [z0+.52,z1-.48]){
       const x=x0+.71;
       round('#85684c',x,deck,z,.035,.335);round('#f2d5ad',x,deck+.335,z,.17,.045);
       for(const dx of [-.26,.26]){box('#9a7954',x+dx,deck,z,.16,.18,.19);box('#dbc5a0',x+dx,deck+.18,z,.19,.04,.20);box('#947452',x+dx+Math.sign(dx)*.08,deck+.22,z,.035,.20,.19);}
       round('#fff1db',x-.04,deck+.38,z+.025,.035,.052);
       // Tiny warm table lantern on the actual tabletop, away from the cup.
       round('#92745c',x+.07,deck+.38,z+.04,.027,.018);glow('#ffe1a3',x+.07,deck+.398,z+.04,.035,.053,.035);
       round('#82654b',x,deck+.38,z-.06,.015,.58);
       b.setColor(z<cz?'#168c86':'#e4bc8d').setInk('roof parasol');
       b.translate(x,deck+.96,z-.06);b.lathe([[.26,0],[.19,.07],[0,.12]],{segments:16,capBottom:true});b.translate(-x,-deck-.96,-z+.06);
     }
     for(const x of [x0+.17,x0+1.35])planter(x,z0+.13,'#74946c');
     for(let i=0;i<7;i++)glow('#ffe7b3',x0+.13+i*.235,deck+.255,z1-.04,.035,.035,.035);
   }else if(style===9){
     // Solar and charging bank occupy the west side; the drone pad stays clear.
     const px=x1-.53,pz=cz;
     box('#b1c6cd',x0+.47,deck,z0+.48,.75,.08,.73);
     for(let i=0;i<2;i++)for(let j=0;j<2;j++)box('#345b78',x0+.30+i*.34,deck+.08,z0+.31+j*.34,.30,.035,.30);
     round('#536e7c',px,deck,pz,.39,.026);
     b.with({color:'#b6e7df',ink:'landing ring'},()=>{b.translate(px,deck+.028,pz);b.lathe([[.32,0],[.35,0]],{segments:32});b.translate(-px,-deck-.028,-pz);});
     for(const dx of [-.105,.105])box('#e6f4e9',px+dx,deck+.029,pz,.044,.007,.29);
     box('#e6f4e9',px,deck+.029,pz,.22,.007,.045);
     // The drone is a live instance owned by the rooftop flight controller.
     for(const dx of [-.38,.38])for(const dz of [-.39,.39])glow('#9ceee0',px+dx,deck+.025,pz+dz,.038,.035,.038);
     round('#788f9e',x0+.12,deck,z0+.13,.028,.38);round('#b8dde1',x0+.12,deck+.37,z0+.13,.06,.07);
   }else if(style===8){
     // A shallow outdoor soak pool, timber deck and reclining chairs.
     box('#c8ad82',cx,roof+.004,cz,1.94,.026,.94);
     for(let i=0;i<6;i++)box('#d8bd95',cx,deck-.003,z0+.11+i*.15,1.90,.007,.14);
     const px=x0+.46,pz=cz,py=deck+.012;
     box('#d6cebc',px,py,pz,.70,.055,.66);
     for(const side of [-1,1]){box('#e9e2d1',px+side*.33,py,pz,.055,.12,.70);box('#e9e2d1',px,py,pz+side*.33,.70,.12,.055);}
     box('#6cb7ba',px,py+.064,pz,.60,.009,.60);
     // Flush recessed pool rim lights, not floating above the water.
     for(const dx of [-.22,.22])glow('#a3ddd5',px+dx,py+.117,pz+.33,.07,.008,.04);
     // Water ripple highlights are animated by the life renderer.
     for(const z of [z0+.28,z0+.72]){
       const x=x1-.48;
       for(const dx of [-.18,.18])box('#866e50',x+dx,deck,z,.035,.10,.23);
       box('#e4d5b6',x,deck+.10,z,.40,.034,.22);
       b.setColor('#a9ba9a').setInk('reclining back');
       b.quad([x-.18,deck+.13,z-.11],[x+.015,deck+.32,z-.11],[x+.015,deck+.32,z+.11],[x-.18,deck+.13,z+.11]);
       b.quad([x-.18,deck+.13,z+.11],[x+.015,deck+.32,z+.11],[x+.015,deck+.32,z-.11],[x-.18,deck+.13,z-.11]);
     }
     rail(cx,cz,1.96,.96,'#6f8266');
     round('#526e5c',cx,deck,z1-.16,.065,.12);glow('#ffe4b1',cx,deck+.06,z1-.16,.075,.10,.075);
   }else{
     // Art gallery terrace: sculptural plinths and a compact original bear.
     box('#e4cfdc',cx,roof+.008,cz,1.94,.022,.94);
     for(let i=0;i<4;i++)box(['#dfc5d8','#e8d7b9','#a7c4b7','#c9b3dc'][i]!,x0+.26+i*.49,deck,cz,.43,.010,.84);
     const ball=(c:string,x:number,y:number,z:number,r:number)=>{b.setColor(c).setInk('roof collectible');b.translate(x,y,z);b.lathe(Array.from({length:13},(_,i)=>[Math.sin(i*Math.PI/12)*r,(1-Math.cos(i*Math.PI/12))*r] as const),{segments:20});b.translate(-x,-y,-z);};
     const px=x1-.52,pz=cz;
     round('#b08eb8',px,deck+.01,pz,.34,.095);round('#f4e5ea',px,deck+.105,pz,.30,.035);
     ball('#b9a0cc',px,deck+.14,pz,.18);ball('#cf9d80',px,deck+.40,pz,.22);
     for(const side of [-1,1]){ball('#cf9d80',px+side*.18,deck+.71,pz,.095);ball('#cf9d80',px+side*.17,deck+.22,pz,.085);ball('#392e3d',px+side*.078,deck+.61,pz+.20,.023);}
     ball('#f2d1b8',px,deck+.48,pz+.17,.09);ball('#392e3d',px,deck+.58,pz+.255,.024);
     for(const x of [x0+.31,x0+.77])round('#f5e6dd',x,deck+.015,cz,.17,.17);
     rail(cx,cz,1.95,.95,'#a78caf');
     for(let i=0;i<7;i++)glow('#ffe3ee',x0+.15+i*.28,deck+.032,z1-.09,.09,.018,.024);
     for(const x of [px-.30,px+.30]){box('#81758d',x,deck+.01,z1-.18,.075,.052,.085);glow('#f8d9ee',x,deck+.062,z1-.18,.055,.025,.065);}
   }
 }
 const sign=(label:string,color:string,y:number,north=false)=>{
   const chars=label.toUpperCase().split(''), unit=Math.min(.065,(x1-x0+.04)/(chars.length*4)),w=(chars.length*4-1)*unit;
   const prominent=style===7||style===8;
   const face=north?z0-(prominent?.18:.014):z1+(prominent?.18:.014),depth=north?-.063:.063;
   box(color,cx,y,face,w+.15,unit*5+.12,.11);
   for(let j=0;j<chars.length;j++){const glyph=FONT[chars[j]!]??[];for(let row=0;row<5;row++){let col=0;while(col<3){if(glyph[row]?.[col]!=='1'){col++;continue;}const first=col;while(col<3&&glyph[row]?.[col]==='1')col++;box('#fff9ec',cx+(north?-1:1)*(-w/2+(j*4+(first+col)/2)*unit),y+.06+(4-row)*unit,face+depth,(col-first)*unit,unit,.018);}}}
 };
 if(style===7){
   // Oversized sculptural takeaway cup, lid and coffee band; timber canopy.
   if(!cutaway){if(!authored){round('#75482f',cx,roof-.06,cz,.32,.12);
   round('#fff2d9',cx,roof+.04,cz,.25,.53);
   round('#b67b4f',cx,roof+.19,cz,.267,.18);
   round('#493328',cx,roof+.56,cz,.30,.08);}
   box('#e5c79c',cx,authored?roof-.26:y0+.59,z1+.15,x1-x0-.12,.10,.40);
   for(const dx of [-.65,0,.65])box('#a86e48',cx+dx,authored?roof-.25:y0+.60,z1+.15,.10,.035,.40);
   sign('RUSTLE','#087f80',roof-.08);sign('RUSTLE','#087f80',roof-.08,true);}
   // Outdoor service terrace on the north side; positions match navigable service nodes.
   // Furniture is kept to the side of each walking cell.
   // Keep the active pickup route on the north; the public-facing deck remains open.
   if(authored){box('#d4b68c',cx,y0+.006,z1+.50,1.98,.025,.94);table(x0+.36,z1+.54,'#ead2a9');} // Keep the entire south entry corridor free.
   // Flush inspection marker at the east side, independent of coffee queue and signage.
   if(authored){const p=RUSTLE_ROBOT_STOP;round('#d4e4e3',p.x,y0+.019,p.z,.18,.008);round('#7db1ae',p.x,y0+.027,p.z,.11,.006);}
   const terrace=z0-.5;
   box('#d4b68c',cx,y0+.006,terrace,1.96,.025,.96);
   // Authored Rustle has one production kitchen, not a duplicate on its pedestrian terrace.
   if(!authored){box('#9b795a',x0+.88,y0+.025,terrace,.20,.33,.66);
   box('#e5caa5',x0+.88,y0+.355,terrace,.27,.045,.71);
   // Detailed two-group espresso machine; front faces the barista (negative X).
   const mx=x0+.90,my=y0+.40,mz=terrace-.12;
   // Preserve worktop contact and reduce head-level occlusion.
   b.push().translate(mx,my,mz).scale(R.outdoorScale.x,R.outdoorScale.y,R.outdoorScale.z).translate(-mx,-my,-mz);
   box('#263e3b',mx,my,mz,.29,.035,.46); // base
   box('#a3aeb0',mx+.09,my+.035,mz,.095,.29,.44); // rear housing
   for(const side of [-1,1])box('#e5e8e4',mx,my+.035,mz+side*.21,.26,.27,.045);
   box('#b8c6c8',mx-.01,my+.245,mz,.29,.075,.46); // upper boiler
   box('#3e514e',mx-.16,my+.263,mz,.026,.036,.40); // front control fascia
   // Double group heads, protruding portafilters and white cups on the drip tray.
   box('#8e9d9e',mx-.055,my+.04,mz,.19,.024,.38);
   for(let i=0;i<7;i++)box('#445653',mx-.06,my+.064,mz-.15+i*.05,.16,.008,.009);
   for(const dz of [-.09,.09]){
     round('#667b7c',mx-.09,my+.175,mz+dz,.045,.075);
     round('#d8dede',mx-.09,my+.16,mz+dz,.052,.025);
     box('#303d38',mx-.17,my+.163,mz+dz,.12,.025,.026);
     round('#9eadae',mx-.09,my+.125,mz+dz,.012,.035);
     const cupX=mx-.09,cupY=my+.073,cupZ=mz+dz;
     b.setColor('#f9f3df').setInk('espresso cup');
     b.translate(cupX,cupY,cupZ);b.lathe([[0,0],[.024,0],[.032,.014],[.033,.047],[.027,.047],[.026,.014],[0,.014]],{segments:16});b.translate(-cupX,-cupY,-cupZ);
     box('#dbe1d9',mx-.179,my+.271,mz+dz,.012,.018,.018);
     box('#77948a',mx-.179,my+.293,mz+dz,.012,.012,.025);
   }
   // Steam wand, steam knob and pressure gauge.
   round('#c6d2d2',mx-.08,my+.085,mz+.166,.011,.13);
   box('#d1d9d8',mx-.115,my+.085,mz+.166,.07,.014,.014);
   box('#3d4a46',mx-.174,my+.242,mz+.17,.037,.045,.042);
   box('#efede3',mx-.177,my+.277,mz,.012,.028,.032);
   // Cup warmer on top, ceramic cups and a bean grinder.
   for(let i=0;i<3;i++)round('#f6ecda',mx+.025,my+.32,mz-.14+i*.14,.036,.055);
   const gx=mx,gz=terrace+.245;
   box('#425653',gx,my,gz,.18,.035,.17);
   box('#526361',gx,my+.035,gz,.12,.14,.13);
   round('#aebfbd',gx,my+.175,gz,.068,.025);
   round('#83634a',gx,my+.20,gz,.065,.105);
   round('#283b37',gx,my+.305,gz,.074,.018);
   round('#f6ecda',gx-.065,my+.035,gz-.06,.027,.05);
   b.pop();}
   // A café chair and small table, with an umbrella offset from the seating node.
   const sx=x1+.5,sz=terrace;
   box('#a87951',sx,y0+.18,sz,.24,.04,.24);
   for(const dx of [-.085,.085])for(const dz of [-.085,.085])box('#795039',sx+dx,y0,sz+dz,.045,.18,.045);
   box('#9a6e4c',sx-.10,y0+.22,sz,.045,.25,.24);
   round('#795039',sx+.32,y0,sz,.035,.335);
   round('#e5caa5',sx+.32,y0+.335,sz,.20,.045);
   round('#faf2e2',sx+.32,y0+.38,sz+.04,.036,.055);
   if(!cutaway){round('#9b795a',sx+.32,y0+.38,sz-.15,.018,.58);
   b.setColor('#089092').setInk('rustle umbrella');
   b.translate(sx+.32,y0+.96,sz-.15);b.lathe([[.26,0],[.18,.075],[0,.12]],{segments:12,capBottom:true});b.translate(-sx-.32,-y0-.96,-sz+.15);}
 }else if(style===8){
   // Flowing wave emblem: a continuous ribbon, rather than mountain peaks.
   const ribbon=(color:string,offset:number)=>{
     const p=(i:number,edge:number,depth:number):[number,number,number]=>{const t=i/24,x=cx-0.69+t*1.38;return [x,roof+.27+offset+.17*Math.sin(t*Math.PI*2-.65)+edge,z1+.045+depth];};
     b.setColor(color).setInk(color);
     for(let i=0;i<24;i++){b.quad(p(i,-.065,.04),p(i+1,-.065,.04),p(i+1,.065,.04),p(i,.065,.04));b.quad(p(i,.065,-.04),p(i+1,.065,-.04),p(i+1,-.065,-.04),p(i,-.065,-.04));b.quad(p(i,.065,.04),p(i+1,.065,.04),p(i+1,.065,-.04),p(i,.065,-.04));b.quad(p(i,-.065,-.04),p(i+1,-.065,-.04),p(i+1,-.065,.04),p(i,-.065,.04));}
   };
   if(!cutaway){if(!authored)for(const dx of [-.58,.58])box('#315d4c',cx+dx,roof-.05,z1+.045,.06,.22,.09);
   if(!authored){ribbon('#34765f',0);ribbon('#8bb5a0',.17);}else{
     // Low fascia emblem avoids blocking the rooftop water terrace.
     for(let i=0;i<12;i++)box('#8bb5a0',cx-.55+i*.10,roof-.21+.035*Math.sin(i*Math.PI/6),z1+.30,.11,.035,.025);
   }
   box('#315d4c',cx,y0+.58,z1+.13,x1-x0-.12,.13,.32);
   sign('WHIZWAVE','#315d4c',roof-.035);sign('WHIZWAVE','#315d4c',roof-.035,true);}
   // Low outdoor display and work counter, adjacent to Kiki's navigation node.
   const wx=x0+(authored?S.left:.50),wz=z1+.09;
   b.push().translate(wx,y0,wz).scale(authored?.76:1,1,1).translate(-wx,-y0,-wz);
   box('#947e60',wx,y0+.02,wz,.68,.30,.22);
   box('#e3ceb0',wx,y0+.32,wz,.77,.048,.29);
   for(const [dx,c] of [[-.23,'#718b70'],[0,'#c5a775'],[.23,'#85a7ab']] as const){
     box(c,wx+dx,y0+.368,wz,.14,.09,.13);
     box('#e9e0ce',wx+dx,y0+.455,wz,.05,.025,.045);
     box('#ded1b9',wx+dx,y0+.397,wz+.073,.10,.035,.016);
   }
   b.pop();
   // Optional foreground rack is hidden in interior inspection mode.
   if(!cutaway){
   const rx=authored?x0+S.right:x1-.47,rz=z1+.08;
   // Reduce outdoor rack height and depth to preserve visibility.
   b.push().translate(rx,y0,rz).scale(.92,.80,.85).translate(-rx,-y0,-rz);
   for(const dx of [-.30,.30])box('#766b55',rx+dx,y0+.012,rz,.045,.52,.08);
   box('#766b55',rx,y0+.51,rz,.64,.035,.055);
   for(const [dx,c] of [[-.21,'#b9c9b2'],[0,'#e0c4a0'],[.21,'#9bb7c3']] as const){
     box(c,rx+dx,y0+.25,rz,.15,.24,.07);
     for(const side of [-1,1])box(c,rx+dx+side*.085,y0+.28,rz,.045,.17,.065);
     box('#ece2ca',rx+dx,y0+.465,rz,.07,.045,.073);
   }
   for(let i=0;i<3;i++)round(['#d7c4a0','#91a99a','#9db7ba'][i]!,rx-.20+i*.20,y0+.015,rz,.065,.17);
   b.pop();}
   // Camp art belongs only to the authored Animal Town storefront, not other houses using style 8.
   if(x0===26&&z0===25&&x1===28){
     const tent=(x:number,z:number,c:string,side:string)=>{
       const y=y0+.035,w=.39,d=.34,h=.43;
       box('#d5c8ae',x,y0+.005,z,.86,.025,.76);
       b.setColor(c).setInk('camp tent');
       b.quad([x-w,y,z-d],[x-w,y,z+d],[x,y+h,z+d],[x,y+h,z-d]);
       b.setColor(side).quad([x,y+h,z-d],[x,y+h,z+d],[x+w,y,z+d],[x+w,y,z-d]);
       b.setColor('#d9d2b9').tri([x-w,y,z-d],[x,y+h,z-d],[x+w,y,z-d]);
       b.setColor('#e6ddc4').tri([x+w,y,z+d],[x,y+h,z+d],[x-w,y,z+d]);
       // Dark inset entrance and a narrow contrasting seam.
       b.setColor('#52675b').tri([x-.16,y+.012,z-d-.005],[x,y+.29,z-d-.005],[x+.16,y+.012,z-d-.005]);
       box('#f0dfb9',x,y+.013,z-d-.011,.018,.25,.013);
     };
     tent(CAMP_LAYOUT.tents[0].x,CAMP_LAYOUT.tents[0].z,'#9fb59b','#718c76');tent(CAMP_LAYOUT.tents[1].x,CAMP_LAYOUT.tents[1].z,'#dac5a2','#b99e78');
     const {x:tx,z:tz}=CAMP_LAYOUT.table;
     box('#dbba8d',tx,y0+.01,tz,.65,.025,.45);
     for(const dx of [-.22,.22])box('#8e785a',tx+dx,y0+.035,tz,.065,.18,.10);
     box('#c6a47a',tx,y0+.22,tz,.57,.04,.34);
     for(const dx of [-.32,.32]){box('#aa916c',tx+dx,y0+.015,tz,.14,.115,.30);box('#dfc49a',tx+dx,y0+.13,tz,.20,.035,.38);}
     round('#7b9485',tx,y0+.26,tz,.042,.084);round('#f4e8ce',tx,y0+.344,tz,.05,.014);
   }
 }else if(style===9){
   // Rooftop blue solar array with grid, cylindrical antenna and white portal.
   if(!cutaway){if(!authored){box('#e6f2f4',cx,roof-.03,cz,1.35,.16,.66);
   for(let i=0;i<3;i++)for(let j=0;j<2;j++)box('#36758e',cx-.42+i*.42,roof+.13,cz-.15+j*.31,.38,.045,.27);
   round('#d4edf2',cx+.70,roof-.05,cz,.085,.50);round('#68b5bd',cx+.70,roof+.44,cz,.16,.12);}
   for(const dx of [-.82,.82])box('#e4f0f0',cx+dx,y0,z1+.06,.12,.69,.18);
   box('#e4f0f0',cx,y0+.66,z1+.06,1.75,.11,.18);
   sign('AI LAB','#356b81',authored?roof-.20:y0+.78);}
   // Open-air workbench at the south wall; Nini works from the adjacent path cell.
   const wx=authored?x0+S.right:x1-.5,wz=z1+.075;
   b.push().translate(wx,y0,wz).scale(authored?.70:1,1,1).translate(-wx,-y0,-wz);
   box('#c9dfe4',wx,y0+.01,wz,.88,.025,.18);
   for(const dx of [-.30,.30])box('#789aa3',wx+dx,y0+.03,wz,.075,.33,.20);
   box('#dbe7e6',wx,y0+.36,wz,.83,.045,.25);
   // Authored storefront is an outreach/demo counter; production equipment stays indoors.
   if(authored){
     box('#81b8b5',wx-.16,y0+.405,wz,.22,.018,.15);
     round('#607f92',wx-.16,y0+.423,wz,.052,.08);
     box('#d5e6e3',wx-.16,y0+.503,wz,.11,.065,.075);
     box('#385c70',wx-.16,y0+.517,wz+.04,.078,.025,.008);
     box('#b5d4cc',wx+.18,y0+.405,wz,.15,.012,.10);
   }else{
   b.push().translate(wx-.15,y0+.405,wz-.035).scale(.86,.62,.90).translate(-wx+.15,-y0-.405,-wz+.035);
   box('#536d7e',wx-.15,y0+.405,wz-.035,.08,.13,.065);
   box('#465d70',wx-.15,y0+.51,wz-.035,.36,.24,.036);
   box('#203b4e',wx-.15,y0+.529,wz-.009,.316,.204,.009);
   for(let i=0;i<5;i++)box(i%2?'#8ed4b7':'#93bde5',wx-.22+i*.009,y0+.55+i*.031,wz+.001,.12+(i%3)*.035,.011,.008);
   b.pop();
   box('#9eafb7',wx-.14,y0+.407,wz+.078,.29,.016,.10);
   for(let j=0;j<3;j++)for(let i=0;i<8;i++)box('#eef3ef',wx-.26+i*.033,y0+.424,wz+.043+j*.027,.025,.006,.018);
   box('#56887c',wx+.22,y0+.408,wz+.015,.20,.022,.16);
   for(const dx of [-.04,.04])box('#334b50',wx+.22+dx,y0+.431,wz+.012,.046,.025,.055);
   // Spare parts drawers at the bench side.
   for(let j=0;j<3;j++){box('#84a5b0',wx+.34,y0+.07+j*.087,wz,.14,.075,.21);box('#e0e8e9',wx+.34,y0+.095+j*.087,wz+.111,.065,.012,.014);}
   }
   b.pop();
   // Robot charging dock uses the same world anchor as the robot controller.
   const dockX=authored?LAB_DOCK.x:x0+.5,dockZ=authored?LAB_DOCK.z:z1+.5;
   round('#d4e4e3',dockX,y0+.003,dockZ,.21,.014);
   round('#83b9c4',dockX,y0+.017,dockZ,.15,.008);
   box('#678f9e',dockX,y0+.026,dockZ-.29,.16,.17,.09);
   box('#b4e5df',dockX,y0+.152,dockZ-.238,.09,.026,.012);

 }else{
   // Original toy bear sculpture: rounded head, ears and eyes, lavender entry.
   const ball=(color:string,x:number,y:number,z:number,r:number)=>{b.setColor(color).setInk(color);b.translate(x,y,z);b.lathe(Array.from({length:13},(_,i)=>[Math.sin(i*Math.PI/12)*r,(1-Math.cos(i*Math.PI/12))*r] as const),{segments:20});b.translate(-x,-y,-z);};
   if(!cutaway){if(!authored){ball('#cf9d80',cx,roof-.05,cz,.35);
   ball('#cf9d80',cx-.29,roof+.47,cz,.16);ball('#cf9d80',cx+.29,roof+.47,cz,.16);
   ball('#392e3d',cx-.12,roof+.28,cz+.31,.045);ball('#392e3d',cx+.12,roof+.28,cz+.31,.045);
   ball('#efcdb2',cx,roof+.10,cz+.29,.14);ball('#392e3d',cx,roof+.20,cz+.42,.045);}
   box('#b9a0cc',cx,y0+.58,z1+.13,x1-x0-.12,.13,.32);
   sign('STUDIO','#815a93',authored?roof-.20:y0+.73);}
   // Workshop bench and a separate display shelf for the three collectible designs.
   const wx=x0+(authored?S.left:.5),wz=z1+.075;
   b.push().translate(wx,y0,wz).scale(authored?.74:1,1,1).translate(-wx,-y0,-wz);
   box('#bea4ca',wx,y0+.012,wz,.79,.31,.21);
   box('#e5cfb2',wx,y0+.325,wz,.83,.048,.28);
   if(authored){
     // Order/sample counter, not a second manufacturing bench.
     box('#faf0de',wx-.15,y0+.373,wz,.19,.012,.12);
     box('#a68eaf',wx+.17,y0+.373,wz,.15,.035,.12);
     box('#f3dfc3',wx+.17,y0+.408,wz,.12,.014,.09);
   }else{
   box('#faf0de',wx-.19,y0+.376,wz+.049,.24,.012,.14);
   for(let j=0;j<3;j++)box('#8c789d',wx-.22+j*.035,y0+.390,wz+.049,.013,.006,.085-j*.012);
   // Paint jars and prototype moulds.
   for(const [dx,c] of [[.09,'#a97c61'],[.18,'#729984'],[.27,'#b59dcb']] as const){
     round(c,wx+dx,y0+.376,wz-.043,.032,.075);
     round('#e7e2d3',wx+dx,y0+.451,wz-.043,.034,.012);
   }
   }
   b.pop();
   const rx=authored?x0+S.right:x1-.47,rz=z1+.07;
   b.push().translate(rx,y0,rz).scale(authored?.72:1,1,1).translate(-rx,-y0,-rz);
   box('#b6a0c2',rx,y0+.012,rz,.79,.32,.19);
   box('#f3dfc3',rx,y0+.33,rz,.86,.038,.25);
   for(let i=0;i<3;i++){
     const x=rx-.25+i*.25;
     round('#e8dfd7',x,y0+.368,rz,.092,.035);
     box(['#b9a0cc','#a6774f','#67967d'][i]!,x,y0+.30,rz+.104,.14,.028,.012);
   }
   if(!authored)box('#e5d8e9',rx,y0+.012,rz-.10,.86,.54,.036);
   b.pop();

 }
 return b.build();
}
