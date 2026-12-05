"use strict";

const types = ["Knitting", "Crochet", "3D printing", "Sewing", "Embroidery", "Quilting", "Papercraft", "Woodworking", "Jewellery", "Painting", "Other"];
const find = (selector) => document.querySelector(selector);
const editor = find("#editor");
const detail = find("#detail");
const backup = find("#backup");
const confirmDelete = find("#confirm");
const editorDelete = find("#editor-delete");
const form = find("#craft-form");
const fields = form.elements;
const cards = find("#cards");
const filter = find("#filter");
const search = find("#search");
const sort = find("#sort");
const cardUrls = [];
const dialogUrls = new Map();
let records = [];
let albumLoaded = false;
let craftToDelete;
let draft;
let noticeTimer;
const stages = {
  "in-progress": { label: "Work in Progress", heading: "Work in Progress", empty: "No projects in progress yet" },
  planned: { label: "Planned", heading: "Planned projects", empty: "No planned projects yet" },
  done: { label: "Done", heading: "Completed projects", empty: "No completed projects yet" },
  discarded: { label: "Discarded", heading: "Discarded projects", empty: "No discarded projects" }
};

function stageOf(craft) {
  return Object.hasOwn(stages, craft.stage) ? craft.stage : "done";
}

function activePage() {
  const page = location.hash.slice(1);
  return page === "export-album" || Object.hasOwn(stages, page) ? page : "in-progress";
}

function renderPage() {
  const page = activePage();
  find("#album").hidden = page === "export-album";
  find("#album-export").hidden = page !== "export-album";
  for (const link of document.querySelectorAll(".tabs a")) {
    if (link.hash === "#" + page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  render();
}


for (const type of types) {
  filter.add(new Option(type, type));
  fields.type.add(new Option(type, type));
}

const db = new Promise((resolve, reject) => {
  const request = indexedDB.open("i-made-this", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("crafts", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transact(mode, operation) {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction("crafts", mode);
    const result = operation(transaction.objectStore("crafts"));
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function urlFor(blob, owner) {
  const url = URL.createObjectURL(blob);
  const urls = owner === cards ? cardUrls : (dialogUrls.get(owner) || []);
  urls.push(url);
  if (owner !== cards) dialogUrls.set(owner, urls);
  return url;
}

function clearUrls(owner) {
  const urls = owner === cards ? cardUrls : dialogUrls.get(owner);
  urls?.splice(0).forEach((url) => URL.revokeObjectURL(url));
}

function button(label, className, action) {
  const node = element("button", label, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const page = activePage();
  if (page === "export-album") return;
  find("#album-title").textContent = stages[page].heading;
  if (!albumLoaded) return;
  const collection = records.filter((craft) => stageOf(craft) === page);
  const visible = collection.filter((craft) =>
    (!filter.value || craft.type === filter.value) &&
    [craft.title, craft.recipient, craft.notes || ""].some((value) => value.toLocaleLowerCase().includes(query))
  );
  visible.sort((a, b) => {
    if (sort.value === "title") return a.title.localeCompare(b.title);
    return sort.value === "old" ? a.created - b.created : b.created - a.created;
  });

  clearUrls(cards);
  cards.replaceChildren();
  for (const craft of visible) {
    const card = element("article", "", "card");
    const open = button("", "card-open", () => showCraft(craft));
    const edit = button("Edit", "subtle", () => openEditor(craft));
    const remove = button("Delete", "subtle card-delete", () => askToDelete(craft));
    remove.setAttribute("aria-label", "Delete " + craft.title);
    edit.setAttribute("aria-label", "Edit " + craft.title);
    const photo = element(craft.photo ? "img" : "span", craft.photo ? "" : "✿", craft.photo ? "" : "placeholder");
    if (craft.photo) {
      photo.src = urlFor(craft.photo, cards);
      photo.alt = "";
      photo.loading = "lazy";
    } else {
      photo.setAttribute("aria-hidden", "true");
    }
    const body = element("span", "", "card-body");
    body.append(element("span", craft.title, "card-title"), element("span", "Craft type: " + craft.type, "tag"));
    if (craft.recipient) body.append(element("span", "For " + craft.recipient, "recipient"));
    open.append(photo, body);
    const actions = element("div", "", "card-actions");
    actions.append(edit, remove);
    card.append(open, actions);
    cards.append(card);
  }

  const isEmpty = collection.length === 0;
  find("#count").textContent = visible.length === collection.length
    ? collection.length + (collection.length === 1 ? " project" : " projects")
    : visible.length + " of " + collection.length + " projects";
  find("#empty").hidden = visible.length > 0;
  find("#empty-title").textContent = isEmpty
    ? stages[page].empty
    : "No matching projects";
  find("#empty-copy").hidden = isEmpty;
  find("#empty-copy").textContent = "Try a different search or craft type.";
}

async function refresh() {
  records = await transact("readonly", (store) => store.getAll());
  albumLoaded = true;
  find("#storage-error").hidden = true;
  render();
  document.dispatchEvent(new Event("crafts-updated"));
}

function notify(message) {
  const toast = find("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 4600);
}

function showCraft(craft) {
  const content = find("#detail-content");
  const header = element("div", "", "dialog-top");
  const close = button("×", "close", () => detail.close());
  close.setAttribute("aria-label", "Close");
  const title = element("h2", craft.title);
  title.id = "detail-title";
  header.append(title, close);
  content.replaceChildren(header);
  if (craft.photo) {
    const photo = element("img", "", "detail-photo");
    photo.src = urlFor(craft.photo, detail);
    photo.alt = craft.title;
    content.append(photo);
  }
  const stage = stageOf(craft);
  content.append(element("p", "Craft type: " + craft.type + " · " + stages[stage].label, "tag"));
  if (craft.recipient) content.append(element("p", (stage === "done" ? "Made for " : "For ") + craft.recipient));
  if (craft.notes) content.append(element("p", craft.notes, "craft-notes"));
  if (craft.link) {
    const link = element("a", "Open saved link");
    link.href = safeLink(craft.link);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const row = element("p");
    row.append(link);
    content.append(row);
  }
  if (craft.files.length) {
    const list = element("ul");
    for (const file of craft.files) {
      const link = element("a", file.name);
      link.href = urlFor(file, detail);
      link.download = file.name;
      const row = element("li");
      row.append(link);
      list.append(row);
    }
    content.append(element("h3", "Attached files"), list);
  }
  const actions = element("div", "", "actions");
  actions.append(
    button("Delete", "danger", () => askToDelete(craft)),
    button("Edit project", "primary", () => {
      detail.addEventListener("close", () => openEditor(craft), { once: true });
      detail.close();
    })
  );
  content.append(actions);
  detail.showModal();
}

function openEditor(craft) {
  form.reset();
  find("#form-error").hidden = true;
  find("#editor-title").textContent = craft ? "Edit project" : "Add a project";
  editorDelete.hidden = !craft;
  draft = craft ? { ...craft, files: [...craft.files] } : { files: [], photo: null };
  const page = activePage();
  const defaultStage = page === "planned" || page === "done" ? page : "in-progress";
  fields.stage.value = craft ? stageOf(craft) : defaultStage;
  for (const key of ["title", "type", "recipient", "notes", "link"]) fields[key].value = draft[key] || "";
  renderAttachments();
  editor.showModal();
  fields.title.focus();
}

function renderAttachments() {
  const photo = find("#existing-photo");
  const files = find("#existing-files");
  clearUrls(editor);
  photo.replaceChildren();
  files.replaceChildren();
  if (draft.photo) {
    const row = element("div", "", "file-row");
    const image = element("img");
    image.src = urlFor(draft.photo, editor);
    image.alt = "Current photo";
    row.append(image, button("Remove photo", "subtle", () => {
      draft.photo = null;
      renderAttachments();
    }));
    photo.append(row);
  }
  draft.files.forEach((file, index) => {
    const row = element("div", "", "file-row");
    const remove = button("Remove", "subtle", () => {
      draft.files.splice(index, 1);
      renderAttachments();
    });
    remove.setAttribute("aria-label", "Remove " + file.name);
    row.append(element("span", file.name), remove);
    files.append(row);
  });
}

function safeLink(value) {
  if (!value) return "";
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : "https://" + value;
  const url = new URL(candidate);
  if (!["https:", "http:"].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw Error("Enter a web address starting with https:// or http://.");
  }
  return url.href;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  let savedStage;
  const error = find("#form-error");
  const submit = form.querySelector("[type=submit]");
  error.hidden = true;
  submit.disabled = true;
  try {
    const title = fields.title.value.trim();
    if (!title) throw Error("Enter a name for your project.");
    const photo = fields.photo.files[0] || draft.photo;
    if (photo && !photo.type.startsWith("image/")) throw Error("Choose an image for the photo.");
    let link;
    try {
      link = safeLink(fields.link.value.trim());
    } catch {
      throw Error("Enter a valid web address for the link.");
    }
    const stage = fields.stage.value;
    await transact("readwrite", (store) => store.put({
      id: draft.id || crypto.randomUUID(),
      created: draft.created || Date.now(),
      title,
      type: fields.type.value,
      stage,
      recipient: fields.recipient.value.trim(),
      notes: fields.notes.value.trim(),
      link,
      photo,
      files: [...draft.files, ...fields.files.files]
    }));
    savedStage = stage;
  } catch (problem) {
    error.textContent = problem instanceof DOMException
      ? (problem.name === "QuotaExceededError"
        ? "This browser is out of storage. Try a smaller photo or fewer files."
        : "This browser couldn’t save the project. Check that it allows website storage and try again.")
      : problem.message;
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }

  if (!savedStage) return;
  editor.close();
  // A saved craft can fall outside the search or type filter that was active while editing.
  search.value = filter.value = "";
  if (savedStage !== activePage()) location.hash = savedStage;
  try {
    await refresh();
    notify("Project saved in " + stages[savedStage].label);
  } catch {
    showStorageError("Your project was saved, but the album couldn’t refresh. Reload this page to see it.");
  }
});

editorDelete.addEventListener("click", () => askToDelete(draft));

function askToDelete(craft) {
  craftToDelete = craft;
  find("#delete-description").textContent =
    "“" + craft.title + "” and any photo or attached files will be permanently removed from your album.";
  find("#delete-status").textContent = "";
  confirmDelete.showModal();
}

confirmDelete.addEventListener("cancel", (event) => {
  if (find("#delete").disabled) event.preventDefault();
});

find("#delete").addEventListener("click", async (event) => {
  const control = event.currentTarget;
  const cancel = find("#cancel-delete");
  control.disabled = cancel.disabled = true;
  try {
    await transact("readwrite", (store) => store.delete(craftToDelete.id));
  } catch {
    find("#delete-status").textContent = "The project couldn’t be deleted. Please try again.";
    return;
  } finally {
    control.disabled = cancel.disabled = false;
  }

  confirmDelete.close();
  if (editor.open) editor.close();
  if (detail.open) detail.close();
  try {
    await refresh();
    notify("Project deleted");
  } catch {
    showStorageError("The project was deleted, but the album couldn’t refresh. Reload this page to update the list.");
  }
});

function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data: reader.result.split(",")[1] });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function decode(file) {
  if (!file || typeof file.name !== "string" || typeof file.type !== "string" || typeof file.data !== "string") throw Error();
  const bytes = Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));
  return new File([bytes], file.name, { type: file.type });
}

const protectStorage = find("#protect-storage");
const protectionStatus = find("#storage-protection");

function showStorageError(message) {
  const warning = find("#storage-error");
  warning.textContent = message;
  warning.hidden = false;
  if (!albumLoaded) find("#count").textContent = "";
}

find("#discarded-open").addEventListener("click", () => backup.close());

find("#backup-open").addEventListener("click", async () => {
  find("#backup-status").textContent = "";
  backup.showModal();
  if (!navigator.storage?.persist || !navigator.storage?.persisted) return;
  try {
    const protectedStorage = await navigator.storage.persisted();
    protectStorage.hidden = protectedStorage;
    protectionStatus.hidden = !protectedStorage;
    protectionStatus.textContent = protectedStorage ? "This browser has granted persistent storage." : "";
  } catch {
    protectStorage.hidden = true;
  }
});

protectStorage.addEventListener("click", async () => {
  protectStorage.disabled = true;
  let protectedStorage = false;
  try {
    protectedStorage = await navigator.storage.persist();
  } catch {
    // Some browsers restrict persistence in private windows.
  } finally {
    protectStorage.disabled = false;
  }
  protectStorage.hidden = protectedStorage;
  protectionStatus.hidden = false;
  protectionStatus.textContent = protectedStorage
    ? "This browser has granted persistent storage."
    : "This browser didn’t grant persistent storage. Download a backup to keep a separate copy.";
});

find("#export").addEventListener("click", async (event) => {
  const control = event.currentTarget;
  const status = find("#backup-status");
  status.textContent = "Preparing backup…";
  control.disabled = true;
  try {
    const all = await transact("readonly", (store) => store.getAll());
    const crafts = await Promise.all(all.map(async (craft) => ({
      ...craft,
      photo: craft.photo ? await encode(craft.photo) : null,
      files: await Promise.all(craft.files.map(encode))
    })));
    const blob = new Blob([JSON.stringify({ app: "I made this", version: 1, crafts })], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = "i-made-this-" + new Date().toISOString().slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status.textContent = "Backup ready.";
  } catch {
    status.textContent = "Couldn’t create a backup. Please try again.";
  } finally {
    control.disabled = false;
  }
});

find("#import").addEventListener("click", () => find("#backup-file").click());
find("#backup-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const status = find("#backup-status");
  status.textContent = "Reading backup…";
  find("#import").disabled = true;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "I made this" || data.version !== 1 || !Array.isArray(data.crafts)) throw Error();
    const crafts = data.crafts.map(({ id, title, type, recipient, notes = "", stage = "done", link, created, photo, files }) => {
      if (typeof id !== "string" || !id || typeof title !== "string" || !title.trim() ||
          !types.includes(type) || !Object.hasOwn(stages, stage) || typeof recipient !== "string" || typeof notes !== "string" || typeof link !== "string" ||
          !Number.isFinite(created) || !Array.isArray(files)) throw Error();
      const image = photo ? decode(photo) : null;
      if (image && !image.type.startsWith("image/")) throw Error();
      return { id, title, type, stage, recipient, notes, link: safeLink(link), created, photo: image, files: files.map(decode) };
    });
    let added = 0;
    await transact("readwrite", (store) => {
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        const existing = new Set(keys.result);
        for (const craft of crafts) {
          if (existing.has(craft.id)) continue;
          store.add(craft);
          existing.add(craft.id);
          added++;
        }
      };
    });
    await refresh();
    status.textContent = added + (added === 1 ? " project imported." : " projects imported.") +
      (added < crafts.length ? " Existing projects were kept." : "");
  } catch {
    status.textContent = "Couldn’t import this file. Check that it’s an I made this backup and that this browser has space.";
  } finally {
    event.target.value = "";
    find("#import").disabled = false;
  }
});

for (const add of document.querySelectorAll(".add")) add.addEventListener("click", () => openEditor());
for (const close of document.querySelectorAll(".close")) close.addEventListener("click", () => close.closest("dialog").close());
for (const dialog of [editor, detail]) dialog.addEventListener("close", () => {
  if (!dialog.open) clearUrls(dialog);
});
search.addEventListener("input", render);
filter.addEventListener("change", render);
sort.addEventListener("change", render);
window.addEventListener("hashchange", () => {
  search.value = filter.value = "";
  renderPage();
  window.scrollTo(0, 0);
});
renderPage();
refresh()
  .catch(() => showStorageError("The album couldn’t load from this browser. Reload the page and check that website storage is allowed."))
  .finally(() => document.documentElement.removeAttribute("data-starting"));
