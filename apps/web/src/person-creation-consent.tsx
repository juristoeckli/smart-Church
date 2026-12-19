import { useEffect, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";

export type CreationConsentMethod = { code:string;label:string;active:boolean;revision:number;builtIn:boolean };
export type CreationConsentPolicy = { required:boolean; revision:number; methods:CreationConsentMethod[] };
export type CreationConsentInput = { consentDate?:string; consentMethodCode?:string; consentGrantor?:"self"|"guardian" };
const translations = {
  en:{label:"Data-storage consent date",method:"How consent was obtained",grantor:"Who gave consent",self:"Person themselves",guardian:"Parent or legal guardian",choose:"Choose",optional:"Optional",help:"Enter the actual date and how and by whom consent was given. Leave blank if no consent was given.",error:"Could not check the person creation consent policy."},
  de:{label:"Einwilligungsdatum zur Datenspeicherung",method:"Wie wurde eingewilligt?",grantor:"Wer hat eingewilligt?",self:"Person selbst",guardian:"Eltern oder gesetzliche Vertretung",choose:"Auswählen",optional:"Optional",help:"Tragen Sie das tatsächliche Datum, die Einwilligungsart und die Person ein. Ohne Einwilligung lassen Sie die Felder leer.",error:"Die Einwilligungseinstellungen konnten nicht geladen werden."},
  fr:{label:"Date du consentement au stockage des données",method:"Mode de consentement",grantor:"Personne ayant donné le consentement",self:"La personne elle-même",guardian:"Parent ou représentant légal",choose:"Choisir",optional:"Facultatif",help:"Saisissez la date réelle, le mode et la personne ayant consenti. Laissez vide si aucun consentement n’a été donné.",error:"Impossible de vérifier les paramètres de consentement."},
  it:{label:"Data del consenso alla conservazione dei dati",method:"Modalità di consenso",grantor:"Chi ha dato il consenso",self:"La persona stessa",guardian:"Genitore o rappresentante legale",choose:"Scegli",optional:"Facoltativo",help:"Inserisci la data effettiva, la modalità e chi ha dato il consenso. Lascia vuoto se il consenso non è stato dato.",error:"Impossibile verificare le impostazioni del consenso."},
} satisfies Record<UserLanguage,Record<string,string>>;
const builtInLabels:Record<string,Record<UserLanguage,string>>={
  "group-form":{en:"Group registration form",de:"Gruppenanmeldungsformular",fr:"Formulaire d’inscription au groupe",it:"Modulo di iscrizione al gruppo"},
  "direct-online":{en:"Direct online consent",de:"Direkte Online-Einwilligung",fr:"Consentement direct en ligne",it:"Consenso diretto online"},
  written:{en:"Written consent outside Smart-Church",de:"Schriftliche Einwilligung außerhalb von Smart-Church",fr:"Consentement écrit en dehors de Smart-Church",it:"Consenso scritto fuori da Smart-Church"},
  "oral-checkin":{en:"Verbal consent at check-in",de:"Mündliche Einwilligung beim Check-in",fr:"Consentement verbal à l’arrivée",it:"Consenso verbale al check-in"},
};
function methodLabel(method:CreationConsentMethod,language:UserLanguage){
  const labels=builtInLabels[method.code];
  return method.builtIn&&labels?.en===method.label?labels[language]:method.label;
}
export function readCreationConsentFields(data:FormData):CreationConsentInput{
  const consentDate=String(data.get("consentDate")??""),consentMethodCode=String(data.get("consentMethodCode")??"");
  const grantor=data.get("consentGrantor");
  return {...(consentDate?{consentDate}:{}),...(consentMethodCode?{consentMethodCode}:{}),
    ...(grantor==="self"||grantor==="guardian"?{consentGrantor:grantor}:{})};
}
export async function readCreationConsentPolicy(departmentId:string,signal?:AbortSignal):Promise<CreationConsentPolicy>{
  const response=await fetch("/api/contacts/creation-consent-policy",{headers:{"x-department-id":departmentId},cache:"no-store",signal});
  if(!response.ok)throw new Error("Could not check the person creation consent policy.");
  const value=await response.json() as CreationConsentPolicy;
  if(typeof value.required!=="boolean"||!Number.isInteger(value.revision)||!Array.isArray(value.methods)
    ||value.methods.some(method=>typeof method.code!=="string"||typeof method.label!=="string"||!method.active))throw new Error("Could not check the person creation consent policy.");
  return value;
}
export function useCreationConsentPolicy(departmentId:string,enabled:boolean){
  const [result,setResult]=useState<{departmentId:string;policy:CreationConsentPolicy|null;failed:boolean}>({departmentId:"",policy:null,failed:false});
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    setResult({departmentId,policy:null,failed:false});
    void readCreationConsentPolicy(departmentId,controller.signal).then(policy=>{
      if(!controller.signal.aborted)setResult({departmentId,policy,failed:false});
    }).catch(()=>{if(!controller.signal.aborted)setResult({departmentId,policy:null,failed:true});});
    return()=>controller.abort();
  },[departmentId,enabled]);
  const current=result.departmentId===departmentId;
  return {policy:current?result.policy:null,failed:current&&result.failed};
}
export function CreationConsentDateField({policy,failed=false,language="en",requireInput=true,dateRequired=false}:{policy:CreationConsentPolicy|null;failed?:boolean;language?:UserLanguage;requireInput?:boolean;dateRequired?:boolean}){
  const [method,setMethod]=useState(""),[grantor,setGrantor]=useState("");
  const text=translations[language];
  const required=policy?.required===true;
  const metadataSelected=Boolean(method||grantor);
  return <><label>{text.label}{!dateRequired&&policy&&!required&&<> <span className="optional-label">{text.optional}</span></>}
    <input type="date" name="consentDate" required={requireInput&&(dateRequired||required||metadataSelected)} /></label>
    <label>{text.method}<select name="consentMethodCode" value={method} onChange={event=>setMethod(event.target.value)} required={requireInput&&(required||metadataSelected)}>
      <option value="">{text.choose}</option>{policy?.methods.map(item=><option key={item.code} value={item.code}>{methodLabel(item,language)}</option>)}
    </select></label>
    <label>{text.grantor}<select name="consentGrantor" value={grantor} onChange={event=>setGrantor(event.target.value)} required={requireInput&&(required||metadataSelected)}>
      <option value="">{text.choose}</option><option value="self">{text.self}</option><option value="guardian">{text.guardian}</option>
    </select></label>
    <p className="field-help">{text.help}</p>{failed&&<p role="alert">{text.error}</p>}</>;
}
