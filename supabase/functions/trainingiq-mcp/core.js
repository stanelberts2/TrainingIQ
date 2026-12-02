export const SCOPE="training:read";
export const isUuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const allowedRedirect=v=>typeof v==="string"&&/^https:\/\/chatgpt\.com\/connector(?:_platform_oauth_redirect|\/oauth\/[a-zA-Z0-9_-]{1,200})$/.test(v);
export const validChallenge=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v);
export const validVerifier=v=>typeof v==="string"&&/^[A-Za-z0-9._~-]{43,128}$/.test(v);
export const validOpaque=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function b64url(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
export async function hash(v){return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))));}
export function randomToken(){return b64url(crypto.getRandomValues(new Uint8Array(32)));}
export function redirectWith(uri,params){if(!allowedRedirect(uri))throw Error("invalid_redirect");const u=new URL(uri);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!==null)u.searchParams.set(k,String(v));return u.href;}
export function validDate(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const t=Date.parse(v+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;}
export function dateWindow(from,to,today=new Date().toISOString().slice(0,10),maxDays=366){
 const end=to??today;
 if(!validDate(end))throw Error("invalid_date");
 const start=from??new Date(Date.parse(end+"T00:00:00Z")-89*86400000).toISOString().slice(0,10);
 if(!validDate(start)||end<start||end>today||(Date.parse(end)-Date.parse(start))/86400000+1>maxDays)throw Error("invalid_date_range");
 return {from:start,to:end};
}
export function parseDocumentId(id){
 if(typeof id!=="string"||id.length>180)throw Error("invalid_id");
 if(id.startsWith("combined:")&&/^[A-Za-z0-9_.:-]{1,160}$/.test(id.slice(9)))return {kind:"combined",value:id.slice(9)};
 if(id.startsWith("workout:")&&/^[A-Za-z0-9_.:-]{1,160}$/.test(id.slice(8)))return {kind:"workout",value:id.slice(8)};
 if(id.startsWith("recovery:")&&validDate(id.slice(9)))return {kind:"recovery",value:id.slice(9)};
 if(id.startsWith("garmin:")&&/^\d{1,24}$/.test(id.slice(7)))return {kind:"garmin",value:id.slice(7)};
 throw Error("invalid_id");
}
export function validateRegistration(body){
 if(!body||!Array.isArray(body.redirect_uris)||body.redirect_uris.length!==1||!allowedRedirect(body.redirect_uris[0]))throw Error("invalid_redirect_uri");
 if(body.token_endpoint_auth_method!=="none")throw Error("invalid_client_metadata");
 if(body.grant_types&&(!Array.isArray(body.grant_types)||!body.grant_types.includes("authorization_code")||body.grant_types.some(x=>!["authorization_code","refresh_token"].includes(x))))throw Error("invalid_client_metadata");
 return body.redirect_uris[0];
}
export const TOOL_DEFS=[
 {name:"search",description:"Search your own TrainingIQ workout titles, Garmin activities and dated recovery records. Results include source-specific document IDs. Use list_workouts and list_recovery for complete date ranges.",inputSchema:{type:"object",properties:{query:{type:"string",maxLength:200}},required:["query"],additionalProperties:false}},
 {name:"fetch",description:"Fetch a TrainingIQ document by ID from search, including individual stored workout laps or Garmin FIT lap measurements where available. Do not equate timer, moving and elapsed pace.",inputSchema:{type:"object",properties:{id:{type:"string",maxLength:180}},required:["id"],additionalProperties:false}},
 {name:"list_combined_workouts",description:"Preferred training history: combined Garmin, Strava, manual and Intervals.icu sources with field provenance, unique session IDs, separate pace definitions and FIT status. Use pagination; ambiguous Garmin matches remain separate in the source audit.",inputSchema:{type:"object",properties:{from:{type:"string",format:"date"},to:{type:"string",format:"date"},limit:{type:"integer",minimum:1,maximum:100},offset:{type:"integer",minimum:0,maximum:10000}},additionalProperties:false}},
 {name:"list_workouts",description:"Read workout summaries for an inclusive date range, including source, duplicate flag and source-record ID. Default returns canonical records only. Use pagination for complete results. Never infer missing measurements.",inputSchema:{type:"object",properties:{from:{type:"string",format:"date"},to:{type:"string",format:"date"},limit:{type:"integer",minimum:1,maximum:100},offset:{type:"integer",minimum:0,maximum:10000},include_duplicates:{type:"boolean"}},additionalProperties:false}},
 {name:"list_recovery",description:"Read daily Garmin recovery observations: sleep, HRV, resting HR, Body Battery, stress and measured VO2max. Null means missing.",inputSchema:{type:"object",properties:{from:{type:"string",format:"date"},to:{type:"string",format:"date"}},additionalProperties:false}},
 {name:"get_training_plan",description:"Read planned sessions, personal goals and recorded personal records. This tool only reads existing records; future sessions are plans, not completed training.",inputSchema:{type:"object",properties:{from:{type:"string",format:"date"},to:{type:"string",format:"date"}},additionalProperties:false}},
 {name:"list_garmin_activities",description:"Read original Garmin activity summaries by date, including distinct timer, moving and elapsed durations. Fetch individual IDs for FIT laps.",inputSchema:{type:"object",properties:{from:{type:"string",format:"date"},to:{type:"string",format:"date"},limit:{type:"integer",minimum:1,maximum:100},offset:{type:"integer",minimum:0,maximum:10000}},additionalProperties:false}}
].map(x=>({...x,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},securitySchemes:[{type:"oauth2",scopes:[SCOPE]}],_meta:{securitySchemes:[{type:"oauth2",scopes:[SCOPE]}]}}));
export function pagination(args){const limit=args.limit??50,offset=args.offset??0;if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000)throw Error("invalid_pagination");return {limit,offset};}
