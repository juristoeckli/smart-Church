import {useEffect,useState,type FormEvent} from "react";
import type {UserLanguage} from "@smart-church/contracts";
import "./privacy-settings.css";

type Settings={enabled:boolean;revision:number;updatedAt:string|null};
const route="/api/admin/privacy-notice";
const copy={
  en:{title:"Automatic privacy notice email",help:"Send newly created people and accounts with an email address a notice about data storage and the privacy policy. Delivery requires configured email delivery.",enabled:"Send an automatic privacy notice",save:"Save",saved:"Saved.",loading:"Loading…",reload:"Reload",error:"Could not load or save the notification settings."},
  de:{title:"Automatische Datenschutzinformation per E-Mail",help:"Sende neuen Personen und Benutzerkonten mit E-Mail-Adresse eine Information zur Datenspeicherung und Datenschutzerklärung. Der E-Mail-Versand muss eingerichtet sein.",enabled:"Automatische Datenschutzinformation senden",save:"Speichern",saved:"Gespeichert.",loading:"Wird geladen…",reload:"Neu laden",error:"Die Benachrichtigungseinstellungen konnten nicht geladen oder gespeichert werden."},
  fr:{title:"Avis de confidentialité automatique par e-mail",help:"Envoyer aux nouvelles personnes et aux nouveaux comptes disposant d’une adresse e-mail un avis sur le stockage des données et la politique de confidentialité. L’envoi d’e-mails doit être configuré.",enabled:"Envoyer automatiquement un avis de confidentialité",save:"Enregistrer",saved:"Enregistré.",loading:"Chargement…",reload:"Recharger",error:"Impossible de charger ou d’enregistrer les paramètres de notification."},
  it:{title:"Informativa sulla privacy automatica via e-mail",help:"Inviare alle nuove persone e ai nuovi account con un indirizzo e-mail un avviso sulla conservazione dei dati e sull’informativa sulla privacy. L’invio di e-mail deve essere configurato.",enabled:"Inviare automaticamente l’informativa sulla privacy",save:"Salva",saved:"Salvato.",loading:"Caricamento…",reload:"Ricarica",error:"Impossibile caricare o salvare le impostazioni di notifica."},
};
export function PrivacyNoticeSettings({language,refreshCsrfToken}:{language:UserLanguage;refreshCsrfToken:()=>Promise<string>}){
  const t=copy[language];
  const [settings,setSettings]=useState<Settings|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const [feedback,setFeedback]=useState<{error:boolean;message:string}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    setSettings(null);setFeedback(null);
    void fetch(route,{cache:"no-store",signal:controller.signal}).then(async response=>{
      if(!response.ok)throw new Error();
      const result=await response.json() as Settings;
      if(!controller.signal.aborted){setSettings(result);setEnabled(result.enabled);}
    }).catch(()=>{if(!controller.signal.aborted)setFeedback({error:true,message:t.error});});
    return ()=>controller.abort();
  },[reload,t.error]);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!settings)return;
    setBusy(true);setFeedback(null);
    try{
      const response=await fetch(route,{method:"PUT",headers:{"content-type":"application/json","x-csrf-token":await refreshCsrfToken()},
        body:JSON.stringify({enabled,expectedRevision:settings.revision})});
      const result=await response.json() as Settings & {error?:string};
      if(!response.ok)throw new Error(result.error||t.error);
      setSettings(result);setEnabled(result.enabled);setFeedback({error:false,message:t.saved});
    }catch(error){setFeedback({error:true,message:error instanceof Error?error.message:t.error});}finally{setBusy(false);}
  }
  return <form className="server-legal-contact-settings privacy-editor" onSubmit={event=>void save(event)}>
    <div className="server-admin-panel-heading"><h3>{t.title}</h3><p>{t.help}</p></div>
    {settings?<><label><input type="checkbox" checked={enabled} disabled={busy} onChange={event=>{setEnabled(event.target.checked);setFeedback(null);}} /> {t.enabled}</label>
      <button type="submit" disabled={busy||settings.enabled===enabled}>{t.save}</button></>:!feedback&&<p role="status">{t.loading}</p>}
    {feedback&&<p className={`user-access-feedback ${feedback.error?"user-access-feedback-error":""}`} role={feedback.error?"alert":"status"}>{feedback.message}</p>}
    {feedback?.error&&<button type="button" disabled={busy} onClick={()=>setReload(value=>value+1)}>{t.reload}</button>}
  </form>;
}
