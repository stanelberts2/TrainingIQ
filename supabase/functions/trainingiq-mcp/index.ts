import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {SCOPE,isUuid,allowedRedirect,validChallenge,validVerifier,validOpaque,hash,randomToken,redirectWith,validateRegistration} from "./core.js";
import {dispatchMcp,APP} from "./readTools.js";
const ISSUER="https://trainingiq-mcp.vercel.app";
const RESOURCE=ISSUER+"/mcp";
const META=ISSUER+"/.well-known/oauth-protected-resource/mcp";
const APP_ORIGIN=new URL(APP).origin;
const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const base={"Cache-Control":"no-store","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const cors={"Access-Control-Allow-Origin":APP_ORIGIN,"Access-Control-Allow-Headers":"authorization, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(value:unknown,status=200,extra={})=>new Response(JSON.stringify(value),{status,headers:{...base,"Content-Type":"application/json",...extra}});
const oauthError=(error:string,status=400)=>json({error},status);
const authError=async()=>json({error:"invalid_token"},401,{"WWW-Authenticate":await issuanceEnabled()?'Bearer resource_metadata="'+META+'", scope="'+SCOPE+'", error="invalid_token"':'Bearer error="invalid_token"'});
function bearer(req:Request){const h=req.headers.get("authorization")??"";return h.startsWith("Bearer ")?h.slice(7):"";}
async function smallBody(req:Request,max=32768){
 const length=Number(req.headers.get("content-length"));if(length>max)throw Error("invalid_request");
 const reader=req.body?.getReader();if(!reader)throw Error("invalid_request");
 const chunks=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error("invalid_request");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
async function bodyJson(req:Request,max=32768){if(!(req.headers.get("content-type")??"").toLowerCase().startsWith("application/json"))throw Error("invalid_request");return JSON.parse(await smallBody(req,max));}
function uniqueParams(p:URLSearchParams){const out:Record<string,string>={};for(const [k,v] of p){if(Object.hasOwn(out,k))throw Error("invalid_request");Object.defineProperty(out,k,{value:v,enumerable:true});}return out;}
async function ownerSession(req:Request){
 const token=bearer(req);if(token.length<20||token.length>16000)return null;
 const {data,error}=await c.auth.getUser(token);if(error||!data.user||data.user.is_anonymous)return null;
 const owner=await c.from("garmin_personal_owner").select("owner_id").eq("owner_id",data.user.id).maybeSingle();
 if(owner.error||owner.data?.owner_id!==data.user.id)return null;
 // If the account has an enrolled verified factor, do not approve from a lower assurance session.
 if(data.user.factors?.some(f=>f.status==="verified")){
  try{const p=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");const claims=JSON.parse(atob(p+"=".repeat((4-p.length%4)%4)));if(claims.aal!=="aal2")return null;}catch{return null;}
 }
 return data.user.id;
}
async function oauthOwner(req:Request){
 const token=bearer(req);if(!validOpaque(token))return null;
 const r=await c.from("tiq_mcp_tokens").select("owner_id,client_id,resource,access_expires_at,revoked_at").eq("access_hash",await hash(token)).eq("resource",RESOURCE).is("revoked_at",null).gt("access_expires_at",new Date().toISOString()).maybeSingle();
 if(r.error||!r.data)return null;
 const o=await c.from("garmin_personal_owner").select("owner_id").eq("owner_id",r.data.owner_id).maybeSingle();
 return !o.error&&o.data?.owner_id===r.data.owner_id?r.data.owner_id:null;
}
async function issuanceEnabled(){const r=await c.from("tiq_mcp_config").select("issuance_enabled").eq("singleton",true).maybeSingle();return !r.error&&r.data?.issuance_enabled===true;}
async function register(req:Request){
 const redirect=validateRegistration(await bodyJson(req,8192));
 const r=await c.rpc("tiq_mcp_register",{p_redirect:redirect});
 if(r.error)return oauthError("server_error",503);if(!r.data)return oauthError("temporarily_unavailable",429);
 return json({client_id:r.data,client_id_issued_at:Math.floor(Date.now()/1000),redirect_uris:[redirect],client_name:"ChatGPT",token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"],response_types:["code"],scope:SCOPE},201);
}
async function authorize(url:URL){
 const p=uniqueParams(url.searchParams);
 if(!isUuid(p.client_id)||!allowedRedirect(p.redirect_uri))return oauthError("invalid_request");
 const client=await c.from("tiq_mcp_clients").select("id,redirect_uri").eq("id",p.client_id).maybeSingle();
 if(client.error||!client.data||client.data.redirect_uri!==p.redirect_uri)return oauthError("invalid_client");
 const fail=(error:string)=>new Response(null,{status:302,headers:{...base,Location:redirectWith(p.redirect_uri,{error,state:p.state??"",iss:ISSUER})}});
 if(p.response_type!=="code"||p.code_challenge_method!=="S256"||!validChallenge(p.code_challenge)||!p.state||p.state.length>1024||p.resource!==RESOURCE||(p.scope&&p.scope!==SCOPE))return fail("invalid_request");
 const count=await c.from("tiq_mcp_requests").select("id",{count:"exact",head:true}).eq("client_id",p.client_id).gt("expires_at",new Date().toISOString());
 if(count.error||Number(count.count??0)>=5)return fail("temporarily_unavailable");
 const r=await c.from("tiq_mcp_requests").insert({client_id:p.client_id,redirect_uri:p.redirect_uri,state:p.state,challenge:p.code_challenge,resource:RESOURCE}).select("id").single();
 if(r.error||!r.data)return fail("server_error");
 return new Response(null,{status:302,headers:{...base,Location:APP+"oauth.html?request_id="+encodeURIComponent(r.data.id)}});
}
async function consent(req:Request){
 if(req.headers.get("origin")!==APP_ORIGIN)return json({error:"forbidden"},403,cors);
 const owner=await ownerSession(req);if(!owner)return json({error:"owner_login_required"},401,cors);
 const body=await bodyJson(req,2048);
 if(body?.action==="revoke_all"){
  const r=await c.rpc("tiq_mcp_revoke",{p_owner:owner,p_client:null,p_token_hash:null});
  return r.error||!r.data?json({error:"server_error"},503,cors):json({revoked:true},200,cors);
 }
 if(!(await issuanceEnabled()))return json({error:"temporarily_unavailable"},503,cors);
 if(!isUuid(body?.request_id)||!["info","approve","deny"].includes(body?.action))return json({error:"invalid_request"},400,cors);
 const current=await c.from("tiq_mcp_requests").select("id,client_id,redirect_uri,state,resource,status,expires_at").eq("id",body.request_id).eq("resource",RESOURCE).eq("status","pending").gt("expires_at",new Date().toISOString()).maybeSingle();
 if(current.error||!current.data||!allowedRedirect(current.data.redirect_uri))return json({error:"expired_request"},400,cors);
 const r=current.data;
 if(body.action==="info")return json({app:"ChatGPT",scope:SCOPE,redirect_uri:r.redirect_uri,client_id:r.client_id,expires_at:r.expires_at},200,cors);
 const code=body.action==="approve"?randomToken():null;
 const patch=code?{status:"approved",owner_id:owner,code_hash:await hash(code),code_expires_at:new Date(Date.now()+120000).toISOString()}:{status:"denied",owner_id:owner,code_hash:null};
 const saved=await c.from("tiq_mcp_requests").update(patch).eq("id",r.id).eq("status","pending").gt("expires_at",new Date().toISOString()).select("id").maybeSingle();
 if(saved.error||!saved.data)return json({error:"expired_request"},400,cors);
 return json({redirect:redirectWith(r.redirect_uri,code?{code,state:r.state,iss:ISSUER}:{error:"access_denied",state:r.state,iss:ISSUER})},200,cors);
}
async function token(req:Request){
 if(!(req.headers.get("content-type")??"").toLowerCase().startsWith("application/x-www-form-urlencoded"))return oauthError("invalid_request");
 const p=uniqueParams(new URLSearchParams(await smallBody(req,8192)));
 if(!isUuid(p.client_id)||(p.resource!==RESOURCE&&!(p.grant_type==="refresh_token"&&!p.resource))||(p.scope&&p.scope!==SCOPE))return oauthError("invalid_request");
 let secret,challenge="",redirect="";
 if(p.grant_type==="authorization_code"){
  if(!validOpaque(p.code)||!validVerifier(p.code_verifier)||!allowedRedirect(p.redirect_uri))return oauthError("invalid_grant");
  secret=p.code;challenge=await hash(p.code_verifier);redirect=p.redirect_uri;
 }else if(p.grant_type==="refresh_token"){
  if(!validOpaque(p.refresh_token))return oauthError("invalid_grant");secret=p.refresh_token;
 }else return oauthError("unsupported_grant_type");
 const access=randomToken(),refresh=randomToken();
 const r=await c.rpc("tiq_mcp_exchange",{p_grant:p.grant_type,p_client:p.client_id,p_resource:RESOURCE,p_redirect:redirect,p_challenge:challenge,p_secret_hash:await hash(secret),p_access_hash:await hash(access),p_refresh_hash:await hash(refresh)});
 if(r.error)return oauthError("server_error",503);if(!r.data)return oauthError("invalid_grant");
 return json({access_token:access,refresh_token:refresh,token_type:"Bearer",expires_in:3600,scope:SCOPE});
}
async function revoke(req:Request){
 if(!(req.headers.get("content-type")??"").toLowerCase().startsWith("application/x-www-form-urlencoded"))return oauthError("invalid_request");
 const p=uniqueParams(new URLSearchParams(await smallBody(req,8192)));
 if(!isUuid(p.client_id)||!validOpaque(p.token))return oauthError("invalid_request");
 const h=await hash(p.token);
 const r=await c.rpc("tiq_mcp_revoke",{p_owner:null,p_client:p.client_id,p_token_hash:h});
 return r.error||!r.data?oauthError("server_error",503):new Response(null,{status:200,headers:base});
}
Deno.serve(async(req:Request)=>{
 const url=new URL(req.url);const path=url.pathname;
 try{
  if(path.includes("/.well-known/")&&!(await issuanceEnabled()))return oauthError("temporarily_unavailable",503);
  if(req.method==="GET"&&path.endsWith("/.well-known/oauth-authorization-server"))return json({issuer:ISSUER,authorization_endpoint:ISSUER+"/authorize",token_endpoint:ISSUER+"/token",registration_endpoint:ISSUER+"/register",revocation_endpoint:ISSUER+"/revoke",response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],token_endpoint_auth_methods_supported:["none"],revocation_endpoint_auth_methods_supported:["none"],code_challenge_methods_supported:["S256"],scopes_supported:[SCOPE],authorization_response_iss_parameter_supported:true});
  if(req.method==="GET"&&(/\/\.well-known\/oauth-protected-resource(?:\/mcp)?$/.test(path)))return json({resource:RESOURCE,authorization_servers:[ISSUER],scopes_supported:[SCOPE],bearer_methods_supported:["header"],resource_name:"TrainingIQ"});
  if(path.endsWith("/consent")){
   if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...base,...cors}});
   if(req.method==="POST")return await consent(req);
   return json({error:"method_not_allowed"},405,cors);
  }
  if(["/register","/authorize","/token"].some(p=>path.endsWith(p))&&!(await issuanceEnabled()))return oauthError("temporarily_unavailable",503);
  if(path.endsWith("/register")&&req.method==="POST")return await register(req);
  if(path.endsWith("/authorize")&&req.method==="GET")return await authorize(url);
  if(path.endsWith("/token")&&req.method==="POST")return await token(req);
  if(path.endsWith("/revoke")&&req.method==="POST")return await revoke(req);
  if(path.endsWith("/mcp")){
   if(req.method==="GET")return await oauthOwner(req)?new Response(null,{status:405,headers:{...base,Allow:"POST"}}):authError();
   if(req.method!=="POST")return json({error:"method_not_allowed"},405,{Allow:"POST"});
   const owner=await oauthOwner(req);if(!owner)return authError();
   const body=await bodyJson(req,65536),r=await dispatchMcp(c,owner,body);
   return r.body===null?new Response(null,{status:r.status,headers:base}):json(r.body,r.status);
  }
  return json({error:"not_found"},404);
 }catch(e){const name=["invalid_request","invalid_redirect_uri","invalid_client_metadata"].includes(e?.message)?e.message:"invalid_request";return json({error:name},400,path.endsWith("/consent")?cors:{});}
});
