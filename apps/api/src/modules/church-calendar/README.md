# General Calendar module

The optional `church-calendar` module adds community, group and personal calendars alongside the existing service/event schedule. Its API and UI are discovered from this folder's `manifest.json` and the web module's `module.tsx` registration.

## Included workflows

- Create personal calendars and permission-controlled community/group calendars.
- Create, edit, archive and restore appointments with title, subtitle, description, place, web link, image, all-day and internal flags, tags, service-event links, approved resource-booking links, and public group signup links.
- Appointments can be assigned to a location People record using the “On behalf of” field. Searching and setting a person requires private People access; names and IDs are omitted from calendar responses for other viewers and are not included in public ICS feeds. Per-occurrence assignments are supported.
- Day, week, month, year and list views, calendar selection, date navigation and a compact month picker.
- Location members with Calendar access can set a personal, in-app reminder for a specific occurrence. Timed appointments use a lead time. All-day appointments use a preferred local clock time on the first saved calendar date, initially 09:00 in the viewer’s display time zone. The selected reminder zone stays fixed when the viewer changes their display preference. During a spring-forward gap the reminder shifts forward by the gap, and a repeated fall-back time uses the later instant. Notifications and the viewer’s event-reminder preference must be enabled. Reminders follow saved time changes for the same occurrence and are skipped if the occurrence is cancelled, removed, has passed, or the viewer loses access. A split series creates a new appointment, so choose a new reminder for the new series.
- Daily, weekly, monthly by date, monthly by weekday (first through fourth or last, every N months), yearly and manual-date recurrence with interval/end/count options, extra dates that can be reviewed and removed independently, per-occurrence exceptions, split-future edits and series-wide edits.
- Site-scoped records and location permission checks. Personal calendars are private to their owner; group calendars are visible to group members and calendar managers.
- Community calendars can issue a revocable tokenized iCalendar feed. The read-only feed includes only non-internal appointments on that community calendar, expands occurrences for the next year, and never includes personal or group calendars. Rotating the link invalidates the prior token.
- Access to a group calendar or ownership of a personal calendar allows creating a separate subscription link. Replace or revoke the link without affecting other subscribers. Feed access rechecks the subscribing account's current location membership, group access, and calendar ownership. Anyone with the link can read that feed while access is active. Internal appointments are excluded.
- Use the subscription link in an external calendar app for updates or download an iCalendar snapshot. The private subscription key is in the query string. Keep reverse proxy and observability logs configured to omit query strings on this endpoint.
- Series occurrences can override their linked service-event record using the existing occurrence exception mechanism.
- Linked service events open directly from Calendar. Community occurrences with native public event registration show the link, capacity and waitlist totals. Organizers use the linked event's existing registration and attendance controls.
- Waitlisted registrants can opt in to Smart-Church inbox notices using the private registration receipt and a signed-in account with the matching email and event location access. Promotion notices are in-app only. The receipt lets a registrant turn them off for any places still on the waitlist.
- Each seat in a public registration has a private receipt link. The receipt shows the seat’s current status and event time and location, with cancellation when available. A receipt never shows other seats or participant contact details.
- Resource staff with shared Calendar management access can book a single occurrence using its saved times. Calendar shows its resource, approval status, setup and cleanup times, and a link to the booking. Series-wide links remain visible on every date.
- Moving an occurrence keeps its booking link and flags differing times. Splitting a series carries links for original occurrence keys that still exist in the new series. Review any affected reservations in Resources after removing an appointment or changing its recurrence.
- Group managers can explicitly generate one local registration group for every recurring appointment occurrence through a chosen date (up to five years and 500 generated/extra dates). The groups are created unpublished to the public signup workflow, and public signup stays disabled until a group manager enables it. Per-occurrence group links live in the existing exception overrides, so other occurrence edits and cancellations are retained; rerunning skips linked or cancelled dates.
- Event managers can explicitly choose an active, location-scoped service-plan template and preview creation of one service event for each eligible recurring appointment occurrence through a chosen date (up to five years and 500 generated/extra dates). Managers with private People access can map template roles to People contacts before previewing; the API rechecks each location-scoped contact and role against the current template, then copies the validated assignments into generated event positions. Managers without private People access can generate the same events with unassigned positions. Confirmation creates events transactionally, copies the template's positions and service-plan items, and links each event through the existing per-occurrence exception override. Existing event links and cancelled occurrences are skipped; an audit row records the template, actor, appointment, date and created event.
- Appointments and individual series occurrences can link to a group with public signup enabled. The calendar shows a direct signup link to the existing group signup page; it does not create a separate registration roster or capacity for calendar events.
- Appointment images accept JPEG, PNG, GIF, or WebP up to 1 MiB; uploads validate file signatures, are location-scoped, and downloads follow the calendar's visibility rules.

Organizers can select a named time zone or follow the location time zone. Existing appointments follow the location zone. If the location zone is unrecognized, Calendar uses UTC. Recurring appointments keep their authored clock time and calendar date. Timed occurrences expose UTC instants and public iCalendar exports use those instants. The calendar labels times authored in another zone. All-day appointments use calendar dates.

Calendar can display timed appointments in their authored zones, the location zone, the device zone, or another named zone. Changing the display zone sorts and groups timed appointments by the displayed date, including occurrences that move across midnight. All-day dates stay on their authored calendar day. The editor continues to use saved appointment times and their authored zone. The display selection is remembered by this browser for this location.

The editor rejects timed values in a spring-forward gap. If a recurring date later lands in a gap, its start shifts forward by the gap and keeps its duration. A repeated fall-back time uses the later instant. Generated service events use the location clock and reject timed occurrences that cross midnight there.

## Managed Website Calendar

Site administrators can open General Calendar settings, approve individual public community calendars, and publish a Calendar page. They can choose a title, an import window of 1–366 days, and a display limit of 1–100 appointments. The window starts on the current date in the location’s time zone and includes ongoing appointments that overlap it.

**Import now** runs the same location-scoped refresh as the automatic 30-minute import. The refresh preserves original occurrence IDs and handles recurrence, extra dates, cancellations, and moves. A completed import reconciles entries that leave the source window. An incomplete import keeps entries that the refresh could not confirm.

Visitors can filter by approved calendar. The public page checks each imported entry against the current calendar and occurrence. Removing approval, revoking a public calendar, or making an occurrence internal or canceled hides it immediately. A moved appointment appears at its new time after a refresh. Website Calendar settings, publication IDs, and imported occurrence references are included in Calendar standby snapshots from v16.

## Follow-up parity work

The feed currently expands one year ahead and does not emit resource bookings, participant registration groups, or event staffing.

Generated service events leave public registration disabled by default. Managers can opt in for community appointments without internal occurrences and set an optional capacity per event. Each generated event gets its own link and uses the existing Services & events registration and waitlist. Existing linked events remain unchanged.

Remaining parity work includes calendar sharing controls beyond location roles. Generated service events include the appointment title, time, place and description. Images still need malware scanning and version history.
