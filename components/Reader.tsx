"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Book, EpubCFI } from "epubjs";
import type Section from "epubjs/types/section";
import { flattenToc, readerDocument, type TocEntry } from "@/lib/epub";
import { passageContext, readNotes, saveNote, type Note, type Passage } from "@/lib/notes";
import { assetUrl, explanationEndpoint } from "@/lib/runtime";

type Candidate = { passage: Passage; range: Range; x: number; y: number };
type Publication = { id: string; title: string; author: string; demo: boolean };
type Page = { html: string; section: Section; anchor: string; generation: number };
type HighlightWindow = Window & {
  Highlight: new (...ranges: Range[]) => unknown;
  CSS: { highlights: Map<string, unknown> };
};

const keyOf = (p: Passage) => `${p.bookId}:${p.cfi}`;
const cleanLabel = (text: string) => text.replace(/—/g, ",");

export default function Reader() {
  const frame = useRef<HTMLIFrameElement>(null);
  const book = useRef<Book | null>(null);
  const CFI = useRef<typeof EpubCFI | null>(null);
  const publication = useRef<Publication | null>(null);
  const currentPage = useRef<Page | null>(null);
  const entries = useRef<TocEntry[]>([]);
  const notes = useRef<Note[]>([]);
  const active = useRef<Note | null>(null);
  const pending = useRef(new Set<string>());
  const selection = useRef<Candidate | null>(null);
  const cleanupFrame = useRef<(() => void) | null>(null);
  const navigationId = useRef(0);
  const bookGeneration = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const contents = useRef<HTMLDialogElement>(null);
  const contentsButton = useRef<HTMLButtonElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<() => void>(() => {});
  const captureRef = useRef<() => void>(() => {});
  const openNoteRef = useRef<(note: Note) => void>(() => {});
  const navigateRef = useRef<(href: string) => Promise<void>>(async () => {});
  const [meta, setMeta] = useState<Publication | null>(null);
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [sectionLabel, setSectionLabel] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [noteTop, setNoteTop] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const [hint, setHint] = useState(false);

  const rangeFor = useCallback((passage: Passage) => {
    const doc = frame.current?.contentDocument;
    if (!doc || !CFI.current || passage.bookId !== publication.current?.id || passage.spineIndex !== currentPage.current?.section.index) return null;
    try { return new CFI.current(passage.cfi).toRange(doc); } catch { return null; }
  }, []);

  const positionNote = useCallback(() => {
    if (!active.current) return;
    const range = rangeFor(active.current);
    const iframe = frame.current;
    if (!range || !iframe) return;
    const rect = range.getBoundingClientRect();
    setNoteTop(iframe.getBoundingClientRect().top + window.scrollY + rect.top);
  }, [rangeFor]);

  const paint = useCallback(() => {
    const iframe = frame.current;
    const doc = iframe?.contentDocument;
    const win = iframe?.contentWindow as HighlightWindow | null;
    if (!doc || !win?.CSS?.highlights || !win.Highlight) return;
    const ranges = notes.current.map(rangeFor).filter((r): r is Range => !!r);
    win.CSS.highlights.set("saved-notes", new win.Highlight(...ranges));
    const focus = active.current ? rangeFor(active.current) : selection.current?.range;
    win.CSS.highlights.set("active-passage", new win.Highlight(...(focus ? [focus] : [])));
    doc.querySelectorAll(".note-marker").forEach(el => el.remove());
    for (const saved of notes.current) {
      const range = rangeFor(saved);
      if (!range) continue;
      const rect = range.getBoundingClientRect();
      const marker = doc.createElement("button");
      marker.className = "note-marker";
      marker.textContent = "·";
      marker.setAttribute("aria-label", `Read note: ${saved.selection.trim().slice(0, 90)}`);
      marker.style.top = `${rect.top}px`;
      marker.style.left = `${Math.max(0, rect.left - 4)}px`;
      marker.addEventListener("click", () => openNoteRef.current(saved));
      doc.body.append(marker);
    }
    positionNote();
  }, [positionNote, rangeFor]);

  const showNote = useCallback((value: Note) => {
    active.current = value;
    selection.current = null;
    setCandidate(null);
    setNote(value);
    frame.current?.contentWindow?.getSelection()?.removeAllRanges();
    paint();
    requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }));
  }, [paint]);
  openNoteRef.current = showNote;

  const closeNote = useCallback(() => {
    const previous = active.current;
    active.current = null;
    selection.current = null;
    setNote(null);
    setCandidate(null);
    const range = previous ? rangeFor(previous) : null;
    const element = range?.startContainer.nodeType === 1 ? range.startContainer as HTMLElement : range?.startContainer.parentElement;
    if (element) {
      const target = element.closest("p, li, blockquote, h1, h2, h3") as HTMLElement || element;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
    paint();
  }, [paint, rangeFor]);
  closeRef.current = closeNote;

  const labelAt = useCallback((range?: Range) => {
    const doc = frame.current?.contentDocument;
    const section = currentPage.current?.section;
    if (!doc || !section) return "";
    const sameFile = entries.current.filter(item => item.href.split("#")[0] === section.href);
    let label = sameFile[0]?.section || doc.title || "Text";
    for (const item of sameFile) {
      const id = item.href.split("#")[1];
      const el = id ? doc.getElementById(decodeURIComponent(id)) : null;
      if (!el) continue;
      if (range) {
        const heading = doc.createRange();
        heading.selectNodeContents(el);
        if (range.compareBoundaryPoints(Range.START_TO_START, heading) >= 0) label = item.section;
      } else {
        const y = el.getBoundingClientRect().top + (frame.current?.getBoundingClientRect().top || 0);
        if (y <= Math.max(300, (frame.current?.getBoundingClientRect().top || 0) + 8)) label = item.section;
      }
    }
    return cleanLabel(label);
  }, []);

  const capture = useCallback(() => {
    const iframe = frame.current;
    const doc = iframe?.contentDocument;
    const sel = iframe?.contentWindow?.getSelection();
    const pub = publication.current;
    const current = currentPage.current;
    if (!sel || !doc || !pub || !current || !CFI.current || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) return;
    const range = sel.getRangeAt(0).cloneRange();
    if (!doc.body.contains(range.commonAncestorContainer)) return;
    const context = passageContext(range);
    const cfi = new CFI.current(range, current.section.cfiBase).toString();
    const rects = range.getClientRects();
    const rect = rects[rects.length - 1] || range.getBoundingClientRect();
    const host = iframe!.getBoundingClientRect();
    const value: Candidate = {
      passage: { ...context, cfi, bookId: pub.id, spineIndex: current.section.index, book: { title: pub.title, author: pub.author }, section: labelAt(range) },
      range,
      x: Math.min(window.innerWidth - 112, Math.max(12, host.left + rect.right - 92)),
      y: Math.max(window.scrollY + 10, Math.min(window.scrollY + window.innerHeight - 48, host.top + window.scrollY + rect.bottom + 7)),
    };
    selection.current = value;
    setCandidate(value);
    setHint(false);
    try { localStorage.setItem("aletheia:has-selected", "1"); } catch { /* Reading works without storage. */ }
  }, [labelAt]);
  captureRef.current = capture;

  const navigate = useCallback(async (href: string) => {
    const instance = book.current;
    if (!instance) return;
    const turn = ++navigationId.current;
    closeNote();
    setError("");
    try {
      const [path, anchor = ""] = href.split("#");
      const section = path ? instance.spine.get(path) : currentPage.current?.section;
      if (!section) throw new Error("section");
      const source = await section.render(instance.load.bind(instance));
      if (turn !== navigationId.current || instance !== book.current) return;
      const next = { html: readerDocument(source, !!publication.current?.demo, location.origin), section, anchor, generation: turn };
      currentPage.current = next;
      setPage(next);
      setSectionLabel(entries.current.find(item => item.href === href)?.section || section.idref);
      contents.current?.close();
    } catch { if (turn === navigationId.current) setError("This section could not be opened. Try another item in Contents."); }
  }, [closeNote]);
  navigateRef.current = navigate;

  const loadBook = useCallback(async (data?: ArrayBuffer) => {
    const generation = ++bookGeneration.current;
    setLoading(true);
    setError("");
    let nextBook: Book | null = null;
    try {
      const { default: ePub, EpubCFI: CfiClass } = await import("epubjs");
      let bytes = data;
      if (!bytes) {
        const response = await fetch(assetUrl("/books/nicomachean-ethics.epub"));
        if (!response.ok) throw new Error("download");
        bytes = await response.arrayBuffer();
      }
      if (!bytes) throw new Error("empty");
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const id = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
      nextBook = ePub();
      await nextBook.open(bytes, "binary");
      await nextBook.opened;
      await nextBook.ready;
      if (generation !== bookGeneration.current) { nextBook.destroy(); return; }
      const metadata = await nextBook.loaded.metadata;
      const navigation = flattenToc((await nextBook.loaded.navigation).toc);
      // Keep every spine item reachable even when a publisher omitted it from its TOC.
      nextBook.spine.each((s: Section) => {
        if (!navigation.some(item => item.href.split("#")[0] === s.href)) navigation.push({ label: /cover/i.test(s.idref) ? "Cover" : /header/i.test(s.idref) ? "Publication information" : s.idref, href: s.href, depth: 0, section: s.idref });
      });
      const pub = { id, title: data ? metadata.title || "Untitled" : "Nicomachean Ethics", author: metadata.creator || "Unknown author", demo: !data };
      cleanupFrame.current?.();
      book.current?.destroy();
      book.current = nextBook;
      CFI.current = CfiClass;
      publication.current = pub;
      entries.current = navigation;
      notes.current = readNotes(id);
      setMeta(pub);
      setToc(navigation);
      const firstBook = navigation.findIndex(item => /^BOOK I$/i.test(item.label));
      const initial = !data && firstBook >= 0 ? navigation[firstBook + 1]?.href : nextBook.spine.first().href;
      await navigateRef.current(initial || nextBook.spine.first().href);
    } catch {
      if (nextBook && nextBook !== book.current) nextBook.destroy();
      if (generation === bookGeneration.current) setError("This EPUB could not be opened. Try an unencrypted EPUB file.");
    } finally { if (generation === bookGeneration.current) setLoading(false); }
  }, []);

  useEffect(() => {
    try { setHint(!localStorage.getItem("aletheia:has-selected")); } catch { setHint(true); }
    void loadBook();
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", escape);
    return () => {
      ++bookGeneration.current;
      ++navigationId.current;
      cleanupFrame.current?.();
      book.current?.destroy();
      book.current = null;
      document.removeEventListener("keydown", escape);
    };
  }, [loadBook]);

  const attachFrame = useCallback(async () => {
    cleanupFrame.current?.();
    const iframe = frame.current;
    const doc = iframe?.contentDocument;
    const win = iframe?.contentWindow;
    const current = currentPage.current;
    if (!iframe || !doc || !win || !current) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let pointerDown = false;
    const resize = () => {
      if (disposed) return;
      iframe.style.height = `${Math.ceil(doc.documentElement.getBoundingClientRect().height)}px`;
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(doc.body);
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { if (!pointerDown) captureRef.current(); }, 220); };
    const down = () => { pointerDown = true; };
    const up = () => { pointerDown = false; schedule(); };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); win.getSelection()?.removeAllRanges(); }
      // Native caret browsing differs by browser. Give keyboard readers an
      // explicit selection path when the text surface has focus.
      if (event.shiftKey && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
        const selected = win.getSelection();
        if (selected) {
          event.preventDefault();
          if (!selected.anchorNode || !doc.body.contains(selected.anchorNode)) {
            const paragraph = Array.from(doc.querySelectorAll("p")).find(p => p.getClientRects().length);
            const firstText = paragraph && doc.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode();
            if (firstText) selected.collapse(firstText, 0);
          }
          const direction = ["ArrowLeft", "ArrowUp", "Home"].includes(event.key) ? "backward" : "forward";
          const granularity = event.key === "Home" || event.key === "End" ? "lineboundary" : event.key === "ArrowUp" || event.key === "ArrowDown" ? "line" : event.ctrlKey || event.altKey ? "word" : "character";
          selected.modify("extend", direction, granularity);
          schedule();
        }
      }
      if (event.key === "Tab" && !event.shiftKey && win.getSelection()?.toString().trim()) {
        captureRef.current();
        event.preventDefault();
        requestAnimationFrame(() => actionButton.current?.focus({ preventScroll: true }));
      }
    };
    const click = (event: MouseEvent) => {
      const target = event.target as Element;
      const link = target.closest("a[href]");
      if (link) {
        const href = link.getAttribute("href") || "";
        if (!/^(https?:|mailto:|tel:)/i.test(href)) {
          event.preventDefault();
          const resolved = new URL(href, `https://epub.local/${current.section.href}`);
          void navigateRef.current(resolved.pathname.slice(1) + resolved.hash);
        } else { event.preventDefault(); window.open(href, "_blank", "noopener,noreferrer"); }
        return;
      }
      if (win.getSelection()?.toString().trim()) return;
      for (const saved of notes.current) {
        const range = rangeFor(saved);
        if (range && Array.from(range.getClientRects()).some(r => event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom)) {
          showNote(saved);
          return;
        }
      }
      selection.current = null;
      setCandidate(null);
    };
    const scroll = () => {
      setSectionLabel(labelAt());
      if (selection.current) captureRef.current();
    };
    doc.addEventListener("selectionchange", schedule);
    doc.addEventListener("pointerdown", down);
    doc.addEventListener("pointerup", up);
    doc.addEventListener("pointercancel", up);
    doc.addEventListener("keyup", schedule);
    doc.addEventListener("keydown", keydown);
    doc.addEventListener("click", click);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", resize);
    cleanupFrame.current = () => {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      doc.removeEventListener("selectionchange", schedule);
      doc.removeEventListener("pointerdown", down);
      doc.removeEventListener("pointerup", up);
      doc.removeEventListener("pointercancel", up);
      doc.removeEventListener("keyup", schedule);
      doc.removeEventListener("keydown", keydown);
      doc.removeEventListener("click", click);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", resize);
    };
    await doc.fonts.ready;
    if (disposed) return;
    resize();
    const anchor = doc.getElementById(decodeURIComponent(current.anchor));
    const y = anchor?.getBoundingClientRect().top || 0;
    if (y > 12) window.scrollTo({ top: iframe.getBoundingClientRect().top + window.scrollY + y - 30 });
    else window.scrollTo({ top: 0 });
    setSectionLabel(labelAt());
    doc.body.focus({ preventScroll: true });
    iframe.dataset.ready = "true";
  }, [paint, labelAt, rangeFor, showNote]);

  const requestNote = useCallback(async (passage: Passage) => {
    const key = keyOf(passage);
    if (pending.current.has(key)) return;
    const existing = notes.current.find(n => keyOf(n) === key);
    if (existing) { showNote(existing); return; }
    const value: Note = { ...passage, status: "loading" };
    pending.current.add(key);
    showNote(value);
    const instance = book.current;
    try {
      if (!explanationEndpoint) throw new Error("Notes are not connected yet. You can keep reading.");
      // The neighboring paragraph can be in the preceding/following spine file.
      for (const [field, offset] of [["before", -1], ["after", 1]] as const) {
        if (value[field] !== null || !instance) continue;
        const neighbor = instance.spine.get(value.spineIndex + offset);
        if (neighbor) {
          await neighbor.load(instance.load.bind(instance));
          const paragraphs = Array.from(neighbor.document.querySelectorAll("p"));
          value[field] = (offset < 0 ? paragraphs.at(-1) : paragraphs[0])?.textContent || null;
        }
      }
      const response = await fetch(explanationEndpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value), signal: AbortSignal.timeout(40000),
      });
      const result = await response.json();
      if (!response.ok || typeof result.text !== "string" || !result.text.trim()) throw new Error(result.error || "The note could not be reached. Try again in a moment.");
      const complete: Note = { ...value, status: "complete", text: result.text };
      const saved = saveNote(complete);
      if (publication.current?.id === value.bookId) {
        notes.current = [...notes.current.filter(n => n.cfi !== complete.cfi), complete];
        setStorageWarning(!saved);
      }
      // A late reply updates its own CFI only. It cannot replace another open note.
      if (active.current && keyOf(active.current) === key) { active.current = complete; setNote(complete); }
      paint();
    } catch (failure) {
      const failed: Note = { ...value, status: "error", error: failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "The note is taking too long. Try again in a moment." };
      if (active.current && keyOf(active.current) === key) { active.current = failed; setNote(failed); }
    } finally { pending.current.delete(key); }
  }, [paint, showNote]);

  const move = (direction: -1 | 1) => {
    const index = currentPage.current?.section.index;
    if (index === undefined) return;
    const next = book.current?.spine.get(index + direction);
    if (next) void navigate(next.href);
  };

  return <>
    <header className="topbar">
      <span className="wordmark">Aletheia</span>
      <nav aria-label="Reader controls">
        <button ref={contentsButton} onClick={() => contents.current?.showModal()} disabled={!meta}>Contents</button>
        <button onClick={() => fileInput.current?.click()}>Open EPUB</button>
        <input ref={fileInput} type="file" accept=".epub,application/epub+zip" aria-label="Choose an EPUB" hidden onChange={async event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (file.size > 30 * 1024 * 1024) { setError("Choose an EPUB smaller than 30 MB."); return; }
          await loadBook(await file.arrayBuffer());
        }} />
      </nav>
    </header>

    <main className="reading-column">
      <div className="book-heading">
        <p className="author">{meta ? cleanLabel(meta.author) : "Aristotle"}</p>
        <h1>{meta ? cleanLabel(meta.title) : "Nicomachean Ethics"}</h1>
        <div className="section-line"><p>{sectionLabel || "Book I · Chapter I"}</p>{hint && <span className="selection-hint">Select a passage</span>}</div>
      </div>
      {error && <div className="reader-error" role="alert"><p>{error}</p>{!meta && <button onClick={() => void loadBook()}>Try again</button>}</div>}
      {loading && <p className="loading" role="status">Opening the book…</p>}
      {page && <iframe key={page.generation} ref={frame} title="Book text" className="epub-frame" sandbox="allow-same-origin" srcDoc={page.html} onLoad={() => void attachFrame()} />}
      {page && <nav className="section-nav" aria-label="Sections"><button onClick={() => move(-1)} disabled={page.section.index === 0}>Previous section</button><button onClick={() => move(1)} disabled={!book.current?.spine.get(page.section.index + 1)}>Next section</button></nav>}
    </main>

    {candidate && <button ref={actionButton} className="de-jargon" style={{ left: candidate.x, top: candidate.y }} onPointerDown={event => event.preventDefault()} onClick={() => void requestNote(candidate.passage)}>de-jargon</button>}

    {note && <aside className="margin-note" style={{ top: noteTop }} role="dialog" aria-label="Passage note" aria-describedby="note-text">
      <button className="close-note" ref={closeButton} onClick={closeNote} aria-label="Close note">Close</button>
      <p className="note-quote">“{note.selection.trim().replace(/\s+/g, " ").slice(0, 110)}{note.selection.trim().length > 110 ? "…" : ""}”</p>
      <div id="note-text" aria-live="polite">
        {note.status === "loading" ? <p className="note-loading">Reading the passage…</p> : note.status === "error" ? <><p>{note.error}</p><button className="retry" onClick={() => void requestNote(note)}>Retry</button></> : <p>{note.text}</p>}
      </div>
      {storageWarning && note.status === "complete" && <p className="storage-warning">This note is available for this visit. Browser storage is full or unavailable.</p>}
    </aside>}

    <dialog ref={contents} className="contents-dialog" onClose={() => contentsButton.current?.focus({ preventScroll: true })} onClick={event => { if (event.target === contents.current) contents.current.close(); }}>
      <div className="contents-inner"><div className="contents-heading"><h2>Contents</h2><button onClick={() => contents.current?.close()}>Close</button></div>
        <p className="contents-title">{meta?.title}</p>
        <nav aria-label="Table of contents">{toc.map((item, index) => <button key={`${item.href}:${index}`} className={item.depth ? "toc-child" : "toc-parent"} onClick={() => void navigate(item.href)}>{item.label}</button>)}</nav>
      </div>
    </dialog>
  </>;
}
