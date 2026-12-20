import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) {
        return next(specifier.slice(0, -3) + ".ts", context);
      }
      throw error;
    }
  },
});
const { liveSegments, scheduleServicePlan, servicePlanHeadingDurations, validServicePlanHeading, validServicePlanTiming } = await import("../../../packages/contracts/src/index.ts");
const { songSegmentOverruns, nextTeamCue, scheduledTeamCue, runSheetSections, scheduledRunSheetProgress, scheduledSongGroups, timedRunSheet, untimedRunSheetItems } = await import("../src/live-run-sheet-schedule.ts");
hooks.deregister();

const segmentPlan = [
  { title: "Opening cue", startTime: "09:59", songId: "s1", durationMinutes: 0 },
  { title: "Set", startTime: "10:00", durationMinutes: 15 },
  { title: "Second", startTime: "10:02", songId: "s2", durationMinutes: 0 },
  { title: "Heading", isSectionHeading: true },
  { title: "Restricted", songRestricted: true, durationMinutes: 0 },
  { title: "Set", startTime: "10:15", durationMinutes: 10 },
  { title: "Closing", songId: "s1", durationMinutes: 0 },
];
const medley = [
  { title: "Intro", songId: "a", durationMinutes: 0 },
  { title: "Set", songId: "b", durationMinutes: 5 },
  { title: "Reprise", isSectionHeading: true },
  { title: "Finale", songId: "a", durationMinutes: 0 },
  { title: "Hidden", songId: "c", songRestricted: true, durationMinutes: 0 },
  { title: "Next", songId: "d", durationMinutes: 3 },
];
const lengths = new Map([[0, 60], [1, 150], [3, 90], [4, 500], [5, 181]]);
assert.deepEqual([...songSegmentOverruns(medley, lengths)], [[5, 1]]);
lengths.set(3, 135);
assert.deepEqual([...songSegmentOverruns(medley, lengths)], [[3, 45], [5, 1]]);
assert.equal(songSegmentOverruns([{ title: "Cue", songId: "a", durationMinutes: 0 }], lengths).size, 0);
assert.equal(songSegmentOverruns(phasePlanForTest(), lengths).size, 0);
function phasePlanForTest() {
  return [{ ...medley[0], timing: "before-service" }, { ...medley[1], timing: "service", durationMinutes: 3 }];
}
const sections = runSheetSections(segmentPlan);
assert.equal(sections.get(segmentPlan[1]), undefined);
assert.equal(sections.get(segmentPlan[4]), undefined);
assert.equal(sections.get(segmentPlan[5]), "Heading");
assert.equal(sections.get(segmentPlan[6]), "Heading");
const phases = [
  { title: "Setup", isSectionHeading: true, timing: "before-service" },
  { title: "Welcome", timing: "service" },
  { title: "Welcome", timing: "service", section: " Opening " },
];
assert.equal(runSheetSections(phases).get(phases[1]), undefined);
assert.equal(runSheetSections(phases).get(phases[2]), "Opening");
const phasePlan = [
  {title:"Soundcheck",timing:"before-service",durationMinutes:10},
  {title:"Gathering",timing:"service",isSectionHeading:true},
  {title:"Opening hymn",timing:"service",songId:"opening",durationMinutes:0},
  {title:"Welcome",timing:"service",durationMinutes:5},
];
const phaseGroups = scheduledSongGroups(phasePlan);
assert.equal(phaseGroups.has(phasePlan[0]),false);
assert.deepEqual(phaseGroups.get(phasePlan[3]),[phasePlan[2]]);
assert.deepEqual(liveSegments(phasePlan.slice(0,3)),[{start:0,anchor:0,end:1},{start:1,anchor:2,end:3}]);
assert.deepEqual(untimedRunSheetItems(phasePlan.slice(0,3),timedRunSheet({
  timePlan:phasePlan.slice(0,3),startTime:"10:00",
})),[phasePlan[2]]);
const cuePlan = [
  {title:"Welcome", agendaItemId:"a",durationMinutes:3},
  {title:"Current song",songId:"s",durationMinutes:0},
  {title:"Reading",durationMinutes:5},
  {title:"Private",songRestricted:true,durationMinutes:2},
  {title:"Set",durationMinutes:10},
  {title:"Song",songId:"b",durationMinutes:0},
];
const selectedCues = [cuePlan[1],cuePlan[3],cuePlan[4],cuePlan[5]];
assert.deepEqual(nextTeamCue(cuePlan,0,"Welcome","a",selectedCues),{anchor:cuePlan[4],items:cuePlan.slice(4)});
assert.equal(nextTeamCue(cuePlan,0,"Welcome","stale",selectedCues),undefined);
assert.equal(nextTeamCue(cuePlan,4,"Set",undefined,selectedCues),undefined);
assert.equal(nextTeamCue(cuePlan,0,"Welcome","a",[]),undefined);
console.log("PASS next team cue skips current songs, unrelated items, restricted songs and stale anchors");
const groups = scheduledSongGroups(segmentPlan);
assert.deepEqual(groups.get(segmentPlan[1]), [segmentPlan[0], segmentPlan[2], segmentPlan[4]]);
assert.deepEqual(groups.get(segmentPlan[5]), [segmentPlan[6]]);
const segmentTimes = timedRunSheet({ timePlan: segmentPlan, startTime: "10:00", isAllDay: false });
assert.deepEqual(untimedRunSheetItems(segmentPlan, segmentTimes), []);
const onlySongs = [segmentPlan[3], segmentPlan[0], segmentPlan[2], segmentPlan[4]];
const songTimes = timedRunSheet({ timePlan: onlySongs, isAllDay: true });
assert.deepEqual(untimedRunSheetItems(onlySongs, songTimes), onlySongs.slice(1));
assert.equal(scheduledRunSheetProgress(songTimes, 598).next, undefined);
const untimedIntro = { title: "Opening words" };
assert.deepEqual(untimedRunSheetItems([untimedIntro, ...segmentPlan], segmentTimes), [untimedIntro, segmentPlan[0]]);
assert.equal(scheduledRunSheetProgress(segmentTimes, 598).next.item, segmentPlan[1]);
assert.equal(scheduledRunSheetProgress(segmentTimes, 601).next.item, segmentPlan[5]);
assert.equal(scheduledRunSheetProgress(segmentTimes, 603).current.item, segmentPlan[1]);

const overnight = timedRunSheet({
  startTime: "23:30",
  endTime: "00:30",
  timePlan: [
    { title: "Setup", startTime: "23:15", durationMinutes: 30 },
    { title: "Evening", startTime: "23:45", durationMinutes: 30 },
    { title: "After midnight", startTime: "00:10" },
    { title: "Untimed" },
  ],
});
assert.deepEqual(overnight.map(({ item, start, end }) => [item.title, start, end]), [
  ["Setup", 1395, 1425],
  ["Evening", 1425, 1450],
  ["After midnight", 1450, 1470],
]);
assert.equal(scheduledRunSheetProgress(overnight, 1445).current?.item.title, "Evening");
assert.equal(scheduledRunSheetProgress(overnight, 1445).next?.item.title, "After midnight");
assert.equal(scheduledRunSheetProgress(overnight, 1460).minutesLeft, 10);
assert.equal(scheduledRunSheetProgress(overnight, 1470).current, undefined);

const nightPlan = overnight.map(entry => entry.item);
assert.equal(scheduledTeamCue(nightPlan, overnight, 1445, nightPlan)?.minutesUntil, 5);
assert.equal(scheduledTeamCue(nightPlan, overnight, 1450, nightPlan), undefined);
assert.equal(scheduledTeamCue(nightPlan, overnight, 1390, [nightPlan[2]])?.minutesUntil, 60);
assert.equal(scheduledTeamCue(nightPlan, overnight, 1390, []), undefined);
assert.deepEqual(scheduledTeamCue(segmentPlan, segmentTimes, 598, [segmentPlan[2]])?.items, [segmentPlan[2]]);
assert.equal(scheduledTeamCue(segmentPlan, segmentTimes, 600, [segmentPlan[2]]), undefined);
console.log("PASS scheduled team cues before service, grouped songs, exact starts and overnight timing");

const daytime = timedRunSheet({
  startTime: "09:00",
  endTime: "10:00",
  timePlan: [{ title: "First", startTime: "09:00" }, { title: "Second", startTime: "09:30" }],
});
assert.equal(scheduledRunSheetProgress(daytime, 570).current?.item.title, "Second");
assert.equal(scheduledRunSheetProgress(daytime, 590).minutesLeft, 10);
const anchoredPlan = [
  { title: "Rehearsal", timing: "before-service", durationMinutes: 30 },
  { title: "Doors", timing: "before-service", durationMinutes: 10 },
  { title: "Welcome", timing: "service", durationMinutes: 15 },
  { title: "Closing", timing: "service" },
];
assert.deepEqual(scheduleServicePlan(anchoredPlan, "00:10")?.map(({ startMinute, startTime, dayOffset }) => [startMinute, startTime, dayOffset]), [
  [-30, "23:30", -1], [0, "00:00", 0], [10, "00:10", 0], [25, "00:25", 0],
]);
assert.deepEqual(scheduleServicePlan(anchoredPlan.slice(1), "12:00")?.map(item => item.startTime), ["11:50", "12:00", "12:15"]);
assert.deepEqual(scheduleServicePlan(anchoredPlan.slice(0, 2), "10:00")?.map(item => item.startTime), ["09:20", "09:50"]);
assert.equal(scheduleServicePlan([{ ...anchoredPlan[0], sourceOffsetMinutes: -41 }, ...anchoredPlan.slice(1)], "00:10")?.[0].startMinute, -31);
assert.deepEqual(scheduleServicePlan([
  { title: "Before", timing: "before-service", durationMinutes: 10, sourceOffsetMinutes: -25 },
  { title: "Opening", timing: "service", durationMinutes: 10, sourceOffsetMinutes: 5 },
  { title: "Following", timing: "service" },
], "10:00")?.map(item => item.startTime), ["09:35", "10:05", "10:15"]);
assert.equal(scheduleServicePlan([{ title: "Manual", startTime: "10:00" }], "09:00"), null);
assert.equal(validServicePlanTiming([anchoredPlan[2], anchoredPlan[0]]), false);
assert.equal(validServicePlanTiming([{ title: "Wrong", sourceOffsetMinutes: 0 }]), false);

const anchoredLive = timedRunSheet({ startTime: "00:10", endTime: "01:00", timePlan: anchoredPlan });
assert.deepEqual(anchoredLive.map(({ start, end, dayOffset }) => [start, end, dayOffset]), [
  [-30, 0, -1], [0, 10, 0], [10, 25, 0], [25, 25, 0],
]);
assert.equal(scheduledRunSheetProgress(anchoredLive, -10).current?.item.title, "Rehearsal");
assert.deepEqual(timedRunSheet({ startTime: "00:00", isAllDay: true, timePlan: [{ ...anchoredPlan[0], startTime: "23:30" }] }), []);
const afterMidnight = timedRunSheet({ startTime: "23:50", timePlan: anchoredPlan.slice(2) });
assert.deepEqual(afterMidnight.map(({ start, dayOffset }) => [start, dayOffset]), [[1430, 0], [1445, 1]]);
const exactGap = timedRunSheet({ startTime: "10:00", timePlan: [
  { title: "Heading", timing: "service", sourceOffsetMinutes: 0 },
  { title: "Opening", timing: "service", sourceOffsetMinutes: 10, durationMinutes: 5 },
  { title: "Next", timing: "service", durationMinutes: 10 },
] });
assert.deepEqual(exactGap.map(({ start, end }) => [start, end]), [[600, 600], [610, 615], [615, 625]]);
assert.equal(scheduledRunSheetProgress(exactGap, 605).current, undefined);

const groupedPlan = [
  { title: "Preparation", isSectionHeading: true, timing: "before-service" },
  ...anchoredPlan.slice(0, 3),
  { title: "Wrap-up", isSectionHeading: true, timing: "service", sectionDurationSeconds: 67 },
  anchoredPlan[3],
];
assert.deepEqual([...servicePlanHeadingDurations(groupedPlan)].sort((a, b) => a[0] - b[0]), [[0, 2400], [4, 67]]);
assert.equal(servicePlanHeadingDurations(groupedPlan.filter(item => item.title !== "Doors")).get(0), 1800);
assert.deepEqual(
  scheduleServicePlan(groupedPlan, "00:10")?.filter((_, index) => !groupedPlan[index].isSectionHeading),
  scheduleServicePlan(anchoredPlan, "00:10"),
);
assert.deepEqual(timedRunSheet({ startTime: "00:10", endTime: "01:00", timePlan: groupedPlan }), anchoredLive);
assert.deepEqual(timedRunSheet({ startTime: "00:10", timePlan: [groupedPlan[0]] }), []);
assert.equal(validServicePlanHeading(groupedPlan[4]), true);
assert.equal(validServicePlanHeading({ ...groupedPlan[4], durationMinutes: 3 }), false);
assert.equal(validServicePlanHeading({ title: "Normal item", sectionDurationSeconds: 67 }), false);

console.log("Scheduled run sheets preserve day boundaries and item order with display-only headings.");
