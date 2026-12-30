import React from "react";
import { servicePlanSongPatch } from "../../src/WorshipArrangementDuration";
import { createRoot } from "react-dom/client";
import { servicePlanLinkFromHash } from "../../src/service-plan-link";
import { ArrangementRepair } from "../../src/ArrangementRepair";
import { ArrangementImpact, PlanArrangementPicker, PlanSongPicker } from "../../src/WorshipPlanning";

const song = { id: "song", title: "Fixture", active: true, defaultArrangementId: "band", arrangements: [
  { id: "band", name: "Band", active: true, durationSeconds: 181, key: "C", bpm: 90, chartUrl: "https://example.org/chart", audioUrl: "http://example.org/unsafe" },
  { id: "old", name: "Old", active: false, chartUrl: "https://example.org/old" },
] };
const root = createRoot(document.getElementById("root"));
let saved;
const render = async item => {
  saved = item;
  root.render(<PlanArrangementPicker item={item} song={song} onChange={patch => void render({ ...item, ...patch })} />);
  await new Promise(resolve => setTimeout(resolve, 70));
};
async function check() {
  const catalog = [song, { ...song, id: "other", authors: "Lee Example", ccliNumber: "12345" },
    { ...song, id: "archived", title: "Archived entry", active: false }];
  let chosen;
  const pick = async item => {
    root.render(<PlanSongPicker item={item} songs={catalog} onChoose={choice => { chosen = choice; }} />);
    await new Promise(resolve => setTimeout(resolve, 70));
    return document.querySelector("select");
  };
  const choices = await pick({songId: "song"});
  const input = document.querySelector("input[type=search]");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "lee 12345 90 BPM");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (choices.value !== "song" || !choices.selectedOptions[0].disabled || choices.options.length !== 3 ||
      !choices.options[2].textContent.includes("Lee Example · CCLI #12345") || chosen) throw Error("Song filter changed link");
  choices.value = "other";
  choices.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (chosen?.id !== "other" || input.value) throw Error("Duplicate song selection");
  if (!(await pick({songId:"missing"})).selectedOptions[0].disabled) throw Error("Missing song hidden");
  const hidden = await pick({songId:"song",songRestricted:true});
  if (!hidden.disabled || hidden.textContent.includes("Fixture") || document.querySelector("input")) throw Error("Restricted song visible");
  const linkedCue = { title: "Closing reprise", songId: song.id, durationMinutes: 7 };
  const replacement = { ...song, id: "replacement", title: "Another song" };
  if (servicePlanSongPatch({ ...linkedCue, title: song.title }, replacement, "band", song).title !== replacement.title)
    throw Error("Catalog title failed to follow replacement");
  let changed;
  root.render(<PlanSongPicker item={linkedCue} songs={[song, replacement]} onChoose={(choice, id, keep) => {
    changed = { ...linkedCue, ...servicePlanSongPatch(linkedCue, choice, id, song, keep) };
  }} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  const changeSong = document.querySelector("select");
  document.querySelector("input[type=checkbox]").click();
  await new Promise(resolve => setTimeout(resolve, 70));
  changeSong.value = "replacement";
  changeSong.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (changed.songId !== "replacement" || changed.title !== "Closing reprise" || changed.durationMinutes !== 7 ||
      document.querySelector("input[type=checkbox]").checked) throw Error("Replacement lost cue settings");
  const versions = { ...song, timeSignature: "6/8", arrangements: [...song.arrangements,
    { id: "short", active: true, name: "Short", durationSeconds: 119, key: "D", bpm: 110, timeSignature: "4/4" }] };
  let patch;
  root.render(<PlanSongPicker item={{}} songs={[versions]} onChoose={(choice, id) => {
    patch = servicePlanSongPatch({ durationMinutes: 5 }, choice, id);
  }} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  const search = document.querySelector("input[type=search]");
  const findVersion = async text => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, text);
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 70));
  };
  await findVersion("Short 90 BPM");
  if (document.querySelector("select").options.length !== 1) throw Error("Combined terms from different versions");
  await findVersion("fixture short 110 4/4");
  const picker = document.querySelector("select");
  if (picker.options.length !== 2 || !picker.options[1].textContent.includes("Short · D · 110 BPM")) throw Error("Alternate song lookup");
  picker.selectedIndex = 1;
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (patch?.songId !== "song" || patch.arrangementId !== "short" || patch.durationMinutes !== 2)
    throw Error("Alternate arrangement timing");
  root.render(<PlanSongPicker item={patch} songs={[versions]} onChoose={(choice, id) => {
    patch = servicePlanSongPatch(patch, choice, id);
  }} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  if (!picker.selectedOptions[0].textContent.includes("Short · D")) throw Error("Alternate selection lost");
  picker.value = "song";
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  if (patch.arrangementId !== "band" || patch.durationMinutes !== 4) throw Error("Cannot restore default arrangement");
  if (servicePlanSongPatch({ durationMinutes: 0 }, versions, "short").durationMinutes !== undefined)
    throw Error("Reprise changed duration");
  root.render(<PlanArrangementPicker item={{ durationMinutes: 5, arrangementId: "short" }} song={versions}
    onChange={() => { throw Error("Preview changed the plan"); }} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  const labels = [...document.querySelector("select").options].map(option => option.textContent);
  if (labels.length !== 3 || !labels.slice(0, 2).every(label =>
      ["Band", "C", "90 BPM", "6/8", "3:01", "5 → 4 min"].every(value => label.includes(value))) ||
      !labels[2].includes("Short · D · 110 BPM · 4/4") || labels[2].includes("→")) throw Error("Arrangement comparison " + labels);
  await render({ ...linkedCue, arrangementUnavailable: true });
  const keepTime = document.querySelector("input[type=checkbox]");
  keepTime.click();
  await new Promise(resolve => setTimeout(resolve, 70));
  const changeVersion = document.querySelector("select");
  if (changeVersion.textContent.includes("→")) throw Error("Incorrect timing preview");
  changeVersion.value = "band";
  changeVersion.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (saved.durationMinutes !== 7 || saved.arrangementId !== "band" || keepTime.checked) throw Error("Timing not retained");
  for (const item of [{ arrangementId: "missing" }, { arrangementId: "old" }, { arrangementUnavailable: true }]) {
    await render(item);
    const select = document.querySelector("select");
    if (!select.selectedOptions[0]?.disabled || document.querySelector("a") ||
        document.querySelector("small").innerText.includes("Band")) throw Error("Unexpected fallback");
  }
  const select = document.querySelector("select");
  select.value = "";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (!document.querySelector("small").innerText.includes("90 BPM") || document.querySelectorAll("a").length !== 1 ||
      document.querySelector("a").href !== song.arrangements[0].chartUrl || select.querySelector("[value=unavailable]"))
    throw Error("Incorrect default selection");
  root.render(<PlanArrangementPicker item={{ songId: "missing" }} onChange={() => {}} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  if (!document.querySelector("select")?.disabled || document.querySelector("a")) throw Error("Missing catalog song");
  if (saved.durationMinutes !== 4 || saved.arrangementId != null) throw Error("Wrong default timing");
  await render({ arrangementUnavailable: true, durationMinutes: 0 });
  const medley = document.querySelector("select");
  if (medley.textContent.includes("→")) throw Error("Reprise duration would change");
  medley.value = "";
  medley.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (saved.durationMinutes !== 0) throw Error("Shared song slot changed");
  await render({ songRestricted: true });
  if (document.querySelector(".template-arrangement")) throw Error("Restricted arrangement exposed");
  const plan = [
    { songId: "song", title: "First", arrangementUnavailable: true, durationMinutes: 0, notes: "Preserve", agendaItemId: "one" },
    { songId: "song", title: "Second", arrangementId: "old", durationMinutes: 7 },
    { songId: "song", title: "Repeat", arrangementId: "old", durationMinutes: 2 },
    { songId: "song", title: "Third", arrangementId: "gone" },
    { songId: "song", title: "Restricted", songRestricted: true, arrangementUnavailable: true },
    { songId: "song", title: "Default" }, { songId: "missing", title: "Unknown" },
  ];
  let applied;
  const review = async items => {
    root.render(<ArrangementRepair plan={items} songs={[song]} onApply={next => { applied = next; }} />);
    await new Promise(resolve => setTimeout(resolve, 60));
  };
  await review(plan);
  document.querySelector("summary").click();
  const panel = document.querySelector(".arrangement-repair");
  if (panel.querySelectorAll("select").length !== 4 || panel.textContent.includes("Restricted") ||
      panel.textContent.includes("Default") || !panel.textContent.includes("Unknown")) throw Error("Invalid repair scope");
  async function choose(index) {
    const field = panel.querySelectorAll("select")[index];
    field.value = "band";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  await choose(0);
  await review([...plan]);
  if (!panel.querySelector("button").disabled) throw Error("Stale selection carried over");
  await choose(0);
  await choose(1);
  if (panel.querySelectorAll("button").length !== 2) throw Error("Missing repeat action");
  panel.querySelector("button").click();
  await new Promise(resolve => setTimeout(resolve, 40));
  if (applied || panel.querySelectorAll("select")[2].value !== "band" || panel.querySelectorAll("select")[3].value)
    throw Error("Repeat changed the wrong rows");
  panel.querySelector("[data-apply-repairs]").click();
  if (applied[0].arrangementId !== "band" || applied[0].arrangementUnavailable || applied[0].durationMinutes !== 0 ||
      applied[0].notes !== "Preserve" || applied[0].agendaItemId !== "one" || applied[1].arrangementId !== "band" ||
      applied[1].durationMinutes !== 7 || applied[2].durationMinutes !== 2 || applied[2].arrangementId !== "band" ||
      applied.slice(3).some((item, index) => item !== plan[index + 3]))
    throw Error("Incorrect repair");
  const cue = {title:"Song",songId:"song"};
  const sample = (id, fields) => ({id,title:id,eventDate:"2027-01-03",timePlan:[{...cue,...fields}]});
  const upcoming = [sample("Uses default",{}),sample("Explicit",{arrangementId:"band"}),
    sample("Protected",{songRestricted:true}),sample("Unavailable",{arrangementUnavailable:true}),
    {...sample("Cancelled",{}),cancelledAt:"2027-01-01"}, {...sample("Historical",{}),eventDate:"2026-12-25"}];
  const preview = async (patch, defaults = {}) => {
    root.render(<ArrangementImpact today="2027-01-01" song={song} events={upcoming}
      plans={[{id:"p",name:"Sunday template",active:true,items:[cue,{...cue,arrangementId:"band"}]}]}
      draft={{...defaults,arrangements:[{...song.arrangements[0],isDefault:true,...patch}]}} />);
    await new Promise(resolve=>setTimeout(resolve,60));
    return document.querySelector(".arrangement-impact")?.innerText;
  };
  if (await preview({}, {defaultKey:"E",bpm:144})) throw Error("Overridden defaults changed a pinned key or tempo");
  if (!(await preview({}, {timeSignature:"3/4"}))?.includes("3/4")) throw Error("Inherited meter missing");
  if (await preview({durationText:"03:01"})) throw Error("Unchanged duration flagged");
  const impact = await preview({durationText:"3:15",timeSignature:"6/8",bpm:110,key:"D"});
  if (!impact?.includes("Upcoming services affected · 2") || !impact.includes("Uses default") ||
      !impact.includes("Explicit") || !impact.includes("Sunday template") || !impact.includes("#2") ||
      !impact.includes("Band · C · 90 BPM · 3:01 → Band · D · 110 BPM · 6/8 · 3:15") ||
      /Protected|Unavailable|Cancelled|Historical/.test(impact)) throw Error("Bad arrangement impact " + impact);
  const standalone = {...song,defaultKey:"C",bpm:80,timeSignature:"4/4",defaultArrangementId:null,arrangements:[]};
  const standalonePreview = async arrangements => {
    root.render(<ArrangementImpact today="2027-01-01" song={standalone} events={upcoming}
      plans={[{id:"p",name:"Sunday template",active:true,items:[cue,{...cue,arrangementId:"band"}]}]}
      draft={{...standalone,defaultKey:"G",arrangements}} />);
    await new Promise(resolve=>setTimeout(resolve,60));
    return document.querySelector(".arrangement-impact")?.innerText ?? "";
  };
  const direct = await standalonePreview([]);
  if (!direct.includes("Song defaults · C · 80 BPM · 4/4 → G · 80 BPM · 4/4") ||
      !direct.includes("Uses default") || !direct.includes("Sunday template") || /Explicit|#2|Unavailable/.test(direct))
    throw Error("Incorrect direct song impact " + direct);
  const first = await standalonePreview([{name:"First arrangement",bpm:115}]);
  if (!first.includes("First arrangement · G · 115 BPM · 4/4") || !first.includes("Uses default"))
    throw Error("First arrangement missing " + first);
  root.render(<ArrangementImpact today="2027-01-01" song={{...song,defaultKey:"G",bpm:80}} events={upcoming}
    plans={[]} draft={{defaultKey:"G",bpm:80,arrangements:[]}} />);
  await new Promise(resolve=>setTimeout(resolve,60));
  const removed = document.querySelector(".arrangement-impact")?.innerText ?? "";
  if (!removed.includes("Band · C · 90 BPM · 3:01 → G · 80 BPM") || !removed.includes("Removed arrangement") ||
      !removed.includes("Explicit") || !removed.includes("Uses default")) throw Error("Last arrangement removal " + removed);
  const other = {id:"other",active:true,defaultArrangementId:"piano",arrangements:[
    {id:"piano",active:true,name:"Piano",durationSeconds:120}]};
  const shared = {...sample("Medley",{}),timePlan:[
    {title:"Intro",songId:"other",durationMinutes:5},
    {...cue,title:"Verse",durationMinutes:0},
    {...cue,title:"Reprise",durationMinutes:4,arrangementId:"band"},
    {...cue,title:"Hidden",durationMinutes:0,songRestricted:true},
    {title:"Unrelated",songId:"other",durationMinutes:1}]};
  root.render(<ArrangementImpact today="2027-01-01" catalog={[other,song]} song={song} events={[shared]}
    plans={[]} draft={{arrangements:[{...song.arrangements[0],isDefault:true,durationText:"3:15"}]}} />);
  await new Promise(resolve=>setTimeout(resolve,60));
  const sharedText = document.querySelector(".arrangement-impact")?.innerText ?? "";
  if (!sharedText.includes("#2 · Verse") || !sharedText.includes("#3 · Reprise") ||
      !sharedText.includes("#1 · Over scheduled time by at least 0:15") ||
      (sharedText.match(/Over scheduled time/g) ?? []).length !== 1 || /Hidden|Unrelated/.test(sharedText))
    throw Error("Incorrect shared slot impact " + sharedText);
  root.render(<ArrangementImpact today="2027-01-01" catalog={[other,song]} song={song} events={[]}
    plans={[{id:"active",active:true,name:"Shared service",items:shared.timePlan},
      {id:"disabled",active:false,name:"Archived",items:shared.timePlan}]}
    draft={{arrangements:[{...song.arrangements[0],isDefault:true,durationText:"3:15"}]}} />);
  await new Promise(resolve=>setTimeout(resolve,60));
  const template = document.querySelector(".arrangement-impact details")?.innerText ?? "";
  if (!template.includes("Shared service") || !template.includes("#1 · Over scheduled time by at least 0:15 · Minimum slot 6 min") ||
      (template.match(/Minimum slot/g) ?? []).length !== 1 || /Archived|Hidden|Unrelated/.test(template))
    throw Error("Incorrect template overrun " + template);
  const dept = "11111111-1111-4111-8111-111111111111";
  const eventId = "22222222-2222-4222-8222-222222222222";
  const cueId = "33333333-3333-4333-8333-333333333333";
  const duplicate = "44444444-4444-4444-8444-444444444444";
  const linked = {...shared,id:eventId,timePlan:[cue,{...cue,agendaItemId:cueId},
    {...cue,agendaItemId:duplicate},{...cue,agendaItemId:duplicate},{...cue,agendaItemId:"unstable"},
    {...cue,agendaItemId:dept,songRestricted:true}]};
  root.render(<ArrangementImpact departmentId={dept} today="2027-01-01" song={song} events={[linked]}
    plans={[]} draft={{arrangements:[{...song.arrangements[0],isDefault:true,bpm:100}]}} />);
  await new Promise(resolve=>setTimeout(resolve,60));
  const links = [...document.querySelectorAll(".arrangement-impact a")];
  const target = "#services-events/" + dept + "/" + eventId;
  if (links.length !== 2 || links[0].hash !== target || links[1].hash !== target + "/cue/" + cueId ||
      links.some(link => link.target !== "_blank" || !link.relList.contains("noopener") || link.search))
    throw Error("Wrong saved cue links " + links.map(link=>link.hash));
  const destination = servicePlanLinkFromHash(links[1].hash);
  if (destination?.departmentId !== dept || destination.eventId !== eventId || destination.linkedCueId !== cueId)
    throw Error("Saved cue cannot be resolved by Services & Events");
  document.body.textContent = "PASS template arrangement";
}
check().catch(error => { document.body.textContent = String(error); });
