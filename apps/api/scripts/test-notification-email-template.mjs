import assert from "node:assert/strict";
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

console.log("Notification email template tests passed: escaped content and safe optional application link.");
