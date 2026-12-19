import { useEffect, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import "./support-administration.css";

type Location = {id:string;name:string;role:string;permissions:string[];modulePermissions:Record<string,string[]>};
type Account = {id:string;displayName:string;username:string;email:string|null;role:string;enabled:boolean;managed:boolean;
  requesterEligible:boolean;operatorEligible:boolean;serverPermissions:string[];locations:Location[]};
type Grant = {id:string;operatorId:string;reason:string;createdAt:string;expiresAt:string;revokedAt:string|null;active:boolean;grantedBy:string|null;revokedBy:string|null};
type Audit = {id:string;revision:number;action:string;actorId:string|null;actorName:string|null;operatorId:string|null;operatorName:string|null;
  grantId:string|null;detail:{reason?:string;requesterCount?:number;renewed?:boolean};occurredAt:string};
type Settings = {revision:number;updatedAt:string|null;requesterIds:string[];rosterExplicit:boolean;accounts:Account[];grants:Grant[];audit:Audit[];
  canEditRoster:boolean;canMarkOperator:boolean;canGrant:boolean};
type Action={kind:"roster";ids:string[];revision:number}|{kind:"mark"|"unmark"|"grant"|"revoke";operator:Account;revision:number};
type Props={csrfToken?:string;refreshCsrfToken?:()=>Promise<string>;language:UserLanguage;mfaEnabled?:boolean};
const base="/api/admin/support-access";
const copy = {
  en:{title:"Support access",description:"Manage who may authorize support, and temporarily enable a named support operator. Operators retain their existing member-level location permissions. No external support service is connected.",requesters:"Authorized requesters",requesterHelp:"At least one enabled personal server administrator or server manager is required. Only a Server Administrator can edit this roster.",defaultRoster:"The oldest eligible server administrator is the default requester until a roster is saved.",chooseRequester:"Choose a requester",add:"Add",remove:"Remove",save:"Save requesters",unavailable:"Account unavailable or no longer eligible",operators:"Named support operators",operatorHelp:"Choose an enabled ordinary personal account with existing member-only access. Its sign-in is allowed only during an active support grant while marked as a support operator.",chooseOperator:"Choose a support operator",mark:"Mark support operator",unmark:"Unmark support operator",noOperators:"No support operators have been marked.",scope:"Existing access scope",location:"Location",permissions:"Permissions",modules:"Module permissions",serverPermissions:"Server permissions",noLocations:"No current location access",noPermissions:"None",member:"Member",authority:"You are authorized to grant and revoke support access.",noAuthority:"You are not on the current authorized requester roster.",active:"Active",expired:"Expired",revoked:"Revoked",inactive:"No active grant",expires:"Expires",created:"Granted",reason:"Reason",grant:"Grant access for seven days",renew:"Renew access for seven days",revoke:"End access now",markConfirm:"Mark this account as a named support operator?",unmarkConfirm:"Return this account to ordinary sign-in?",grantConfirm:"Enable this named operator for seven days?",revokeConfirm:"End this operator’s access immediately?",rosterConfirm:"Save the authorized requester roster?",confirm:"Confirm",cancel:"Cancel",password:"Current password",code:"Authenticator or recovery code",credentials:"Confirm with your current credentials.",reasonHelp:"Describe the support work (optional).",revocationHelp:"Marking, unmarking, granting and revoking end existing sessions and revoke old API keys and outstanding setup invitations. A renewed operator must sign in again.",audit:"Support access audit",emptyAudit:"No changes recorded.",requesters_updated:"Requester roster updated",operator_marked:"Support operator marked",operator_unmarked:"Support operator unmarked",access_granted:"Access granted",access_revoked:"Access revoked",system:"System",formerAccount:"Former account",unknown:"Unknown account",revision:"Revision",loading:"Loading support settings…",reload:"Reload",saving:"Saving…",saved:"Support settings saved.",loadError:"Could not load support settings.",saveError:"Could not save support settings.",denied:"Your current account or session does not have authority for this action.",stale:"Support settings changed. Reload and review before saving.",invalid:"Review the selected accounts and your credentials.",unavailableOperator:"This account no longer meets the support operator requirements."},
  de:{title:"Support-Zugriff",description:"Verwalten Sie die Weisungsbefugten und aktivieren Sie einen benannten Support-Benutzer vorübergehend. Seine vorhandenen Standortberechtigungen auf Mitgliedsebene bleiben bestehen. Es ist kein externer Supportdienst verbunden.",requesters:"Weisungsbefugte",requesterHelp:"Mindestens eine aktive persönliche Person mit Serveradministration oder Serververwaltungsrechten ist erforderlich. Nur Serveradministratoren können die Liste bearbeiten.",defaultRoster:"Bis zum Speichern der Liste ist der älteste berechtigte Serveradministrator weisungsbefugt.",chooseRequester:"Weisungsbefugte Person auswählen",add:"Hinzufügen",remove:"Entfernen",save:"Weisungsbefugte speichern",unavailable:"Konto nicht verfügbar oder nicht mehr berechtigt",operators:"Benannte Support-Benutzer",operatorHelp:"Wählen Sie ein aktives gewöhnliches persönliches Konto mit bestehenden Mitgliedsrechten. Die Anmeldung ist während der Support-Markierung nur bei aktiver Freigabe möglich.",chooseOperator:"Support-Benutzer auswählen",mark:"Support-Benutzer markieren",unmark:"Support-Markierung entfernen",noOperators:"Keine Support-Benutzer markiert.",scope:"Bestehender Zugriffsbereich",location:"Standort",permissions:"Berechtigungen",modules:"Modulberechtigungen",serverPermissions:"Serverberechtigungen",noLocations:"Kein aktueller Standortzugriff",noPermissions:"Keine",member:"Mitglied",authority:"Sie dürfen Support-Zugriff freigeben und beenden.",noAuthority:"Sie sind nicht in der aktuellen Liste der Weisungsbefugten.",active:"Aktiv",expired:"Abgelaufen",revoked:"Beendet",inactive:"Keine aktive Freigabe",expires:"Läuft ab",created:"Freigegeben",reason:"Grund",grant:"Zugriff für sieben Tage freigeben",renew:"Zugriff für sieben Tage erneuern",revoke:"Zugriff jetzt beenden",markConfirm:"Dieses Konto als Support-Benutzer markieren?",unmarkConfirm:"Dieses Konto wieder zur gewöhnlichen Anmeldung zurückführen?",grantConfirm:"Diesen Support-Benutzer für sieben Tage freigeben?",revokeConfirm:"Den Zugriff dieses Benutzers sofort beenden?",rosterConfirm:"Liste der Weisungsbefugten speichern?",confirm:"Bestätigen",cancel:"Abbrechen",password:"Aktuelles Passwort",code:"Authenticator- oder Wiederherstellungscode",credentials:"Bestätigen Sie mit Ihren aktuellen Zugangsdaten.",reasonHelp:"Beschreiben Sie die Support-Aufgabe (optional).",revocationHelp:"Markieren, Entfernen der Markierung, Freigabe und Beenden beenden bestehende Sitzungen und widerrufen alte API-Schlüssel sowie ausstehende Einrichtungseinladungen. Nach einer neuen Freigabe muss sich der Benutzer erneut anmelden.",audit:"Support-Zugriffsprotokoll",emptyAudit:"Keine Änderungen erfasst.",requesters_updated:"Liste der Weisungsbefugten geändert",operator_marked:"Support-Benutzer markiert",operator_unmarked:"Support-Markierung entfernt",access_granted:"Zugriff freigegeben",access_revoked:"Zugriff beendet",system:"System",formerAccount:"Ehemaliges Konto",unknown:"Unbekanntes Konto",revision:"Revision",loading:"Support-Einstellungen werden geladen…",reload:"Neu laden",saving:"Wird gespeichert…",saved:"Support-Einstellungen gespeichert.",loadError:"Die Support-Einstellungen konnten nicht geladen werden.",saveError:"Die Support-Einstellungen konnten nicht gespeichert werden.",denied:"Ihr Konto oder Ihre Sitzung ist für diese Aktion nicht berechtigt.",stale:"Support-Einstellungen wurden geändert. Laden Sie die Einstellungen vor dem Speichern neu.",invalid:"Prüfen Sie die ausgewählten Konten und Ihre Zugangsdaten.",unavailableOperator:"Dieses Konto erfüllt die Support-Benutzeranforderungen nicht mehr."},
  fr:{title:"Accès au support",description:"Gérez les personnes habilitées à autoriser le support et activez temporairement un opérateur de support désigné. Ses droits locaux de membre existants sont conservés. Aucun service de support externe n’est connecté.",requesters:"Personnes habilitées",requesterHelp:"Au moins un administrateur ou gestionnaire personnel actif du serveur est nécessaire. Seul un administrateur du serveur peut modifier cette liste.",defaultRoster:"L’administrateur éligible le plus ancien est habilité par défaut jusqu’à l’enregistrement de la liste.",chooseRequester:"Choisir une personne habilitée",add:"Ajouter",remove:"Retirer",save:"Enregistrer la liste",unavailable:"Compte indisponible ou non éligible",operators:"Opérateurs de support désignés",operatorHelp:"Choisissez un compte personnel ordinaire actif disposant de droits locaux de membre. Tant qu’il est désigné, sa connexion n’est possible que pendant une autorisation active.",chooseOperator:"Choisir un opérateur de support",mark:"Désigner l’opérateur",unmark:"Retirer la désignation",noOperators:"Aucun opérateur désigné.",scope:"Périmètre d’accès existant",location:"Lieu",permissions:"Droits",modules:"Droits des modules",serverPermissions:"Droits du serveur",noLocations:"Aucun accès local actuel",noPermissions:"Aucun",member:"Membre",authority:"Vous pouvez autoriser et révoquer l’accès au support.",noAuthority:"Vous ne figurez pas dans la liste actuelle des personnes habilitées.",active:"Actif",expired:"Expiré",revoked:"Révoqué",inactive:"Aucune autorisation active",expires:"Expire le",created:"Autorisé le",reason:"Motif",grant:"Autoriser pour sept jours",renew:"Renouveler pour sept jours",revoke:"Mettre fin à l’accès",markConfirm:"Désigner ce compte comme opérateur de support ?",unmarkConfirm:"Rétablir la connexion ordinaire de ce compte ?",grantConfirm:"Autoriser cet opérateur pendant sept jours ?",revokeConfirm:"Mettre fin immédiatement à l’accès de cet opérateur ?",rosterConfirm:"Enregistrer les personnes habilitées ?",confirm:"Confirmer",cancel:"Annuler",password:"Mot de passe actuel",code:"Code d’authentification ou de récupération",credentials:"Confirmez avec vos identifiants actuels.",reasonHelp:"Décrivez la tâche de support (facultatif).",revocationHelp:"La désignation, le retrait, l’autorisation et la révocation terminent les sessions existantes et révoquent les anciennes clés API et les invitations en attente. Après autorisation, l’opérateur doit se reconnecter.",audit:"Journal des accès au support",emptyAudit:"Aucune modification enregistrée.",requesters_updated:"Liste des personnes habilitées mise à jour",operator_marked:"Opérateur désigné",operator_unmarked:"Désignation retirée",access_granted:"Accès autorisé",access_revoked:"Accès révoqué",system:"Système",formerAccount:"Ancien compte",unknown:"Compte inconnu",revision:"Version",loading:"Chargement des paramètres de support…",reload:"Recharger",saving:"Enregistrement…",saved:"Paramètres enregistrés.",loadError:"Impossible de charger les paramètres.",saveError:"Impossible d’enregistrer les paramètres.",denied:"Votre compte ou session ne permet pas cette action.",stale:"Les paramètres ont changé. Rechargez-les avant d’enregistrer.",invalid:"Vérifiez les comptes sélectionnés et vos identifiants.",unavailableOperator:"Ce compte ne remplit plus les conditions requises."},
  it:{title:"Accesso al supporto",description:"Gestisci chi può autorizzare il supporto e abilita temporaneamente un operatore designato. L’operatore mantiene i permessi di membro esistenti nelle sedi. Nessun servizio di supporto esterno è collegato.",requesters:"Richiedenti autorizzati",requesterHelp:"È necessario almeno un amministratore o gestore personale attivo del server. Solo un amministratore del server può modificare l’elenco.",defaultRoster:"Il più anziano amministratore idoneo è il richiedente predefinito finché l’elenco non viene salvato.",chooseRequester:"Scegli un richiedente",add:"Aggiungi",remove:"Rimuovi",save:"Salva richiedenti",unavailable:"Account non disponibile o non più idoneo",operators:"Operatori di supporto designati",operatorHelp:"Scegli un account personale ordinario attivo con accesso di membro esistente. Durante la designazione può accedere solo con un’autorizzazione attiva.",chooseOperator:"Scegli un operatore di supporto",mark:"Designa operatore",unmark:"Rimuovi designazione",noOperators:"Nessun operatore designato.",scope:"Ambito di accesso esistente",location:"Sede",permissions:"Permessi",modules:"Permessi moduli",serverPermissions:"Permessi server",noLocations:"Nessun accesso attuale alle sedi",noPermissions:"Nessuno",member:"Membro",authority:"Puoi autorizzare e revocare l’accesso al supporto.",noAuthority:"Non sei nell’elenco attuale dei richiedenti autorizzati.",active:"Attivo",expired:"Scaduto",revoked:"Revocato",inactive:"Nessuna autorizzazione attiva",expires:"Scade il",created:"Autorizzato il",reason:"Motivo",grant:"Autorizza per sette giorni",renew:"Rinnova per sette giorni",revoke:"Termina subito l’accesso",markConfirm:"Designare questo account come operatore di supporto?",unmarkConfirm:"Ripristinare l’accesso ordinario di questo account?",grantConfirm:"Autorizzare questo operatore per sette giorni?",revokeConfirm:"Terminare immediatamente l’accesso di questo operatore?",rosterConfirm:"Salvare l’elenco dei richiedenti autorizzati?",confirm:"Conferma",cancel:"Annulla",password:"Password attuale",code:"Codice autenticatore o recupero",credentials:"Conferma con le tue credenziali attuali.",reasonHelp:"Descrivi l’attività di supporto (facoltativo).",revocationHelp:"Designazione, rimozione, autorizzazione e revoca terminano le sessioni esistenti e revocano le vecchie chiavi API e gli inviti in sospeso. Dopo una nuova autorizzazione l’operatore deve accedere nuovamente.",audit:"Registro accessi supporto",emptyAudit:"Nessuna modifica registrata.",requesters_updated:"Elenco richiedenti aggiornato",operator_marked:"Operatore designato",operator_unmarked:"Designazione rimossa",access_granted:"Accesso autorizzato",access_revoked:"Accesso revocato",system:"Sistema",formerAccount:"Account precedente",unknown:"Account sconosciuto",revision:"Revisione",loading:"Caricamento impostazioni supporto…",reload:"Ricarica",saving:"Salvataggio…",saved:"Impostazioni salvate.",loadError:"Impossibile caricare le impostazioni.",saveError:"Impossibile salvare le impostazioni.",denied:"Il tuo account o la sessione non consente questa azione.",stale:"Le impostazioni sono cambiate. Ricaricale prima di salvare.",invalid:"Verifica gli account selezionati e le tue credenziali.",unavailableOperator:"Questo account non soddisfa più i requisiti di operatore."},
} satisfies Record<UserLanguage,Record<string,string>>;

function Scope({account,language}:{account:Account;language:UserLanguage}){
  const t=copy[language];
  return <details><summary>{t.scope} · {account.locations.length}</summary>
    {account.locations.length?account.locations.map(site=><dl key={site.id}>
      <dt>{t.location}</dt><dd>{site.name} · {site.role==="member"?t.member:site.role}</dd>
      <dt>{t.permissions}</dt><dd>{site.permissions.join(", ")||t.noPermissions}</dd>
      <dt>{t.modules}</dt><dd>{Object.entries(site.modulePermissions).map(([key,value])=>key+": "+value.join(", ")).join("; ")||t.noPermissions}</dd>
    </dl>):<p>{t.noLocations}</p>}
    <p>{t.serverPermissions}: {account.serverPermissions.join(", ")||t.noPermissions}</p>
  </details>;
}

export function SupportAdministrationSettings({csrfToken,refreshCsrfToken,language,mfaEnabled}:Props){
  const t=copy[language];
  const [settings,setSettings]=useState<Settings|null>(null),[draft,setDraft]=useState<string[]>([]);
  const [requester,setRequester]=useState(""),[operator,setOperator]=useState("");
  const [action,setAction]=useState<Action|null>(null),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  const [loadVersion,setLoadVersion]=useState(0),[now,setNow]=useState(Date.now());
  useEffect(()=>{
    const controller=new AbortController();
    void fetch(base,{cache:"no-store",signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error(response.status===403?t.denied:t.loadError);
      return response.json() as Promise<Settings>;
    }).then(next=>{if(!controller.signal.aborted){setSettings(next);setDraft(next.requesterIds);}}).catch(cause=>{
      if(!controller.signal.aborted)setFeedback({text:cause instanceof Error?cause.message:t.loadError,error:true});
    });
    return()=>controller.abort();
  },[loadVersion,t.denied,t.loadError]);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(timer);},[]);
  const accountName=(account:Account)=>account.displayName+" · "+(account.email??account.username);
  const selected=settings?.accounts.find(account=>account.id===operator);
  const currentDraftDiffers=Boolean(settings&&JSON.stringify([...draft].sort())!==JSON.stringify([...settings.requesterIds].sort()));
  function open(next:Action){setFeedback(null);setAction(next);}
  function reload(){setAction(null);setRequester("");setOperator("");setFeedback(null);setLoadVersion(value=>value+1);}
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!action||busy)return;
    const form=event.currentTarget,values=new FormData(form);
    const password=String(values.get("password")??""),code=String(values.get("code")??""),reason=String(values.get("reason")??"");
    if(!password||mfaEnabled&&!code)return;
    setBusy(true);setFeedback(null);
    let path=base,method="PUT";
    const body:Record<string,unknown>={expectedRevision:action.revision,password,...(code?{code}:{})};
    if(action.kind==="roster"){path+="/requesters";body.requesterUserIds=action.ids;}
    else{
      path+="/operators/"+encodeURIComponent(action.operator.id);
      if(action.kind==="mark"||action.kind==="unmark")body.managed=action.kind==="mark";
      else if(action.kind==="grant"){path+="/grants";method="POST";body.reason=reason;}
      else {path+="/revoke";method="POST";}
    }
    try{
      const token=refreshCsrfToken?await refreshCsrfToken():csrfToken;
      const response=await fetch(path,{method,headers:{"content-type":"application/json","x-csrf-token":token??""},body:JSON.stringify(body),cache:"no-store"});
      const result=await response.json();
      if(!response.ok){
        const message=response.status===409?t.stale:response.status===403?t.denied:response.status===400?t.invalid:t.saveError;
        setFeedback({text:language==="en"&&result.error?result.error:message,error:true});
        if(response.status===409){setAction(null);setLoadVersion(value=>value+1);}
        return;
      }
      setSettings(result);setDraft(result.requesterIds);setRequester("");setOperator("");setAction(null);
      setNow(Date.now());setFeedback({text:t.saved,error:false});
    }catch{setFeedback({text:t.saveError,error:true});}
    finally{form.reset();setBusy(false);}
  }
  const prompt=action?.kind==="roster"?t.rosterConfirm:action?.kind==="mark"?t.markConfirm:action?.kind==="unmark"?t.unmarkConfirm:action?.kind==="grant"?t.grantConfirm:t.revokeConfirm;
  return <section className="support-administration" aria-label={t.title}>
    <header><h3>{t.title}</h3><p>{t.description}</p></header>
    {feedback&&<p className={feedback.error?"user-access-feedback user-access-feedback-error":"user-access-feedback"} role={feedback.error?"alert":"status"}>{feedback.text}</p>}
    {!settings?<><p>{t.loading}</p><button type="button" onClick={reload}>{t.reload}</button></>:<>
      <div className="support-revision"><small>{t.revision} {settings.revision}{settings.updatedAt&&" · "+new Date(settings.updatedAt).toLocaleString(language)}</small><button type="button" disabled={busy} onClick={reload}>{t.reload}</button></div>
      <section aria-label={t.requesters}>
        <h4>{t.requesters}</h4><p>{t.requesterHelp}</p>{!settings.rosterExplicit&&<p>{t.defaultRoster}</p>}
        <ul>{draft.map(id=>{const account=settings.accounts.find(row=>row.id===id);return <li key={id}>
          <div><strong>{account?accountName(account):t.unknown}</strong>{!account?.requesterEligible&&<small>{t.unavailable}</small>}</div>
          {settings.canEditRoster&&<button type="button" disabled={draft.length<=1||busy} onClick={()=>setDraft(ids=>ids.filter(value=>value!==id))}>{t.remove}</button>}
        </li>})}</ul>
        {settings.canEditRoster&&<><div className="support-picker"><label>{t.chooseRequester}<select value={requester} onChange={event=>setRequester(event.target.value)}>
          <option value="">—</option>{settings.accounts.filter(account=>account.requesterEligible&&!draft.includes(account.id)).map(account=><option key={account.id} value={account.id}>{accountName(account)}</option>)}
        </select></label><button type="button" disabled={!requester||busy} onClick={()=>{setDraft(ids=>[...ids,requester]);setRequester("");}}>{t.add}</button></div>
        <button type="button" disabled={busy||!draft.length||(!currentDraftDiffers&&settings.rosterExplicit)} onClick={()=>open({kind:"roster",ids:draft,revision:settings.revision})}>{t.save}</button></>}
      </section>
      <section aria-label={t.operators}>
        <h4>{t.operators}</h4><p>{t.operatorHelp}</p><p>{settings.canGrant?t.authority:t.noAuthority}</p>
        {settings.canMarkOperator&&<><div className="support-picker"><label>{t.chooseOperator}<select value={operator} onChange={event=>setOperator(event.target.value)}>
          <option value="">—</option>{settings.accounts.filter(account=>account.operatorEligible&&!account.managed).map(account=><option key={account.id} value={account.id}>{accountName(account)}</option>)}
        </select></label><button type="button" disabled={!selected||busy} onClick={()=>selected&&open({kind:"mark",operator:selected,revision:settings.revision})}>{t.mark}</button></div>{selected&&<Scope account={selected} language={language}/>}</>}
        {!settings.accounts.some(account=>account.managed)&&<p>{t.noOperators}</p>}
        {settings.accounts.filter(account=>account.managed).map(account=>{
          const grant=settings.grants.find(row=>row.operatorId===account.id);
          const active=Boolean(grant?.active&&Date.parse(grant.expiresAt)>now);
          return <article className="support-operator" key={account.id}>
            <div><strong>{accountName(account)}</strong> <span className={active?"support-active":""}>{active?t.active:grant?.revokedAt?t.revoked:grant?t.expired:t.inactive}</span></div>
            {!account.operatorEligible&&<p role="status">{t.unavailableOperator}</p>}
            {grant&&<dl><dt>{t.created}</dt><dd>{new Date(grant.createdAt).toLocaleString(language)} · {grant.grantedBy??t.formerAccount}</dd>
              <dt>{t.expires}</dt><dd>{new Date(grant.expiresAt).toLocaleString(language)}</dd>{grant.reason&&<><dt>{t.reason}</dt><dd>{grant.reason}</dd></>}</dl>}
            <Scope account={account} language={language}/>
            <div className="support-actions">{settings.canGrant&&<><button type="button" disabled={!account.operatorEligible||busy} onClick={()=>open({kind:"grant",operator:account,revision:settings.revision})}>{active?t.renew:t.grant}</button>
              <button type="button" disabled={!active||busy} onClick={()=>open({kind:"revoke",operator:account,revision:settings.revision})}>{t.revoke}</button></>}
              {settings.canMarkOperator&&<button type="button" disabled={busy} onClick={()=>open({kind:"unmark",operator:account,revision:settings.revision})}>{t.unmark}</button>}</div>
          </article>;
        })}
      </section>
      {action&&<form className="support-confirm" onSubmit={submit} key={action.kind+(action.kind==="roster"?"":action.operator.id)}>
        <h4>{prompt}</h4>{action.kind!=="roster"&&<p>{accountName(action.operator)}</p>}<p>{t.credentials}</p>
        {action.kind==="grant"&&<label>{t.reasonHelp}<textarea name="reason" maxLength={1000} rows={3}/></label>}
        {action.kind!=="roster"&&<p>{t.revocationHelp}</p>}
        <label>{t.password}<input name="password" type="password" autoComplete="current-password" required maxLength={512}/></label>
        <label>{t.code}<input name="code" autoComplete="one-time-code" required={Boolean(mfaEnabled)} maxLength={64}/></label>
        <div className="support-actions"><button type="submit" disabled={busy}>{busy?t.saving:t.confirm}</button><button type="button" disabled={busy} onClick={()=>setAction(null)}>{t.cancel}</button></div>
      </form>}
      <section aria-label={t.audit}><h4>{t.audit}</h4>{settings.audit.length?<ul>{settings.audit.map(row=><li key={row.id}>
        <div><strong>{t[row.action as keyof typeof t]??row.action}</strong>{row.operatorId&&" · "+(row.operatorName??t.formerAccount)}
          <small>{new Date(row.occurredAt).toLocaleString(language)} · {row.actorId?row.actorName??t.formerAccount:t.system} · {t.revision} {row.revision}</small>
          {row.detail.reason&&<small>{t.reason}: {row.detail.reason}</small>}</div>
      </li>)}</ul>:<p>{t.emptyAudit}</p>}</section>
    </>}
  </section>;
}
