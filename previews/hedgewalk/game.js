(function(){
  "use strict";
  var D=window.HWData,H=window.HWLogic,C=D.C;
  var flags=new URLSearchParams(location.search),sim=flags.get("sim")==="1",mock=flags.get("mock")==="1";
  var simspeed=flags.get("simspeed")==="1",now=Date.now(),tab="map",step=1,qty=1;
  var gpsReady=sim,gpsMessage="Finding your location…",placeMessage="",saveMessage="",mapMessage="";
  var map,player,hqMarker,circle,layer,nodes=[],places=[],tile=null,requestId=0,controller=null,nextFetch=0;
  var failures=new Map(),refused=new Set(),toastTimer,lastBucket="",lastDay="",selected=[],s;
  var $=function(id){return document.getElementById(id);};
  var esc=function(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });};
  var pairs=function(o){return Object.entries(o || {});};
  var item=function(id){return D.materials[id] || D.items[id] || {};};
  var name=function(id){return item(id).name || id;};
  var fmt=function(n){return Number(n || 0).toLocaleString(undefined,{maximumFractionDigits:2});};
  var off=function(b){return b?" disabled":"";};
  function button(action,id,label,disabled,extra){
    return '<button type="button" data-action="'+action+'" data-id="'+esc(id || "")+'"'+
      (extra || "")+off(disabled)+">"+esc(label)+"</button>";
  }
  try{
    var raw=localStorage.getItem(D.saveKey);
    s=raw?H.migrateSave(JSON.parse(raw),now):H.createSave(now);
  }catch(e){s=H.createSave(now);saveMessage="Save could not load: "+e.message+". Import a backup or start again.";}
  var lat=Number(flags.get("lat")),lng=Number(flags.get("lng"));
  var explicit=flags.has("lat")&&flags.has("lng")&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=C.maxLatitude&&Math.abs(lng)<=180;
  var start=explicit?{lat:lat,lng:lng}:s.position || {lat:C.defaultLat,lng:C.defaultLng};
  s.position={lat:start.lat,lng:start.lng};selected=s.professions.slice();step=selected.length===C.professionCount?2:1;
  function status(){
    $("status").textContent=[sim?"Walking simulator":gpsMessage,mapMessage,placeMessage,saveMessage].filter(Boolean).join(" · ");
  }
  function toast(message,rare){
    clearTimeout(toastTimer);$("toast").textContent=message;$("toast").className=rare?"rare":"";
    $("toast").hidden=false;toastTimer=setTimeout(function(){$("toast").hidden=true;},C.toastMs);
  }
  function save(){
    try{localStorage.setItem(D.saveKey,JSON.stringify(s));saveMessage="";}
    catch(e){saveMessage="Saving failed: "+e.message+". Export a backup from Character.";}
    status();
  }
  function act(fn,message){
    try{
      var result=fn();
      if(result&&result.ok===false){toast(result.error);return;}
      save();render();
      if(message)toast(typeof message==="function"?message(result):message,result&&result.rare);
    }catch(e){toast(e.message);}
  }
  function timers(){
    return ["swiftgrow","doubleHarvest","seer"].filter(function(id){return H.active(s,id,now);}).map(function(id){
      var sec=Math.max(0,Math.ceil((s.potions[id]-now)/1000));
      return name(id)+" "+Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");
    }).join(" · ");
  }
  function summary(){
    $("map-summary").innerHTML="<strong>🎒 "+H.bagCount(s)+"/"+H.bagCapacity(s)+"</strong> · Reach "+H.reach(s)+
      ' m · <span class="gold">'+fmt(s.gold)+" gold</span><br>"+esc(timers() || "No active potions")+
      (s.speedKmh>C.speedLockKmh&&(!sim||simspeed)?"<br><strong>Speed lock: slow below "+C.speedLockKmh+" km/h.</strong>":"");
  }
  function showTab(id){
    tab=id;["map","bag","hq","character"].forEach(function(k){$(k+"-screen").hidden=k!==id;});
    document.querySelectorAll("[data-tab]").forEach(function(b){
      b.classList.toggle("active",b.dataset.tab===id);b.setAttribute("aria-current",b.dataset.tab===id?"page":"false");
    });
    if(id==="map"&&map)setTimeout(function(){map.invalidateSize();},0);
  }
  function icon(emoji,color,extra){
    return L.divIcon({className:"",html:'<span class="marker '+extra+'" style="--marker-color:'+esc(color)+'">'+
      esc(emoji)+"</span>",iconSize:[C.iconPx,C.iconPx],iconAnchor:[C.iconPx/2,C.iconPx/2]});
  }
  function updateMap(){
    summary();if(!map)return;
    var cosmetic=D.items[s.equipped.cosmetic] || {},dye=D.items[s.equipped.dye] || {},color=dye.color || D.defaultMarkerColor;
    var p=[s.position.lat,s.position.lng];
    player.setLatLng(p).setIcon(icon(cosmetic.icon || D.defaultPlayerIcon,color,"player-marker"+(cosmetic.glow?" glow":"")));
    circle.setLatLng(p).setRadius(H.reach(s)).setStyle({color:color});
    if(s.hq){
      if(!hqMarker)hqMarker=L.marker([s.hq.lat,s.hq.lng],{title:"Your HQ",interactive:false}).addTo(map);
      hqMarker.setLatLng([s.hq.lat,s.hq.lng]).setIcon(icon(D.hqIcon,color,"hq-marker"));
    }else if(hqMarker){hqMarker.remove();hqMarker=null;}
    layer.clearLayers();nodes=H.generateNodes(places,s.position,s.professions,now,s);
    nodes.forEach(function(n){
      if(s.gathered[n.id]>now)return;
      var type=D.types[n.type],near=H.distance(s.position,n)<=H.reach(s);
      var need=H.active(s,"doubleHarvest",now)?C.harvestQuantity:1,full=H.bagCount(s)+need>H.bagCapacity(s);
      var label=(n.wild?"Wild ":"")+type.name+" · "+Math.round(H.distance(s.position,n))+" m"+
        (near&&full?" · Bag full":near?"":" · Walk closer");
      var m=L.marker([n.lat,n.lng],{title:label,icon:icon(type.icon,type.color,"node-marker"+(near?" in-reach":""))}).addTo(layer);
      m.bindTooltip(esc(label),{permanent:near&&full,direction:"top"});
      m.on("click",function(e){
        if(e.originalEvent)L.DomEvent.stopPropagation(e.originalEvent);
        if(!gpsReady)return toast("Wait for a location, or open ?sim=1.");
        act(function(){return H.gather(s,n,{now:now,speedKmh:s.speedKmh,ignoreSpeed:sim&&!simspeed});},
          function(r){return (r.rare?"✨ ":"")+"+"+r.quantity+" "+name(r.item);});
      });
    });
  }
  function inventory(inv,stored){
    var entries=pairs(inv).filter(function(p){return p[1]>0;});
    return entries.length?entries.map(function(p){
      var id=p[0],it=item(id);
      return '<div class="card row'+(it.rare?" rare":"")+'"><span>'+esc(it.icon+" "+it.name)+" ×"+p[1]+"</span><span>"+
        (stored?(it.kind==="potion"?button("withdraw",id,"Take 1",!H.atHQ(s),' data-hq'):""):
        (it.kind==="potion"?button("drink",id,"Drink"):"")+button("drop",id,"Drop 1",false,' data-qty="1"')+
        (p[1]>=5?button("drop",id,"Drop 5",false,' data-qty="5"'):""))+"</span></div>";
    }).join(""):'<p class="muted">Empty.</p>';
  }
  function choices(profs,group){
    return pairs(D.professions).map(function(p){
      return '<label class="profession-choice"><input type="checkbox" name="'+group+'" value="'+p[0]+'"'+
        (profs.includes(p[0])?" checked":"")+"> "+esc(p[1].icon+" "+p[1].name)+"</label>";
    }).join("");
  }
  function checked(group){
    return Array.from(document.querySelectorAll('input[name="'+group+'"]:checked')).map(function(el){return el.value;});
  }
  function renderHQ(){
    var here=H.atHQ(s);
    function recipe(p){
      var id=p[0],it=p[1],trained=s.professions.includes(it.profession);
      var inputs=pairs(it.inputs).map(function(a){return a[1]+" "+name(a[0])+" ("+H.inventoryCount(s,a[0])+")";}).join(" + ");
      var can=pairs(it.inputs).every(function(a){return H.inventoryCount(s,a[0])>=a[1];});
      var gate=' data-hq data-locked="'+(trained&&can?"0":"1")+'"';
      return '<article class="recipe"><h4>'+esc(it.icon+" "+it.name)+"</h4><p>"+esc(inputs)+'</p><p class="muted">'+
        esc(it.description)+(trained?"":" Requires "+esc(D.professions[it.profession].name)+".")+"</p>"+
        (trained?button("craft",id,"Craft",!here||!can,gate)+" "+button("craft-all",id,"Craft all",!here||!can,gate):"")+"</article>";
    }
    var recipes=pairs(D.recipes),mine=recipes.filter(function(p){return s.professions.includes(p[1].profession);}),
      other=recipes.filter(function(p){return !s.professions.includes(p[1].profession);});
    var html="<h2>🏕️ HQ</h2><p id=\"hq-distance\"></p>";
    html+='<h3>Daily orders</h3><p class="muted">New orders at midnight UTC; they pay '+C.orderMultiplier*100+"% of base.</p>";
    html+=H.orders(now).map(function(o){
      var done=(s.completedOrders[o.date] || []).includes(o.id);
      return '<div class="card row"><span><strong>'+o.quantity+" "+esc(name(o.item))+" → "+fmt(o.pay)+" gold</strong> · you have "+
        H.inventoryCount(s,o.item)+"</span>"+button("order",o.id,done?"Done":"Hand in",!here||done,' data-hq data-locked="'+(done?"1":"0")+'"')+"</div>";
    }).join("");
    html+="<h3>Storage</h3>"+inventory(s.storage,true);
    html+="<h3>Craft</h3>"+(mine.length?mine.map(recipe).join(""):'<p class="muted">You gather only. Sell at the market below.</p>');
    if(other.length)html+="<details><summary>Other professions' recipes ("+other.length+")</summary>"+other.map(recipe).join("")+"</details>";
    html+='<h3>Market · <span class="gold">'+fmt(s.gold)+' gold</span></h3><label>Quantity <select id="market-qty">'+
      D.marketQuantities.map(function(n){return "<option"+(n===qty?" selected":"")+">"+n+"</option>";}).join("")+
      '</select></label><p class="muted">Buy at '+C.buyMultiplier*100+"% of base · Sell at "+C.sellMultiplier*100+"%.</p>";
    var all=Object.assign({},D.materials,D.items),groups=[["Materials",function(it){return !it.kind;}],
      ["Potions",function(it){return it.kind==="potion";}],["Tools",function(it){return it.kind==="tool";}],
      ["Looks",function(it){return it.kind==="dye"||it.kind==="cosmetic";}]];
    html+=groups.map(function(g,gi){
      return "<details"+(gi===0?" open":"")+"><summary>"+g[0]+"</summary>"+pairs(all).filter(function(p){return g[1](p[1]);}).map(function(p){
        var id=p[0],it=p[1],base=H.basePrice(id),owned=H.inventoryCount(s,id);
        return '<div class="card row"><span>'+esc(it.icon+" "+it.name)+' <span class="muted">×'+owned+"</span></span><span>"+
          button("buy",id,"Buy "+fmt(base*C.buyMultiplier*qty),!here," data-hq")+" "+
          button("sell",id,"Sell "+fmt(base*C.sellMultiplier*qty),!here||owned<qty,' data-hq data-locked="'+(owned<qty?"1":"0")+'"')+"</span></div>";
      }).join("")+"</details>";
    }).join("");
    $("hq-screen").innerHTML=html;updateGate();
  }
  function updateGate(){
    var here=gpsReady&&H.atHQ(s),label=$("hq-distance");
    if(label)label.textContent=!s.hq?"Set HQ to begin.":here?"At HQ · materials unload automatically.":
      "Walk to HQ ("+Math.round(H.distance(s.position,s.hq))+" m away)"+(!gpsReady?" · waiting for GPS":"");
    document.querySelectorAll("[data-hq]").forEach(function(b){b.disabled=!here||b.dataset.locked==="1";});
  }
  function stats(){
    document.querySelectorAll("[data-stat]").forEach(function(el){
      var key=el.dataset.stat;el.textContent=key==="distanceM"?fmt(s.stats[key]/1000)+" km":fmt(s.stats[key]);
    });
  }
  function renderCharacter(){
    var cosmetic=D.items[s.equipped.cosmetic] || {},ready=!s.hq||now-s.hqMovedAt>=C.hqMoveMs;
    var html="<h2>Character · "+esc(cosmetic.title || "Walker")+"</h2><p>"+s.professions.map(function(p){return esc(D.professions[p].name);}).join(" · ")+
      "</p><h3>Helpers and cosmetics</h3>";
    var owned=pairs(s.owned).filter(function(p){return p[1]>0;});
    html+=owned.length?owned.map(function(p){
      var id=p[0],it=D.items[id],wearing=it.kind==="tool"?s.equipped.tools.includes(id):s.equipped[it.kind==="dye"?"dye":"cosmetic"]===id;
      return '<article class="card"><strong>'+esc(it.icon+" "+it.name)+" ×"+p[1]+"</strong><p>"+esc(it.description)+"</p>"+
        button("equip",id,wearing?"Unequip":"Equip")+"</article>";
    }).join(""):'<p class="muted">Craft or buy a helper for your next walk.</p>';
    html+="<h3>Stats</h3><dl>"+[["walks","Walks"],["gathers","Gathers"],["crafts","Crafts"],["distanceM","Distance"],["marketBuys","Market buys"]].map(function(p){
      return "<dt>"+p[1]+'</dt><dd data-stat="'+p[0]+'"></dd>';
    }).join("")+"</dl><h3>Change professions · "+C.respecGold+" gold</h3><p>Choose exactly "+C.professionCount+
      ' professions. Change at HQ.</p><div class="profession-options">'+choices(s.professions,"respec")+"</div>"+
      button("respec","","Change professions",!H.atHQ(s)," data-hq")+"<h3>Move HQ</h3><p>Free once every "+
      C.hqMoveMs/86400000+" days.</p>"+button("move-hq","","Make this my HQ",!ready||!gpsReady)+
      (!ready?'<p class="muted">Available in '+Math.ceil((C.hqMoveMs-(now-s.hqMovedAt))/86400000)+" days.</p>":"")+
      "<h3>Save</h3>"+button("export","","Export save")+" "+button("import","","Import save")+
      (flags.get("reset")==="1"?"<p>Reset permanently removes this browser's save.</p>"+button("reset","","Reset save now"):"")+
      '<p class="muted">Keep this page open and the screen on for GPS. Add to your Home Screen and export backups.</p>';
    $("character-screen").innerHTML=html;stats();updateGate();
  }
  function renderSetup(){
    $("setup").hidden=!!s.hq;if(s.hq)return;
    var html=step===1?"<h2>Choose "+C.professionCount+" professions</h2><p>Gather outside or buy supplies and craft at home. Any two work.</p>"+
      '<div class="profession-options">'+choices(selected,"setup-profession")+"</div>"+button("choose","","Continue"):
      "<h2>Set your home base</h2><p>Stand at home, then set HQ at your current position.</p>"+
      button("initial-hq","","Make this my HQ",!gpsReady)+" "+button("back","","Back");
    html+='<p>'+esc(D.safetyLine)+'</p><p role="status">'+esc([!sim?gpsMessage:"Tap or drag the map to move in the simulator.",mapMessage,saveMessage].filter(Boolean).join(" · "))+
      '</p>'+(!gpsReady?'<a href="?sim=1">Use the walking simulator</a>':"");
    if(flags.get("reset")==="1")html+="<p>Reset permanently removes this browser's save.</p>"+button("reset","","Reset save now");
    $("setup").innerHTML='<div class="card">'+html+"</div>";
  }
  function render(){
    $("bag-screen").innerHTML="<h2>Bag · "+H.bagCount(s)+"/"+H.bagCapacity(s)+"</h2><p>Potions stay with you; materials unload at HQ.</p>"+inventory(s.bag,false);
    renderHQ();renderCharacter();renderSetup();updateMap();status();showTab(tab);
  }
  function setPosition(latitude,longitude,accuracy,speed){
    if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>C.maxLatitude||Math.abs(longitude)>180)return toast("Invalid location.");
    gpsReady=true;
    var before=JSON.stringify([s.bag,s.storage,s.stats.walks]);
    H.recordPosition(s,{lat:latitude,lng:longitude,accuracy:accuracy==null?0:accuracy,speed:speed},
      {now:now,trackDistance:accuracy==null||accuracy<=C.gpsAccuracyM});
    save();
    // Follow the walker: recentre once they near the edge of the visible map.
    if(map&&!map.getBounds().pad(-0.25).contains([latitude,longitude]))map.panTo([latitude,longitude]);
    if(before!==JSON.stringify([s.bag,s.storage,s.stats.walks]))render();
    else{updateMap();updateGate();stats();if(!s.hq&&step===2)renderSetup();}
    requestPlaces();
  }
  function mockPlaces(){
    return D.mockShapesM.map(function(shape){
      return {type:shape.type,kind:shape.kind,coords:shape.coords.map(function(p){
        return [start.lat+p[0]/C.gridLatM,start.lng+p[1]/(C.gridLatM*Math.cos(start.lat*Math.PI/180))];
      })};
    });
  }
  function matches(tags,mapping){return pairs(mapping).some(function(p){return p[1].includes(tags[p[0]]);});}
  function same(a,b){return a[0]===b[0]&&a[1]===b[1];}
  function simplify(coords){
    if(coords.length<3)return coords;
    var out=[coords[0]];
    for(var i=1;i<coords.length-1;i++){
      var a=out[out.length-1],b=coords[i],c=coords[i+1];
      if(same(a,b))continue;
      var cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
      if(Math.abs(cross)>1e-14||(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0)out.push(b);
    }
    out.push(coords[coords.length-1]);return out;
  }
  function geometry(value){
    return (value || []).filter(function(p){return Number.isFinite(p.lat)&&Number.isFinite(p.lon);}).map(function(p){return [p.lat,p.lon];});
  }
  function stitch(paths){
    var pending=paths.filter(function(p){return p.length>1;}).map(function(p){return p.slice();}),rings=[];
    while(pending.length){
      var path=pending.shift(),changed=true;
      while(changed&&!same(path[0],path[path.length-1])){
        changed=false;
        for(var i=0;i<pending.length;i++){
          var other=pending[i],end=path[path.length-1];
          if(same(end,other[other.length-1]))other=other.slice().reverse();
          if(same(end,other[0])){path=path.concat(other.slice(1));pending.splice(i,1);changed=true;break;}
        }
      }
      rings.push(simplify(path));
    }
    return rings;
  }
  function parsePlaces(data){
    var result=[];
    data.elements.forEach(function(el){
      var tags=el.tags || {},types=[];
      if(matches(tags,D.noSpawnTags))types.push("noSpawn");
      pairs(D.placeTags).forEach(function(p){
        if(matches(tags,p[1])&&!(p[0]==="fish"&&matches(tags,D.excludedFishTags)))types.push(p[0]);
      });
      types.forEach(function(type){
        if(el.type==="node"){
          if(Number.isFinite(el.lat)&&Number.isFinite(el.lon))result.push({type:type,kind:"point",coords:[[el.lat,el.lon]]});
          return;
        }
        var linear=tags.area==="no"||["river","stream","canal"].includes(tags.waterway)||["coastline","cliff"].includes(tags.natural);
        if(el.type==="relation"){
          var members=el.members || [];
          var outers=stitch(members.filter(function(m){return m.role!=="inner";}).map(function(m){return geometry(m.geometry);}));
          var holes=stitch(members.filter(function(m){return m.role==="inner";}).map(function(m){return geometry(m.geometry);}))
            .filter(function(p){return p.length>=4&&same(p[0],p[p.length-1]);});
          outers.forEach(function(coords){
            var polygon=!linear&&coords.length>=4&&same(coords[0],coords[coords.length-1]);
            result.push({type:type,kind:polygon?"polygon":"line",coords:coords,holes:polygon?holes:[]});
          });
        }else{
          var coords=simplify(geometry(el.geometry));if(!coords.length)return;
          var polygon=!linear&&coords.length>=4&&same(coords[0],coords[coords.length-1]);
          result.push({type:type,kind:polygon?"polygon":coords.length>1?"line":"point",coords:coords});
        }
      });
    });
    return result;
  }
  function validShape(p){
    function ring(r){return Array.isArray(r)&&r.length>0&&r.every(function(v){
      return Array.isArray(v)&&Number.isFinite(v[0])&&Number.isFinite(v[1])&&Math.abs(v[0])<=90&&Math.abs(v[1])<=180;
    });}
    return p&&(p.type==="noSpawn"||D.types[p.type])&&["polygon","line","point"].includes(p.kind)&&ring(p.coords)&&
      (!p.holes||Array.isArray(p.holes)&&p.holes.every(ring));
  }
  function queryFor(p){
    var dy=C.tileM/2/C.gridLatM,dx=dy/Math.cos(p.lat*Math.PI/180);
    var bbox=[p.lat-dy,p.lng-dx,p.lat+dy,p.lng+dx].join(","),selectors=[];
    pairs(D.placeTags).map(function(p){return p[1];}).concat([D.noSpawnTags]).forEach(function(mapping){
      pairs(mapping).forEach(function(p){selectors.push('nwr["'+p[0]+'"~"^('+p[1].join("|")+')$"]('+bbox+");");});
    });
    return "[out:json][timeout:"+C.overpassTimeoutS+"];("+selectors.join("")+");out geom("+bbox+");";
  }
  async function requestPlaces(){
    if(mock){if(!places.length)places=mockPlaces();placeMessage="Offline mock places";updateMap();status();return;}
    if(!gpsReady)return;
    var wanted=H.cellId(s.position,C.tileM);if(wanted===tile)return;
    tile=wanted;var ticket=++requestId;
    if(controller){controller.abort();controller=null;}
    try{
      var raw=localStorage.getItem(D.cachePrefix+wanted),cached=raw&&JSON.parse(raw);
      if(cached&&Number.isFinite(cached.at)&&Date.now()>=cached.at&&Date.now()-cached.at<C.cacheMs&&
        Array.isArray(cached.places)&&cached.places.every(validShape)){
        places=cached.places;placeMessage="Cached local places";updateMap();status();return;
      }
    }catch(e){toast("Place cache unavailable: "+e.message);}
    places=places.filter(function(p){return p.type==="noSpawn";});updateMap();
    if(failures.has(wanted)&&Date.now()-failures.get(wanted)<C.fetchCooldownMs){
      tile=null;placeMessage="Wild nodes · place service cooling down";status();return;
    }
    if(Date.now()<nextFetch){tile=null;placeMessage="Wild nodes · waiting to load places";status();return;}
    nextFetch=Date.now()+C.fetchCooldownMs;
    placeMessage="Loading local places…";status();
    var errors=[];
    for(const url of D.overpassUrls){
      if(refused.has(url))continue;
      const active=controller=new AbortController();
      const timeout=setTimeout(function(){active.abort();},C.fetchTimeoutMs/D.overpassUrls.length);
      try{
        var response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},
          body:new URLSearchParams({data:queryFor(s.position)}).toString(),signal:active.signal});
        // 403/406/429 mean "stop asking": respect it for the rest of the session.
        if(!response.ok){if([403,406,429].includes(response.status))refused.add(url);throw new Error("HTTP "+response.status);}
        var data=await response.json();if(data.remark||!Array.isArray(data.elements))throw new Error(data.remark || "Invalid response");
        var parsed=parsePlaces(data).filter(validShape);if(ticket!==requestId)return;
        places=parsed;
        try{localStorage.setItem(D.cachePrefix+wanted,JSON.stringify({at:Date.now(),places:places}));}
        catch(e){toast("Places loaded; caching failed: "+e.message);}
        placeMessage=places.length?"Local places loaded":"No mapped places · wild nodes";updateMap();status();return;
      }catch(e){
        if(ticket!==requestId)return;
        errors.push(new URL(url).host+": "+(e.name==="AbortError"?"timed out":e instanceof SyntaxError?"error page":e.message));
      }finally{clearTimeout(timeout);if(controller===active)controller=null;}
    }
    failures.set(wanted,Date.now());tile=null;placeMessage="Place servers busy · wild nodes · retrying every minute";
    toast("Could not load places ("+(errors.join("; ")||"all servers refused")+"). Using wild nodes.");updateMap();status();
  }
  function exportSave(){
    var url=URL.createObjectURL(new Blob([JSON.stringify(s,null,2)],{type:"application/json"})),a=document.createElement("a");
    a.href=url;a.download="hedgewalk-save-"+new Date(now).toISOString().slice(0,10)+".json";
    document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},C.clockTickMs);
  }
  document.addEventListener("click",function(e){
    var nav=e.target.closest("[data-tab]");if(nav){showTab(nav.dataset.tab);return;}
    var b=e.target.closest("[data-action]");if(!b||b.disabled)return;
    var action=b.dataset.action,id=b.dataset.id;
    if(action==="choose"){
      selected=checked("setup-profession");if(selected.length!==C.professionCount)return toast("Choose exactly "+C.professionCount+" professions.");
      s.professions=selected.slice();step=2;save();renderSetup();updateMap();
    }else if(action==="back"){step=1;renderSetup();}
    else if(action==="initial-hq"||action==="move-hq"){
      if(!gpsReady)return toast("Wait for your location, or open ?sim=1.");
      act(function(){return H.setHQ(s,s.position,now);},D.safetyLine);
    }else if(action==="drink")act(function(){return H.drink(s,id,now);},name(id)+" activated.");
    else if(action==="drop")act(function(){return H.drop(s,id,Number(b.dataset.qty));},"Dropped "+b.dataset.qty+" "+name(id)+".");
    else if(action==="withdraw")act(function(){return H.withdraw(s,id,1);},name(id)+" moved into your bag.");
    else if(action==="craft"||action==="craft-all")act(function(){return H.craft(s,id,action==="craft-all",now);},
      function(r){return "Crafted "+r.quantity+" "+name(id)+".";});
    else if(action==="buy"||action==="sell")act(function(){return action==="buy"?H.buy(s,id,qty):H.sell(s,id,qty);},
      (action==="buy"?"Bought ":"Sold ")+qty+" "+name(id)+".");
    else if(action==="order"){
      var order=H.orders(now).find(function(o){return o.id===id;});
      act(function(){return H.handIn(s,order,now);},order?"Order completed: +"+fmt(order.pay)+" gold.":"");
    }else if(action==="respec")act(function(){return H.respec(s,checked("respec"));},"Professions changed.");
    else if(action==="equip")act(function(){return H.equip(s,id);},"Equipment updated.");
    else if(action==="export"){
      try{exportSave();}catch(error){toast("Export failed: "+error.message);}
    }else if(action==="import")$("import-file").click();
    else if(action==="reset"){
      try{localStorage.removeItem(D.saveKey);}catch(error){return toast("Reset failed: "+error.message);}
      var old=s.position;s=H.createSave(now);s.position=old || {lat:start.lat,lng:start.lng};selected=[];step=1;
      tile=null;save();render();requestPlaces();toast("Save reset.");
    }
  });
  document.addEventListener("change",function(e){if(e.target.id==="market-qty"){qty=Number(e.target.value);renderHQ();}});
  $("import-file").addEventListener("change",async function(e){
    var file=e.target.files[0];e.target.value="";if(!file)return;
    try{
      if(file.size>C.maxImportBytes)throw new Error("Save file is too large");
      var imported=H.migrateSave(JSON.parse(await file.text()),now);
      imported.position=imported.position || s.position || {lat:start.lat,lng:start.lng};
      s=imported;selected=s.professions.slice();step=selected.length===C.professionCount?2:1;tile=null;
      save();render();if(map)map.setView([s.position.lat,s.position.lng],C.mapZoom);requestPlaces();toast("Save imported.");
    }catch(error){toast("Import failed: "+error.message);}
  });
  function tick(time){
    now=Number.isFinite(time)?time:Date.now();
    var changed=H.tick(s,now),bucket=H.bucket(s,now),day=H.orders(now)[0].date;
    if(changed)save();
    if(changed||day!==lastDay)render();
    else{summary();stats();if(bucket!==lastBucket)updateMap();}
    lastBucket=bucket;lastDay=day;
    if(tile===null&&Date.now()>=nextFetch)requestPlaces();
  }
  window.__hw={getState:function(){return JSON.parse(JSON.stringify(s));},
    setPosition:function(a,b){setPosition(Number(a),Number(b),0);return this.getState();},tick:tick,
    nodes:function(){return nodes.filter(function(n){return !(s.gathered[n.id]>now);}).map(function(n){return {id:n.id,lat:n.lat,lng:n.lng,type:n.type};});}};
  if(window.L){
    map=L.map("map",{zoomControl:false}).setView([start.lat,start.lng],C.mapZoom);
    L.control.zoom({position:"topright"}).addTo(map);
    var tileLayer=L.tileLayer(D.tileUrl,{maxZoom:C.mapMaxZoom,attribution:D.attribution}).addTo(map),tileWarned=false;
    tileLayer.on("tileerror",function(){
      if(tileWarned)return;tileWarned=true;mapMessage="Map tiles unavailable; gathering markers still work.";status();
    });
    layer=L.layerGroup().addTo(map);
    circle=L.circle([start.lat,start.lng],{radius:H.reach(s),weight:2,fillOpacity:.08,interactive:false}).addTo(map);
    player=L.marker([start.lat,start.lng],{draggable:sim,interactive:sim,title:sim?"Drag to walk":"Your location"}).addTo(map);
    if(sim){
      player.on("dragend",function(){var p=player.getLatLng();now=Date.now();setPosition(p.lat,p.lng,0);});
      map.on("click contextmenu",function(e){
        if(e.originalEvent)L.DomEvent.preventDefault(e.originalEvent);now=Date.now();setPosition(e.latlng.lat,e.latlng.lng,0);
      });
    }
  }else mapMessage="Bundled Leaflet could not load. Check vendor/leaflet/leaflet.js.";
  function gpsError(e){
    gpsReady=false;updateGate();
    gpsMessage=(e.code===1?"Location permission denied.":"GPS unavailable: "+e.message+".")+" Open ?sim=1 to use the simulator.";
    status();renderSetup();toast(gpsMessage);
  }
  if(!sim){
    if(!navigator.geolocation)gpsError({message:"this browser has no geolocation"});
    else try{
      navigator.geolocation.watchPosition(function(fix){
        now=Date.now();var p=fix.coords,first=!gpsReady;
        gpsMessage="GPS accuracy ±"+Math.round(p.accuracy)+" m"+(p.accuracy>C.gpsAccuracyM?
          "; distance waits for accuracy within "+C.gpsAccuracyM+" m.":"");
        setPosition(p.latitude,p.longitude,p.accuracy,p.speed);
        if(first&&map)map.setView([p.latitude,p.longitude],C.mapZoom);status();
      },gpsError,{enableHighAccuracy:true,maximumAge:0,timeout:C.fetchTimeoutMs});
    }catch(e){gpsError(e);}
  }
  if(mock)places=mockPlaces();
  render();if(gpsReady||mock)requestPlaces();
  setInterval(function(){tick();},C.clockTickMs);
})();
