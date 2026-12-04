"use strict";

{
  const stage = find("#book-stage");
  const title = find("#book-title");
  const type = find("#book-filter");
  const list = find("#book-crafts");
  const includePhotos = find("#book-photos");
  const selectionLabel = find("#book-count");
  const select = find("#book-select");
  const create = find("#book-create");
  const status = find("#book-status");
  const downloads = find("#book-downloads");
  const view = find("#book-view");
  const download = find("#book-download");
  const share = find("#book-share");
  const selected = new Set();
  let visible = [];
  let generation;
  let pdfFile;
  let pdfUrl;

  for (const craftType of types) type.add(new Option(craftType, craftType));

  function clearPDF() {
    generation?.abort();
    generation = null;
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = pdfFile = null;
    downloads.hidden = true;
    view.removeAttribute("href");
    download.removeAttribute("href");
    status.textContent = "";
  }

  function updateControls() {
    const count = visible.filter((craft) => selected.has(craft.id)).length;
    selectionLabel.textContent = count + " of " + visible.length + " selected";
    select.textContent = count && count === visible.length ? "Clear selection" : "Select all";
    select.disabled = !visible.length;
    create.disabled = !count || Boolean(generation);
  }

  function renderSelection() {
    visible = records.filter((craft) => (!type.value || craft.type === type.value) &&
      (!stage.value || stageOf(craft) === stage.value))
      .sort((first, second) => second.created - first.created);
    list.replaceChildren();
    for (const craft of visible) {
      const label = element("label", "", "book-choice");
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.has(craft.id);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(craft.id);
        else selected.delete(craft.id);
        clearPDF();
        updateControls();
      });
      const description = element("span", craft.title);
      description.append(element("small", craft.type + (stage.value ? "" : " · " + (stageOf(craft) === "planned" ? "Planned" : "Done")) + (craft.recipient ? " · For " + craft.recipient : "")));
      label.append(checkbox, description);
      list.append(label);
    }
    if (!visible.length) list.append(element("p", records.length ? "No crafts match these filters." : "Add a craft to make your first album."));
    updateControls();
  }

  function resetSelection() {
    selected.clear();
    for (const craft of records) selected.add(craft.id);
    clearPDF();
    renderSelection();
  }

  document.addEventListener("crafts-updated", resetSelection);
  renderSelection();

  for (const control of [type, stage]) control.addEventListener("change", () => {
    clearPDF();
    renderSelection();
  });

  select.addEventListener("click", () => {
    const allSelected = visible.every((craft) => selected.has(craft.id));
    for (const craft of visible) {
      if (allSelected) selected.delete(craft.id);
      else selected.add(craft.id);
    }
    clearPDF();
    renderSelection();
  });

  for (const control of [title, includePhotos]) control.addEventListener("input", () => {
    clearPDF();
    updateControls();
  });

  create.addEventListener("click", async () => {
    const crafts = visible.filter((craft) => selected.has(craft.id));
    if (!crafts.length) return;
    clearPDF();
    const run = new AbortController();
    generation = run;
    updateControls();
    const bookTitle = title.value.trim() || "My craft album";
    status.textContent = "Preparing PDF…";
    try {
      const result = await CraftAlbumPDF.generate({
        title: bookTitle, crafts, photos: includePhotos.checked, signal: run.signal,
        onPage: (pages) => {
          if (generation === run) status.textContent = "Pages prepared: " + pages;
        }
      });
      if (generation !== run) return;
      const basename = bookTitle.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim() || "My craft album";
      pdfFile = new File([result.blob], basename + ".pdf", { type: "application/pdf" });
      pdfUrl = URL.createObjectURL(pdfFile);
      view.href = download.href = pdfUrl;
      download.download = pdfFile.name;
      share.hidden = !(navigator.share && navigator.canShare?.({ files: [pdfFile] }));
      downloads.hidden = false;
      status.textContent = "PDF ready · " + result.pages + " pages" +
        (result.unreadable ? " · " + result.unreadable + " photo(s) couldn’t be rendered." : "");
    } catch {
      if (generation === run) status.textContent = "Couldn’t create the PDF. Try exporting fewer crafts or turning off photos.";
    } finally {
      if (generation === run) {
        generation = null;
        updateControls();
      }
    }
  });

  share.addEventListener("click", async () => {
    if (!pdfFile) return;
    try {
      await navigator.share({ title: title.value.trim() || "My craft album", files: [pdfFile] });
    } catch (error) {
      if (error.name !== "AbortError") status.textContent = "Sharing is unavailable. You can still open or download the PDF.";
    }
  });

  window.addEventListener("hashchange", () => {
    if (activePage() !== "export-album" && generation) {
      clearPDF();
      updateControls();
    }
  });
}
