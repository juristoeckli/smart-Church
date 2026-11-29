# Chat module

## Church group chats

Chat can associate one existing group conversation with a locally managed church group. Active members whose group contact is linked to a Smart-Church account can open the conversation. A member with a recognized leader, co-leader, owner, or manager role, or a department-level group manager, can create it the first time. Members are derived from the current active group membership; the chat API does not provide manual add, remove, role, rename, or delete operations for a linked group conversation. Existing direct messages and manually managed group conversations keep their existing behavior.

The API checks active group membership on every conversation access and message action. Removing a person from the group blocks their access immediately, even before participant rows are synchronized. Opening the group chat or loading the conversation list synchronizes participants: newly active members with linked accounts are added, and people no longer active are removed. Thus membership is dynamic, while stored membership rows are a cache reconciled on those requests. Other participants and contact details are only returned by the regular conversation APIs to authorized conversation members; the group picker lists only the current user's own active groups.

Deleting a linked church group deletes its associated chat conversation, messages, and related records through a Chat-owned database trigger. Group records managed by an external sync source are not offered for linking.

## Event chats

Managers can activate or deactivate a chat from the details of a locally managed event. Chat grants access to active accounts linked to a current roster assignment with a pending or accepted response. A manager's role grants control over the room's availability. Reading or sending messages also requires an eligible assignment.

Reassignment, decline, cancellation, and deactivation revoke access. Reactivating a room restores its history for eligible staff. Deleting the event removes its chat and messages. An Events manager can also schedule Chat for selected shared calendars. The schedule opens and closes its own rooms around the linked event date. A manual room change takes priority and keeps the room history.

A server administrator with site administrator access can send an account setup invitation from an active event room. The list includes currently eligible roster contacts with an unambiguous email and no linked account. The setup link is single-use and expires after 14 days. Sending requires the configured public HTTPS origin and location email service.

## Replication and limits

Chat snapshot schema version 12 includes scheduled room ownership, event links, and group links alongside the conversations, participants, messages, and receipts. Core data provides the event and group IDs on standby. Both servers must initialize schema 12 for current replication. An incoming standby snapshot must include Chat if the target has event rooms.

A department group manager who is not an active member cannot open or create the group's chat. This keeps the manager role from implicitly granting access to message history or participant lists; a manager must also be an active group member to use the linked conversation. Only local groups are supported. Chat participant synchronization occurs when someone loads the conversation list or opens that group chat, rather than in a background job. Access checks still use live membership, so a removed member is denied immediately, but participant display data can remain stale until the next synchronization request.
