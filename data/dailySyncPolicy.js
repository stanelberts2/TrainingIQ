export function localSyncDay(now=new Date()){
 return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
export function dailySyncKey(owner){return "trainiq-last-auto-sync-at:"+owner;}
export function dailySyncDue({owner,lastSuccessfulDay,lastAttemptAt=0,busy=false,visible=true,now=new Date()}){
 return Boolean(owner&&visible&&!busy&&lastSuccessfulDay!==localSyncDay(now)&&now.getTime()-lastAttemptAt>=15*60*1000);
}
