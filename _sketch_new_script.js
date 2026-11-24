    (function(){
      const DOC_ID=__DOC_ID__;
      const INMUTABLE=__INMUTABLE__;
      const GRID=12;          // 12 px = 1 ft (1 px = 1 inch)
      const SNAP=14;          // radio de imán a vértices (px)
      const BODY_SNAP=6;      // imán al cuerpo de un muro (px)
      const MIN_WALL=6;       // muro mínimo (px)
      const WALL_H_FT=8;
      const NS='http://www.w3.org/2000/svg';
      const VANOS={
        'door-hinged':{kind:'door', width:36, height:80, label:'Puerta abatible'},
        'door-folding':{kind:'door', width:60, height:80, label:'Puerta plegable'},
        'door-sliding':{kind:'door', width:72, height:80, label:'Puerta corrediza'},
        'door-double':{kind:'door', width:72, height:80, label:'Puerta doble'},
        'window-operable':{kind:'window', width:36, height:48, label:'Ventana practicable'},
        'window-fixed':{kind:'window', width:36, height:48, label:'Ventana fija'},
        'window-sliding':{kind:'window', width:48, height:48, label:'Ventana corredera'},
        opening:{kind:'opening', width:36, height:96, label:'Apertura de pared'},
        'roof-gable':{kind:'mark', width:120, height:48, label:'Cubierta a dos aguas'},
        'stair-run':{kind:'mark', width:56, height:70, label:'Tramo de escalera'}
      };
      const PALETAS={
        accesos:{
          titulo:'Accesos',
          items:[
            {id:'door-hinged', label:'Puerta abatible'},
            {id:'door-folding', label:'Puerta plegable'},
            {id:'door-sliding', label:'Puerta corrediza'},
            {id:'door-double', label:'Puerta doble'},
            {id:'window-operable', label:'Ventana practicable'},
            {id:'window-fixed', label:'Ventana fija'},
            {id:'window-sliding', label:'Ventana corredera'}
          ]
        },
        estructuras:{
          titulo:'Estructuras',
          items:[
            {id:'roof-gable', label:'Cubierta a dos aguas'},
            {id:'stair-run', label:'Tramo de escalera'}
          ]
        }
      };

      const board=document.getElementById('sketch-board');
      const svg=document.getElementById('planoSvg');
      const gRooms=document.getElementById('qbRooms');
      const gPreview=document.getElementById('qbPreview');
      const gHandles=document.getElementById('qbHandles');
      const status=document.getElementById('sketch-status');
      const saveBtn=document.getElementById('guardarPlano');
      const inspector=document.getElementById('inspector');
      const paleta=document.getElementById('paletaFlotante');
      const paletaCards=document.getElementById('paletaCards');
      const rail=document.querySelector('.qb-rail');

      // Modelo: los muros son la fuente de verdad. Los espacios (rooms) se DERIVAN de los
      // lazos cerrados de muros y se recalculan en cada cambio.
      const model={ walls:[], rooms:[], notes:[], marks:[] };
      let tool='select';
      let pendingVano=null;
      let hover=null, hoverRaw=null;
      let drag=null;
      let selected=null;
      let wallStart=null, wallFirst=null, wallDown=null;
      let rectOrigin=null, rectDown=null, polyPts=[];
      let guardando=false;
      let seq=1, roomSeq=0;
      let limbo=[];
      let undoStack=[];

      function uid(pref){ return pref+(seq++); }
      function registrarId(id){
        const m=/(\d+)$/.exec(String(id||''));
        if(m) seq=Math.max(seq, parseInt(m[1],10)+1);
      }
      function setStatus(msg, kind){
        if(!status) return;
        status.textContent=msg||'';
        status.className='status'+(kind?' '+kind:'');
      }
      function tokenContratista(){
        try{ return localStorage.getItem('contratista_sesion')||sessionStorage.getItem('contratista_sesion')||''; }catch(_){ return ''; }
      }
      function headersAuth(){
        const headers={'Content-Type':'application/json','Accept':'application/json'};
        const token=tokenContratista();
        if(token) headers.Authorization='Bearer '+token;
        return headers;
      }
      function fmtPies(inches){
        const total=Math.max(0, Math.round(Math.abs(inches)));
        return Math.floor(total/12)+"'-"+(total%12)+'"';
      }
      function parsePies(texto){
        const t=String(texto||'').trim();
        const m=t.match(/(-?\d+)\s*'\s*-?\s*(\d+)?/);
        if(m) return parseInt(m[1],10)*12 + parseInt(m[2]||'0',10);
        const n=parseFloat(t);
        return isFinite(n)? n*12 : null;
      }
      function round2(n){ return Math.round((Number(n)||0)*100)/100; }

      // ---------- geometría ----------
      function mk(x,y){ return {x:round2(x), y:round2(y)}; }
      function cp(p){ return {x:p.x, y:p.y}; }
      function dist(a,b){ return Math.hypot(a.x-b.x, a.y-b.y); }
      function igual(a,b,tol){ return dist(a,b)<=(tol==null?0.75:tol); }
      function clave(p){ return round2(p.x)+','+round2(p.y); }
      function puntoEn(a,b,t){ return {x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t}; }
      function distPuntoSeg(p,a,b){
        const dx=b.x-a.x, dy=b.y-a.y, len2=dx*dx+dy*dy;
        if(len2<1e-9) return {x:a.x,y:a.y,t:0,dist:dist(p,a),len:0};
        let t=((p.x-a.x)*dx+(p.y-a.y)*dy)/len2;
        t=Math.max(0, Math.min(1,t));
        const x=a.x+t*dx, y=a.y+t*dy;
        return {x:x,y:y,t:t,dist:Math.hypot(p.x-x,p.y-y),len:Math.sqrt(len2)};
      }
      function cruce(a,b,c,d){
        const rx=b.x-a.x, ry=b.y-a.y, sx=d.x-c.x, sy=d.y-c.y;
        const den=rx*sy-ry*sx;
        if(Math.abs(den)<1e-9) return null;
        const qx=c.x-a.x, qy=c.y-a.y;
        const t=(qx*sy-qy*sx)/den;
        const u=(qx*ry-qy*rx)/den;
        if(t<0||t>1||u<0||u>1) return null;
        return {t:t,u:u,x:a.x+t*rx,y:a.y+t*ry};
      }
      function shoelace(pts){
        let s=0;
        for(let i=0;i<pts.length;i++){
          const a=pts[i], b=pts[(i+1)%pts.length];
          s+=a.x*b.y-b.x*a.y;
        }
        return Math.abs(s)/2;
      }
      function areaFirmada(pts){
        let s=0;
        for(let i=0;i<pts.length;i++){
          const a=pts[i], b=pts[(i+1)%pts.length];
          s+=a.x*b.y-b.x*a.y;
        }
        return s/2;
      }
      function bbox(pts){
        let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
        pts.forEach(function(p){ minX=Math.min(minX,p.x); minY=Math.min(minY,p.y); maxX=Math.max(maxX,p.x); maxY=Math.max(maxY,p.y); });
        return {minX:minX,minY:minY,maxX:maxX,maxY:maxY,w:maxX-minX,h:maxY-minY};
      }
      function centro(pts){
        const b=bbox(pts);
        return {x:(b.minX+b.maxX)/2, y:(b.minY+b.maxY)/2};
      }
      function centroPoligono(pts){
        let a=0,cx=0,cy=0;
        for(let i=0;i<pts.length;i++){
          const p=pts[i], q=pts[(i+1)%pts.length];
          const cr=p.x*q.y-q.x*p.y;
          a+=cr; cx+=(p.x+q.x)*cr; cy+=(p.y+q.y)*cr;
        }
        if(Math.abs(a)<1e-6) return centro(pts);
        a/=2;
        return {x:cx/(6*a), y:cy/(6*a)};
      }
      function puntoEnPoligono(p, pts){
        let inPoly=false;
        for(let i=0,j=pts.length-1;i<pts.length;j=i++){
          const a=pts[i], b=pts[j];
          const inter=((a.y>p.y)!==(b.y>p.y)) && (p.x < (b.x-a.x)*(p.y-a.y)/((b.y-a.y)||1)+a.x);
          if(inter) inPoly=!inPoly;
        }
        return inPoly;
      }
      function esquinas(pts){
        const n=pts.length;
        if(n<4) return pts.slice();
        return pts.filter(function(p,i){
          const a=pts[(i-1+n)%n], b=pts[(i+1)%n];
          const cr=(p.x-a.x)*(b.y-p.y)-(p.y-a.y)*(b.x-p.x);
          return Math.abs(cr)>0.5;
        });
      }
      function puntoEvento(ev){
        const caja=svg.getBoundingClientRect();
        return { x:ev.clientX-caja.left, y:ev.clientY-caja.top };
      }

      // ---------- imán (cuadrícula + vértices + cuerpo de muro) ----------
      function nodosDe(walls){
        const out=[];
        (walls||model.walls).forEach(function(w){ out.push(w.a); out.push(w.b); });
        return out;
      }
      function snapPunto(raw, o){
        o=o||{};
        let gx=Math.round(raw.x/GRID)*GRID;
        let gy=Math.round(raw.y/GRID)*GRID;
        const ortho=!!(o.ortho&&o.anchor);
        if(ortho){
          if(Math.abs(raw.x-o.anchor.x)>=Math.abs(raw.y-o.anchor.y)) gy=o.anchor.y;
          else gx=o.anchor.x;
        }
        let best=null, bd=SNAP;
        nodosDe(o.walls).concat(o.extra||[]).forEach(function(n){
          if(o.exclude && o.exclude[clave(n)]) return;
          if(ortho && Math.abs(n.x-o.anchor.x)>1 && Math.abs(n.y-o.anchor.y)>1) return;
          const d=dist(raw,n);
          if(d<bd){ bd=d; best=n; }
        });
        if(best) return { x:best.x, y:best.y, kind:'vertex' };
        if(o.body && !ortho){
          let mejor=null, md=BODY_SNAP;
          (o.walls||model.walls).forEach(function(w){
            const h=distPuntoSeg(raw,w.a,w.b);
            if(h.dist<md && h.t*h.len>MIN_WALL/2 && (1-h.t)*h.len>MIN_WALL/2){ md=h.dist; mejor=h; }
          });
          if(mejor) return { x:round2(mejor.x), y:round2(mejor.y), kind:'wall' };
        }
        return { x:gx, y:gy, kind:'grid' };
      }

      // ---------- muros ----------
      function clonarMuros(arr){
        return arr.map(function(w){
          return { id:w.id, a:cp(w.a), b:cp(w.b), openings:(w.openings||[]).map(function(o){ return Object.assign({}, o); }) };
        });
      }
      function longitudMuro(w){ return dist(w.a,w.b); }
      function huecosMuro(w){
        const len=longitudMuro(w);
        if(len<1) return [];
        return (w.openings||[]).filter(function(op){ return (VANOS[op.tipo]||{}).kind!=='mark'; })
          .map(function(op){
            const ww=op.width||(VANOS[op.tipo]||VANOS.opening).width;
            const c=Math.max(ww/2, Math.min(len-ww/2, op.t*len));
            return { t0:Math.max(0,(c-ww/2)/len), t1:Math.min(1,(c+ww/2)/len) };
          })
          .sort(function(a,b){ return a.t0-b.t0; });
      }
      function trozosMuro(a,b,huecos){
        const out=[];
        let cursor=0;
        huecos.forEach(function(h){
          if(h.t0>cursor+0.002) out.push([puntoEn(a,b,cursor), puntoEn(a,b,h.t0)]);
          cursor=Math.max(cursor, h.t1);
        });
        if(cursor<0.998) out.push([puntoEn(a,b,cursor), puntoEn(a,b,1)]);
        return out;
      }
      // Parte los muros en T / cruces, elimina duplicados y muros diminutos para que los
      // vértices queden conectados (grafo plano).
      function normalizarMuros(){
        const ws=model.walls.filter(function(w){ return dist(w.a,w.b)>=MIN_WALL/2; });
        const out=[];
        function agregarPieza(p){
          for(let i=0;i<out.length;i++){
            const q=out[i];
            if(igual(q.a,p.a)&&igual(q.b,p.b)){
              (p.openings||[]).forEach(function(o){ q.openings.push(o); });
              return;
            }
            if(igual(q.a,p.b)&&igual(q.b,p.a)){
              (p.openings||[]).forEach(function(o){ o.t=1-o.t; q.openings.push(o); });
              return;
            }
          }
          out.push(p);
        }
        ws.forEach(function(w,i){
          const len=dist(w.a,w.b);
          const cuts=[];
          ws.forEach(function(o,j){
            if(i===j) return;
            [o.a,o.b].forEach(function(q){
              const h=distPuntoSeg(q,w.a,w.b);
              if(h.dist<=0.75 && h.t*len>0.75 && (1-h.t)*len>0.75) cuts.push({t:h.t, p:cp(q)});
            });
            const cx=cruce(w.a,w.b,o.a,o.b);
            if(cx){
              const olen=dist(o.a,o.b);
              if(cx.t*len>0.75 && (1-cx.t)*len>0.75 && cx.u*olen>0.75 && (1-cx.u)*olen>0.75){
                cuts.push({t:cx.t, p:mk(cx.x,cx.y)});
              }
            }
          });
          cuts.sort(function(a,b){ return a.t-b.t; });
          const uniq=[];
          cuts.forEach(function(c){
            if(!uniq.length || (c.t-uniq[uniq.length-1].t)*len>0.75) uniq.push(c);
          });
          const pts=[{t:0,p:w.a}].concat(uniq).concat([{t:1,p:w.b}]);
          for(let k=0;k<pts.length-1;k++){
            const t0=pts[k].t, t1=pts[k+1].t;
            const ops=(w.openings||[]).filter(function(op){
              return (op.t>=t0 && op.t<t1) || (k===pts.length-2 && op.t>=t0);
            }).map(function(op){
              const nt=(op.t-t0)/Math.max(t1-t0,1e-6);
              return Object.assign({}, op, { t:Math.max(0,Math.min(1,nt)) });
            });
            const pieza={
              id:k===0?w.id:uid('w'),
              a:mk(pts[k].p.x,pts[k].p.y),
              b:mk(pts[k+1].p.x,pts[k+1].p.y),
              openings:ops
            };
            if(dist(pieza.a,pieza.b)<MIN_WALL/2) continue;
            agregarPieza(pieza);
          }
        });
        model.walls=out;
      }

      // ---------- detección de espacios cerrados ----------
      function detectarCaras(){
        const nodes=[];
        function nodoPara(p){
          for(let i=0;i<nodes.length;i++){ if(igual(nodes[i].p,p,0.75)) return nodes[i]; }
          const n={p:cp(p), out:[]};
          nodes.push(n);
          return n;
        }
        model.walls.forEach(function(w){
          const na=nodoPara(w.a), nb=nodoPara(w.b);
          if(na===nb) return;
          na.out.push({from:na,to:nb,wall:w,fwd:true,vis:false});
          nb.out.push({from:nb,to:na,wall:w,fwd:false,vis:false});
        });
        // quita ramales sueltos (extremos libres)
        let cambio=true;
        while(cambio){
          cambio=false;
          nodes.forEach(function(n){
            if(n.out.length===1){
              const e=n.out[0];
              e.to.out=e.to.out.filter(function(x){ return x.wall!==e.wall; });
              n.out=[];
              cambio=true;
            }
          });
        }
        nodes.forEach(function(n){
          n.out.sort(function(e1,e2){
            return Math.atan2(e1.to.p.y-e1.from.p.y, e1.to.p.x-e1.from.p.x) - Math.atan2(e2.to.p.y-e2.from.p.y, e2.to.p.x-e2.from.p.x);
          });
        });
        const caras=[];
        nodes.forEach(function(n){
          n.out.forEach(function(e0){
            if(e0.vis) return;
            const poly=[]; const edges=[];
            let cur=e0, guard=0, ok=true;
            do{
              cur.vis=true;
              poly.push(cp(cur.from.p));
              edges.push({wall:cur.wall, fwd:cur.fwd});
              const lista=cur.to.out;
              let idx=-1;
              for(let i=0;i<lista.length;i++){ if(lista[i].wall===cur.wall && lista[i].to===cur.from){ idx=i; break; } }
              if(idx<0){ ok=false; break; }
              cur=lista[(idx-1+lista.length)%lista.length];
              guard++;
            }while(cur!==e0 && guard<4000);
            if(!ok || cur!==e0 || poly.length<3) return;
            const area=areaFirmada(poly);
            if(area>144) caras.push({points:poly, edges:edges, area:area});
          });
        });
        return caras;
      }
      function claveCara(pts){
        return pts.map(clave).sort().join('|');
      }
      function recalcularRooms(){
        const caras=detectarCaras();
        const cand=model.rooms.concat(limbo);
        const usados=new Set();
        const out=[];
        caras.forEach(function(c){
          const k=claveCara(c.points);
          let m=cand.filter(function(r){ return !usados.has(r) && r._k===k; })[0];
          if(!m){
            m=cand.filter(function(r){ return !usados.has(r) && r.points && r.points.length>2 && puntoEnPoligono(centroPoligono(r.points), c.points); })[0];
          }
          if(!m){
            const cen=centroPoligono(c.points);
            m=cand.filter(function(r){ return !usados.has(r) && r.points && r.points.length>2 && puntoEnPoligono(cen, r.points); })[0];
          }
          let room;
          if(m){ usados.add(m); room=m; }
          else room={ id:uid('r'), name:'Room '+(++roomSeq), level:'Main level' };
          room.points=c.points;
          room._k=k;
          room._edges=c.edges.map(function(e){ return e.wall; });
          room.openings=[];
          c.edges.forEach(function(e,i){
            (e.wall.openings||[]).forEach(function(op){
              room.openings.push({ id:op.id, tipo:op.tipo, wall:i, t:e.fwd?op.t:1-op.t, width:op.width, height:op.height });
            });
          });
          out.push(room);
        });
        limbo=drag?cand.filter(function(r){ return !usados.has(r); }):[];
        model.rooms=out;
      }
      function resolverSeleccion(){
        if(!selected) return;
        if(selected.opening){
          let found=null;
          model.walls.forEach(function(w){
            const o=(w.openings||[]).filter(function(x){ return x.id===selected.opening.id; })[0];
            if(o) found={wall:w, opening:o};
          });
          selected=found;
        }else if(selected.wall){
          const w=model.walls.filter(function(x){ return x.id===selected.wall.id; })[0];
          selected=w?{wall:w}:null;
        }else if(selected.room){
          if(model.rooms.indexOf(selected.room)<0) selected=null;
        }
      }

      // ---------- medidas (SF exactos desde coordenadas) ----------
      function aristas(room){
        const pts=room.points||[];
        const segs=[];
        for(let i=0;i<pts.length;i++) segs.push({ i:i, a:pts[i], b:pts[(i+1)%pts.length] });
        return segs;
      }
      function medidasHabitacion(room){
        const pts=room.points||[];
        const areaIn=shoelace(pts);
        let periIn=0;
        aristas(room).forEach(function(s){ periIn+=Math.hypot(s.b.x-s.a.x,s.b.y-s.a.y); });
        let openingsSf=0, doorLf=0;
        (room.openings||[]).forEach(function(op){
          const def=VANOS[op.tipo]||VANOS.opening;
          const wIn=op.width||def.width;
          const hIn=op.height||def.height;
          openingsSf += (wIn/12)*(hIn/12);
          if(def.kind==='door' || def.kind==='opening') doorLf += wIn/12;
        });
        const floor=areaIn/144;
        const peri=periIn/12;
        const wall=peri*WALL_H_FT;
        const wallNet=Math.max(0, wall-openingsSf);
        const box=bbox(pts);
        return {
          id:room.id,
          room_name:room.name,
          name:room.name,
          points:pts,
          length_in:box.w,
          width_in:box.h,
          length_ft:box.w/12,
          width_ft:box.h/12,
          level:room.level||'Main level',
          area_sqft:round2(floor),
          floor_sf:round2(floor),
          ceiling_sf:round2(floor),
          perimeter_lf:round2(peri),
          wall_sf:round2(wall),
          wall_sf_net:round2(wallNet),
          wall_and_ceiling_sf:round2(wallNet+floor),
          trim_lf:round2(Math.max(0, peri-doorLf)),
          cabinets_lf:0,
          openings_sf:round2(openingsSf),
          openings:(room.openings||[]).map(function(op){
            const def=VANOS[op.tipo]||VANOS.opening;
            return {
              id:op.id, tipo:op.tipo, kind:def.kind,
              wall_index:op.wall, t:op.t, width_in:op.width||def.width,
              height_in:op.height||def.height,
              area_sf:round2(((op.width||def.width)/12)*((op.height||def.height)/12))
            };
          })
        };
      }
      function medidasModelo(){
        recalcularRooms();
        const rooms=model.rooms.map(medidasHabitacion);
        const totals=rooms.reduce(function(acc,r){
          acc.area_sqft+=r.area_sqft; acc.perimeter_lf+=r.perimeter_lf;
          acc.wall_sf+=r.wall_sf; acc.wall_sf_net+=r.wall_sf_net; acc.openings_sf+=r.openings_sf;
          return acc;
        },{area_sqft:0,perimeter_lf:0,wall_sf:0,wall_sf_net:0,openings_sf:0});
        Object.keys(totals).forEach(function(k){ totals[k]=round2(totals[k]); });
        return { rooms:rooms, totals:totals };
      }

      // ---------- render ----------
      function svgEl(name, attrs){
        const n=document.createElementNS(NS, name);
        Object.keys(attrs||{}).forEach(function(k){ n.setAttribute(k, attrs[k]); });
        return n;
      }
      function simboloVano(op, p, angle, sel){
        const def=VANOS[op.tipo]||VANOS.opening;
        const g=svgEl('g', { class:'qb-vano', 'data-kind':'opening', 'data-id':op.id, transform:'translate('+p.x+','+p.y+') rotate('+(angle*180/Math.PI)+')' });
        const h=(op.width||def.width)/2;
        if(sel) g.appendChild(svgEl('rect', {x:-h-4,y:-14,width:2*h+8,height:28,fill:'rgba(219,167,43,.18)',stroke:'#dba72b','stroke-dasharray':'4 3','stroke-width':1.5}));
        if(def.kind==='window'){
          g.appendChild(svgEl('line', {x1:-h,y1:-4,x2:h,y2:-4,stroke:'#19385f','stroke-width':2.5}));
          g.appendChild(svgEl('line', {x1:-h,y1:0,x2:h,y2:0,stroke:'#0d47a1','stroke-width':1.4}));
          g.appendChild(svgEl('line', {x1:-h,y1:4,x2:h,y2:4,stroke:'#19385f','stroke-width':2.5}));
          g.appendChild(svgEl('line', {x1:-h,y1:-4,x2:-h,y2:4,stroke:'#19385f','stroke-width':3}));
          g.appendChild(svgEl('line', {x1:h,y1:-4,x2:h,y2:4,stroke:'#19385f','stroke-width':3}));
        }else if(def.kind==='opening'){
          g.appendChild(svgEl('line', {x1:-h,y1:-8,x2:-h,y2:8,stroke:'#dba72b','stroke-width':3,'stroke-dasharray':'4 3'}));
          g.appendChild(svgEl('line', {x1:h,y1:-8,x2:h,y2:8,stroke:'#dba72b','stroke-width':3,'stroke-dasharray':'4 3'}));
        }else{
          g.appendChild(svgEl('line', {x1:-h,y1:-8,x2:-h,y2:8,stroke:'#19385f','stroke-width':4}));
          g.appendChild(svgEl('line', {x1:h,y1:-8,x2:h,y2:8,stroke:'#19385f','stroke-width':4}));
          const ancho=op.width||36;
          if(op.tipo==='door-double'){
            g.appendChild(svgEl('path', {d:'M 0 0 A '+h+' '+h+' 0 0 0 '+(-h)+' '+h, fill:'rgba(13,71,161,.08)', stroke:'#0d47a1','stroke-width':1.5}));
            g.appendChild(svgEl('path', {d:'M 0 0 A '+h+' '+h+' 0 0 1 '+h+' '+h, fill:'rgba(13,71,161,.08)', stroke:'#0d47a1','stroke-width':1.5}));
          }else if(op.tipo==='door-sliding'){
            g.appendChild(svgEl('rect', {x:-h+4,y:-12,width:h,height:8,fill:'#edf5fb',stroke:'#0d47a1'}));
            g.appendChild(svgEl('rect', {x:0,y:4,width:h-4,height:8,fill:'#fff',stroke:'#0d47a1'}));
          }else if(op.tipo==='door-folding'){
            g.appendChild(svgEl('path', {d:'M '+(-h+6)+' 0 l 10 -16 l 10 16 l 10 -16 l 10 16 l 10 -16', fill:'none', stroke:'#0d47a1','stroke-width':1.6}));
          }else{
            g.appendChild(svgEl('line', {x1:-h,y1:0,x2:-h,y2:Math.min(56,ancho),stroke:'#0d47a1','stroke-width':2.5}));
            g.appendChild(svgEl('path', {d:'M '+h+' 0 A '+ancho+' '+ancho+' 0 0 0 '+(-h)+' '+ancho, fill:'rgba(13,71,161,.08)', stroke:'#0d47a1','stroke-width':1.5}));
          }
        }
        return g;
      }
      function pintar(){
        recalcularRooms();
        resolverSeleccion();
        gRooms.innerHTML='';
        gHandles.innerHTML='';
        // rellenos de espacios
        model.rooms.forEach(function(room){
          const d=room.points.map(function(p,i){ return (i?'L':'M')+p.x+' '+p.y; }).join(' ')+' Z';
          const on=!!(selected&&selected.room===room);
          gRooms.appendChild(svgEl('path', { d:d, class:'qb-room-fill'+(on?' is-on':''), 'data-kind':'room', 'data-id':room.id }));
        });
        // muros con vanos recortados
        model.walls.forEach(function(w){
          const len=longitudMuro(w);
          const sel=!!(selected&&selected.wall===w);
          trozosMuro(w.a, w.b, huecosMuro(w)).forEach(function(tr){
            gRooms.appendChild(svgEl('line', { x1:tr[0].x, y1:tr[0].y, x2:tr[1].x, y2:tr[1].y, class:'qb-wall'+(sel?' is-sel':'') }));
          });
          if(len>=18){
            const dx=(w.b.x-w.a.x)/len, dy=(w.b.y-w.a.y)/len;
            let nx=-dy, ny=dx;
            if(ny>0.001 || (Math.abs(ny)<=0.001 && nx<0)){ nx=-nx; ny=-ny; }
            const mid={x:(w.a.x+w.b.x)/2, y:(w.a.y+w.b.y)/2};
            const cota=svgEl('text', { x:mid.x+nx*12, y:mid.y+ny*12+4, class:'qb-cota', 'text-anchor':'middle' });
            cota.textContent=fmtPies(len);
            gRooms.appendChild(cota);
          }
        });
        // vértices conectados
        const vistos={};
        model.walls.forEach(function(w){
          [w.a,w.b].forEach(function(p){
            const k=clave(p);
            if(vistos[k]) return;
            vistos[k]=true;
            gRooms.appendChild(svgEl('circle', { cx:p.x, cy:p.y, r:3.5, class:'qb-node' }));
          });
        });
        // etiquetas de espacios
        model.rooms.forEach(function(room){
          const c=centroPoligono(room.points);
          const m=medidasHabitacion(room);
          const label=svgEl('text', { x:c.x, y:c.y, class:'qb-room-label', 'text-anchor':'middle' });
          label.textContent=room.name;
          gRooms.appendChild(label);
          const sf=svgEl('text', { x:c.x, y:c.y+16, class:'qb-cota', 'text-anchor':'middle' });
          sf.textContent=m.area_sqft+' SF';
          gRooms.appendChild(sf);
        });
        // vanos (puertas, ventanas, aperturas) ligados a su muro
        model.walls.forEach(function(w){
          const len=longitudMuro(w);
          if(len<1) return;
          const angle=Math.atan2(w.b.y-w.a.y, w.b.x-w.a.x);
          (w.openings||[]).forEach(function(op){
            if((VANOS[op.tipo]||{}).kind==='mark') return;
            const ww=op.width||(VANOS[op.tipo]||VANOS.opening).width;
            const c=Math.max(ww/2, Math.min(len-ww/2, op.t*len))/len;
            const p=puntoEn(w.a, w.b, c);
            gRooms.appendChild(simboloVano(op, p, angle, !!(selected&&selected.opening===op)));
          });
        });
        model.notes.forEach(function(n){
          const t=svgEl('text', { x:n.x, y:n.y, class:'qb-note', 'data-kind':'note', 'data-id':n.id });
          t.textContent=n.text||'Nota';
          gRooms.appendChild(t);
        });
        model.marks.forEach(function(mk2){
          const g=svgEl('g', { transform:'translate('+mk2.x+','+mk2.y+') rotate('+(mk2.rot||0)+')', 'data-kind':'mark', 'data-id':mk2.id });
          g.appendChild(svgEl('rect', {x:-28,y:-16,width:56,height:32,fill:'#edf5fb',stroke:(selected&&selected.mark===mk2)?'#dba72b':'#19385f','stroke-width':(selected&&selected.mark===mk2)?2.5:1}));
          const tx=svgEl('text', {x:0,y:4,class:'qb-cota','text-anchor':'middle'});
          tx.textContent=(VANOS[mk2.tipo]||{}).label||mk2.tipo;
          g.appendChild(tx);
          gRooms.appendChild(g);
        });
        // asas de edición
        let puntos=[];
        if(selected && selected.opening) puntos=[];
        else if(selected && selected.wall) puntos=[selected.wall.a, selected.wall.b];
        else if(selected && selected.room) puntos=selected.room.points;
        puntos.forEach(function(p){
          gHandles.appendChild(svgEl('circle', { cx:p.x, cy:p.y, r:6, class:'qb-handle', 'data-kind':'vertex', 'data-key':clave(p) }));
        });
        if(typeof window.qbSketchDidChange==='function') window.qbSketchDidChange(model, selected);
      }
      function marcador(p){
        const v=p.kind==='vertex';
        gPreview.appendChild(svgEl('circle', { cx:p.x, cy:p.y, r:v?7:4.5, fill:v?'rgba(219,167,43,.85)':'rgba(13,71,161,.22)', stroke:'#0d47a1', 'stroke-width':1.5 }));
      }
      function muroCercano(p, tol){
        let mejor=null;
        const lim=tol||(SNAP+4);
        model.walls.forEach(function(w){
          const hit=distPuntoSeg(p, w.a, w.b);
          if(hit.dist<=lim && (!mejor || hit.dist<mejor.dist)){
            mejor={ wall:w, hit:hit, len:hit.len, dist:hit.dist, angle:Math.atan2(w.b.y-w.a.y, w.b.x-w.a.x) };
          }
        });
        return mejor;
      }
      function pintarPreview(){
        gPreview.innerHTML='';
        if(tool==='wall'){
          if(wallStart && hover){
            gPreview.appendChild(svgEl('line', { x1:wallStart.x, y1:wallStart.y, x2:hover.x, y2:hover.y, class:'qb-preview qb-preview-wall' }));
            const len=dist(wallStart,hover);
            const t=svgEl('text', { x:(wallStart.x+hover.x)/2, y:(wallStart.y+hover.y)/2-10, class:'qb-cota', 'text-anchor':'middle' });
            t.textContent=fmtPies(len);
            gPreview.appendChild(t);
            marcador(Object.assign({kind:'vertex'}, wallStart));
          }
          if(hover) marcador(hover);
          return;
        }
        if(tool==='space'){
          if(rectOrigin && hover){
            const x=Math.min(rectOrigin.x,hover.x), y=Math.min(rectOrigin.y,hover.y);
            const w=Math.abs(hover.x-rectOrigin.x), h=Math.abs(hover.y-rectOrigin.y);
            gPreview.appendChild(svgEl('rect', { x:x, y:y, width:Math.max(1,w), height:Math.max(1,h), class:'qb-preview qb-preview-room' }));
            const t=svgEl('text', { x:x+w/2, y:y+h/2, class:'qb-cota', 'text-anchor':'middle' });
            t.textContent=fmtPies(w)+' × '+fmtPies(h)+' · '+round2((w*h)/144)+' SF';
            gPreview.appendChild(t);
          }else if(polyPts.length){
            const pts=polyPts.concat(hover?[hover]:[]);
            const d=pts.map(function(p,i){ return (i?'L':'M')+p.x+' '+p.y; }).join(' ');
            gPreview.appendChild(svgEl('path', { d:d, class:'qb-preview' }));
            if(pts.length>1){
              const a=pts[pts.length-2], b=pts[pts.length-1];
              const t=svgEl('text', { x:(a.x+b.x)/2, y:(a.y+b.y)/2-8, class:'qb-cota', 'text-anchor':'middle' });
              t.textContent=fmtPies(dist(a,b));
              gPreview.appendChild(t);
            }
            if(polyPts.length>=3) marcador(Object.assign({kind:'vertex'}, polyPts[0]));
            if(polyPts.length>=3){
              const t=svgEl('text', { x:polyPts[0].x, y:polyPts[0].y-12, class:'qb-cota', 'text-anchor':'middle' });
              t.textContent='cerrar';
              gPreview.appendChild(t);
            }
          }
          if(hover) marcador(hover);
          return;
        }
        if((tool==='opening'||pendingVano) && hoverRaw){
          const h=muroCercano(hoverRaw, 18);
          if(h){
            const def=VANOS[pendingVano||'opening']||VANOS.opening;
            const ww=def.width;
            if(h.len>=ww+2){
              const c=Math.max(ww/2+1, Math.min(h.len-ww/2-1, h.hit.t*h.len));
              const p0=puntoEn(h.wall.a,h.wall.b,(c-ww/2)/h.len), p1=puntoEn(h.wall.a,h.wall.b,(c+ww/2)/h.len);
              gPreview.appendChild(svgEl('line', { x1:p0.x, y1:p0.y, x2:p1.x, y2:p1.y, class:'qb-preview-open' }));
              const t=svgEl('text', { x:(p0.x+p1.x)/2, y:(p0.y+p1.y)/2-14, class:'qb-cota', 'text-anchor':'middle' });
              t.textContent=def.label+' · '+fmtPies(ww);
              gPreview.appendChild(t);
            }else{
              const p=puntoEn(h.wall.a,h.wall.b,0.5);
              const t=svgEl('text', { x:p.x, y:p.y-14, class:'qb-cota', 'text-anchor':'middle', fill:'#b91c1c' });
              t.textContent='Muro corto';
              gPreview.appendChild(t);
            }
          }
        }
      }

      // ---------- deshacer ----------
      function snapshotModelo(){
        return JSON.stringify({
          walls:model.walls, notes:model.notes, marks:model.marks,
          rooms:model.rooms.map(function(r){ return {id:r.id,name:r.name,level:r.level,points:r.points}; })
        });
      }
      function pushUndo(snap){
        undoStack.push(snap||snapshotModelo());
        if(undoStack.length>80) undoStack.shift();
      }
      function deshacer(){
        const s=undoStack.pop();
        if(!s){ setStatus('Nada que deshacer.'); return; }
        const d=JSON.parse(s);
        model.walls=d.walls||[]; model.notes=d.notes||[]; model.marks=d.marks||[];
        model.rooms=(d.rooms||[]).map(function(r){ return Object.assign({openings:[]}, r); });
        selected=null; wallStart=null; wallFirst=null; polyPts=[]; rectOrigin=null; hover=null;
        gPreview.innerHTML='';
        pintar(); refrescarInspector();
        setStatus('Cambio deshecho.','ok');
      }

      // ---------- operaciones ----------
      function espacioEn(p){
        let mejor=null;
        model.rooms.forEach(function(r){
          if(puntoEnPoligono(p, r.points)){
            if(!mejor || shoelace(r.points)<shoelace(mejor.points)) mejor=r;
          }
        });
        return mejor;
      }
      function anunciarNuevos(prev){
        const nuevos=model.rooms.filter(function(r){ return !prev.has(r); });
        if(!nuevos.length) return false;
        const r=nuevos[nuevos.length-1];
        const m=medidasHabitacion(r);
        setStatus('Espacio cerrado detectado: '+r.name+' · '+m.area_sqft+' SF · '+m.perimeter_lf+' LF.','ok');
        return r;
      }
      function commitMuro(p){
        if(!wallStart || igual(p, wallStart, MIN_WALL/2)) return false;
        pushUndo();
        const prev=new Set(model.rooms);
        const closing=!!(wallFirst && !igual(wallFirst, wallStart, 0.5) && igual(p, wallFirst, 0.75));
        model.walls.push({ id:uid('w'), a:mk(wallStart.x,wallStart.y), b:mk(p.x,p.y), openings:[] });
        normalizarMuros();
        if(closing){ wallStart=null; wallFirst=null; }
        else wallStart=mk(p.x,p.y);
        hover=p;
        pintar();
        const nuevo=anunciarNuevos(prev);
        if(nuevo){ selected={room:nuevo}; pintar(); refrescarInspector(); }
        else if(wallStart) setStatus('Muro trazado. Haz clic para continuar; Enter, doble clic o Esc para terminar.');
        pintarPreview();
        return true;
      }
      function terminarCadena(){
        wallStart=null; wallFirst=null; wallDown=null; hover=null;
        gPreview.innerHTML='';
      }
      function crearPoligono(pts, nombre){
        if(!pts || pts.length<3) return null;
        pushUndo();
        const prev=new Set(model.rooms);
        for(let i=0;i<pts.length;i++){
          const a=pts[i], b=pts[(i+1)%pts.length];
          model.walls.push({ id:uid('w'), a:mk(a.x,a.y), b:mk(b.x,b.y), openings:[] });
        }
        normalizarMuros();
        pintar();
        const nuevos=model.rooms.filter(function(r){ return !prev.has(r); });
        const room=nuevos[0] || espacioEn(centroPoligono(pts.map(function(p){ return {x:p.x,y:p.y}; })));
        if(room && nombre) room.name=nombre;
        selected=room?{room:room}:null;
        pintar(); refrescarInspector();
        return room||null;
      }
      function cerrarPoligono(){
        if(polyPts.length<3){ setStatus('Haz al menos 3 vértices para cerrar el espacio.'); return; }
        const pts=polyPts.slice();
        polyPts=[]; hover=null; gPreview.innerHTML='';
        const room=crearPoligono(pts);
        if(room){
          const m=medidasHabitacion(room);
          setStatus(room.name+' creado · '+m.area_sqft+' SF · '+m.perimeter_lf+' LF.','ok');
        }
        aplicarTool('select');
      }
      function colocarVano(tipo, p){
        const def=VANOS[tipo];
        if(!def) return false;
        if(def.kind==='mark'){
          pushUndo();
          const mark={ id:uid('k'), tipo:tipo, x:p.x, y:p.y, rot:0 };
          model.marks.push(mark);
          selected={mark:mark};
          pintar(); refrescarInspector();
          return true;
        }
        const h=muroCercano(p, 18);
        if(!h){ setStatus('Haz clic sobre una línea de muro para insertar el vano.','err'); return false; }
        const ww=def.width;
        if(h.len<ww+2){ setStatus('El muro mide '+fmtPies(h.len)+' y no cabe '+def.label+' ('+fmtPies(ww)+').','err'); return false; }
        const c=Math.max(ww/2+1, Math.min(h.len-ww/2-1, h.hit.t*h.len));
        const choca=(h.wall.openings||[]).some(function(o){
          const od=o.width||(VANOS[o.tipo]||VANOS.opening).width;
          return Math.abs(o.t*h.len-c)<(od+ww)/2+1;
        });
        if(choca){ setStatus('Ya hay un vano en ese punto del muro.','err'); return false; }
        pushUndo();
        const op={ id:uid('o'), tipo:tipo, t:c/h.len, width:ww, height:def.height };
        h.wall.openings=h.wall.openings||[];
        h.wall.openings.push(op);
        selected={ wall:h.wall, opening:op };
        pintar();
        refrescarInspector();
        setStatus(def.label+' insertada: el muro se corta en el vano y queda ligada a ese muro.','ok');
        return true;
      }
      function aplicarMovimiento(keys, fn){
        model.walls.forEach(function(w){
          const na=keys[clave(w.a)]?fn(w.a):null;
          const nb=keys[clave(w.b)]?fn(w.b):null;
          if(na) w.a=mk(na.x,na.y);
          if(nb) w.b=mk(nb.x,nb.y);
        });
      }

      function aplicarTool(nombre){
        if(nombre==='rect') nombre='space';
        tool=nombre||'select';
        if(tool!=='opening') pendingVano=null;
        wallStart=null; wallFirst=null; wallDown=null;
        rectOrigin=null; rectDown=null; polyPts=[];
        hover=null; hoverRaw=null;
        gPreview.innerHTML='';
        board.className=tool==='select'?'is-select':(tool==='delete'?'is-delete':(tool==='note'?'is-note':'is-draw'));
        document.querySelectorAll('.qb-rail [data-tool]').forEach(function(btn){ btn.classList.toggle('is-on', btn.dataset.tool===tool); });
        document.querySelectorAll('.qb-rail [data-palette]').forEach(function(btn){ btn.classList.remove('is-on'); });
        const ayudas={
          select:'Selecciona un muro, espacio o vano. Arrastra para mover; los vértices conectados se mueven juntos.',
          wall:'Muro: haz clic (o arrastra) para trazar; los muros se unen en los vértices. Shift = 90°. Enter/Esc para terminar.',
          space:'Espacio: arrastra un rectángulo, o haz clic en vértices y cierra en el primero. Se crean los muros del cuarto.',
          opening:'Apertura: haz clic sobre un muro para cortarlo e insertar el vano. Esc para salir.',
          note:'Nota: toca el plano para escribir.',
          delete:'Toca un muro, vano, nota o espacio para quitarlo.'
        };
        setStatus(ayudas[tool]||ayudas.select);
      }
      window.qbSketchHerramienta=aplicarTool;

      function refrescarInspector(){
        if(!selected){ inspector.hidden=true; inspector.classList.remove('is-open'); return; }
        inspector.hidden=false; inspector.classList.add('is-open');
        const nombre=document.getElementById('propNombre');
        const tipo=document.getElementById('propTipo');
        const largo=document.getElementById('propLargo');
        const ancho=document.getElementById('propAncho');
        const met=document.getElementById('propMetricas');
        nombre.readOnly=false;
        if(selected.opening){
          const def=VANOS[selected.opening.tipo]||VANOS.opening;
          tipo.value=def.label;
          nombre.value='Muro de '+fmtPies(longitudMuro(selected.wall)); nombre.readOnly=true;
          largo.value=fmtPies(selected.opening.width||def.width);
          ancho.value=fmtPies(selected.opening.height||def.height);
          met.textContent='El vano corta el muro. Área descontada: '+round2(((selected.opening.width||def.width)/12)*((selected.opening.height||def.height)/12))+' SF.';
        }else if(selected.wall){
          tipo.value='Muro';
          nombre.value='Muro'; nombre.readOnly=true;
          largo.value=fmtPies(longitudMuro(selected.wall));
          ancho.value='';
          const nv=(selected.wall.openings||[]).length;
          met.textContent='Longitud '+round2(longitudMuro(selected.wall)/12)+' LF · '+nv+' vano'+(nv===1?'':'s')+'.';
        }else if(selected.note){
          tipo.value='Nota';
          nombre.value=selected.note.text||'Nota';
          largo.value=''; ancho.value='';
          met.textContent='';
        }else if(selected.mark){
          tipo.value=(VANOS[selected.mark.tipo]||{}).label||'Elemento';
          nombre.value=tipo.value; nombre.readOnly=true;
          largo.value=''; ancho.value='';
          met.textContent='';
        }else if(selected.room){
          const m=medidasHabitacion(selected.room);
          tipo.value='Espacio';
          nombre.value=selected.room.name;
          largo.value=fmtPies(m.length_in);
          ancho.value=fmtPies(m.width_in);
          met.textContent='Área '+m.area_sqft+' SF · Perímetro '+m.perimeter_lf+' LF · Muros '+m.wall_sf_net+' SF (neto, altura 8\')';
        }
      }
      function aplicarMedida(){
        if(!selected) return;
        if(selected.opening){
          const w=parsePies(document.getElementById('propLargo').value);
          const h=parsePies(document.getElementById('propAncho').value);
          pushUndo();
          const lim=Math.max(6, longitudMuro(selected.wall)-2);
          if(w) selected.opening.width=Math.min(w, lim);
          if(h) selected.opening.height=h;
        }else if(selected.wall){
          const largo=parsePies(document.getElementById('propLargo').value);
          if(largo && largo>=6){
            pushUndo();
            const w=selected.wall;
            const L=longitudMuro(w);
            const nb=mk(w.a.x+(w.b.x-w.a.x)/L*largo, w.a.y+(w.b.y-w.a.y)/L*largo);
            const keys={}; keys[clave(w.b)]=true;
            aplicarMovimiento(keys, function(){ return nb; });
            normalizarMuros();
          }
        }else if(selected.note){
          selected.note.text=document.getElementById('propNombre').value||'Nota';
        }else if(selected.room){
          pushUndo();
          selected.room.name=document.getElementById('propNombre').value||selected.room.name;
          const w=parsePies(document.getElementById('propLargo').value);
          const h=parsePies(document.getElementById('propAncho').value);
          const pts=selected.room.points;
          if(w && h && w>=12 && h>=12){
            const b=bbox(pts);
            const rect=pts.length===4 && pts.every(function(p){
              return (Math.abs(p.x-b.minX)<1||Math.abs(p.x-b.maxX)<1) && (Math.abs(p.y-b.minY)<1||Math.abs(p.y-b.maxY)<1);
            });
            if(rect){
              const mapa={};
              pts.forEach(function(p){
                mapa[clave(p)]={ x:Math.abs(p.x-b.minX)<1?b.minX:b.minX+w, y:Math.abs(p.y-b.minY)<1?b.minY:b.minY+h };
              });
              aplicarMovimiento(mapa, function(p){ return mapa[clave(p)]; });
              normalizarMuros();
            }else{
              setStatus('Solo se puede editar Largo/Ancho en espacios rectangulares sin muros intermedios.');
            }
          }
        }
        pintar();
        refrescarInspector();
      }
      function quitarSeleccionado(){
        if(!selected) return;
        const snap=snapshotModelo();
        if(selected.opening && selected.wall){
          selected.wall.openings=(selected.wall.openings||[]).filter(function(o){ return o.id!==selected.opening.id; });
        }else if(selected.wall){
          const w=selected.wall;
          model.walls=model.walls.filter(function(x){ return x!==w; });
        }else if(selected.note){
          model.notes=model.notes.filter(function(n){ return n.id!==selected.note.id; });
        }else if(selected.mark){
          model.marks=model.marks.filter(function(n){ return n.id!==selected.mark.id; });
        }else if(selected.room){
          const room=selected.room;
          const compartidos=new Set();
          model.rooms.forEach(function(r){ if(r!==room) (r._edges||[]).forEach(function(w){ compartidos.add(w); }); });
          const quitar=(room._edges||[]).filter(function(w){ return !compartidos.has(w); });
          if(!quitar.length){ setStatus('Los muros de este espacio son compartidos; quítalos uno por uno.','err'); return; }
          model.walls=model.walls.filter(function(w){ return quitar.indexOf(w)<0; });
        }
        pushUndo(snap);
        selected=null;
        pintar();
        refrescarInspector();
      }

      // ---------- selección ----------
      function hitSeleccion(p){
        for(let i=model.notes.length-1;i>=0;i--){
          if(Math.hypot(p.x-model.notes[i].x,p.y-model.notes[i].y)<16) return { note:model.notes[i] };
        }
        for(let i=model.marks.length-1;i>=0;i--){
          const mk2=model.marks[i];
          if(Math.abs(p.x-mk2.x)<=30 && Math.abs(p.y-mk2.y)<=18) return { mark:mk2 };
        }
        for(let i=0;i<model.walls.length;i++){
          const w=model.walls[i];
          const len=longitudMuro(w);
          for(let o=0;o<(w.openings||[]).length;o++){
            const op=w.openings[o];
            if((VANOS[op.tipo]||{}).kind==='mark') continue;
            const ww=op.width||24;
            const c=Math.max(ww/2, Math.min(len-ww/2, op.t*len))/len;
            const q=puntoEn(w.a,w.b,c);
            if(Math.hypot(p.x-q.x,p.y-q.y)<ww/2+6) return { wall:w, opening:op };
          }
        }
        const m=muroCercano(p, 8);
        if(m) return { wall:m.wall };
        return espacioEn(p)?{ room:espacioEn(p) }:null;
      }

      // ---------- punteros ----------
      function bloqueaUI(ev){
        return !!(ev.target.closest && (ev.target.closest('.qb-float')||ev.target.closest('.qb-inspector')||ev.target.closest('.qb-rail')||ev.target.closest('.qb-top')||ev.target.closest('#qb-soporte')));
      }
      function capturar(ev){ try{ board.setPointerCapture(ev.pointerId); }catch(_){} }
      function iniciarDragNodos(modo, keys, crudo, ev){
        drag={ kind:'nodos', modo:modo, keys:keys, excl:keys, orig:clonarMuros(model.walls), start:crudo, snap:snapshotModelo(), undone:false };
        capturar(ev);
      }
      function alPunteroAbajo(ev){
        if(INMUTABLE) return;
        if(bloqueaUI(ev)) return;
        if(ev.pointerType==='mouse' && ev.button!==0) return;
        const crudo=puntoEvento(ev);

        if(tool==='wall'){
          ev.preventDefault();
          const p=snapPunto(crudo, { anchor:wallStart, ortho:ev.shiftKey&&!!wallStart, body:true });
          if(!wallStart){
            wallStart=mk(p.x,p.y); wallFirst=wallStart; wallDown={x:crudo.x,y:crudo.y}; hover=p;
            capturar(ev);
            setStatus('Arrastra o haz clic en el punto final del muro.');
            pintarPreview();
            return;
          }
          wallDown=null;
          commitMuro(p);
          return;
        }
        if(tool==='space'){
          ev.preventDefault();
          if(polyPts.length){
            const p=snapPunto(crudo, { anchor:polyPts[polyPts.length-1], ortho:ev.shiftKey, extra:polyPts });
            if(polyPts.length>=3 && dist(p,polyPts[0])<=SNAP){ cerrarPoligono(); return; }
            if(!igual(p, polyPts[polyPts.length-1], MIN_WALL/2)) polyPts.push(mk(p.x,p.y));
            hover=p; pintarPreview();
            setStatus('Vértice '+polyPts.length+'. Cierra en el primero o pulsa Enter.');
            return;
          }
          const p=snapPunto(crudo, { body:true });
          rectOrigin=mk(p.x,p.y); rectDown={x:crudo.x,y:crudo.y}; hover=p;
          capturar(ev);
          return;
        }
        if(tool==='opening' || pendingVano){
          ev.preventDefault();
          colocarVano(pendingVano||'opening', crudo);
          return;
        }
        if(tool==='note'){
          pushUndo();
          const p=snapPunto(crudo);
          const nota={ id:uid('n'), x:p.x, y:p.y, text:'Nota' };
          model.notes.push(nota);
          selected={ note:nota };
          pintar(); refrescarInspector(); aplicarTool('select');
          return;
        }
        if(tool==='delete'){
          const hit=hitSeleccion(crudo);
          if(hit){ selected=hit; quitarSeleccionado(); }
          return;
        }
        // herramienta Mover / seleccionar
        const hnd=ev.target.closest && ev.target.closest('.qb-handle');
        if(hnd){
          const keys={}; keys[hnd.getAttribute('data-key')]=true;
          iniciarDragNodos('nodo', keys, crudo, ev);
          return;
        }
        const hit=hitSeleccion(crudo);
        selected=hit;
        if(hit && hit.opening){
          drag={ kind:'opening', wall:hit.wall, opening:hit.opening, snap:snapshotModelo(), undone:false };
          capturar(ev);
        }else if(hit && hit.wall){
          const keys={}; keys[clave(hit.wall.a)]=true; keys[clave(hit.wall.b)]=true;
          iniciarDragNodos('delta', keys, crudo, ev);
        }else if(hit && hit.room){
          const keys={}; hit.room.points.forEach(function(p){ keys[clave(p)]=true; });
          iniciarDragNodos('delta', keys, crudo, ev);
        }else if(hit && hit.note){
          drag={ kind:'note', note:hit.note, ox:crudo.x-hit.note.x, oy:crudo.y-hit.note.y, snap:snapshotModelo(), undone:false };
          capturar(ev);
        }else if(hit && hit.mark){
          drag={ kind:'mark', mark:hit.mark, ox:crudo.x-hit.mark.x, oy:crudo.y-hit.mark.y, snap:snapshotModelo(), undone:false };
          capturar(ev);
        }
        pintar(); refrescarInspector();
      }
      function marcarCambioDrag(){
        if(drag && !drag.undone){ pushUndo(drag.snap); drag.undone=true; }
      }
      function alPunteroMueve(ev){
        if(INMUTABLE) return;
        const crudo=puntoEvento(ev);
        if(tool==='wall'){
          hover=snapPunto(crudo, { anchor:wallStart, ortho:ev.shiftKey&&!!wallStart, body:true });
          pintarPreview(); return;
        }
        if(tool==='space'){
          if(rectOrigin) hover=snapPunto(crudo, { body:true });
          else hover=snapPunto(crudo, { anchor:polyPts.length?polyPts[polyPts.length-1]:null, ortho:ev.shiftKey&&polyPts.length>0, extra:polyPts, body:!polyPts.length });
          pintarPreview(); return;
        }
        if(tool==='opening' || pendingVano){
          hoverRaw=crudo; pintarPreview(); return;
        }
        if(!drag) return;
        ev.preventDefault();
        if(drag.kind==='nodos'){
          let fn;
          if(drag.modo==='nodo'){
            const t=snapPunto(crudo, { exclude:drag.excl, walls:drag.orig, body:true });
            fn=function(){ return {x:t.x,y:t.y}; };
          }else{
            const dx=Math.round((crudo.x-drag.start.x)/GRID)*GRID;
            const dy=Math.round((crudo.y-drag.start.y)/GRID)*GRID;
            if(dx===0 && dy===0 && !drag.undone) return;
            fn=function(p){ return {x:p.x+dx,y:p.y+dy}; };
          }
          marcarCambioDrag();
          model.walls=clonarMuros(drag.orig);
          aplicarMovimiento(drag.keys, fn);
          normalizarMuros();
        }else if(drag.kind==='opening'){
          const w=drag.wall;
          const len=longitudMuro(w);
          const h=distPuntoSeg(crudo, w.a, w.b);
          const ww=drag.opening.width||(VANOS[drag.opening.tipo]||VANOS.opening).width;
          const c=Math.max(ww/2+1, Math.min(len-ww/2-1, h.t*len));
          const choca=(w.openings||[]).some(function(o){
            if(o===drag.opening) return false;
            const od=o.width||(VANOS[o.tipo]||VANOS.opening).width;
            return Math.abs(o.t*len-c)<(od+ww)/2+1;
          });
          if(!choca && len>=ww+2){ marcarCambioDrag(); drag.opening.t=c/len; }
        }else if(drag.kind==='note'){
          marcarCambioDrag();
          drag.note.x=crudo.x-drag.ox; drag.note.y=crudo.y-drag.oy;
        }else if(drag.kind==='mark'){
          marcarCambioDrag();
          drag.mark.x=crudo.x-drag.ox; drag.mark.y=crudo.y-drag.oy;
        }
        pintar(); refrescarInspector();
      }
      function alPunteroArriba(ev){
        if(INMUTABLE) return;
        const crudo=puntoEvento(ev);
        if(tool==='wall'){
          if(wallStart && wallDown){
            if(Math.hypot(crudo.x-wallDown.x, crudo.y-wallDown.y)>8){
              const p=snapPunto(crudo, { anchor:wallStart, ortho:ev.shiftKey, body:true });
              commitMuro(p);
            }
          }
          wallDown=null;
          return;
        }
        if(tool==='space' && rectOrigin){
          const p=snapPunto(crudo, { body:true });
          const x=Math.min(rectOrigin.x,p.x), y=Math.min(rectOrigin.y,p.y);
          const w=Math.abs(p.x-rectOrigin.x), h=Math.abs(p.y-rectOrigin.y);
          const origen=rectOrigin;
          rectOrigin=null; rectDown=null; hover=null; gPreview.innerHTML='';
          if(w>=GRID && h>=GRID){
            const room=crearPoligono([{x:x,y:y},{x:x+w,y:y},{x:x+w,y:y+h},{x:x,y:y+h}]);
            if(room){
              const m=medidasHabitacion(room);
              setStatus(room.name+' creado · '+m.area_sqft+' SF · '+m.perimeter_lf+' LF.','ok');
            }
            aplicarTool('select');
          }else{
            // clic simple: modo polígono por vértices
            polyPts=[mk(origen.x,origen.y)];
            hover=origen; pintarPreview();
            setStatus('Vértice 1. Sigue haciendo clic y cierra en el primero o pulsa Enter.');
          }
          return;
        }
        if(drag){
          const era=drag.kind;
          const cambio=drag.undone;
          drag=null;
          if(era==='nodos' && cambio){
            normalizarMuros();
            limbo=[];
            pintar(); refrescarInspector();
          }else if(era==='nodos'){
            limbo=[];
          }
        }
      }
      board.addEventListener('pointerdown', alPunteroAbajo, true);
      board.addEventListener('pointermove', alPunteroMueve, true);
      board.addEventListener('pointerup', alPunteroArriba, true);
      board.addEventListener('pointercancel', function(){ drag=null; rectOrigin=null; wallDown=null; limbo=[]; });
      board.addEventListener('pointerleave', function(){
        if(tool==='wall'||tool==='space'||tool==='opening'){ hover=null; hoverRaw=null; pintarPreview(); }
      });
      board.addEventListener('dblclick', function(ev){
        if(tool==='space' && polyPts.length>=3){ ev.preventDefault(); cerrarPoligono(); }
        else if(tool==='wall'){ ev.preventDefault(); terminarCadena(); setStatus('Cadena de muros terminada.'); }
      });
      board.addEventListener('contextmenu', function(ev){
        if(tool==='wall' || tool==='space'){
          ev.preventDefault();
          if(tool==='wall'){ terminarCadena(); setStatus('Cadena de muros terminada.'); }
          else if(polyPts.length>=3) cerrarPoligono();
        }
      });

      if(rail){
        rail.addEventListener('click', function(ev){
          const btn=ev.target.closest('[data-tool],[data-palette]');
          if(!btn) return;
          ev.preventDefault();
          if(btn.dataset.palette){
            aplicarTool('select');
            rail.querySelectorAll('[data-palette]').forEach(function(b){ b.classList.toggle('is-on', b===btn); });
            const def=PALETAS[btn.dataset.palette];
            if(!def) return;
            document.getElementById('paletaTitulo').textContent=def.titulo;
            paletaCards.innerHTML=def.items.map(function(it){
              return '<button type="button" class="qb-card" data-insert="'+it.id+'">'+it.label+'</button>';
            }).join('');
            paleta.hidden=false; paleta.classList.add('is-open');
            return;
          }
          if(btn.dataset.tool==='opening') pendingVano=null;
          aplicarTool(btn.dataset.tool);
        });
      }
      document.getElementById('paletaCerrar').addEventListener('click', function(){ paleta.classList.remove('is-open'); paleta.hidden=true; });
      paletaCards.addEventListener('click', function(ev){
        const card=ev.target.closest('[data-insert]');
        if(!card) return;
        const tipo=card.dataset.insert;
        paleta.classList.remove('is-open'); paleta.hidden=true;
        if((VANOS[tipo]||{}).kind==='mark'){
          const caja=svg.getBoundingClientRect();
          aplicarTool('select');
          colocarVano(tipo, {x:caja.width/2, y:caja.height/2});
        }else{
          aplicarTool('opening');
          pendingVano=tipo;
          setStatus('Haz clic sobre el muro donde va '+((VANOS[tipo]||{}).label||'el vano')+'. Esc para salir.');
        }
      });
      document.getElementById('propNombre').addEventListener('change', aplicarMedida);
      document.getElementById('propLargo').addEventListener('change', aplicarMedida);
      document.getElementById('propAncho').addEventListener('change', aplicarMedida);
      document.getElementById('propBorrar').addEventListener('click', quitarSeleccionado);
      document.addEventListener('keydown', function(ev){
        const t=ev.target;
        const enCampo=!!(t && (t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'));
        if((ev.ctrlKey||ev.metaKey) && (ev.key==='z'||ev.key==='Z') && !enCampo){ ev.preventDefault(); deshacer(); return; }
        if(ev.key==='Enter' && !enCampo){
          if(tool==='space'){ ev.preventDefault(); cerrarPoligono(); }
          else if(tool==='wall'){ ev.preventDefault(); terminarCadena(); setStatus('Cadena de muros terminada.'); }
        }
        if(ev.key==='Backspace' && !enCampo && tool==='space' && polyPts.length){
          ev.preventDefault(); polyPts.pop(); pintarPreview(); return;
        }
        if(ev.key==='Escape'){
          polyPts=[]; rectOrigin=null; hover=null; hoverRaw=null; wallDown=null;
          if(tool==='wall' && wallStart){ terminarCadena(); setStatus('Cadena de muros terminada.'); return; }
          gPreview.innerHTML='';
          if(tool!=='select') aplicarTool('select');
        }
        if(INMUTABLE) return;
        if((ev.key==='Delete'||ev.key==='Backspace') && selected && !enCampo){
          ev.preventDefault(); quitarSeleccionado();
        }
      });

      // ---------- exportación ----------
      function exportarJson(){
        const med=medidasModelo();
        return {
          version:3,
          engine:'qb-room-first',
          scale:{ px_per_inch:1, wall_height_ft:WALL_H_FT },
          walls:model.walls.map(function(w){
            return {
              id:w.id, a:{x:w.a.x,y:w.a.y}, b:{x:w.b.x,y:w.b.y},
              length_in:round2(longitudMuro(w)),
              openings:(w.openings||[]).map(function(op){
                const def=VANOS[op.tipo]||VANOS.opening;
                return { id:op.id, tipo:op.tipo, kind:def.kind, t:op.t, width_in:op.width||def.width, height_in:op.height||def.height, wall_id:w.id };
              })
            };
          }),
          rooms:med.rooms,
          notes:model.notes,
          marks:model.marks,
          medidas:med,
          totals:med.totals
        };
      }
      function exportarImagen(){
        const w=Math.max(320, svg.clientWidth||0);
        const h=Math.max(320, svg.clientHeight||0);
        const clone=svg.cloneNode(true);
        const prev=clone.querySelector('#qbPreview'); if(prev) prev.innerHTML='';
        const hnd=clone.querySelector('#qbHandles'); if(hnd) hnd.innerHTML='';
        clone.setAttribute('width', String(w));
        clone.setAttribute('height', String(h));
        clone.setAttribute('viewBox', '0 0 '+w+' '+h);
        const xml=new XMLSerializer().serializeToString(clone);
        const img=new Image();
        const canvas=document.createElement('canvas');
        canvas.width=w; canvas.height=h;
        const ctx=canvas.getContext('2d');
        return new Promise(function(resolve){
          img.onload=function(){
            ctx.fillStyle='#eef2f6';
            ctx.fillRect(0,0,w,h);
            ctx.drawImage(img,0,0);
            let out=canvas.toDataURL('image/png');
            if(out.length>1200000) out=canvas.toDataURL('image/jpeg',0.82);
            resolve(out);
          };
          img.onerror=function(){ resolve(''); };
          img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
        });
      }
      async function guardar(){
        if(guardando) return;
        if(INMUTABLE){ setStatus('Este documento no se puede editar.','err'); return; }
        if(!DOC_ID){ setStatus('Falta el documento.','err'); return; }
        guardando=true;
        try{
          if(saveBtn) saveBtn.disabled=true;
          setStatus('Guardando plano y medidas...');
          const json=exportarJson();
          const imagen=await exportarImagen();
          const res=await fetch('/api/proyecto/'+encodeURIComponent(DOC_ID)+'/sketch',{
            method:'POST', credentials:'same-origin', headers:headersAuth(),
            body:JSON.stringify({ json:json, imagen:imagen, aplicar_medidas:true })
          });
          const body=await res.json().catch(function(){ return {}; });
          if(!res.ok) throw new Error(body.error||'No se pudo guardar el plano.');
          const n=(body.medidas&&body.medidas.rooms||json.rooms||[]).length;
          setStatus('Plano guardado. '+n+' espacio(s) listos para el estimado.','ok');
        }catch(err){
          setStatus(err.message||'No se pudo guardar el plano.','err');
        }finally{
          guardando=false;
          if(saveBtn && !INMUTABLE) saveBtn.disabled=false;
        }
      }
      window.qbSketchGuardar=guardar;
      if(saveBtn) saveBtn.addEventListener('click', function(ev){ ev.preventDefault(); guardar(); });

      // ---------- carga ----------
      function cargarInicial(){
        let bruto=null;
        try{ bruto=JSON.parse(document.getElementById('plano-inicial').textContent||'null'); }catch(_){ bruto=null; }
        if(!bruto || typeof bruto!=='object' || Array.isArray(bruto)) return;
        if(bruto.engine!=='qb-room-first' && Array.isArray(bruto.objects)){
          setStatus('El plano anterior era de líneas. Trázalo de nuevo con Muro o Espacio.');
          return;
        }
        const stubs=[];
        (bruto.rooms||[]).forEach(function(r){
          if(!r || !Array.isArray(r.points) || r.points.length<3) return;
          registrarId(r.id);
          stubs.push({
            id:r.id||uid('r'),
            name:r.name||r.room_name||('Room '+(stubs.length+1)),
            level:r.level||r.nivel||'Main level',
            points:r.points.map(function(p){ return mk(Number(p.x)||0, Number(p.y)||0); }),
            openings:[]
          });
        });
        if(Array.isArray(bruto.walls) && bruto.walls.length){
          bruto.walls.forEach(function(w){
            if(!w || !w.a || !w.b) return;
            registrarId(w.id);
            model.walls.push({
              id:w.id||uid('w'),
              a:mk(Number(w.a.x)||0, Number(w.a.y)||0),
              b:mk(Number(w.b.x)||0, Number(w.b.y)||0),
              openings:(w.openings||[]).map(function(op){
                registrarId(op.id);
                return { id:op.id||uid('o'), tipo:op.tipo, t:Number(op.t)||0.5, width:op.width_in||op.width, height:op.height_in||op.height };
              })
            });
          });
        }else{
          // Planos antiguos (solo espacios): se convierten en muros conectados.
          (bruto.rooms||[]).forEach(function(r){
            if(!r || !Array.isArray(r.points) || r.points.length<3) return;
            const pts=r.points.map(function(p){ return mk(Number(p.x)||0, Number(p.y)||0); });
            for(let i=0;i<pts.length;i++){
              const ops=(r.openings||[]).filter(function(op){
                const wi=op.wall_index!=null?op.wall_index:op.wall;
                return Number(wi)===i;
              }).map(function(op){
                return { id:op.id||uid('o'), tipo:op.tipo, t:Number(op.t)||0.5, width:op.width_in||op.width, height:op.height_in||op.height };
              });
              model.walls.push({ id:uid('w'), a:pts[i], b:pts[(i+1)%pts.length], openings:ops });
            }
          });
        }
        model.rooms=stubs;
        model.notes=Array.isArray(bruto.notes)?bruto.notes:[];
        model.marks=Array.isArray(bruto.marks)?bruto.marks:[];
        model.notes.forEach(function(n){ registrarId(n.id); });
        model.marks.forEach(function(n){ registrarId(n.id); });
        stubs.forEach(function(r){
          const m=/(\d+)$/.exec(String(r.name||''));
          if(m) roomSeq=Math.max(roomSeq, parseInt(m[1],10));
        });
        normalizarMuros();
      }

      cargarInicial();
      aplicarTool('select');
      pintar();
      window.addEventListener('resize', pintar);
      window.qbSketchModelo=function(){ return exportarJson(); };
      window.qbSketchHabitacion=function(){ return selected&&selected.room?selected.room:null; };
      window.qbSketchMedidas=function(room){ return room?medidasHabitacion(room):null; };
      window.qbSketchSeleccionar=function(id){
        const room=model.rooms.filter(function(r){ return r.id===id; })[0];
        selected=room?{room:room}:null;
        pintar(); refrescarInspector();
        return room||null;
      };
      window.qbSketchCrearEspacio=function(pts, nombre){
        const room=crearPoligono((pts||[]).map(function(p){ return {x:p.x,y:p.y}; }), nombre);
        return room?medidasHabitacion(room):null;
      };
      window.qbSketchAgregarMuro=function(x1,y1,x2,y2){
        pushUndo();
        model.walls.push({ id:uid('w'), a:mk(x1,y1), b:mk(x2,y2), openings:[] });
        normalizarMuros(); pintar();
        return exportarJson();
      };
      window.qbSketchColocarVano=function(tipo, x, y){
        colocarVano(tipo, {x:x, y:y});
        return exportarJson();
      };
      window.qbSketchDeshacer=deshacer;
    })();
