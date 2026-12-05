(function(root){
  "use strict";
  var D = typeof module !== "undefined" ? require("./data.js") : root.HWData;
  var C = D.C;
  var own = function(o, k){ return Object.prototype.hasOwnProperty.call(o, k); };
  function fail(error){ return {ok:false,error:error}; }
  function ok(extra){ return Object.assign({ok:true}, extra || {}); }
  function hash(value){
    var h = 2166136261, str = String(value);
    for(var i=0;i<str.length;i++){ h ^= str.charCodeAt(i); h = Math.imul(h,16777619); }
    return h >>> 0;
  }
  function rng(seed){
    var n = typeof seed === "number" ? seed >>> 0 : hash(seed);
    return function(){
      n += 0x6D2B79F5;
      var t = Math.imul(n ^ n >>> 15, 1 | n);
      t ^= t + Math.imul(t ^ t >>> 7,61 | t);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function distance(a,b){
    var r = Math.PI/180, p = (b.lat-a.lat)*r, q=(b.lng-a.lng)*r;
    var h=Math.sin(p/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(q/2)**2;
    return C.earthRadiusM*2*Math.asin(Math.sqrt(Math.min(1,h)));
  }
  function validPosition(p){
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
      Math.abs(p.lat)<=C.maxLatitude && Math.abs(p.lng)<=180;
  }
  function cellId(p,size){
    size=size || C.cellM;
    var row=Math.floor(p.lat*C.gridLatM/size);
    var scale=C.gridLatM*Math.cos((row+0.5)*size/C.gridLatM*Math.PI/180);
    return row+":"+Math.floor(p.lng*scale/size);
  }
  function cellBounds(id,size){
    size=size || C.cellM;
    var bits=id.split(":").map(Number), row=bits[0], col=bits[1];
    var scale=C.gridLatM*Math.cos((row+0.5)*size/C.gridLatM*Math.PI/180);
    return {south:row*size/C.gridLatM,north:(row+1)*size/C.gridLatM,
      west:col*size/scale,east:(col+1)*size/scale};
  }
  function onSegment(p,a,b){
    var cross=(p[1]-a[1])*(b[0]-a[0])-(p[0]-a[0])*(b[1]-a[1]);
    return Math.abs(cross)<1e-12 &&
      p[0]>=Math.min(a[0],b[0])-1e-10 && p[0]<=Math.max(a[0],b[0])+1e-10 &&
      p[1]>=Math.min(a[1],b[1])-1e-10 && p[1]<=Math.max(a[1],b[1])+1e-10;
  }
  function pointInPolygon(point,ring){
    var p=Array.isArray(point)?point:[point.lat,point.lng], inside=false;
    if(!ring || ring.length<3) return false;
    for(var i=0,j=ring.length-1;i<ring.length;j=i++){
      var a=ring[j], b=ring[i];
      if(onSegment(p,a,b)) return true;
      if((a[0]>p[0])!==(b[0]>p[0]) &&
        p[1]<(b[1]-a[1])*(p[0]-a[0])/(b[0]-a[0])+a[1]) inside=!inside;
    }
    return inside;
  }
  function inArea(p,shape){
    return pointInPolygon(p,shape.coords) &&
      !(shape.holes || []).some(function(h){ return pointInPolygon(p,h); });
  }
  function pointAlongLine(coords,fraction){
    if(!coords.length) return null;
    var lengths=[],total=0;
    for(var i=1;i<coords.length;i++){
      var length=distance({lat:coords[i-1][0],lng:coords[i-1][1]},{lat:coords[i][0],lng:coords[i][1]});
      lengths.push(length); total+=length;
    }
    var target=Math.max(0,Math.min(1,fraction))*total;
    for(var j=0;j<lengths.length;j++){
      if(target<=lengths[j]){
        var t=lengths[j]?target/lengths[j]:0;
        return {lat:coords[j][0]+(coords[j+1][0]-coords[j][0])*t,
          lng:coords[j][1]+(coords[j+1][1]-coords[j][1])*t};
      }
      target-=lengths[j];
    }
    return {lat:coords[coords.length-1][0],lng:coords[coords.length-1][1]};
  }
  function segmentDistance(p,a,b){
    var scale=C.gridLatM*Math.cos(p.lat*Math.PI/180);
    var x=(b[1]-a[1])*scale, y=(b[0]-a[0])*C.gridLatM;
    var px=(p.lng-a[1])*scale, py=(p.lat-a[0])*C.gridLatM;
    var t=x*x+y*y ? Math.max(0,Math.min(1,(px*x+py*y)/(x*x+y*y))) : 0;
    return Math.hypot(px-x*t,py-y*t);
  }
  function excluded(p,places){
    return places.some(function(shape){
      if(shape.type!=="noSpawn") return false;
      if(shape.kind==="polygon") return inArea(p,shape);
      if(shape.kind==="point") return distance(p,{lat:shape.coords[0][0],lng:shape.coords[0][1]})<=C.noSpawnPointM;
      for(var i=1;i<shape.coords.length;i++)
        if(segmentDistance(p,shape.coords[i-1],shape.coords[i])<=C.noSpawnLineM) return true;
      return false;
    });
  }
  function bounds(shape){
    var ys=shape.coords.map(function(p){return p[0];}),xs=shape.coords.map(function(p){return p[1];});
    return {south:Math.min.apply(null,ys),north:Math.max.apply(null,ys),
      west:Math.min.apply(null,xs),east:Math.max.apply(null,xs)};
  }
  function overlap(a,b){
    return a.south<=b.north && a.north>=b.south && a.west<=b.east && a.east>=b.west;
  }
  function contains(b,p){ return p.lat>=b.south && p.lat<b.north && p.lng>=b.west && p.lng<b.east; }
  function clip(a,b,box){
    var dx=b[1]-a[1],dy=b[0]-a[0],lo=0,hi=1;
    var ps=[-dx,dx,-dy,dy],qs=[a[1]-box.west,box.east-a[1],a[0]-box.south,box.north-a[0]];
    for(var i=0;i<4;i++){
      if(ps[i]===0){if(qs[i]<0)return null;}
      else{
        var t=qs[i]/ps[i];
        if(ps[i]<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);
        if(lo>hi)return null;
      }
    }
    return [[a[0]+lo*dy,a[1]+lo*dx],[a[0]+hi*dy,a[1]+hi*dx]];
  }
  function sample(shape,cell,random){
    if(shape.kind==="point"){
      var p={lat:shape.coords[0][0],lng:shape.coords[0][1]};
      return contains(cell,p)?p:null;
    }
    if(shape.kind==="line"){
      var segments=[],total=0;
      for(var i=1;i<shape.coords.length;i++){
        var seg=clip(shape.coords[i-1],shape.coords[i],cell);
        if(seg){
          var length=distance({lat:seg[0][0],lng:seg[0][1]},{lat:seg[1][0],lng:seg[1][1]});
          segments.push({coords:seg,length:length});total+=length;
        }
      }
      if(!segments.length)return null;
      var target=random()*total;
      for(var j=0;j<segments.length;j++){
        if(target<=segments[j].length)return pointAlongLine(segments[j].coords,segments[j].length?target/segments[j].length:0);
        target-=segments[j].length;
      }
      return null;
    }
    var b=bounds(shape),south=Math.max(cell.south,b.south),north=Math.min(cell.north,b.north),
      west=Math.max(cell.west,b.west),east=Math.min(cell.east,b.east);
    if(south>north||west>east)return null;
    var candidate={lat:south+(north-south)*random(),lng:west+(east-west)*random()};
    return inArea(candidate,shape)?candidate:null;
  }
  function active(s,id,now){ return (s.potions[id] || 0)>now; }
  function bucket(s,now){
    var ms=active(s,"swiftgrow",now)?C.swiftBucketMs:C.bucketMs;
    return (ms===C.bucketMs?"h:":"s:")+Math.floor(now/ms);
  }
  function generateNodes(places,position,professions,now,s){
    s=s || {potions:{}};
    if(!validPosition(position))return [];
    var types=professions.filter(function(id){return D.professions[id]&&D.professions[id].kind==="gather";})
      .map(function(id){return D.professions[id].type;}).sort();
    var key=bucket(s,now),ms=active(s,"swiftgrow",now)?C.swiftBucketMs:C.bucketMs;
    var expiry=(Math.floor(now/ms)+1)*ms;
    var dy=C.maxPlaceRadiusM/C.gridLatM,dx=dy/Math.cos(position.lat*Math.PI/180);
    var windowBox={south:position.lat-dy,north:position.lat+dy,west:position.lng-dx,east:position.lng+dx};
    var shapes=places.filter(function(p){return p.coords&&p.coords.length&&types.indexOf(p.type)>=0;})
      .map(function(p){return {shape:p,box:bounds(p),sort:JSON.stringify(p)};})
      .filter(function(p){return overlap(p.box,windowBox);})
      .sort(function(a,b){return a.sort<b.sort?-1:a.sort>b.sort?1:0;});
    var nodes=[],minRow=Math.floor(windowBox.south*C.gridLatM/C.cellM),maxRow=Math.floor(windowBox.north*C.gridLatM/C.cellM);
    for(var row=minRow;row<=maxRow;row++){
      var scale=C.gridLatM*Math.cos((row+0.5)*C.cellM/C.gridLatM*Math.PI/180);
      var minCol=Math.floor(windowBox.west*scale/C.cellM),maxCol=Math.floor(windowBox.east*scale/C.cellM);
      for(var col=minCol;col<=maxCol;col++){
        var cell=row+":"+col,box=cellBounds(cell);
        types.forEach(function(type){
          var matches=shapes.filter(function(p){return p.shape.type===type&&overlap(p.box,box);});
          if(!matches.length)return;
          var random=rng(cell+":"+type+":"+key),start=Math.floor(random()*matches.length),point=null;
          for(var tries=0;tries<C.spawnTries;tries++){
            var shape=matches[(start+tries)%matches.length].shape,candidate=sample(shape,box,random);
            if(candidate&&contains(box,candidate)&&!excluded(candidate,places)){point=candidate;break;}
          }
          if(point)nodes.push({id:cell+":"+type+":"+key,type:type,lat:point.lat,lng:point.lng,
            wild:false,expiresAt:expiry});
        });
      }
    }
    if(types.length&&!nodes.some(function(n){return distance(n,position)<=C.fallbackRadiusM;})){
      var homeCell=cellId(position),b=cellBounds(homeCell);
      var center={lat:(b.south+b.north)/2,lng:(b.west+b.east)/2};
      var random=rng("wild:"+homeCell+":"+key);
      for(var k=0;k<C.fallbackCount;k++){
        for(var attempt=0;attempt<C.spawnTries;attempt++){
          var angle=random()*Math.PI*2,r=C.fallbackMinM+random()*(C.fallbackMaxM-C.fallbackMinM);
          var p={lat:center.lat+Math.sin(angle)*r/C.gridLatM,
            lng:center.lng+Math.cos(angle)*r/(C.gridLatM*Math.cos(center.lat*Math.PI/180))};
          if(!excluded(p,places)){
            nodes.push({id:"wild:"+homeCell+":"+types[k%types.length]+":"+k+":"+key,
              type:types[k%types.length],lat:p.lat,lng:p.lng,wild:true,expiresAt:expiry});
            break;
          }
        }
      }
    }
    return nodes;
  }
  function bagCount(s){ return Object.keys(s.bag).reduce(function(n,id){return n+s.bag[id];},0); }
  function tool(s,id){return (s.owned[id] || 0)>0&&s.equipped.tools.indexOf(id)>=0;}
  function bagCapacity(s){ return tool(s,"satchel")?C.satchelSize:C.bagSize; }
  function reach(s){ return tool(s,"lens2")?C.lens2ReachM:tool(s,"lens1")?C.lens1ReachM:C.reachM; }
  function atHQ(s){return !!s.hq&&validPosition(s.position)&&distance(s.position,s.hq)<=C.hqReachM;}
  function add(inv,id,n){inv[id]=(inv[id] || 0)+n;if(!inv[id])delete inv[id];}
  function inventoryCount(s,id){return (s.bag[id] || 0)+(s.storage[id] || 0)+(s.owned[id] || 0);}
  function consume(s,id,n){
    var stored=Math.min(s.storage[id] || 0,n);add(s.storage,id,-stored);n-=stored;
    var carried=Math.min(s.bag[id] || 0,n);add(s.bag,id,-carried);n-=carried;
    if(n)add(s.owned,id,-n);
  }
  function autoUnload(s){
    if(!atHQ(s))return false;
    var changed=false;
    Object.keys(s.bag).forEach(function(id){
      if(!D.items[id]||D.items[id].kind!=="potion"){add(s.storage,id,s.bag[id]);delete s.bag[id];changed=true;}
    });
    return changed;
  }
  function gather(s,node,options){
    var o=options || {},now=o.now===undefined?Date.now():o.now;
    if(!node||!D.types[node.type])return fail("Unknown node.");
    if(!s.professions.some(function(p){return D.professions[p].type===node.type;}))return fail("You need this gathering profession.");
    if(!o.ignoreSpeed&&(o.speedKmh===undefined?s.speedKmh:o.speedKmh)>C.speedLockKmh)
      return fail("Slow down: gathering is locked above "+C.speedLockKmh+" km/h.");
    if(!validPosition(s.position)||distance(s.position,node)>reach(s))return fail("Walk closer to this node.");
    if(node.expiresAt<=now||node.id.slice(-bucket(s,now).length)!==bucket(s,now))return fail("This node has respawned.");
    if(s.gathered[node.id]>now)return fail("Already gathered. Come back after respawn.");
    var quantity=active(s,"doubleHarvest",now)?C.harvestQuantity:1;
    if(bagCount(s)+quantity>bagCapacity(s))return fail("Bag full. Make room for this gather.");
    var rareChance=tool(s,"luckyCharm")?C.luckyRareChance:C.rareChance;
    if(active(s,"seer",now))rareChance*=C.seerMultiplier;
    var rare=!node.wild&&(o.rng || Math.random)()<rareChance;
    var id=D.types[node.type][rare?"rare":"common"];
    add(s.bag,id,quantity);s.gathered[node.id]=node.expiresAt;s.stats.gathers++;
    autoUnload(s);
    return ok({item:id,quantity:quantity,rare:rare});
  }
  function basePrice(id){var item=D.materials[id] || D.items[id];return item?item.base:0;}
  function validQuantity(n){return Number.isSafeInteger(n)&&n>0&&n<=C.maxSaveCount;}
  function validProfessions(profs){
    return Array.isArray(profs)&&profs.length===C.professionCount&&new Set(profs).size===C.professionCount&&
      profs.every(function(p){return own(D.professions,p);});
  }
  function chooseProfessions(s,profs){
    if(s.professions.length||s.hq)return fail("Use respec at HQ to change professions.");
    if(!validProfessions(profs))return fail("Pick exactly two different professions.");
    s.professions=profs.slice();return ok();
  }
  function acquire(s,id,quantity){
    var item=D.items[id];
    if(!item){add(s.storage,id,quantity);return;}
    if(item.kind==="potion"){
      var fits=Math.min(quantity,Math.max(0,bagCapacity(s)-bagCount(s)));
      if(fits)add(s.bag,id,fits);if(quantity>fits)add(s.storage,id,quantity-fits);
    }else{
      var first=!s.owned[id];add(s.owned,id,quantity);
      if(first){
        if(item.kind==="tool"){
          if(id==="lens2")s.equipped.tools=s.equipped.tools.filter(function(x){return x!=="lens1";});
          if(id!=="lens1"||!tool(s,"lens2"))s.equipped.tools.push(id);
        }else s.equipped[item.kind==="dye"?"dye":"cosmetic"]=id;
      }
    }
  }
  function craft(s,id,all,now){
    if(!atHQ(s))return fail("Walk to HQ to craft.");
    var item=D.items[id];if(!item)return fail("Unknown recipe.");
    if(s.professions.indexOf(item.profession)<0)return fail("You need "+D.professions[item.profession].name+".");
    if(item.requires&&!(s.owned[item.requires]>0))return fail("Requires "+D.items[item.requires].name+".");
    var batches=Math.min.apply(null,Object.keys(item.inputs).map(function(m){return Math.floor(inventoryCount(s,m)/item.inputs[m]);}));
    if(!batches)return fail("Not enough materials.");
    batches=all?batches:1;
    Object.keys(item.inputs).forEach(function(m){consume(s,m,item.inputs[m]*batches);});
    var quantity=batches*(item.profession==="alchemy"&&tool(s,"twinAlembic")?C.alembicQuantity:1);
    acquire(s,id,quantity);s.stats.crafts+=batches;return ok({item:id,quantity:quantity,batches:batches});
  }
  function buy(s,id,quantity){
    if(!atHQ(s))return fail("Walk to HQ to buy.");
    if(!(own(D.materials,id)||own(D.items,id))||!validQuantity(quantity))return fail("Invalid purchase.");
    var item=D.items[id],cost=basePrice(id)*C.buyMultiplier*quantity;
    if(item&&item.requires&&!(s.owned[item.requires]>0))return fail("Requires "+D.items[item.requires].name+".");
    if(s.gold+1e-8<cost)return fail("Not enough gold.");
    s.gold=money(s.gold-cost);acquire(s,id,quantity);s.stats.marketBuys+=quantity;return ok({cost:cost});
  }
  function money(n){return Math.round(n*1000000)/1000000;}
  function sell(s,id,quantity){
    if(!atHQ(s))return fail("Walk to HQ to sell.");
    if(!(own(D.materials,id)||own(D.items,id))||!validQuantity(quantity)||inventoryCount(s,id)<quantity)return fail("Not enough items.");
    if(id==="satchel"&&inventoryCount(s,id)===quantity&&bagCount(s)>C.bagSize)return fail("Make room before selling your Satchel.");
    consume(s,id,quantity);
    if(!s.owned[id]){
      s.equipped.tools=s.equipped.tools.filter(function(x){return x!==id;});
      if(s.equipped.cosmetic===id)s.equipped.cosmetic=null;if(s.equipped.dye===id)s.equipped.dye=null;
    }
    var pay=basePrice(id)*C.sellMultiplier*quantity;s.gold=money(s.gold+pay);return ok({pay:pay});
  }
  function dateKey(now){return new Date(now).toISOString().slice(0,10);}
  function orders(now){
    var date=dateKey(now),random=rng("orders:"+date),ids=Object.keys(D.materials);
    for(var i=ids.length-1;i>0;i--){var j=Math.floor(random()*(i+1)),tmp=ids[i];ids[i]=ids[j];ids[j]=tmp;}
    return ids.slice(0,C.ordersPerDay).map(function(id,index){
      var quantity=C.orderMinQuantity+Math.floor(random()*(C.orderMaxQuantity-C.orderMinQuantity+1));
      return {id:date+":"+index,date:date,item:id,quantity:quantity,pay:money(basePrice(id)*quantity*C.orderMultiplier)};
    });
  }
  function handIn(s,order,now){
    if(!atHQ(s))return fail("Walk to HQ to hand in an order.");
    var canonical=orders(now).find(function(o){return o.id===(order&&order.id);});
    if(!canonical)return fail("This order has expired.");
    var done=s.completedOrders[canonical.date] || [];
    if(done.indexOf(canonical.id)>=0)return fail("Order already completed.");
    if(inventoryCount(s,canonical.item)<canonical.quantity)return fail("Not enough materials.");
    consume(s,canonical.item,canonical.quantity);s.gold=money(s.gold+canonical.pay);
    s.completedOrders[canonical.date]=done.concat(canonical.id);return ok({pay:canonical.pay});
  }
  function respec(s,profs){
    if(!atHQ(s))return fail("Walk to HQ to change professions.");
    if(!validProfessions(profs))return fail("Pick exactly two different professions.");
    if(profs.slice().sort().join(",")===s.professions.slice().sort().join(","))return fail("Choose different professions.");
    if(s.gold<C.respecGold)return fail("Respec costs "+C.respecGold+" gold.");
    s.gold=money(s.gold-C.respecGold);s.professions=profs.slice();return ok();
  }
  function equip(s,id){
    var item=D.items[id];if(!item||!s.owned[id]||item.kind==="potion")return fail("You do not own this equipment.");
    if(item.kind==="tool"){
      var index=s.equipped.tools.indexOf(id);
      if(index>=0){
        if(id==="satchel"&&bagCount(s)>C.bagSize)return fail("Your bag needs the Satchel's extra space.");
        s.equipped.tools.splice(index,1);
      }else{
        if(id==="lens1"||id==="lens2")s.equipped.tools=s.equipped.tools.filter(function(x){return x!=="lens1"&&x!=="lens2";});
        s.equipped.tools.push(id);
      }
    }else{
      var slot=item.kind==="dye"?"dye":"cosmetic";s.equipped[slot]=s.equipped[slot]===id?null:id;
    }
    return ok();
  }
  function drink(s,id,now){
    if(!D.items[id]||D.items[id].kind!=="potion"||!(s.bag[id]>0))return fail("Carry this potion in your bag first.");
    add(s.bag,id,-1);s.potions[id]=now+C.potionMs;return ok();
  }
  function drop(s,id,quantity){
    if(!validQuantity(quantity)||!(s.bag[id]>=quantity))return fail("Not enough items in your bag.");
    add(s.bag,id,-quantity);return ok();
  }
  function withdraw(s,id,quantity){
    if(!atHQ(s))return fail("Walk to HQ to take potions.");
    if(!D.items[id]||D.items[id].kind!=="potion"||!validQuantity(quantity)||!(s.storage[id]>=quantity))return fail("Not enough stored potions.");
    if(bagCount(s)+quantity>bagCapacity(s))return fail("Bag full.");
    add(s.storage,id,-quantity);add(s.bag,id,quantity);return ok();
  }
  function setHQ(s,p,now){
    if(!validPosition(p))return fail("Wait for a valid position.");
    if(!validProfessions(s.professions))return fail("Pick two professions first.");
    if(s.hq&&now-s.hqMovedAt<C.hqMoveMs)return fail("HQ can move once every 7 days.");
    s.hq={lat:p.lat,lng:p.lng};s.hqMovedAt=now;s.walkAway=false;
    if(validPosition(s.position))s.lastFix={lat:s.position.lat,lng:s.position.lng,time:now};
    autoUnload(s);return ok();
  }
  function recordPosition(s,p,options){
    var o=options || {},now=o.now===undefined?Date.now():o.now;
    if(!validPosition(p))return fail("Invalid location.");
    var reliable=p.accuracy===undefined||(Number.isFinite(p.accuracy)&&p.accuracy<=C.gpsAccuracyM);
    var speed=Number.isFinite(p.speed)&&p.speed>=0?p.speed*3.6:0;
    if(s.lastFix&&now>s.lastFix.time)
      speed=Number.isFinite(p.speed)&&p.speed>=0?p.speed*3.6:distance(s.lastFix,p)/(now-s.lastFix.time)*3600;
    s.position={lat:p.lat,lng:p.lng};s.speedKmh=speed;
    if(reliable&&o.trackDistance!==false){
      if(s.lastFix&&now>s.lastFix.time)s.stats.distanceM+=distance(s.lastFix,p);
      s.lastFix={lat:p.lat,lng:p.lng,time:now};
      if(s.hq){
        if(distance(s.position,s.hq)>C.walkAwayM)s.walkAway=true;
        if(atHQ(s)){if(s.walkAway){s.stats.walks++;s.walkAway=false;}autoUnload(s);}
      }
    }
    return ok({speedKmh:speed,reliable:reliable});
  }
  function tick(s,now){
    var changed=false;
    Object.keys(s.potions).forEach(function(id){if(s.potions[id]<=now){delete s.potions[id];changed=true;}});
    Object.keys(s.gathered).forEach(function(id){if(s.gathered[id]<=now){delete s.gathered[id];changed=true;}});
    var date=dateKey(now);
    Object.keys(s.completedOrders).forEach(function(d){if(d!==date){delete s.completedOrders[d];changed=true;}});
    if(autoUnload(s))changed=true;return changed;
  }
  function createSave(now){
    return {version:C.version,createdAt:now,professions:[],hq:null,hqMovedAt:0,position:null,
      bag:{},storage:{},owned:{},equipped:{tools:[],cosmetic:null,dye:null},potions:{},
      gold:C.startGold,speedKmh:0,gathered:{},completedOrders:{},walkAway:false,lastFix:null,
      stats:{walks:0,gathers:0,crafts:0,marketBuys:0,distanceM:0}};
  }
  function migrateSave(raw,now){
    if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new Error("Invalid save.");
    if(raw.version!==undefined&&(!Number.isInteger(raw.version)||raw.version<0||raw.version>C.version))throw new Error("Unsupported save version.");
    var s=createSave(now);
    function number(value,fallback,max){
      if(value===undefined)return fallback;
      if(!Number.isFinite(value)||value<0||value>max)throw new Error("Invalid numeric save value.");
      return value;
    }
    s.createdAt=number(raw.createdAt,now,Number.MAX_SAFE_INTEGER);
    if(raw.professions!==undefined){
      if(!Array.isArray(raw.professions)||raw.professions.length&& !validProfessions(raw.professions))throw new Error("Invalid professions.");
      s.professions=raw.professions.slice();
    }
    ["hq","position"].forEach(function(k){
      if(raw[k]!=null){if(!validPosition(raw[k]))throw new Error("Invalid saved location.");s[k]={lat:raw[k].lat,lng:raw[k].lng};}
    });
    if(s.hq&&!validProfessions(s.professions))throw new Error("HQ requires two professions.");
    s.hqMovedAt=number(raw.hqMovedAt,s.hq?s.createdAt:0,Number.MAX_SAFE_INTEGER);
    s.gold=number(raw.gold,C.startGold,C.maxGold);
    ["bag","storage","owned"].forEach(function(k){
      var inv=raw[k] || {};
      if(typeof inv!=="object"||Array.isArray(inv))throw new Error("Invalid inventory.");
      Object.keys(inv).forEach(function(id){
        if(!(own(D.materials,id)||own(D.items,id)))throw new Error("Unknown saved item.");
        var n=number(inv[id],0,C.maxSaveCount);if(!Number.isSafeInteger(n))throw new Error("Invalid item count.");
        if(n){
          var item=D.items[id];
          if(k==="owned"&&(!item||item.kind==="potion"))throw new Error("Invalid worn item.");
          if(k==="bag"&&item&&item.kind!=="potion")add(s.owned,id,n);
          else if(k==="storage"&&item&&item.kind!=="potion")add(s.owned,id,n);
          else add(s[k],id,n);
        }
      });
    });
    var eq=raw.equipped || {};
    if(eq.tools!==undefined&&!Array.isArray(eq.tools))throw new Error("Invalid tools.");
    s.equipped.tools=(eq.tools || []).filter(function(id,index,list){
      return D.items[id]&&D.items[id].kind==="tool"&&s.owned[id]>0&&list.indexOf(id)===index;
    });
    if(s.equipped.tools.indexOf("lens2")>=0)s.equipped.tools=s.equipped.tools.filter(function(id){return id!=="lens1";});
    ["dye","cosmetic"].forEach(function(k){if(D.items[eq[k]]&&D.items[eq[k]].kind===k&&s.owned[eq[k]]>0)s.equipped[k]=eq[k];});
    if(bagCount(s)>bagCapacity(s))throw new Error("Saved bag exceeds capacity.");
    var potions=raw.potions || {};
    ["swiftgrow","doubleHarvest","seer"].forEach(function(id){
      var expiry=number(potions[id],0,Number.MAX_SAFE_INTEGER);if(expiry>now)s.potions[id]=expiry;
    });
    var gathered=raw.gathered || {};
    if(typeof gathered!=="object"||Array.isArray(gathered))throw new Error("Invalid gathered history.");
    Object.keys(gathered).forEach(function(id){var t=number(gathered[id],0,Number.MAX_SAFE_INTEGER);if(t>now)s.gathered[id]=t;});
    var date=dateKey(now),completed=(raw.completedOrders || {})[date];
    if(completed!==undefined){
      if(!Array.isArray(completed))throw new Error("Invalid completed orders.");
      s.completedOrders[date]=orders(now).filter(function(o){return completed.indexOf(o.id)>=0;}).map(function(o){return o.id;});
    }
    Object.keys(s.stats).forEach(function(k){
      s.stats[k]=number(raw.stats&&raw.stats[k],0,Number.MAX_SAFE_INTEGER);
      if(k!=="distanceM"&&!Number.isSafeInteger(s.stats[k]))throw new Error("Invalid statistic.");
    });
    s.walkAway=raw.walkAway===true;
    // A reload must not count travel that happened while the page was closed.
    s.lastFix=null;s.speedKmh=0;
    return s;
  }
  var api={hash:hash,rng:rng,distance:distance,cellId:cellId,cellBounds:cellBounds,
    pointInPolygon:pointInPolygon,pointAlongLine:pointAlongLine,excluded:excluded,active:active,bucket:bucket,
    generateNodes:generateNodes,bagCount:bagCount,bagCapacity:bagCapacity,reach:reach,atHQ:atHQ,
    inventoryCount:inventoryCount,autoUnload:autoUnload,gather:gather,basePrice:basePrice,
    chooseProfessions:chooseProfessions,craft:craft,buy:buy,sell:sell,orders:orders,handIn:handIn,
    respec:respec,equip:equip,drink:drink,drop:drop,withdraw:withdraw,setHQ:setHQ,
    recordPosition:recordPosition,tick:tick,createSave:createSave,migrateSave:migrateSave};
  if(typeof module!=="undefined")module.exports=api;else root.HWLogic=api;
})(this);
