// Read-only presentation of Garmin configuration. A zone floor is inclusive; max HR is a setting, not a hard cap.
const valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>0;
export function zoneRows(config){
 const floors=config?.zone_floors;
 if(!Array.isArray(floors)||floors.length!==5||!floors.every(valid)||!floors.every((n,i)=>i===0||n>floors[i-1]))return [];
 return floors.map((floor,i)=>({zone:i+1,lower:Math.ceil(floor),upper:i===4?null:Math.ceil(floors[i+1])-1}));
}
export function zoneForSport(configs,sport){
 if(!Array.isArray(configs))return null;
 const wanted=sport==="cycling"?["CYCLING"]:sport==="running"?["RUNNING","DEFAULT"]:["DEFAULT"];
 for(const s of wanted){const c=configs.find(x=>x?.sport===s&&zoneRows(x).length===5);if(c)return c;}
 return null;
}
