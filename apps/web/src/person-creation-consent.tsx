import { useEffect, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";

export type CreationConsentPolicy = { required:boolean; revision:number };
const translations = {
  en:{label:"Data-storage consent date",optional:"Optional",help:"Enter the actual date the person gave consent. Leave blank if no consent was given.",error:"Could not check the person creation consent policy."},
  de:{label:"Einwilligungsdatum zur Datenspeicherung",optional:"Optional",help:"Tragen Sie das tatsächliche Datum der Einwilligung ein. Ohne Einwilligung lassen Sie das Feld leer.",error:"Die Einwilligungseinstellungen konnten nicht geladen werden."},
  fr:{label:"Date du consentement au stockage des données",optional:"Facultatif",help:"Saisissez la date réelle du consentement. Laissez vide si aucun consentement n’a été donné.",error:"Impossible de vérifier les paramètres de consentement."},
  it:{label:"Data del consenso alla conservazione dei dati",optional:"Facoltativo",help:"Inserisci la data effettiva del consenso. Lascia vuoto se il consenso non è stato dato.",error:"Impossibile verificare le impostazioni del consenso."},
} satisfies Record<UserLanguage,Record<string,string>>;
export async function readCreationConsentPolicy(departmentId:string,signal?:AbortSignal):Promise<CreationConsentPolicy>{
  const response=await fetch("/api/contacts/creation-consent-policy",{headers:{"x-department-id":departmentId},cache:"no-store",signal});
  if(!response.ok)throw new Error("Could not check the person creation consent policy.");
  const value=await response.json() as CreationConsentPolicy;
  if(typeof value.required!=="boolean"||!Number.isInteger(value.revision))throw new Error("Could not check the person creation consent policy.");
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
export function CreationConsentDateField({policy,failed=false,language="en",requireInput=true}:{policy:CreationConsentPolicy|null;failed?:boolean;language?:UserLanguage;requireInput?:boolean}){
  const text=translations[language];
  return <><label>{text.label}{policy&&!policy.required&&<> <span className="optional-label">{text.optional}</span></>}
    <input type="date" name="consentDate" required={requireInput&&policy?.required===true} /></label>
    <p className="field-help">{text.help}</p>{failed&&<p role="alert">{text.error}</p>}</>;
}
