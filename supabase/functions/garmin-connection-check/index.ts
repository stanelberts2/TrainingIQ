import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { probeGarmin } from "./garminCore.js";
const origin="https://stanelberts2.github.io";
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store",Vary:"Origin"};
function reply(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers});}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 const authorization=req.headers.get("Authorization");
 if(!authorization?.startsWith("Bearer "))return reply({error:"login_required"},401);
 try{
  const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await c.auth.getUser();
  if(error||!data.user)return reply({error:"login_required"},401);
  const owner=await c.from("garmin_personal_owner").select("owner_id").eq("owner_id",data.user.id).maybeSingle();
  if(owner.error||owner.data?.owner_id!==data.user.id)return reply({error:"not_garmin_owner"},403);
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const result=await probeGarmin(Deno.env.get("GARMIN_PERSONAL_API_KEY"),today);
  return reply(result);
 }catch{return reply({error:"connection_check_failed"},500);}
});
