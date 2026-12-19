import { useEffect, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { CreationConsentDateField, readCreationConsentFields, useCreationConsentPolicy } from "../../person-creation-consent";

type RecordRow={id:string;source:string;status:"granted"|"withdrawn";recordedAt:string;evidence:{revision:number;acceptedOn:string;acceptedAt:string;kind:string;noticeText:string;statementText:string;ageAtAcceptance:number|null;birthDate:string|null;methodCode?:string;methodLabel?:string;grantor?:"self"|"guardian"|"unspecified"}};
type Result={records:RecordRow[];truncated:boolean;canManage:boolean};
const copy={
  en:{title:"Data-storage consent declarations",description:"Record the actual consent or withdrawal date. Historical declarations remain available.",date:"Date of declaration",status:"Status",granted:"Granted",withdrawn:"Withdrawn",add:"Record declaration",empty:"No data-storage consent declarations recorded.",error:"Could not load or save the declaration.",truncated:"Only the most recent 250 declarations are displayed.",evidence:"Declaration evidence",revision:"Revision",source:"Source",recorded:"Recorded",method:"Method",grantor:"Grantor",self:"Person themselves",guardian:"Parent or legal guardian",unspecified:"Not recorded"},
  de:{title:"Einwilligungen zur Datenspeicherung",description:"Erfassen Sie das tatsächliche Datum der Einwilligung oder des Widerrufs. Frühere Erklärungen bleiben verfügbar.",date:"Datum der Erklärung",status:"Status",granted:"Erteilt",withdrawn:"Widerrufen",add:"Erklärung erfassen",empty:"Keine Erklärungen zur Datenspeicherung erfasst.",error:"Die Erklärung konnte nicht geladen oder gespeichert werden.",truncated:"Es werden nur die letzten 250 Erklärungen angezeigt.",evidence:"Nachweis der Erklärung",revision:"Revision",source:"Quelle",recorded:"Erfasst",method:"Einwilligungsart",grantor:"Einwilligende Person",self:"Person selbst",guardian:"Eltern oder gesetzliche Vertretung",unspecified:"Nicht erfasst"},
  fr:{title:"Déclarations de consentement au stockage des données",description:"Saisissez la date réelle du consentement ou de son retrait. Les déclarations historiques restent disponibles.",date:"Date de déclaration",status:"Statut",granted:"Accordé",withdrawn:"Retiré",add:"Enregistrer la déclaration",empty:"Aucune déclaration de consentement enregistrée.",error:"Impossible de charger ou d’enregistrer la déclaration.",truncated:"Seules les 250 dernières déclarations sont affichées.",evidence:"Preuve de déclaration",revision:"Version",source:"Source",recorded:"Enregistré",method:"Mode",grantor:"Personne ayant consenti",self:"La personne elle-même",guardian:"Parent ou représentant légal",unspecified:"Non enregistré"},
  it:{title:"Dichiarazioni di consenso alla conservazione dei dati",description:"Registra la data effettiva del consenso o della revoca. Le dichiarazioni precedenti restano disponibili.",date:"Data della dichiarazione",status:"Stato",granted:"Concesso",withdrawn:"Revocato",add:"Registra dichiarazione",empty:"Nessuna dichiarazione di consenso registrata.",error:"Impossibile caricare o salvare la dichiarazione.",truncated:"Vengono mostrate solo le ultime 250 dichiarazioni.",evidence:"Prova della dichiarazione",revision:"Revisione",source:"Fonte",recorded:"Registrato",method:"Modalità",grantor:"Chi ha dato il consenso",self:"La persona stessa",guardian:"Genitore o rappresentante legale",unspecified:"Non registrato"},
} satisfies Record<UserLanguage,Record<string,string>>;
export function PersonPrivacyConsent({contactId,departmentId,csrfToken,language}:{contactId:string;departmentId:string;csrfToken:string;language:UserLanguage}){
  const t=copy[language],path="/api/people-records/"+encodeURIComponent(contactId)+"/privacy-consent";
  const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[saving,setSaving]=useState(false);
  const [status,setStatus]=useState<"granted"|"withdrawn">("granted");
  const consentPolicy=useCreationConsentPolicy(departmentId,result?.canManage===true);
  const [generation,setGeneration]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setResult(null);setError("");
    void fetch(path,{headers:{"x-department-id":departmentId},signal:controller.signal,cache:"no-store"}).then(async response=>{
      if(!response.ok)throw Error(t.error);
      const next:Result=await response.json();if(!controller.signal.aborted)setResult(next);
    }).catch(()=>{if(!controller.signal.aborted)setError(t.error);});
    return()=>controller.abort();
  },[path,departmentId,generation,t.error]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const consent=readCreationConsentFields(new FormData(event.currentTarget));
    if(saving||!consent.consentDate||!result?.canManage||!consentPolicy.policy)return;
    setSaving(true);setError("");
    try{
      const response=await fetch(path,{method:"POST",headers:{"x-department-id":departmentId,"x-csrf-token":csrfToken,"content-type":"application/json"},body:JSON.stringify({...consent,status})});
      const next=await response.json();if(!response.ok)throw Error(next.error??t.error);
      setGeneration(value=>value+1);
    }catch(cause){setError(cause instanceof Error?cause.message:t.error);}finally{setSaving(false);}
  }
  return <section className="person-data-sheet" aria-label={t.title}>
    <h3>{t.title}</h3><p>{t.description}</p>
    {result?.canManage&&<form onSubmit={submit}><div className="field-grid">
      <CreationConsentDateField key={generation} policy={consentPolicy.policy} failed={consentPolicy.failed} language={language} dateRequired/>
      <label>{t.status}<select value={status} onChange={event=>setStatus(event.target.value as typeof status)}><option value="granted">{t.granted}</option><option value="withdrawn">{t.withdrawn}</option></select></label>
    </div><button type="submit" disabled={saving||!consentPolicy.policy}>{t.add}</button></form>}
    {error&&<p role="alert">{error}</p>}
    {result&&result.records.length>0&&<p><strong>{t.status}: {t[result.records[0].status]}</strong> · {result.records[0].evidence.acceptedOn}</p>}
    {result&&result.records.length===0&&<p>{t.empty}</p>}{result?.truncated&&<p>{t.truncated}</p>}
    {result?.records.map(row=><details key={row.id}><summary>{row.evidence.acceptedOn} · {t[row.status]}</summary>
      <p>{t.source}: {row.source} · {t.revision}: {row.evidence.revision} · {t.recorded}: {new Date(row.recordedAt).toLocaleString(language)}</p>
      <p>{t.method}: {row.evidence.methodLabel??t.unspecified} · {t.grantor}: {t[row.evidence.grantor??"unspecified"]}</p>
      <strong>{t.evidence}</strong><p style={{whiteSpace:"pre-wrap"}}>{row.evidence.noticeText}</p><p style={{whiteSpace:"pre-wrap"}}>{row.evidence.statementText}</p>
    </details>)}
  </section>;
}
