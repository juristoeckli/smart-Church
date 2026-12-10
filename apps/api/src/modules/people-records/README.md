# People Records module

The optional `people-records` module adds location-scoped directory extensions to the existing Contacts table and now lets People managers edit core profile fields from the directory.

## Implemented

- Define location-specific text, date, yes/no, and choice fields; edit field label/options/required/active settings.
- Save per-person field values with per-location foreign keys and change-history entries.
- Search/filter the private directory by text and member/visitor status; export the filtered directory and custom fields as CSV.
- Save personal directory views by name, retaining text search, member/visitor status, up to 10 active custom-field filters combined with AND, and up to 20 selected directory columns. Text fields support case-insensitive contains or exact matching; date fields support before, after, on, and rolling last/next 7, 30, or 90 day windows evaluated against the server current date at query time; yes/no and choice fields use exact matching. Last-N windows include today and the prior N−1 dates; next-N windows cover tomorrow through today plus N. Core columns include record ID, first name, last name, email, phone, and status; active custom fields can also be selected. Views are private to their creator and active location, and saved columns determine which fields appear in CSV exports. Up to 10 relationship-type conditions can also be combined with AND, including “has” and “does not have” semantics; relationship types are validated against the active location.
- Export a selected profile as a UTF-8 vCard containing the person's name, email, and phone.
- Edit first name, last name, email, phone, and member/visitor status with before/after audit history.
- Select multiple visible directory rows and change member/visitor status in one atomic, location-scoped action. Each changed profile gets an audit entry, and the existing automatic group-membership rules run for the new status.
- Select up to 500 visible directory rows and set or clear one active custom field in a single location-scoped transaction. Choice, yes/no, date, and text values are validated against the field definition; required fields cannot be cleared, and each changed profile receives an audit entry.
- Record consent purpose, granted/pending/withdrawn state, optional expiry and notes, with actor and history metadata.
- Manage a location-scoped relationship-type catalog with forward and reverse labels; add typed relationships from a person profile, display the reverse label from the related person profile, and remove the shared stored relationship from either side. Reciprocal labels are computed at read time, so one typed fact is stored once. Existing free-text rows remain visible and deletable.
- View a person's audit history for custom field, consent, and relationship changes.
- Find likely duplicate pairs by matching email or normalized first/last name. Managers can review both keeper directions and merge a source record transactionally after resolving linked-data conflicts.
- Merge preview highlights conflicting core profile values, custom fields, dates, and duplicate memberships or attendance. The keeper's non-empty profile values are preserved; conflicting values require explicit confirmation. Email and phone are copied from the source only when blank on the keeper.
- Merge migrates contact foreign-key references only within the active location (including group/event rows whose location is derived through their parent), handles service position assignments stored in JSON, preserves the source snapshot in a merge audit, and records history on the keeper. References that cannot be proven location-scoped block the operation. Cross-location merges are rejected.
- Upload up to 500 CSV rows, map source columns to first name, last name, email, phone, and active location custom fields, then preview mapped values, validation failures, likely duplicates, and counts. Select explicit valid new rows and confirm creation; the server revalidates field types and choices, rechecks duplicates inside a transaction, writes custom field values with per-field history, and records per-record plus batch audit entries. Imported records default to visitor status.
- Save and read first-class birth date and wedding anniversary values under private People access. These are stored in a module-owned, location-scoped table and can be edited only with People management access.
- Edit structured postal addresses in the contact profile with People management access. Private People readers can open addresses in profiles, select address columns for directory and CSV views, and include addresses in vCard exports. People managers can map address columns in CSV imports, preview their values, and create selected contacts after the duplicate recheck. A duplicate merge keeps the chosen record’s address when both records have different addresses and requires confirmation before merging.
- The Reports module adds upcoming birthdays and upcoming wedding anniversaries (next 30 days); report access requires both Reports view and private People permission.

## Website People imports

Site administrators can open **Website People imports** in the People Records directory and approve a precise combination of group and role. Managed roles use stable IDs. Legacy and imported memberships use the same normalized role label the manager selected. A manual refresh is available after saving. Automatic refresh is optional and runs every 30 minutes when enabled.

The private draft list shows the current first and last name of eligible contacts. It omits people who are archived, leave an approved role, or belong to another location. The import cache holds contact IDs and timestamps. The encrypted standby snapshot preserves those references and the site's approvals. Publication requires a separate website action.

## Website People cards

Use **Website People cards** to create a standalone card or link one to an eligible private import draft. The editor can add a public role title and description, duplicate a card as a draft, publish, unpublish, or delete it. Standalone cards require confirmation that the person agreed to publication. Linked cards require the latest applicable **Website publication** consent in the person's People record. Their current eligibility and consent are checked again whenever the public page loads.

Both the site settings and the card control email and phone display. A page starts disabled. Once enabled, visitors can search permitted cards by the names and text displayed on the page. Editing published card content returns it to draft, and merging linked People records withdraws affected cards for review. Encrypted standby replay preserves the latest consent decision even when records are created within the same millisecond.

The website editor can upload a portrait copy with alternative text and credit. An independent site setting enables visitor portraits. Replacing the copy returns a card to draft, and removing the copy immediately removes the image. Portrait URLs check the live page, card, source eligibility, and consent. Website portraits are stored separately from private People attachments and can be restored from the encrypted standby snapshot.

Use **Website People topics** to manage public or private tags with stable link suffixes. Site administrators can assign tags to cards, choose which topics visitors can filter by, and independently limit the page to cards with any selected content tag. Visitor topic and search filters apply within that page selection. If the last selected content tag is deleted or made private, the page remains limited until an administrator changes its selection. The encrypted standby snapshot preserves the catalog, settings, and assignments.

Use **Website People sections** to publish independent selections of ordered cards, a website tag, or an exact native group role. Each section has its own link, card limit, and email, phone, and portrait display choices. Section choices can only narrow the site’s public field settings. Sections can be published separately from the overview. Every visit checks the cards’ current publication, eligibility, and consent. Image links check that the image belongs to a card within the current section selection and limit.

## Access and data boundaries

Read APIs require `people_view_private` or `people_manage` at the resolved location. Mutations require `people_manage`, CSRF validation, and location-scoped record queries. The module manifest also advertises `view` and `manage` grants. API responses do not include another location's records.

## Remaining workflows

- Contact creation and profile edits remain separate workflows; merging is available only from duplicate review and requires a People manager.
- CSV import does not support column mapping or rollback after confirmed creation. It accepts first_name/firstname, last_name/lastname, email, and phone columns; imported contacts default to visitor status.
- Merge reference migration follows relational foreign keys targeting `contacts.id` and the known `service_events.positions[].contactId` JSON reference. Rows in other locations are never rewritten; an unscoped foreign-key reference blocks deletion rather than being changed. Informal references without a foreign key or this recognized JSON shape are not discoverable; review deployments for custom modules before merging.
- Change history records module-managed fields, consent and relationship changes, and edits made through this profile editor; other base contact writes are outside its audit trail.
- Legacy free-text relationship rows remain readable but are not converted into catalog types automatically and cannot be selected by relationship-type filters. Typed relationships use one forward stored row with a computed reverse display. Finer-grained relationship privacy rules remain unavailable.
- Consent entries are append-only; withdrawing consent is represented by a new entry, and no retention/export automation is included.
- Bulk edits cover custom fields and member/visitor status; built-in profile attributes such as contact details are not batch editable. Configurable access partitioning within a location is also absent. Filters on distinct fields are supported; selecting the same custom field twice in one view is rejected. The directory keeps the person's name visible as its row identity even when first/last-name columns are unchecked.
- Anniversary reports cover only the next 30 days and do not schedule notifications. Birthday exports intentionally omit age.

The directory and CSV export can filter by active membership in a specific active group or any active group of a selected type at the current location. When both filters are set, the same group must match both. Saved directory views retain the filters. If a saved group or type becomes unavailable, the filter continues to apply until cleared.

Directory, saved views, and CSV support an exact group membership role filter (case-insensitive). When group, group type and role are combined, all filters apply to the same active membership.

People managers can archive or restore a person from their profile. The archive list and its CSV export honor the same filters. Archiving keeps the location contact, linked records, and audit history. Default directory and global search results exclude archived people. Imports continue checking all contacts for duplicates, including archived records.

Profiles support up to 50 private attachments of up to 10 MiB each. The attachment list and downloads require private People access at the selected location. People managers can upload or permanently delete files on active profiles. Archiving retains attachments and allows authorized downloads, and merging transfers attachments to the keeper if the combined count fits the limit. Permanent contact deletion removes the attached files. Uploads and removals record metadata-only history entries.

Attachment bytes are held in the People Records PostgreSQL table and included in database backups. Logical full-site Sync remains unavailable when People Records is enabled because the module does not have a replication adapter.

The directory statistics panel counts all matching active or archived contacts before the page limit. It reports totals, member and visitor counts, and how many people have email and phone details. It uses the same location and filters as the displayed directory.

People managers can also archive or restore up to 500 visible selected contacts in one operation. The API rejects a selection that includes contacts outside the location and writes a history entry for each changed contact.

People can update a saved view with the current filters, sort, and columns, or rename the view without changing its stored criteria. Views remain private to their owner and location.

The directory shows 100 people per page. Changing location, archive mode, filters, or sort returns to the first page. Bulk actions apply to selected rows on the current page. API clients may supply `page` (one-based) and `pageSize` (1–500); callers that omit both keep the first 500 rows and the same response format. CSV still exports up to 5,000 matching people independently of page navigation.

People managers can add optional first contact date, nationality, and marital status fields from the Fields tab. These presets use the same private profile, directory filters, saved views, CSV mapping, and audit behavior as custom fields. Adding a preset does not replace a field that already uses the same key.

People managers can restrict an individual custom field to People managers at that location. Existing fields retain visibility to private People readers until explicitly changed. The rule applies to the field definition, profile and directory values, filters, CSV, merge previews, field history, and ad hoc Reports. Saved views and reports that reference restricted fields remain stored and are available only to users who can see those fields. The setting applies to custom fields.

The profile History tab combines the person's recorded changes with accessible group membership changes. It filters by category and location-local dates, shows the actor and before/after information when available, and loads older entries in pages of 50. The timeline uses the same restrictions as custom fields and the profile's group memberships panel. The original history endpoint keeps its existing response format.

People managers can create a mailing household on an active profile, assign up to 50 active people at the same location, and manage a shared recipient label, salutation and postal address. Household membership is explicit and stays separate from personal addresses, stored relationships and source-import hints. A person can belong to one household. Archiving retains membership, a duplicate merge keeps the shared household or transfers a lone membership, and conflicting households must be resolved before merging. Removing the last member removes the empty household.

Select active directory rows to export mailing recipients as CSV or compose form letters. Both workflows can group selected members into a single household recipient or use their individual addresses, and can exclude rows missing a street, city or postal code. They require private People access at the selected location.

Form letters support text and recipient name, salutation, and postal address placeholders. Preview the selected recipients, then print through the browser or download standalone printable HTML. Recipients are rechecked at output, with a refreshed preview when their data changes. Letter text stays in the browser and the workflow has no outbound delivery.

Managers with People and Groups management permissions can add selected active contacts to an active local group from the directory. The action takes a role and membership status, preserves existing memberships, and records new memberships through the installed group audit trigger.

People tags use optional yes/no custom fields with keys that start with `tag_`. Create tags under Custom fields, then require one or more tags in Directory or add and remove a tag for selected active people. Tag filters are saved and exported through the existing custom-field filter workflow. Tag values use the existing custom-field history and CSV columns.
