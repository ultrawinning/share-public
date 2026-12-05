(function(root){
  "use strict";
  var C={
    version:1,startGold:50,respecGold:200,professionCount:2,
    cellM:100,reachM:40,lens1ReachM:55,lens2ReachM:70,
    bagSize:40,satchelSize:80,hqReachM:100,hqMoveMs:7*24*60*60*1000,
    bucketMs:60*60*1000,swiftBucketMs:30*60*1000,potionMs:30*60*1000,
    rareChance:0.05,luckyRareChance:0.10,seerMultiplier:3,harvestQuantity:2,alembicQuantity:2,
    craftBaseMultiplier:1.5,buyMultiplier:1.5,sellMultiplier:0.6,orderMultiplier:1.3,
    ordersPerDay:3,orderMinQuantity:3,orderMaxQuantity:7,
    fallbackRadiusM:300,fallbackCount:3,fallbackMinM:45,fallbackMaxM:120,spawnTries:80,
    speedLockKmh:20,walkAwayM:150,gpsAccuracyM:60,
    cacheMs:7*24*60*60*1000,tileM:1000,overpassTimeoutS:25,
    fetchTimeoutMs:30000,fetchCooldownMs:60000,defaultLat:38.7139,defaultLng:-9.1394,
    mapZoom:17,earthRadiusM:6371000,gridLatM:111320,maxLatitude:85,clockTickMs:1000,
    maxImportBytes:2000000,noSpawnPointM:30,noSpawnLineM:15,maxPlaceRadiusM:800,
    maxSaveCount:1000000000,maxGold:1000000000000,toastMs:4200,mapMaxZoom:19,iconPx:48
  };
  var professions={
    herbalism:{name:"Herbalism",kind:"gather",type:"herb",icon:"🌿"},
    fishing:{name:"Fishing",kind:"gather",type:"fish",icon:"🐟"},
    mining:{name:"Mining",kind:"gather",type:"ore",icon:"⛏️"},
    alchemy:{name:"Alchemy",kind:"craft",icon:"⚗️"},
    artifice:{name:"Artifice",kind:"craft",icon:"🛠️"}
  };
  var materials={
    sunleaf:{name:"Sunleaf",type:"herb",rare:false,base:4,icon:"🌿"},
    moonbloom:{name:"Moonbloom",type:"herb",rare:true,base:30,icon:"🌿✨"},
    riverScale:{name:"River Scale",type:"fish",rare:false,base:4,icon:"🐟"},
    pearl:{name:"Pearl",type:"fish",rare:true,base:35,icon:"🐟✨"},
    ironOre:{name:"Iron Ore",type:"ore",rare:false,base:5,icon:"⛏️"},
    starstone:{name:"Starstone",type:"ore",rare:true,base:40,icon:"⛏️✨"}
  };
  var types={
    herb:{name:"Herbs",icon:"🌿",common:"sunleaf",rare:"moonbloom",color:"#88bf71"},
    fish:{name:"Fish",icon:"🐟",common:"riverScale",rare:"pearl",color:"#77b9d7"},
    ore:{name:"Ore",icon:"⛏️",common:"ironOre",rare:"starstone",color:"#d9ab78"}
  };
  var items={
    swiftgrow:{name:"Swiftgrow Draught",profession:"alchemy",kind:"potion",icon:"🧪",
      inputs:{sunleaf:3,riverScale:1},description:"Nodes respawn every 30 minutes for 30 minutes."},
    doubleHarvest:{name:"Double Harvest Tonic",profession:"alchemy",kind:"potion",icon:"🧪",
      inputs:{moonbloom:2,riverScale:2},description:"Each gather gives 2 items for 30 minutes."},
    seer:{name:"Seer's Brew",profession:"alchemy",kind:"potion",icon:"🧪",
      inputs:{moonbloom:1,pearl:1},description:"Triple rare chance for 30 minutes."},
    lens1:{name:"Seeker's Lens I",profession:"artifice",kind:"tool",icon:"🔍",
      inputs:{ironOre:5,riverScale:2},description:"Gathering reach increases to 55 m."},
    lens2:{name:"Seeker's Lens II",profession:"artifice",kind:"tool",icon:"🔍",
      inputs:{ironOre:10,starstone:1,pearl:1},requires:"lens1",description:"Reach increases to 70 m; requires Lens I."},
    satchel:{name:"Forager's Satchel",profession:"artifice",kind:"tool",icon:"🎒",
      inputs:{sunleaf:6,ironOre:4},description:"Bag capacity increases to 80."},
    luckyCharm:{name:"Lucky Charm",profession:"artifice",kind:"tool",icon:"🍀",
      inputs:{starstone:1,pearl:1,moonbloom:1},description:"Base rare chance increases from 5% to 10%."},
    twinAlembic:{name:"Twin Alembic",profession:"artifice",kind:"tool",icon:"⚗️",
      inputs:{ironOre:8,starstone:2},description:"Every Alchemy craft produces 2."},
    verdantDye:{name:"Verdant Dye",profession:"alchemy",kind:"dye",icon:"🟢",
      inputs:{sunleaf:5},color:"#75b875",description:"Green player and HQ markers."},
    tideDye:{name:"Tide Dye",profession:"alchemy",kind:"dye",icon:"🔵",
      inputs:{riverScale:5},color:"#68b6e5",description:"Blue player and HQ markers."},
    emberDye:{name:"Ember Dye",profession:"alchemy",kind:"dye",icon:"🟠",
      inputs:{ironOre:3,sunleaf:2},color:"#efa45d",description:"Orange player and HQ markers."},
    hood:{name:"Wanderer's Hood",profession:"artifice",kind:"cosmetic",icon:"🧝",
      inputs:{ironOre:4,sunleaf:4},title:"Wanderer",description:"Hood marker; title Wanderer."},
    lantern:{name:"Lantern",profession:"artifice",kind:"cosmetic",icon:"🏮",
      inputs:{ironOre:3,pearl:1},title:"Lamplighter",glow:true,description:"Glowing marker; title Lamplighter."},
    crown:{name:"Antler Crown",profession:"artifice",kind:"cosmetic",icon:"🦌",
      inputs:{starstone:2,moonbloom:2},title:"Wildking",description:"Crown marker; title Wildking."}
  };
  Object.keys(items).forEach(function(id){
    items[id].base=Object.keys(items[id].inputs).reduce(function(total,m){
      return total+materials[m].base*items[id].inputs[m];
    },0)*C.craftBaseMultiplier;
  });
  var api={
    C:C,professions:professions,materials:materials,types:types,items:items,recipes:items,
    placeTags:{
      herb:{leisure:["park","nature_reserve"],landuse:["forest","meadow","grass","village_green"],natural:["wood","scrub","grassland"]},
      fish:{natural:["water","beach","coastline"],waterway:["river","stream","canal"],amenity:["fountain"]},
      ore:{natural:["bare_rock","cliff","stone","scree"],landuse:["quarry","construction","industrial"],man_made:["works"]}
    },
    noSpawnTags:{
      landuse:["cemetery","military","religious"],
      amenity:["grave_yard","place_of_worship","school","kindergarten","hospital","college","university"],
      historic:["memorial","monument"]
    },
    excludedFishTags:{leisure:["swimming_area"]},
    marketQuantities:[1,5,10],
    mockShapesM:[
      {type:"herb",kind:"polygon",coords:[[-180,-180],[-180,170],[220,170],[220,-180],[-180,-180]]},
      {type:"fish",kind:"line",coords:[[-400,-80],[-150,-40],[120,-100],[400,-70]]},
      {type:"ore",kind:"polygon",coords:[[-260,180],[-260,360],[-80,360],[-80,180],[-260,180]]},
      {type:"fish",kind:"point",coords:[[30,30]]},
      {type:"noSpawn",kind:"polygon",coords:[[60,60],[60,160],[170,160],[170,60],[60,60]]}
    ],
    saveKey:"hedgewalk.save.v1",cachePrefix:"hedgewalk.places.v1.",
    // Free public servers, tried in order. Not VK (Russia): players' location boxes should not go there.
    overpassUrls:["https://overpass-api.de/api/interpreter","https://overpass.private.coffee/api/interpreter"],
    tileUrl:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:"© OpenStreetMap contributors",
    defaultPlayerIcon:"🚶",hqIcon:"🏕️",defaultMarkerColor:"#e1c78e",
    safetyLine:"Watch where you walk. Don't enter private land.",
    validation:{passWalks:5,passDays:14,passHelpers:1,passAbsentMaterialBuys:1,killWalks:5,
      pass:"Open on your own on 5 or more walks in 14 days, craft a helper and feel its effect on the next walk, and buy a material your area lacks.",
      kill:"If it feels like a chore after 5 walks, stop. Do not add features to rescue it."}
  };
  if(typeof module!=="undefined")module.exports=api;else root.HWData=api;
})(this);
