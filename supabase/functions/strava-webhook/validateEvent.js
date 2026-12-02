export function validateWebhookEvent(payload,now=Date.now()){
 if(!payload||typeof payload!=="object"||Array.isArray(payload))return null;
 const id=v=>/^\d{1,24}$/.test(String(v??""))?String(v):null;
 const object_id=id(payload.object_id),owner_id=id(payload.owner_id),subscription_id=id(payload.subscription_id),event_time=Number(payload.event_time);
 if(!object_id||!owner_id||!subscription_id||!Number.isSafeInteger(event_time)||event_time*1000<now-7*86400000||event_time*1000>now+5*60000)return null;
 if(payload.object_type!=="activity"||!["create","update","delete"].includes(payload.aspect_type))return null;
 return {object_type:"activity",aspect_type:payload.aspect_type,object_id,owner_id,subscription_id,event_time,updates:{}};
}
