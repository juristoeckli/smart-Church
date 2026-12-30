# Service planning

Service-plan roles can have separate staff notes. These notes are stored independently from public run-sheet items and are never returned with the general event list. Event managers can read and edit notes for any role. A member assigned to a role can read only that role's note after linking their location membership to the assigned People record; assigned members cannot edit notes. Each change records the actor, timestamp, action, and note length in a location-scoped audit table. Deleting an event cascades its notes and audit history.

Imported ChurchTools and Elvanto event assignments remain read-only, so staff notes cannot be changed on those events. Notes are limited to 500 characters. The event dialog labels each note with the slot number, team and role. In the roster, choose **Open staff note** or **Add staff note** to go directly to that slot. **Back to position** returns to the same roster row. Volunteers see links only to their own available notes. If the notes fail to load, choose **Retry loading notes**. The editor stays unavailable until the saved notes load. Closing a service keeps unsaved role notes in memory while you remain in Services & Events. Reopening the same roster restores the drafts without saving them. **Discard draft** restores the last saved text for one slot. Drafts do not carry over to another account, location, permission level or roster revision. Reloading the page clears them. Saving requires the original note text and roster revision. If another planner changes the note, compare the latest text with your draft and choose **Use latest note** or **Keep my draft**. Keeping a draft requires an explicit save. If the roster changed, copy your draft and reopen the service to check the intended position. This first version does not provide separate note visibility groups, attachments, or per-item note threads.

Volunteers need an active linked contact. An open volunteer view rechecks access when the window regains focus and on roster or contact updates. If the returned role or category no longer matches, reopen the updated event to read the notes. Manager drafts stay separate from these refreshes.

Notes follow a saved role when the roster is reordered. Smart-Church matches the role name, category, catalog role ID and occurrence within identical slots. The note belongs to the role, so changing its volunteer transfers access to the new assignee. Removing or renaming a role detaches the note. Recreating a role does not restore detached notes. Deleting the event removes detached notes too. For older events the migration starts from the current roster and cannot reconstruct earlier role changes.

## Review positions in an event

Managers can open **Staffing follow-up** under Positions in an active event. Choose a role and position number to jump to its roster entry. Filter by staffing category to review one team at a time. Changing categories clears the reminder selection. Bulk selection applies only to the displayed category.

Use **Fill role** for a local vacancy or **Find replacement** for an editable declined duty. Both open the assignment editor for that position. Cancelling returns to the follow-up shortcut without changing the roster. Imported and ChurchTools-managed positions do not offer these shortcuts. Vacancies and declines appear separately from pending requests and assignments whose names are hidden or unavailable. Each visible position appears at most once. A missing name alone does not mean the role is vacant.

Use **Follow-up filter** to isolate vacancies and declined duties, pending replies, or duties with unavailable names. Counts reflect the selected category. Changing category resets the filter. Changing either filter clears reminder selections. **Export filtered duties (CSV)** includes every matching position, regardless of reminder checkboxes. It preserves original position numbers and visible reminder dates and omits volunteer names and contact details.

With staff email access, check the pending local positions you want to follow up on and choose **Prepare reminder**. Use **Select all eligible duties** or, when prior reminders are visible, **Select only duties without a recorded reminder**. This replaces your selection. A missing timestamp means no pending reminder is shown for that duty. The recipient count lists each person once. The count on **Prepare reminder** refers to duties. A person with multiple selected duties appears once in the recipient list. Review the draft and preview it before sending. ChurchTools-managed positions are excluded.

## Find missing teams in imported services

In **Date range**, choose **Upcoming Sunday** (including today if it is Sunday), **Next week** (Monday through Sunday) or **Next 28 days** (including today). In **Saved staffing filters**, select the same option under **Save dates as** to recalculate the dates each time you apply the filter. **Fixed dates** keeps the original dates. **Previous range** and **Next range** move by the selected number of days without changing staffing filters. For a single date, **One week earlier** and **One week later** move to the same weekday.

Choose **ChurchTools pastor awaiting confirmation** or **ChurchTools preacher awaiting confirmation** to follow up on one duty independently. A confirmed preacher does not clear a pending pastor request, and vice versa. Each filter requires a visible pending request and no visible confirmation for that duty. The combined team review still treats either confirmation as coverage.

Use the separate ChurchTools filters for services without a visible pastor or without a visible preacher to check each duty independently. The combined filter finds services where neither is visible. Open the review for an individual team to narrow the results by reason, mark matching services or export the filtered review without volunteer names. Select a numbered role in the review to open that duty. A reason filter limits the shortcuts and the CSV to the matching reasons and numbered positions. Combined duties appear once in the matching positions column. Services with no matching position still open from the event title. Numbered preaching roles and bilingual titles such as **Predigt / Sermon #2** count. Hidden and declined assignments do not count.

The event list uses ChurchTools replies when a local response is unavailable. Declined duties remain in the total but do not count as assigned.

In the event list, select a pastor or preacher name to open the matching position directly. When a person has multiple matching duties, the position number distinguishes each link. Summary names without a matching duty remain plain text.

The service details header shows visible audio, video, music and hosting assignments alongside the pastor or preacher. Select a team member’s name, including a linked pastor or preacher, to jump to the exact roster position. When a team has multiple assignments or a pastor’s name appears more than once, use the category, role and position number to distinguish them. Pastor names supplied only in a summary remain visible as plain text. **Other assignments** shows the first four additional roles with their original names and categories. Expand **More assignments** for the rest. Pending requests are labelled. Declined and concealed assignments stay out of the highlights.

Team filters recognize common role labels in English, German, French and Italian. For example, **FOH-Technik** counts toward audio, **Bildregie** toward video, **E-Gitarre #2** toward music and **GD-Leitung** toward moderation. Combined duties such as **Tonregie / Bildmischer** can cover two teams. The roster keeps the original role label.

Choose **ChurchTools teams awaiting confirmation** to find a visible pending request with no visible acceptance in the same team. A named assignment without a response status does not count as a confirmation. Hidden names are excluded. Check teams to narrow the list, mark matching services or export a CSV without volunteer names.

Choose **ChurchTools teams with vacant or declined duties** to find positions needing cover in both unstaffed and partly staffed teams. Filter by **Declined** or **Vacant** to narrow the position links and report. This review skips cancelled services, missing role definitions and concealed names. Duties outside the standard teams appear under their ChurchTools category and role. Select **Kids · Welcome**, for example, to review that duty separately from **Entrance · Welcome**. Pending requests, mixed replies and partially staffed teams use the same grouping. A confirmed entrance volunteer only counts toward entrance coverage.

Choose the audio, video, music or moderation team awaiting confirmation to find services with a visible pending request and no visible confirmation for that team. Use **ChurchTools teams with confirmed and pending replies** for services where another member of the same team has already accepted.

In a review with multiple teams, selecting Audio and Video requires both teams to match by default. Enable **Match at least one selected team** to include services where either team matches. The reason counts, marking action, CSV, printed report and email draft use the filtered results. **Clear team filters** restores the default. Changing team filters clears the dates selected for a draft. Review the matches and select dates again before opening the composer.

Use **Print team review** for a meeting copy of the filtered ChurchTools review. It uses the same rows as the review CSV, including matching position numbers and reasons, without adding assignee names. The full staffing report is separate and includes visible assignees.

Choose **ChurchTools teams with confirmed and pending replies** when, for example, one camera operator has confirmed and another still needs to reply. The team review links to just the pending positions and exports their position numbers without volunteer names. Both replies must be visible for the same team at the same service.

When a selected date has multiple linked pending duties, use **Include duty in draft** beside the position number to choose individual assignments. Removing the last duty deselects the date. **Use all dates** keeps your individual exclusions on dates that remain selected. To start over, clear the dates and select them again.

In pending team reviews, **Draft email to linked volunteers** opens the composer for the matching pending positions across up to ten services. Use **Include in draft** to choose services or **Use marked services** to copy matching marks. More than ten eligible services start unchecked. Newly eligible services start unchecked after a refresh. Changes to matching duties or service times clear the affected date from the draft, including dates selected automatically. Review the changed service and select it again. The count includes each active linked contact once. Confirmed positions and unlinked names are excluded. Choose **Without a visible active contact** to review pending positions that cannot be included, open the numbered duties or export the filtered review. Clear the filter to return to the selected draft dates. Review the recipients and message before sending. Opening the draft sends nothing.

Choose **Partially staffed ChurchTools teams** to find services where a team has a visible assignment alongside an open or declined position. For example, one audio operator is assigned and the second is missing. Filter by team and reason, jump to a numbered duty, mark matching services or export the review CSV. Hidden and unavailable names are excluded from this check.

Select **ChurchTools services missing any team** and open **Teams without visible assignments** to see a count per team and one line per matching service. Open a service from its date and title or download the summary as a CSV without volunteer names. The summary distinguishes an absent role from a vacancy, a declined assignment, a hidden name or an unavailable name. Several reasons can appear for the same team. A hidden name does not mean the role is vacant. Choose a reason to narrow the summary and its CSV. Check multiple teams to find services missing every selected team. For example, check **Pastor or preacher** and **Audio** to find services missing both. A selected reason must apply to each checked team. **Clear team filters** keeps the reason filter. **Mark matching services** adds the matching events to the current selection without clearing earlier marks. The schedule outside the summary keeps its own filters. The review checks five common teams. It does not assume every service needs them all.

Use **ChurchTools names without a visible contact link** in the staffing filter to review imported names before preparing volunteer messages. The filter excludes local guests, concealed assignments and missing names. Open the matching section under **Positions** in the event to jump directly to a numbered duty. A link may be hidden by permissions. Check the source identity before linking a contact.

The staffing filter can find active ChurchTools services without a visible pastor, audio volunteer, video or projection volunteer, musician or host. These filters also find services where the role was never imported. A hidden name, unresolvable contact or declined assignment does not establish visible coverage. One visible, non-declined assignment covers a team for this check. Mark the services to compare them with ChurchTools. A missing team may be intentional. Switch between the list, month and roster matrix to keep the same review filter. The matrix includes matching services even when no roles are visible. Its detailed and compact CSVs and printouts identify the selected review. When a ChurchTools review filter is active, staffing exports and printouts keep services with no saved positions. The CSV identifies matching services in the Staffing review column. Marked services outside the filter leave this column blank.

When the ChurchTools event list omits staffing and the event detail returns an empty roster, sync retries once. If both reads are empty, check the sync report. Previously imported duties remain in place until the source confirms removal through an explicitly empty list and detail or withdrawn assignments.

In marked service comparisons, filter by role, category or staffing gap and use **Recheck matching services** after correcting ChurchTools. This reads only the matching services and keeps other comparisons. If the last match disappears, clear the filters to see all results again. Applying a comparison still updates the entire event roster.

Each run-sheet cue lists the responsible roles with their visible assignees. If several teams use the same role name, the cue lists those teams separately. A reference such as `[Lead]` stays in the instruction until it can be resolved to a single team. A role name alone cannot identify the intended team. A dash means no current assignee name is available for that role. Declined assignments are excluded. Select a role to inspect all its slots, a team beneath it to navigate only that team’s slots, or a linked name to open the profile. **Back to run sheet** restores focus to the team or role you used. The run-sheet CSV keeps the standalone role and name fields and adds **Assignments by role** after song details.

### Export team notes across marked services

Managers can choose **Marked run sheets with visible team notes CSV / PDF** for internal coordination. Choose the team columns to include. Each count shows the number of marked services with notes in that column. All boxes start unchecked. Both formats include general notes, responsibilities and assigned names. The landscape PDF shows at most two team columns side by side. Each additional pair starts on a new page with the full schedule. Services without matching team notes retain their standard run sheet. Permissions and column counts are checked again at download. Local and imported columns stay separate. The export reads notes for each service, skips restricted songs and stops without downloading if a request fails or a shared run sheet changes owner. The ordinary marked CSV excludes team notes.

### Check contact matches before syncing

Direct sync checks reviewed person links for the connected ChurchTools instance before using legacy IDs. A reviewed local contact keeps its local profile and is reused for memberships and staffing. Archived contacts remain excluded. A conflicting direct ID proven to belong to another instance stops the run. It can link a local contact by email only when the address occurs once in the incoming directory and matches one eligible active local contact. Local contacts with reviewed migration links are excluded from email matching. Shared addresses can therefore result in separate imported records.

If the sync reports multiple active contacts with the same ChurchTools person ID, review the contacts and their current duties in the affected location. Confirm which record belongs to the person before correcting duplicate links. Retry the sync after the duplicate is resolved. The failed run rolls back its directory, membership and roster changes.

## Verify a ChurchTools service after deployment

Use an event manager account with access to the ChurchTools integration. This check is read-only. Record the Smart-Church build number and location before starting.

1. In ChurchTools, open one service with assigned roles. Note its event number, local date, time, and the number of visible assignments per team. Check which assignments are declined or concealed.
2. In **Services & Events**, open the same month and choose **All** for past services. Enable **Show roles and volunteers**. Check that roles with the same name in different teams have distinct headings. Select a role and check that the dialog focuses the corresponding position.
3. In the dialog, verify that the positions section precedes recorded event facts even when the roster is empty. Check named pastor and preaching duties separately. Compare visible music, audio, video and moderation assignments with the source. Declined and concealed names must stay out of the summary.
4. Select **Compare ChurchTools staffing**. Verify the source event number. Check source, saved and proposed counts for each role. If dates differ, check the location time zone and the date in each system. A comparison must leave the saved roster unchanged.
5. Close and reopen the service. Confirm that the same saved assignments appear. For a discrepancy, record the build number, event number, dates, affected role labels, counts and warning text. Leave volunteer names, raw responses and credentials out of public issues.

## Compare staffing before refreshing

In either staffing review, enter **Date** to see one day. Add **Through (optional)** to include every service through that date. Clear the first date to remove both limits.

Choose **Export matching events (CSV)** in either staffing review to download all pages of the applied search. The report lists dates, times, events, teams, roles and position counts. Blank role cells account for positions without a verified role label. If the sync changes during export, refresh the results and try again.

In the mixed-roster review, **Exact team** and the role search must match the same catalog entry. Results show the whole event for review. Older summaries without a team label appear under **No team** until the next sync.

Under **Events with unresolved assignees**, use **Exact team** with a role or select **No team** for uncategorized assignments. Selecting a frequent role applies its exact role and team across all result pages.

In ChurchTools sync settings, expand **Roles added to mixed rosters** after a sync. **Filter added roles** counts positions across services by team and role. For example, **Production · Video × 2** means two Video positions were added to the Production team for that service. A Video position on another team appears separately. Select the service to review its roster.

For migrated events with local and imported positions, scheduled sync can update a ChurchTools-managed duty using its older assignment ID. The instance and event must match the verified migration record. Duplicate references are left for review. An additional assignment for the same role, such as a second camera operator, can be appended when all existing slots for that role match verified ChurchTools assignments in the same service and category. A same-named role on a different team can also be added when both the service identifiers and team names are distinct. Local or unmatched slots and conflicting team information require review.

For an older name-only duty, one staffing refresh can restore its assignment ID, linked contact and response together. The connector must resolve the ChurchTools person ID to a contact and identify a unique matching duty. It never searches the contact directory by name.

When older assignments share a role name and volunteer, staffing comparison uses available ChurchTools service identifiers to distinguish them. A conflicting assignment or service identifier leaves the saved duty unchanged for review.

If the pastor, band or technical team is missing, open **Compare ChurchTools staffing** and match the ChurchTools event number to the service you intended to import. When a source date is available, Smart-Church checks it in the location’s time zone. If dates differ, compare both dates before applying the reviewed staffing. The local service date stays unchanged. Changing either date requires a fresh comparison. When comparing multiple events, **Apply compared rosters** excludes date conflicts by default. Select **Different dates** to review and apply those rosters separately. The export still includes all visible roles.

Scheduled syncs hold staffing changes for migrated services when the local and source dates differ. Open the held service in ChurchTools sync settings to compare its roster. Cancellations and privacy redactions still apply. Services whose schedules are managed entirely by ChurchTools continue to move with the source schedule.

An omitted roster means Smart-Church could not verify the assignment list. Check the integration account’s event access. If the role catalog is unavailable, check service permissions. An empty visible list alone does not establish that all positions are vacant.

If ChurchTools returns fewer positions than expected, Smart-Church requests the event details once more. Scheduled sync compares the response with the event index. If the second response still contains only part of the listed roster, sync preserves existing positions and flags the event in ChurchTools settings. Concealment changes still apply. Directly imported run sheets can still receive cue and song updates. Their role links use the retained roster during a partial sync. Migration preview requires a complete response. Manual comparison and refresh use the number of saved ChurchTools positions, excluding local duties on mixed rosters. The retry can recover a temporarily missing position. If fewer active positions remain visible, the comparison shows the previous imported count and the source count. Marked events with this warning appear under review. Select **Fewer positions in ChurchTools** to see which roles have fewer positions within a category, even when the total is unchanged. The number beside each reason counts the difference for that role. The refresh report keeps these role and category warnings visible even if other positions were added successfully. Export the filtered rows to CSV for follow-up. Check for real removals and changes to the integration account’s permissions before applying changes.

The comparison and its CSV break down pending and accepted ChurchTools responses for each role in the source, saved roster and projected roster. Counts include identifiable assignments with an explicit source response. An assignment can have no recorded response. These counts exclude concealed or unresolved names and do not include local replies. Filter a single preview or marked services by increases or decreases in acceptances or pending requests. The filters compare saved and projected totals for each role. Two people exchanging statuses can leave totals unchanged. Use **Response changes** to count individual assignments whose source response would update, including both sides of such an exchange. The count excludes newly filled positions. Older comparisons without counts are excluded from these filters.

In an imported event, compare ChurchTools staffing to the saved roster. **Fewer saved positions** finds roles with more slots in ChurchTools. **Fewer saved assignments** compares occupied slots, including roles where both systems have the same number of positions. You can also isolate roles that would remain vacant or unverified after refresh. Filter counts refer to roles. Combine a filter with **Only roles needing review** to see the overlap. These filters affect the preview only. Refresh still applies to the whole event.

When ChurchTools returns zero positions, the event appears under **Needs review** and **No visible ChurchTools positions**. Check the source roster and the integration account’s access. Rechecking events needing review compares them without saving changes, even after a direct refresh.

Choose **Different assignees** to find a role where the person differs even if the staffing counts match. The same filter menu includes other reported reasons such as conflicting IDs, missing role details and changed categories. Selecting a reason narrows the comparison. It does not resolve the conflict or authorize replacing a saved assignment.

For marked events, use **Staffing gaps** to find services with the same shortage by category and role. The number beside each option counts positions or assignments across the compared events. The apply button counts events and updates the full roster of each matching event. Comparisons that failed are excluded from the filtered update.

In Services & Events, choose **Open positions** on a marked comparison to inspect the saved roster before applying changes. A numbered **Open position** button opens the corresponding saved slot when both the category and role match. The number refers to its place in the event roster. Opening a position does not run a refresh. Inside an individual event comparison, the same buttons focus the saved position. Press Escape while the position has focus to return to the comparison.

In a staffing comparison, **Find role or category** matches every word in any order across both fields. For example, enter `audio technik` to narrow the results to Audio in the Technik category. The search combines with the gap and review filters. Refresh still applies to the whole event.

For marked services, **Find services by role or category** narrows the compared events and the batch CSV. Each event still shows its complete roster for review. Choose a staffing gap after entering the search to narrow the results further. Changing the search clears the gap. Applying a comparison updates the entire roster of each matching event.

Use **Export event results · CSV** in the marked ChurchTools staffing review to download one row per visible service, including failed checks and events with no visible positions. Clear the role search and staffing gap filter first. The results filter still applies. Before applying updates, check the refresh selection and any date mismatches. After refreshing, check the returned source and saved position counts and refresh outcome. Blank counts mean unavailable, while zero is a reported count. The report omits volunteer names and raw error messages.

Use **Export visible roles (CSV)** for the filtered rows of one comparison. For marked events, **Export matching roles across events (CSV)** uses the group and staffing gap selected above the event list. It skips failed comparisons and ignores filters inside individual previews. Each row identifies the event and role and compares total, assigned, vacant and unverified slots before and after the proposed refresh. When no specific gap is selected, assignments without usable role details appear in a separate row per event with a blank role, source count and review reasons. A blank count means the source did not supply it. The download contains no volunteer names and does not apply changes.

## Review assignments without a linked contact

In the roster coverage report, show positions by event and filter the status. **Named duties without a visible contact** lists visible names that cannot be matched to a contact you can use. **Names hidden in ChurchTools** and **Names unavailable in ChurchTools** separate concealed assignments from unresolved ones. Open a position to check the event and slot before following up. The printout and CSV use the active filter. These assignments cannot be selected for staff email from this report.

When an event’s availability check cannot verify an assignment, select its team, role and slot number under the warning to inspect the position. The links require a matching roster revision. Vacant and declined positions are excluded. In the marked-event scan, choose **Missing linked contact** to isolate these events. Filter by team and role, then choose **Recheck matching events** to update only the matching services while retaining the other scan results. The CSV lists each affected slot with blank absence and overlap fields because availability is unknown. When the server supplies only an event warning, the report leaves the position blank.

## Correct attendance with another planner

When you save headcounts, Smart-Church checks the adult and child counts that were loaded when you opened the form. If either has changed, review the latest figures. Choose **Use saved counts** to adopt both figures or **Keep my draft** to keep yours. If each planner changed a different count, **Combine changes** shows the proposed totals. The choice updates the draft only. Check both numbers before saving again.

The attendance API accepts an optional `expected` object containing `adults` and `children`, or `null` if no attendance was recorded. A mismatch returns HTTP 409 with the current counts. Older clients that omit `expected` do not have this conflict check.

## Compare visitor counts with attendance

Mark up to 100 active events and open **Review marked attendance**. The table compares recorded visitors with the sum of adults and children. A dash means a count is missing. A recorded zero remains zero. **Different counts** shows only events with both figures recorded, with the difference calculated as visitors minus attendance. A difference may reflect different counting practices.

Select an event to check the underlying figures. For a local event, choose **Record attendance headcount** in the review table to enter or correct the adult and child counts. The editor opens with the latest figures from the review. Imported events are read-only. Returning from event details refreshes the comparison. **Counts unavailable** identifies services that are no longer returned for your selection. Reviewing the figures does not change them.

## Review marked availability conflicts

**Check all marked events** is available even when the selection fits on one page. Changing departments, selected events or roster revisions clears the prior scan. After checking, use **All conflict roles** to narrow the results by team and role. Each option counts conflicting duties across the scan. Combine it with the absence or simultaneous duty filter to inspect a specific position. Opening incomplete checks clears the role filter so events without usable staffing data remain visible. **Export results CSV** follows the filters and counts visible events. The file lists one row per conflicting position with 1 for a reported conflict and 0 otherwise. Incomplete checks without a matching duty have blank position and conflict fields and include the reason. Choose **Not checked** to list or export the events still awaiting a check after stopping a scan. **No conflicts reported** only includes completed checks with no issues or conflicts. Resume checks only the outstanding events.

## Follow a staffing role

In Services & Events, open an eligible staffing role in the roster or an event's Staffing section. Choose immediate email, a three-hour digest, or Off. The setting follows the catalog role across dates and applies once even when an event has more than one seat for that role. An email includes signed-in links to the affected events. Location email delivery and the recipient's email preference must be enabled.

Smart-Church checks current role visibility before delivery. Native upcoming events can trigger updates when managers change staffing, when volunteers respond or undo a response, when a volunteer claims a duty or accepts a swap, and when Calendar generates a staffed event. Free-text roles and unlinked imported assignments are outside the watch catalog. Core standby restores each subscription and delivery mode. Delivery jobs are local to the site that queued them.

### Follow staffing imported from ChurchTools

Choose **Print visible roles** in a staffing comparison to compare ChurchTools, saved and proposed counts side by side. The printout follows role filters and includes conflicting dates. Printing a filtered comparison leaves the scope of a refresh unchanged.

Choose **Leave out rosters needing review** to exclude visible events with warnings before applying changes. **Include all visible eligible rosters** restores the selection without saving. Events with conflicting dates still require separate review.

Clear **Include in refresh** beside an event to leave it out of **Apply compared rosters**. The comparison remains available to print, export or apply later. Selecting it again restores the event to the batch. A changed roster still requires a fresh comparison.

A site administrator can open **ChurchTools Sync → ChurchTools staffing role mappings**, choose **Review staffing roles**, and link an upstream service definition to an active Smart-Church staffing role. Run an event sync or refresh staffing on an existing linked event to establish the source assignment. Members can follow the mapped role when both the imported slot and the native role are visible to them. The event keeps the original ChurchTools role name and assignment.

The first import establishes a baseline. Later verified changes to the same visible source assignment can trigger the normal immediate email or digest. Concealed assignments and ambiguous source matches are excluded. The connection, mapping, current event, and recipient permissions are checked again before delivery.

## Review run-sheet notes by team

Select two or more team columns and choose **Notes for every selected team** to see cues with a nonblank note in each selected column. A local and an imported column with the same name count separately. Print and export use these same cues and retain their section headings.

Under **Missing notes by team**, expand **Missing notes by cue** to jump to a particular gap. Editable local gaps open the note editor. Read-only gaps take you to the run-sheet row. The checklist and its CSV retain each cue’s original number when filtered.

## Export personal run-sheet items

Expand **My run-sheet assignments** to filter across services by direct assignment or a specific role. The list, CSV, print and PDF use the same selection. An item assigned both ways appears only once in the combined list. Select its numbered link to open that exact run-sheet row. Closing the event returns keyboard focus to the link. For accessible songs, select the song title to open the catalog. The assignment list and its exports show the arrangement, key, tempo and time signature when available. A missing selection is flagged without substituting another arrangement.

In the month view, managers can select **Show roles and volunteers** to see each team's roles under the service. Collapse a team to keep its position count and coverage gaps visible. Select a role to open its original roster row, even if another team has a role with the same name.

In the month view, choose **My duties**, pending requests or confirmed duties. Use **My scheduling conflicts** to show only duties that overlap an absence or another duty. The song list and personal CSV and calendar downloads follow the selection. Select **All matching duties** to clear it.

The month view and request warnings show the venue and shared time for overlapping personal duties. If either duty has no known duration, the warning omits the shared interval.

In the list or month view, filter to your duties, pending requests or **My confirmed duties**. The confirmed view excludes cancelled services, pending roles and direct agenda assignments unrelated to an accepted role. Enable **Include run-sheet items for my roles and direct assignments** before exporting. CSV and print show additional direct assignments once per service in a separate column. The calendar download combines them with role assignments in run-sheet order. Only services with a matching active duty include these items. In **My pending requests**, the overview and exports include only items matching a pending role. Switch to **My duties** for direct assignments and confirmed roles.

## Volunteer duty swaps

An assigned volunteer can request a swap with someone on the same upcoming event or someone serving in the same role on a different upcoming event. Select one or more eligible volunteers and send swap requests together. Smart-Church verifies the whole selection before sending requests. If one volunteer accepts, the assignments are exchanged and the other pending offers for those assignments close. A volunteer can decline their own offer while the others stay open. The requester can cancel pending offers individually. Swaps within one event return both assignments to pending. Swaps across events confirm both assignments. Requests appear in Services & Events and on Home, and opted-in recipients can also receive email notifications.

To disable exchanges for all assignments linked to a role, turn off **Allow volunteer swaps for this role** in **Staffing roles**. An event slot can also disable exchanges independently. Both settings are checked when creating or accepting a request. A volunteer can still decline or cancel a pending swap after the role is disabled. Imported assignments remain read-only.

## Comment when accepting a duty

Managers can enable confirmation comments in **Staffing roles**. Volunteers can add an optional note when accepting that role from Home or Services & Events. Authorized event managers can read the note in staffing request history.

## Undo a duty response

Use **Undo response** next to a recent acceptance or decline on Home or in Services & Events. You have ten minutes to return the request to pending while the original assignment and response are still current.

## Claim an open duty

In **Staffing roles**, enable volunteer self-claim and choose which linked groups can claim the role. Active volunteers in those groups can use **Claim duty** on an eligible open slot in Services & Events. A successful claim confirms the assignment. Smart-Church checks the slot, group membership, qualifications, and schedule before confirming it.

## Weekly duty email

Open **Weekly open-duty email** in Services & Events and select the groups you want to follow. Event managers can choose active groups in their location. Group leaders can choose the active groups they lead that are linked to staffing roles. The weekly email lists upcoming unfilled, declined, and recently swapped duties you can view. Saving an empty selection turns it off.

## Bulk assignment

Select **Recheck availability** in the assignment form to refresh recorded absences and overlapping duties without changing the selected volunteer or roles. Requests and direct confirmations pause while the check runs. A failed check leaves availability unknown. The result is advisory and does not reserve the volunteer’s time.

For teams with several visible vacancies, use **Select team** to add all matching duties. If you already selected a volunteer, duties requiring qualifications or group memberships they lack are skipped. If membership cannot be verified, restricted duties stay unavailable until the check succeeds. **Clear team** leaves other teams selected. Group membership rules still apply before submission.

Bulk choices include the team and original position number to distinguish repeated role names. A refreshed roster resets the choices. If the event changes before submission, review the current roster before trying again.

An event manager can choose one location People record and assign that volunteer to multiple currently unfilled roles on a single event. The API checks event-management permission, locks the event, verifies each submitted role index and name still matches an unfilled role, checks that the volunteer belongs to the same location, and writes the position list and pending response rows in one transaction. If a role was filled or renamed after the page loaded, the entire request is rejected and the manager can refresh. Imported ChurchTools and Elvanto events remain read-only. Qualification matching for event positions is described in the next section.

In the roster matrix, enable **One column per role** to compare individual duties across dates. Roles with the same name in different categories stay separate. Repeated slots for one role share a cell. Expand **Role columns** and choose **Clear role columns**, then check just the roles you need. **Show all roles** restores the full set. Dates remain visible even when a selected role has no slot. Use **Dates by selected role** to list active events where at least one selected role meets the chosen condition. In role columns, **Filtered out** means a position exists but the current filters exclude it. **No slot** means the role is absent from the event. **Missing role slot** means the event has no such position in its roster. **Unfilled slot** means the position exists but needs a volunteer. You can also review declined or requested duties. Other selected roles remain visible for context. **Mark visible events** uses the dates shown in the matrix. Existing marks outside the filtered dates remain selected until you unmark them. Choose **Mark only visible events** to replace the entire selection with the displayed dates before a bulk action. The coverage panel and its assignment and email tools use only duties matching the selected columns and status. **Missing role slot** has no existing position to assign, so this view hides the coverage panel.

Detailed reports still include event-level details such as pastor and responsible person. **Export matrix** and **Print matrix** follow this layout. Combine it with **Compact roster** for counts without volunteer names.

In the event list and roster matrix, managers can mark several events and assign one volunteer to a catalog role across them. The preview identifies unavailable events, occupied and repeated slots, and scheduling or qualification conflicts. Choose a slot for repeated roles, whether to skip or replace occupied slots, and whether to request or confirm the assignments. The server rechecks the preview before applying the batch. Replaced assignments preserve request history and cancel pending swaps for the replaced slots.

## Review several services in the roster

Open **Services & Events**, select **Roster**, then expand **Role coverage** and choose **Positions by event**. Counts cover visible positions in the current event list. Cancelled services are excluded.

- If a roster update adds an assignment on another event already in the draft, the new date starts unchecked for that person. Review the dates before previewing. You can still add the date explicitly.
- If a duty or response changes for a selected person on a retained date in a roster email, review the assignments before previewing again. New and moved positions start unchecked. Select the volunteer and service in the warning to open **Review selected recipients** at the affected date. Opening the link leaves the selection unchanged.
- **Export selected duties (CSV)** in the event review lists each included duty with its position number, role, response and recipient eligibility. The event review filter applies to the file. Before preview, eligibility is unknown.
- For duty emails, **Select matching duties only** selects visible people on matching dates and limits their duties to those matching the filters. If someone covers Audio and Band on Sunday, filter for Band to include just that assignment. Other recipients retain their selections.
- When including response links, preview the email and expand **Review planned emails**. Choose **No response link** to find recipients with at least one event without a response link. Only eligible pending Smart-Church duties receive these links. Filtering planned emails shows only dates missing the selected content. Select a date to open that volunteer’s duty selection. Filtering and opening a date leave recipients and selected dates unchanged.
- In a duty-specific staff email, use **Add matching duties to selection** to combine roles or dates across searches. New dates include only matching duties. **Remove matching duties** subtracts the filtered roles while keeping other selected duties. Removing the last duty for a date drops that date, and removing the last date drops the recipient. Preview again before queueing the email.
- In an email covering multiple events, **Filter staff by service** narrows the list to one event. The event list, recipient review and CSV use the same date, time range, location and room. Otherwise identical services have numbered labels. Duty lists, song lists and links in the message number matching services within each recipient’s selection. Search by room to find people assigned there. Choose **Select matching dates only** to limit the dates for visible recipients. Review the selected recipients and dates before sending.
- Filtering keeps earlier selections. When selected staff are both inside and outside the current filters, **Remove recipients outside filters** keeps only the selected people shown and preserves their chosen dates. Preview again before queuing the email.
- Choose **Pending and confirmed** to prepare one update for both groups. The last reminder column follows each duty’s current status. A request reminder sent before confirmation does not count as a confirmed-duty reminder. Choose **Pending and confirmed · no visible local reminder** to exclude imported events and duties with a visible reminder for the current status. Check the selection before sending because reminder history can be hidden by permissions.
- Under **Filter by team and role**, select whole teams or individual roles. Audio in two different teams can be selected separately. Changing the filter clears the prior selection. If you remove the last role, choose **Show all roles** to restore the list.
- Use **Confirmed** to see the last visible confirmed-duty reminder. An absent timestamp can also mean you lack permission to see it. Imported events have a separate filter.
- If someone edits the event while you fill a vacancy, replace or clear a volunteer, or prepare a category lineup, refresh the event and review the duties again. Smart-Church rejects the outdated assignment even if two duties have the same name.
- Use **Duties without a visible contact** to check name-only assignments. The follow-up CSV is separate from the email eligibility report. A linked contact may still be ineligible for email.
- Select linked duties, choose **Review email for selected duties**, then check the recipients and their dates in the composer. Review the preview before sending. If a selected recipient’s name or email changes, the event time or location changes, or a sample request fails, preview again. Your draft stays in the composer. If a roster refresh removes a selected recipient, check the remaining recipients and choose **Selection reviewed** before previewing again. Restoring an assignment does not automatically reselect that person. Each email batch allows up to 10 events, 100 people and 400 duties. For larger selections choose **Split selected duties into batches**. The first batch opens for review. Use **Select batch** to switch between batches without adding unchecked duties. Choose **Restore selected duties** to edit the original selection. If a duty changes, review the remaining selection before continuing. If a selected role changes teams or the response changes, refresh the roster and prepare a new preview.

### Filter rehearsal songs by tempo

Choose **Tempo range** in the BPM filter for a service or marked dates. Both limits are inclusive. Leave either end open to find slower or faster arrangements. The range includes only songs with a known tempo. Choose **All** in the BPM filter to include unknown tempos again.

### Check run-sheet assignments

Schedule search includes visible run-sheet cue notes and names typed directly into responsibility instructions. Combine a name with a role, date or location to narrow the event list. Each word must match the same event. In list view, select a numbered shortcut to open a cue matching any of those words in its title, notes, roles, assigned people or linked song details. Declined assignments do not create shortcuts. Close the dialog to return to the shortcut. Restricted songs, private staffing notes and unlinked bracketed role tokens are excluded from this search.

When a run sheet has preparation and service items, choose **Run-sheet phase** to isolate either part. Changing phase resets the section selection. Returning from a linked cue restores both filters.

Use **Run-sheet section** above the team-note table to focus on a single part of the service. The item number distinguishes repeated headings. Combine the section with song, responsibility and note filters. Exports, the missing-note checklist and reminder preparation use the visible items. Following a link to a hidden cue temporarily clears the filters. Use the back button above the table to restore them.

In the event list, expand the agenda to see numbered items with their scheduled times, roles and assigned people. Select an active, unrestricted item to open its run-sheet row. Close the event to return to the same item with your search intact. A person assigned both directly and through a role appears once per item. Declined role assignments are omitted. Select a linked name to open the profile. Each song appears under its own numbered item with the selected arrangement and available chart and audio links, including repeated performances. Hidden ChurchTools names remain placeholders. Search services and events by combining words from the event, agenda titles, roles, visible direct assignments and song arrangements. Terms can match different items in the same event.

In **Run sheet cues by role**, choose **With visible cues**. Open a timed item to see it in the run sheet. Expand **Team notes** for local and imported notes matching that team and item. Selecting a note opens its column without changing your saved preference. Notes stay out of roster CSV and printouts.

**Run-sheet roles without a position** lists roles mentioned in the plan that have no matching position, even when the service has no positions yet. An existing vacant position already counts as a match. Filter by source, role and number of active catalog matches to export affected items for follow-up. Choose **Multiple active matches** to find roles that need a team decision.

Choose **Possible existing positions** to check names such as Audio and Ton before creating a vacancy. Select a numbered position to inspect its staffing. The report lists each matching position separately by team and number in print and CSV. **Select unique matches** skips roles with possible alternatives. In the editor, select **Include similar roles when adding vacancies** only when they are separate duties.

Choose **Catalog team** to show only roles with an active match in that team. Match counts, vacancy suggestions and CSV exports use that team. Return to **All catalog teams** to include unmatched roles.

When several services have missing roles, choose an event by date, time, location and room. The event filter applies to vacancy drafts, cue links, CSV exports and printing. Choose **Print missing roles** for a table per service with the affected items grouped by role. If the selected service is no longer available, choose **All events** to see the remaining services.

If the event already has the right positions under different names, open its editor. Use **Select suggested links** to fill unambiguous equivalents such as Ton and Audio. Check each suggestion before applying it. Manual choices are preserved. Choose the existing position for each missing role, review the displayed mappings and select **Link selected roles**. This changes the run sheet without adding roster positions. **Undo role link** restores the entire batch before further plan or roster edits.

For local events, use **Review new vacancy** for one catalog match. If the catalog has no match, choose **Event-only position** to draft a vacancy without adding a catalog role. This option requires an explicit choice in a batch. For several matches, open **Prepare vacancies**, choose **Select unique matches**, then choose the team for any ambiguous names. Review the editor before saving. To verify the workflow without changing the event, cancel the editor. Imported services must be corrected at their source.

### Compare team absences

Select **Absences by team and role** to compare positions within teams. A volunteer assigned to multiple positions appears once per matching team and role each day. People without a matching named role appear under **No role**. Choose a daily count to see names. With duty conflicts enabled, select a time and role beside a name to review that person’s conflicting duty for the selected team and day. Select **Open position** to jump to the roster. If several services match, choose the event and position number from the list. Closing the daily names cancels a pending lookup. CSV and print contain totals only.

Expand **Absences by team** to see the number of distinct people away during the selected period and on each day. A partial day counts once. A person on several teams counts once in each team, even without a scheduled duty. Team, role and response filters restrict the summary to matching duties. The underlying calendar retains each person’s other team memberships. Select a daily count to show the matching names without changing calendar filters. Select it again or close the summary to hide the names. CSV and print reports always omit names and reasons.

If the results span several pages, choose **Compare absences across all pages** before exporting. When duty conflicts are enabled, **Duty conflicts across all pages** loads both summaries together. Check the page scope in the heading before using the totals.

For a service crossing midnight, the conflict appears under the service start date. A time such as **23:45–00:31 (+1)** indicates that the service ends the following day. The start-time filter uses 23:45 in this example. When duty conflicts are enabled, a service on the last day can still show a conflict with an absence that starts the following morning. The calendar lists those extra volunteers separately in the caption and excludes them from absence totals for the displayed period.

### Filter unavailable volunteers by role and reply

In **Assigned volunteers unavailable**, enter the complete position name under **Exact role** and choose **Apply filters**. The name ignores case and surrounding spaces. For example, Monitor matches monitor but not Monitor 2. Combine it with a role category or search term. **Duty response** switches immediately between all responses, accepted duties and pending requests. **Show all roles** clears the role while keeping the response selection.

Use **Affected duties on this page** to download a staffing CSV for the current conflict page. It includes volunteer names, response, venue and numbered positions but omits absence periods, reasons and internal IDs. Multiple absence records for the same assignment produce one line per page. Choose **Preview all duties** to print or save the same set of assignments. Close and reopen the preview to refresh it. If all conflicts have been resolved, a new export refreshes the list without creating an empty file. Choose **All matching duties** to export all matching assignments from a single read-only database snapshot. Changes after the snapshot starts are reflected in the next export. Cancel during collection to stop without downloading. (+1) marks an overnight finish.

### Export duty conflicts from the absence calendar

Enable duty conflicts in the team absence calendar. The summary starts with the current page. Choose **Duty conflicts across all pages** to load the full filtered result. Check the scope in the summary heading before exporting.

Select a day, team or role in the summary to narrow the conflict list. Role counts reflect the selected day and team. **Show and export totals without names** replaces the duty list with counts by day, team and role in the summary, CSV and printout. When multiple team or date groups match, the comparison table shows distinct people and total duties per team and day. Use **Export comparison** for separate numeric people and duty columns per date, or **Print comparison** for paired counts. The duties column beside each team sums assignments across the visible dates. Select a cell to filter the report and exports to that team and date. The calendar outside the summary still shows names. Use **All responses** in the conflict summary to switch between confirmed and pending duties without reloading the calendar. The response counts reflect the selected date, team and role. The same filters apply to anonymous totals. If a role has no conflicts for the new team, choose **All conflict roles** to clear the role filter. **Export conflicts** and **Print conflicts** include the date, team, duty time, person, role and response. They omit absence reasons. Select **Export and print totals without names** for counts by day, team and role. Two duties for one person in the same group count as one person and two duties. A person serving in several roles appears in each role’s count.

### Choose non-overlapping services

When active volunteers share a name, the event editor, single-event volunteer picker, ranked suggestions and bulk planner add the same short contact reference to each name. Search by that reference or use **Open profile** if you have access. Filtering the list keeps each reference intact. Staff email uses these references in recipient search, selected dates, sample previews and the recipient CSV. The reference is for the planner and is not added to outgoing messages.

**Sort volunteers** defaults to the fewest scheduling conflicts, then the fewest duties. Choose **Fewest scheduled hours** for the total across the selected months or **Lowest weekly peak** for the busiest Monday–Sunday week in that workload. Both use existing visible assignments. People with untimed events appear after fully timed schedules. Changing the order keeps the absence check if the same volunteers remain in view.

Open **Existing services** under a volunteer to inspect the assignments behind the totals. Choose **Busiest weeks** to include every week tied for the highest known hours, or **Duration unknown** to find services without usable times. A role link opens the exact position in its event. Declined and concealed assignments are excluded.

The volunteer comparison shows scheduled hours for the checked services before preview. Expand a volunteer’s suggested dates to compare existing workload in the target months with the total after adding the checked services. Two roles at the same service count as separate duties but one event. Overlapping minutes count once. Expand a selection spanning multiple weeks to see Monday–Sunday totals. Overnight services split at the week boundary. All-day services and those with no usable end time are counted separately as unknown durations.

When comparing volunteers, suggested dates cover as many compatible services as possible. If two schedules cover the same number, the suggestion favors the one with fewer declined assignments to replace. Services can start when the previous one ends. For an overlapping service, review the dates and slot numbers listed beside it. **Select this service and uncheck** replaces just those conflicts in the proposed schedule. Other checked dates stay selected. **Restore suggested dates** returns to the automatic selection. Review the selected positions before applying.

### Review registrations before cancellation

The cancellation preview shows active registrations for each date in the chosen scope. For marked dates, it also totals them across checked events. A person registered for two events counts twice. Waiting-list places appear separately. **Uncheck dates with people waiting** leaves those events scheduled, including dates with no active registrations. Choose **Uncheck dates with registrations** to leave those events scheduled. If a selected count changes before submission, choose **Reload and review dates**. The marked-date dialog keeps the cancellation reason and unchanged selections. Check any changed dates again before submitting.

### Find personal duties where the team needs help

In the list and month views, **Export staffing** and **Print staffing** include the position number from event details. Two Audio duties keep their original numbers even when filtering hides one of them. Event summaries without positions leave the number blank. Printed times use the department time zone. (+1) means the service ends the next day. The CSV includes the end date, end time and time zone. All-day services and services without a recorded finish leave both end fields blank.

**Overlapping cues only** compares timed assignments across services in the current schedule and responsibility filter. Select the conflicting cue to open it. The warning and personal exports include the overlap date, time range and duration. A filtered export keeps the time window without adding the other service’s details. Back-to-back cues and songs sharing a block within one service do not conflict. The individual service selector and cue search narrow the results without hiding warnings about the other service.

Use **Search my cues** to find assignments by service, date, exact cue number (such as **#2**), section, title, role, notes or song details. Every word must match the same cue and its service. Exports use only matching cues. Searching a note does not include it in exports.

Select **My active duties** in the calendar service team to see your pending and confirmed assignments, including read-only ChurchTools positions. Declined duties and other people's slots are excluded, even when the same role appears more than once. Combine the selection with a category or response filter to narrow the team timeline and roster exports.

Open **Duty roster** in the calendar's service team to print or export all shown positions to CSV or PDF, including unfilled duties and roles without a run-sheet item. Team search, category and status filters apply. The roster keeps the original slot numbers and includes response status, service time, location and room. Overnight services show the end date. Cancelled services have no duty roster export. Choose **Include names in roster exports** to include visible assignee names separately from the run-sheet setting.

The team run sheet shows roles and slot numbers by default. Turn on **Include assignees and responses in run sheet and exports** to see visible names and response statuses next to each cue. ChurchTools placeholders remain in place for hidden names. Closing the service team resets this option.

In a linked calendar service, use the team search to select positions by slot number, then open **Run sheet for shown positions** to narrow the cues. In that second search, `#4` means the fourth agenda item. Combine it with a title, time, date or role. Print, PDF and CSV use the matching cues. Escape clears the cue search and preserves the team selection.

Personal run sheets accept both service dates and cue dates in search. For example, a 00:15 cue during an overnight service is searchable by the next day's date. Personal and calendar schedule exports pair each cue's calendar date with its local clock time. The on-screen timeline keeps day offsets relative to the service.

Use the service selector in personal run sheets to limit your cues and exports to one service. Times, rooms and numbered labels distinguish same-day services in the selector, headings and combined exports. Choose **All services** to clear the selection.

Personal run sheets and exports show cue durations in minutes. **Shared slot** means the song is included in a scheduled block and has no separate time allocation.

Choose **Show cue team** to see the other visible assignments for each of your cues. Open a linked name to view the profile when permitted. The team display does not add names to personal exports.

Personal run sheets show cue notes for your assigned items. Select **Include cue notes in exports** to add them to CSV, PDF and print. Changes to the displayed duties or notes reset this selection.

In personal run sheets, use the chart or audio link beside a song to open the scheduled arrangement in a separate tab. These links stay out of printed and CSV duty lists.

The **Only events with unfilled roles** filter also applies to **My songs** and personal run sheets. Clear it to include fully staffed services again.

Managers can select their own duties, requests or confirmations and check **Only events with unfilled roles**. A vacancy anywhere in the event qualifies, even outside the manager’s role category. Hidden names and unresolved ChurchTools assignments do not count as vacancies. Personal exports still contain only the manager’s matching duties. Save the combination in staffing filters to reuse it.

### Check bulk coverage before assigning

Open **Compare workloads** and run **Check absences**. Expand **Checked volunteers by service** to see dates with the fewest options first. Each count covers the checked volunteers and treats the date independently. A zero shows whether the role is missing, read-only or already filled. For an open slot, the summary counts one reason per checked volunteer in this order of priority — absence, schedule conflict, existing assignment to that role, then unverified qualifications. Select a name and slot to prepare a single-service preview. This replaces the current selection without sending a request. After a complete check, **Rank checked volunteers by most compatible services** sorts the displayed volunteers by the maximum number of non-overlapping services they can cover. It accounts for qualifications, existing assignments, absences and fixed slot choices. Ties follow the selected workload order. The count describes the suggested combination before manual changes. Use **Show more** and check absences again to include more people. Preview the chosen duties before assigning.

When you keep marked dates after applying a staffing change, expand **Last assignment by date** to see which events were saved or skipped. The list shows why dates were skipped. Use **CSV** or **Print results** to share the results without volunteer names. All three views omit events moved to another date or no longer editable for the selected role. To cover the remaining dates with another volunteer, choose **Review dates skipped during assignment**, select the volunteer and preview again.

In the marked-event planner, exclude exceptions from the preview and apply the remaining dates with the selection retained. **Choose another volunteer for excluded exceptions** reopens only the excluded conflicts for the same role. It clears the previous volunteer and slot choices, skips occupied slots and requests confirmation by default. Select a replacement and preview again before applying. Manually unchecked dates stay out of this selection.

After a partial assignment, **Review dates skipped during assignment** selects the skipped dates that still have an editable slot for that role. Dates excluded before applying remain separate. The planner clears the previous volunteer and asks for a new preview.

When a role has both open positions and declined assignments on different dates, **Add vacancies only** selects one open position per eligible event for that role. **Add one per event** also includes dates where only a declined assignment is available. Its count shows how many declines it would add. Both actions preserve your existing selections. Review the selection before assigning.

In the roster coverage report, expand **Needs cover** for a role that appears at two or more events. If an event has several matching positions, check the slot number. The planner prefers an open slot over a declined assignment. Only positions visible in that report are offered.

In the detailed vacancy report, use **Add one vacancy per role and event** to prepare separate previews for multiple roles. This keeps manual choices and adds a maximum of one open slot per event for each active catalog role with vacancies at two or more editable events. Review the volunteer and dates separately for each role. Selecting vacancies does not send requests.

When several roles need cover at two or more events, **Select one gap per role and event** also includes declined slots. The button shows the number of additional slots and how many are declines. It preserves manual selections and prefers a vacancy when both are available. Review each role separately before applying changes. In the date list, select the role and slot number to inspect the existing assignment before previewing. Unchecking a date hides its position link.

Each selected role shows its event count. With one event selected, open the exact slot from the summary or select another eligible event for the same role. With two or more events, the preview is available. **Clear this role** removes only that role’s choices and preserves the other previews.

If an included event changes after preview, check the affected events and follow the role links to inspect the current positions. Preview again before applying. A change to an excluded event leaves the preview in place.

## Open a specific position from the run sheet

When a role appears more than once, use **Choose position** beside the role to jump directly to a team, slot number and visible assignee. The role button still opens the first match. Use **Previous position** and **Next position** to step through the matches. **Back to run sheet** returns to the original control with the current filter intact.

In the run-sheet responsibility filter, managers can choose **Staffing issues by team**. Each team count represents distinct run-sheet entries. A shared entry can appear under several teams. The view retains the entry’s full responsibility information while limiting staffing warnings and reminder drafts to the chosen team. Roles without a matching position remain available in **All staffing issues**.

## Resolve run-sheet timing conflicts

In an editable event, expand **Review timing**. Select an item to focus its duration. For a single overlap or event overrun, **Shorten** shows the proposed duration. When at least two durations can be reduced, expand **Review shorter durations for fixed starts and event end** to compare each old and new value before applying the changes to the draft.

In event and template run sheets, expand **Find song** to search by title, author, CCLI number or arrangement details. Matching active alternatives appear under **Arrangement**. Selecting one links that version directly and uses its duration when available. Enter several terms to narrow the options. The current link stays selected until you choose another song or clear it. Open the arrangement menu to compare key, tempo, time signature and duration. An arrow shows how selecting a different version would change the scheduled minutes. Zero-minute reprises retain their timing. To retain a positive duration for one change, check **Keep scheduled minutes** by the song or arrangement you are changing. Replacing a linked song preserves a custom cue title. A title matching the old catalog title follows the replacement.

When editing a song, **Upcoming services affected** compares the saved and proposed arrangement name, key, BPM, time signature and duration. It lists upcoming services and active template cues that use the changed arrangement, including cues that follow the default. An arrangement’s own key, tempo or time signature takes precedence over the song defaults. For songs without arrangements, the preview shows changes to the song defaults. Adding the first arrangement or removing the last one also shows which services will switch between song defaults and arrangement settings. The preview lists each affected cue by run-sheet number and title. Open the saved run sheet or a linked cue in a new tab to compare it with your unsaved song changes. Cues without a unique stable identifier are listed by number only. For a medley it totals known arrangement durations in the shared slot and reports the minimum overrun against the slot’s original number. For upcoming services and active templates, the warning also shows the shortest whole-minute slot that fits the known durations. Missing durations can make the actual overrun larger. The preview leaves scheduled cue durations unchanged.

Printed and PDF run sheets show each known arrangement’s playing time in the Song column. If the known playing time exceeds the scheduled slot, the last timed song in that slot shows the overrun. Missing or restricted arrangements do not contribute to the calculation. In the PDF, long notes, staff lists and credits continue under the same cue number and title. Count the scheduled minutes only once per cue.

Check the music warnings before shortening a slot. For a medley, the minimum includes all linked arrangements in the shared slot. When some proposed changes are too short or cannot be checked, **Apply only changes that fit the music** skips those slots. **Apply shorter durations to draft** includes every listed change, even those with warnings.

Bulk correction keeps start times fixed and skips zero-minute reprises. It leaves conflicts with no positive time available for manual review. It is unavailable for all-day events, restricted items and plans with service phases or imported offsets. Review any remaining warnings before saving.

## Check the song list before rehearsal

The event song list, printout and PDF total known playing time for the visible song cues. Each reprise counts separately. Cues without a duration are counted separately from the known time.

In event, personal and marked service song lists, use the key, BPM and time signature selectors to match exact arrangement values. Selectors appear when the cues differ. Combine them with text, person, duty and warning filters. A cue must match every selection. The printed list, PDF and CSV retain original song numbers. Choose **All** to clear a selector.

Open an event’s song list and choose **Any warning** to review missing keys, tempos, time signatures, unavailable arrangements and timing overruns together. Each run-sheet entry appears once, even if several checks flagged it. **No warnings** shows entries that passed these checks. Printing and CSV export follow the selection.

In the run-sheet editor, expand **Review proposed durations** and uncheck any slots to leave blank. **Clear selection** lets you choose individual slots from scratch. After you make a selection, newly added slots and changed minutes need to be selected again. **Fill missing song durations** applies only the checked suggestions to the draft. For medleys, Smart-Church adds the arrangement lengths in seconds and rounds up once to whole minutes. It preserves existing times and zero-minute reprises. A shared slot stays blank if a song is restricted, its arrangement is unavailable, a duration is unknown or the total exceeds 24 hours. Review the draft before saving the event.

Use **Run-sheet role** to find the cues for one role. A shared cue stays in the list, but names, staffing warnings, role columns and reminder drafts cover only the selected role. Choose **All roles** to see people assigned directly to the cue as well.

Song restrictions also apply to local and imported team notes. A shared cue requires access on both the current event and the source run sheet. If access is denied during a save, the editor clears the notes and draft. Reload the run sheet to check current access.

To repeat instructions, open an empty local team note and choose **Reuse a note from this team**. Select a cue by its number, time and title. Review the copied draft before saving. The picker uses only visible cues in the same local team column and excludes headings, restricted cues and imported notes.

In the run sheet, expand **Missing notes by team** and choose **Export missing notes (CSV)**. Each visible gap gets one row with the event, scheduled time, item, team and source. The checklist follows the current filters and excludes note text, responsible-person fields, restricted items and headings. Fill local gaps in Smart-Church and update imported notes in ChurchTools.

Open **Set list** in the live run sheet to review songs in service order, including reprises and shared time slots. Select a song to open its arrangement when catalog access is available. Use **Song assignments** to show **My songs**, a specific role, or songs without a role, person or responsibility text. Personal songs include direct assignments and duties you have not declined. The selection applies to exports and playing-time totals. Shared-slot warnings still consider the whole block. Choose **Incomplete song details** under **Rehearsal check** to review missing keys, tempos and time signatures together or select a single field. Arrangement values take precedence over song defaults. Unavailable versions are listed separately. Use **Rehearsal check** to find songs without an active arrangement, chart link, audio link or duration. For saved song cues, check whether none, some or all selected teams have notes. Local and ChurchTools columns remain distinct even with identical names. Gap reports identify missing teams without including note text by default. The list totals known playing time and counts unknown durations separately. **Slot overrun** shows all songs sharing an overlong slot. The excess is for the whole block and is repeated on each song. **No scheduled minutes** finds songs without allocated time. The link checks consider usable HTTPS links on the active arrangement, independently of uploaded files. Print or download CSV and PDF copies of the filtered list. Visible team notes are optional. The exports omit spoken cues, restricted songs, general cue notes and volunteer columns.

In the live run sheet, **Next song block** previews the next group of visible songs after the current block, even when spoken items come first. The preview follows the live leader when a session is active. Scheduled mode shows the preview when the next timed item does not already show those songs. Open a linked song for its arrangement. Restricted cues are skipped.

For a single service, open **Song team notes** and choose a team to read notes on visible song cues. ChurchTools and local columns are separate. The rehearsal list shares the run sheet’s team selection. After choosing a team, select additional teams to compare their labelled notes. You can save the selection for other events in this tab. Choose **Some teams missing notes** to find cues where at least one selected team has instructions and another does not. The cue lists the teams still missing notes. In the run-sheet editor, **Missing notes by team** counts blank fields out of visible items with stable IDs. Start from a local team in this list to keep **Save and open next gap** in that column. Imported teams show counts only. For all visible columns, managers can choose **Add first missing local note** to open the first empty local field in the filtered rows. Review and save the draft explicitly. **Save and open next gap** saves the current note, reloads the run sheet and opens the first remaining empty local field in the filtered rows. If a concurrent edit interrupts saving, **Combine both in draft** places the latest saved text above your draft for review. It is available when both versions are distinct, nonempty and fit within 4,000 characters. Save explicitly to continue. Imported columns stay read-only. The live run sheet also shows this check for spoken items and transitions, with the scheduled time and missing team labels. With multiple teams selected, **Without team notes** lists cues with no notes from any selected team. Switch between **With team notes** and **Without team notes** to review coverage for the selected team. Only visible song cues with a stable run-sheet item ID count. Select a cue to open its run-sheet entry. Team notes stay out of rehearsal CSV and printouts.

Use **All services** to narrow the rehearsal list, timing, exports and reminder drafts to a single service. **Open cue in run-sheet order** lists the visible songs chronologically and opens the selected occurrence, including reprises.

In personal and marked rehearsal lists, search across the song title, arrangement, key, tempo, meter, service and cue. Every word must match the same cue and its service or song details. For example, **Organ 110 4/4** finds the matching version. Use **Rehearsal links** to show arrangements with a chart, audio, both or neither. This checks usable web links separately from attached files. The CSV and printout use the filtered cues and omit the URLs. The list and printout sum known arrangement durations in minutes and seconds, counting each reprise separately. Cues without a duration are counted separately. This is playing time, excluding breaks and spoken items.

For several marked services, open the rehearsal list and choose **Over scheduled time**. Filter counts refer to arrangements. Each matching event shows only the affected occurrences. A medley shares its scheduled minutes, with the excess shown on the last song with a known duration. Select the cue to inspect its run-sheet entry. The CSV, printout and reminder draft use the filtered list. Use **Missing arrangement duration** to find recordings without a known length. Use **No scheduled minutes** to find songs with no time allocated in the run sheet. A zero-minute reprise shares the time of its medley within the same service phase.

Managers can use **Show in run sheet** beside an unavailable catalog link. The list shows the item number and scheduled time separately from the songs available for export. Restricted items are omitted. If the catalog request fails, choose **Retry song catalog**. The event stays open and a successful retry opens the song list if focus is still on the loading notice.

## Review weekly volunteer hours

In the roster matrix, enable **Check linked volunteers across all events** and select **Both duties confirmed** to review only collisions between accepted assignments. The links and overlap export follow this filter. Clear it to include requests again.

In the workload report, use **Service, location or room** to narrow assignments and event totals independently of the volunteer or role search. Overlap checks still include visible duties elsewhere. Open **Overlapping duties** and choose **Export overlapping duties** for one CSV row per volunteer and pair of services, including both venues and the volunteer’s roles. The overlap in minutes stays blank when a duration is unknown. Detailed workload exports and printouts include time, location and room. A (+1) after the end time means the duty continues into the following day. Choose **Summarize by volunteer**. Sort by **Confirmed (h:mm)** to compare accepted duties or **Additional unconfirmed (h:mm)** to see how much more time each person could spend if all other active assignments are confirmed. These columns follow the current filters. Select either time to see the relevant duties and open an event at its roster position. An overlapping request adds only the minutes outside confirmed duties. The additional-hours list shows every request extending beyond confirmed time, including overlapping requests, but counts each minute only once. Declined and untimed events contribute no hours. The weekly breakdown, CSV and print reports use the same calculation.

Enter **Maximum hours in the busiest week** to enable **Weekly limit review**. The default shows volunteers within the limit. Choose **Unconfirmed duties would exceed limit** to find weeks where accepting all remaining duties would put someone over, or **Confirmed duties exceed limit** for weeks already over. A week exactly at the limit is within it. Select **Weeks over limit** to inspect the affected weeks and open the duties. The weekly CSV and print report include only matching weeks. Volunteer totals still cover the full filtered period.

In the volunteer summary, sort by **Busiest week (h:mm)** and select a time to see every Monday–Sunday week tied for that person's highest scheduled hours. Expand a week and select an event to inspect the duty. The **Scheduled (h:mm)** column covers the entire selected period.

Enter **Minimum scheduled hours in a single week** as decimal hours (for example, 2.5 for two hours and thirty minutes). The summary keeps volunteers who meet the threshold at least once. Weekly CSV and print reports include only qualifying weeks. Reset the filters to see quieter weeks again.

To check the calculation, assign two simultaneous one-hour duties to one volunteer on Sunday and one hour on Monday. The total should be 2:00 and the busiest week should be 1:00, with both weeks listed. A Sunday duty continuing past midnight contributes time to each week. All-day events and duties without a usable duration appear under **Untimed events**.

## Staffing slot counts

In the duty roster, open **Upcoming assignments needing qualification review** and select **Only unfilled positions with unavailable requirements** to find open slots that need attention. Search by team, role or event and select a result to open the exact position. Choose **Export filtered review** to download all matching positions, including those beyond the first 20 shown. Each CSV row includes the event date and time, team, role, slot number, volunteer and issues. The report can contain personal information, so share it only with authorized planners.

For an editable event, check the requirements in the event editor. Select replacements and explicitly remove unavailable requirements before saving. If the qualification list fails to load, retry before changing requirements.

When merging a template into an existing roster, check the preview for additional positions. An existing position must cover all qualifications required by the template and disable swaps if the template does. Otherwise Smart-Church keeps the existing assignment and adds an open position with the required settings. Applying the same template again reuses matching positions.

Set the number of people needed for each catalog role in an event or its reusable template. Additional slots inherit the first slot’s category, qualifications, and swap setting. Reducing a count removes unassigned slots first. Clear any additional assignments individually before reducing the count further. Run-sheet items stay linked to a role while any slot with that name remains. New recurring gatherings use the same slot counts throughout the series. When Calendar generates an event or a series from a service-plan template, the manager can adjust the role counts for that generation and keep the original template.

## Recorded facts and agenda PDF

Event and service-plan template editors can select which built-in and custom facts will be recorded. New events inherit the template’s selection, including events generated from Calendar. The recorded facts panel keeps previous values available after a selection changes or a fact is archived.

Open a run sheet and choose **Download agenda PDF** to save a paginated copy with timings, song details, and responsibilities you can view. **Print run sheet** opens the browser’s printing controls.

## Volunteer qualifications

Event managers can define location-scoped qualifications and free-text categories, then maintain which member records hold each qualification. A service-event role or reusable service-plan template role can require one or more active qualifications. Applying a template copies its requirements to the event while preserving matching volunteer assignments; generating service events from a calendar series copies requirements to every generated event. Direct assignment and bulk assignment filter candidates to volunteers who hold every selected requirement; the API independently checks qualifications on create, edit, bulk assignment, duty-swap acceptance, template save, and calendar-series generation. Removing a qualification from a volunteer or deactivating a qualification is blocked while a future service role or active template still requires it, so requirements cannot silently become invalid. Qualification definitions and volunteer mappings are included in core site replication snapshots.

Bulk assignment checks each qualification against the event date. A qualification remains valid on its expiry date. The role lists missing, expired, unverified or unavailable qualifications beside the selected volunteer’s duties. A failed group lookup shows a retry option, while a completed check can identify a linked group membership requirement.

## Role categories

Managers can give each event or reusable service-plan role an optional category, such as Audio or Welcome. Categories are limited to 80 characters and can be left blank; existing event and template data continues to work. In the Events list, managers can filter the duty roster to one category or uncategorized roles. The staffing CSV follows the selected category and includes the category label as its own column. Applying a service-plan template carries category labels and qualification requirements forward while keeping matching volunteer assignments.

## Review a service template in the event editor

Choose a template and expand **Review run sheet** to check the cue order, times, durations and roles. For a new event, **Apply event defaults** previews the supplied title, type, location, times and description. An all-day event keeps its all-day setting and ignores the template times.

For **Insert from template**, select **Use existing positions only** to keep the roster unchanged, including when all 40 slots are in use. Match the roles on the selected cues or leave them unassigned. Insertion copies cue notes and omits direct person assignments. **Undo insertion** restores the previous draft and roster.

When applying a run sheet without its template positions, match each missing role to a role on the event or choose **Leave unassigned**. **Leave remaining roles unassigned** keeps mappings already chosen. These changes apply to the copied cues only. They preserve directly assigned people and leave your roster and source template untouched.

If the editor receives a newer revision while the preview is open, **Apply template** pauses. Check the updated preview and choose **Use this revision** or cancel. Applying a template changes the draft. Save the event to keep those changes.

## Review a service before publishing the roster

1. In the event editor, choose a template to preview the changes. Select positions, the run sheet or both. New events also offer template defaults. To retain the current time, location and responsible people, clear **Apply event defaults**. For a new draft with only vacant positions and no plan, check the removal list and select **Keep existing positions** if needed. The editor blocks changes that exceed 40 positions.
2. Check the assignments by team. A role called Lead can belong to more than one team. **All visible roles filled with names** includes pending replies. Use **All visible roles confirmed** when replies matter. Both filters respect the current role selection.
3. Open **Staffing follow-up** to separate declined duties from vacancies. For imported services, distinguish a name hidden by ChurchTools from an assignment whose name is unavailable. Neither is proof of a vacancy. The CSV reflects the current filter.
4. In the absence comparison, enable totals without names, then **Compare roles within teams**. Each cell shows people and duties for that role and date. One person with two conflicting assignments counts as one person and two duties. Open the cell to review the affected duties.
5. In the run sheet, choose **Song items only** to keep linked songs and the selected teams' notes in the printout, CSV or PDF. Check the chosen arrangement before sharing.
6. Preview staff email after choosing recipients and dates. If the preview expires or the included song list changes, preview again. The draft remains available.

### Calendar links and files

Expand **Service team** on a linked appointment. Choose **Role category** to narrow the list to one team when a role name is reused. If the category changes before you open a duty, the event opens at the roster overview. Use **Service assignments** to show unassigned, pending, accepted, declined or assigned positions. Assigned covers named assignments without a recorded reply or pending request. Search by role, name, category, cue or position number to narrow the counts. **Show all positions** clears the status filter and keeps the search text.

Open **My run sheet** for a personal list in service order. It combines direct assignments with roles you can respond to, omitting declined roles and restricted songs. A cue assigned both directly and through a role appears once. If only direct assignments are available, the list is labelled **Assigned directly to me**.

Expand **Run sheet for shown positions** to see the matching cues in service order. Shared cues appear once with their matching category, role and slot numbers. Cue assignments use role names, so the same role in two categories can match the same cue. Select a cue to open it in the event. Both personal and team lists support print, CSV and PDF. They include the linked service date, scheduled cue times, durations and matching roles. The team export follows the position filters. The personal export uses your assignments independently of those filters.

When creating a linked service from a new appointment or a recurring date, the calendar checks the selected service template again before saving. If another planner changed it, choose **Review current template** after the calendar refreshes. This clears the previous slot counts and, for recurring services, volunteer selections. Check the duties and run sheet before trying again. If a template is no longer available, select a replacement to create a service. A template conflict leaves the appointment and service unchanged.

### Download event files together

Open **Event attachments** and search by title or filename to narrow the list. With multiple accessible attachments, **Download matching files · ZIP** downloads only the displayed matches. Each file gets a numbered prefix so duplicate filenames remain separate. The browser rechecks access through the event download endpoint for each file. If a file becomes unavailable, or you cancel, no partial archive is saved. For more than 64 MiB of combined file data, narrow the search or use individual downloads.

Use **Attach to same-day events** to share a file across active local services of the same type on the saved date. Services that already have the file are marked **Already attached**. Other matching services start checked. The confirmation counts new attachments separately from files added by another manager during review. Uncheck any you want to skip, including the current service if appropriate. **Attach to these events** adds the file only to checked services. Unchecking a service leaves existing attachments intact. If the matching events change, reopen the review before submitting.

Calendar and attachment changes take effect immediately, even if you cancel the event editor. Save date and time changes first. Link an existing appointment or create an internal appointment in each destination calendar. **Review links** lets you remove a link without deleting either record. If an appointment changes, review the new version before trying again.

**Search attached files** searches titles and filenames within the files you can access. Managers can use **Find a stored file** separately to find files to attach.

### Compare attendance with recorded facts

If recorded facts, custom fields or the monthly comparison fail to load, use the retry button beside the error. Retrying custom fields or the comparison leaves your unsaved visitor and collection entries in place. A retry only reads data and never submits the form.

Collapsing **Recorded event facts** keeps your draft and conflict choices while the event stays open. A label shows unsaved changes or pending review. Save before closing the event or refreshing the page.

If another manager saves changes while your form is open, review the latest values before saving. For each conflicting field, choose **Saved** or **My draft**. Collection amount and currency stay together. **Update draft for review** keeps independent edits and returns to the form without writing. Check the result and select **Save facts**. If the event’s selected fields changed, the review offers to discard the draft and load the new fields.

The monthly attendance table shows how many eligible events have recorded counts. For example, 2 / 3 means one event still lacks counts. Check that coverage before comparing totals with last year. An empty count differs from a recorded zero.

Use **Use attendance total as visitors** only when your church counts visitors the same way as attendance. It fills an empty draft and requires a separate save. For the date-range or marked-event CSV, enable **Include attendance columns**. Include events without recorded facts as well to capture services with attendance alone.

### Filtering duty reports

In Reports, choose Event staffing or Event absence conflicts. Role and category match complete names regardless of capitalization, so Audio excludes Audio assistant. Person matches part of a name. Combine these filters with duty status and date range, save the report for reuse, or export the filtered rows to Excel.

For absence conflicts, choose Awaiting response, Confirmed, or Assigned without a request. An imported assignment without a recorded request is separate from a pending reply. Open a duty from the report using its original slot number, even when the filters hide earlier slots.

### Finding a volunteer in the roster

Use Show services with this volunteer to search assigned names, including names imported from ChurchTools. A partial name can match several people. Matching events retain teammates and open roles in the matrix. Mark visible events uses the filtered dates. Existing marks stay selected until you remove them, including marks outside the view.

With One column per role enabled, Dates by selected role can filter requested, confirmed, assigned without a request, or declined duties for the searched volunteer. The matrix keeps teammates visible. Individual exports, printouts and email review use the matching duties only. Missing and unfilled slots still refer to the team.

Export matching duties downloads one CSV row per matching assignment in the displayed columns and dates, with the original slot number and separate event and duty statuses. When names overlap, use Narrow by volunteer to select a contact by a sample service and role. Unlinked assignments with the same displayed name are grouped together and may belong to different people. If the selection disappears after filtering, choose All matches or edit the search to reset it. Export matrix still includes teammates. Print matching duties starts each linked contact on a separate page. Unlinked names get separate sections by displayed name. Check those assignments before sharing a schedule. With staff email permission, narrow the search to one linked contact to review an email for requested and confirmed duties across up to ten services. Cancelled services, declined duties and assignments without requests are excluded. Opening the review does not send email. Compact counts mode hides individual actions.

### My duties without a request

Choose this personal filter to find your linked ChurchTools duties without a recorded response or pending request. Cancelled services are excluded. Save the filter or use the personal CSV, calendar and print actions. Personal run sheets and songs follow the selected roles and exclude unrelated direct agenda assignments.

### My declined duties

Use this filter to review declined roles on services that have not been cancelled. The list and month views support CSV and print. Declined roles are excluded from active calendar downloads and personal run sheets and song lists.

### Open roles for me

Select Open roles for me to find services with a position you can claim. The list expands matching roles and the month view shows their names. Open an event to review the role before claiming. Imported and cancelled events are excluded. Availability can change before you claim a position.

### Services crossing midnight

Enter the service date and start time as usual. An earlier finish means the next calendar day, indicated by (+1) in the schedule. Equal start and finish times are invalid. Use All day for an all-day service.

ChurchTools sync accepts an explicit next-day finish earlier on the clock than the start. A same-day end before the start or an interval of 24 hours or more cannot be represented. Imported template durations must be whole minutes and shorter than 24 hours.

Calendar appointments can generate overnight services individually or as part of a series. The preview marks next-day finishes with (+1). Timed appointments must fit within less than 24 hours on the location clock after time zone conversion.

### Opening a run-sheet item from a report

In the service plan report, event managers can select a linked plan item to open its current position in Services & Events. Section headings, restricted songs and older items without a saved identifier remain plain text. If an item has been removed or is no longer accessible, the event opens with an unavailable message. The Excel export omits internal item identifiers.

Filter the service plan by exact role, exact category or part of a responsible person's name. Combined filters must match the same assignment. A name alone also finds direct assignments. A role alone can find cues before someone fills the slot. Filtered rows retain their full team context, original order numbers, sections and times in the report and Excel. Filtering is applied after scheduling, so the full plan must fit the report size limit.
The service-plan report lists roles needing cover on active plan items. Declines remove an assignee from coverage. Hidden or unresolved ChurchTools names still count as assigned. Selecting Roles needing cover clears the assigned-person filter and retains role and category filters.
In the live run sheet, select the teams and open **Team cues in service order** to print or download the matching cues as CSV or PDF. The export keeps the service timing, responsibilities and general cue notes. Team notes are optional and start unchecked. Closing the list or changing teams resets that choice. Restricted songs and cues without selected team notes are excluded.
The **Team note checklist** combines completely and partially missing team notes in service order. Its print, CSV and PDF versions contain the cue time, item and missing team labels only, with no note text. Only accessible cues with stable IDs are checked.
In the roster matrix, split columns by role and choose **Needs cover (unfilled or declined)** under **Dates by selected role**. The matrix retains other duties on matching dates for context. Coverage by event narrows to the selected vacant and declined slots. Use **Missing role slot** to find dates where a role has no slot at all.
When a role has both vacant and declined slots on the same date, expand the coverage summary to choose vacant or declined slots first across dates. The count shows how many dates would change. Dates with only one kind of slot keep their selection. Adjust individual slots before previewing the batch. These choices do not apply assignments.
Under **Summarize by volunteer**, select **Only volunteers with overlapping timed events** or sort by **Overlapping time (h:mm)**. Select a duration to see every affected duty. Each minute shared by two or more distinct timed events counts once, including across midnight. Multiple roles at a single event do not cause a conflict. Declined duties, cancelled events and unknown durations are excluded. The summary and its export use the filtered workload. Use **Overlapping duties** to check linked volunteers against other visible events outside those filters.
Weekly workload details, printouts and CSV split overlapping time at Monday midnight. A conflict from Sunday 23:30 to Monday 00:30 contributes 0:30 to each week, even when more than two events overlap.
In the ChurchTools staffing comparison for one or more events, filter for increases or decreases in assignments, vacancies or unverified slots after refresh. Each filter compares proposed and saved counts within a role and category. Unknown counts do not imply zero. Equal totals can still hide a person change, so use Different assignees to review replacements. Filters narrow the preview and role export. A refresh still covers the entire event.
In a linked calendar appointment, combine **Needs cover** with **Run sheet links** to find vacant or declined positions with one or more visible cues, multiple cues, or none. The roster export follows the filters. Restricted cues do not count. Choose a position to open its original service slot.
Under Absences, choose **Preview all duties** after filtering conflicts. Choose PDF to download the duties shown in the preview across all matching pages. The report includes volunteer names, service time, location, role, category and response. It omits absence reasons and private notes. Closing the preview cancels a pending PDF download.
In **Preview all duties**, select a numbered role to open that assignment in Services & Events. The link carries the original person, response, category and event time for verification. Rows without a complete link remain plain text. IDs used for navigation are excluded from the downloadable reports.
In the service plan report, select the song title to open the catalog with the reported arrangement selected. If the linked arrangement has disappeared, the catalog shows an unavailable message and lets you choose a different preview. Restricted songs have no catalog or arrangement links. The spreadsheet omits navigation IDs.
Use **Song review** on the service plan report to list linked songs, incomplete or complete metadata, unavailable arrangements, or individual missing fields (key, BPM, time signature). The same selection applies to the spreadsheet. Restricted songs are omitted from song-only results. Missing arrangements are flagged separately so the song default cannot mask the gap. Filtering preserves cue order and times.
In Scheduled dates, **Export draft dates** downloads the proposed series as CSV without saving events. It includes original and adjusted dates, start and finish times, location and room. Skipped dates are omitted. Overnight previews show the next calendar date. If moving the start makes an existing end date invalid, review the suggested 90-day range before saving.
