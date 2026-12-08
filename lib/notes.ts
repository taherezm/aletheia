export type Passage = {
  bookId: string;
  cfi: string;
  spineIndex: number;
  selection: string;
  paragraphs: string[];
  before: string | null;
  after: string | null;
  book: { title: string; author: string };
  section: string;
};

export type Note = Passage & {
  status: "loading" | "complete" | "error";
  text?: string;
  error?: string;
};

// Intersect the actual DOM range, never search for its text. Identical phrases
// can occur in different paragraphs, and the end may fall at a block boundary.
export function passageContext(range: Range) {
  const document = range.startContainer.ownerDocument!;
  const paragraphs = Array.from(document.querySelectorAll("p, li, blockquote, h1, h2, h3, h4, h5, h6"))
    .filter((element) => !element.querySelector("p, li, blockquote"));
  const touched = paragraphs.filter((element) => {
    if (!range.intersectsNode(element)) return false;
    const intersection = document.createRange();
    intersection.selectNodeContents(element);
    if (range.compareBoundaryPoints(Range.START_TO_START, intersection) > 0)
      intersection.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, intersection) < 0)
      intersection.setEnd(range.endContainer, range.endOffset);
    return intersection.toString().trim().length > 0;
  });
  const first = paragraphs.indexOf(touched[0]);
  const last = paragraphs.indexOf(touched[touched.length - 1]);
  const neighboringParagraph = (index: number, step: number) => {
    for (let i = index + step; i >= 0 && i < paragraphs.length; i += step) {
      if (paragraphs[i].matches("p, li, blockquote")) return paragraphs[i].textContent || null;
    }
    return null;
  };
  return {
    selection: range.toString(),
    paragraphs: touched.length ? touched.map((p) => p.textContent || "") : [range.toString()],
    before: first >= 0 ? neighboringParagraph(first, -1) : null,
    after: last >= 0 ? neighboringParagraph(last, 1) : null,
  };
}

export function readNotes(bookId: string): Note[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`aletheia:notes:${bookId}`) || "[]");
    return Array.isArray(saved) ? saved.filter((note): note is Note =>
      note && note.bookId === bookId && note.status === "complete" && typeof note.cfi === "string"
      && typeof note.text === "string" && typeof note.selection === "string"
      && Number.isInteger(note.spineIndex)) : [];
  } catch { return []; }
}

export function saveNote(note: Note): boolean {
  try {
    const notes = readNotes(note.bookId).filter((n) => n.cfi !== note.cfi);
    localStorage.setItem(`aletheia:notes:${note.bookId}`, JSON.stringify([...notes, note]));
    return true;
  } catch { return false; }
}
