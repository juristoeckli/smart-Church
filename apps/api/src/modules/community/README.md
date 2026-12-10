# Community module

The Community module owns group directory and signup routes used by the core Groups page, alongside community posts and resource bookings.

## Group lifecycle and directory views

Local groups have a lifecycle status (`active`, `draft`, `ended`, or `archived`) and optional inclusive start/end dates. Dates are metadata; the system does not automatically change a group's status when a date passes. The API defaults older/create requests without a status to `active` and without dates to `null`, and rejects end dates earlier than start dates. Existing groups are migrated as active with no dates.

Managers can filter the directory by lifecycle status and name, edit dates/status, and save named per-user, per-location combinations of those filters. Saving another view with the same name updates it. Views do not contain group IDs and are not included in standby snapshots. The migration retains the earlier `source_filter` column for installations upgraded from the first saved-view release; the current API uses `status_filter`.

Draft and archived groups are hidden from Check-in choices and are rejected by Check-in roster/pickup mutations. Church Calendar group choices and public-signup selectors only offer active groups. Public group signup endpoints also require active status, and moving a group out of active disables and revokes its public signup token. Calendar-generated registration groups are draft and date-bounded until a manager activates them. Historical group links and administrative group-operation screens may still show ended or archived groups.

Groups also have an optional location-scoped type label (up to 80 characters). Managers can set it on local groups; it appears on directory cards and details, participates in text search, and can be used as a directory filter. Saved per-user views now include this optional type filter alongside name and lifecycle status. Existing saved views migrate with an empty type filter, preserving their previous behavior. Groups can have an empty type. Imported groups keep the source type label when the provider exposes it.

The Groups UI treats source-managed fields on ChurchTools and Elvanto groups as read-only. Existing imports receive the database default `active`; source sync does not currently map lifecycle status or dates from either provider, so those values are not authoritative external data. The application does not currently synchronize lifecycle edits back to those providers.

Core standby snapshots include `church_groups` through the core snapshot's `SELECT *`. Snapshot schema version 8 carries lifecycle columns. Restore accepts earlier core snapshots (versions 1–7) and supplies `active`/null date defaults for older group rows. Per-user directory views are local preference records and are not replicated.

## Group tags

Groups managers can create, rename, recolor, describe, and delete tags for the selected location. They can assign existing tags to a group or create a tag and assign it in one save. Assignments on imported groups are managed locally. A tag keeps its ID when it is renamed, and deletion removes its group assignments and saved-view filters.

Signed-in location members see assigned tags in the Groups directory. They can filter the list to groups matching any selected tag and save that selection with other view preferences. The Community standby snapshot carries tag definitions and assignments with their stable IDs.

## Group visibility

Core stores native group visibility and location-scoped viewer grants. Existing records with no configured mode keep their signed-in location audience. Public groups can qualify for an anonymous projection while active. Restricted visibility recognizes active membership, Groups managers, and individual viewer grants. Hidden visibility recognizes Groups managers and individual viewer grants. Drafts with public or internal visibility are restricted until activation. Existing public signup links continue to use their own controls.

The Groups directory, Hierarchy, People, Search, Feed, Chat, Wiki and Check-in apply this policy. Calendar, Group Operations, Reports, staffing, Finance and Resource Scheduler also check visibility when they show or accept linked groups. Existing booking and staffing eligibility rules still apply. Duplicated groups retain the source visibility and start with an empty viewer list. Groups managers can edit the visibility mode and viewer grants from the group details, including for imported groups whose source data stays read-only. Settings saves check for concurrent changes. Managers can copy the public link for an active public group. The link displays the group name, description and location name, and closes when the group loses active public status. It uses a separate projection from public signup.

ChurchTools daily sync and guided migration read the source group visibility and lifecycle by verified provider identity. Groups managers can follow the observed source policy or save a local override, including the legacy location audience. Refreshes preserve local overrides and viewer grants. A source-published group page requires active status and a verified anonymous ChurchTools projection. An explicit denial revokes that projection. Core standby preserves policy ownership and the ChurchTools module carries source observations.

## Managed Website Groups

Site administrators can publish a Groups page from **Groups → Website Groups**. The page can use cards or a list, with a configurable number of groups per page. Administrators choose which existing group categories, target groups, and age groups visitors can filter by. Visitors can combine those filters with a text search and open the group's public profile or its currently open public signup form.

The initial import and later refreshes run manually or every 30 minutes while the page is enabled. Only active public groups qualify. The directory reads the live public name and description from an explicit local visibility setting or a verified anonymous ChurchTools result. It immediately drops groups that lose public access. The import stores group IDs and does not copy membership or meeting addresses. Standby replication preserves the page settings and imported IDs for each location.

Site administrators can use **Website group previews** to set a website-only title or description, hide a group from the directory, or reset it to its original public text. They can open the original group from the editor. Overrides remain attached to the group through temporary withdrawal or reimport, and they are kept with their revisions during standby replay. Hidden groups are removed before the visitor search and page limits.

Use **Standalone website groups** to create, edit, duplicate, publish, and withdraw entries created for the website. A standalone entry can include a weekday, start time, meeting place or public address, and location categories or audience selections. Its public detail page can link an existing native public signup form while the form is open. Standalone and imported groups use the same visitor search, filters and pagination. Standby copies the authored entries and their publication state.

## Managed group types

Groups managers can define a location's types with singular and plural labels, a short code, color, description and display order. A manager can adopt an existing native label so its groups retain their type and existing filters keep matching. Managed types have separate stable IDs and display labels. Renaming a catalog entry preserves its group assignments and the underlying label used by existing integrations.

Readers can open a type from the directory, share a link to that type, or include it in a saved view. Managers can assign an active type while creating or editing a group, or in a bulk update. Archived types remain visible for groups already using them. Imported groups retain their source-managed type labels. Community standby includes the managed catalog.

Each managed type can define reusable leadership and participation roles with a name, abbreviation, visibility and display order. Roster and People bulk edits use a stable role ID. Existing members retain the role label after a rename, archive or change of group type. An active, visible participation role can be the default for eligible public admissions. A role can link to a location's Growth Trajectory step. People and Groups management access is required to configure that link. Community standby carries both the definitions and the assignment IDs.

Managers can require an active leader for active native groups of a type. They can choose a leader when creating an active group, or use a draft while preparing the roster. Active groups retain at least one active leader across roster changes, contact archiving and standby restore. Managers can also let People managers with Groups permissions choose active native groups of that type during person creation. A new person and their initial memberships are saved in one transaction, subject to the groups' capacity and participation defaults. Both settings default to disabled for existing types.

## Group categories

Groups managers can maintain a category catalog for each location and assign a category to one or several groups. They can select a category when creating a group or classify an imported group locally. Duplicate drafts carry the source group's category and tags. A bulk change checks every selected group's current category before applying any updates. Deleting a category clears its assignments and saved-view filters.

Readers can search by category name, sort by category, and filter to a category or to uncategorized groups. A saved view can combine a category filter with tags and other directory filters. Category definitions and assignments are included in the Community standby snapshot.

## Target and age groups

Groups managers maintain separate target and age catalogs for each location. They can add, rename, reorder, and delete choices. A group can have one target group and up to 50 age groups. Managers can enter the choices during creation or update selected groups in bulk. Duplicate drafts carry their source's audience choices.

Readers see available classifications in the group directory and can search by audience name. They can filter by one target group and by any selected age group, in combination with categories and tags. Named views save these filters. Direct category, target-group, and age-group links open the exact directory filter after the viewer signs in and the location is selected. Deleting a choice clears its assignments and removes it from saved filters. The Community standby snapshot preserves definitions, ordering, and assignments.

## Directory signup status

The signed-in directory distinguishes open, scheduled, closed, and unavailable native public signup using the same opening and closing rules as the public form. A signup filter combines with other directory controls and can be saved in a personal view or shared as a link to the current location. The directory refreshes at the next signup boundary and when an enabled link or schedule changes. Ordinary directory responses carry the state while signup tokens remain limited to Groups managers.

## Group favorites

Signed-in members can star or unstar a group in the directory or group details. The Favorites shelf opens saved groups directly and shows the most recently added first. Favorites belong to the signed-in account at the current location. Removing the group or that account’s location membership removes the favorite. Adding a favorite does not notify other members. Community standby snapshot version 15 preserves favorites and resolves owners through the replicated location memberships.

## Custom group information

Groups managers can define fields that describe the group itself. Supported types are short text, multiline text, number, yes/no, date, local date and time, single choice, multiple choices, and either-or. An either-or field starts empty and accepts one option. After it is saved, an editor can switch to another option. Choice values use stable identifiers, so relabeling or reordering options preserves stored answers. Archiving a field hides it and retains its existing answers. A used option can be removed after its values are cleared.

Each field can be visible to signed-in location members, active members of the group, active group leaders, or Groups managers. Authorized leaders can edit the fields they can see on their own active group. Groups managers can maintain fields and group values. Managers control the field definitions separately from group values. Revision checks detect concurrent changes. These fields are served from individual group details and excluded from the public and normal directory data. Community standby snapshot version 17 preserves definitions and values, including either-or selections.
