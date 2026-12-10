# Community Feed

The module provides a location-scoped post feed with group visibility, group subscriptions, scheduled publication, post editing, comment controls, four reactions, filters, hide/unhide, shareable post links, user-submitted post reports, a site-admin review queue, and an in-app notification inbox. Members with private People access can search active location members, insert an `@Name` mention in a new post, and notify linked accounts who can see that post. Mention inbox alerts are in-app only; a Community Feed worker sends scheduled-post mentions when their publication time arrives, with retry and duplicate protection.

Feed notifications cover published posts in groups the recipient follows (or member-only group posts), reactions, and comments. Users can set separate per-location preferences for these three notification kinds; all are enabled by default. Preferences affect newly created notifications only and do not hide posts or delete existing inbox history. The inbox shows unread state, supports mark-read actions, and checks the current post visibility before showing a notification.

Group leaders and managers can choose no automatic new-post alerts, active members or everyone who can read the post. Members can follow the group default, opt in or mute new-post alerts for groups they can view. Following, email consent, and the weekly digest have separate controls. The publication worker handles scheduled posts without requiring a mention. Each post is processed once, and email retries recheck current access and alert preferences.

Community Feed email alerts have separate per-location settings for new posts, reactions, and comments. These event-kind settings are subordinate to the explicit location-level Email notifications opt-in in Notifications: both the relevant Community Feed email setting and the master opt-in must be enabled when the alert is created, and the shared delivery worker rechecks the master opt-in before sending. In-app Community Feed settings remain separate and continue to control the Community Feed inbox. The master opt-in also remains responsible for email address, administrator delivery configuration, and bounce/complaint suppression. Email messages use generic content and do not include post text, titles, or group names. The shared queue retains its retry behavior; delivery status appears in Notifications when the corresponding in-app alert is enabled. Older snapshots without email alert preferences restore with email alerts enabled.

Users can opt in to a weekly post digest for each location by selecting a weekday in Community Feed notification preferences. It queues at 08:00 local time when new visible posts are available and requires the location's master Email notifications opt-in. The email prompts users to sign in and view the posts they can access. The digest setting is separate from individual post alerts. The Community Feed email history shows the recipient's 30 most recent delivery records at the selected location, including email-only alerts and digests.

Group subscription, post destination, filter, and linked-group selectors show active groups only. The API validates new subscriptions, destinations, and group links as active. Existing posts and group links remain stored and continue to follow their existing visibility rules when a group later becomes inactive; users can still unsubscribe from an older group subscription.

The feed combines text and group filtering with author, audience, and inclusive publication dates in the location’s time zone. Author search lists only authors of posts the reader can access in the current location and archive view. Local author selection excludes external posts. External posts still respect the audience and date selections.

## Group posting policies

Groups managers can set a managed type's posting policy. The type controls whether its groups can enable posting, their default posting state, which members can author posts, the maximum and default audience, and the default comment setting. Group leaders and managers can override the group's inherited settings where the type permits it. A role-based policy uses stable role IDs, so renaming a role does not interrupt permission.

The group view opens the feed filtered to that group. Available composer destinations and defaults reflect current permissions. Leaders and Groups managers can add a short plain-text invitation that appears in the composer for the active group when posting is enabled. The server rechecks the policy when saving, including the members-only audience limit. Policies apply to new posts. Existing posts retain their saved audience, comments and publication schedule.

## Editing and audience changes

Site admins can set the author editing window for the location to unlimited or ten minutes after publication. Authors can prepare a scheduled post up until it publishes. Administrators can manage posts after the author window ends. The window applies to edits to the post, including audience, comment availability, expiry, attachments and links. Authors retain the existing delete action.

An editable group post can use group members, the location, or Follow group visibility, subject to its current audience limit. Reading posts and downloading attachments use the current audience. When group visibility expands, existing Follow group posts switch to members-only in the same transaction. The feed records when a published post was edited.

An active public group can share a published Follow group post by its exact public link. The page includes the post title, body, publication time and public group name. Links stop serving the post when its audience or group visibility changes, or when the post expires. Files, comments and linked records use their signed-in access checks.

Site admins can create website feeds in Community settings, include all public groups or selected groups, and set the number of recent posts. The settings panel produces sandboxed iframe code. The embed reads current public access each time it loads. Replacing or revoking its link invalidates the previous URL. Only the token hash is stored, including in standby snapshots.

Group leaders and managers can allow other Smart-Church installations to follow an eligible public group. A subscriber enters the source installation’s web address, searches its opted-in public groups and follows individual groups. Followed posts appear in All posts and Following with the source location and a link to the original. The browser fetches these public posts without local sign-in credentials, and refreshing clears content that the source has withdrawn. Following an external group is a per-account, per-location preference.

Site admins can order recommended local groups and external websites in Community settings. Visible local recommendations open a group’s posts and prioritize eligible destinations in the composer. Members can search all recommended external websites with one search or enter a website address directly. Each external site still decides which public groups other installations may follow.

## Managed website post imports

A site administrator can approve individual public groups, preview their currently eligible posts, and generate, replace, or revoke a website import credential in Community settings. An empty approval list produces an empty post collection. The website connector has its own settings and credentials.

The destination server sends the credential as `Authorization: Bearer <credential>` to `GET /api/public/community-feed/website-import`. The credential is displayed once, and Smart-Church stores its hash. Keep the credential in the website's server-side settings. The response is uncached and includes `schemaVersion`, the stable `publicationId`, the settings `revision`, `complete`, and `posts` with `id`, `groupId`, `groupName`, `title`, `body`, and `publishedAt`. The destination can use `groupId` as a stable group-derived tag and display `groupName` as its current label. Render post text as text.

Upsert records by publication and post ID on successful refresh. When `complete` is true, remove previously imported records for that publication that are absent from the response. A complete empty response withdraws all its imported posts. A response truncated at 500 posts has `complete: false`, so it can update the records it contains. A failed request gives no collection to apply. The destination controls when it refreshes and how it displays imported posts.

### Website News page

A site administrator can publish a News page in Community settings, enter its title, choose which source group tags it shows, and set the maximum number of visible posts. With an active source publication at the same location, **Import now** refreshes the page. The server also refreshes it every 30 minutes. It imports the complete eligible collection from the local database. The display limit controls what visitors see.

Visitors can filter by group on the public page. A group keeps the same tag when its name changes. Source edits appear after the next refresh. Withdrawal of approval, a switch to a private audience, expiry, or deletion hides the post immediately. Disabling the News page closes the public page. Revoking the source credential withdraws imported posts immediately. Published standalone articles remain available while the page is enabled. The page keeps its URL when re-enabled.

Website editors can also create their own News tags with a name, a visitor label, a link suffix, a sort order, and a visibility setting. The editor suggests the link suffix from the name and lets the editor change it. They can search imported posts and assign or remove tags. Visible tags become topic filters for matching public posts. Group and topic filters can be combined. An assignment survives a temporary loss of source eligibility and takes effect again if the post is imported and public.

**Standalone website articles** can be saved as drafts, duplicated, published, scheduled, withdrawn, and deleted in Community settings. Each article supports a summary, plain-text body, HTTPS link, and website topics. Publication and withdrawal times control when the article and its direct public URL are available. Authored articles and imported posts share ordering, topic filtering, and the display limit. Selecting an imported group narrows the view to that group.

## Post reports

Members can report another author's visible post with a reason (spam, inappropriate, harmful, or other) and optional details up to 500 characters. The API checks the post's current audience and location. Each member can submit one report per post. Site admins and assigned Community Feed moderators can review open, dismissed, and actioned reports, and update reports with a dismissal or actioned state. Report actions do not automatically remove or hide the post.

Location site admins can grant the Community Feed `Review post reports` module permission to individual location members in Location access. Moderators can list reports and dismiss or mark them actioned. The reports list and status updates apply the same post group-visibility predicate as the feed: a moderator only sees and can resolve reports for posts they can already access. The grant does not change post creation, editing, group membership, or access to Wiki, People, or other module data. Site admins retain access to all reports.

## Media and linked records

- Authors and site admins can attach up to five files per post. Each file is limited to 1 MiB. Accepted types are JPEG, PNG, GIF, WebP, PDF, and plain text. Uploads are stored in the module database with the location and post IDs; downloads require the current location and the same post visibility checks as the feed.
- Authors and site admins can link a post to an active location Person, Group, Wiki page, or Worship song. Search is allow-listed by entity type and location; link creation revalidates that the target exists in that location. The UI renders these as typed references, rather than accepting arbitrary external URLs. Person, Group, Wiki, and Worship song references navigate to their location-scoped destination. Wiki navigation opens the page through the Wiki module's permission-checked page API; unavailable or newly restricted targets show the module's safe error state.
- Wiki link search, creation and feed display respect the linked page's audience; inaccessible or archived Wiki pages are not suggested or shown.
- Feed snapshots are version 25 and include posting policies, invitations, group alert preferences, follows, discovery recommendations, Website post import settings, Website News settings, imported posts, authored News articles and manual tag assignments, and publication markers, edit-window settings, publication and edit timestamps, posts and comments, post attachments and links, notifications, reports, and per-user preferences. Older snapshots restore with compatible defaults when they would not discard newer settings or timestamps.

## Known gaps

- An installation-independent discovery directory, automatic imports into a separate hosted website editor, and integrated People, Calendar and Groups website imports are still pending.
- Attachments are limited to five 1 MiB files per post and the accepted MIME list above; there is no image resizing, video, audio, or virus scanning.
- Moderators can resolve reports only for posts visible to them; there is no automatic post removal. Push notifications are not implemented.
- Song search is available when the Worship Planning table exists; Wiki search is available when the Wiki tables exist. The current module-only implementation catches missing optional Wiki/Song tables and returns no matches.
