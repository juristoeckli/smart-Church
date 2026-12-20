import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ServiceRecurrence } from "../../src/ServiceRecurrence";

function Editor({ start }) {
  const [interval, setInterval] = useState("");
  return <form><ServiceRecurrence start={start} interval={interval} onInterval={setInterval} /></form>;
}
const root = createRoot(document.getElementById("root"));
const render = start => flushSync(() => root.render(<Editor start={start} />));
render("2030-01-20");
const form = document.querySelector("form");
const select = form.elements.recurrence;
function choose(value) {
  select.value = value;
  flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
}
choose("monthly_last");
if (form.checkValidity() || !form.querySelector('[role="alert"]')) throw Error("Invalid anchor accepted");
render("2030-01-27");
if (!form.checkValidity()) throw Error("Last Sunday rejected");
const data = new FormData(form);
if (data.get("recurrence") !== "monthly_last" || data.get("recurrenceEndDate") !== "2030-04-27") throw Error("Default dates");
const dates = () => [...form.querySelectorAll("time")].map(el => el.dateTime).join();
if (dates() !== "2030-01-27,2030-02-24,2030-03-31") throw Error("Last weekday preview " + dates());
choose("monthly_weekday");
if (dates() !== "2030-01-27,2030-02-24,2030-03-24") throw Error("Fourth Sunday preview");
choose("");
if (form.elements.recurrenceEndDate || dates()) throw Error("Stale recurrence");
root.unmount();
document.body.textContent = "PASS service recurrence";
