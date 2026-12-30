import { registerModuleRoutes } from "../src/modules/church-calendar/routes.ts";
import Fastify from "fastify";
import { loadEventStaffMail, staffDutyText } from "../src/modules/notifications/event-staff-mail.ts";
import { registerUpcomingDuties } from "../src/event-upcoming-duties.ts";
import { registerPersonalDutyCalendar, personalDutyFeedPath } from "../src/personal-duty-calendar.ts";
import { hashFeedToken } from "../src/calendar-feed-format.ts";
import { loadCalendarStaffingTitleAdditions } from "../src/event-staffing-calendar-title.ts";
import { calendarBookingChoices, updateCalendarSeriesResources } from "../src/modules/church-calendar/booking-choices.ts";
import { myServiceDutiesSql, staffingPrivacyLabels } from "../src/modules/church-calendar/my-service-duties.ts";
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
    CREATE TEMP TABLE departments(id uuid,time_zone text);
    CREATE TEMP TABLE service_events(id uuid,department_id uuid,event_date date,cancelled_at timestamp);
    CREATE TEMP TABLE church_calendar_event_generations(appointment_id uuid,department_id uuid,occurrence_start timestamp,service_event_id uuid);
    CREATE TEMP TABLE church_calendar_calendars(id uuid,department_id uuid,name text,scope text,owner_user_id uuid,group_id uuid,archived_at timestamp);
    CREATE TEMP TABLE church_calendar_appointments(id uuid,calendar_id uuid,department_id uuid,title text,starts_at timestamp,all_day boolean,
      linked_event_id uuid,tags text[],recurrence jsonb,signup_group_id uuid,internal_only boolean,archived_at timestamp,time_zone text,ends_at timestamp);
    CREATE TEMP TABLE church_calendar_appointment_exceptions(appointment_id uuid,original_start timestamp,overrides jsonb,cancelled boolean);
    CREATE TEMP TABLE church_calendar_extra_dates(appointment_id uuid,starts_at timestamp,ends_at timestamp);
    CREATE TEMP TABLE church_groups(id uuid,department_id uuid,status text,source_system text,name text,public_signup_enabled boolean,public_signup_token text);
    CREATE TEMP TABLE department_memberships(user_id uuid,contact_id uuid,department_id uuid);
    CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
    CREATE SCHEMA calendar_link_fixture;
    SET LOCAL search_path TO pg_temp,calendar_link_fixture;
    CREATE FUNCTION calendar_link_fixture.smart_church_group_visible(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  `);
  const [dept,event,viewer,publicId,privateId] = Array.from({length:5},()=>randomUUID());
  await db.query("INSERT INTO departments VALUES ($1,'Europe/Zurich')",[dept]);
  await db.query("INSERT INTO service_events VALUES ($1,$2,'2026-12-13',null)", [event,dept]);
  await db.query("INSERT INTO church_calendar_calendars VALUES ($1,$2,'Shared','community',null),($3,$2,'Private','personal',$4)", [publicId,dept,privateId,randomUUID()]);
  for (const [title,calendar,allDay] of [["Moved",publicId,true],["All day",publicId,false],["Private",privateId,false],["Cancelled",publicId,false]]) {
    const id = randomUUID();
    await db.query("INSERT INTO church_calendar_appointments VALUES ($1,$2,$3,$4,'2026-12-06 10:00',$5,$6)", [id,calendar,dept,title,allDay,event]);
    const override = title === "Moved" ? { startsAt:"2026-12-13T11:15", endsAt:"2026-12-13T12:45", allDay:false } : {allDay:true};
    await db.query("INSERT INTO church_calendar_appointment_exceptions VALUES ($1,'2026-12-06 10:00',$2,$3)",[id,override,title==="Cancelled"]);
  }
  const records = calendarLinksForService(await loadServiceEventCalendarLinks(db,dept,event,viewer,false));
  assert.deepEqual(records.map(link => [link.calendarName,link.title,link.date,link.time]), [
    ["Shared","All day","2026-12-06",""], ["Shared","Moved","2026-12-13","11:15"],
  ]);
  assert.equal(records[0].endTime,undefined);
  assert.equal(records[1].endTime,"12:45");
  await db.query("UPDATE church_calendar_appointment_exceptions SET overrides=overrides-'endsAt' WHERE appointment_id=$1",[records[1].appointmentId]);
  await db.query("INSERT INTO church_calendar_extra_dates VALUES ($1,'2026-12-06 10:00','2026-12-13 14:30')",[records[1].appointmentId]);
  assert.equal(calendarLinksForService(await loadServiceEventCalendarLinks(db,dept,event,viewer,false))[1].endTime,"14:30");
  await db.query("DELETE FROM church_calendar_extra_dates WHERE appointment_id=$1",[records[1].appointmentId]);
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
    CREATE TEMP TABLE bookable_resources(id uuid,department_id uuid,name text);
    CREATE TEMP TABLE resource_bookings(id uuid,resource_id uuid,department_id uuid,requested_by uuid,status text,purpose text,starts_at timestamptz,ends_at timestamptz NOT NULL DEFAULT now());
  `);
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
  const me = randomUUID(), other = randomUUID(), hiddenRole=randomUUID(), visibleRole=randomUUID();
  await db.query("INSERT INTO contacts VALUES ($1,$2,null)",[me,dept]);
  await db.query("INSERT INTO department_memberships VALUES ($1,$2,$3)",[viewer,me,dept]);
  await db.query("UPDATE service_events SET cancelled_at=null,positions=$2 WHERE id=$1",[event,JSON.stringify([
    {name:"Pastor",contactId:other},{name:"Video",contactId:me,staffingRoleId:visibleRole},{name:"Band",contactId:me,sourceResponseStatus:"accepted"},
    {name:"Audio",contactId:me},{name:"Guest",guestAssigneeName:"Other"},
    {name:"Secret",contactId:me,churchToolsStaffingConcealed:true,staffingRoleId:hiddenRole},
    {name:"Hidden",contactId:me,sourcePastorName:"Name hidden in ChurchTools"},
    {name:"Unknown",contactId:me,churchToolsUnresolvedAssignee:true}
  ])]);
  await db.query("INSERT INTO event_position_responses VALUES ($1,1,$2,'accepted'),($1,3,$3,'declined')",[event,other,me]);
  await db.query("ALTER TABLE service_events ADD source_system text");
  const duties = async user => (await db.query(`SELECT ${myServiceDutiesSql} AS duties FROM service_events event WHERE event.department_id=$1 AND event.id=$2`,[dept,event,user,...staffingPrivacyLabels])).rows[0].duties;
  assert.deepEqual(await duties(viewer),[{name:"Video",status:"pending"},{name:"Band",status:"accepted"},{name:"Audio",status:"declined"}]);
  assert.deepEqual(await duties(randomUUID()),[]);
  await db.query(`
    ALTER TABLE service_events ADD end_time time, ADD is_all_day boolean DEFAULT false, ADD room text, ADD time_plan jsonb;
    ALTER TABLE contacts ADD first_name text DEFAULT 'Test', ADD last_name text DEFAULT 'Volunteer';
    CREATE TEMP TABLE app_users(id uuid,is_enabled boolean DEFAULT true,is_service_user boolean DEFAULT false,
      must_change_password boolean DEFAULT false,can_change_password boolean DEFAULT true,support_managed boolean DEFAULT false);
    CREATE TEMP TABLE personal_duty_calendar_subscriptions(department_id uuid,user_id uuid,contact_id uuid,token_hash text);
    CREATE TEMP TABLE service_staffing_roles(id uuid,department_id uuid,calendar_title_addition text,category text,archived_at timestamp);
  `);
  await db.query("INSERT INTO app_users(id) VALUES($1)",[viewer]);
  await db.query("UPDATE service_events SET event_date=current_date+2,title='Gathering',location='Hall',start_time='10:00' WHERE id=$1",[event]);
  await db.query("INSERT INTO service_staffing_roles VALUES($1,$3,'Secret [first name]',null,null),($2,$3,'Video [first name]',null,null)",[hiddenRole,visibleRole,dept]);
  const additions=await loadCalendarStaffingTitleAdditions(db,dept,[event],viewer,true);
  assert.equal(additions.get(event),"Video Test");
  const key="a".repeat(43);
  await db.query("INSERT INTO personal_duty_calendar_subscriptions VALUES($1,$2,$3,$4)",[dept,viewer,me,hashFeedToken(key)]);
  const app=Fastify();
  app.addHook("onRequest",async request=>{request.authenticatedUser={id:viewer}});
  const context={pool:db,available:()=>true,resolveScope:async()=>dept};
  registerUpcomingDuties(app,context);
  const feedContext = { ...context, webOrigin: "https://church.example/" };
  registerPersonalDutyCalendar(app,feedContext);
  try {
    const home=await app.inject({url:"/api/events/my-upcoming-duties"});
    assert.equal(home.statusCode,200,home.body);
    assert.deepEqual(home.json().events[0].positions,[{name:"Video",responseStatus:"pending"},{name:"Band",responseStatus:"accepted"}]);
    const feed=await app.inject({url:personalDutyFeedPath+"?key="+key});
    assert.equal(feed.statusCode,200,feed.body);
    const readFeed = async () => (await app.inject({url:personalDutyFeedPath+"?key="+key})).body.replace(/\r\n /g,"");
    const target = "URL:https://church.example/#services-events/" + dept + "/" + event;
    assert.ok(feed.body.replace(/\r\n /g,"").includes(target + "/duties\r\n"));
    assert.ok(!feed.body.includes(key));
    await db.query("UPDATE service_events SET source_system='churchtools' WHERE id=$1",[event]);
    const importedFeed = await readFeed();
    assert.ok(importedFeed.includes(target + "\r\n"));
    assert.match(importedFeed,/Video — Assigned/);
    assert.match(importedFeed,/Band — Confirmed/);
    assert.doesNotMatch(importedFeed,/Awaiting response|Audio|Hidden/);
    const importedHome = async () => (await app.inject({url:"/api/events/my-upcoming-duties"})).json().events[0].positions;
    const importedRoles = [{name:"Video",responseStatus:"assigned"},{name:"Band",responseStatus:"accepted"}];
    assert.deepEqual(await importedHome(), importedRoles);
    const calendarRoles = [{name:"Video",status:"assigned"},{name:"Band",status:"accepted"},{name:"Audio",status:"declined"}];
    assert.deepEqual(await duties(viewer),calendarRoles);
    await db.query("UPDATE service_events SET source_system=null, positions=jsonb_set(positions,'{1,churchToolsManaged}','true') WHERE id=$1",[event]);
    assert.deepEqual(await importedHome(), importedRoles);
    assert.match(await readFeed(), /Video — Assigned/);
    const mail = await loadEventStaffMail(db,dept,[event]);
    assert.deepEqual(mail.get(event).duties.map(slot=>[slot.name,slot.pending,slot.accepted,slot.canRespond]),
      [["Video",false,false,false],["Band",false,true,false]]);
    assert.match(staffDutyText(mail,[event],me,"en"),/Video · Assigned/);
    assert.doesNotMatch(staffDutyText(mail,[event],me,"en"),/Awaiting response|Hidden|Secret/);
    assert.deepEqual(await duties(viewer),calendarRoles);
    await db.query("UPDATE service_events SET positions=positions #- '{1,churchToolsManaged}' WHERE id=$1",[event]);
    await db.query("UPDATE service_events SET source_system=null WHERE id=$1",[event]);
    const localMail = await loadEventStaffMail(db,dept,[event]);
    assert.ok(localMail.get(event).duties[0].pending && localMail.get(event).duties[0].canRespond);
    feedContext.webOrigin = "https://church.example/?secret=not-allowed";
    assert.doesNotMatch(await readFeed(), /URL:|not-allowed/);
    assert.match(feed.body,/Video/);
    assert.match(feed.body,/Band/);
    assert.doesNotMatch(feed.body,/Secret|Hidden|Unknown|Audio|Pastor/);
    // Pick a local morning so the overnight fixture works at any UTC test time.
    const { zone, day } = (await db.query(`SELECT name AS zone, (now() AT TIME ZONE name)::date::text AS day
      FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%' AND extract(hour FROM now() AT TIME ZONE name) BETWEEN 8 AND 12 LIMIT 1`)).rows[0];
    await db.query("UPDATE departments SET time_zone=$2 WHERE id=$1",[dept,zone]);
    await db.query("UPDATE service_events SET event_date=$2::date-1,start_time='23:30',end_time='14:00' WHERE id=$1",[event,day]);
    assert.equal((await importedHome()).length,2);
    const expectedEnd = (await db.query(`SELECT to_char(($1::date + time '14:00') AT TIME ZONE $2 AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS"Z"') AS value`,[day,zone])).rows[0].value;
    assert.ok((await readFeed()).includes("DTEND:"+expectedEnd));
    await db.query("UPDATE service_events SET end_time='01:00' WHERE id=$1",[event]);
    assert.deepEqual((await app.inject({url:"/api/events/my-upcoming-duties"})).json().events,[]);
    assert.doesNotMatch(await readFeed(),/BEGIN:VEVENT/);
    await db.query("UPDATE departments SET time_zone='Europe/Zurich' WHERE id=$1",[dept]);
    await db.query("UPDATE service_events SET event_date=current_date+2,start_time='10:00',end_time=null WHERE id=$1",[event]);
    console.log("PASS Home, calendar titles and subscribed duties exclude concealed and unresolved assignments");
  } finally {await app.close();}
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

  await db.query(`ALTER TABLE church_calendar_appointments
    ADD updated_at timestamp, ADD subtitle text, ADD description text, ADD place text, ADD url text,
    ADD responsible_contact_id uuid, ADD created_by uuid, ADD description_markdown text`);
  // Keep route transactions inside this fixture's rollback.
  const commands = { BEGIN:"SAVEPOINT create_link", COMMIT:"RELEASE SAVEPOINT create_link", ROLLBACK:"ROLLBACK TO SAVEPOINT create_link" };
  const savedEvent=randomUUID();
  await db.query("INSERT INTO service_events(id,department_id,event_date,title,start_time,end_time,location) VALUES ($1,$2,'2026-12-13','Saved service','10:00','11:15','Hall')",[savedEvent,dept]);
  let writable=false, manageResources=false;
  let manageGroups = false;
  const calendarApp = Fastify();
  const published = [];
  registerModuleRoutes(calendarApp,{
    pool:{ query:db.query.bind(db), connect:async()=>({
      query:(sql,args)=>db.query(commands[sql] ?? (sql.includes("to_regclass('public.group_join_requests')") ? sql.replaceAll("to_regclass('public.","to_regclass('pg_temp.") : sql),args), release() {},
    }) },
    isDatabaseReady:()=>true, validateMutation:()=>true, lockDepartmentForWrite:async()=>writable, replication:{ register() {} },
    realtime:{ publish:(...args)=>published.push(args) },
    resolveDepartmentId:async req=>{
      req.authenticatedUser={id:viewer};
      req.activeDepartmentPermissions=manageGroups ? ["events_manage","groups_manage"] : ["events_manage"];
      if (manageResources) req.activeDepartmentPermissions.push("resources_manage");
      return dept;
    },
  });
  try {
    const base="/api/modules/church-calendar/";
    const create = changes => calendarApp.inject({method:"POST",url:base+"appointments",payload:{
      calendarId:publicId, requireUnlinkedCalendar:true, linkedEventId:savedEvent, title:"Saved service", startsAt:"2026-12-13T10:00:00",
      endsAt:"2026-12-13T11:15:00", allDay:false, place:"Hall", internalOnly:true, ...changes,
    }});
    const invalid = await create({linkedEventId:randomUUID()});
    assert.equal(invalid.statusCode,400,invalid.body);
    const readOnly=await create({});
    assert.equal(readOnly.statusCode,409,readOnly.body);
    writable=true;
    const cancelled=await create({linkedEventId:event});
    assert.equal(cancelled.statusCode,409,cancelled.body);
    for (const changed of [{title:"Old title"},{place:"Old hall"},{allDay:true},
      {startsAt:"2026-12-13T09:30:00"},{endsAt:"2026-12-13T11:45:00"}]) {
      const stale=await create(changed);
      assert.equal(stale.statusCode,409,stale.body);
      assert.match(stale.json().error,/saved event changed/);
    }
    assert.equal(published.length,0);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM church_calendar_appointments WHERE title='Saved service'")).rows[0].n,0);
    const result = await create({});
    assert.equal(result.statusCode,201,result.body);
    const appointment=result.json().id;
    assert.ok(appointment);
    const duplicate=await create({});
    assert.equal(duplicate.statusCode,409,duplicate.body);
    assert.match(duplicate.json().error,/already linked/);
    assert.equal(published.length,1);
    const links=await calendarApp.inject({url:base+"service-events/"+savedEvent+"/calendar-links"});
    assert.equal(links.statusCode,200,links.body);
    const link=links.json().find(row=>row.appointmentId===appointment);
    assert.equal(link?.time,"10:00",links.body);
    assert.equal(link.date,"2026-12-13");
    const index=await calendarApp.inject({url:base+"service-events/calendar-index"});
    assert.equal(index.statusCode,200,index.body);
    assert.ok(index.json().links.some(row=>row.eventId===savedEvent&&row.calendarId===publicId),index.body);
    const issues = async () => (await calendarApp.inject({url:base+"service-events/calendar-index"}))
      .json().scheduleIssues.filter(item => item.eventId === savedEvent);
    await db.query(`INSERT INTO church_calendar_appointments(id,department_id,calendar_id,title,starts_at,ends_at,linked_event_id)
      VALUES (gen_random_uuid(),$1,$2,'Private mismatch','2026-12-15 09:30','2026-12-15 10:00',$3)`,[dept,privateId,savedEvent]);
    async function verifyIssues(kind, ids) {
      const rows = await issues();
      assert.equal(rows.length,1);
      const [{targets,...summary}] = rows;
      assert.deepEqual(summary,{eventId:savedEvent,calendarId:publicId,kind,tags:[]});
      assert.deepEqual(targets.map(item => item.appointmentId).sort(),ids.sort());
      assert.ok(targets.every(item => item.calendarName === "Shared" && item.kind === kind && item.end.startsWith("2026-12-13T")));
      assert.ok(targets.every(item => item.date === "2026-12-13" && item.time === "10:00" &&
        item.originalStartAt === "2026-12-13T10:00:00" && !("signupGroup" in item)));
    }
    assert.deepEqual(await issues(), []);
    await db.query("UPDATE church_calendar_appointments SET ends_at=ends_at+interval '10 minutes' WHERE id=$1",[appointment]);
    await verifyIssues("time", [appointment]);
    await db.query("UPDATE church_calendar_appointments SET ends_at=ends_at-interval '10 minutes' WHERE id=$1",[appointment]);
    const extra=await create({requireUnlinkedCalendar:false,title:"Separate rehearsal"});
    assert.equal(extra.statusCode,201,extra.body);
    await db.query("UPDATE service_events SET event_date=event_date+1 WHERE id=$1",[savedEvent]);
    await verifyIssues("date", [appointment,extra.json().id]);
    await db.query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[savedEvent]);
    await verifyIssues("cancelled", [appointment,extra.json().id]);
    await db.query("UPDATE service_events SET event_date=event_date-1,cancelled_at=NULL WHERE id=$1",[savedEvent]);
    await db.query("UPDATE church_calendar_appointments SET archived_at=now() WHERE linked_event_id=$1",[savedEvent]);
    const replacement=await create({});
    assert.equal(replacement.statusCode,201,replacement.body);
    for (const [allDay,endTime,startsAt,endsAt] of [
      [true,null,"2026-12-31T00:00:00","2027-01-01T00:00:00"],
      [false,null,"2026-12-31T23:30:00","2027-01-01T00:30:00"],
      [false,"01:45","2026-12-31T23:30:00","2027-01-01T01:45:00"],
    ]) {
      const linkedEventId=randomUUID();
      await db.query("INSERT INTO service_events(id,department_id,event_date,title,start_time,end_time,is_all_day,location) VALUES ($1,$2,'2026-12-31','Saved service','23:30',$3,$4,'Hall')",[linkedEventId,dept,endTime,allDay]);
      const overnight=await create({linkedEventId,allDay,startsAt,endsAt});
      assert.equal(overnight.statusCode,201,overnight.body);
    }
    const existing=randomUUID(), targetEvent=randomUUID();
    await db.query("INSERT INTO service_events(id,department_id,event_date) VALUES ($1,$2,'2026-12-14')",[targetEvent,dept]);
    await db.query(`INSERT INTO church_calendar_appointments(id,department_id,calendar_id,title,starts_at,recurrence)
      VALUES ($1,$2,$3,'Existing','2026-12-14 09:30',NULL),
      (gen_random_uuid(),$2,$3,'Series','2026-12-14 09:30','{}'),
      (gen_random_uuid(),$2,$4,'Private','2026-12-14 09:30',NULL)`,[existing,dept,publicId,privateId]);
    const url=base+"service-events/"+targetEvent+"/calendars/"+publicId+"/candidates";
    const list=await calendarApp.inject({url});
    assert.equal(list.statusCode,200,list.body);
    assert.deepEqual(list.json().map(item=>item.id),[existing]);
    assert.deepEqual((await calendarApp.inject({url:url.replace(publicId,privateId)})).json(),[]);
    const linkExisting=version=>calendarApp.inject({url,method:"PUT",payload:{appointmentId:existing,version}});
    const staleLink=await linkExisting("0");
    assert.equal(staleLink.statusCode,409,staleLink.body);
    const attached=await linkExisting(list.json()[0].version);
    assert.equal(attached.statusCode,200,attached.body);
    assert.deepEqual((await calendarApp.inject({url})).json(),[]);
    const saved=(await calendarApp.inject({url:base+"service-events/"+targetEvent+"/calendar-links"})).json();
    assert.deepEqual(saved.map(item=>[item.appointmentId,item.title,item.time]),[[existing,"Existing","09:30"]]);
    await db.query("UPDATE service_events SET event_date='2026-12-15' WHERE id=$1",[targetEvent]);
    const review=(await calendarApp.inject({url:url+"?mode=linked"})).json();
    assert.deepEqual(review.map(item=>[item.id,item.date]),[[existing,"2026-12-14"]]);
    const unlink=(version,endpoint=url)=>calendarApp.inject({url:endpoint,method:"PUT",payload:{appointmentId:existing,action:"unlink",version}});
    assert.equal((await unlink("0")).statusCode,409);
    assert.equal((await unlink(review[0].version,url.replace(targetEvent,savedEvent))).statusCode,409);
    writable=false;
    assert.equal((await unlink(review[0].version)).statusCode,409);
    writable=true;
    const detached=await unlink(review[0].version);
    assert.equal(detached.statusCode,200,detached.body);
    assert.equal((await unlink(review[0].version)).statusCode,409);
    assert.deepEqual((await calendarApp.inject({url:url+"?mode=linked"})).json(),[]);
    const kept=await db.query(`SELECT a.linked_event_id,a.title,to_char(a.starts_at,'HH24:MI') AS time FROM church_calendar_appointments a
      JOIN service_events e ON e.department_id=a.department_id AND e.id=$2 WHERE a.id=$1 AND a.archived_at IS NULL`,[existing,targetEvent]);
    assert.deepEqual(kept.rows,[{linked_event_id:null,title:"Existing",time:"09:30"}]);
    await db.query("UPDATE church_calendar_appointments SET starts_at='2026-12-14 21:30',ends_at='2026-12-14 22:45',time_zone='America/New_York' WHERE id=$1",[existing]);
    const local=(await calendarApp.inject({url})).json();
    assert.deepEqual(local.map(item=>[item.date,item.time,item.endDate,item.endTime]),[["2026-12-15","03:30","2026-12-15","04:45"]]);
    assert.equal((await linkExisting(local[0].version)).statusCode,200);
    const converted=(await calendarApp.inject({url:base+"service-events/"+targetEvent+"/calendar-links"})).json();
    assert.deepEqual(converted.map(item=>[item.endDate,item.endTime]),[["2026-12-15","04:45"]]);
    assert.deepEqual(converted.map(item=>[item.date,item.time,item.originalStartAt]),[["2026-12-15","03:30","2026-12-14T21:30:00"]]);
    console.log("PASS appointment date rollover in local time, end time and original occurrence identity");
    console.log("PASS unlink after rescheduling, stale version, wrong event, read-only and record preservation");
    console.log("PASS existing appointment linking, version, private calendar, recurrence and date checks");
    console.log("PASS stale event rejection, all-day and overnight calendar links");
    console.log("PASS duplicate editor link rejection, intentional extra appointments and archived link replacement");
    console.log("PASS calendar creation, read-only, cancelled and missing event rejection, event links and calendar index");
    const seriesId=randomUUID(), templateId=randomUUID();
    await db.query(`
      CREATE TEMP TABLE service_plan_templates(id uuid,department_id uuid,positions jsonb,items jsonb,event_defaults jsonb,active boolean,calendar_id uuid,updated_at timestamptz DEFAULT now());
      ALTER TABLE church_calendar_appointment_exceptions ADD updated_by uuid, ADD updated_at timestamp, ADD UNIQUE(appointment_id,original_start);
      ALTER TABLE church_calendar_event_generations ADD id uuid, ADD template_id uuid, ADD actor_user_id uuid;
      ALTER TABLE service_events ADD kind text, ADD description text, ADD asset_ids uuid[],
        ADD recurrence_id uuid, ADD registration_enabled boolean, ADD registration_capacity integer, ADD registration_token text,
        ADD fact_definition_ids uuid[], ADD built_in_fact_keys text[], ADD responsible_contact_id uuid,
        ADD additional_responsible_contact_ids uuid[], ADD delegate_staffing boolean, ADD description_markdown text`);
    // Install the real cue identity trigger in the disposable session, without modifying public functions.
    const migration = async name => (await import("node:fs/promises")).readFile(new URL("../migrations/"+name,import.meta.url),"utf8");
    const identitySql = await migration("147_shared_agenda_item_visibility.sql");
    const notesSql = await migration("155_service_agenda_group_notes.sql");
    const identity = identitySql.slice(identitySql.indexOf("CREATE OR REPLACE FUNCTION identify_shared_agenda_items"),
      identitySql.indexOf("CREATE OR REPLACE FUNCTION shared_event_agenda_plan"));
    const trigger = notesSql.slice(notesSql.indexOf("CREATE FUNCTION ensure_service_agenda_item_ids"),
      notesSql.indexOf("CREATE FUNCTION remove_orphan_service_agenda_group_notes"));
    await db.query("ALTER TABLE service_events ADD shared_agenda_source_id uuid;");
    await db.query((identity + trigger).replaceAll("identify_shared_agenda_items(", "pg_temp.identify_shared_agenda_items(")
      .replaceAll("ensure_service_agenda_item_ids(", "pg_temp.ensure_service_agenda_item_ids("));
    const templateCueId=randomUUID();
    const cue = { title:"Sound check", durationMinutes:5, notes:"Check both microphones", position:"Audio",
      responsiblePositions:["Audio"], section:"Setup" };
    await db.query(`INSERT INTO service_plan_templates VALUES($1,$2,'[{"name":"Audio","category":"Tech"}]',$3,null,true,null)`,
      [templateId,dept,JSON.stringify([{...cue,agendaItemId:templateCueId}])]);
    await db.query(`INSERT INTO church_calendar_appointments(id,calendar_id,department_id,title,starts_at,ends_at,all_day,recurrence,time_zone,description,description_markdown)
      VALUES($1,$2,$3,'Series','2026-12-01 10:00','2026-12-01 11:00',false,
      '{"frequency":"manual","dates":["2026-12-01","2026-12-02","2026-12-03"]}','Europe/Zurich','','')`,[seriesId,publicId,dept]);
    await db.query(`INSERT INTO church_calendar_appointment_exceptions(appointment_id,original_start,cancelled,overrides) VALUES
      ($1,'2026-12-02 10:00',true,'{}'),($1,'2026-12-03 10:00',false,'{"title":"Advent","place":"Chapel","startsAt":"2026-12-04T12:00","endsAt":"2026-12-04T13:00"}')`,[seriesId]);
    await db.query("INSERT INTO church_calendar_extra_dates VALUES($1,'2026-12-03 15:00','2026-12-04 00:30')",[seriesId]);
    const generate = (originalStartAt,preview=true,expectedSchedule,selectedSchedules,registrationEnabled,plan=templateId,templateRevision) => calendarApp.inject({method:"POST",url:base+"appointments/"+seriesId+"/service-events",
      payload:{originalStartAt,expectedSchedule,selectedSchedules,registrationEnabled,templateRevision,throughDate:originalStartAt?.slice(0,10) ?? "2026-12-03",templateId:plan,kind:"service",preview}});
    const selected="2026-12-03T10:00:00";
    const accentedId=randomUUID();
    await db.query("INSERT INTO service_plan_templates VALUES($1,$2,$3,$4,null,true,null)",
      [accentedId,dept,JSON.stringify([{name:"Prédication"}]),JSON.stringify([{...cue,position:"PRE\u0301DICATION",responsiblePositions:["Pre\u0301dication"]}])]);
    const accented=await generate(selected,true,undefined,undefined,false,accentedId);
    assert.equal(accented.statusCode,200,accented.body);
    const one=await generate(selected);
    assert.equal(one.statusCode,200,one.body);
    assert.equal(one.json().originalStartAt,selected);
    assert.equal(one.json().planned,1);
    assert.equal(one.json().occurrence.date,"2026-12-04");
    assert.equal((await generate("2026-12-02T10:00")).json().skippedCancelled,1);
    assert.equal((await generate("2026-12-03T11:00",false)).statusCode,400);
    assert.equal((await generate("2026-12-03T15:00")).json().occurrence.startTime,"15:00");
    assert.equal((await generate(selected,false)).statusCode,409);
    await db.query(`UPDATE church_calendar_appointment_exceptions SET overrides=overrides || '{"endsAt":"2026-12-04T13:30"}' WHERE appointment_id=$1 AND NOT cancelled`,[seriesId]);
    assert.equal((await generate(selected,false,one.json().schedule)).statusCode,409);
    const refreshed=(await generate(selected)).json();
    assert.equal(refreshed.occurrence.endTime,"13:30");
    const {servicePlanTemplateRevisionSql}=await import("../src/service-plan-template-metadata.ts");
    const revision=async()=> (await db.query("SELECT "+servicePlanTemplateRevisionSql+" FROM service_plan_templates WHERE id=$1",[templateId])).rows[0].revision;
    const oldRevision=await revision();
    await db.query("UPDATE service_plan_templates SET updated_at=updated_at+interval '1 second' WHERE id=$1",[templateId]);
    for (const preview of [true,false]) {
      const stale=await generate(selected,preview,refreshed.schedule,undefined,false,templateId,oldRevision);
      assert.equal(stale.statusCode,409,stale.body);
      assert.match(stale.body,/service template changed/);
    }
    assert.equal((await db.query("SELECT id FROM service_events WHERE recurrence_id=$1",[seriesId])).rowCount,0);
    const newAppointment={requireUnlinkedCalendar:undefined,linkedEventId:undefined,internalOnly:false,createEventTemplateId:templateId,
      title:"Template check",startsAt:"2026-12-22T10:00:00",endsAt:"2026-12-22T11:00:00"};
    const overnight={...newAppointment,title:"Night vigil",startsAt:"2026-12-31T23:00:00",endsAt:"2027-01-01T00:30:00",templateRevision:await revision()};
    for(const endsAt of ["2027-01-01T23:00:00","2027-01-02T00:30:00"]) {
      const rejected=await create({...overnight,endsAt});
      assert.equal(rejected.statusCode,400,rejected.body);
    }
    const vigil=await create(overnight);
    assert.ok([200,201].includes(vigil.statusCode),vigil.body);
    const readTimes = async id => (await db.query("SELECT event_date::text,start_time::text,end_time::text FROM service_events WHERE id=$1",[id])).rows[0];
    assert.deepEqual(await readTimes(vigil.json().linkedEventId),{event_date:"2026-12-31",start_time:"23:00:00",end_time:"00:30:00"});
    const staleAppointment=await create({...newAppointment,templateRevision:oldRevision});
    assert.equal(staleAppointment.statusCode,409,staleAppointment.body);
    assert.match(staleAppointment.body,/service template changed/);
    assert.equal((await db.query("SELECT id FROM church_calendar_appointments WHERE title='Template check'")).rowCount,0);
    const createdAppointment=await create({...newAppointment,templateRevision:await revision()});
    assert.ok([200,201].includes(createdAppointment.statusCode),createdAppointment.body);
    const newService=(await db.query("SELECT positions,time_plan FROM service_events WHERE id=$1",[createdAppointment.json().linkedEventId])).rows[0];
    assert.deepEqual(newService.positions,[{name:"Audio",category:"Tech"}]);
    assert.equal(newService.time_plan[0].position,"Audio");
    assert.notEqual(newService.time_plan[0].agendaItemId,templateCueId);
    const applied=await generate(selected,false,refreshed.schedule,undefined,false,templateId,await revision());
    assert.equal(applied.statusCode,200,applied.body);
    assert.equal(applied.json().created,1);
    const storedId=(await db.query("SELECT id FROM service_events WHERE recurrence_id=$1",[seriesId])).rows[0].id;
    assert.deepEqual(applied.json().generated,[{original:selected,title:"Advent",location:"Chapel",eventId:storedId,date:"2026-12-04",startTime:"12:00",allDay:false}]);
    const generatedService=(await db.query("SELECT positions,time_plan FROM service_events WHERE id=$1",[storedId])).rows[0];
    assert.deepEqual(generatedService.positions,[{name:"Audio",category:"Tech"}]);
    const generatedCueId=generatedService.time_plan[0].agendaItemId;
    assert.match(generatedCueId,/^[0-9a-f-]{36}$/);
    assert.notEqual(generatedCueId,templateCueId);
    assert.deepEqual(generatedService.time_plan,[{...cue,agendaItemId:generatedCueId}]);
    assert.equal((await generate(selected,false)).json().alreadyLinked,1);
    assert.equal((await generate()).json().planned,2);
    assert.deepEqual((await db.query("SELECT title,location,event_date::text,positions->0->>'name' AS role FROM service_events WHERE recurrence_id=$1",[seriesId])).rows,
      [{title:"Advent",location:"Chapel",event_date:"2026-12-04",role:"Audio"}]);
    console.log("PASS single occurrence generation, moved dates, extra dates, cancellations, repeat and bulk preview");
    await db.query(`ALTER TABLE church_groups ADD description text, ADD starts_on date, ADD ends_on date;
      CREATE TEMP TABLE group_join_requests(id uuid)`);
    const signupGroups=(preview=false,expectedDates,selectedOnly=false)=>calendarApp.inject({method:"POST",url:base+"appointments/"+seriesId+"/registration-groups"+(preview?"/preview":selectedOnly?"/selected":""),payload:{throughDate:"2026-12-03",expectedDates}});
    assert.equal((await signupGroups(true)).statusCode,403);
    assert.equal((await signupGroups()).statusCode,403);
    manageGroups=true;
    const previewGroups=await signupGroups(true);
    assert.equal(previewGroups.statusCode,200,previewGroups.body);
    const dates=previewGroups.json().eligible.map(({original,startsAt})=>original+"/"+startsAt);
    assert.equal(dates.length,3);
    assert.ok(dates.includes(selected+"/2026-12-04T12:00:00"));
    await db.query(`UPDATE church_calendar_appointment_exceptions SET overrides=overrides || '{"startsAt":"2026-12-04T12:30"}' WHERE appointment_id=$1 AND NOT cancelled`,[seriesId]);
    assert.equal((await signupGroups(false,dates)).statusCode,409);
    assert.equal((await db.query("SELECT * FROM church_groups WHERE department_id=$1 AND status='draft'",[dept])).rowCount,0);
    const refreshedDates=(await signupGroups(true)).json().eligible.map(({original,startsAt})=>original+"/"+startsAt);
    const movedDates=refreshedDates.filter(date=>date.startsWith(selected+"/"));
    assert.equal((await signupGroups(false,[],true)).statusCode,400);
    assert.equal((await signupGroups(false,[...movedDates,...movedDates],true)).statusCode,400);
    assert.equal((await signupGroups(false,dates,true)).statusCode,409);
    const groupsResult=await signupGroups(false,movedDates,true);
    assert.equal(groupsResult.statusCode,200,groupsResult.body);
    const drafts=groupsResult.json().generated;
    assert.equal(drafts.length,1);
    assert.equal(groupsResult.json().skippedCancelled,1);
    const movedGroup=drafts.find(group=>group.original===selected);
    assert.equal(movedGroup.startsAt,"2026-12-04T12:30:00");
    const savedGroups=await db.query(`SELECT g.status,g.public_signup_enabled,g.starts_on::text,e.overrides->>'linkedEventId' AS service
      FROM church_groups g JOIN church_calendar_appointment_exceptions e ON e.overrides->>'signupGroupId'=g.id::text
      WHERE e.appointment_id=$1 AND g.id=$2`,[seriesId,movedGroup.groupId]);
    assert.deepEqual(savedGroups.rows,[{status:"draft",public_signup_enabled:false,starts_on:"2026-12-04",service:storedId}]);
    assert.equal((await signupGroups(false,movedDates,true)).statusCode,409);
    const remaining=(await signupGroups(true)).json().eligible;
    assert.deepEqual(remaining.map(item=>item.original),["2026-12-01T10:00:00","2026-12-03T15:00:00"]);
    assert.equal((await signupGroups()).json().generated.length,2);
    assert.deepEqual((await signupGroups()).json().generated,[]);
    console.log("PASS registration draft links, permission, moved date, disabled signup and existing service preservation");
    await db.query(`UPDATE church_calendar_appointment_exceptions SET overrides=overrides || '{"internalOnly":true}'
      WHERE appointment_id=$1 AND original_start='2026-12-01 10:00'`,[seriesId]);
    const serviceChoices=(await generate()).json().dates;
    assert.deepEqual(serviceChoices.map(item=>item.allowsPublicSignup),[false,true]);
    assert.equal((await generate(undefined,false,undefined,serviceChoices.map(item=>item.schedule),true)).statusCode,400);
    assert.equal((await generate(undefined,true,undefined,[serviceChoices[1].schedule],true)).statusCode,200);
    assert.equal(serviceChoices.length,2);
    const extraSchedule=serviceChoices[1].schedule;
    assert.equal((await generate(undefined,false,undefined,[])).statusCode,400);
    assert.equal((await generate(undefined,false,undefined,[extraSchedule,extraSchedule])).statusCode,400);
    await db.query("UPDATE church_calendar_appointments SET place='Hall' WHERE id=$1",[seriesId]);
    assert.equal((await generate(undefined,false,undefined,[extraSchedule])).statusCode,409);
    await db.query("UPDATE church_calendar_appointments SET place=null WHERE id=$1",[seriesId]);
    const extraPreview=(await generate(undefined,true,undefined,[extraSchedule])).json();
    assert.equal(extraPreview.planned,1);
    assert.equal(extraPreview.dates[0].original,"2026-12-03T15:00:00");
    const extraCreated=(await generate(undefined,false,undefined,[extraSchedule])).json();
    assert.equal(extraCreated.created,1);
    assert.deepEqual(await readTimes(extraCreated.generated[0].eventId),{event_date:"2026-12-03",start_time:"15:00:00",end_time:"00:30:00"});
    const extraPlan=(await db.query("SELECT time_plan FROM service_events WHERE id=$1",[extraCreated.generated[0].eventId])).rows[0].time_plan;
    assert.match(extraPlan[0].agendaItemId,/^[0-9a-f-]{36}$/);
    assert.equal(new Set([extraPlan[0].agendaItemId,generatedCueId,templateCueId]).size,3);
    assert.equal(extraCreated.generated[0].original,extraPreview.dates[0].original);
    assert.equal((await generate(undefined,false,undefined,[extraSchedule])).statusCode,409);
    assert.equal((await generate()).json().dates[0].original,"2026-12-01T10:00:00");
    const secondTemplate = randomUUID();
    await db.query(`INSERT INTO service_plan_templates VALUES($1,$2,'[{"name":"Music"}]','[]',null,true,null)`,[secondTemplate,dept]);
    const remainingSchedules = [serviceChoices[0].schedule];
    const nextPreview = await generate(undefined,true,undefined,remainingSchedules,false,secondTemplate);
    assert.equal(nextPreview.statusCode,200,nextPreview.body);
    assert.equal(nextPreview.json().planned,1);
    const nextCreated = await generate(undefined,false,undefined,remainingSchedules,false,secondTemplate);
    assert.equal(nextCreated.statusCode,200,nextCreated.body);
    const roles = await db.query("SELECT id,positions->0->>'name' AS role FROM service_events WHERE id=ANY($1::uuid[])",
      [[extraCreated.generated[0].eventId,nextCreated.json().generated[0].eventId]]);
    const roleByEvent = new Map(roles.rows.map(row=>[row.id,row.role]));
    assert.equal(roleByEvent.get(extraCreated.generated[0].eventId),"Audio");
    assert.equal(roleByEvent.get(nextCreated.json().generated[0].eventId),"Music");
    assert.equal((await generate()).json().planned,0);
    console.log("PASS selected service dates, distinct templates, stale times, extra date and repeat rejection");
    const { setServerModuleEnabled } = await import("../src/modules/module-sdk.ts");
    setServerModuleEnabled("resource-scheduler",true);
    await db.query(`ALTER TABLE departments ADD enabled_modules text[] DEFAULT ARRAY['resource-scheduler'];
      ALTER TABLE bookable_resources ADD active boolean DEFAULT true, ADD requires_approval boolean DEFAULT true;
      ALTER TABLE resource_bookings ADD updated_at timestamptz DEFAULT now(), ADD source_system text,
        ADD quantity integer DEFAULT 1, ADD is_intake_request boolean DEFAULT false, ADD lead_in_minutes int DEFAULT 30, ADD cleanup_minutes int DEFAULT 15;
      CREATE TEMP TABLE resource_booking_series_occurrences(resource_booking_id uuid,department_id uuid,series_id uuid,occurrence_starts_at timestamptz);
      CREATE TEMP TABLE resource_booking_series(id uuid,department_id uuid,recurrence jsonb,time_zone text,all_day_date date,starts_at timestamptz,ends_at timestamptz);
      CREATE TEMP TABLE resource_booking_series_occurrence_overrides(series_id uuid,resource_booking_id uuid);
      CREATE TEMP TABLE resource_scheduler_settings(resource_id uuid,department_id uuid,total_units int);
      CREATE TEMP TABLE resource_scheduler_audit(id uuid,department_id uuid,actor_user_id uuid,action text,booking_id uuid,details jsonb,series_id uuid)`);
    const meeting=randomUUID(), reservation=randomUUID(), day=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
    await db.query(`INSERT INTO church_calendar_appointments(id,calendar_id,department_id,title,starts_at,ends_at,all_day,time_zone)
      VALUES($1,$2,$3,'Rehearsal',$4,$5,false,'UTC')`,[meeting,publicId,dept,day+"T11:00:00",day+"T12:00:00"]);
    const timing={expectedStatus:"requested",previousStart:day+"T10:00:00Z",previousEnd:day+"T11:00:00Z",
      startsAt:day+"T11:00:00Z",endsAt:day+"T12:00:00Z",leadInMinutes:30,cleanupMinutes:15};
    await db.query(`INSERT INTO resource_bookings(id,resource_id,department_id,requested_by,status,purpose,starts_at,ends_at)
      VALUES($1,$2,$3,$4,'requested','Rehearsal',$5,$6)`,[reservation,publicId,dept,viewer,timing.previousStart,timing.previousEnd]);
    await db.query("INSERT INTO church_calendar_resource_links VALUES($1,$2,$3,$4)",[meeting,reservation,viewer,day+"T11:00:00"]);
    const align = extra=>calendarApp.inject({method:"PUT",url:base+"appointments/"+meeting+"/occurrences/"+day+"T11:00:00/resource-bookings/"+reservation+"/time",payload:{...timing,...extra}});
    assert.equal((await align()).statusCode,403);
    manageResources=true;
    const staleCancellation=await calendarApp.inject({method:"PUT",url:base+"appointments/"+meeting+"/occurrences/"+day+
      "T11:00:00/resource-bookings/"+reservation+"/status",payload:{expectedStatus:"approved",status:"cancelled"}});
    assert.equal(staleCancellation.statusCode,409,staleCancellation.body);
    for (const change of [{startsAt:timing.previousStart},{previousEnd:timing.endsAt},{cleanupMinutes:10},{expectedStatus:"approved"}]) {
      const response=await align(change);
      assert.equal(response.statusCode,409,response.body);
    }
    const bookingSeries=randomUUID();
    await db.query("INSERT INTO resource_booking_series_occurrences VALUES($1,$2,$3,$4)",[reservation,dept,bookingSeries,timing.previousStart]);
    await db.query(`INSERT INTO resource_booking_series VALUES($1,$2,'{"frequency":"weekly"}','UTC',null,$3,$4)`,
      [bookingSeries,dept,timing.previousStart,timing.previousEnd]);
    assert.equal((await align()).statusCode,409);
    await db.query(`UPDATE resource_booking_series SET recurrence='{"frequency":"once"}'`);
    const capacity = await (await import("node:fs/promises")).readFile(new URL("../src/modules/resource-scheduler/migrations/012_churchtools_capacity.sql",import.meta.url),"utf8");
    await db.query(capacity.replace("FUNCTION enforce_resource_scheduler_capacity()", "FUNCTION pg_temp.enforce_resource_scheduler_capacity()"));
    await db.query("CREATE TRIGGER capacity BEFORE UPDATE ON resource_bookings FOR EACH ROW EXECUTE FUNCTION pg_temp.enforce_resource_scheduler_capacity()");
    const conflictId=randomUUID();
    await db.query(`INSERT INTO resource_bookings(id,resource_id,department_id,status,starts_at,ends_at,lead_in_minutes,cleanup_minutes)
      VALUES($1,$2,$3,'approved',$4,$5,0,0)`,[conflictId,publicId,dept,day+"T12:05:00Z",day+"T13:00:00Z"]);
    const blocked=await align();
    assert.equal(blocked.statusCode,409,blocked.body);
    assert.match(blocked.body,/conflicts/);
    await db.query("DELETE FROM resource_bookings WHERE id=$1",[conflictId]);
    await db.query("UPDATE resource_bookings SET status='approved' WHERE id=$1",[reservation]);
    const aligned=await align({expectedStatus:"approved"});
    assert.equal(aligned.statusCode,200,aligned.body);
    assert.equal(aligned.json().status,"requested");
    assert.equal((await align()).statusCode,409);
    assert.equal(+(await db.query("SELECT occurrence_starts_at FROM resource_booking_series_occurrences")).rows[0].occurrence_starts_at,Date.parse(timing.startsAt));
    assert.equal(+(await db.query("SELECT ends_at FROM resource_booking_series")).rows[0].ends_at,Date.parse(timing.endsAt));
    const after=(await db.query("SELECT * FROM resource_bookings WHERE id=$1",[reservation])).rows[0];
    assert.deepEqual([+after.starts_at,+after.ends_at,after.lead_in_minutes,after.cleanup_minutes,after.status],
      [Date.parse(timing.startsAt),Date.parse(timing.endsAt),30,15,"requested"]);
    assert.equal((await db.query("SELECT * FROM resource_scheduler_audit WHERE booking_id=$1 AND action='booking_rescheduled'",[reservation])).rowCount,1);
    console.log("PASS calendar booking time alignment, permissions, stale dates and buffers, capacity, renewed approval, series, audit and replay");
    // Use PostgreSQL as an independent reference for Zurich's next short or long day.
    const transitions = (await db.query(`WITH days AS (
      SELECT current_date+n AS d FROM generate_series(10,364) n
    ), windows AS (
      SELECT d, d::timestamp AT TIME ZONE 'Europe/Zurich' AS start,
        (d+1)::timestamp AT TIME ZONE 'Europe/Zurich' AS finish FROM days
    ) SELECT d::text AS local_day,(d+1)::text AS next_day,start,finish FROM windows
      WHERE finish-start<>interval '24 hours' ORDER BY d`)).rows;
    assert.ok(transitions.length);
    let previousStart=timing.startsAt, previousEnd=timing.endsAt;
    for (const {local_day,next_day,start,finish} of transitions) {
      const originalStart=local_day+"T00:00:00";
      await db.query("UPDATE church_calendar_appointments SET all_day=true,time_zone='Europe/Zurich',starts_at=$2,ends_at=$3 WHERE id=$1",
        [meeting,originalStart,next_day+"T00:00:00"]);
      await db.query("UPDATE church_calendar_resource_links SET occurrence_start=$2 WHERE resource_booking_id=$1",[reservation,originalStart]);
      await db.query("UPDATE resource_booking_series SET time_zone='Europe/Zurich',all_day_date=(starts_at AT TIME ZONE 'Europe/Zurich')::date WHERE id=$1",[bookingSeries]);
      const submitDay = endsAt=>calendarApp.inject({method:"PUT",url:base+"appointments/"+meeting+"/occurrences/"+originalStart+
        "/resource-bookings/"+reservation+"/time",payload:{...timing,previousStart,previousEnd,startsAt:start.toISOString(),endsAt}});
      await db.query("UPDATE resource_booking_series SET time_zone='Invalid/Zone' WHERE id=$1",[bookingSeries]);
      const invalidZone=await submitDay(finish.toISOString());
      assert.equal(invalidZone.statusCode,409,invalidZone.body);
      assert.match(invalidZone.json().error,/time zone/);
      await db.query("UPDATE resource_booking_series SET time_zone='Europe/Zurich' WHERE id=$1",[bookingSeries]);
      const wrongDay=await submitDay(new Date(+start+86400000).toISOString());
      assert.equal(wrongDay.statusCode,409,wrongDay.body);
      const dayResult=await submitDay(finish.toISOString());
      assert.equal(dayResult.statusCode,200,dayResult.body);
      const savedDay=(await db.query("SELECT starts_at,ends_at,all_day_date::text AS local_day FROM resource_booking_series WHERE id=$1",[bookingSeries])).rows[0];
      assert.deepEqual([+savedDay.starts_at,+savedDay.ends_at,savedDay.local_day],[+start,+finish,local_day]);
      previousStart=start.toISOString();
      previousEnd=finish.toISOString();
    }
    console.log("PASS Zurich all-day rescheduling across daylight saving",transitions.map(row=>(row.finish-row.start)/3600000));
  } finally { await calendarApp.close(); }
} finally {
  await db.query("ROLLBACK");
  await db.end();
}
