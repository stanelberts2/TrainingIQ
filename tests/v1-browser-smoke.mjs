import assert from "node:assert/strict";
import {chromium} from "playwright";
const mock = `
const owner="11111111-1111-1111-1111-111111111111";
let user={id:owner,email:"fixture@example.invalid"}, next=1;
const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam"}).format(new Date());
const yesterday=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam"}).format(new Date(Date.now()-86400000));
const tables={
 intervals_icu_fitness_daily:[{user_id:owner,date:yesterday,ctl:50,atl:54,form:-4,ctl_load:55},{user_id:owner,date:today,ctl:52,atl:59,form:-7,ctl_load:64}],
 workouts:[{id:"power-fixture",user_id:owner,date:today,sport:"cycling",source:"strava",title:"Synthetic trainer ride",duration_min:45,raw_payload:{strava_activity:{device_watts:true,average_watts:193,sport_type:"VirtualRide"}},workout_laps:[],workout_segments:[]},{id:"estimated-fixture",user_id:owner,date:today,sport:"cycling",source:"strava",title:"Synthetic estimate ride",raw_payload:{strava_activity:{device_watts:false,average_watts:250}},workout_laps:[],workout_segments:[]},{id:"fixture-run",user_id:owner,source:"strava",external_id:"123",date:"2026-11-30",sport:"running",title:"Easy run fixture",workout_type:"z2",duration_min:40,distance_km:7,avg_hr:145,max_hr:149,notes:"Strava description",raw_payload:{},workout_laps:[],workout_segments:[]},{id:"fixture-hyrox",user_id:owner,source:"manual",date:"2026-11-29",sport:"hyrox",title:"HYROX training fixture",workout_type:"hyrox",duration_min:40,distance_km:0,raw_payload:{},workout_laps:[],workout_segments:[{id:"synthetic-station",segment_type:"sled_push",duration_seconds:60,distance_meters:50,weight_kg:100}]}],
 garmin_recovery_overview:[{user_id:owner,calendar_date:"2026-11-22",last_synced_at:"2026-11-22T08:00:00Z",hrv_ms:61,hrv_weekly_ms:63,sleep_minutes:419,sleep_score:76,resting_hr_bpm:51,body_battery_max:92,body_battery_latest:55,stress_avg:22},{user_id:owner,calendar_date:"2026-11-21",hrv_ms:62,sleep_minutes:479,sleep_score:80,resting_hr_bpm:52}],
 trainingiq_combined_workouts:[{id:"synthetic-load",user_id:owner,date:new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam"}).format(new Date()),sport:"running",title:"Synthetic load workout",sources:["intervals_icu"],duration_min:40,distance_km:7,avg_hr:145,intervals_load:30}],
 trainingiq_intervals_threshold_observations:[{user_id:owner,date:"2026-11-29",sport:"running",lthr_bpm:170,threshold_pace_sec_km:260},{user_id:owner,date:"2026-11-29",sport:"running",lthr_bpm:172,threshold_pace_sec_km:255}],
 workout_logbook_entries:[],planned_sessions:[],training_goals:[],personal_records:[],knowledge_entries:[],data_sources:[]
};
const runningFixture=(id,title,date,reps,type="run")=>{
 let offset=0;
 const workout_laps=reps.map(([distance_meters,duration_seconds,lap_role,source],i)=>{
  const raw_payload=source?{analysisLapSource:source}:{};
  const lap={lap_index:i+1,name:"Blok "+(i+1),exercise_type:"run",lap_role,distance_meters,duration_seconds,start_offset_seconds:offset,raw_payload};
  offset+=duration_seconds;
  return lap;
 });
 return {id,user_id:owner,source:"manual",date,sport:"running",title,workout_type:type,duration_min:offset/60,distance_km:reps.reduce((n,r)=>n+r[0],0)/1000,raw_payload:{},workout_laps,workout_segments:[]};
};
const kmReps=[[1000,355,"warmup"],...Array.from({length:4},()=>[[1000,230,"work"],[250,90,"recovery"]]).flat(),[1000,355,"cooldown"]];
tables.workouts.push(
 runningFixture("fixture-vo2-km","VO2 4x1km synthetic","2026-11-02",kmReps,"vo2max"),
 runningFixture("fixture-z2-km","Zone 2 with 4x1km in title","2026-11-03",kmReps,"z2"),
 runningFixture("fixture-threshold","Threshold test 3x8","2026-10-19",[[1000,360,"warmup"],[1800,480,"work"],[250,90,"recovery"],[1800,480,"work"],[250,90,"recovery"],[1800,480,"work"]],"threshold"),
 runningFixture("fixture-automatic","Duurloop automatische segments","2026-11-18",[[2000,720,"warmup","automatic"],...Array.from({length:5},()=>[[1000,270,"work","automatic"],[200,90,"work","automatic"]]).flat(),[1000,330,"work","automatic"]]),
 runningFixture("fixture-vo2","VO2 test 8x400m","2026-10-25",[[1500,600,"warmup","intervals_icu_manual"],...Array.from({length:8},(_,i)=>[[400,92+(i%3),"work","intervals_icu_manual"],[120,60,"recovery","intervals_icu_manual"]]).flat()],"vo2max"),
);
class Query{
 constructor(table){this.table=table;this.filters=[];this.op="read";this.orders=[];}
 select(columns=""){this.columns=columns;return this;}
 eq(k,v){this.filters.push(r=>String(r[k])===String(v));return this;}
 gte(k,v){this.filters.push(r=>String(r[k])>=String(v));return this;}
 lte(k,v){this.filters.push(r=>String(r[k])<=String(v));return this;}
 is(k,v){this.filters.push(r=>v===null?r[k]==null:r[k]===v);return this;}
 in(k,v){this.filters.push(r=>v.includes(r[k]));return this;}
 order(k,o={}){this.orders.push([k,o.ascending!==false]);return this;}
 range(a,b){this.bounds=[a,b];return this;}
 limit(n){this.bounds=[0,n-1];return this;}
 single(){this.one=true;return this;}
 maybeSingle(){this.one=true;this.optional=true;return this;}
 insert(v){this.op="insert";this.payload=Array.isArray(v)?v:[v];return this;}
 update(v){this.op="update";this.payload=v;return this;}
 upsert(v){this.op="upsert";this.payload=v;return this;}
 delete(){this.op="delete";return this;}
 then(resolve,reject){
  try{
   const rows=tables[this.table]||(tables[this.table]=[]);
   let data=rows.filter(r=>this.filters.every(f=>f(r)));
   if(this.op==="insert"){data=this.payload.map(v=>({id:"mock-"+next++,created_at:"2026-11-30T12:00:00Z",...v}));rows.push(...data);}
   if(this.op==="upsert"){
    let row=rows.find(r=>r.user_id===this.payload.user_id&&(this.payload.id?r.id===this.payload.id:this.payload.workout_id?r.workout_id===this.payload.workout_id:true));
    if(row)Object.assign(row,this.payload);else{row={...this.payload};rows.push(row);}
    data=[row];
   }
   if(this.op==="update")data.forEach(r=>Object.assign(r,this.payload));
   if(this.op==="delete"){if(this.table==="strength_live_sessions")throw Error("Direct strength deletion is forbidden");for(const r of data)rows.splice(rows.indexOf(r),1);}
   if(this.orders.length)data=[...data].sort((a,b)=>{for(const [k,asc] of this.orders){const n=String(a[k]??"").localeCompare(String(b[k]??""));if(n)return asc?n:-n;}return 0;});
   if(this.bounds)data=data.slice(this.bounds[0],this.bounds[1]+1);
   if(this.columns?.includes("strava_avg_watts:"))data=data.map(row=>({...row,...Object.fromEntries(this.columns.split(",").filter(c=>c.startsWith("strava_")).map(c=>{
    const [alias,path]=c.split(":");return [alias,path.split("->").reduce((o,k)=>o?.[k],row)??null];
   }))}));
   return Promise.resolve({data:this.one?data[0]||null:data,error:this.one&&!this.optional&&!data.length?{message:"No row"}:null}).then(resolve,reject);
  }catch(e){return Promise.reject(e).then(resolve,reject);}
 }
}
globalThis.simulateStrengthConcurrentEdit=(title="Remote update")=>{tables.strength_live_sessions[0]={...tables.strength_live_sessions[0],title};};
export function createClient(){
 return {from:table=>new Query(table),rpc:async(name,args)=>{if(name==="strength_delete_completed_session"){
  const rows=tables.strength_live_sessions||[];
  const idx=rows.findIndex(r=>r.id===args.p_session_id&&r.user_id===owner&&r.started_at===args.p_expected_started_at&&r.finished_at===args.p_expected_finished_at&&r.title===args.p_expected_title&&JSON.stringify(r.exercises)===JSON.stringify(args.p_expected_exercises)&&(r.garmin_activity_id??null)===args.p_expected_garmin_activity_id);
  if(idx<0)return {data:null,error:{code:"40001"}};
  return {data:rows.splice(idx,1)[0].id,error:null};
 }if(name==="strength_correct_completed_session"){const row=(tables.strength_live_sessions||[]).find(r=>r.id===args.p_session_id&&r.user_id===owner);if(!row||row.title!==args.p_expected_title||JSON.stringify(row.exercises)!==JSON.stringify(args.p_expected_exercises))return {data:null,error:{code:"40001"}};row.title=args.p_title;row.exercises=args.p_exercises;return {data:structuredClone(row),error:null};}if(name!=="strength_finish_active_draft")return {data:"complete",error:null};const draft=(tables.strength_active_drafts||[]).find(r=>r.user_id===owner&&r.revision===args.p_expected_revision);if(!draft||draft.draft?.id!==args.p_session_id)return {data:null,error:{message:"revision changed"}};const finished_at=new Date().toISOString();const row={...draft.draft,user_id:owner,finished_at};(tables.strength_live_sessions||(tables.strength_live_sessions=[])).push(row);draft.draft=null;draft.revision="finished-revision";return {data:{id:row.id,finished_at,revision:draft.revision,draft:null},error:null};},auth:{getUser:async()=>({data:{user},error:null}),getSession:async()=>({data:{session:null},error:null}),signOut:async()=>{user=null;return {error:null};}},functions:{invoke:async(name)=>({data:name==="garmin-connection-check"?{status:"connected",range:{startDate:"2026-11-24",endDate:"2026-11-30"},sources:[{name:"hrv",state:"data",count:7},{name:"sleep",state:"empty",count:0}]}:{},error:null})}};
}
`;
const browser=await chromium.launch({headless:true,executablePath:process.env.TRAINIQ_CHROMIUM_PATH||undefined});
const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block",acceptDownloads:true});
const page=await context.newPage();
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
let dismissNextDialog=false;
page.on("dialog",d=>dismissNextDialog?(dismissNextDialog=false,d.dismiss()):d.accept());
await page.route("https://cdn.jsdelivr.net/**",r=>r.fulfill({status:200,contentType:"application/javascript",headers:{"access-control-allow-origin":"*"},body:mock}));
await page.route("https://*.supabase.co/**",r=>r.abort());
await page.addInitScript(()=>{localStorage.setItem("trainiq-clean-workouts","[]");localStorage.setItem("trainiq-last-auto-sync-at",new Date().toISOString().slice(0,10));});
const form=page.locator("#v1EntryForm");
const nav=id=>page.locator('.nav-item[data-view="'+id+'"]').click();
const fill=(name,value)=>form.locator('[name="'+name+'"]').fill(value);
const select=(name,value)=>form.locator('[name="'+name+'"]').selectOption(value);
async function saved(){
 await form.locator('button[type="submit"]').click();
 await page.waitForFunction(()=>document.querySelector("#v1WorkspaceStatus").textContent==="Opgeslagen.");
}
async function tab(id){await page.locator('[data-v1-tab="'+id+'"]').click();await form.waitFor({state:"visible"});}
try{
 await page.goto("http://127.0.0.1:5173/",{waitUntil:"domcontentloaded"});
 await page.locator("body.is-authenticated").waitFor();
 await page.waitForFunction(()=>document.querySelector("#v2DashboardRecovery").textContent.includes("61 ms"));
 const fitness=page.locator("#v2DashboardRecovery .v2-icu-chart");await fitness.waitFor();await fitness.press("ArrowLeft");
 assert.equal(await page.locator('#v2DashboardRecovery [data-icu-value="fitness"]').textContent(),"50");
 await nav("recovery");await page.getByText("Herstel en training · laatste 14 dagen",{exact:true}).click();
 await page.locator("#v2Metric").selectOption("sleep_score");await page.locator("#v2RecoveryPeriod").selectOption("7");
 await page.getByRole("heading",{name:"Slaapscore",exact:true}).waitFor();
 assert.match(await page.locator("#v2RecoveryContent").textContent(),/gemiddelde beschikbare waarden: 78/);
 await nav("running");await page.locator("#v2RunningContent .v2-kpi").first().waitFor();
 await page.locator("#v2RunningContent").getByText("Recente sessies",{exact:true}).click();
 await page.locator("#v2RunningContent").getByRole("row",{name:/Easy run fixture/}).waitFor();
 await nav("analysis");await page.locator("[data-analysis-tab]").selectOption("z2");
 await page.getByText("Vergelijkbare sessies",{exact:true}).waitFor();
 await page.locator("[data-analysis-tab]").selectOption("threshold");
 const intensity=page.locator("#intensityAnalysis");
 const thresholdComparison=intensity.locator(".intensity-block").filter({hasText:"Blokvergelijking"});
 await thresholdComparison.getByText("Blokvergelijking",{exact:true}).waitFor();
 assert.match(await thresholdComparison.textContent(),/Threshold test 3x8/);
 assert.equal(await intensity.getByText(/Duurloop automatische segments/).count(),0);
 await page.locator("[data-analysis-tab]").selectOption("vo2");
 await intensity.getByText("Snelste rep",{exact:true}).waitFor();
 assert.equal(await intensity.getByText("Rep-by-rep vergelijking",{exact:true}).count(),0);
 await intensity.locator("details summary").first().click();
 await intensity.getByRole("button",{name:/VO2 test 8x400m/}).waitFor();
 assert.match(await intensity.getByRole("button",{name:/VO2 4x1km synthetic/}).textContent({timeout:3000}),/4\/4 reps/);
 assert.equal(await intensity.getByRole("button",{name:/Zone 2 with 4x1km in title/}).count(),0);
 await nav("hyrox");await page.locator("#v2HyroxContent .v2-kpi").first().waitFor();
 await nav("analysis");await page.locator("[data-analysis-tab]").selectOption("hyrox");
 await page.getByText("Stationshistorie",{exact:true}).click();
 await page.getByText("Laatste:",{exact:false}).filter({hasText:"50 m"}).first().waitFor();
 await nav("strength");await page.locator("#strengthLiveLog").waitFor();
 const strength=page.locator("#strengthLiveLog");
 await strength.getByRole("button",{name:"Start training",exact:true}).click();
 await strength.getByPlaceholder("Oefening toevoegen").fill("Squat");
 await strength.getByRole("button",{name:"Oefening toevoegen",exact:true}).click();
 await strength.getByRole("spinbutton",{name:"kg",exact:true}).fill("100");
 await strength.getByRole("spinbutton",{name:"Reps",exact:true}).fill("5");
 await strength.getByRole("button",{name:"Set afronden",exact:true}).click();
 assert.match(await strength.textContent(),/1\/1 sets · 500 kg volume/);
 await strength.getByRole("button",{name:"☆ Favoriet",exact:true}).click();
 await strength.getByRole("button",{name:"★ Favoriet verwijderen",exact:true}).waitFor();
 await strength.getByRole("button",{name:"Training afronden",exact:true}).click();
 await strength.getByText("Training opgeslagen in cloud",{exact:true}).waitFor();
 assert.match(await strength.textContent(),/500 kg volume/);
 await strength.locator("summary").filter({hasText:"Full body"}).click();
 await strength.getByRole("button",{name:"Training corrigeren"}).click();
 const correction=strength.getByRole("region",{name:"Afgeronde training corrigeren"});
 await correction.getByRole("textbox",{name:"Trainingsnaam"}).fill("Full body gecorrigeerd");
 await correction.getByRole("spinbutton",{name:"kg",exact:true}).fill("105");
 await correction.getByRole("button",{name:"Correctie opslaan"}).click();
 await strength.getByText("Correctie opgeslagen.",{exact:true}).waitFor();
 await strength.locator("summary").filter({hasText:"Full body gecorrigeerd"}).click();
 await strength.getByText("Squat: 5 × 105 kg",{exact:true}).waitFor();
 const volume=strength.getByRole("region",{name:"Krachtvolume per spiergroep"});
 await volume.getByText(/1 van 1 uitgevoerde sets ingedeeld/).waitFor();
 await volume.getByRole("row",{name:/Quadriceps\s+1\s+0/}).waitFor();
 await volume.getByRole("row",{name:/Bilspieren\s+0\s+1/}).waitFor();
 await volume.getByRole("combobox",{name:"Periode spiergroepen"}).selectOption("7");
 assert.equal(await volume.getByRole("combobox",{name:"Periode spiergroepen"}).inputValue(),"7");
 await volume.getByText("Sets per spiergroep per week",{exact:true}).click();await volume.getByRole("row",{name:/Quadriceps.*1 \/ 0/}).waitFor();

 await strength.getByRole("button",{name:"Training corrigeren"}).click();
 await correction.getByRole("textbox",{name:"Trainingsnaam"}).fill("Lokaal voorstel");
 await page.evaluate(()=>globalThis.simulateStrengthConcurrentEdit());
 await correction.getByRole("button",{name:"Correctie opslaan"}).click();
 await strength.getByText(/op een ander apparaat gewijzigd/).waitFor();
 assert.equal(await correction.getByRole("textbox",{name:"Trainingsnaam"}).inputValue(),"Lokaal voorstel");
 assert.ok(await correction.getByRole("button",{name:"Correctie opslaan"}).isDisabled());
 await correction.getByRole("button",{name:"Correctie annuleren"}).click();
 await strength.getByRole("button",{name:"Historie en Garmin vernieuwen"}).click();
 await strength.locator("summary").filter({hasText:"Remote update"}).waitFor();
 await nav("workouts");
 const strengthRow = page.locator("#workoutList").getByRole("button",{name:/Remote update/});
 await strengthRow.waitFor();
 assert.equal(await strengthRow.count(),1);
 await page.locator("#workoutTypeFilter").selectOption("strength");
 await strengthRow.click();
 const strengthDetail = page.getByRole("dialog",{name:"Remote update"});
 await strengthDetail.getByText("Squat",{exact:true}).waitFor();
 await strengthDetail.getByText("5 × 105 kg",{exact:true}).waitFor();
 assert.equal(await page.locator("#workouts").evaluate(el=>el.classList.contains("is-visible")),true);
 await page.keyboard.press("Escape");
 await strengthDetail.waitFor({state:"hidden"});
 assert.equal(await strengthRow.evaluate(el=>el===document.activeElement),true);
 await page.locator("#clearLogbookFilters").click();
 await page.setViewportSize({width:390,height:844});
 await strengthRow.click();
 const detailBox=await strengthDetail.boundingBox(); assert.ok(detailBox && detailBox.width < 390);
 await strengthDetail.getByRole("button",{name:"Sluiten"}).click();
 await strengthDetail.waitFor({state:"hidden"});
 await page.setViewportSize({width:1280,height:900});
 await nav("strength");
 await strength.locator("summary").filter({hasText:"Remote update"}).click();
 dismissNextDialog=true;
 await strength.getByRole("button",{name:"Training verwijderen",exact:true}).click();
 await nav("workouts");await strengthRow.waitFor();
 await nav("strength");
 // Re-label the server-side row only, leaving the confirmation's snapshot stale.
 await page.evaluate(()=>globalThis.simulateStrengthConcurrentEdit("Later update"));
 await strength.getByRole("button",{name:"Training verwijderen",exact:true}).click();
 await strength.getByText("Deze training is gewijzigd of niet meer beschikbaar.",{exact:false}).waitFor();
 await nav("workouts");await strengthRow.waitFor();
 await nav("strength");
 await strength.getByRole("button",{name:"Historie en Garmin vernieuwen"}).click();
 await strength.locator("summary").filter({hasText:"Later update"}).click();
 await strength.getByRole("button",{name:"Training verwijderen",exact:true}).click();
 await strength.getByText("Krachttraining verwijderd.",{exact:true}).waitFor();
 await nav("workouts");
 assert.equal(await page.locator("#workoutList").getByRole("button",{name:/Remote update|Later update/}).count(),0);

 await nav("trainingLoad");const trainingLoad=page.locator("#v2LoadContent");
 await trainingLoad.locator(".v2-bars").waitFor();await trainingLoad.getByText("Maandoverzicht · afgelopen 3 maanden",{exact:true}).click();
 await trainingLoad.getByRole("row",{name:/Hardlopen/}).first().waitFor();
 await trainingLoad.locator("summary").getByText("Fietsen",{exact:true}).click();
 await trainingLoad.getByText("Met hartslag",{exact:true}).waitFor();
 assert.equal(await trainingLoad.getByText("Fietsen · gemeten vermogen",{exact:true}).count(),0);





 await nav("knowledge");await page.locator("#v1EntryForm").waitFor();await page.locator("[data-v1-tab=knowledge].is-active").waitFor();
 await nav("workouts");
 await page.locator('#workoutList [data-workout-id="fixture-run"]').waitFor();
 await page.locator('#logbookFilters input[name="query"]').fill("no matching workout");
 await page.waitForFunction(()=>document.querySelector("#logbookCount").textContent==="0 workouts");
 await page.locator("#clearLogbookFilters").click();
 await page.locator('#workoutList [data-workout-id="fixture-run"]').click();
 await page.locator("#v1WorkoutNote").waitFor();
 await page.waitForFunction(()=>!document.querySelector("#v1WorkoutNote").disabled);
 await page.locator("#v1WorkoutNote").fill("Personal testnotitie");
 await page.locator("#v1WorkoutType").selectOption("recovery");
 await page.locator("[data-v1-save-note]").click();
 await page.waitForFunction(()=>document.querySelector("#v1NoteStatus").textContent.includes("opgeslagen"));
 await page.locator("#workoutDetailBackButton").click();
 await page.locator('#logbookFilters input[name="query"]').fill("testnotitie");
 await page.waitForFunction(()=>document.querySelector("#logbookCount").textContent==="1 workouts");
 await page.locator("#clearLogbookFilters").click();
 const download=page.waitForEvent("download");
 await page.locator("#exportWorkoutsV1").click();
 assert.match((await download).suggestedFilename(),/trainingiq-workouts/);
 await nav("v1Workspace");await form.waitFor();await page.getByText(/Weekevaluatie ·/).waitFor();await page.getByText(/Maandevaluatie ·/).waitFor();
 await fill("title","Planned easy run");await fill("session_date","2026-12-01");await select("sport","running");await select("phase","taper");await fill("duration_min","45");await fill("distance_km","8");await select("completed_workout_id","fixture-run");await saved();
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("Verschil minuten: -5"));
 await page.locator('[data-v1-day="2026-12-01"]').click();
 await page.locator("[data-v1-copy-week]").click();
 await page.waitForFunction(()=>document.querySelector("#v1WorkspaceStatus").textContent==="Trainingsweek gekopieerd.");
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("Nog niet gekoppeld"));
 await fill("title","Candidate easy run");await fill("session_date","2026-11-30");await select("sport","running");await fill("duration_min","40");await saved();
 // The fixture workout is already linked to the original plan; it must not be suggested again.
 assert.equal(await page.locator("[data-v1-match]").count(),0);
 await tab("goals");await fill("title","Test race");await fill("metric_name","Tijd");await fill("target_value","57");await fill("target_unit","min");await fill("baseline_value","62");await fill("current_value","59.5");await fill("due_date","2027-01-26");await saved();
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("Voortgang 50%"));
 await tab("records");await select("metric_name","5 km");await fill("metric_value","20");await fill("metric_unit","min");await saved();
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("5 km"));
 await tab("knowledge");await fill("title","Test onderzoek");await select("category","hyrox");await fill("source_url","https://example.invalid/study");await fill("summary","Een test");await fill("takeaways","Toepassing");await fill("context_pack","Test thema");await saved();
 await page.locator("#v1EntryList").getByRole("link",{name:"Bron openen"}).waitFor();
 await page.locator("#v1KnowledgeCategory").selectOption("voeding");
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("Nog geen items"));
 await page.locator("#v1KnowledgeCategory").selectOption("hyrox");
 await page.waitForFunction(()=>document.querySelector("#v1EntryList").textContent.includes("Test onderzoek"));
 const workspaceDownload=page.waitForEvent("download");await page.locator("#v1ExportWorkspace").click();assert.match((await workspaceDownload).suggestedFilename(),/trainingiq-planning-kennis/);
 await page.getByText("Back-up en herstel",{exact:true}).click();const fullBackup=page.waitForEvent("download");await page.locator("#v1FullBackup").click();assert.match((await fullBackup).suggestedFilename(),/trainingiq-backup/);
 await page.setViewportSize({width:390,height:844});await tab("plans");
 await page.locator(".v1-calendar").waitFor({state:"visible"});
 const calendar=await page.locator(".v1-calendar").boundingBox();assert.ok(calendar&&calendar.width<=390,"Calendar must fit mobile viewport");
 await nav("recovery");await page.locator("#v2RecoveryContent .v2-chart").waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Recovery mobile must fit viewport");
 await nav("data");await page.locator("#garminCheckButton").click();await page.waitForFunction(()=>document.querySelector("#garminStatus").textContent.includes("Garmin-sleutel geaccepteerd"));assert.match(await page.locator("#garminSources").textContent(),/HRV/);
 await nav("profile");await page.getByText("Intervals.icu · historische drempelinstellingen",{exact:true}).waitFor();await page.locator("#v2ZoneProfile").getByText("170 / 172 bpm",{exact:true}).waitFor();await page.locator("#profileSignOutButton").click();await page.locator("body.is-auth-required").waitFor();
 assert.equal(await page.locator("#v1WorkspaceContent").textContent(),"");
 assert.ok(!(await page.locator("#v2DashboardRecovery").textContent()).includes("61 ms"),"Recovery cleared on logout");
 assert.deepEqual(errors,[]);
 console.log("V1 desktop/mobile smoke tests passed (mocked cloud).");
}finally{await browser.close();}
