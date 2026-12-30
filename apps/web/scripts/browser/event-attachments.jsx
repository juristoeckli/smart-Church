import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceEventFilesPanel } from "../../src/ServiceEventFilesPanel";

const root = createRoot(document.getElementById("root"));
const files = [{ id:"a", title:"Sunday Choir", fileName:"Hymn.pdf" }, { id:"b", title:"Sunday Audio", fileName:"Sound.txt" }];
let selection;
let reads = 0;
let mode = "ok";
const requested = [], archives = [];
HTMLAnchorElement.prototype.click = function () {
  if (this.download.endsWith(".zip")) archives.push(fetchBlob(this.href).then(response => response.arrayBuffer()));
};
const fetchBlob = window.fetch.bind(window);
const writes = [];
window.fetch = async (url, options) => {
  if (options.headers["x-department-id"] !== "dept") throw Error("Wrong department");
  if (url.endsWith("/same-day-events?fileId=b")) return Response.json({reviewHash:"review",events:[
    {id:"service",title:"Morning",startTime:"10:00",alreadyAttached:true},{id:"noon",title:"Noon",startTime:"12:00"},{id:"other",title:"Evening",startTime:"18:00"}]});
  if (url.endsWith("/download")) {
    const id = url.split("/").at(-2);
    requested.push(id);
    if (mode === "deny" && id === "b") return new Response("", {status:403});
    if (mode === "large") {
      const chunk = new Uint8Array(1024 * 1024);
      let sent = 0;
      return new Response(new ReadableStream({ pull(controller) {
        if (++sent > 65) controller.close();
        else controller.enqueue(chunk);
      } }));
    }
    if (mode === "pending") return new Promise((_,reject) => options.signal.addEventListener("abort", () => reject(Error())));
    return new Response("file-" + id);
  }
  if (options.method) {
    if (options.body) selection = JSON.parse(options.body);
    writes.push([options.method, url, options.headers["x-csrf-token"]]);
    return Response.json({addedCount:0});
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
  const zip = () => document.querySelector(".event-attachments-zip");
  zip().click();
  await waitFor(() => archives.length === 1);
  const single = new TextDecoder().decode(await archives[0]);
  if (!single.startsWith("PK") || !single.includes("001-Hymn.pdf") || !single.includes("file-a") ||
      single.includes("Sound.txt") || requested.join() !== "a") throw Error("ZIP ignored filter");
  filter("missing");
  await waitFor(()=>document.body.innerText.includes("No attached files match"));
  filter("");
  await waitFor(()=>document.querySelectorAll("li").length===2);
  if (reads!==2 || writes.length) throw Error("Viewer filtering made requests");
  mode = "deny";
  zip().click();
  await waitFor(() => document.body.textContent.includes("No ZIP was created"));
  if (archives.length !== 1 || requested.join() !== "a,a,b") throw Error("Partial archive on denied file");
  mode = "large";
  zip().click();
  await waitFor(() => document.body.textContent.includes("ZIP limit is 64 MiB"));
  if (archives.length !== 1) throw Error("Oversize ZIP created");
  mode = "pending";
  zip().click();
  await waitFor(() => button("Cancel"));
  button("Cancel").click();
  await waitFor(() => !zip().disabled);
  if (archives.length !== 1) throw Error("Archive after cancel");
  mode = "ok";
  zip().click();
  await waitFor(() => archives.length === 2);
  const full = await archives[1];
  if (new DataView(full).getUint16(full.byteLength - 12, true) !== 2 ||
      !new TextDecoder().decode(full).includes("002-Sound.txt")) throw Error("Incomplete archive");
  render(true);
  await waitFor(()=>button("Detach"));
  filter("sound");
  await waitFor(()=>!document.body.innerText.includes("Hymn.pdf"));
  if (!button("Attach")) throw Error("Available files filtered");
  button("Detach").click();
  await waitFor(()=>writes.length===1 && reads===4);
  if (writes[0].join()!=="DELETE,/api/events/service/files/b,token") throw Error("Wrong filtered file");
  button("Attach to same-day events").click();
  const submit = () => button("Attach to these events");
  await waitFor(()=>submit());
  const boxes = document.querySelectorAll('section[aria-label="Review same-day attachments"] input');
  if (boxes.length !== 3 || boxes[0].checked || !boxes[0].disabled || !boxes[0].parentElement.textContent.includes("Already attached") || !boxes[1].checked || !boxes[2].checked) throw Error("Review defaults");
  boxes[2].click();
  boxes[1].click();
  await waitFor(()=>submit().disabled);
  boxes[2].click();
  await waitFor(()=>!submit().disabled);
  submit().click();
  await waitFor(()=>writes.length===2 && document.body.innerText.includes("New attachments: 0 · Already attached: 1"));
  if (selection.reviewHash !== "review" || selection.eventIds.join() !== "other" ||
      writes[1].join() !== "POST,/api/events/service/files/b/same-day/selected,token") throw Error("Wrong attachment targets");
  for (const file of files) file.fileName = "../folder\\Résumé.pdf";
  render(false);
  await waitFor(() => !button("Detach") && zip() && document.body.textContent.includes("Résumé.pdf"));
  zip().click();
  await waitFor(() => archives.length === 3);
  const names = new TextDecoder().decode(await archives[2]);
  if (!["001-.._folder_Résumé.pdf", "002-.._folder_Résumé.pdf"].every(name => names.includes(name)))
    throw Error("Unsafe or duplicate ZIP filenames");
  root.unmount();
  document.body.textContent="PASS event attachments";
}
check().catch(error=>{document.body.textContent=String(error);});
