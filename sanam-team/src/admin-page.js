// لوحة عبد الرحمن: الموافقات، الزبائن حسب المرحلة، المهام، البوستات، والتقرير.
// كل نص جاي من زبون بينعرض كـ textContent (مش HTML).
export const ADMIN_HTML = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>فريق سنام</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#14213d;--mute:#5b6577;--line:#e3e6ec;--acc:#e8a317;--ok:#1f7a4d;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#0f1420;--card:#171e2d;--ink:#e8ecf4;--mute:#9aa4b8;--line:#2a3347}}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,Tahoma,sans-serif;background:var(--bg);color:var(--ink)}
header{padding:14px 16px;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:center;flex-wrap:wrap}
h1{font-size:18px;margin:0}h2{font-size:16px;margin:20px 0 8px}main{padding:0 16px 40px;max-width:1100px;margin:auto}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;margin:8px 0}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.mute{color:var(--mute);font-size:13px}
button{font:inherit;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;padding:6px 12px;cursor:pointer}
button.ok{background:var(--ok);color:#fff;border-color:var(--ok)}button.bad{color:var(--bad)}
input,textarea,select{font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink)}
textarea{width:100%;min-height:110px}pre{white-space:pre-wrap;margin:0;font:inherit}
.cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
.tag{display:inline-block;padding:0 8px;border-radius:99px;background:var(--line);font-size:12px}
.tag.high{background:var(--acc);color:#000}
</style></head><body>
<header><h1>فريق سنام</h1><span class="mute" id="who"></span>
<span style="flex:1"></span><button id="plan">خطة سما للأسبوع</button><button id="rep">تقرير الآن</button></header>
<main>
<div id="login" class="card" hidden><div class="row"><input id="tok" type="password" placeholder="ADMIN_TOKEN"><button class="ok" id="go">دخول</button></div></div>
<h2>بدها قرارك</h2><div id="approvals"></div>
<h2>مهامك</h2><div id="tasks"></div>
<h2>الزبائن</h2><div id="leads" class="cols"></div>
<h2>البوستات</h2><div id="posts"></div>
<h2>آخر تقرير</h2><div class="card"><pre id="report"></pre></div>
</main>
<script>
const $=(s)=>document.querySelector(s);
const el=(tag,props={},...kids)=>{const e=document.createElement(tag);Object.assign(e,props);for(const k of kids)e.append(k);return e;};
let TOKEN="";try{TOKEN=localStorage.getItem("sanam_admin")||"";}catch(e){}
async function api(path,body){const r=await fetch(path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+TOKEN,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
 if(r.status===401){$("#login").hidden=false;throw new Error("login");}const j=await r.json();if(!r.ok)alert(j.error||"خطأ");return j;}
$("#go").onclick=()=>{TOKEN=$("#tok").value.trim();try{localStorage.setItem("sanam_admin",TOKEN);}catch(e){}$("#login").hidden=true;load();};
$("#plan").onclick=async()=>{$("#plan").disabled=true;await api("/api/sama/plan",{});$("#plan").disabled=false;load();};
$("#rep").onclick=async()=>{await api("/api/report",{});load();};
async function load(){
 const s=await api("/api/state");
 const A=$("#approvals");A.replaceChildren();
 if(!s.approvals.length)A.append(el("div",{className:"mute",textContent:"ما في شي بانتظارك"}));
 for(const a of s.approvals){
  const c=el("div",{className:"card"});c.append(el("b",{textContent:a.data.summary||a.kind}));
  if(a.kind==="quote"){c.append(el("pre",{textContent:"\\n"+(a.data.quote_text||"")}));
   const src=(a.data.market_sources||[]).map(x=>"• "+x.title+" ("+x.date+"): "+x.finding+" "+x.url).join("\\n");
   c.append(el("pre",{className:"mute",textContent:"\\nالمصادر:\\n"+src+(a.data.notes_for_owner?"\\n\\nملاحظات: "+a.data.notes_for_owner:"")+"\\nالهامش: "+a.data.margin_pct+"%"}));}
  if(a.kind==="post_batch"){for(const id of a.data.post_ids){const p=s.posts.find(x=>x.id===id);if(!p)continue;
   const t=el("textarea",{value:p.data.text});const sv=el("button",{textContent:"احفظ التعديل",onclick:()=>api("/api/posts/"+id,{text:t.value})});
   c.append(el("div",{className:"mute",textContent:p.data.pillar+" · "+new Date(p.due_at).toLocaleString("ar-JO",{timeZone:"Asia/Amman"})}),t,sv);}}
  const note=el("input",{placeholder:"ملاحظة (للرفض أو التعديل)"});const price=el("input",{type:"number",placeholder:"سعر معدّل (اختياري)"});
  const r=el("div",{className:"row"},note);if(a.kind==="quote")r.append(price);
  r.append(el("button",{className:"ok",textContent:"موافق",onclick:async()=>{await api("/api/approvals/"+a.id,{approve:true,note:note.value,price:price.value});load();}}),
   el("button",{className:"bad",textContent:"رفض",onclick:async()=>{await api("/api/approvals/"+a.id,{approve:false,note:note.value});load();}}));
  c.append(r);A.append(c);}
 const T=$("#tasks");T.replaceChildren();
 for(const t of s.tasks.filter(x=>x.data.owner==="owner")){T.append(el("div",{className:"card row"},el("span",{textContent:"#"+(t.lead_id||"")+" "+t.data.title+" · "+(t.due_at||"").slice(0,10)}),
  t.data.text?el("button",{textContent:"انسخ النص",onclick:()=>navigator.clipboard.writeText(t.data.text)}):"",
  el("button",{textContent:"تم",onclick:async()=>{await api("/api/tasks/"+t.id+"/done",{});load();}})));}
 const L=$("#leads");L.replaceChildren();
 for(const l of s.leads){const d=l.data,a=d.a||{};const c=el("div",{className:"card"});
  c.append(el("div",{className:"row"},el("b",{textContent:"#"+l.id+" "+(a.name||"بدون اسم")}),el("span",{className:"tag "+(d.priority&&d.priority.level==="high"?"high":""),textContent:(s.stages[l.status]||{}).ar||l.status})));
  c.append(el("div",{className:"mute",textContent:[a.property,a.area,a.system,a.bill_jd?a.bill_jd+" JD":"",d.b?d.b.kwp+" kWp":"",d.c?d.c.price_jd+" JD":""].filter(Boolean).join(" · ")}));
  if(d.flag)c.append(el("div",{textContent:"⚠️ "+d.flag}));
  const sel=el("select");for(const k of ["","won","installed","lost","qualified","needs_owner"])sel.append(el("option",{value:k,textContent:k?(s.stages[k].ar):"غيّر المرحلة…"}));
  sel.onchange=async()=>{if(sel.value){await api("/api/leads/"+l.id+"/stage",{stage:sel.value});load();}};c.append(sel);L.append(c);}
 const P=$("#posts");P.replaceChildren();
 for(const p of s.posts.filter(x=>x.status!=="pending"))P.append(el("div",{className:"card"},el("div",{className:"mute",textContent:p.status+" · "+new Date(p.due_at).toLocaleString("ar-JO",{timeZone:"Asia/Amman"})+(p.data.error?" · "+p.data.error:"")}),el("pre",{textContent:p.data.text})));
 $("#report").textContent=s.report||"لسا ما طلع تقرير";
}
load().catch(()=>{});
</script></body></html>`;
