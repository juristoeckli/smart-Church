import assert from "node:assert/strict";
import { eventDescriptionReferenceKey } from "@smart-church/contracts";
import { renderNotificationEmail } from "../src/modules/notifications/email-templates.ts";

const withLink = renderNotificationEmail("New <announcement>", "Welcome &\nsee you soon.", "https://user:secret@church.example/settings?source=email#inbox", "de");
assert.equal(withLink.subject, "New <announcement>");
assert.match(withLink.text, /Welcome &\nsee you soon\./);
assert.match(withLink.text, /https:\/\/church\.example\//);
assert.match(withLink.html, /New &lt;announcement&gt;/);
assert.match(withLink.html, /Welcome &amp;<br>see you soon\./);
assert.match(withLink.html, /lang="de"/);
assert.match(withLink.html, /href="https:\/\/church\.example\/"/);
assert.match(withLink.html, /Smart Church öffnen/);
assert.doesNotMatch(withLink.html, /user:secret/);
assert.doesNotMatch(withLink.html, /javascript:/i);

const withoutLink = renderNotificationEmail("Reminder", "Your event starts tomorrow.", "javascript:alert(1)");
assert.doesNotMatch(withoutLink.html, /<a /);
assert.doesNotMatch(withoutLink.text, /Open Smart Church:/);
assert.match(renderNotificationEmail("Rappel", "Demain", undefined, "fr").html, /Cette notification a été envoyée par Smart Church/);
assert.match(renderNotificationEmail("Promemoria", "Domani", undefined, "it").text, /Questa notifica è stata inviata da Smart Church/);

const hash = "#services-events/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002";
const plan = "https://church.example/" + hash;
const actions = [
  { label: "<Run sheet>\n&A", url: plan },
  { label: "Attachments", url: plan + "/attachments" },
  { label: "My duties", url: plan + "/duties" },
  { label: "Selected requests", url: plan + "/duties/1,40" },
  { label: "Wrong duty suffix repeated", url: plan + "/duties/2,2" },
  { label: "Wrong duty suffix out of range", url: plan + "/duties/41" },
  { label: "Wrong duty suffix", url: plan + "/duties/123" },
  { label: "Wrong attachment suffix", url: plan + "/attachments/123" },
  { label: "External host", url: "https://other.example/" + hash },
  { label: "Different protocol", url: "http://church.example/" + hash },
  { label: "Wrong path", url: "https://church.example/wiki" + hash },
  { label: "Query", url: "https://church.example/?x=y" + hash },
  { label: "Credentials", url: "https://user:password@church.example/" + hash },
  { label: "Wrong hash", url: "https://church.example/#services-events/1/2" },
  { label: "Injected URL", url: "javascript:alert(1)" },
];
const withActions = renderNotificationEmail("Service", "Omitted body", "https://church.example/settings", "en", {
  subjectTemplate: null,
  bodyTemplate: "A custom body with no body placeholder",
}, actions);
assert.ok(withActions.text.includes("<Run sheet> &A: " + plan));
assert.ok(withActions.html.includes('href="' + plan + '"'));
assert.ok(withActions.text.includes("Attachments: " + plan + "/attachments"));
assert.ok(withActions.html.includes('href="' + plan + '/attachments"'));
assert.ok(withActions.text.includes("Selected requests: " + plan + "/duties/1,40"));
assert.ok(withActions.html.includes('href="' + plan + '/duties/1,40"'));
assert.ok(withActions.text.includes("My duties: " + plan + "/duties"));
assert.ok(withActions.html.includes('href="' + plan + '/duties"'));
assert.doesNotMatch(withActions.text + withActions.html, /Wrong attachment suffix|Wrong duty suffix/);
assert.ok(withActions.html.includes("&lt;Run sheet&gt; &amp;A"));
assert.doesNotMatch(withActions.html + withActions.text, /Omitted body|External host|Different protocol|Wrong path|Query|Credentials|Wrong hash|Injected URL|javascript:/);
assert.deepEqual(renderNotificationEmail("Service", "Body", undefined, "en", undefined, actions), renderNotificationEmail("Service", "Body"));
assert.deepEqual(renderNotificationEmail("Service", "Body", "https://church.example", "en", undefined, []), renderNotificationEmail("Service", "Body", "https://church.example"));

const appointmentHash = "#church-calendar/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/2026-12-02T19%3A00%3A00/2026-12-03";
const appointmentUrl = "https://church.example/" + appointmentHash;
const appointment = renderNotificationEmail("Meeting invitation", "An appointment is ready to review.", "https://church.example", "en", undefined, [
  { label: "Open Calendar appointment", url: appointmentUrl },
  { label: "Wrong location", url: appointmentUrl.replace("church.example", "external.example") },
  { label: "Wrong time", url: appointmentUrl.replace("T19", "T99") },
  { label: "Wrong suffix", url: appointmentUrl + "/another" },
  { label: "Unexpected query", url: appointmentUrl.replace("/#", "/?q=more#") },
]);
assert.ok(appointment.text.includes("Open Calendar appointment: " + appointmentUrl));
assert.ok(appointment.html.includes('href="' + appointmentUrl + '"'));
assert.doesNotMatch(appointment.text + appointment.html, /Wrong location|Wrong time|Wrong suffix|Unexpected query/);

const referenceId = "ABCDEF12-0000-4000-8000-000000000099";
const calendarDetails = {
  appointmentTitle: "Arrangements <December> " + "[[person:" + referenceId + "]]",
  description: "Ignored fallback",
  descriptionMarkdown: [
    "**Final** *prayer* ~~previous~~ <script>never</script>",
    "Ahead [[person:" + referenceId + "]] tonight",
    "",
    "- First **item**",
    "- [[group:" + referenceId + "]]",
    "",
    "3. Music [[song:" + referenceId + "]]",
    "4. [Schedule](https://example.org/?view=1&day=2)",
    "",
    "[Unsafe](javascript:alert) [Credentials](https://someuser:secret@example.org/) https://example.org",
  ].join("\n"),
  tags: [
    { name: "<Welcome> & team", descriptionMarkdown: "*Before* check-in [[wiki:" + referenceId + "]]" },
    { name: "Legacy", description: "**Literal** <img>\n[[WIKI:" + referenceId + "]]" },
    { name: "[[song:" + referenceId + "]]", description: "Ignore a tag with no visible name" },
  ],
};
const calendarChange = renderNotificationEmail("Calendar appointment updated", "The organizer changed this appointment.", "https://church.example", "fr", {
  subjectTemplate: null, bodyTemplate: "Voici le changement",
}, [{ label: "Ouvrir le rendez-vous", url: appointmentUrl }], "Information supplémentaire", undefined, calendarDetails);
assert.equal(calendarChange.subject, "Calendar appointment updated");
assert.ok(calendarChange.text.startsWith("Voici le changement\n\nInformation supplémentaire\n\nArrangements <December>"));
assert.match(calendarChange.text, /Description du rendez-vous\nFinal prayer previous <script>never<\/script>/);
assert.match(calendarChange.text, /- First item\n\n3\. Music\n4\. Schedule \(https:\/\/example\.org\/\?view=1&day=2\)/);
assert.match(calendarChange.text, /Étiquettes du rendez-vous\n<Welcome> & team\nBefore check-in\n\nLegacy\n\*\*Literal\*\* <img>/);
assert.match(calendarChange.html, /<h2>Arrangements &lt;December&gt;<\/h2><h3>Description du rendez-vous<\/h3>/);
assert.match(calendarChange.html, /<strong>Final<\/strong> <em>prayer<\/em> <del>previous<\/del> &lt;script&gt;never&lt;\/script&gt;/);
assert.match(calendarChange.html, /<ul><li>First <strong>item<\/strong><\/li><\/ul><ol start="3">/);
assert.match(calendarChange.html, /<a href="https:\/\/example\.org\/\?view=1&amp;day=2"[^>]+>Schedule<\/a>/);
assert.match(calendarChange.html, /<strong>&lt;Welcome&gt; &amp; team<\/strong><p><em>Before<\/em> check-in/);
assert.match(calendarChange.html, /<strong>Legacy<\/strong><p>\*\*Literal\*\* &lt;img&gt;<\/p>/);
assert.ok(calendarChange.html.indexOf("Étiquettes du rendez-vous") < calendarChange.html.indexOf(appointmentUrl));
assert.doesNotMatch(calendarChange.html, /<script|<img|javascript:|someuser:secret/);
assert.doesNotMatch(calendarChange.text + calendarChange.html, new RegExp(referenceId + "|\\[\\[|Ignore a tag|Ignored fallback", "i"));
assert.deepEqual(renderNotificationEmail("Reminder", "Existing body", undefined, "en", undefined, [], "", undefined, {
  description: "[[person:" + referenceId + "]]",
  tags: [],
}), renderNotificationEmail("Reminder", "Existing body"));

const authorizedLabels = new Map([
  [eventDescriptionReferenceKey({ kind: "person", id: referenceId }), "<img src=x onerror=alert(1)> & **Greeter**"],
  [eventDescriptionReferenceKey({ kind: "song", id: referenceId }), referenceId],
  [eventDescriptionReferenceKey({ kind: "wiki", id: referenceId }), "Setup guide [[group:" + referenceId + "]]"],
]);
const withReferences = renderNotificationEmail("Update", "Review the appointment.", "https://church.example", "en", undefined, [
  { label: "Open Calendar appointment", url: appointmentUrl },
], "", undefined, { ...calendarDetails, referenceLabels: authorizedLabels });
assert.match(withReferences.text, /Ahead <img src=x onerror=alert\(1\)> & \*\*Greeter\*\* tonight/);
assert.match(withReferences.html, /Ahead <span>&lt;img src=x onerror=alert\(1\)&gt; &amp; \*\*Greeter\*\*<\/span> tonight/);
assert.match(withReferences.html, /check-in <span>Setup guide<\/span>/);
assert.match(withReferences.text, /check-in Setup guide/);
assert.match(withReferences.html, /<ul><li>First <strong>item<\/strong><\/li><\/ul>/);
assert.match(withReferences.html, /<h2>Arrangements &lt;December&gt;<\/h2>/);
assert.match(withReferences.html, /<strong>Legacy<\/strong><p>\*\*Literal\*\* &lt;img&gt;<\/p>/);
assert.ok(withReferences.html.includes('href="' + appointmentUrl + '"'));
assert.doesNotMatch(withReferences.html, /<img|<script/);
assert.doesNotMatch(withReferences.text + withReferences.html, new RegExp(referenceId + "|\\[\\[", "i"));

console.log("Notification email template tests passed for plain notifications, safe action links, and rich Calendar details.");
