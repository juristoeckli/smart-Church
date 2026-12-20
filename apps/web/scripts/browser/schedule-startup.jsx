import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ServicesEvents } from "../../src/ServicesEvents";

const requests = [];
window.fetch = async url => {
  requests.push(String(url));
  return Response.json([]);
};
const root = createRoot(document.getElementById("root"));
const props = { accountId: "manager", departmentLocation: "Test", departmentTimeZone: "Europe/Zurich",
  contacts: [], canManage: true, csrfToken: "", onNotice() {} };
const month = () => [...document.querySelectorAll("button")].find(button => button.textContent === "Month");
flushSync(() => root.render(<ServicesEvents {...props} departmentId="" />));
if (month() || requests.length || !document.querySelector('[role="status"]')) throw Error("Schedule mounted before location");
flushSync(() => root.render(<ServicesEvents {...props} departmentId="site" />));
const button = month();
if (!button) throw Error("No schedule for location");
button.click();
setTimeout(() => {
  if (month()?.getAttribute("aria-pressed") !== "true") throw Error("Lost early Month selection");
  root.unmount();
  document.body.textContent = "PASS schedule startup";
}, 300);
