import { calendarBookingChoices, updateCalendarSeriesResources } from "../src/modules/church-calendar/booking-choices.ts";
import { myServiceDutiesSql } from "../src/modules/church-calendar/my-service-duties.ts";
import { upcomingDutyClaimSql } from "../src/event-duty-claim.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { searchCalendarEvents, calendarLinksForService, loadServiceEventCalendarLinks } from "../src/modules/church-calendar/service-event-calendar-index.ts";

const connectionString = process.env.CALENDAR_TEST_DATABASE_URL;
if (!connectionString) throw Error("Set CALENDAR_TEST_DATABASE_URL to a disposable database.");
const db = new Client({ connectionString });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query(`
    CREATE TEMP TABLE service_events(id uuid,department_id uuid,event_date date,cancelled_at timestamp);
    CREATE TEMP TABLE church_calendar_event_generations(appointment_id uuid,department_id uuid,occurrence_start timestamp,service_event_id uuid);
    CREATE TEMP TABLE church_calendar_calendars(id uuid,department_id uuid,name text,scope text,owner_user_id uuid,group_id uuid,archived_at timestamp);
    CREATE TEMP TABLE church_calendar_appointments(id uuid,calendar_id uuid,department_id uuid,title text,starts_at timestamp,all_day boolean,
      linked_event_id uuid,tags text[],recurrence jsonb,signup_group_id uuid,internal_only boolean,archived_at timestamp);
    CREATE TEMP TABLE church_calendar_appointment_exceptions(appointment_id uuid,original_start timestamp,overrides jsonb,cancelled boolean);
    CREATE TEMP TABLE church_calendar_extra_dates(appointment_id uuid,starts_at timestamp);
    CREATE TEMP TABLE church_groups(id uuid,department_id uuid,status text,source_system text,name text,public_signup_enabled boolean,public_signup_token text);
    CREATE TEMP TABLE department_memberships(user_id uuid,contact_id uuid,department_id uuid);
    CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
    CREATE SCHEMA calendar_link_fixture;
    SET LOCAL search_path TO pg_temp,calendar_link_fixture;
    CREATE FUNCTION calendar_link_fixture.smart_church_group_visible(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  `);
  const [dept,event,viewer,publicId,privateId] = Array.from({length:5},()=>randomUUID());
  await db.query("INSERT INTO service_events VALUES ($1,$2,'2026-12-13',null)", [event,dept]);
  await db.query("INSERT INTO church_calendar_calendars VALUES ($1,$2,'Shared','community',null),($3,$2,'Private','personal',$4)", [publicId,dept,privateId,randomUUID()]);
  for (const [title,calendar,allDay] of [["Moved",publicId,true],["All day",publicId,false],["Private",privateId,false],["Cancelled",publicId,false]]) {
    const id = randomUUID();
    await db.query("INSERT INTO church_calendar_appointments VALUES ($1,$2,$3,$4,'2026-12-06 10:00',$5,$6)", [id,calendar,dept,title,allDay,event]);
    const override = title === "Moved" ? { startsAt:"2026-12-13T11:15", allDay:false } : {allDay:true};
    await db.query("INSERT INTO church_calendar_appointment_exceptions VALUES ($1,'2026-12-06 10:00',$2,$3)",[id,override,title==="Cancelled"]);
  }
  const records = calendarLinksForService(await loadServiceEventCalendarLinks(db,dept,event,viewer,false));
  assert.deepEqual(records.map(link => [link.calendarName,link.title,link.date,link.time]), [
    ["Shared","All day","2026-12-06",""], ["Shared","Moved","2026-12-13","11:15"],
  ]);
  assert.equal(records[1].originalStartAt,"2026-12-06T10:00:00");
  assert.deepEqual(await loadServiceEventCalendarLinks(db,randomUUID(),event,viewer,true),[]);
  console.log("PASS PostgreSQL moved and all-day overrides, private calendars, cancellations and location isolation");
  await db.query("ALTER TABLE service_events ADD title text, ADD location text, ADD start_time time");
  await db.query("UPDATE service_events SET title='Evening',location='Hall',start_time='19:00',cancelled_at=now()");
  await db.query("INSERT INTO service_events SELECT gen_random_uuid(),$1,'2027-01-01'::date+i,null,'Sunday','Chapel','10:00' FROM generate_series(1,260) i",[dept]);
  const last = await searchCalendarEvents(db,dept,"",250,"");
  assert.equal(last.items.length,11);
  assert.equal(last.items.at(-1).id,event);
  assert.equal(last.more,false);
  const first = await searchCalendarEvents(db,dept,"chapel",0,event);
  assert.equal(first.more,true);
  assert.equal(first.items.length,50);
  assert.equal(first.current.cancelled,true);
  assert.equal(first.current.time,"19:00");
  for (const term of ["evening","HALL","2026-12-13","19:00"]) {
    assert.deepEqual((await searchCalendarEvents(db,dept,term,0,"")).items.map(row=>row.id),[event]);
  }
  assert.deepEqual(await searchCalendarEvents(db,randomUUID(),"",0,event),{ items:[],more:false,current:null });
  console.log("PASS calendar event paging, search, pinned selection and department isolation");
  await db.query(`
    SET LOCAL TIME ZONE 'America/New_York';
    CREATE TEMP TABLE departments(id uuid,time_zone text);
    CREATE TEMP TABLE bookable_resources(id uuid,department_id uuid,name text);
    CREATE TEMP TABLE resource_bookings(id uuid,resource_id uuid,department_id uuid,requested_by uuid,status text,purpose text,starts_at timestamptz,ends_at timestamptz NOT NULL DEFAULT now());
  `);
  await db.query("INSERT INTO departments VALUES ($1,'Europe/Zurich')",[dept]);
  await db.query("INSERT INTO bookable_resources VALUES ($1,$2,'Studio')",[publicId,dept]);
  await db.query(`INSERT INTO resource_bookings
    SELECT gen_random_uuid(),$1,$2,$3,'approved','Practice',now()+i*interval '1 day' FROM generate_series(1,55) i`,[publicId,dept,viewer]);
  await db.query(`INSERT INTO resource_bookings VALUES
    (gen_random_uuid(),$1,$2,$3,'approved','Archive',now()-interval '100 days'),
    (gen_random_uuid(),$1,$2,$3,'pending','Pending',now()),
    (gen_random_uuid(),$1,$2,$4,'approved','Other',now())`,[publicId,dept,viewer,privateId]);
  assert.equal((await calendarBookingChoices(db,dept,viewer,false)).more,true);
  assert.equal((await calendarBookingChoices(db,dept,viewer,false,"",50)).items.length,5);
  assert.equal((await calendarBookingChoices(db,dept,viewer,false,"studio",50)).items.length,6);
  assert.equal((await calendarBookingChoices(db,dept,viewer,false,"archive")).items.length,1);
  assert.equal((await calendarBookingChoices(db,dept,viewer,false,"other")).items.length,0);
  assert.equal((await calendarBookingChoices(db,dept,viewer,true,"other")).items.length,1);
  assert.equal((await calendarBookingChoices(db,dept,viewer,true,"pending")).items.length,0);
  assert.equal((await calendarBookingChoices(db,randomUUID(),viewer,true)).items.length,0);
  console.log("PASS resource search, historical bookings, pagination and booking permissions");
  await db.query("CREATE TEMP TABLE church_calendar_resource_links(appointment_id uuid,resource_booking_id uuid,created_by uuid,occurrence_start timestamp)");
  await db.query(`INSERT INTO church_calendar_resource_links
    SELECT $1,id,requested_by,NULL FROM resource_bookings WHERE purpose IN ('Archive','Other','Pending')`,[event]);
  await db.query(`INSERT INTO church_calendar_resource_links
    SELECT $1,id,requested_by,now() FROM resource_bookings WHERE purpose='Practice' LIMIT 1`,[event]);
  const linkedPurposes = async () => (await db.query(`SELECT purpose FROM resource_bookings b
    JOIN church_calendar_resource_links l ON l.resource_booking_id=b.id ORDER BY purpose`)).rows.map(row=>row.purpose);
  await updateCalendarSeriesResources(db,event,[],viewer,false);
  assert.deepEqual(await linkedPurposes(),["Other","Pending","Practice"]);
  await updateCalendarSeriesResources(db,event,[],viewer,true);
  assert.deepEqual(await linkedPurposes(),["Pending","Practice"]);
  console.log("PASS series link edits preserve other requesters, pending and occurrence bookings");
  await db.query(`INSERT INTO resource_bookings VALUES
    (gen_random_uuid(),$1,$2,$3,'approved','Autumn','2026-10-25 00:30Z','2026-10-25 01:30Z'),
    (gen_random_uuid(),$1,$2,$3,'approved','Overnight','2026-07-01 21:45Z','2026-07-01 22:15Z')`,[publicId,dept,viewer]);
  const [fold] = (await calendarBookingChoices(db,dept,viewer,false,"2026-10-25 02:30")).items.filter(row=>row.purpose==="Autumn");
  assert.equal(fold.starts_at,fold.ends_at);
  assert.deepEqual([fold.time_zone,fold.start_offset,fold.end_offset],["Europe/Zurich",120,60]);
  const [night] = (await calendarBookingChoices(db,dept,viewer,false,"2026-07-02 00:15")).items.filter(row=>row.purpose==="Overnight");
  assert.equal(night.starts_at,"2026-07-01T23:45:00");
  assert.equal(night.ends_at,"2026-07-02T00:15:00");
  console.log("PASS local booking search, midnight and repeated daylight-saving hour");
  await db.query(`
    ALTER TABLE service_events ADD positions jsonb;
    CREATE TEMP TABLE contacts(id uuid,department_id uuid,archived_at timestamp);
    CREATE TEMP TABLE event_position_responses(event_id uuid,position_index int,contact_id uuid,status text);
  `);
  const me = randomUUID(), other = randomUUID();
  await db.query("INSERT INTO contacts VALUES ($1,$2,null)",[me,dept]);
  await db.query("INSERT INTO department_memberships VALUES ($1,$2,$3)",[viewer,me,dept]);
  await db.query("UPDATE service_events SET cancelled_at=null,positions=$2 WHERE id=$1",[event,JSON.stringify([
    {name:"Pastor",contactId:other},{name:"Video",contactId:me},{name:"Band",contactId:me,sourceResponseStatus:"accepted"},
    {name:"Audio",contactId:me},{name:"Guest",guestAssigneeName:"Other"}
  ])]);
  await db.query("INSERT INTO event_position_responses VALUES ($1,1,$2,'accepted'),($1,3,$3,'declined')",[event,other,me]);
  const duties = async user => (await db.query(`SELECT ${myServiceDutiesSql} AS duties FROM service_events event WHERE event.department_id=$1 AND event.id=$2`,[dept,event,user])).rows[0].duties;
  assert.deepEqual(await duties(viewer),[{name:"Video",status:"pending"},{name:"Band",status:"accepted"},{name:"Audio",status:"declined"}]);
  assert.deepEqual(await duties(randomUUID()),[]);
  await db.query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[event]);
  assert.deepEqual(await duties(viewer),[]);
  console.log("PASS personal service assignments, local and imported responses, viewer isolation and cancellation");
  const cutoff = await db.query(`
    WITH event AS (
      SELECT at_time::date AS event_date, at_time::time AS start_time, all_day AS is_all_day, label
      FROM (VALUES
        (timezone('Europe/Zurich',now()) - interval '1 minute',false,'started'),
        (timezone('Europe/Zurich',now()) + interval '1 hour',false,'future'),
        (timezone('Europe/Zurich',now()),true,'today'),
        (timezone('Europe/Zurich',now()) + interval '1 day',true,'tomorrow')
      ) AS cases(at_time,all_day,label)
    )
    SELECT label FROM event WHERE ${upcomingDutyClaimSql("event","$1")} ORDER BY label`,[dept]);
  assert.deepEqual(cutoff.rows.map(row=>row.label),["future","tomorrow"]);
  console.log("PASS local service time cutoff for open and all-day duties");
} finally {
  await db.query("ROLLBACK");
  await db.end();
}
