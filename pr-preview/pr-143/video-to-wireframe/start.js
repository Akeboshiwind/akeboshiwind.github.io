import { storage, projects, forget } from "./store.js";
import { save } from "./export.js";
import { openBrowser } from "./browser.js";
import { readProjectFile, checkFits } from "./projectfile.js";

const $ = (id) => document.getElementById(id);

export function startPage({ onOpen, refuse, onCompact, onConflict }) {
  const ls = storage();
  let expect = null;
  // A project file picked, waiting for the video it was made from: { project, name }.
  let importing = null;
  document.body.dataset.mode = "start";
  $("start").hidden = false;
  $("start-warning").hidden = ls !== null;

  const list = () => {
    const kept = ls === null ? [] : projects(ls);
    $("no-projects").hidden = kept.length > 0;
    $("projects").replaceChildren(...kept.map(({ fingerprint, name, updatedAt }) => {
      const li = document.createElement("li");
      const when = new Date(updatedAt);
      const time = Object.assign(document.createElement("time"), { dateTime: when.toISOString(), textContent: when.toLocaleString() });
      const reopen = Object.assign(document.createElement("button"), { className: "reopen", textContent: "Re-open…", title: `Pick ${name}, or a copy of it` });
      reopen.dataset.fingerprint = fingerprint;
      reopen.addEventListener("click", () => pick({ fingerprint, name }));
      const remove = Object.assign(document.createElement("button"), { className: "delete danger", textContent: "Delete…" });
      remove.addEventListener("click", () => {
        if (!confirm(`Delete the project for ${name} from this browser, with its undo history? A project file saved from it is kept.`)) return;
        forget(ls, fingerprint);
        list();
      });
      li.append(Object.assign(document.createElement("span"), { className: "project-name", textContent: name }), time, reopen, remove);
      return li;
    }));
  };
  list();

  function pick(project) {
    expect = project;
    $("video-file").click();
  }

  $("open-video").addEventListener("click", () => {
    importing = null;
    $("start-import").hidden = true;
    pick(null);
  });
  $("open-file").addEventListener("click", () => $("start-project-file").click());
  $("start-project-file").addEventListener("change", async (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (!file) return;
    try {
      importing = { project: await readProjectFile(file), name: file.name };
    } catch (err) {
      return refuse(err.message);
    }
    $("start-import-text").textContent = `Now pick the video ${file.name} was made from.`;
    $("start-import").hidden = false;
  });
  $("start-import-video").addEventListener("click", () => pick(null));
  let broken = null;
  $("start-fresh").addEventListener("click", async () => {
    const { file, error } = broken;
    const stem = error.projectName.replace(/\.[^.]*$/, "") || error.projectName;
    const how = await save(error.text, `${stem}.broken-project.json`, { type: "application/json", description: "Project record", extension: ".json" });
    if (how === "cancelled") return;
    forget(ls, error.fingerprint);
    list();
    open(file);
  });

  $("video-file").addEventListener("change", (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (file) open(file);
  });

  async function open(file) {
    $("start-busy").textContent = `Opening ${file.name}…`;
    $("start-error").hidden = true;
    $("start-broken").hidden = true;
    broken = null;
    try {
      // A video refused here never reaches the editor, so its project's conflicts are none of the editor's.
      let opened = false;
      const ws = await openBrowser(file, {
        ls, expect: expect?.fingerprint ?? null, expectName: expect?.name, onCompact, onConflict: () => opened && onConflict(),
      });
      try {
        if (importing) checkFits(importing.project, ws.frames, importing.name);
      } catch (refused) {
        ws.frames.close();
        throw refused;
      }
      opened = true;
      $("start-error").hidden = true;
      $("start").hidden = true;
      delete document.body.dataset.mode;
      onOpen(ws, importing);
    } catch (err) {
      if (err.name === "Unreadable") {
        $("start-error").textContent = err.message;
        $("start-error").hidden = false;
      } else if (err.name === "Unrestorable") {
        broken = { file, error: err };
        $("start-broken-text").textContent = err.message;
        $("start-broken").hidden = false;
      } else refuse(err.message);
    } finally {
      $("start-busy").textContent = "";
    }
  }
}
