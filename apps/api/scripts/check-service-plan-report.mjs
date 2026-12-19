import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function checkServicePlanReport(db, reports, dept, eventId, worksheet) {
  const song = randomUUID(), arrangement = randomUUID(), foreign = randomUUID();
  await db.query(`
    ALTER TABLE service_events ADD time_plan jsonb;
    CREATE TEMP TABLE worship_songs(id uuid, department_id uuid, title text, default_key text, bpm int, time_signature text);
    CREATE TEMP TABLE worship_song_arrangements(id uuid,song_id uuid,name text,musical_key text,bpm int,time_signature text);
    CREATE TEMP TABLE worship_song_category_settings(department_id uuid,enabled boolean);
    CREATE TEMP TABLE worship_song_category_assignments(department_id uuid,song_id uuid,category_id uuid);
    CREATE TEMP TABLE worship_song_category_member_grants(department_id uuid,category_id uuid,user_id uuid);
    CREATE TEMP TABLE worship_song_category_group_grants(department_id uuid,category_id uuid,group_id uuid);
    CREATE TEMP TABLE department_memberships(department_id uuid,user_id uuid,role text,contact_id uuid);
    CREATE TEMP TABLE app_users(id uuid,is_enabled boolean);
    CREATE TEMP TABLE church_groups(id uuid,department_id uuid);
    CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
  `);
  await db.query("INSERT INTO worship_songs VALUES($1,$2,'Hymn','D',90,'6/8')",[song,dept]);
  await db.query(`INSERT INTO worship_song_arrangements VALUES
    ($1,$2,'Acoustic','G',105,''),($3,gen_random_uuid(),'Other song','C',99,'3/4')`,[arrangement,song,foreign]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([
    {title:"Welcome"},
    {title:"Opening song",songId:song,arrangementId:arrangement,notes:"Guitar intro"},
    {title:"Reprise",songId:song,arrangementId:foreign}
  ]),eventId]);
  const run = async (suffix="") => {
    const res=await reports.inject({url:"/api/modules/reports/run?reportKey=event-service-plan&from=2027-03-01&to=2027-03-01"+suffix,headers:{manager:"yes"}});
    assert.equal(res.statusCode,200,res.body);
    return res;
  };
  const result=(await run()).json();
  assert.deepEqual(result.eventLinks,[eventId,eventId,eventId]);
  assert.equal(result.rows[0].songTitle,"");
  assert.deepEqual(result.rows.slice(1).map(r=>[r.songTitle,r.arrangement,r.musicalKey,r.bpm,r.meter]),
    [["Hymn","Acoustic","G",105,"6/8"],["Hymn",null,"D",90,"6/8"]]);
  const excel=async()=>worksheet((await run("&format=xlsx")).rawPayload);
  const sheet=await excel();
  assert.match(sheet,/Acoustic/);
  assert.ok(!sheet.includes(eventId));
  assert.doesNotMatch(sheet,/Other song/);
  await db.query("INSERT INTO worship_song_category_settings VALUES ($1,true)",[dept]);
  for(const text of [(await run()).body,await excel()]){
    assert.match(text,/Restricted song/);
    assert.doesNotMatch(text,/Hymn|Acoustic|Opening song|Guitar intro|Reprise|6\/8/);
  }
  console.log("PASS service plan report event links, arrangement selection, fallback and restricted Excel");
}
