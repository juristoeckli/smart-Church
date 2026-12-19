import { useEffect, useState } from "react";
import { PinMap } from "../../GroupDirectoryMap";
import { postalAddressFields, type PostalAddress } from "./postal-address";

export type LocationPin = { mapLatitude?: number|null; mapLongitude?: number|null };
type Entry = LocationPin & {id:string; firstName:string; lastName:string; archivedAt?:string|null};
export type Proximity = {nearPostalCode?:string; nearContactId?:string; radiusKm?:number};
export const noProximity: Proximity = {};

export function appendProximity(params:URLSearchParams, filter:Proximity) {
  for (const [key,value] of Object.entries(filter)) if (value != null) params.set(key,String(value));
}

export function profilePin(form:FormData, person:LocationPin & {postalAddress?:PostalAddress}) {
  const latitude = String(form.get("mapLatitude")??"").trim();
  const longitude = String(form.get("mapLongitude")??"").trim();
  if (!!latitude !== !!longitude) throw new Error("Enter both coordinates or clear both.");
  const mapLatitude = latitude ? Number(latitude) : null;
  const mapLongitude = longitude ? Number(longitude) : null;
  if (mapLatitude === (person.mapLatitude??null) && mapLongitude === (person.mapLongitude??null)) return {};
  if (latitude && postalAddressFields.some(({key})=> String(form.get(key)??"").trim() !== (person.postalAddress?.[key]??"")))
    throw new Error("Save the address first, then add the new pin.");
  return {mapLatitude,mapLongitude};
}

export function PinEditor({person}:{person:LocationPin}) {
  return <fieldset><legend>Private map pin</legend>
    <p>Saving a changed address clears the old pin. Leave both fields blank to remove a pin.</p>
    <label>Latitude<input type="number" name="mapLatitude" min={-90} max={90} step="any" defaultValue={person.mapLatitude??""}/></label>
    <label>Longitude<input type="number" name="mapLongitude" min={-180} max={180} step="any" defaultValue={person.mapLongitude??""}/></label>
  </fieldset>;
}

export function ProximityFilter({people,value,apply}:{people:Entry[];value:Proximity;apply:(value:Proximity)=>void}) {
  const [origin,setOrigin]=useState(value.nearContactId??"");
  const candidates=people.filter(p=>!p.archivedAt && p.mapLatitude!=null && p.mapLongitude!=null);
  return <details open={!!value.radiusKm}>
    <summary>{value.radiusKm ? "Within "+value.radiusKm+" km of "+(value.nearPostalCode || "a person") : "Search nearby"}</summary>
    <form className="module-toolbar" onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      apply({radiusKm:Number(data.get("radiusKm")),...(origin?{nearContactId:origin}:{nearPostalCode:String(data.get("postalCode")).trim()})});
    }}>
      <label>Search from<select value={origin} onChange={e=>setOrigin(e.target.value)}>
        <option value="">Postal code</option>
        {origin&&!candidates.some(p=>p.id===origin)&&<option value={origin}>Selected person</option>}
        {candidates.map(p=><option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
      </select></label>
      {!origin&&<label>Postal code<input name="postalCode" defaultValue={value.nearPostalCode} maxLength={24} required pattern=".*\S.*"/></label>}
      <label>Radius (km)<input type="number" name="radiusKm" defaultValue={value.radiusKm??10} min="0.1" max="20000" step="any" required/></label>
      <button>Find nearby</button>
      {value.radiusKm&&<button type="button" onClick={()=>apply(noProximity)}>Clear radius</button>}
    </form>
    <p>Choose a pinned person on this page or use the approximate center of active pins sharing a postal code. Only people with pins can match.</p>
  </details>;
}

export function PeopleMap({people,request,openPerson,directoryUrl,total}:{
  people:Entry[];
  request:<T>(url:string, options?:RequestInit)=>Promise<T>;
  openPerson:(id:string,signal:AbortSignal)=>Promise<void>;
  directoryUrl:string;
  total:number;
}) {
  const [visible,setVisible]=useState(false);
  const [allowed,setAllowed]=useState(false);
  const [all,setAll]=useState(false);
  const [pins,setPins]=useState<Entry[]|null>(null);
  const [error,setError]=useState("");
  const [session,setSession]=useState<AbortController|null>(null);
  useEffect(()=>{
    if (!visible) return;
    const controller=new AbortController();
    const {signal}=controller;
    setSession(controller);
    void request<{allowExternalTiles:boolean}>("/api/people-records/map-policy",{signal})
      .then(result=>{if (!signal.aborted) setAllowed(result.allowExternalTiles===true);})
      .catch(()=>{if (!signal.aborted) setAllowed(false);});
    return ()=>controller.abort();
  },[visible,request]);
  useEffect(()=>{
    if (!visible || !all) return;
    const controller=new AbortController();
    const {signal}=controller;
    async function loadPins(){
      const params=new URLSearchParams(directoryUrl.split("?")[1]);
      params.delete("includeStatistics");
      params.set("mapOnly","true");
      params.set("pageSize","500");
      const matches=new Map<string,Entry>();
      for(let page=1;page<=Math.ceil(total/500);page++){
        params.set("page",String(page));
        const batch=await request<Entry[]>("/api/people-records/directory?"+params,{signal});
        if(signal.aborted)return;
        batch.forEach(person=>matches.set(person.id,person));
        if(batch.length<500)break;
      }
      setPins([...matches.values()]);
    }
    void loadPins().catch(()=>{
      if(!signal.aborted){setError("Could not load all pins. Showing loaded people only.");setAll(false);}
    });
    return ()=>controller.abort();
  },[all,visible,directoryUrl,total,request]);
  const entries=all&&pins?pins:people;
  return <details onToggle={event=>{
    setVisible(event.currentTarget.open);
    setAllowed(false);setAll(false);setPins(null);setError("");
  }}>
    <summary>{all&&pins?"Map of matching people":"Map of loaded people"} ({entries.filter(p=>p.mapLatitude!=null&&p.mapLongitude!=null).length} pins)</summary>
    {visible&&total>people.length&&<button type="button" className="button button-secondary"
      onClick={()=>{setAll(!all);setPins(null);setError("");}}>
      {all?(pins?"Show loaded people only":"Cancel loading pins"):"Load pins from all matching pages"}
    </button>}
    {error&&<p role="alert">{error}</p>}
    {all&&!pins&&<p role="status">Loading matching pins...</p>}
    {visible&&session&&<PinMap people allowTiles={allowed} onGroup={item=>{
      void openPerson(item.id,session.signal).catch(()=>{if(!session.signal.aborted)setError("Could not open this person.");});
    }} groups={entries.map(p=>({id:p.id,name:p.firstName+" "+p.lastName,meetingPin:p.mapLatitude!=null&&p.mapLongitude!=null?{latitude:p.mapLatitude,longitude:p.mapLongitude}:null}))}/>}
  </details>;
}
