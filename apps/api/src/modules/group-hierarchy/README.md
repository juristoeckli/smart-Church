# Group administration

Group administration manages group trees, membership roles, custom membership values, invitations, and change history for the active location.

Group history can show membership changes only. The filter applies before the 200-entry limit. Membership entries show the name when the contact is still on the roster and summarize changes to role, status, join date, and custom values. The original change details remain available.

Group leaders and managers can review the latest 200 invitations for a group, including recipient, creation/expiry dates and pending, accepted, revoked or expired status. They can revoke pending invitations. Invitation tokens are never included in the history response; a newly created token is returned once so the creator can share the link. Invitation emails are not sent automatically.

## Group leadership roster

Users with `groups_manage` or the Group Administration `manage` grant can load a roster of active group members whose roles identify them as leader, co-leader, group owner, or group manager. The roster shows each person's group, parent group, role, membership start date, and group description, and can be exported as CSV. Email is shown only to site admins and users with private People access. The API caps the roster at 5,000 rows and scopes all group and contact records to the active location.

Role matching normalizes punctuation and case, so common values such as `Co-Leader` and `Group Manager` match. Custom role labels and titles outside those recognized role names are not included automatically.

## Group notes

Active group leaders and location group managers can write notes in the group overview or Group Administration. Notes default to leaders and managers. Leaders and managers can choose to share a note with active members of an active group, while managers can restrict a note to other managers. Leaders can edit or archive notes they authored. Managers can edit or archive any group note. Notes include a title, body, author, and timestamps. The body can contain up to 10,000 characters.

The overview lists the latest 200 notes the signed-in viewer can read. A direct link can open an older note subject to the same group and location permissions. Archiving retains the note for audit and removes it from the list and direct link. Changes to group membership or note audience apply the next time a note is fetched.
