"use strict";

const CraftAlbumPDF = (() => {
  const width = 595.28;
  const height = 841.89;
  const margin = 44;
  const contentWidth = width - 2 * margin;
  const plum = "#593653";
  const ink = "#2d2530";
  const muted = "#6c606b";
  const encoder = new TextEncoder();

  // The A4 canvas-to-PDF approach also powers the I Was There memory book.
  function writePDF(pages) {
    const chunks = [];
    const offsets = [0];
    let bytes = 0;
    let next = 3;

    function append(value) {
      const chunk = typeof value === "string" ? encoder.encode(value) : value;
      chunks.push(chunk);
      bytes += chunk.length;
    }

    function object(id, ...contents) {
      offsets[id] = bytes;
      append(id + " 0 obj\n");
      contents.forEach(append);
      append("\nendobj\n");
    }

    function stream(id, attributes, data) {
      object(id, "<< " + attributes + " /Length " + data.length + " >>\nstream\n", data, "\nendstream");
    }

    append("%PDF-1.4\n");
    const pageIds = pages.map((page) => {
      const imageId = next++;
      const contentId = next++;
      const pageId = next++;
      stream(imageId, "/Type /XObject /Subtype /Image /Width " + page.width +
        " /Height " + page.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", page.jpeg);
      stream(contentId, "", encoder.encode("q " + width + " 0 0 " + height + " 0 0 cm /Photo Do Q"));
      object(pageId, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + width + " " + height +
        "] /Resources << /XObject << /Photo " + imageId + " 0 R >> >> /Contents " + contentId + " 0 R >>");
      return pageId + " 0 R";
    });
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, "<< /Type /Pages /Count " + pageIds.length + " /Kids [" + pageIds.join(" ") + "] >>");
    const xref = bytes;
    append("xref\n0 " + next + "\n0000000000 65535 f \n");
    offsets.slice(1).forEach((offset) => append(String(offset).padStart(10, "0") + " 00000 n \n"));
    append("trailer\n<< /Size " + next + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(chunks, { type: "application/pdf" });
  }

  function loadPhoto(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const photo = new Image();
      const timer = setTimeout(() => finish(null), 12000);

      function finish(result) {
        clearTimeout(timer);
        photo.onload = photo.onerror = null;
        URL.revokeObjectURL(url);
        resolve(result);
      }

      photo.onload = () => finish(photo.naturalWidth && photo.naturalHeight ? photo : null);
      photo.onerror = () => finish(null);
      photo.src = url;
    });
  }

  async function generate({ title, crafts, photos, signal, onPage }) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * 2.5);
    canvas.height = Math.round(height * 2.5);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw Error("PDF rendering is unavailable on this device.");
    context.scale(canvas.width / width, canvas.height / height);
    context.textBaseline = "top";
    const pages = [];
    let y;
    let unreadable = 0;

    function text(value, x, top, font, colour) {
      context.font = font;
      context.fillStyle = colour;
      context.fillText(value, x, top);
    }

    function wrap(value, font, max = contentWidth) {
      context.font = font;
      const lines = [];
      for (const paragraph of value.replace(/\r\n?/g, "\n").split("\n")) {
        let line = "";
        for (const word of paragraph.trim().split(/\s+/)) {
          const candidate = line ? line + " " + word : word;
          if (context.measureText(candidate).width <= max) {
            line = candidate;
            continue;
          }
          if (line) lines.push(line);
          line = "";
          for (const character of word) {
            if (line && context.measureText(line + character).width > max) {
              lines.push(line);
              line = "";
            }
            line += character;
          }
        }
        lines.push(line);
      }
      return lines;
    }

    function start(cover = false) {
      signal.throwIfAborted();
      context.fillStyle = cover ? plum : "#fffdfb";
      context.fillRect(0, 0, width, height);
      if (!cover) {
        text("I MADE THIS", margin, 26, "bold 10px Arial", plum);
        context.fillStyle = "#e6ddd9";
        context.fillRect(margin, 43, contentWidth, 1);
      }
      y = 66;
    }

    async function finish(cover = false) {
      signal.throwIfAborted();
      if (!cover) text(String(pages.length + 1), width - margin - 18, height - 35, "10px Arial", muted);
      const blob = await new Promise((resolve, reject) => canvas.toBlob(
        (result) => result ? resolve(result) : reject(Error("This device couldn’t render a PDF page.")),
        "image/jpeg", 0.91
      ));
      pages.push({ width: canvas.width, height: canvas.height, jpeg: new Uint8Array(await blob.arrayBuffer()) });
      onPage(pages.length);
    }

    async function block(value, { font = "13px Arial", step = 19, gap = 8, colour = ink } = {}) {
      if (!value) return;
      for (const line of wrap(value, font)) {
        if (y + step > height - 60) {
          await finish();
          start();
        }
        text(line, margin, y, font, colour);
        y += step;
      }
      y += gap;
    }

    try {
      start(true);
      context.strokeStyle = "#cbaec8";
      context.lineWidth = 1.2;
      context.strokeRect(26, 26, width - 52, height - 52);
      text("I MADE THIS", 62, 165, "bold 15px Arial", "#eddaea");
      let titleSize = 46;
      let titleFont = "bold " + titleSize + "px Georgia";
      let titleLines = wrap(title, titleFont, width - 124);
      while (titleLines.length > 6) {
        titleSize -= 2;
        titleFont = "bold " + titleSize + "px Georgia";
        titleLines = wrap(title, titleFont, width - 124);
      }
      let titleY = 228;
      for (const line of titleLines) {
        text(line, 62, titleY, titleFont, "#fffaf8");
        titleY += titleSize * 1.2;
      }
      text(crafts.length + (crafts.length === 1 ? " handmade project" : " handmade projects"),
        62, titleY + 27, "16px Arial", "#eddaea");
      await finish(true);

      for (const craft of crafts) {
        start();
        await block((craft.type + (stageOf(craft) === "done" ? "" : " · " + stages[stageOf(craft)].label)).toLocaleUpperCase(), { font: "bold 11px Arial", colour: plum });
        await block(craft.title, { font: "bold 30px Georgia", step: 37, colour: plum });
        if (craft.recipient) await block("Made for " + craft.recipient, { colour: muted });
        if (photos && craft.photo) {
          const photo = await loadPhoto(craft.photo);
          signal.throwIfAborted();
          if (photo) {
            const scale = Math.min(contentWidth / photo.naturalWidth, 350 / photo.naturalHeight);
            const w = photo.naturalWidth * scale;
            const h = photo.naturalHeight * scale;
            if (y + h + 23 > height - 60) {
              await finish();
              start();
            }
            context.drawImage(photo, margin + (contentWidth - w) / 2, y + 7, w, h);
            y += h + 23;
          } else {
            unreadable++;
            await block("Photo unavailable in this export", { colour: muted });
          }
        }
        await block(craft.notes);
        if (craft.link) await block("Link: " + craft.link, { colour: plum });
        if (craft.files.length) await block("Files: " + craft.files.map((file) => file.name).join(", "), { colour: muted });
        await finish();
      }

      signal.throwIfAborted();
      return { blob: writePDF(pages), pages: pages.length, unreadable };
    } finally {
      canvas.width = canvas.height = 1;
    }
  }

  return { generate };
})();
