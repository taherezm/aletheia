import type { NavItem } from "epubjs";
import { assetUrl } from "./runtime";

export type TocEntry = { label: string; href: string; depth: number; section: string };
export function flattenToc(items: NavItem[], depth = 0, parent = ""): TocEntry[] {
  return items.flatMap((item) => {
    const label = item.label.trim().replace(/—/g, ",");
    const section = parent ? `${parent} · ${label}` : label;
    return [{ label, href: item.href, depth, section }, ...flattenToc(item.subitems || [], depth + 1, label)];
  });
}

export function readerDocument(source: string, demo: boolean, origin: string) {
  const doc = new DOMParser().parseFromString(source, "text/html");
  doc.querySelectorAll("script, iframe, object, embed, form, base, meta[http-equiv]").forEach((node) => node.remove());
  doc.querySelectorAll("*").forEach((node) => {
    for (const attribute of Array.from(node.attributes)) {
      if (/^on/i.test(attribute.name) || /^(javascript|vbscript):/i.test(attribute.value.trim())) node.removeAttribute(attribute.name);
    }
  });
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = `default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob: data:; font-src ${origin} blob: data:; media-src blob: data:; script-src 'none'; connect-src 'none'; form-action 'none'`;
  doc.head.prepend(policy);
  const style = doc.createElement("style");
  style.textContent = `
    @font-face {font-family:Castoro;src:url('${origin}${assetUrl('/fonts/castoro-latin-400-normal.woff2')}') format('woff2');font-weight:400;font-style:normal;font-display:swap}
    @font-face {font-family:Castoro;src:url('${origin}${assetUrl('/fonts/castoro-latin-400-italic.woff2')}') format('woff2');font-weight:400;font-style:italic;font-display:swap}
    @font-face {font-family:Hedvig;src:url('${origin}${assetUrl('/fonts/hedvig-letters-sans-latin-400-normal.woff2')}') format('woff2');font-weight:400;font-display:swap}
    :root {color-scheme:light}
    html {margin:0!important;padding:0!important;background:#F7F3EA!important;overflow:hidden!important}
    body {margin:0!important;padding:6px 4px 24px!important;box-sizing:border-box!important;width:100%!important;max-width:none!important;background:#F7F3EA!important;color:#302C27!important;font-family:Castoro,Georgia,serif!important;font-size:21px!important;line-height:1.6!important;text-align:left!important;overflow-wrap:break-word}
    p, li, blockquote, div {font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;color:inherit!important}
    p {margin:0 0 1.15em!important;text-indent:0!important;text-align:left!important}
    h1,h2,h3,h4,h5,h6 {font-family:Castoro,Georgia,serif!important;font-weight:400!important;line-height:1.3!important;letter-spacing:0!important;text-align:left!important;margin:1.8em 0 1em!important}
    h1,h2 {font-size:1.4em!important} h3,h4,h5,h6 {font-size:1.1em!important}
    a {color:#783F38!important;text-decoration-thickness:1px;text-underline-offset:3px}
    img,svg {max-width:100%!important;height:auto!important} table {max-width:100%!important} pre {white-space:pre-wrap!important}
    hr {display:none!important} .chapter {margin:0!important;padding:0!important}
    ::selection {background:#EBDDAD;color:#302C27}
    ::highlight(saved-notes),::highlight(active-passage) {background:#EBDDAD;color:#302C27}
    :focus-visible {outline:2px solid #783F38;outline-offset:3px}
    .note-marker {position:absolute;width:20px;height:24px;padding:0;background:transparent;border:0;color:#783F38;font:14px Hedvig,sans-serif;cursor:pointer;opacity:0}
    .note-marker:focus-visible {opacity:1}
    @media(max-width:600px) {body {font-size:19px!important}}
    ${demo ? '#pgepubid00005, #pgepubid00006 > h2, #pgepubid00007 {display:none!important}' : ''}
  `;
  doc.head.append(style);
  doc.body.tabIndex = 0;
  doc.body.setAttribute("aria-label", "Original text");
  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}
