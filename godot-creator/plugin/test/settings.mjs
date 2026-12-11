import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// DSH_HOME must be set before settings.js is imported: it resolves the directory at load time.
const home = await mkdtemp(join(tmpdir(), "gcu-settings-"));
process.env.DSH_HOME = home;
const { coerce, overlayStored, readStored, handleSettings } = await import("../lib/settings.js");

const fields = [
    { key: "autotest", type: "boolean", label: "on/off" },
    { key: "noticeChannel", type: "enum", options: [{ value: "context" }, { value: "user" }] },
];
const live = { autotest: true, noticeChannel: "context" };

for (const [field, value] of [[fields[0], "yes"], [fields[1], "system"]]) {
    let threw = false;
    try { coerce(field, value); } catch { threw = true; }
    if (!threw) throw new Error("coerce accepted invalid value for " + field.key);
}

function fakeRequest(method, body) {
    const listeners = {};
    return {
        method,
        headers: {},
        on(event, fn) { listeners[event] = fn; },
        destroy() {},
        start() {
            setTimeout(() => {
                if (listeners.data !== undefined && body !== undefined) listeners.data(Buffer.from(body, "utf8"));
                if (listeners.end !== undefined) listeners.end();
            }, 0);
        },
    };
}
function fakeResponse() {
    return {
        status: 0,
        body: null,
        writeHead(status) { this.status = status; },
        end(text) { this.body = JSON.parse(text); },
    };
}

const getReq = fakeRequest("GET");
const getRes = fakeResponse();
const getRun = handleSettings("godot-creator-ui", fields, live, getReq, getRes);
getReq.start();
await getRun;
if (getRes.status !== 200 || getRes.body.ok !== true) throw new Error("GET failed: " + JSON.stringify(getRes.body));
if (getRes.body.values.noticeChannel !== "context") throw new Error("GET did not report live value");

const postReq = fakeRequest("POST", JSON.stringify({ noticeChannel: "user" }));
const postRes = fakeResponse();
const postRun = handleSettings("godot-creator-ui", fields, live, postReq, postRes);
postReq.start();
await postRun;
if (postRes.status !== 200 || postRes.body.values.noticeChannel !== "user") throw new Error("POST failed: " + JSON.stringify(postRes.body));
if (live.noticeChannel !== "user") throw new Error("live config not updated in place");
if (readStored("godot-creator-ui").noticeChannel !== "user") throw new Error("value not persisted");

const badReq = fakeRequest("POST", JSON.stringify({ nope: 1 }));
const badRes = fakeResponse();
const badRun = handleSettings("godot-creator-ui", fields, live, badReq, badRes);
badReq.start();
await badRun;
if (badRes.status !== 400) throw new Error("unknown key must be rejected");

const boot = { autotest: true, noticeChannel: "context" };
overlayStored("godot-creator-ui", fields, boot);
if (boot.noticeChannel !== "user") throw new Error("overlay did not apply stored value");

await rm(home, { recursive: true, force: true });
console.log("RESULT settings: PASS");
