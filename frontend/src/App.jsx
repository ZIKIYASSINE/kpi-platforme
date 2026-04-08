import { useState, useEffect, useCallback } from "react";

const BASE = import.meta.env.VITE_API_URL || "http://localhost:3003";
const getToken = () => localStorage.getItem("kpi_token");
const req = async (path, opts = {}) => {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type":"application/json", ...(token?{Authorization:`Bearer ${token}`}:{}), ...opts.headers },
    ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) { const e = await res.json().catch(()=>({error:res.statusText})); throw new Error(e.error||"Erreur"); }
  return res.json();
};
const api = {
  login:         (email,pwd) => req("/api/auth/login",{method:"POST",body:{email,password:pwd}}),
  getDashboard:  (year)      => req(`/api/dashboard?year=${year}`),
  getLiveZabbix: ()          => req("/api/live/zabbix"),
  getLiveGLPI:   ()          => req("/api/live/glpi"),
  getLiveFG:     ()          => req("/api/live/fortigate"),
  getLiveSat:    (y)         => req(`/api/live/satisfaction?year=${y}`),
  getLiveBudget: (y)         => req(`/api/live/budget?year=${y}`),
  getManual:     (year)      => req(`/api/manual-kpis?year=${year}`),
  saveManual:    (data)      => req("/api/manual-kpis",{method:"POST",body:data}),
  deleteManual:  (id)        => req(`/api/manual-kpis/${id}`,{method:"DELETE"}),
};

const NOW = new Date();
const MONTHS_FR = ["Janv","Févr","Mars","Avr","Mai","Juin","Juil","Août","Sept","Oct","Nov","Déc"];

const S = {
  good:"#16a34a", warn:"#d97706", bad:"#dc2626", none:"#94a3b8",
  goodBg:"#dcfce7", warnBg:"#fef3c7", badBg:"#fee2e2", noneBg:"#f1f5f9",
};

const statusOf = (val, target, dir) => {
  if (val===null||val===undefined) return "none";
  if (dir==="up")    return val>=target?"good":val>=target*.8?"warn":"bad";
  if (dir==="down")  return val<=target?"good":val<=target*1.5?"warn":"bad";
  if (dir==="range") return (val>=target*.9&&val<=100)?"good":"warn";
  return "none";
};

const Bar = ({pct,color="#0e5ba8",h=6}) => (
  <div style={{height:h,background:"#e2e8f0",borderRadius:3,overflow:"hidden"}}>
    <div style={{height:"100%",width:`${Math.min(Math.max(pct||0,0),100)}%`,background:color,borderRadius:3,transition:"width .5s"}}/>
  </div>
);

const Badge = ({status,label}) => (
  <span style={{fontSize:10,padding:"2px 8px",borderRadius:20,fontWeight:600,background:S[status+"Bg"]||S.noneBg,color:S[status]||S.none}}>
    {label||{good:"✅ OK",warn:"⚠️ Surveiller",bad:"❌ Critique",none:"—"}[status]}
  </span>
);

function LoginPage({onLogin}) {
  const [email,setEmail]=useState(""); const [pwd,setPwd]=useState(""); const [err,setErr]=useState(""); const [load,setLoad]=useState(false);
  const submit=async(e)=>{
    e.preventDefault();setLoad(true);setErr("");
    try{const{token,user}=await api.login(email,pwd);localStorage.setItem("kpi_token",token);localStorage.setItem("kpi_user",JSON.stringify(user));onLogin(user);}
    catch(e){setErr(e.message);}finally{setLoad(false);}
  };
  return (
    <div style={{minHeight:"100vh",background:"linear-gradient(135deg,#0f172a 0%,#1e3a5f 50%,#0e5ba8 100%)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{width:"100%",maxWidth:400}}>
        <div style={{textAlign:"center",marginBottom:32}}>
          <div style={{display:"inline-flex",gap:2,marginBottom:8}}><span style={{fontWeight:800,fontSize:32,color:"#fff"}}>ARWA</span><span style={{fontWeight:800,fontSize:32,color:"#90ee90"}}>MEDIC</span></div>
          <p style={{color:"rgba(255,255,255,.6)",fontSize:13,margin:0}}>📊 Plateforme KPI — DSI</p>
        </div>
        <div style={{background:"#fff",borderRadius:16,padding:32,boxShadow:"0 20px 60px rgba(0,0,0,.3)"}}>
          <h2 style={{fontSize:17,fontWeight:700,color:"#1a1a2e",marginBottom:20,textAlign:"center"}}>Connexion</h2>
          {err&&<div style={{background:"#fee2e2",border:"1px solid #fecaca",borderRadius:8,padding:"10px",marginBottom:14,fontSize:12,color:"#dc2626"}}>{err}</div>}
          <form onSubmit={submit}>
            <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:5,fontWeight:600}}>Email</label>
            <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required style={{width:"100%",boxSizing:"border-box",padding:"10px 12px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,marginBottom:14}}/>
            <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:5,fontWeight:600}}>Mot de passe</label>
            <input type="password" value={pwd} onChange={e=>setPwd(e.target.value)} required style={{width:"100%",boxSizing:"border-box",padding:"10px 12px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,marginBottom:24}}/>
            <button type="submit" disabled={load} style={{width:"100%",padding:"12px",borderRadius:8,border:"none",background:load?"#94a3b8":"#0e5ba8",color:"#fff",fontSize:14,fontWeight:600,cursor:"pointer"}}>
              {load?"Connexion...":"Se connecter"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function SourceCard({title,icon,data,configured,onRefresh,children}) {
  const hasError = data?.error;
  const isLoading= !data;
  return (
    <div style={{background:"#fff",border:`1px solid ${hasError?"#fecaca":configured===false?"#e2e8f0":"#e2e8f0"}`,borderRadius:12,overflow:"hidden"}}>
      <div style={{padding:"14px 18px",borderBottom:"1px solid #e2e8f0",display:"flex",justifyContent:"space-between",alignItems:"center",
        background:configured===false?"#f8f9fa":hasError?"#fff5f5":"#fff"}}>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <span style={{fontSize:18}}>{icon}</span>
          <span style={{fontSize:13,fontWeight:600,color:"#1a1a2e"}}>{title}</span>
          {configured===false&&<span style={{fontSize:10,padding:"1px 6px",borderRadius:10,background:"#f1f5f9",color:"#64748b",fontWeight:500}}>Non configuré</span>}
          {hasError&&configured!==false&&<span style={{fontSize:10,padding:"1px 6px",borderRadius:10,background:"#fee2e2",color:"#dc2626",fontWeight:500}}>Erreur connexion</span>}
        </div>
        <button onClick={onRefresh} style={{fontSize:12,padding:"3px 10px",borderRadius:6,border:"1px solid #e2e8f0",background:"transparent",color:"#64748b",cursor:"pointer"}}>↻ Rafraîchir</button>
      </div>
      <div style={{padding:"16px 18px"}}>
        {isLoading && <p style={{color:"#94a3b8",fontSize:12,textAlign:"center",padding:8}}>Chargement...</p>}
        {configured===false && <p style={{color:"#94a3b8",fontSize:12}}>Configurez les variables d'environnement pour activer cette source.</p>}
        {hasError && configured!==false && <p style={{color:"#dc2626",fontSize:12}}>⚠️ {data.error}</p>}
        {!isLoading && !hasError && configured!==false && children}
      </div>
    </div>
  );
}

function KpiRow({label,value,unit,target,dir,note}) {
  const st = statusOf(value,target,dir);
  return (
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderBottom:"1px solid #f1f5f9"}}>
      <div style={{flex:1,minWidth:0}}>
        <span style={{fontSize:12,color:"#64748b"}}>{label}</span>
        {note&&<p style={{fontSize:10,color:"#94a3b8",margin:0}}>{note}</p>}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        {target&&<span style={{fontSize:10,color:"#94a3b8"}}>cible: {target}{unit}</span>}
        <span style={{fontSize:15,fontWeight:700,color:S[st]||"#1a1a2e"}}>{value!==null&&value!==undefined?`${value}${unit}`:"—"}</span>
        <Badge status={st}/>
      </div>
    </div>
  );
}

export default function App() {
  const [user,setUser]   = useState(null);
  const [tab,setTab]     = useState("dashboard");
  const [year,setYear]   = useState(NOW.getFullYear());
  const [dashboard,setDashboard] = useState(null);
  const [zabbixData,setZabbixData] = useState(null);
  const [glpiData,setGlpiData]   = useState(null);
  const [fgData,setFgData]       = useState(null);
  const [satData,setSatData]     = useState(null);
  const [budgetData,setBudgetData] = useState(null);
  const [manualKPIs,setManualKPIs] = useState([]);
  const [loading,setLoading]     = useState(false);
  const [addManual,setAddManual] = useState(false);
  const [manForm,setManForm]     = useState({kpi_key:"",value:"",month:NOW.getMonth()+1,year:NOW.getFullYear(),note:""});

  useEffect(()=>{
    const stored=localStorage.getItem("kpi_user"); const token=localStorage.getItem("kpi_token");
    if(stored&&token) setUser(JSON.parse(stored));
  },[]);

  const loadDashboard = useCallback(async()=>{
    if(!user) return;
    setLoading(true);
    try {
      const [dash,manual] = await Promise.all([api.getDashboard(year), api.getManual(year)]);
      setDashboard(dash);
      setZabbixData(dash.sources.zabbix);
      setGlpiData(dash.sources.glpi);
      setFgData(dash.sources.fortigate);
      setSatData(dash.sources.satisfaction);
      setBudgetData(dash.sources.budget);
      setManualKPIs(manual);
    } catch(e){ console.error(e); }
    finally { setLoading(false); }
  },[user,year]);

  useEffect(()=>{ loadDashboard(); },[loadDashboard]);

  const saveManualKPI = async() => {
    if(!manForm.kpi_key||!manForm.value) return;
    try { await api.saveManual({...manForm,value:parseFloat(manForm.value)}); setAddManual(false); await loadDashboard(); }
    catch(e){ alert(e.message); }
  };

  const handleLogin=(u)=>{setUser(u);localStorage.setItem("kpi_user",JSON.stringify(u));};
  const handleLogout=()=>{localStorage.removeItem("kpi_token");localStorage.removeItem("kpi_user");setUser(null);};

  if(!user) return <LoginPage onLogin={handleLogin}/>;

  // Build KPI summary from all sources
  const zKPIs  = zabbixData?.kpis||{};
  const gKPIs  = glpiData?.kpis||{};
  const fKPIs  = fgData?.kpis||{};
  const sKPIs  = satData?.kpis||{};
  const bKPIs  = budgetData?.kpis||{};

  const getManualVal = (key) => {
    const entries = manualKPIs.filter(m=>m.kpi_key===key).sort((a,b)=>b.month-a.month);
    return entries[0]?.value ?? null;
  };

  const kpiSummary = [
    {id:"satisfaction",     label:"Satisfaction utilisateur",     icon:"😊", value:sKPIs.globalSatisfaction||getManualVal("satisfaction"),       unit:"%", target:80, dir:"up",  source:"satisfaction"},
    {id:"server_uptime",    label:"Disponibilité serveurs",        icon:"🖥️", value:zKPIs.serverUptime||getManualVal("server_uptime"),              unit:"%", target:99, dir:"up",  source:"zabbix"},
    {id:"backup_success",   label:"Succès des backups",            icon:"💾", value:zKPIs.backupSuccess||getManualVal("backup_success"),             unit:"%", target:100,dir:"up",  source:"zabbix"},
    {id:"sla_compliance",   label:"Conformité SLA tickets",        icon:"🎯", value:gKPIs.slaComplianceRate||getManualVal("sla_compliance"),         unit:"%", target:90, dir:"up",  source:"glpi"},
    {id:"avg_resolution",   label:"Délai moyen résolution",        icon:"⏱️", value:gKPIs.avgResolutionHours||getManualVal("avg_resolution"),        unit:"h", target:4,  dir:"down",source:"glpi"},
    {id:"security_score",   label:"Score sécurité IT",             icon:"🔐", value:fKPIs.securityScore||getManualVal("security_score"),             unit:"%", target:95, dir:"up",  source:"fortigate"},
    {id:"intrusions",       label:"Intrusions détectées",          icon:"🚨", value:fKPIs.intrusions??getManualVal("intrusions"),                    unit:" ",  target:0,  dir:"down",source:"fortigate"},
    {id:"budget_consump",   label:"Consommation budget IT",        icon:"💰", value:bKPIs.consumptionPct||getManualVal("budget_consump"),            unit:"%", target:95, dir:"range",source:"budget"},
    {id:"open_tickets",     label:"Tickets ouverts",               icon:"📋", value:gKPIs.openTickets??getManualVal("open_tickets"),                 unit:" ",  target:10, dir:"down",source:"glpi"},
    {id:"active_problems",  label:"Alertes Zabbix actives",        icon:"⚡", value:zKPIs.activeProblems??getManualVal("active_problems"),           unit:" ",  target:0,  dir:"down",source:"zabbix"},
  ];

  const good=kpiSummary.filter(k=>statusOf(k.value,k.target,k.dir)==="good").length;
  const warn=kpiSummary.filter(k=>statusOf(k.value,k.target,k.dir)==="warn").length;
  const bad =kpiSummary.filter(k=>statusOf(k.value,k.target,k.dir)==="bad").length;
  const score= kpiSummary.filter(k=>k.value!==null).length>0
    ? Math.round((good/kpiSummary.filter(k=>k.value!==null).length)*100) : 0;

  return (
    <div style={{minHeight:"100vh",background:"#f1f5f9",fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"}}>
      {/* TOPBAR */}
      <div style={{background:"#0f172a",padding:"0 24px"}}>
        <div style={{maxWidth:1200,margin:"0 auto",display:"flex",alignItems:"center",justifyContent:"space-between",height:56}}>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <span style={{fontWeight:800,fontSize:16,color:"#fff"}}>ARWA</span><span style={{fontWeight:800,fontSize:16,color:"#90ee90"}}>MEDIC</span>
            <div style={{width:1,height:18,background:"rgba(255,255,255,.2)"}}/>
            <span style={{fontSize:12,color:"rgba(255,255,255,.6)"}}>📊 Plateforme KPI — DSI</span>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <select value={year} onChange={e=>setYear(parseInt(e.target.value))}
              style={{padding:"4px 8px",borderRadius:6,border:"1px solid rgba(255,255,255,.2)",background:"rgba(255,255,255,.1)",color:"#fff",fontSize:12}}>
              {[2024,2025,2026,2027].map(y=><option key={y} value={y} style={{color:"#000"}}>{y}</option>)}
            </select>
            <button onClick={loadDashboard} style={{padding:"5px 12px",borderRadius:6,border:"1px solid rgba(255,255,255,.2)",background:"transparent",color:"rgba(255,255,255,.8)",fontSize:11,cursor:"pointer"}}>↻ Actualiser</button>
            <span style={{fontSize:12,color:"rgba(255,255,255,.6)"}}>👤 {user.name}</span>
            <button onClick={handleLogout} style={{padding:"5px 12px",borderRadius:6,border:"1px solid rgba(255,255,255,.2)",background:"transparent",color:"rgba(255,255,255,.6)",fontSize:11,cursor:"pointer"}}>Déconnexion</button>
          </div>
        </div>
      </div>

      {/* TABS */}
      <div style={{background:"#1e293b",padding:"0 24px"}}>
        <div style={{maxWidth:1200,margin:"0 auto",display:"flex",gap:0}}>
          {[["dashboard","📊 Dashboard"],["zabbix","🖥️ Zabbix"],["glpi","🎫 GLPI"],["security","🔐 Sécurité"],["budget","💰 Budget"],["manual","✏️ Manuel"]].map(([t,l])=>(
            <button key={t} onClick={()=>setTab(t)} style={{padding:"12px 16px",border:"none",background:"transparent",fontSize:12,fontWeight:tab===t?600:400,cursor:"pointer",
              color:tab===t?"#60a5fa":"rgba(255,255,255,.5)",borderBottom:tab===t?"2px solid #60a5fa":"2px solid transparent"}}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div style={{maxWidth:1200,margin:"0 auto",padding:"24px"}}>
        {loading&&<div style={{textAlign:"center",padding:40,color:"#64748b"}}><div style={{width:32,height:32,border:"3px solid #e2e8f0",borderTopColor:"#0e5ba8",borderRadius:"50%",animation:"spin 1s linear infinite",margin:"0 auto 12px"}}/><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>Collecte en cours...</div>}

        {/* ── DASHBOARD ── */}
        {tab==="dashboard" && !loading && (
          <div>
            {/* Score global */}
            <div style={{display:"grid",gridTemplateColumns:"280px 1fr",gap:20,marginBottom:24}}>
              <div style={{background:"#fff",borderRadius:12,border:"1px solid #e2e8f0",padding:"24px",textAlign:"center"}}>
                <div style={{position:"relative",width:100,height:100,margin:"0 auto 16px"}}>
                  <svg width="100" height="100" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r="42" fill="none" stroke="#e2e8f0" strokeWidth="10"/>
                    <circle cx="50" cy="50" r="42" fill="none"
                      stroke={score>=75?"#16a34a":score>=50?"#d97706":"#dc2626"} strokeWidth="10"
                      strokeDasharray={`${(score/100)*263.9} 263.9`} strokeLinecap="round"
                      transform="rotate(-90 50 50)"/>
                  </svg>
                  <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
                    <span style={{fontSize:24,fontWeight:800,color:"#1a1a2e"}}>{score}</span>
                    <span style={{fontSize:9,color:"#94a3b8"}}>score</span>
                  </div>
                </div>
                <h3 style={{fontSize:14,fontWeight:700,color:"#1a1a2e",margin:"0 0 12px"}}>Score DSI global</h3>
                <div style={{display:"flex",justifyContent:"center",gap:16}}>
                  <div style={{textAlign:"center"}}><div style={{fontSize:20,fontWeight:800,color:"#16a34a"}}>{good}</div><div style={{fontSize:9,color:"#94a3b8"}}>OK</div></div>
                  <div style={{textAlign:"center"}}><div style={{fontSize:20,fontWeight:800,color:"#d97706"}}>{warn}</div><div style={{fontSize:9,color:"#94a3b8"}}>Surveiller</div></div>
                  <div style={{textAlign:"center"}}><div style={{fontSize:20,fontWeight:800,color:"#dc2626"}}>{bad}</div><div style={{fontSize:9,color:"#94a3b8"}}>Critique</div></div>
                </div>
              </div>

              {/* KPI cards grid */}
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:12,alignContent:"start"}}>
                {kpiSummary.map(k=>{
                  const st = statusOf(k.value,k.target,k.dir);
                  return (
                    <div key={k.id} style={{background:"#fff",border:"1px solid #e2e8f0",borderRadius:10,padding:"14px 16px",borderLeft:`3px solid ${S[st]||S.none}`}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
                        <div style={{display:"flex",alignItems:"center",gap:6}}>
                          <span style={{fontSize:16}}>{k.icon}</span>
                          <span style={{fontSize:11,color:"#64748b",fontWeight:500,lineHeight:1.3}}>{k.label}</span>
                        </div>
                        <Badge status={st}/>
                      </div>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
                        <span style={{fontSize:22,fontWeight:800,color:S[st]||"#1a1a2e"}}>
                          {k.value!==null&&k.value!==undefined?k.value:"—"}
                        </span>
                        <span style={{fontSize:11,color:"#94a3b8"}}>{k.unit} / cible {k.target}{k.unit}</span>
                      </div>
                      {k.value!==null&&<Bar pct={k.dir==="down"?Math.max(0,100-(k.value/k.target)*100):(k.value/k.target)*100} color={S[st]} h={3}/>}
                      <div style={{display:"flex",justifyContent:"space-between",marginTop:4}}>
                        <span style={{fontSize:9,color:"#94a3b8"}}>Source: {k.source}</span>
                        {k.value===null&&<span style={{fontSize:9,color:"#d97706"}}>Saisie manuelle requise</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sources status */}
            <h2 style={{fontSize:13,color:"#64748b",fontWeight:600,marginBottom:12,textTransform:"uppercase",letterSpacing:.5}}>État des connexions sources</h2>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))",gap:10}}>
              {[
                ["🖥️","Zabbix",zabbixData],["🎫","GLPI",glpiData],["🔥","FortiGate",fgData],
                ["😊","Satisfaction",satData],["💰","Budget IT",budgetData]
              ].map(([icon,name,data])=>{
                const ok = data && !data.error && data.configured!==false;
                const notConf = data?.configured===false;
                return (
                  <div key={name} style={{background:"#fff",borderRadius:8,border:`1px solid ${ok?"#bbf7d0":notConf?"#e2e8f0":"#fecaca"}`,padding:"12px 14px",display:"flex",alignItems:"center",gap:10}}>
                    <span style={{fontSize:20}}>{icon}</span>
                    <div>
                      <p style={{fontSize:12,fontWeight:600,color:"#1a1a2e",margin:0}}>{name}</p>
                      <p style={{fontSize:10,margin:0,color:ok?"#16a34a":notConf?"#94a3b8":"#dc2626"}}>{ok?"✅ Connecté":notConf?"⚙️ Non configuré":"❌ Erreur"}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── ZABBIX ── */}
        {tab==="zabbix" && (
          <SourceCard title="Zabbix — Monitoring Serveurs & Backups" icon="🖥️" data={zabbixData} configured={zabbixData?.configured} onRefresh={async()=>setZabbixData(await api.getLiveZabbix())}>
            {zabbixData?.availability && (
              <>
                <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10,marginBottom:16}}>
                  {[
                    ["Total hôtes",zabbixData.availability.total,"#64748b"],
                    ["En ligne",zabbixData.availability.available,"#16a34a"],
                    ["Hors ligne",zabbixData.availability.unavailable,"#dc2626"],
                    ["Uptime",`${zabbixData.availability.uptimePct}%`,zabbixData.availability.uptimePct>=99?"#16a34a":"#d97706"],
                  ].map(([l,v,c])=>(
                    <div key={l} style={{background:"#f8f9fa",borderRadius:8,padding:"12px",textAlign:"center"}}>
                      <p style={{fontSize:10,color:"#64748b",margin:"0 0 4px"}}>{l}</p>
                      <p style={{fontSize:20,fontWeight:800,color:c,margin:0}}>{v}</p>
                    </div>
                  ))}
                </div>
                <KpiRow label="Uptime serveurs" value={zabbixData.availability.uptimePct} unit="%" target={99} dir="up"/>
                <KpiRow label="Succès backups" value={zabbixData.backup?.successRate} unit="%" target={100} dir="up"/>
                <KpiRow label="Alertes actives" value={zabbixData.problems?.count} unit="" target={0} dir="down"/>
                <KpiRow label="Alertes critiques" value={zabbixData.problems?.critical} unit="" target={0} dir="down"/>
                {zabbixData.availability.hosts?.length>0 && (
                  <div style={{marginTop:14}}>
                    <p style={{fontSize:11,color:"#64748b",fontWeight:600,marginBottom:8}}>État des hôtes</p>
                    <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:240,overflowY:"auto"}}>
                      {zabbixData.availability.hosts.map(h=>(
                        <div key={h.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"7px 10px",background:h.available?"#f0fdf4":"#fff5f5",borderRadius:6}}>
                          <div style={{display:"flex",alignItems:"center",gap:8}}>
                            <span style={{width:8,height:8,borderRadius:"50%",background:h.available?"#16a34a":"#dc2626",display:"inline-block"}}/>
                            <span style={{fontSize:12,fontWeight:500,color:"#1a1a2e"}}>{h.name}</span>
                            <span style={{fontSize:10,color:"#94a3b8"}}>{h.ip}</span>
                          </div>
                          <span style={{fontSize:10,fontWeight:600,color:h.available?"#16a34a":"#dc2626"}}>{h.available?"En ligne":"Hors ligne"}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </SourceCard>
        )}

        {/* ── GLPI ── */}
        {tab==="glpi" && (
          <SourceCard title="GLPI — Gestion des tickets Helpdesk" icon="🎫" data={glpiData} configured={glpiData?.configured} onRefresh={async()=>setGlpiData(await api.getLiveGLPI())}>
            {glpiData?.stats && (
              <>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(130px,1fr))",gap:10,marginBottom:16}}>
                  {[
                    ["Total (3 mois)",glpiData.stats.total,"#64748b"],
                    ["Résolus",glpiData.stats.solved,"#16a34a"],
                    ["Ouverts",glpiData.stats.open,"#d97706"],
                    ["Ce mois",glpiData.monthly?.total,"#0e5ba8"],
                  ].map(([l,v,c])=>(
                    <div key={l} style={{background:"#f8f9fa",borderRadius:8,padding:"12px",textAlign:"center"}}>
                      <p style={{fontSize:10,color:"#64748b",margin:"0 0 4px"}}>{l}</p>
                      <p style={{fontSize:20,fontWeight:800,color:c,margin:0}}>{v??0}</p>
                    </div>
                  ))}
                </div>
                <KpiRow label="Conformité SLA" value={glpiData.stats.slaRate} unit="%" target={90} dir="up"/>
                <KpiRow label="Délai moyen résolution" value={glpiData.stats.avgResolution} unit="h" target={4} dir="down"/>
                <KpiRow label="Tickets ouverts" value={glpiData.stats.open} unit="" target={10} dir="down"/>
                <div style={{marginTop:14}}>
                  <p style={{fontSize:11,color:"#64748b",fontWeight:600,marginBottom:8}}>Par priorité</p>
                  {[["Critique",glpiData.stats.byPriority?.critical,"#dc2626"],["Haute",glpiData.stats.byPriority?.high,"#d97706"],["Moyenne",glpiData.stats.byPriority?.medium,"#0e5ba8"],["Basse",glpiData.stats.byPriority?.low,"#16a34a"]].map(([l,v,c])=>(
                    v>0?<div key={l} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"5px 0",borderBottom:"1px solid #f1f5f9"}}>
                      <span style={{fontSize:12,color:"#64748b"}}>{l}</span>
                      <span style={{fontWeight:700,color:c}}>{v}</span>
                    </div>:null
                  ))}
                </div>
              </>
            )}
          </SourceCard>
        )}

        {/* ── SECURITY ── */}
        {tab==="security" && (
          <SourceCard title="FortiGate — Sécurité & Logs Syslog" icon="🔐" data={fgData} configured={true} onRefresh={async()=>setFgData(await api.getLiveFG())}>
            {fgData?.stats && !fgData.error && (
              <>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))",gap:10,marginBottom:16}}>
                  {[
                    ["Score sécurité",`${fgData.stats.securityScore}%`,fgData.stats.securityScore>=80?"#16a34a":"#dc2626"],
                    ["Intrusions",fgData.stats.intrusions,"#dc2626"],
                    ["Virus détectés",fgData.stats.virusDetected,"#dc2626"],
                    ["Connexions bloquées",fgData.stats.blockedConnections,"#d97706"],
                    ["Tentatives admin échouées",fgData.stats.failedAdminLogins,"#d97706"],
                    ["Événements critiques",fgData.stats.criticalEvents?.length,"#dc2626"],
                  ].map(([l,v,c])=>(
                    <div key={l} style={{background:"#f8f9fa",borderRadius:8,padding:"12px",textAlign:"center"}}>
                      <p style={{fontSize:9,color:"#64748b",margin:"0 0 4px",lineHeight:1.3}}>{l}</p>
                      <p style={{fontSize:18,fontWeight:800,color:c,margin:0}}>{v??0}</p>
                    </div>
                  ))}
                </div>
                <KpiRow label="Score de sécurité (24h)" value={fgData.stats.securityScore} unit="%" target={95} dir="up"/>
                <KpiRow label="Intrusions détectées" value={fgData.stats.intrusions} unit="" target={0} dir="down"/>
                <KpiRow label="Virus / Malwares" value={fgData.stats.virusDetected} unit="" target={0} dir="down"/>
                {fgData.stats.topBlockedSrcIPs?.length>0&&(
                  <div style={{marginTop:14}}>
                    <p style={{fontSize:11,color:"#64748b",fontWeight:600,marginBottom:8}}>Top IPs bloquées (24h)</p>
                    {fgData.stats.topBlockedSrcIPs.map(({ip,count})=>(
                      <div key={ip} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid #f1f5f9"}}>
                        <span style={{fontSize:12,fontFamily:"monospace",color:"#1a1a2e"}}>{ip}</span>
                        <span style={{fontSize:12,fontWeight:700,color:"#dc2626"}}>{count} tentatives</span>
                      </div>
                    ))}
                  </div>
                )}
                {fgData.stats.analyzedLines&&<p style={{fontSize:10,color:"#94a3b8",marginTop:12,textAlign:"right"}}>📄 {fgData.stats.analyzedLines.toLocaleString()} lignes analysées — {fgData.stats.logPath}</p>}
              </>
            )}
          </SourceCard>
        )}

        {/* ── BUDGET ── */}
        {tab==="budget" && (
          <SourceCard title="Budget IT — Consommation {year}" icon="💰" data={budgetData} configured={budgetData?.configured} onRefresh={async()=>setBudgetData(await api.getLiveBudget(year))}>
            {budgetData?.data && (
              <>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(150px,1fr))",gap:10,marginBottom:16}}>
                  {[
                    ["Budget total",new Intl.NumberFormat("fr-MA").format(Math.round(budgetData.data.totalBudget||0))+" DA","#1a1a2e"],
                    ["Dépensé",new Intl.NumberFormat("fr-MA").format(Math.round(budgetData.data.totalSpent||0))+" DA","#0e5ba8"],
                    ["Consommé",`${budgetData.data.consumptionPct||0}%`,budgetData.data.consumptionPct>=90?"#dc2626":"#16a34a"],
                    ["Restant",new Intl.NumberFormat("fr-MA").format(Math.round(budgetData.data.remaining||0))+" DA","#16a34a"],
                  ].map(([l,v,c])=>(
                    <div key={l} style={{background:"#f8f9fa",borderRadius:8,padding:"12px",textAlign:"center"}}>
                      <p style={{fontSize:9,color:"#64748b",margin:"0 0 4px"}}>{l}</p>
                      <p style={{fontSize:13,fontWeight:800,color:c,margin:0}}>{v}</p>
                    </div>
                  ))}
                </div>
                <Bar pct={budgetData.data.consumptionPct||0} h={10}/>
                <p style={{fontSize:10,color:"#94a3b8",marginTop:4}}>{budgetData.data.consumptionPct||0}% consommé</p>
                <KpiRow label="OPEX consommé" value={budgetData.kpis.opexConsumed} unit="%" target={90} dir="range"/>
                <KpiRow label="CAPEX consommé" value={budgetData.kpis.capexConsumed} unit="%" target={90} dir="range"/>
                {budgetData.data.byCategory?.length>0&&(
                  <div style={{marginTop:14}}>
                    <p style={{fontSize:11,color:"#64748b",fontWeight:600,marginBottom:8}}>Par catégorie</p>
                    {budgetData.data.byCategory.map(c=>(
                      <div key={c.name} style={{marginBottom:8}}>
                        <div style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#64748b",marginBottom:3}}>
                          <div style={{display:"flex",alignItems:"center",gap:6}}>
                            <span style={{width:8,height:8,borderRadius:"50%",background:c.color||"#0e5ba8",display:"inline-block"}}/>
                            <span>{c.name}</span>
                            <span style={{fontSize:9,padding:"1px 5px",borderRadius:8,background:c.type==="OPEX"?"#eff6ff":"#fef3c7",color:c.type==="OPEX"?"#0e5ba8":"#d97706"}}>{c.type}</span>
                          </div>
                          <span style={{fontWeight:700,color:getStatusColor(parseFloat(c.pct))}}>{parseFloat(c.pct).toFixed(1)}%</span>
                        </div>
                        <Bar pct={parseFloat(c.pct)} color={c.color} h={4}/>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </SourceCard>
        )}

        {/* ── MANUEL ── */}
        {tab==="manual" && (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
              <h2 style={{fontSize:15,fontWeight:700,color:"#1a1a2e",margin:0}}>Valeurs KPI manuelles — {year}</h2>
              <button onClick={()=>setAddManual(p=>!p)} style={{padding:"8px 16px",borderRadius:8,border:"none",background:"#0e5ba8",color:"#fff",fontSize:13,fontWeight:600,cursor:"pointer"}}>
                + Ajouter une valeur
              </button>
            </div>
            {addManual&&(
              <div style={{background:"#fff",border:"1px solid #b5d4f4",borderRadius:12,padding:20,marginBottom:16}}>
                <h3 style={{fontSize:13,fontWeight:700,color:"#1a1a2e",marginBottom:14}}>Nouvelle valeur manuelle</h3>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:12,marginBottom:12}}>
                  <div>
                    <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:4,fontWeight:600}}>KPI *</label>
                    <select value={manForm.kpi_key} onChange={e=>setManForm(p=>({...p,kpi_key:e.target.value}))}
                      style={{width:"100%",padding:"8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12}}>
                      <option value="">— Sélectionner —</option>
                      {kpiSummary.map(k=><option key={k.id} value={k.id}>{k.icon} {k.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:4,fontWeight:600}}>Valeur *</label>
                    <input type="number" step="0.1" value={manForm.value} onChange={e=>setManForm(p=>({...p,value:e.target.value}))} style={{width:"100%",boxSizing:"border-box",padding:"8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12}}/>
                  </div>
                  <div>
                    <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:4,fontWeight:600}}>Mois</label>
                    <select value={manForm.month} onChange={e=>setManForm(p=>({...p,month:parseInt(e.target.value)}))}
                      style={{width:"100%",padding:"8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12}}>
                      {MONTHS_FR.map((m,i)=><option key={i} value={i+1}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:4,fontWeight:600}}>Année</label>
                    <select value={manForm.year} onChange={e=>setManForm(p=>({...p,year:parseInt(e.target.value)}))}
                      style={{width:"100%",padding:"8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12}}>
                      {[2024,2025,2026,2027].map(y=><option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{marginBottom:12}}>
                  <label style={{fontSize:11,color:"#64748b",display:"block",marginBottom:4,fontWeight:600}}>Note (contexte, cause d'écart...)</label>
                  <input type="text" value={manForm.note} onChange={e=>setManForm(p=>({...p,note:e.target.value}))} placeholder="Ex: Incident réseau le 15/01" style={{width:"100%",boxSizing:"border-box",padding:"8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12}}/>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={saveManualKPI} style={{padding:"8px 20px",borderRadius:8,border:"none",background:"#0e5ba8",color:"#fff",fontSize:13,fontWeight:600,cursor:"pointer"}}>Enregistrer</button>
                  <button onClick={()=>setAddManual(false)} style={{padding:"8px 14px",borderRadius:8,border:"1px solid #e2e8f0",background:"transparent",color:"#64748b",fontSize:13,cursor:"pointer"}}>Annuler</button>
                </div>
              </div>
            )}
            {manualKPIs.length===0 ? (
              <div style={{background:"#fff",borderRadius:12,border:"1px solid #e2e8f0",padding:"40px",textAlign:"center",color:"#94a3b8"}}>
                Aucune valeur manuelle pour {year}. Utilisez ce formulaire pour les KPIs non automatisés.
              </div>
            ) : (
              <div style={{background:"#fff",borderRadius:12,border:"1px solid #e2e8f0",overflow:"hidden"}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <thead>
                    <tr style={{background:"#f8f9fa"}}>
                      {["KPI","Valeur","Mois","Statut","Note","Action"].map(h=>(
                        <th key={h} style={{padding:"10px 14px",textAlign:"left",fontSize:11,color:"#64748b",fontWeight:600,textTransform:"uppercase",letterSpacing:.3}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {manualKPIs.sort((a,b)=>b.month-a.month).map((m,i)=>{
                      const kpi = kpiSummary.find(k=>k.id===m.kpi_key);
                      const st  = kpi ? statusOf(parseFloat(m.value),kpi.target,kpi.dir) : "none";
                      return (
                        <tr key={m.id} style={{borderTop:"1px solid #f1f5f9",background:i%2===0?"#fff":"#fafafa"}}>
                          <td style={{padding:"11px 14px",fontSize:12,fontWeight:500,color:"#1a1a2e"}}>{kpi?.icon} {kpi?.label||m.kpi_key}</td>
                          <td style={{padding:"11px 14px",fontSize:14,fontWeight:700,color:S[st]||"#1a1a2e"}}>{m.value}{kpi?.unit}</td>
                          <td style={{padding:"11px 14px",fontSize:12,color:"#64748b"}}>{MONTHS_FR[m.month-1]} {m.year}</td>
                          <td style={{padding:"11px 14px"}}><Badge status={st}/></td>
                          <td style={{padding:"11px 14px",fontSize:11,color:"#94a3b8",fontStyle:"italic"}}>{m.note||"—"}</td>
                          <td style={{padding:"11px 14px"}}>
                            <button onClick={async()=>{ await api.deleteManual(m.id); loadDashboard(); }}
                              style={{padding:"3px 8px",borderRadius:5,border:"1px solid #fecaca",background:"transparent",color:"#dc2626",fontSize:11,cursor:"pointer"}}>
                              Supprimer
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function getStatusColor(pct) {
  return pct>=95?"#dc2626":pct>=80?"#d97706":pct>=50?"#16a34a":"#0e5ba8";
}
