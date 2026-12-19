import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { captureManualConsent, consentCivilDate, readPrivacyConsentPolicy, recordPrivacyConsent, type PrivacyConsentEvidence, type PrivacyConsentExternalEvidence, type PrivacyConsentMetadata } from "../../privacy-consent.js";

type Db=Pick<PoolClient,"query">;
type ObjectRow=Record<string,unknown>;
const numericId=/^[1-9]\d{0,15}$/;
function object(value:unknown):ObjectRow {return value&&typeof value==="object"&&!Array.isArray(value)?value as ObjectRow:{};}
function id(value:unknown):string|null {
  if(typeof value==="number"&&Number.isSafeInteger(value)&&value>0)return String(value);
  if(typeof value==="string"&&numericId.test(value))return value;
  return null;
}
function label(value:unknown):string|null {
  if(typeof value!=="string")return null;
  const text=value.trim();
  return text&&text.length<=120&&!/[\x00-\x1f\x7f-\x9f\p{Cs}]/u.test(text)?text:null;
}
function date(value:unknown):string|null {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.0+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value))return null;
  const day=value.slice(0,10),parsed=new Date(day+"T00:00:00.000Z");
  return !day.startsWith("0000-")&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===day?day:null;
}

export function enrichChurchToolsPrivacyConsentProfile(profile:ObjectRow,masterdata:unknown):ObjectRow {
  const payload=object(masterdata),root=object(payload.data??payload);
  function findLabel(collection:unknown,requested:string|null) {
    if(!requested)return null;
    const items=Array.isArray(collection)?collection:Object.entries(object(collection)).map(([key,value])=>({...object(value),id:object(value).id??key}));
    for(const item of items){
      const row=object(item);
      if(id(row.id)===requested)return label(row.name)??label(row.label)??label(row.bezeichnung);
    }
    return null;
  }
  const methodId=id(profile.privacyPolicyAgreementTypeId),whoId=id(profile.privacyPolicyAgreementWhoId);
  const method=findLabel(root.privacyPolicyAgreementTypes??root.privacyPolicyAgreementType??root.privacy_policy_agreement_type,methodId);
  const who=findLabel(root.privacyPolicyAgreementWhos??root.privacyPolicyAgreementWho??root.privacy_policy_agreement_who,whoId);
  return {...profile,
    ...(!profile.privacyPolicyAgreementType&&method?{privacyPolicyAgreementType:method}:{}),
    ...(!profile.privacyPolicyAgreementWho&&who?{privacyPolicyAgreementWho:who}:{}),
  };
}

export function churchToolsPrivacyConsentObservation(profile:unknown,instanceUrl:string,sourcePersonId:string) {
  if(!numericId.test(sourcePersonId))return null;
  const person=object(profile);
  const acceptedOn=date(person.privacyPolicyAgreementDate);
  if(!acceptedOn)return null;
  let instanceOrigin:string;
  try{
    const url=new URL(instanceUrl);
    if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.origin.length>512)return null;
    instanceOrigin=url.origin;
  }catch{return null;}
  const type=object(person.privacyPolicyAgreementType),who=object(person.privacyPolicyAgreementWho);
  const methodId=id(person.privacyPolicyAgreementTypeId)??id(type.id);
  const grantorId=id(person.privacyPolicyAgreementWhoId)??id(who.id);
  const explicitMethod=label(person.privacyPolicyAgreementType)??label(type.name)??label(type.label);
  const explicitWho=label(person.privacyPolicyAgreementWho)??label(who.name)??label(who.label);
  const recognized=explicitWho?.toLowerCase().replace(/[.!]$/,"")??"";
  const self=["self","person themselves","person gave consent","the person gave consent themselves","selbst","person selbst","person hat selbst eingewilligt","eigene einwilligung"];
  const parents=["parents","parent","guardian","the parents have given consent","eltern","elternteil","erziehungsberechtigte","die eltern haben eingewilligt"];
  const grantor=self.includes(recognized)?"self":parents.includes(recognized)?"guardian":"unspecified";
  const methodCode=methodId?`churchtools-${methodId}`:explicitMethod?`churchtools-label-${createHash("sha256").update(explicitMethod.toLowerCase(),"utf8").digest("hex").slice(0,16)}`:"churchtools-unknown";
  const metadata:PrivacyConsentMetadata={methodCode,methodLabel:explicitMethod??(methodId?`ChurchTools method ID ${methodId}`:"Unspecified ChurchTools method"),grantor};
  const external:PrivacyConsentExternalEvidence={system:"churchtools",instanceOrigin,sourcePersonId,methodId,grantorId,grantorLabel:explicitWho};
  return {acceptedOn,metadata,external};
}

/** A reviewed migration can carry an explicitly recorded source date. A
 * missing source field or an earlier/corrected date never overrides local
 * consent, a withdrawal, or an independently accepted declaration. */
export async function importChurchToolsPrivacyConsent(db:Db,input:{
  departmentId:string;contactId:string;sourcePersonId:string;instanceUrl:string;sourceProfile:unknown;actorUserId:string|null;
}) {
  const observed=churchToolsPrivacyConsentObservation(input.sourceProfile,input.instanceUrl,input.sourcePersonId);
  if(!observed)return false;
  const today=await consentCivilDate(db,input.departmentId);
  if(observed.acceptedOn>today)return false;
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('privacy-consent:' || $1::text || ':' || $2::text,0))",[input.departmentId,input.contactId]);
  const {rows:[previous]}=await db.query<{status:string;source:string;evidence:PrivacyConsentEvidence}>(
    `SELECT consent.status,consent.source,consent.evidence FROM privacy_consent_records consent
      WHERE consent.department_id=$1 AND (consent.contact_id=$2 OR consent.user_id IN (
        SELECT member.user_id FROM department_memberships member WHERE member.department_id=$1 AND member.contact_id=$2))
      ORDER BY consent.recorded_at DESC,consent.id DESC LIMIT 1`,[input.departmentId,input.contactId]);
  if(previous){
    const old=previous.evidence;
    if(previous.status!=="granted"||previous.source!=="churchtools-import"||
        old.external?.instanceOrigin!==observed.external.instanceOrigin||old.external.sourcePersonId!==observed.external.sourcePersonId||
        old.acceptedOn>observed.acceptedOn)return false;
    if(old.acceptedOn===observed.acceptedOn&&old.methodCode===observed.metadata.methodCode&&old.methodLabel===observed.metadata.methodLabel&&old.grantor===observed.metadata.grantor
        &&old.external.methodId===observed.external.methodId&&old.external.grantorId===observed.external.grantorId&&old.external.grantorLabel===observed.external.grantorLabel)return false;
  }
  const policy=await readPrivacyConsentPolicy(db,input.departmentId);
  const evidence={...captureManualConsent({...policy,revision:0},observed.acceptedOn,today,observed.metadata),external:observed.external};
  await recordPrivacyConsent(db,{departmentId:input.departmentId,contactId:input.contactId,source:"churchtools-import",actorUserId:input.actorUserId,evidence});
  return true;
}
