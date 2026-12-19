import assert from "node:assert/strict";
import test from "node:test";
import { readPersonLocation } from "./person-location.js";
import { preparePersonStatuses, reviewedNewStatus } from "./person-status-migration.js";

const masterdata = { data: { statuses: [
  {id: 5, name: "Members", isMember: true},
  {id: 8, name: "Guests", isMember: false},
] } };
const profile = {id: 7, statusId: 8, isDead: false, isArchived: false};
const record = {
  sourceProfile: profile, sourceId: "7", personInstanceUrl: "https://example.invalid",
  action: "create", personStatusTarget: "visitor",
};

test("source status is installation-specific and the override belongs to this preview", () => {
  const defaults = preparePersonStatuses(masterdata);
  assert.equal(defaults.classify(profile,"7").personStatusTarget, "visitor");
  assert.equal(defaults.classify({...profile,statusId:5},"7").personStatusTarget, "member");
  const override = {sourceId:"8", name:"Guests", isMember:false, target:"skip" as const};
  const mapped = preparePersonStatuses(masterdata,[override]);
  assert.equal(mapped.classify(profile,"7").personStatusTarget, "skip");
  assert.equal(mapped.summary.definitions[1].count, 1);
  assert.equal(defaults.summary.definitions[1].target, "visitor");
  assert.throws(() => preparePersonStatuses(masterdata,[override,override]));
  assert.throws(() => preparePersonStatuses(masterdata,[{...override,name:"Old"}]));
  assert.throws(() => preparePersonStatuses(masterdata,[{...override,isMember:true}]));
  assert.throws(() => preparePersonStatuses(null));
});

test("status review excludes unverified, archived, deceased and ambiguous rows", () => {
  const review = preparePersonStatuses(masterdata);
  for (const change of [{isArchived:true},{isDead:true},{isDead:undefined},{isArchived:undefined},{id:9},{statusId:null}]) {
    const sourceProfile = {...profile,...change};
    assert.equal(review.classify(sourceProfile,"7").personStatusTarget,"skip");
    assert.equal(reviewedNewStatus({...record,sourceProfile}),null);
  }
  assert.equal(review.summary.unmapped,6);
  assert.equal(reviewedNewStatus(record),"visitor");
  assert.equal(reviewedNewStatus({...record,personStatusTarget:"skip"}),null);
  assert.equal(reviewedNewStatus({...record,action:"update"}),null);
  assert.equal(reviewedNewStatus({...record,personInstanceUrl:null}),null);
});

test("postal codes retain zeros and exact pins never borrow loose coordinates", () => {
  const row = {...profile, street:" Main ", zip:"0123", latitude:0, longitude:0};
  const result = readPersonLocation(row,"7");
  assert.deepEqual(result.address,{street:"Main",postalCode:"0123"});
  assert.deepEqual(result.pin,{latitude:0,longitude:0});
  assert.equal(readPersonLocation({...row,longitude:null,longitudeLoose:2},"7").pin,null);
  assert.equal(readPersonLocation({...row,latitude:91},"7").pin,null);
  assert.equal(readPersonLocation({...row,city:"x".repeat(101)},"7").address,null);
  assert.equal(readPersonLocation(row,"9").pin,null);
});
