import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceEventFilesPanel } from "../../src/ServiceEventFilesPanel";

const root = createRoot(document.getElementById("root"));
const files = [{ id:"a", title:"Sunday Choir", fileName:"Hymn.pdf" }, { id:"b", title:"Sunday Audio", fileName:"Sound.txt" }];
let reads = 0;
const writes = [];
window.fetch = async (url, options) => {
  if (options.headers["x-department-id"] !== "dept") throw Error("Wrong department");
  if (options.method) {
    writes.push([options.method, url, options.headers["x-csrf-token"]]);
    return Response.json({});
  }
  if (++reads === 1) return Response.json({ attached: [null] });
  return Response.json({ attached: files, available: [{id:"c",title:"Manager file",fileName:"new.pdf"}] });
};
async function waitFor(check) {
  for (let i=0; i<60; i++) {
    if (check()) return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error("Missing " + check + " " + document.body.innerText);
}
const button = text => [...document.querySelectorAll("button")].find(b=>b.textContent.trim()===text);
const search = () => document.querySelector(".event-attached-search");
function filter(value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(search(),value);
  search().dispatchEvent(new Event("input",{bubbles:true}));
}
function render(canManage) {
  root.render(<ServiceEventFilesPanel key={String(canManage)} departmentId="dept" csrfToken="token"
    eventId="service" initiallyOpen canManage={canManage} />);
}
async function check() {
  render(false);
  await waitFor(()=>button("Retry"));
  button("Retry").click();
  await waitFor(search);
  if (button("Detach") || document.body.innerText.includes("Manager file")) throw Error("Management controls visible");
  filter("PDF choir");
  await waitFor(()=>!document.body.innerText.includes("Sound.txt"));
  if (!button("Download") || !document.body.innerText.includes("Hymn.pdf")) throw Error("Title and file search failed");
  filter("missing");
  await waitFor(()=>document.body.innerText.includes("No attached files match"));
  filter("");
  await waitFor(()=>document.querySelectorAll("li").length===2);
  if (reads!==2 || writes.length) throw Error("Viewer filtering made requests");
  render(true);
  await waitFor(()=>button("Detach"));
  filter("sound");
  await waitFor(()=>!document.body.innerText.includes("Hymn.pdf"));
  if (!button("Attach")) throw Error("Available files filtered");
  button("Detach").click();
  await waitFor(()=>writes.length===1 && reads===4);
  if (writes[0].join()!=="DELETE,/api/events/service/files/b,token") throw Error("Wrong filtered file");
  root.unmount();
  document.body.textContent="PASS event attachments";
}
check().catch(error=>{document.body.textContent=String(error);});
