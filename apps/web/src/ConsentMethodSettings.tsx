import { useEffect,useState,type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import "./privacy-settings.css";

type Method={code:string;label:string;active:boolean;revision:number;builtIn:boolean};
const copy={
  en:{title:"Consent methods",help:"Record how a person gave consent. Historic records keep the original method name.",name:"Method name",add:"Add method",save:"Save",archive:"Archive",restore:"Restore",builtin:"Built-in",archived:"Archived",error:"Could not load or save the consent methods.",reload:"Reload",group:"Group registration form",online:"Direct online consent",written:"Written consent outside Smart-Church",oral:"Verbal consent at check-in"},
  de:{title:"Einwilligungsmethoden",help:"Erfassen Sie, wie die Person eingewilligt hat. Frühere Einträge behalten den ursprünglichen Methodennamen.",name:"Name der Methode",add:"Methode hinzufügen",save:"Speichern",archive:"Archivieren",restore:"Wiederherstellen",builtin:"Standard",archived:"Archiviert",error:"Die Einwilligungsmethoden konnten nicht geladen oder gespeichert werden.",reload:"Neu laden",group:"Gruppenanmeldungsformular",online:"Direkte Online-Einwilligung",written:"Schriftliche Einwilligung ausserhalb von Smart-Church",oral:"Mündliche Einwilligung beim Check-in"},
  fr:{title:"Méthodes de consentement",help:"Indiquez comment la personne a donné son consentement. Les anciennes entrées conservent le nom d'origine.",name:"Nom de la méthode",add:"Ajouter une méthode",save:"Enregistrer",archive:"Archiver",restore:"Restaurer",builtin:"Standard",archived:"Archivée",error:"Impossible de charger ou d’enregistrer les méthodes de consentement.",reload:"Recharger",group:"Formulaire d'inscription au groupe",online:"Consentement direct en ligne",written:"Consentement écrit hors Smart-Church",oral:"Consentement oral à l'accueil"},
  it:{title:"Metodi di consenso",help:"Registra come la persona ha prestato il consenso. Le registrazioni storiche conservano il nome originale.",name:"Nome del metodo",add:"Aggiungi metodo",save:"Salva",archive:"Archivia",restore:"Ripristina",builtin:"Standard",archived:"Archiviato",error:"Impossibile caricare o salvare i metodi di consenso.",reload:"Ricarica",group:"Modulo di iscrizione al gruppo",online:"Consenso diretto online",written:"Consenso scritto fuori da Smart-Church",oral:"Consenso orale al check-in"},
} satisfies Record<UserLanguage,Record<string,string>>;

function MethodEditor({method,language,busy,onSave}:{method:Method;language:UserLanguage;busy:boolean;onSave:(method:Method,label:string,active:boolean)=>Promise<void>}){
  const labels=copy[language], [label,setLabel]=useState(method.label);
  useEffect(()=>setLabel(method.label),[method.label]);
  if(method.builtIn){
    const builtIn={"group-form":labels.group,"direct-online":labels.online,written:labels.written,"oral-checkin":labels.oral};
    return <li className="privacy-method-row"><span>{builtIn[method.code as keyof typeof builtIn]??method.label}</span><small>{labels.builtin}</small></li>;
  }
  return <li className="privacy-method-row">
    <form onSubmit={event=>{event.preventDefault();void onSave(method,label,method.active);}}>
      <label>{labels.name}<input value={label} required maxLength={120} onChange={event=>setLabel(event.target.value)} disabled={busy}/></label>
      <button type="submit" disabled={busy||!label.trim()||label.trim()===method.label}>{labels.save}</button>
      <button type="button" disabled={busy} onClick={()=>void onSave(method,method.label,!method.active)}>{method.active?labels.archive:labels.restore}</button>
    </form>
    {!method.active&&<small>{labels.archived}</small>}
  </li>;
}

export function ConsentMethodSettings({language,refreshCsrfToken}:{language:UserLanguage;refreshCsrfToken:()=>Promise<string>}){
  const labels=copy[language];
  const [methods,setMethods]=useState<Method[]|null>(null),[label,setLabel]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    void fetch("/api/admin/privacy-consent-methods",{cache:"no-store",signal:controller.signal}).then(async response=>{
      if(!response.ok)throw new Error(labels.error);
      const data=await response.json() as {methods:Method[]};if(!controller.signal.aborted)setMethods(data.methods);
    }).catch(()=>{if(!controller.signal.aborted)setError(labels.error);});
    return()=>controller.abort();
  },[reload,labels.error]);
  async function save(input:{label:string;method?:Method;active?:boolean}){
    setBusy(true);setError("");
    try{
      const method=input.method;
      const response=await fetch("/api/admin/privacy-consent-methods"+(method?"/"+encodeURIComponent(method.code):""),{
        method:method?"PUT":"POST",headers:{"content-type":"application/json","x-csrf-token":await refreshCsrfToken()},
        body:JSON.stringify(method?{label:input.label,active:input.active,expectedRevision:method.revision}:{label:input.label}),
      });
      const saved=await response.json() as Method&{error?:string};if(!response.ok)throw new Error(saved.error??labels.error);
      setMethods(current=>current?(method?current.map(item=>item.code===saved.code?saved:item):[...current,saved]):[saved]);
      if(!method)setLabel("");
    }catch(failure){setError(failure instanceof Error?failure.message:labels.error);}
    finally{setBusy(false);}
  }
  function add(event:FormEvent){event.preventDefault();void save({label});}
  return <section className="server-legal-contact-settings privacy-editor">
    <div className="server-admin-panel-heading"><h3>{labels.title}</h3><p>{labels.help}</p></div>
    {error&&<div role="alert" className="user-access-feedback user-access-feedback-error">{error} <button type="button" disabled={busy} onClick={()=>setReload(value=>value+1)}>{labels.reload}</button></div>}
    {methods&&<><ul className="privacy-method-list">{methods.map(method=><MethodEditor key={method.code} method={method} language={language} busy={busy} onSave={(method,name,active)=>save({method,label:name,active})}/>)}</ul>
      <form className="privacy-method-add" onSubmit={add}><label>{labels.name}<input value={label} required maxLength={120} disabled={busy} onChange={event=>setLabel(event.target.value)}/></label><button type="submit" disabled={busy||!label.trim()}>{labels.add}</button></form></>}
  </section>;
}
